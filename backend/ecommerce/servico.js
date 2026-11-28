"use strict";
const { Op } = require("sequelize"),
  crypto = require("node:crypto"),
  V = require("./validacao");
const Q = require("../../frontend/components/quantidades"),
  C = require("../../frontend/components/venda-calculos");
const { consultarItens } = require("../services/consultaItensCompativel");
const cent = C.centavos;
function criar({
  ERP,
  m = require("./modelos").modelos(ERP.sequelize),
  agora = () => new Date(),
  notificar = async (emp, p) =>
    require("../services/pushNotificationService").notificarEmpresa(
      emp,
      "ecommerce_pedido",
      { pedidoId: p.id },
    ),
  secret = process.env.ECOMMERCE_SECRET || process.env.JWT_USER_SECRET,
  midias = () => require("../services/midias").instancia(),
} = {}) {
  const db = ERP.sequelize;
  if (!m.Publicacao.associations.itemERP)
    m.Publicacao.belongsTo(ERP.Produto, {
      as: "itemERP",
      foreignKey: "produto_id",
      constraints: false,
    });
  const audit = (emp, ator, acao, alvo, dados = {}, transaction) =>
    m.Evento.create(
      { empresa_id: emp, ator: String(ator), acao, alvo: String(alvo), dados },
      { transaction },
    );
  const opts = (transaction) => ({
    transaction,
    lock: transaction?.LOCK.UPDATE,
  });
  const etag = (r) => new Date(r.updatedAt).toISOString();
  async function permitido(req) {
    if (!ERP.Usuario) return;
    const u = await ERP.Usuario.findByPk(req.user.id, {
      attributes: ["id", "permissoes"],
    });
    if (!u) throw V.fail("Usuário não encontrado.", 401);
    let p = u.permissoes;
    if (p == null || p === "") return;
    if (typeof p === "string") {
      try {
        p = JSON.parse(p);
      } catch {
        throw V.fail("Permissões inválidas.", 403);
      }
    }
    if (!Array.isArray(p)) throw V.fail("Permissões inválidas.", 403);
    if (
      p.length &&
      !p.some((v) =>
        [
          "ecommerce.gerenciar",
          "configuracao.ecommerce",
          "configuracao.geral",
          "configuracao",
        ].includes(v),
      )
    )
      throw V.fail("Sem permissão para gerenciar o E-commerce.", 403);
  }
  async function loja(emp, transaction) {
    const r = await m.Loja.findByPk(emp, opts(transaction));
    if (!r) throw V.fail("E-commerce não contratado.", 403);
    return r;
  }
  async function empresaPainel(id) {
    const p = await ERP.EmpresaPainel.findByPk(id, {
      attributes: ["id", "cnpj", "nome_fantasia"],
    });
    if (!p) throw V.fail("Empresa administrativa não encontrada.", 404);
    const cnpj = String(p.cnpj).replace(/\D/g, "");
    const rows = await ERP.Empresa.findAll({
      attributes: ["id", "cnpj"],
      where: { cnpj: { [Op.in]: [p.cnpj, cnpj] } },
    });
    if (rows.length !== 1)
      throw V.fail(
        "Vínculo entre empresa e painel precisa ser único pelo CNPJ.",
        409,
      );
    return rows[0].id;
  }
  async function contratar(emp, b, ator) {
    return db.transaction(async (t) => {
      const e = await ERP.Empresa.findByPk(emp, {
        ...opts(t),
        attributes: ["id", "nome", "email", "telefone", "endereco", "logo"],
      });
      if (!e) throw V.fail("Empresa não encontrada.", 404);
      let r = await m.Loja.findByPk(emp, opts(t));
      const s = V.slug(b.slug || r?.slug || e.nome);
      if (s.length < 3)
        throw V.fail(
          "Informe um endereço da loja com ao menos três caracteres.",
        );
      const values = {
        slug: s,
        estado: V.enumv(b.estado || r?.estado || "configurando", [
          "configurando",
          "publicado",
          "suspenso",
          "desativado",
        ]),
        plano: V.enumv(b.plano || r?.plano || "erp_ecommerce", [
          "erp",
          "ecommerce",
          "erp_ecommerce",
        ]),
        modelo: V.enumv(b.modelo || r?.modelo || "loja", [
          "loja",
          "institucional",
        ]),
      };
      if (values.estado === "publicado" && !r?.publicado)
        throw V.fail("Publique a aparência antes de liberar a loja.");
      if (!r)
        r = await m.Loja.create(
          {
            empresa_id: emp,
            ...values,
            rascunho: V.config({
              nome: e.nome,
              email: e.email,
              whatsapp: e.telefone,
              endereco:
                typeof e.endereco === "string"
                  ? e.endereco
                  : Object.values(e.endereco || {})
                      .filter((v) => typeof v === "string" && v.trim())
                      .join(", "),
            }),
          },
          { transaction: t },
        );
      else await r.update(values, { transaction: t });
      await audit(emp, ator, "contrato", emp, values, t);
      return r;
    });
  }
  const contrato = (r) => ({
    empresa_id: r.empresa_id,
    slug: r.slug,
    estado: r.estado,
    plano: r.plano,
    modelo: r.modelo,
    demo: !!r.demo,
    versao: r.versao,
  });
  async function guardar(emp, b, ator) {
    return db.transaction(async (t) => {
      const r = await loja(emp, t);
      if (b.versao !== r.versao)
        throw V.fail(
          "Outra edição foi salva. Atualize antes de continuar.",
          409,
        );
      const dados = V.config(b.dados);
      if (dados.portal) {
        const P = db.models.ClientePortalConfig;
        if (
          !P ||
          !(await P.findOne({
            where: { empresa_id: emp, slug: dados.portal, ativo: true },
            transaction: t,
            attributes: ["empresa_id"],
          }))
        )
          throw V.fail(
            "O endereço do PetHub Cliente deve ser o aplicativo ativo desta empresa.",
          );
      }
      if (
        dados.categorias_destaque.length &&
        (await m.Categoria.count({
          where: { empresa_id: emp, id: dados.categorias_destaque },
          transaction: t,
        })) !== new Set(dados.categorias_destaque).size
      )
        throw V.fail("Categoria em destaque não pertence à loja.");
      await conferirMidias(emp, [
        dados.logo,
        dados.favicon,
        dados.hero_mobile,
        dados.hero,
        ...dados.banners.flatMap((x) => [x.imagem, x.imagem_mobile]),
      ]);
      await r.update(
        { rascunho: dados, versao: r.versao + 1 },
        { transaction: t },
      );
      await audit(emp, ator, "rascunho", emp, {}, t);
      return r;
    });
  }
  async function publicar(emp, ator) {
    return db.transaction(async (t) => {
      const r = await loja(emp, t);
      if (["suspenso", "desativado"].includes(r.estado) || r.plano === "erp")
        throw V.fail("A liberação comercial está pausada.", 403);
      const cfg = V.config(r.rascunho);
      if (
        !cfg.nome ||
        (!r.demo && !cfg.whatsapp) ||
        !cfg.privacidade ||
        !cfg.politicas
      )
        throw V.fail(
          "Preencha nome, WhatsApp, privacidade e política de atendimento antes de publicar.",
        );
      if (!cfg.retirada && !cfg.entrega)
        throw V.fail("Configure uma modalidade de recebimento.");
      if (!cfg.pagamentos.length)
        throw V.fail("Configure um pagamento presencial.");
      for (const mode of ["retirada", "entrega"])
        if (
          cfg[mode] &&
          !cfg.pagamentos.some((p) => p === mode || p === "pix_presencial")
        )
          throw V.fail("Configure um pagamento compatível com " + mode + ".");
      await m.Revisao.create(
        { id: V.id(), empresa_id: emp, versao: r.versao, dados: cfg },
        { transaction: t },
      );
      await r.update(
        { publicado: cfg, estado: "publicado" },
        { transaction: t },
      );
      await audit(emp, ator, "publicar", emp, { versao: r.versao }, t);
      return r;
    });
  }
  async function recuperar(emp, id, ator) {
    const rev = await m.Revisao.findOne({ where: { id, empresa_id: emp } });
    if (!rev) throw V.fail("Versão não encontrada.", 404);
    const r = await loja(emp);
    return guardar(emp, { versao: r.versao, dados: rev.dados }, ator);
  }
  async function conferirMidias(emp, refs) {
    for (const ref of refs.filter(Boolean)) {
      if (V.local(ref).startsWith("/ecommerce/assets/")) continue;
      const r = await midias().buscar(emp, V.local(ref));
      if (!r?.publico)
        throw V.fail(
          "A imagem deve pertencer à empresa e ter sido enviada no editor público.",
        );
    }
  }
  async function produtosERP(emp, q = {}) {
    const where = { empresa_id: emp };
    if (q.busca) where.nome = { [Op.like]: "%" + V.txt(q.busca, 80) + "%" };
    return consultarItens(ERP.Produto, "findAll", {
      where,
      order: [["nome", "ASC"]],
      limit: 100,
      offset: Math.max(0, Number(q.offset) || 0),
      attributes: [
        "id",
        "nome",
        "tipo",
        "preco",
        "unidade",
        "estoqueAtual",
        "imagem",
        "codigo",
      ],
    });
  }
  async function publicarProduto(emp, id, b, ator) {
    const p = await consultarItens(ERP.Produto, "findOne", {
      where: { empresa_id: emp, id },
    });
    if (!p) throw V.fail("Item não encontrado nesta empresa.", 404);
    if (!["produto", "servico", "serviço"].includes(V.normal(p.tipo)))
      throw V.fail("Planos não são publicados como mercadoria.");
    const galeria = (b.galeria || []).slice(0, 8).map(V.local);
    await conferirMidias(emp, galeria);
    if (
      b.categoria_id &&
      !(await m.Categoria.findOne({
        where: { empresa_id: emp, id: b.categoria_id },
      }))
    )
      throw V.fail("Categoria não pertence à loja.");
    const values = {
      ativo: !!b.ativo,
      nome: V.txt(b.nome, 200) || null,
      busca: V.normal((b.nome || p.nome) + " " + (p.marca || "")),
      descricao: V.txt(b.descricao, 8000),
      galeria,
      usar_imagem_erp: b.usar_imagem_erp !== false,
      categoria_id: b.categoria_id || null,
      preco: b.preco == null || b.preco === "" ? null : V.num(b.preco),
      promocao:
        b.promocao == null || b.promocao === "" ? null : V.num(b.promocao),
      inicio: V.date(b.inicio),
      fim: V.date(b.fim),
      destaque: !!b.destaque,
    };
    if (
      values.promocao != null &&
      values.promocao > Number(values.preco ?? p.preco)
    )
      throw V.fail("Preço promocional maior que o preço base.");
    if (values.inicio && values.fim && values.inicio >= values.fim)
      throw V.fail("Período promocional inválido.");
    const [r] = await m.Publicacao.findOrCreate({
      where: { empresa_id: emp, produto_id: String(id), canal: "loja" },
      defaults: { id: V.id(), ...values },
    });
    await r.update(values);
    await audit(emp, ator, "publicacao_produto", id, { ativo: values.ativo });
    return r;
  }
  async function reservado(emp, id, t) {
    const where = {
      empresa_id: emp,
      produto_id: String(id),
      ativa: true,
      expira: { [Op.gt]: agora() },
    };
    if (t) {
      const rows = await m.Reserva.findAll({
        where,
        attributes: ["quantidade"],
        ...opts(t),
      });
      return rows.reduce((n, r) => Q.somar(n, r.quantidade), 0);
    }
    return Number((await m.Reserva.sum("quantidade", { where })) || 0);
  }
  async function produto(emp, id, t) {
    const p = await consultarItens(ERP.Produto, "findOne", {
      where: { id: String(id), empresa_id: emp },
      ...opts(t),
    });
    if (!p) throw V.fail("Produto indisponível.", 409);
    return p;
  }
  function preco(pub, p) {
    const base = Number(pub.preco ?? p.preco ?? 0);
    return pub.promocao != null &&
      (!pub.inicio || new Date(pub.inicio) <= agora()) &&
      (!pub.fim || new Date(pub.fim) > agora())
      ? Number(pub.promocao)
      : base;
  }
  async function dto(pub, p, t, saldo, slug) {
    return {
      id: pub.produto_id,
      nome: pub.nome || p.nome,
      descricao: pub.descricao || "",
      unidade: Q.unidade(p),
      tipo: V.normal(p.tipo),
      preco: preco(pub, p),
      preco_base: Number(pub.preco ?? p.preco ?? 0),
      categoria_id: pub.categoria_id,
      galeria: pub.galeria?.length
        ? pub.galeria
        : pub.usar_imagem_erp !== false && p.imagem && slug
          ? [
              "/api/loja/" +
                encodeURIComponent(slug) +
                "/produtos/" +
                encodeURIComponent(p.id) +
                "/imagem?v=" +
                V.hash(p.imagem).slice(0, 16),
            ]
          : [],
      destaque: pub.destaque,
      estoque: Math.max(
        0,
        Q.subtrair(
          p.estoqueAtual || 0,
          saldo ?? (await reservado(pub.empresa_id, p.id, t)),
        ),
      ),
    };
  }
  async function catalogo(r, q = {}) {
    const where = { empresa_id: r.empresa_id, ativo: true, canal: "loja" };
    if (q.categoria) where.categoria_id = V.txt(q.categoria, 36);
    if (q.busca) where.busca = { [Op.like]: "%" + V.normal(q.busca) + "%" };
    if (q.destaque === "1") where.destaque = true;

    const offset = Math.max(0, Math.min(100000, Number(q.offset) || 0)),
      limit = Math.max(1, Math.min(48, Number(q.limit) || 24));
    const pw = {
      empresa_id: r.empresa_id,
      [Op.or]: [
        { ativo: null },
        { ativo: { [Op.in]: ["sim", "SIM", "true", "1", "ativo", "ATIVO"] } },
      ],
    };
    if (q.estoque === "1") pw.estoqueAtual = { [Op.gt]: 0 };
    const include = [
      {
        model: ERP.Produto,
        as: "itemERP",
        required: true,
        attributes: [
          "id",
          "nome",
          "tipo",
          "preco",
          "unidade",
          "estoqueAtual",
          "imagem",
        ],
        where: pw,
      },
    ];
    const now = db.escape(agora());
    const price = db.literal(
      `CASE WHEN EcomPublicacao.promocao IS NOT NULL AND (EcomPublicacao.inicio IS NULL OR EcomPublicacao.inicio <= ${now}) AND (EcomPublicacao.fim IS NULL OR EcomPublicacao.fim >= ${now}) THEN EcomPublicacao.promocao ELSE COALESCE(EcomPublicacao.preco,itemERP.preco,0) END`,
    );
    const pubs = await m.Publicacao.findAll({
      where,
      include,
      limit,
      offset,
      order:
        q.ordem === "preco"
          ? [
              [price, "ASC"],
              ["id", "ASC"],
            ]
          : [
              ["destaque", "DESC"],
              ["busca", "ASC"],
              ["id", "ASC"],
            ],
    });
    const ids = pubs.map((p) => p.produto_id);
    const reservas = ids.length
      ? await m.Reserva.findAll({
          where: {
            empresa_id: r.empresa_id,
            produto_id: ids,
            ativa: true,
            expira: { [Op.gt]: agora() },
          },
          attributes: [
            "produto_id",
            [db.fn("SUM", db.col("quantidade")), "saldo"],
          ],
          group: ["produto_id"],
          raw: true,
        })
      : [];
    const saldo = new Map(reservas.map((x) => [x.produto_id, Number(x.saldo)]));
    let produtos = await Promise.all(
      pubs.map((p) =>
        dto(p, p.itemERP, null, saldo.get(p.produto_id) || 0, r.slug),
      ),
    );
    produtos = produtos.map((p) => ({
      ...p,
      descricao: p.descricao.slice(0, 180),
    }));
    if (q.estoque === "1")
      produtos = produtos.filter((p) => p.tipo !== "produto" || p.estoque > 0);
    return {
      produtos,
      offset,
      proxima: pubs.length === limit ? offset + limit : null,
      total: await m.Publicacao.count({
        where,
        include: [{ ...include[0], attributes: [] }],
      }),
    };
  }
  async function publicoProduto(emp, id) {
    const pub = await m.Publicacao.findOne({
      where: {
        empresa_id: emp,
        produto_id: String(id),
        ativo: true,
        canal: "loja",
      },
    });
    if (!pub) throw V.fail("Produto não encontrado.", 404);
    const p = await produto(emp, id);
    if (["nao", "false", "0", "inativo"].includes(V.normal(p.ativo)))
      throw V.fail("Produto não encontrado.", 404);
    return dto(pub, p, null, undefined, (await loja(emp)).slug);
  }
  async function categoria(emp, b, ator) {
    const values = {
      nome: V.txt(b.nome, 120),
      slug: V.slug(b.slug || b.nome),
      ordem: V.num(b.ordem || 0, 0, 999),
      imagem: V.local(b.imagem),
    };
    if (!values.nome || !values.slug)
      throw V.fail("Nome da categoria obrigatório.");
    await conferirMidias(emp, [values.imagem]);
    let r = b.id
      ? await m.Categoria.findOne({ where: { empresa_id: emp, id: b.id } })
      : null;
    if (b.id && !r) throw V.fail("Categoria não encontrada.", 404);
    if (r) await r.update(values);
    else
      r = await m.Categoria.create({ id: V.id(), empresa_id: emp, ...values });
    await audit(emp, ator, "categoria", r.id);
    return r;
  }
  function validarCupom(b) {
    const c = {
      tipo: V.enumv(b.tipo, ["percentual", "fixo", "frete"]),
      valor: V.num(b.valor || 0, 0, b.tipo === "percentual" ? 100 : 1e8),
      minimo: V.num(b.minimo || 0),
      limite: Math.floor(V.num(b.limite || 100, 1, 1e7)),
      por_cliente: Math.floor(V.num(b.por_cliente || 1, 1, 1000)),
      primeira: !!b.primeira,
      produtos: (b.produtos || []).slice(0, 100).map(String),
      categorias: (b.categorias || []).slice(0, 100).map(String),
      inicio: V.date(b.inicio),
      fim: V.date(b.fim),
    };
    return c;
  }
  async function cupom(emp, b, ator) {
    const codigo = V.txt(b.codigo, 50)
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, "");
    if (!codigo) throw V.fail("Código obrigatório.");
    let r = await m.Cupom.findOne({ where: { empresa_id: emp, codigo } });
    const values = { dados: validarCupom(b.dados), ativo: b.ativo !== false };
    if (r) await r.update(values);
    else
      r = await m.Cupom.create({
        id: V.id(),
        empresa_id: emp,
        codigo,
        ...values,
      });
    await audit(emp, ator, "cupom", r.id);
    return r;
  }
  async function calcular(r, b, t, conta) {
    if (r.modelo !== "loja")
      throw V.fail("Esta loja atende por solicitação de serviços.");
    if (!Array.isArray(b.itens) || !b.itens.length || b.itens.length > 50)
      throw V.fail("Carrinho inválido.");
    const ids = b.itens.map((i) => String(i.id));
    if (new Set(ids).size !== ids.length)
      throw V.fail("Há itens duplicados no carrinho.");
    const itens = [];
    for (const i of [...b.itens].sort((a, b) =>
      String(a.id).localeCompare(String(b.id)),
    )) {
      const p = await produto(r.empresa_id, i.id, t);
      const pub = await m.Publicacao.findOne({
        where: {
          empresa_id: r.empresa_id,
          produto_id: String(i.id),
          canal: "loja",
          ativo: true,
        },
        transaction: t,
      });
      if (
        !pub ||
        ["nao", "false", "0", "inativo"].includes(V.normal(p.ativo)) ||
        V.normal(p.tipo) !== "produto"
      )
        throw V.fail(
          "Produto indisponível. Serviços são agendados pelo aplicativo.",
          409,
        );
      const quantidade = Q.validar(i.quantidade, p, { positivo: true });
      if (Q.unidade(p) === "UN" && !Number.isInteger(quantidade))
        throw V.fail("Quantidade em UN deve ser inteira.");
      if (
        quantidade >
        Math.max(
          0,
          Q.subtrair(
            p.estoqueAtual || 0,
            await reservado(r.empresa_id, p.id, t),
          ),
        )
      )
        throw V.fail("Estoque insuficiente para " + p.nome + ".", 409);
      const d = await dto(pub, p, t);
      const valor = C.calcularItem(quantidade, d.preco, 0);
      itens.push({
        id: p.id,
        nome: d.nome,
        unidade: d.unidade,
        quantidade,
        preco: d.preco,
        total: valor.totalFinal,
        categoria_id: pub.categoria_id,
      });
    }
    const cfg = r.publicado || r.rascunho,
      cl = V.cliente(b.cliente),
      modalidade = V.enumv(b.modalidade, ["retirada", "entrega"]);
    if (!cfg[modalidade])
      throw V.fail("Modalidade de recebimento indisponível.");
    if (
      (b.forma === "retirada" && modalidade !== "retirada") ||
      (b.forma === "entrega" && modalidade !== "entrega")
    )
      throw V.fail(
        "Pagamento não é compatível com a modalidade de recebimento.",
      );
    if (!cfg.pagamentos.includes(b.forma))
      throw V.fail("Forma de pagamento indisponível.");
    const subtotal = itens.reduce((n, i) => n + cent(i.total), 0);
    let frete = 0;
    if (modalidade === "entrega") {
      if (cl.cep.length !== 8 || !cl.endereco)
        throw V.fail("Informe CEP e endereço de entrega.");
      const faixa = cfg.ceps.find((x) => cl.cep >= x.inicio && cl.cep <= x.fim);
      if (cfg.ceps.length && !faixa)
        throw V.fail("CEP fora da área de entrega.");
      frete = cent(faixa?.valor ?? cfg.frete);
      if (cfg.frete_gratis > 0 && subtotal >= cent(cfg.frete_gratis)) frete = 0;
    }
    let desconto = 0,
      cupom = null;
    if (b.cupom) {
      cupom = await m.Cupom.findOne({
        where: {
          empresa_id: r.empresa_id,
          codigo: V.txt(b.cupom, 50).toUpperCase(),
          ativo: true,
        },
        ...opts(t),
      });
      if (!cupom) throw V.fail("Cupom inválido.");
      const c = cupom.dados;
      if (
        (c.inicio && new Date(c.inicio) > agora()) ||
        (c.fim && new Date(c.fim) < agora()) ||
        subtotal < cent(c.minimo)
      )
        throw V.fail("Cupom não aplicável neste pedido.");
      if (!conta) throw V.fail("Entre na sua conta para utilizar cupons.");
      const elegiveis = {
        empresa_id: r.empresa_id,
        cupom_id: cupom.id,
        [Op.or]: [
          { estado: { [Op.in]: ["confirmado", "concluido"] } },
          { estado: "aguardando", expira: { [Op.gt]: agora() } },
        ],
      };
      if (
        (await m.Pedido.count({ where: elegiveis, transaction: t })) >=
          c.limite ||
        (await m.Pedido.count({
          where: { ...elegiveis, conta_id: conta.id },
          transaction: t,
        })) >= c.por_cliente
      )
        throw V.fail("Limite de utilização do cupom atingido.");
      if (
        c.primeira &&
        (await m.Pedido.count({
          where: {
            empresa_id: r.empresa_id,
            conta_id: conta.id,
            [Op.or]: [
              { estado: { [Op.in]: ["confirmado", "concluido"] } },
              { estado: "aguardando", expira: { [Op.gt]: agora() } },
            ],
          },
          transaction: t,
        }))
      )
        throw V.fail("Cupom válido somente no primeiro pedido.");
      const base = itens
        .filter(
          (i) =>
            (!c.produtos.length || c.produtos.includes(i.id)) &&
            (!c.categorias.length || c.categorias.includes(i.categoria_id)),
        )
        .reduce((n, i) => n + cent(i.total), 0);
      if (!base) throw V.fail("Cupom não se aplica aos produtos selecionados.");
      if (c.tipo === "frete") frete = 0;
      else
        desconto = Math.min(
          base,
          c.tipo === "fixo"
            ? cent(c.valor)
            : Math.floor((base * c.valor) / 100 + 0.5),
        );
    }
    const valores = {
      itens,
      subtotal: subtotal / 100,
      desconto: desconto / 100,
      frete: frete / 100,
      total: (subtotal - desconto + frete) / 100,
      cupom_id: cupom?.id,
      cliente: cl,
      modalidade,
      forma: b.forma,
    };
    return {
      ...valores,
      cotacao_id: V.hash(
        JSON.stringify({
          empresa: r.empresa_id,
          itens,
          total: valores.total,
          frete: valores.frete,
          desconto: valores.desconto,
          cupom_id: valores.cupom_id,
        }),
      ),
    };
  }
  function token(r) {
    if (!secret || secret.length < 32)
      throw V.fail(
        "Configure ECOMMERCE_SECRET com pelo menos 32 caracteres.",
        503,
      );
    return crypto
      .createHmac("sha256", secret)
      .update("pedido:" + r.empresa_id + ":" + r.id + ":" + r.chave)
      .digest("hex");
  }
  function pedidoDTO(r, publico = false) {
    const d = {
      id: r.id,
      estado:
        r.estado === "aguardando" && new Date(r.expira) <= agora()
          ? "expirado"
          : r.estado,
      pagamento: r.pagamento,
      entrega: r.entrega,
      itens: r.itens,
      total: Number(r.total),
      desconto: Number(r.desconto),
      frete: Number(r.frete),
      expira: r.expira,
      criado: r.createdAt,
      demo: r.demo,
      dados: r.dados,
    };
    if (!publico)
      Object.assign(d, {
        venda_id: r.venda_id,
        receber_id: r.receber_id,
        conta_id: r.conta_id,
      });
    return d;
  }
  async function pedido(r, b, conta) {
    if (r.estado !== "publicado" || r.plano === "erp")
      throw V.fail("Loja indisponível.", 403);
    const chave = V.txt(b.chave, 100);
    if (!/^[a-zA-Z0-9_-]{16,100}$/.test(chave))
      throw V.fail("Chave de envio inválida.");
    const digest = V.hash(
      JSON.stringify({
        itens: b.itens,
        cliente: b.cliente,
        forma: b.forma,
        modalidade: b.modalidade,
        cupom: b.cupom || "",
        conta: conta?.id || null,
      }),
    );
    return db.transaction(async (t) => {
      r = await loja(r.empresa_id, t);
      if (r.estado !== "publicado") throw V.fail("Loja indisponível.", 403);
      let p = await m.Pedido.findOne({
        where: { empresa_id: r.empresa_id, chave },
        ...opts(t),
      });
      if (p) {
        if (p.hash !== digest)
          throw V.fail("Este envio já foi utilizado com outros dados.", 409);
        return { pedido: pedidoDTO(p, true), token: token(p) };
      }
      const c = await calcular(r, b, t, conta);
      if (b.cotacao_id && b.cotacao_id !== c.cotacao_id)
        throw V.fail(
          "Os valores mudaram. Revise o pedido novamente antes de enviar.",
          409,
        );
      const id = V.id(),
        tok = token({ empresa_id: r.empresa_id, id, chave });
      p = await m.Pedido.create(
        {
          id,
          empresa_id: r.empresa_id,
          chave,
          hash: digest,
          token_hash: V.hash(tok),
          conta_id: conta?.id || null,
          dados: {
            cliente: c.cliente,
            modalidade: c.modalidade,
            forma: c.forma,
          },
          itens: c.itens,
          total: c.total,
          desconto: c.desconto,
          frete: c.frete,
          cupom_id: c.cupom_id,
          expira: new Date(+agora() + r.reserva_minutos * 60000),
          demo: r.demo,
        },
        { transaction: t },
      );
      for (const i of c.itens)
        await m.Reserva.create(
          {
            id: V.id(),
            empresa_id: r.empresa_id,
            pedido_id: p.id,
            produto_id: i.id,
            quantidade: i.quantidade,
            expira: p.expira,
          },
          { transaction: t },
        );
      await audit(
        r.empresa_id,
        "consumidor",
        "novo_pedido",
        p.id,
        { demo: r.demo },
        t,
      );
      t.afterCommit(() => {
        Promise.resolve(notificar(r.empresa_id, p)).catch(() => {});
      });
      return { pedido: pedidoDTO(p, true), token: tok };
    });
  }
  async function mudarPedido(emp, id, b, ator) {
    if (b.acao === "pagamento") {
      const p = await m.Pedido.findOne({ where: { id, empresa_id: emp } });
      if (!p) throw V.fail("Pedido não encontrado.", 404);
      if (!p.demo) {
        if (!p.receber_id) throw V.fail("Confirme o pedido antes.");
        const r = await ERP.ContaReceber.findOne({
          where: { id: p.receber_id, empresa_id: emp },
        });
        if (p.pagamento === "pago") return pedidoDTO(p);
        await require("./financeiro").receber(
          api,
          emp,
          p.receber_id,
          {
            valorRecebido: Math.max(0, Number(r.valor) - Number(r.valorPago)),
            formaPagamento: p.dados.forma,
          },
          ator,
        );
        return pedidoDTO(await m.Pedido.findByPk(id));
      }
    }
    return db.transaction(async (t) => {
      const r = await loja(emp, t),
        o = { transaction: t, ecommerce: true };
      const p = await m.Pedido.findOne({
        where: { id, empresa_id: emp },
        ...opts(t),
      });
      if (!p) throw V.fail("Pedido não encontrado.", 404);
      if (["cancelado", "expirado"].includes(p.estado))
        throw V.fail("Pedido encerrado.", 409);
      if (b.acao === "confirmar") {
        if (p.estado !== "aguardando") return pedidoDTO(p);
        if (new Date(p.expira) <= agora())
          throw V.fail(
            "Reserva expirada. Peça ao consumidor para refazer o pedido.",
            409,
          );
        for (const i of p.itens) await produto(emp, i.id, t);
        await m.Reserva.update(
          { ativa: false },
          { where: { pedido_id: id, empresa_id: emp }, transaction: t },
        );
        if (!r.demo) {
          const custos = new Map();
          const stock = require("../services/estoqueFracionado").criar(ERP);
          for (const i of p.itens) {
            const pr = await produto(emp, i.id, t);
            custos.set(i.id, {
              custoBase: Number(pr.custoBase) || 0,
              codigoComercial: pr.codigoComercial,
            });
            if (["nao", "false", "0", "inativo"].includes(V.normal(pr.ativo)))
              throw V.fail(
                "O item foi desativado. Confira o cadastro antes de confirmar.",
                409,
              );
            if (Number(pr.estoqueAtual) < i.quantidade)
              throw V.fail("Estoque insuficiente.", 409);
            await stock.mover(pr, -i.quantidade, {
              transaction: t,
              operacao: "E-commerce",
              observacao: "Pedido " + id,
            });
          }
          const itens = p.itens.map((i) => ({
            produto: {
              id: i.id,
              nome: i.nome,
              tipo: "produto",
              unidade: i.unidade,
              ...custos.get(i.id),
            },
            quantidade: i.quantidade,
            valorUnitario: i.preco,
            desconto: 0,
            totalBruto: i.total,
            totalFinal: i.total,
          }));
          const venda = await ERP.Venda.create(
            {
              empresa_id: emp,
              cliente: p.dados.cliente.nome,
              itens,
              totais: {
                bruto: itens.reduce((n, i) => n + cent(i.totalBruto), 0) / 100,
                desconto: Number(p.desconto),
                acrescimo: Number(p.frete),
                final: Number(p.total),
              },
              status: "pendente",
              totalPago: 0,
              pagamentos: [],
              estoqueProcessado: true,
              observacoes: "E-commerce: " + id,
              status_fiscal: "nao_aplicavel",
              modo_emissao: "manual",
              indicador_presenca: 2,
            },
            o,
          );
          const hoje = new Intl.DateTimeFormat("en-CA", {
            timeZone: "America/Sao_Paulo",
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
          }).format(agora());
          const receber = await ERP.ContaReceber.create(
            {
              empresa_id: emp,
              clienteNome: p.dados.cliente.nome,
              descricao: "Pedido online " + id,
              documentoOrigem: "ecommerce:" + id,
              valor: p.total,
              valorPago: 0,
              status: "pendente",
              dataEmissao: hoje,
              dataVencimento: hoje,
            },
            o,
          );
          await p.update({ venda_id: venda.id, receber_id: receber.id }, o);
        }
        await p.update({ estado: "confirmado" }, o);
      } else if (["cancelar", "estornar"].includes(b.acao)) {
        if (["pago", "parcial"].includes(p.pagamento) && b.acao !== "estornar")
          throw V.fail(
            "Pagamento recebido: faça a devolução financeira pelo fluxo de estorno antes de cancelar.",
            409,
          );
        if (b.acao === "estornar" && b.confirmarEstorno !== true)
          throw V.fail(
            "Confirme que o valor recebido já foi devolvido ao consumidor.",
          );
        if (p.venda_id && !p.demo)
          for (const i of p.itens) await produto(emp, i.id, t);
        await m.Reserva.update(
          { ativa: false },
          { where: { pedido_id: id, empresa_id: emp }, transaction: t },
        );
        if (p.venda_id && !p.demo) {
          const stock = require("../services/estoqueFracionado").criar(ERP);
          for (const i of p.itens)
            await stock.mover(await produto(emp, i.id, t), i.quantidade, {
              transaction: t,
              operacao: "Estorno e-commerce",
              observacao: "Cancelamento " + id,
            });
          const venda = await ERP.Venda.findOne({
            where: { id: p.venda_id, empresa_id: emp },
            ...o,
            lock: t.LOCK.UPDATE,
          });
          const devolvido = Number(venda.totalPago) || 0;
          await venda.update(
            {
              status: "cancelado",
              totalPago: 0,
              pagamentos: [
                ...(venda.pagamentos || []),
                ...(devolvido > 0
                  ? [
                      {
                        forma: "devolucao_manual",
                        valor: -devolvido,
                        origem: "estorno_ecommerce",
                        data: agora(),
                        motivo: V.txt(b.motivo, 500),
                      },
                    ]
                  : []),
              ],
            },
            o,
          );
          if (devolvido > 0)
            await audit(
              emp,
              ator,
              "valor_devolvido",
              id,
              { valor: devolvido, motivo: V.txt(b.motivo, 500) },
              t,
            );
          await ERP.ContaReceber.update(
            { status: "cancelado", valorPago: 0 },
            { where: { id: p.receber_id, empresa_id: emp }, ...o },
          );
        }
        await p.update(
          {
            estado: "cancelado",
            pagamento: b.acao === "estornar" ? "estornado" : p.pagamento,
          },
          o,
        );
      } else if (b.acao === "pagamento") {
        if (p.estado !== "confirmado")
          throw V.fail("Confirme o pedido antes de registrar o recebimento.");
        if (p.pagamento !== "pago") {
          if (!p.demo) {
            await ERP.ContaReceber.update(
              {
                status: "pago",
                valorPago: p.total,
                dataPagamento: agora().toISOString().slice(0, 10),
              },
              { where: { id: p.receber_id, empresa_id: emp }, ...o },
            );
            await ERP.Venda.update(
              {
                status: "pago",
                totalPago: p.total,
                pagamentos: [
                  {
                    forma: p.dados.forma,
                    valor: Number(p.total),
                    origem: "ecommerce",
                  },
                ],
              },
              { where: { id: p.venda_id, empresa_id: emp }, ...o },
            );
          }
          await p.update({ pagamento: "pago" }, o);
        }
      } else if (b.acao === "concluir") {
        if (
          p.estado !== "confirmado" ||
          p.pagamento !== "pago" ||
          p.entrega !== "entregue"
        )
          throw V.fail("Conclua o recebimento e a entrega antes de finalizar.");
        await p.update({ estado: "concluido" }, o);
      } else if (b.acao === "entrega") {
        if (p.estado !== "confirmado") throw V.fail("Confirme o pedido antes.");
        await p.update(
          {
            entrega: V.enumv(b.entrega, [
              "preparando",
              "pronto",
              "em_rota",
              "entregue",
            ]),
          },
          o,
        );
      } else throw V.fail("Ação inválida.");
      await audit(
        emp,
        ator,
        b.acao,
        id,
        { estado: p.estado, pagamento: p.pagamento, entrega: p.entrega },
        t,
      );
      return pedidoDTO(p);
    });
  }
  async function listarPedidos(emp, q = {}) {
    const where = { empresa_id: emp };
    if (q.busca) {
      const term = "%" + V.txt(q.busca, 80) + "%";
      where[Op.or] = [
        { id: { [Op.like]: term } },
        db.where(db.json("dados.cliente.nome"), { [Op.like]: term }),
      ];
    }
    if (q.estado)
      where.estado = V.enumv(q.estado, [
        "aguardando",
        "confirmado",
        "concluido",
        "cancelado",
        "expirado",
      ]);
    if (q.inicio || q.fim)
      where.createdAt = {
        ...(q.inicio ? { [Op.gte]: V.limite(q.inicio) } : {}),
        ...(q.fim ? { [Op.lte]: V.limite(q.fim, true) } : {}),
      };
    await m.Pedido.update(
      { estado: "expirado" },
      {
        where: {
          empresa_id: emp,
          estado: "aguardando",
          expira: { [Op.lte]: agora() },
        },
      },
    );
    return (
      await m.Pedido.findAll({
        where,
        order: [["createdAt", "DESC"]],
        limit: 50,
        offset: Math.max(0, Number(q.offset) || 0),
      })
    ).map((p) => pedidoDTO(p));
  }
  async function resumo(emp) {
    const where = { empresa_id: emp };
    const [pedidos, pendentes, recebido, confirmado] = await Promise.all([
      m.Pedido.count({ where }),
      m.Pedido.count({
        where: { ...where, estado: "aguardando", expira: { [Op.gt]: agora() } },
      }),
      m.Pedido.sum("total", {
        where: { ...where, pagamento: "pago", demo: false },
      }),
      m.Pedido.sum("total", {
        where: {
          ...where,
          estado: { [Op.in]: ["confirmado", "concluido"] },
          demo: false,
        },
      }),
    ]);
    return {
      pedidos,
      pendentes,
      recebido: Number(recebido || 0),
      confirmado: Number(confirmado || 0),
    };
  }
  const api = {
    ERP,
    m,
    db,
    agora,
    permitido,
    loja,
    contrato,
    empresaPainel,
    contratar,
    guardar,
    publicar,
    recuperar,
    produtosERP,
    publicarProduto,
    catalogo,
    publicoProduto,
    categoria,
    cupom,
    calcular,
    pedido,
    mudarPedido,
    listarPedidos,
    resumo,
    audit,
    reservado,
    pedidoDTO,
    produto,
    etag,
  };
  return api;
}
module.exports = { criar };
