"use strict";
const { Op } = require("sequelize"),
  crypto = require("crypto"),
  V = require("./validacao");
const id = (key) =>
  crypto.createHash("sha256").update(key).digest("hex").slice(0, 36);
async function indexar(ERP, { empresaId, lote = 100 } = {}) {
  const m = require("./modelos").modelos(ERP.sequelize);
  let cursor = 0,
    indexados = 0;
  const tipos = {
    peso: "peso",
    medicacao: "medicacao",
    cirurgia: "cirurgia",
    coracao: "coracao",
    vacina: "vacina",
    queixas: "queixas",
    exames: "exame",
    alergias: "alergias",
    temperatura: "temperatura",
    dieta: "dieta",
    anexar: "anexo",
  };
  while (true) {
    const rows = await ERP.Agendamento.findAll({
      where: {
        id: { [Op.gt]: cursor },
        ...(empresaId ? { empresa_id: empresaId } : {}),
      },
      order: [["id", "ASC"]],
      limit: lote,
    });
    if (!rows.length) break;
    for (const ag of rows) {
      cursor = ag.id;
      const original = V.json(ag.prontuario, []),
        entries = original
          .map((r, pos) => ({ r, pos }))
          .filter((x) => tipos[x.r?.tipo] && x.r.origem !== "clinica2");
      const services = V.json(ag.servicos, [])
        .map((r, pos) => ({ r, pos }))
        .filter((x) =>
          ["vacina", "vermifugo", "antiparasitario"].includes(
            x.r?.meta?.tipoEspecial,
          ),
        );
      if (!entries.length && !services.length) continue;
      // A única data indexada é a data já registrada na agenda. O conteúdo e autoria históricos não são reescritos.
      const data = new Date(ag.dataAgendamento);
      if (!ag.empresa_id || !ag.petId || !Number.isFinite(+data)) continue;
      const s = require("./index").criar({ ERP });
      await s.trans(ag.empresa_id, async (t) => {
        try {
          await s.S.paciente(ag.empresa_id, ag.petId, t);
        } catch (e) {
          if (e.status === 404) return;
          throw e;
        }
        let ctl = await m.Controle.findOne({
          where: { empresa_id: ag.empresa_id, agendamento_id: ag.id },
          transaction: t,
        });
        if (!ctl)
          ctl = await m.Controle.create(
            {
              id: id("legado-ctl:" + ag.empresa_id + ":" + ag.id),
              empresa_id: ag.empresa_id,
              pet_id: ag.petId,
              agendamento_id: ag.id,
              estado: "historico",
              chave: "legado:" + ag.id,
            },
            { transaction: t },
          );
        for (const { r, pos } of services) {
          const key = "servico-legado:" + ag.id + ":" + pos;
          const [row, created] = await m.Indice.findOrCreate({
            where: { empresa_id: ag.empresa_id, chave: key },
            defaults: {
              id: id(ag.empresa_id + ":" + key),
              pet_id: ag.petId,
              agendamento_id: ag.id,
              controle_id: ctl.id,
              tipo: r.meta.tipoEspecial,
              estado: "historico",
              versao: 1,
              data,
              origem: "legado_servico",
              registro_ref: String(r.id || ""),
              posicao: pos,
            },
            transaction: t,
          });
          if (created) indexados++;
        }
        for (const { r, pos } of entries) {
          const key = "legado:" + ag.id + ":" + pos;
          const [row, created] = await m.Indice.findOrCreate({
            where: { empresa_id: ag.empresa_id, chave: key },
            defaults: {
              id: id(ag.empresa_id + ":" + key),
              pet_id: ag.petId,
              agendamento_id: ag.id,
              controle_id: ctl.id,
              tipo: tipos[r.tipo],
              estado: "historico",
              versao: 1,
              data,
              origem: "legado",
              registro_ref: String(r.id || ""),
              posicao: pos,
            },
            transaction: t,
          });
          if (created) indexados++;
        }
      });
    }
  }
  return { indexados };
}
module.exports = { versao: "clinica2-v21-001", indexar };
