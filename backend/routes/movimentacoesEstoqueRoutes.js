"use strict";
const express = require("express");
const crypto = require("node:crypto");
const Q = require("../../frontend/components/quantidades");
const C = require("../../frontend/components/venda-calculos");
const { consultarItens } = require("../services/consultaItensCompativel");
const erro = (m, status = 400) => Object.assign(Error(m), { status });
const concluido = (s) => /final|conclu/i.test(s || "");
function criarRotas(models) {
  const { Entrada, Saida, Produto, HistoricoEstoque } = models,
    db = Produto.sequelize;
  const stock = require("../services/estoqueFracionado").criar({
    Produto,
    HistoricoEstoque,
  });
  const financeiro = require("../services/contasPagar").criar({ Entrada });
  const r = express.Router();
  const handle = (fn) => async (req, res) => {
    try {
      if (!req.user?.empresaId) throw erro("Empresa não identificada.", 403);
      await fn(req, res);
    } catch (e) {
      console.error("[Movimentação estoque]", req.documentoFiscal || req.body?.xmlOriginalBase64 ? e.name : e.message);
      res
        .status(e.status || 500)
        .json({
          error: e.status
            ? e.message
            : "Não foi possível concluir a movimentação.",
          erro: e.status
            ? e.message
            : "Não foi possível concluir a movimentação.",
        });
    }
  };
  for (const [name, Model, sinal] of [
    ["entrada", Entrada, 1],
    ["saida", Saida, -1],
  ]) {
    const base = "/" + name + "/manual";
    const financeiroExplicito = req => name === "entrada" && (req.query.financeiro === "1" || req.body?.origemFinanceira === "contas-a-pagar");
    const financeiroLegado = req => name === "entrada" && !Object.hasOwn(req.body || {}, "itens") && !Object.hasOwn(req.body || {}, "items") &&
      (req.method === "POST" ? req.body?.valorTotal != null && req.body?.fornecedor :
        ["pagamentos", "valorTotal", "fornecedor", "dataEntrada", "dataEmissao"].some(k => Object.hasOwn(req.body || {}, k)));
    r.get(base, handle(async (req, res) => {
      res.set("Cache-Control", "private, no-store");
      res.json(financeiroExplicito(req) ? await financeiro.listar(req.user.empresaId) :
        await Model.findAll({ where: { empresa_id: req.user.empresaId }, order: [["id", "DESC"]] }));
    }));
    r.get(base + "/:id", handle(async (req, res) => {
      const row = financeiroExplicito(req) ? await financeiro.registro(req.params.id, req.user.empresaId) :
        await Model.findOne({ where: { id: req.params.id, empresa_id: req.user.empresaId } });
      if (!row) throw erro("Movimentação não encontrada.", 404);
      res.json(financeiroExplicito(req) ? require("../services/contasPagar").financeiro(row) : row);
    }));
    async function gravar(req, res) {
      const emp = req.user.empresaId;
      if (financeiroExplicito(req) || financeiroLegado(req)) {
        const saved = await financeiro.salvar(emp, req.body, req.params.id);
        return res.status(req.params.id ? 200 : 201).json(saved);
      }
      const fiscal = name === "entrada" && (req.documentoFiscal || req.body?.xmlOriginalBase64)
        ? require("../services/entradaFiscal").criar(models) : null;
      let documento = req.documentoFiscal;
      if (fiscal) {
        let permitido = false;
        await require("../middleware/exigePermissao").exigePermissao("compras.entrada")(req,res,()=>{permitido=true;});
        if (!permitido) return;
        documento ||= await require("../services/entradaFiscal").analisar(require("../services/entradaFiscal").original(req.body.xmlOriginalBase64));
        await fiscal.preparar();
      }
      const saved = await db.transaction(async (transaction) => {
        let row = req.params.id
          ? await Model.findOne({
              where: { id: req.params.id, empresa_id: emp },
              transaction,
              lock: transaction.LOCK.UPDATE,
            })
          : null;
        if (req.params.id && !row)
          throw erro("Movimentação não encontrada.", 404);
        if (fiscal && !row) {
          if (models.Empresa) await models.Empresa.findByPk(emp,{transaction,lock:transaction.LOCK.UPDATE});
          const existente = await Model.findOne({where:{empresa_id:emp,chaveAcesso:documento.chave},transaction});
          if (existente) throw erro("Esta chave já possui entrada cadastrada. Atualize a lista para abrir a entrada existente.",409);
        }
        if (row && concluido(row.situacao)) {
          if (!row.estoqueProcessado)
            throw erro(
              "Movimentação anterior à atualização: confira o estoque antes de alterar.",
              409,
            );
          const assinatura = (it) =>
            JSON.stringify([
              String(
                it.matchedId ||
                  it.produtoId ||
                  it.id ||
                  it.produto?.id ||
                  it.codigo,
              ),
              Q.numero(it.quantidade ?? it.qty ?? it.qtd),
              Q.numero(it.fator ?? 1),
              it.unitario == null && it.custo == null
                ? null
                : C.centavos(it.unitario ?? it.custo),
            ]);
          const iguais =
            !req.body.itens ||
            JSON.stringify(req.body.itens.map(assinatura)) ===
              JSON.stringify((row.itens || []).map(assinatura));
          if (
            req.method === "PUT" &&
            iguais &&
            concluido(req.body.situacao || req.body.status)
          )
            return {
              ...row.toJSON(),
              estoqueProcessado: true,
              updatedProducts: [],
            };
          throw erro(
            "Movimentação finalizada. Estorne antes de lançar outra.",
            409,
          );
        }
        const data = { ...(row?.toJSON() || {}), ...req.body };
        if (fiscal) {
          fiscal.conferir(data,documento);
          if (row) fiscal.conferir(row,documento,{vincular:true});
          data.chaveAcesso = documento.chave;
          data.numero = documento.numero;
          data.serie = documento.serie;
          await fiscal.fornecedor(emp,documento,transaction);
        }
        delete data.xmlOriginalBase64;
        delete data.id;
        delete data.empresa_id;
        delete data.estoqueProcessado;
        data.empresa_id = emp;
        data.situacao = data.situacao || data.status || "pendente";
        data.observacao = data.observacao || data.observacoes || null;
        data.categoriaFinanceira =
          data.categoriaFinanceira ||
          data.tipoEntrada ||
          data.tipoSaida ||
          null;
        data.dataEmissao = data.dataEmissao || data.data || null;
        data.itens = data.itens || data.items || [];
        if (!Array.isArray(data.itens) || data.itens.length > 1000)
          throw erro("Itens inválidos.");
        if (concluido(data.situacao) && !data.itens.length)
          throw erro("Adicione itens à movimentação.");
        const updated = [],
          converted = [];
        if (concluido(data.situacao))
          for (const it of data.itens) {
            let p;
            const id = it.matchedId || it.produtoId || it.id || it.produto?.id;
            if (id)
              p = await consultarItens(Produto, "findOne", {
                where: { id: String(id), empresa_id: emp },
                transaction,
                lock: transaction.LOCK.UPDATE,
              });
            if (!p && it.codigo)
              p = await consultarItens(Produto, "findOne", {
                where: { codigo: String(it.codigo), empresa_id: emp },
                transaction,
                lock: transaction.LOCK.UPDATE,
              });
            if (
              !p &&
              id &&
              !(name === "entrada" && !it.matchedId && !it.produtoId)
            )
              throw erro("Produto não encontrado nesta empresa.", 404);
            const qtd = Q.numero(it.quantidade ?? it.qty ?? it.qtd, {
                positivo: true,
              }),
              fator = Q.numero(it.fator ?? 1, { positivo: true });
            // XML permite até dez casas no unitário. O cadastro de custo usa centavos;
            // o documento fiscal original continua intocado no armazenamento fiscal.
            let custo = it.unitario ?? it.custo ?? null;
            if (custo != null && custo !== "") {
              try { custo = C.centavos(custo) / 100; }
              catch { throw erro("Custo da embalagem inválido."); }
            }
            const entrada = Q.embalagem(qtd, fator, custo);
            const peso = name === "entrada" ? entrada.quantidade : qtd;
            if (
              name === "entrada" &&
              it.entEstoque != null &&
              it.entEstoque !== "" &&
              Q.numero(it.entEstoque) !== peso
            )
              throw erro(
                "Entrada em estoque deve corresponder à quantidade × fator.",
              );
            if (!p) {
              if (name !== "entrada")
                throw erro("Produto não encontrado.", 404);
              const nome = String(
                it.descricao || it.nome || it.xProd || "",
              ).trim();
              if (!nome) throw erro("Nome do produto obrigatório.");
              const unidade = Q.unidade(it.unidade || it.un || "UN");
              p = await Produto.create(
                {
                  id: crypto.randomUUID(),
                  nome,
                  codigo: it.codigo || null,
                  empresa_id: emp,
                  tipo: "produto",
                  finalidade: "revenda",
                  unidade,
                  custoBase: entrada.custoKg,
                  preco:
                    it.precoVenda != null
                      ? C.centavos(it.precoVenda) / 100
                      : unidade === "KG"
                        ? null
                        : C.centavos(it.preco ?? it.unitario ?? it.custo ?? 0) /
                          100,
                  estoqueAtual: 0,
                  ncm: it.ncm || null,
                },
                { transaction },
              );
            }
            if (p.tipo !== "produto")
              throw erro("Somente produtos físicos movimentam estoque.");
            await stock.mover(p, sinal * peso, {
              transaction,
              operacao: name === "entrada" ? "Entrada" : "Saída",
              observacao: "Movimentação " + name + " #" + (row?.id || "nova"),
            });
            if (name === "entrada") {
              const patch = { fatorCompra: String(fator) };
              if (entrada.custoKg != null) patch.custoBase = entrada.custoKg;
              await p.update(patch, { transaction });
            }
            converted.push({
              ...it,
              matchedId: p.id,
              produtoId: p.id,
              unidade: Q.unidade(p),
              quantidade: qtd,
              fator,
              entEstoque: peso,
              custoPorKg: entrada.custoKg,
            });
            updated.push(p.toJSON());
          }
        if (converted.length) data.itens = converted;
        if (!row)
          row = await Model.create(
            { ...data, estoqueProcessado: concluido(data.situacao) },
            { transaction },
          );
        else
          await row.update(
            { ...data, estoqueProcessado: concluido(data.situacao) },
            { transaction },
          );
        if (fiscal) await fiscal.gravar(emp,row.id,documento,transaction);
        return {
          ...row.toJSON(),
          updatedProducts: updated,
          estoqueProcessado: !!row.estoqueProcessado,
        };
      });
      res.status(req.params.id ? 200 : 201).json(saved);
    }
    if (name === "entrada") r.gravarEntrada = gravar;
    r.post(base, handle(gravar));
    r.put(base + "/:id", handle(gravar));
    r.delete(
      base + "/:id",
      handle(async (req, res) => {
        if (financeiroExplicito(req)) return res.json(await financeiro.excluir(req.user.empresaId, req.params.id));
        const resultado = await db.transaction(async (transaction) => {
          const row = await Model.findOne({
            where: { id: req.params.id, empresa_id: req.user.empresaId },
            transaction,
            lock: transaction.LOCK.UPDATE,
          });
          if (!row) throw erro("Movimentação não encontrada.", 404);
          // O saldo das entradas legadas pode ter sido lançado fora deste fluxo.
          // Sem marcador transacional, excluir apenas o registro; nunca adivinhar estorno.
          const legada = name === "entrada" && concluido(row.situacao) && !row.estoqueProcessado;
          if (name !== "entrada" && concluido(row.situacao) && !row.estoqueProcessado)
            throw erro("Movimentação anterior à atualização: confira o estoque antes de excluir.",409);
          if (row.estoqueProcessado)
            for (const it of row.itens || []) {
              const p = await stock.produto(
                it.produtoId || it.matchedId,
                req.user.empresaId,
                transaction,
              );
              await stock.mover(
                p,
                -sinal *
                  Q.numero(it.entEstoque ?? it.quantidade, { positivo: true }),
                {
                  transaction,
                  operacao: "Estorno de " + name,
                  observacao: "Movimentação #" + row.id,
                },
              );
            }
          await row.destroy({ transaction });
          return {success:true, estoqueProcessado:!legada, estoquePreservado:legada,
            entradaLegada:legada, mensagem:legada
              ? "Entrada antiga excluída. O estoque atual foi mantido, pois não há rastreio confiável para estornar esta nota."
              : "Movimentação excluída com sucesso."};
        });
        res.json(resultado);
      }),
    );
  }
  return r;
}
module.exports = { criarRotas };
