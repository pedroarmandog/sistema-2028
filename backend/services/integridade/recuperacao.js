"use strict";
const { consultarItens } = require("../consultaItensCompativel");
const crypto = require("node:crypto"),
  Q = require("../../../frontend/components/quantidades");
const hash = (x) =>
  crypto.createHash("sha256").update(JSON.stringify(x)).digest("hex");
const fail = (m, status = 409) => Object.assign(Error(m), { status });
function criar({ Produto, HistoricoEstoque }) {
  async function evidencias(p, transaction) {
    const rows = await HistoricoEstoque.findAll({
      where: { produtoId: p.id },
      order: [["id", "ASC"]],
      transaction,
    });
    const movimentos = rows.map((x) => ({
      id: x.id,
      antes: x.estoqueAnterior,
      delta: x.quantidade,
      depois: x.novoEstoque,
    }));
    let cadeia = true;
    for (let i = 0; i < movimentos.length; i++) {
      const x = movimentos[i];
      if (
        x.antes == null ||
        x.depois == null ||
        x.delta == null ||
        Q.somar(x.antes, x.delta) !== Q.numero(x.depois) ||
        (i && Q.numero(movimentos[i - 1].depois) !== Q.numero(x.antes))
      )
        cadeia = false;
    }
    return {
      movimentos,
      cadeia,
      hash: hash({
        id: p.id,
        empresa: p.empresa_id,
        saldo: p.estoqueAtual,
        versao: p.updatedAt?.toISOString(),
        movimentos,
      }),
    };
  }
  async function auditar(empresa) {
    const itens = [];
    let offset = 0;
    while (true) {
      const batch = await consultarItens(Produto, "findAll", {
        where: { empresa_id: empresa, tipo: "produto" },
        order: [["id", "ASC"]],
        limit: 500,
        offset,
      });
      if (!batch.length) break;
      for (const p of batch) {
        const e = await evidencias(p),
          ultimo = e.movimentos.at(-1),
          diverge =
            ultimo && Q.numero(p.estoqueAtual ?? 0) !== Q.numero(ultimo.depois);
        if (!e.movimentos.length || !e.cadeia || diverge)
          itens.push({
            empresaId: empresa,
            produtoId: p.id,
            nome: p.nome,
            saldoAtual: p.estoqueAtual,
            ultimoSaldoRegistrado: ultimo?.depois ?? null,
            cadeiaCompleta: e.cadeia && e.movimentos.length > 0,
            motivo: !e.movimentos.length
              ? "sem_historico"
              : !e.cadeia
                ? "historico_descontinuo"
                : "saldo_diverge_do_ultimo_movimento",
            evidenciaHash: e.hash,
            recuperacaoAutomatica: false,
          });
      }
      offset += batch.length;
      if (batch.length < 500) break;
    }
    return {
      empresaId: empresa,
      somenteLeitura: true,
      geradoEm: new Date().toISOString(),
      itens,
    };
  }
  async function aplicar(empresa, plano) {
    if (
      !plano ||
      plano.confirmacao !== "APLICAR" ||
      !plano.responsavel ||
      !plano.evidenciaExterna ||
      String(plano.evidenciaExterna).trim().length < 8
    )
      throw fail(
        "Exija aprovação identificada e referência de inventário, documento ou backup verificado.",
        400,
      );
    if (String(plano.empresaId) !== String(empresa))
      throw fail("Empresa do plano não corresponde ao escopo.", 403);
    if (!/^[A-Z0-9_-]{8,80}$/i.test(plano.id || ""))
      throw fail("ID de plano inválido.", 400);
    const destino = Q.numero(plano.saldoConferido, { naoNegativo: true });
    return Produto.sequelize.transaction(async (transaction) => {
      const p = await consultarItens(Produto, "findOne", {
        where: { id: plano.produtoId, empresa_id: empresa, tipo: "produto" },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!p) throw fail("Produto não encontrado nesta empresa.", 404);
      const marcador = "Plano de recuperação " + plano.id + ";";
      const anteriores = await HistoricoEstoque.findAll({
        where: { produtoId: p.id },
        attributes: ["id", "observacao"],
        transaction,
      });
      if (
        anteriores.some((h) => String(h.observacao || "").startsWith(marcador))
      )
        return { aplicado: false, jaAplicado: true };
      const e = await evidencias(p, transaction);
      if (e.hash !== plano.evidenciaHash)
        throw fail(
          "O saldo ou o histórico mudou. Audite e aprove um novo plano.",
        );
      await require("../estoqueFracionado")
        .criar({ Produto, HistoricoEstoque })
        .mover(p, Q.subtrair(destino, p.estoqueAtual ?? 0), {
          transaction,
          operacao: "Recuperação auditada",
          observacao:
            marcador +
            " responsável=" +
            String(plano.responsavel).slice(0, 100) +
            "; evidência=" +
            String(plano.evidenciaExterna).slice(0, 500),
        });
      return { aplicado: true, produtoId: p.id, saldoConferido: destino };
    });
  }
  return { auditar, aplicar };
}
module.exports = { criar };
