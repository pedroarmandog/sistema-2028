"use strict";
async function preparar(db) {
  const { DataTypes: D } = require("sequelize"),
    qi = db.getQueryInterface();
  const cols = await qi.describeTable("agendamentos"),
    tipo = String(cols.status.type);
  // Somente acrescenta o valor ao ENUM: conserva valores anteriores, nulabilidade e default.
  if (/^ENUM\(/i.test(tipo) && !/'em_andamento'/i.test(tipo)) {
    const valores = [...tipo.matchAll(/'((?:[^']|'')*)'/g)].map((m) =>
      m[1].replace(/''/g, "'"),
    );
    if (!valores.length)
      throw Error("Não foi possível reconhecer o ENUM atual.");
    await qi.changeColumn("agendamentos", "status", {
      type: D.ENUM(...valores, "em_andamento"),
      allowNull: cols.status.allowNull,
      defaultValue: cols.status.defaultValue,
    });
  }
  const m = require("../planosPacotes/modelos").modelos(db);
  await m.Atendimento.sync();
  await m.Evento.sync();
  return { ok: true, status: "em_andamento", dadosAnterioresPreservados: true };
}
if (require.main === module) {
  require("dotenv").config();
  const ERP = require("../models");
  preparar(ERP.sequelize)
    .then((r) => console.log(JSON.stringify(r)))
    .catch((e) => {
      console.error("Preparação de atendimento falhou:", e.name, e.message);
      process.exitCode = 1;
    })
    .finally(() => ERP.sequelize.close());
}
module.exports = { preparar };
