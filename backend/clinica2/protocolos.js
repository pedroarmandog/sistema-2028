"use strict";
const V = require("./validacao");
function instalar(s) {
  s.aplicarEtapa = async (ctx, idxId, numero, aplicacao, t) => {
    const { idx, ag, row } = await s.lerRegistro(ctx, idxId, t);
    if (
      idx.tipo !== "protocolo" ||
      idx.estado === "cancelado" ||
      idx.pet_id !== aplicacao.petId
    )
      throw V.falha("Protocolo indisponível.", 409);
    const datas = (row.dados.datas || []).map((x) => ({ ...x })),
      pos = V.inteiro(numero, 0, datas.length - 1),
      etapa = datas[pos];
    if (!etapa) throw V.falha("Etapa inválida.");
    if (etapa.aplicacaoId)
      throw V.falha("Etapa já aplicada. Reabra o protocolo.", 409);
    etapa.aplicacaoId = aplicacao.id;
    etapa.estado = "aplicado";
    etapa.dataAplicacao = aplicacao.dataAplicacao;
    const next = {
      ...row,
      versao: idx.versao + 1,
      estado: datas.every((x) => x.aplicacaoId) ? "realizado" : "pendente",
      dados: { ...row.dados, datas },
    };
    await s.gravarLinha(ctx.empresaId, ag, next, t);
    await idx.update({ versao: next.versao, estado: next.estado }, s.opts(t));
    await s.audit(
      ctx.empresaId,
      ctx.id,
      "etapa_aplicada",
      idxId,
      { etapa: pos, aplicacaoId: aplicacao.id },
      t,
    );
  };
  s.estornarEtapa = async (ctx, aplicacao, t) => {
    if (!aplicacao.dados.protocoloRegistroId) return;
    const { idx, ag, row } = await s.lerRegistro(
      ctx,
      aplicacao.dados.protocoloRegistroId,
      t,
    );
    const datas = (row.dados.datas || []).map((x) =>
      x.aplicacaoId === aplicacao.id
        ? { nome: x.nome, data: x.data, estado: "pendente" }
        : { ...x },
    );
    const next = {
      ...row,
      versao: idx.versao + 1,
      estado: "pendente",
      dados: { ...row.dados, datas },
    };
    await s.gravarLinha(ctx.empresaId, ag, next, t);
    await idx.update({ versao: next.versao, estado: next.estado }, s.opts(t));
  };
}
module.exports = { instalar };
