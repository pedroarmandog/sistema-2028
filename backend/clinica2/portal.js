"use strict";
const { Op } = require("sequelize"),
  V = require("./validacao");
async function disponivel(ERP) {
  const tables = await ERP.sequelize.getQueryInterface().showAllTables();
  return tables
    .map((x) => (typeof x === "string" ? x : Object.values(x)[0]))
    .includes("clinica2_documento");
}
function instalar(s) {
  const { ERP, m } = s;
  s.registrosTutor = async (tutor) => {
    const pets = await ERP.Pet.findAll({
      where: {
        cliente_id: tutor.clienteId,
        [Op.or]: [{ empresa_id: tutor.empresaId }, { empresa_id: null }],
      },
      attributes: ["id", "nome"],
    });
    const indices = await m.Indice.findAll({
      where: {
        empresa_id: tutor.empresaId,
        pet_id: { [Op.in]: pets.map((x) => x.id) },
        tipo: {
          [Op.in]: ["vacina", "vermifugo", "antiparasitario", "retorno"],
        },
        estado: { [Op.notIn]: ["cancelado", "historico"] },
      },
      order: [["data", "DESC"]],
      limit: 500,
    });
    const ags = await ERP.Agendamento.findAll({
      where: {
        empresa_id: tutor.empresaId,
        id: { [Op.in]: [...new Set(indices.map((x) => x.agendamento_id))] },
      },
      attributes: ["id", "prontuario"],
    });
    const map = new Map(ags.map((x) => [x.id, V.json(x.prontuario, [])]));
    return indices.flatMap((idx) => {
      const row = (map.get(idx.agendamento_id) || []).find(
        (x) => x.id === idx.id,
      );
      if (row?.dados?.compartilhado !== true) return [];
      const d = row.dados;
      return [
        {
          id: idx.id,
          petId: idx.pet_id,
          petNome: pets.find((p) => p.id === idx.pet_id)?.nome,
          tipo: idx.tipo,
          estado: idx.estado,
          nome: d.nome || d.motivo,
          dataAplicacao: d.dataAplicacao || null,
          proximaData: d.proximaData || d.dataRecomendada || null,
          lote: d.lote || null,
          profissional: row.profissional
            ? {
                nome: row.profissional.nome,
                crmv: row.profissional.crmv,
                uf: row.profissional.uf,
              }
            : null,
        },
      ];
    });
  };
}
module.exports = { instalar, disponivel };
