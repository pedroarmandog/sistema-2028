const Q = require("../../frontend/components/quantidades");
const { consultarItens } = require("../services/consultaItensCompativel");
const { camposGravacao } = require("../services/gravacaoItensCompativel");
const express = require("express");
const router = express.Router();
// Importação precisa ser registrada antes das rotas de itens por ID.
router.use("/importacao", require("./importacaoRoutes").criarRotas("produtos"));
const Produto = require("../models/Produto");
const Fornecedor = require("../models/Fornecedor");
const { QueryTypes } = require("sequelize");
const fs = require("fs");
const path = require("path");
const { authUser } = require("../middleware/authUser");

// Todas as rotas de itens requerem autenticação (multi-tenant)
// Mesmo contrato de sessão da leitura de mídias: <img> pode usar o cookie HttpOnly.
router.use((req, res, next) => {
  if (
    /^\/[^/]+\/imagem$/.test(req.path) &&
    !req.headers.authorization &&
    req.cookies?.pethub_token
  )
    req.headers.authorization = "Bearer " + req.cookies.pethub_token;
  next();
});
router.use(authUser);
router.use((req, res, next) =>
  req.user?.empresaId
    ? next()
    : res.status(403).json({ error: "Empresa não identificada" }),
);
router.get("/:id/imagem", async (req, res) => {
  try {
    const crypto = require("node:crypto"),
      r = await require("../services/produtoImagens")
        .instancia()
        .imagem(
          req.user.empresaId,
          String(req.params.id),
          req.query.versao || "miniatura",
        );
    const etag =
      '"' + crypto.createHash("sha256").update(r.bytes).digest("hex") + '"';
    res.set("ETag", etag);
    res.set("Vary", "Cookie, Authorization");
    res.set(
      "Cache-Control",
      req.query.v
        ? "private, max-age=31536000, immutable"
        : "private, max-age=300",
    );
    res.set("X-Content-Type-Options", "nosniff");
    if (req.headers["if-none-match"] === etag) return res.status(304).end();
    res.type(r.tipo || "image/webp");
    res.send(r.bytes);
  } catch (e) {
    console.warn(
      "[Produto imagem]",
      req.user.empresaId,
      req.params.id,
      e.status || 500,
      e.message,
    );
    res.status(e.status || 503).json({ error: "Imagem não disponível." });
  }
});

// NOTE: last-saved helpers removed — rely on persistent DB state and GET /api/itens

// Listar todos os produtos (do banco) - suporta query q para busca
router.get("/", async (req, res) => {
  try {
    if (!req.user?.empresaId)
      return res.status(403).json({ error: "Empresa não identificada" });
    const {
      q,
      excludeAgrupamento,
      agrupamento,
      fornecedorId,
      fornecedor,
      tipo,
    } = req.query;
    const { Op } = require("sequelize");

    // Construir condições dinamicamente para suportar combinações
    const andConditions = [];

    const pesquisa = require("../services/buscaItens");
    const buscaOriginal = pesquisa.condicaoBuscaItens(q);
    const busca = await pesquisa.ampliarBuscaComercial(
      Produto,
      buscaOriginal,
      req.user.empresaId,
      q,
    );
    if (busca) andConditions.push(busca);

    if (agrupamento) {
      andConditions.push({ agrupamento: agrupamento });
    }

    if (excludeAgrupamento) {
      // Excluir qualquer item cujo campo `agrupamento` contenha a string fornecida
      andConditions.push({
        [Op.or]: [
          { agrupamento: { [Op.notLike]: `%${excludeAgrupamento}%` } },
          { agrupamento: null },
        ],
      });
    }

    // Filtrar por fornecedorId no JSON `fornecedores` (MySQL JSON_SEARCH)
    if (fornecedorId) {
      const fid = Produto.sequelize.escape(String(fornecedorId));
      try {
        andConditions.push(
          Produto.sequelize.literal(
            `JSON_SEARCH(fornecedores, 'one', ${fid}, NULL, '$[*].id') IS NOT NULL`,
          ),
        );
      } catch (e) {
        console.warn(
          "Falha ao adicionar condição fornecedorId (literal):",
          e && e.message,
        );
      }
    }

    // Filtrar por nome do fornecedor dentro do JSON `fornecedores` (quando armazenado como objeto)
    if (fornecedor) {
      const fv = Produto.sequelize.escape(String(fornecedor));
      try {
        andConditions.push(
          Produto.sequelize.literal(
            `JSON_SEARCH(fornecedores, 'one', ${fv}, NULL, '$[*].nome') IS NOT NULL`,
          ),
        );
      } catch (e) {
        console.warn(
          "Falha ao adicionar condição fornecedor (literal):",
          e && e.message,
        );
      }
    }

    // Filtrar por tipo (produto / servico)
    if (tipo) {
      andConditions.push({ tipo: tipo });
    }

    // Filtrar por empresa (multi-tenant)
    if (req.user?.empresaId) {
      andConditions.push({ empresa_id: req.user.empresaId });
    }

    let where = {};
    if (andConditions.length === 1) where = andConditions[0];
    else if (andConditions.length > 1) where = { [Op.and]: andConditions };

    // Log temporário para depuração: mostrar params recebidos e amostra de itens
    try {
      console.log("GET /api/itens - query params:", req.query);
    } catch (e) {}
    const itens = await consultarItens(Produto, "findAll", {
      where,
      order: require("../services/buscaItens").ordemBuscaItens(
        q,
        Produto.sequelize,
      ),
      limit: Math.min(Math.max(parseInt(req.query.limit, 10) || 1000, 1), 1000),
      offset: Math.max(0, parseInt(req.query.offset, 10) || 0),
    });
    try {
      console.log(`GET /api/itens - itens retornados: ${itens.length}`);
      if (itens.length > 0) {
        try {
          console.log(
            "Amostra fornecedores do primeiro item:",
            JSON.stringify((itens[0].fornecedores || []).slice(0, 3)),
          );
        } catch (e) {}
      }
    } catch (e) {}
    res.json(itens);
  } catch (error) {
    console.error("Erro ao listar produtos (DB):", error);
    res.status(error.status || 500).json({
      error: error.status ? error.message : "Erro interno do servidor",
    });
  }
});

// Rota de depuração: inspecionar conteúdo do JSON `fornecedores` buscando por id ou nome
router.get("/debug-fornecedor", async (req, res) => {
  try {
    const { fornecedorId, fornecedor } = req.query || {};
    if (!fornecedorId && !fornecedor)
      return res
        .status(400)
        .json({ error: "fornecedorId ou fornecedor query obrigatório" });
    const sequelize = Produto.sequelize;
    let sql;
    let replacements = [];
    if (fornecedorId) {
      sql = `SELECT id, nome, fornecedores FROM itens WHERE empresa_id = ? AND JSON_SEARCH(fornecedores, 'one', ?, NULL, '$[*].id') IS NOT NULL LIMIT 50`;
      replacements = [req.user.empresaId, String(fornecedorId)];
    } else {
      sql = `SELECT id, nome, fornecedores FROM itens WHERE empresa_id = ? AND JSON_SEARCH(fornecedores, 'one', ?, NULL, '$[*].nome') IS NOT NULL LIMIT 50`;
      replacements = [req.user.empresaId, String(fornecedor)];
    }
    const rows = await sequelize.query(sql, {
      replacements,
      type: QueryTypes.SELECT,
    });
    try {
      console.log("/api/itens/debug-fornecedor - query", {
        fornecedorId,
        fornecedor,
        found: rows.length,
      });
    } catch (e) {}
    return res.json(rows);
  } catch (err) {
    console.error("Erro debug /api/itens/debug-fornecedor", err);
    return res.status(500).json({ error: "erro interno debug" });
  }
});

// Helper: normaliza um array de fornecedores recebido do cliente, tentando preencher `id` e `nome`
async function normalizeFornecedoresArray(inputArr, empresa) {
  if (!inputArr) return inputArr;
  if (!Array.isArray(inputArr))
    throw Object.assign(Error("Lista de fornecedores inválida."), {
      status: 400,
    });
  const out = [];
  for (const item of inputArr) {
    if (!item) continue;
    const id = typeof item === "object" ? item.id : null,
      nome = String(
        typeof item === "string" ? item : item.nome || item.fornecedor || "",
      ).trim();
    let row;
    if (id) {
      row = await Fornecedor.findOne({
        where: { id: String(id), empresa_id: empresa },
      });
      if (!row)
        throw Object.assign(Error("Fornecedor não encontrado nesta empresa."), {
          status: 404,
        });
    } else if (nome)
      row = await Fornecedor.findOne({ where: { empresa_id: empresa, nome } });
    if (row)
      out.push({ id: String(row.id), nome: row.nome, fornecedor: row.nome });
    else if (nome) out.push({ nome, fornecedor: nome });
  }
  return out;
}

// GET blocked items (frontend-only deletions)
router.get("/blocked", async (req, res) => {
  try {
    const B = require("../services/multiempresa/catalogos").modelo(
      Produto.sequelize,
    );
    const list = (
      await B.findAll({
        where: { empresa_id: req.user.empresaId, tipo: "itens-bloqueados" },
      })
    ).map((r) => r.dados);
    res.json(list);
  } catch (e) {
    console.error("Erro GET /blocked", e);
    res.status(500).json([]);
  }
});

// POST add blocked item
router.post("/blocked", async (req, res) => {
  try {
    const body = req.body || {};
    const codigo =
      body.codigo !== undefined && body.codigo !== null
        ? String(body.codigo).trim()
        : null;
    const nome = body.nome ? String(body.nome).trim() : null;
    if (!codigo && !nome)
      return res.status(400).json({ error: "codigo ou nome obrigatório" });
    const B = require("../services/multiempresa/catalogos").modelo(
      Produto.sequelize,
    );
    const list = (
      await B.findAll({
        where: { empresa_id: req.user.empresaId, tipo: "itens-bloqueados" },
      })
    ).map((r) => r.dados);
    // evitar duplicatas por codigo ou nome
    const exists = list.find(
      (i) =>
        (codigo && String(i.codigo) === String(codigo)) ||
        (nome && String(i.nome).toLowerCase() === String(nome).toLowerCase()),
    );
    if (exists)
      return res.json({ success: true, message: "já bloqueado", item: exists });
    const item = {
      codigo: codigo || null,
      nome: nome || null,
      addedAt: new Date().toISOString(),
    };
    list.push(item);
    await salvarBloqueados(req.user.empresaId, list);
    res.json({ success: true, item });
  } catch (e) {
    console.error("Erro POST /blocked", e);
    res.status(500).json({ error: "Erro ao bloquear" });
  }
});

// DELETE blocked item by codigo or nome
router.delete("/blocked", async (req, res) => {
  try {
    const { codigo, nome } = req.body || req.query || {};
    if (!codigo && !nome)
      return res.status(400).json({ error: "codigo ou nome obrigatório" });
    const B = require("../services/multiempresa/catalogos").modelo(
      Produto.sequelize,
    );
    let list = (
      await B.findAll({
        where: { empresa_id: req.user.empresaId, tipo: "itens-bloqueados" },
      })
    ).map((r) => r.dados);
    const before = list.length;
    list = list.filter(
      (i) =>
        !(codigo && String(i.codigo) === String(codigo)) &&
        !(nome && String(i.nome).toLowerCase() === String(nome).toLowerCase()),
    );
    await salvarBloqueados(req.user.empresaId, list);
    res.json({ success: true, removed: before - list.length });
  } catch (e) {
    console.error("Erro DELETE /blocked", e);
    res.status(500).json({ error: "Erro ao remover bloqueio" });
  }
});

// Buscar produto por id
router.get("/:id", async (req, res) => {
  try {
    const id = String(req.params.id);
    const produto = await consultarItens(Produto, "findOne", {
      where: { id, empresa_id: req.user.empresaId },
    });
    if (!produto)
      return res.status(404).json({ error: "Produto não encontrado" });
    res.json(produto);
  } catch (error) {
    console.error("Erro ao obter produto:", error);
    res.status(error.status || 500).json({
      error: error.status ? error.message : "Erro interno do servidor",
    });
  }
});

// GET last-saved
router.get("/last-saved", async (req, res) => {
  try {
    const v = readLastSaved();
    res.json({ lastSaved: v });
  } catch (e) {
    console.error("Erro GET /last-saved", e);
    res.status(500).json({ lastSaved: null });
  }
});

// POST last-saved
router.post("/last-saved", async (req, res) => {
  try {
    const body = req.body || {};
    const v =
      body.lastSaved !== undefined && body.lastSaved !== null
        ? String(body.lastSaved)
        : null;
    if (!v) return res.status(400).json({ error: "lastSaved obrigatório" });
    writeLastSaved(v);
    res.json({ success: true, lastSaved: v });
  } catch (e) {
    console.error("Erro POST /last-saved", e);
    res.status(500).json({ error: "Falha ao gravar lastSaved" });
  }
});

// DELETE last-saved
router.delete("/last-saved", async (req, res) => {
  try {
    deleteLastSaved();
    res.json({ success: true });
  } catch (e) {
    console.error("Erro DELETE /last-saved", e);
    res.status(500).json({ error: "Falha ao remover lastSaved" });
  }
});

// Criar produto
router.post("/", async (req, res) => {
  try {
    const data = { ...(req.body || {}) };
    console.debug("POST /api/itens:", {
      nome: data.nome,
      possuiImagem: !!data.imagem,
    });
    // validação mínima
    const nome =
      data.nome || data.nome === 0
        ? String(data.nome).trim()
        : data.nome || data.descricao
          ? String(data.descricao).trim()
          : "";
    if (!nome) {
      return res
        .status(400)
        .json({ error: "Campo nome/descricao é obrigatório" });
    }

    // preparar payload coerente para o modelo
    const payload = { ...data, nome };
    // Adicionar empresa_id para isolamento multi-tenant
    if (req.user?.empresaId) payload.empresa_id = req.user.empresaId;
    // gerar um código simples quando não fornecido para evitar registros com codigo=null
    try {
      if (!payload.codigo || String(payload.codigo).trim() === "") {
        // usar timestamp curto para evitar colisões simples
        payload.codigo = String(Date.now()).slice(-8);
      }
    } catch (e) {}

    // evitar criação de duplicatas: se já existe item com mesmo nome + agrupamento + empresa, retornar existente
    try {
      const where = { nome };
      if (payload.agrupamento) where.agrupamento = payload.agrupamento;
      if (payload.empresa_id) where.empresa_id = payload.empresa_id;
      const exists = await consultarItens(Produto, "findOne", { where });
      if (exists) {
        try {
          console.log(
            "🔔 [DEBUG] Item já existe no DB, retornando existente ao invés de criar:",
            exists.id || exists.codigo,
          );
        } catch (e) {}
        return res
          .status(200)
          .json(exists.get ? exists.get({ plain: true }) : exists);
      }
    } catch (e) {
      console.warn(
        "Erro verificando duplicata antes de criar:",
        e && e.message,
      );
    }
    // Se o cliente enviou um id, usar; caso contrário, gerar um id sequencial baseado no maior id numérico atual
    if (payload.id) {
      payload.id = String(payload.id);
    } else {
      try {
        // tentar obter o maior id numérico existente na tabela e incrementar
        const [[row]] = await Produto.sequelize.query(
          "SELECT MAX(CAST(id AS UNSIGNED)) AS maxId FROM itens",
        );
        const maxId =
          row && row.maxId !== null && row.maxId !== undefined
            ? Number(row.maxId)
            : 0;
        payload.id = String((maxId || 0) + 1);
      } catch (qerr) {
        // fallback para timestamp curto caso a query falhe
        console.warn(
          "⚠️ Falha ao calcular id sequencial, usando timestamp curto como fallback",
          qerr && qerr.message,
        );
        payload.id = String(Date.now()).slice(-8); // manter menor que antes
      }
    }

    // Normalizar lista de fornecedores enviada pelo cliente (preencher id/nome quando possível)
    try {
      if (payload.fornecedores)
        payload.fornecedores = await normalizeFornecedoresArray(
          payload.fornecedores,
          req.user.empresaId,
        );
    } catch (e) {
      return res.status(e.status || 400).json({ error: e.message });
    }

    if (payload.centroResultado)
      payload.centroResultado =
        await require("../services/centrosResultado").validar(
          req.user.empresaId,
          payload.centroResultado,
        );
    // coerções simples de tipos numéricos (evita erros no DB)
    if (payload.custoBase !== undefined && payload.custoBase !== null)
      payload.custoBase = Number(payload.custoBase) || 0;
    if (payload.preco !== undefined && payload.preco !== null)
      payload.preco = Number(payload.preco) || 0;
    if (payload.margem !== undefined && payload.margem !== null)
      payload.margem = Number(payload.margem) || 0;
    if (payload.estoqueAtual !== undefined && payload.estoqueAtual !== null)
      payload.estoqueAtual = Q.numero(payload.estoqueAtual);
    if (payload.estoqueMinimo !== undefined && payload.estoqueMinimo !== null)
      payload.estoqueMinimo = Q.numero(payload.estoqueMinimo, {
        naoNegativo: true,
      });

    // log payload antes de criar (debug temporário)
    try {
      console.log(
        "🔔 [DEBUG] Criando produto com payload:",
        JSON.stringify({
          id: payload.id,
          nome: payload.nome,
          possuiImagem: !!payload.imagem,
        }),
      );
    } catch (e) {}
    delete payload.imagemVersoes;
    if (payload.imagem)
      Object.assign(
        payload,
        await require("../services/produtoImagens")
          .instancia()
          .preparar(req.user.empresaId, payload.imagem),
      );
    const novo = await Produto.sequelize.transaction(async (transaction) => {
      const saldo =
        payload.estoqueAtual == null ? null : Q.numero(payload.estoqueAtual);
      const dados = await camposGravacao(Produto, {
        ...payload,
        estoqueAtual: saldo == null ? null : 0,
      });
      const criado = await Produto.create(dados, { transaction });
      if (saldo)
        await require("../services/estoqueFracionado")
          .criar({
            Produto,
            HistoricoEstoque: require("../models/HistoricoEstoque"),
          })
          .mover(criado, saldo, {
            transaction,
            operacao: "Saldo inicial",
            observacao: "Cadastro do produto",
          });
      return criado;
    });
    try {
      console.log("🔔 [DEBUG] Produto criado (DB) id=", String(novo.id));
    } catch (e) {}
    // Recarregar o registro criado diretamente do banco para garantir que todos os campos do modelo sejam retornados
    try {
      const saved = await consultarItens(Produto, "findOne", {
        where: { id: novo.id, empresa_id: req.user.empresaId },
      });
      if (saved) return res.status(201).json(saved);
    } catch (e) {
      console.warn(
        "⚠️ Falha ao reconsultar produto criado; retornando objeto criado:",
        e && e.message,
      );
    }
    return res.status(201).json(novo);
  } catch (error) {
    console.error("Erro ao criar produto:", error);
    // retornar mensagem de erro quando possível para facilitar debug (não vazar stack)
    return res
      .status(error.status || 500)
      .json({ error: error.message || "Erro interno ao criar produto" });
  }
});

// Atualizar a flag `permiteEstoqueNegativo` para todos os produtos (PUT /permite-estoque-negativo)
// Colocado antes das rotas parametrizadas para evitar conflito com ':id'
router.put("/permite-estoque-negativo", async (req, res) => {
  try {
    const body = req.body || {};
    const valor =
      body.permiteEstoqueNegativo === undefined
        ? null
        : String(body.permiteEstoqueNegativo);
    if (valor === null)
      return res
        .status(400)
        .json({ error: "Campo permiteEstoqueNegativo obrigatório" });

    // Atualiza todos os registros na tabela `itens`
    const [updatedCount] = await Produto.update(
      { permiteEstoqueNegativo: valor },
      { where: { empresa_id: req.user.empresaId } },
    );

    return res.json({
      success: true,
      permiteEstoqueNegativo: valor,
      updated: Number(updatedCount || 0),
    });
  } catch (error) {
    console.error(
      "Erro ao atualizar permiteEstoqueNegativo globalmente:",
      error,
    );
    return res
      .status(500)
      .json({ error: "Erro interno ao atualizar flag global" });
  }
});

// Atualizar produto
router.put("/:id", async (req, res) => {
  try {
    const id = String(req.params.id);
    const data = req.body || {};
    // debug: log do payload recebido no PUT
    try {
      console.log(
        "🔔 [DEBUG] PUT /api/itens/" + id + " - payload recebido:",
        JSON.stringify({
          id: data.id,
          nome: data.nome,
          possuiImagem: !!data.imagem,
        }),
      );
    } catch (e) {}

    const produto = await consultarItens(Produto, "findOne", {
      where: { id, empresa_id: req.user.empresaId },
    });
    if (!produto)
      return res.status(404).json({ error: "Produto não encontrado" });

    // Log para debug de validade
    if (data.validade !== undefined) {
      console.log(`🔄 PUT /api/itens/${id} - Atualizando validade:`, {
        produtoId: id,
        produtoNome: produto.nome?.substring(0, 40),
        validadeRecebida: data.validade,
        validadeAtual: produto.validade,
      });
    }

    // Normalizar campo `ativo` aceitando true/false ou 'sim'/'nao' do cliente
    try {
      if (data.ativo !== undefined && data.ativo !== null) {
        if (data.ativo === true || String(data.ativo).toLowerCase() === "true")
          data.ativo = "sim";
        else if (
          data.ativo === false ||
          String(data.ativo).toLowerCase() === "false"
        )
          data.ativo = "nao";
        else {
          var s = String(data.ativo).toLowerCase();
          if (s === "sim" || s === "nao") data.ativo = s;
        }
      }
    } catch (e) {
      console.debug("Erro normalizando ativo no PUT:", e);
    }

    // Não aceitar versões/empresa arbitrárias do navegador.
    delete data.imagemVersoes;
    delete data.empresa_id;
    delete data.id;
    // Atualização cadastral nunca é uma movimentação de estoque, mesmo para clientes antigos.
    delete data.estoqueAtual;
    delete data.estoque_atual;
    for (const k of ["estoqueMinimo", "estoqueIdeal"])
      if (data[k] != null)
        data[k] = Q.numero(data[k], { naoNegativo: k !== "estoqueAtual" });
    if (data.imagem !== undefined) {
      if (data.imagem !== produto.imagem || data.imagem === null) {
        Object.assign(
          data,
          await require("../services/produtoImagens")
            .instancia()
            .preparar(req.user.empresaId, data.imagem),
        );
      }
    }

    // Se o preço foi alterado pelo cliente, registrar timestamp em `ultimoPrecoAlterado`
    try {
      if (data.preco !== undefined && data.preco !== null) {
        const novoPreco = Number(data.preco);
        const precoAtual = Number(produto.preco) || 0;
        if (!isNaN(novoPreco) && novoPreco !== precoAtual) {
          data.ultimoPrecoAlterado = new Date().toISOString();
        }
      }
    } catch (e) {
      console.debug("Erro verificando alteração de preco:", e);
    }

    // Normalizar fornecedores recebidos no update (preencher id/nome quando possível)
    try {
      if (data.fornecedores)
        data.fornecedores = await normalizeFornecedoresArray(
          data.fornecedores,
          req.user.empresaId,
        );
    } catch (e) {
      return res.status(e.status || 400).json({ error: e.message });
    }

    if (data.centroResultado)
      data.centroResultado =
        await require("../services/centrosResultado").validar(
          req.user.empresaId,
          data.centroResultado,
          produto.centroResultado,
        );
    const gravacao = await camposGravacao(Produto, data);
    const atualizado = await Produto.sequelize.transaction(
      async (transaction) => {
        const atual = await consultarItens(Produto, "findOne", {
          where: { id: produto.id, empresa_id: req.user.empresaId },
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (!atual)
          throw Object.assign(Error("Produto não encontrado."), {
            status: 404,
          });
        await atual.update(gravacao, {
          transaction,
          fields: Object.keys(gravacao),
        });
        return consultarItens(Produto, "findOne", {
          where: { id: produto.id, empresa_id: req.user.empresaId },
          transaction,
        });
      },
    );
    return res.json(atualizado);
  } catch (error) {
    console.error("Erro ao atualizar produto:", error);
    res.status(error.status || 500).json({
      error: error.status ? error.message : "Erro interno ao atualizar produto",
    });
  }
});

// Ajuste atômico e isolado por empresa. Nunca truncar nem limitar silenciosamente a zero.
router.put("/:id/estoque", async (req, res) => {
  try {
    const service = require("../services/estoqueFracionado").criar({
      Produto,
      HistoricoEstoque: require("../models/HistoricoEstoque"),
    });
    const operacao = req.body.operacao;
    const absoluto = operacao === "definir";
    if (absoluto && req.body.confirmar !== true)
      return res
        .status(400)
        .json({ error: "Confirme explicitamente o ajuste de saldo." });
    const quantidade = absoluto
      ? Q.numero(req.body.novoEstoque, { naoNegativo: true })
      : Q.numero(req.body.quantidade, { positivo: true });
    if (!["adicionar", "reduzir", "definir"].includes(operacao))
      return res.status(400).json({ error: "Operação inválida." });
    const result = await Produto.sequelize.transaction(async (transaction) => {
      const p = await service.produto(
        req.params.id,
        req.user.empresaId,
        transaction,
      );
      if (p.tipo !== "produto")
        throw Object.assign(
          Error("Serviços e planos não movimentam estoque."),
          { status: 400 },
        );
      const estoqueAnterior = Number(p.estoqueAtual || 0);
      if (
        absoluto &&
        (req.body.estoqueEsperado == null ||
          Q.numero(req.body.estoqueEsperado) !== estoqueAnterior)
      )
        throw Object.assign(
          Error(
            "O estoque mudou desde a abertura. Atualize o produto e confira o novo saldo antes de ajustar.",
          ),
          { status: 409 },
        );
      await service.mover(
        p,
        absoluto
          ? Q.subtrair(quantidade, estoqueAnterior)
          : operacao === "adicionar"
            ? quantidade
            : -quantidade,
        {
          transaction,
          operacao: "Ajuste Manual",
          observacao:
            "Ajuste " +
            operacao +
            "; usuário " +
            (req.user.id || "identificado") +
            (req.body.data
              ? "; data informada " + String(req.body.data).slice(0, 10)
              : ""),
        },
      );
      return {
        success: true,
        produto: p,
        estoqueAnterior,
        novoEstoque: Number(p.estoqueAtual),
        quantidade,
        operacao,
      };
    });
    res.json(result);
  } catch (e) {
    res
      .status(e.status || 500)
      .json({ error: e.status ? e.message : "Erro ao ajustar estoque." });
  }
});

// Buscar histórico de estoque de um produto
router.get("/:id/historico-estoque", async (req, res) => {
  try {
    const id = String(req.params.id);
    const HistoricoEstoque = require("../models/HistoricoEstoque");
    const autorizado = await Produto.findOne({
      where: { id, empresa_id: req.user.empresaId },
    });
    if (!autorizado)
      return res.status(404).json({ error: "Produto não encontrado" });
    const historico = await HistoricoEstoque.findAll({
      where: { produtoId: id },
      order: [["dataMovimento", "DESC"]],
    });
    res.json(historico);
  } catch (error) {
    console.error("Erro ao buscar histórico:", error);
    res.status(error.status || 500).json({
      error: error.status ? error.message : "Erro interno do servidor",
    });
  }
});

// Deletar produto
router.delete("/:id", async (req, res) => {
  try {
    const id = String(req.params.id);
    const produto = await Produto.findOne({
      where: { id, empresa_id: req.user.empresaId },
    });
    if (!produto)
      return res.status(404).json({ error: "Produto não encontrado" });
    await produto.destroy();
    res.json({ success: true });
  } catch (error) {
    console.error("Erro ao deletar produto:", error);
    res.status(error.status || 500).json({
      error: error.status ? error.message : "Erro interno do servidor",
    });
  }
});

// Rota para importar/migrar uma lista de produtos (POST /import)
router.post("/import", async (req, res) => {
  try {
    const lista = Array.isArray(req.body) ? req.body : req.body.produtos || [];
    if (!Array.isArray(lista) || lista.length === 0)
      return res.status(400).json({ error: "Lista vazia" });

    const results = [];
    for (const p of lista) {
      try {
        const id = p.id
          ? String(p.id)
          : String(Date.now()) + Math.floor(Math.random() * 1000);
        const existente = await consultarItens(Produto, "findOne", {
          where: { id },
        });
        if (
          existente &&
          Number(existente.empresa_id) !== Number(req.user.empresaId)
        )
          throw Object.assign(
            Error("ID de produto não disponível nesta empresa."),
            { status: 404 },
          );
        const dados = { ...p, id, empresa_id: req.user.empresaId };
        delete dados.imagemVersoes;
        if (dados.imagem !== undefined && dados.imagem !== existente?.imagem)
          Object.assign(
            dados,
            await require("../services/produtoImagens")
              .instancia()
              .preparar(req.user.empresaId, dados.imagem),
          );
        const created = !existente;
        await Produto.sequelize.transaction(async (transaction) => {
          if (existente) {
            delete dados.estoqueAtual;
            delete dados.estoque_atual;
            delete dados.id;
            await existente.update(await camposGravacao(Produto, dados), {
              transaction,
            });
          } else {
            const saldo =
              dados.estoqueAtual == null ? null : Q.numero(dados.estoqueAtual);
            const novo = await Produto.create(
              await camposGravacao(Produto, {
                ...dados,
                estoqueAtual: saldo == null ? null : 0,
              }),
              { transaction },
            );
            if (saldo)
              await require("../services/estoqueFracionado")
                .criar({
                  Produto,
                  HistoricoEstoque: require("../models/HistoricoEstoque"),
                })
                .mover(novo, saldo, {
                  transaction,
                  operacao: "Saldo inicial",
                  observacao: "Importação de cadastro",
                });
          }
        });
        results.push({ id, created: !!created });
      } catch (err) {
        console.warn("Falha ao importar item:", p && p.id, err && err.message);
      }
    }
    res.json({ success: true, imported: results.length, details: results });
  } catch (error) {
    console.error("Erro na importacao de itens:", error);
    res.status(500).json({ error: "Erro interno na importacao" });
  }
});

// Helper para interpretar strings de data em vários formatos e retornar Date ou null
function parseDateString(validadeStr) {
  if (!validadeStr) return null;
  // Se já for Date
  if (validadeStr instanceof Date) return validadeStr;

  // Tentar parsing padrão do JS
  const d1 = new Date(validadeStr);
  if (!isNaN(d1.getTime()))
    return new Date(d1.getFullYear(), d1.getMonth(), d1.getDate());

  // Tentar formato DD/MM/YYYY ou D/M/YYYY ou DD-MM-YYYY
  const m = String(validadeStr)
    .trim()
    .match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (m) {
    const day = Number(m[1]);
    const month = Number(m[2]) - 1;
    const year = Number(m[3]);
    const d2 = new Date(year, month, day);
    if (!isNaN(d2.getTime())) return d2;
  }

  return null;
}

// Helper para calcular dias entre hoje e a data de validade (aceita ISO e DD/MM/YYYY)
function calcularDiasParaValidade(validadeStr) {
  const validade = parseDateString(validadeStr);
  if (!validade) return null;
  const hoje = new Date();
  const msPorDia = 1000 * 60 * 60 * 24;
  // comparar somente a parte de datas (zerar horas)
  const v = new Date(
    validade.getFullYear(),
    validade.getMonth(),
    validade.getDate(),
  ).getTime();
  const h = new Date(
    hoje.getFullYear(),
    hoje.getMonth(),
    hoje.getDate(),
  ).getTime();
  const diff = (v - h) / msPorDia;
  return Math.ceil(diff);
}

// Normaliza thresholds: retorna { high, low } onde high >= low
function normalizarThresholds(a1, a2) {
  const n1 = Number(a1) || 0;
  const n2 = Number(a2) || 0;
  if (n1 >= n2) return { high: n1, low: n2 };
  return { high: n2, low: n1 };
}

// Calcula status de validade para um produto único
function calcularStatusProduto(
  produto,
  defaults = { firstAlert: 30, secondAlert: 15 },
) {
  const dias = calcularDiasParaValidade(produto.validade);
  if (dias === null || isNaN(dias))
    return { produto, dias: null, status: "normal", mensagem: null };

  // Se o produto possui um perfil de validade, usar os alertas dele
  let alerta1 = defaults.firstAlert;
  let alerta2 = defaults.secondAlert;
  if (
    produto.perfilValidade &&
    (produto.perfilValidade.alerta1 || produto.perfilValidade.alerta2)
  ) {
    alerta1 = produto.perfilValidade.alerta1;
    alerta2 = produto.perfilValidade.alerta2;
  }

  const { high, low } = normalizarThresholds(alerta1, alerta2);

  if (dias <= low) {
    return {
      produto,
      dias,
      status: "critical",
      mensagem: "Produto próximo ao vencimento",
    };
  }
  if (dias <= high) {
    return {
      produto,
      dias,
      status: "warning",
      mensagem: "Produto próximo do vencimento",
    };
  }

  return { produto, dias, status: "normal", mensagem: null };
}

// Rota para calcular status de validade dos produtos internos (GET)
router.get("/validade-status", (req, res) => {
  try {
    const defaults = { firstAlert: 30, secondAlert: 15 };
    const resultados = produtos.map((p) => calcularStatusProduto(p, defaults));
    res.json(resultados);
  } catch (error) {
    console.error("Erro ao calcular status de validade:", error);
    res.status(error.status || 500).json({
      error: error.status ? error.message : "Erro interno do servidor",
    });
  }
});

// Rota para calcular status de validade para uma lista de produtos enviada no body (POST)
router.post("/validade-status", (req, res) => {
  try {
    const lista = Array.isArray(req.body) ? req.body : req.body.produtos || [];
    const defaults = { firstAlert: 30, secondAlert: 15 };
    const resultados = lista.map((p) => calcularStatusProduto(p, defaults));
    res.json(resultados);
  } catch (error) {
    console.error("Erro ao calcular status de validade (POST):", error);
    res.status(error.status || 500).json({
      error: error.status ? error.message : "Erro interno do servidor",
    });
  }
});

module.exports = router;

async function salvarBloqueados(emp, list) {
  const C = require("../services/multiempresa/catalogos"),
    B = C.modelo(Produto.sequelize);
  await B.sequelize.transaction(async (transaction) => {
    await B.destroy({
      where: { empresa_id: emp, tipo: "itens-bloqueados" },
      transaction,
    });
    for (const item of list)
      await B.create(
        {
          empresa_id: emp,
          tipo: "itens-bloqueados",
          chave: C.chave(item.codigo || item.nome),
          dados: item,
        },
        { transaction },
      );
  });
  return true;
}
