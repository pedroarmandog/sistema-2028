"use strict";
async function manter(db, { agora = new Date(), retencaoDias = 90 } = {}) {
  if (
    !Number.isInteger(retencaoDias) ||
    retencaoDias < 30 ||
    retencaoDias > 365
  )
    throw Error("Retenção deve ser de 30 a 365 dias.");
  const { Op } = require("sequelize"),
    m = require("../connect/modelos").modelos(db),
    result = {};
  // Somente dados operacionais próprios e expirados. Nenhum cadastro ERP é alterado.
  const rules = [
    [
      m.Auditoria,
      { createdAt: { [Op.lt]: new Date(+agora - retencaoDias * 86400000) } },
    ],
    [m.Limite, { janela: { [Op.lt]: Math.floor(+agora / 60000) - 5 } }],
    [m.Pedido, { expira: { [Op.lt]: new Date(+agora - 86400000) } }],
    [m.Codigo, { expira: { [Op.lt]: new Date(+agora - 86400000) } }],
    [
      m.Token,
      {
        expira: { [Op.lt]: new Date(+agora - 86400000) },
        [Op.or]: [
          { refresh_expira: null },
          { refresh_expira: { [Op.lt]: new Date(+agora - 86400000) } },
        ],
      },
    ],
  ];
  for (const [model, where] of rules) {
    let total = 0;
    for (let lote = 0; lote < 10; lote++) {
      const rows = await model.findAll({
        where,
        attributes: ["id"],
        limit: 1000,
      });
      if (!rows.length) break;
      total += await model.destroy({
        where: { id: { [Op.in]: rows.map((x) => x.id) } },
      });
      if (rows.length < 1000) break;
    }
    result[model.getTableName()] = total;
  }
  return result;
}
if (require.main === module) {
  require("dotenv").config();
  const { sequelize } = require("../models/Cliente");
  manter(sequelize)
    .then((x) => console.log("Retenção Connect:", x))
    .catch((e) => {
      console.error("Manutenção Connect não concluída:", e.name);
      process.exitCode = 1;
    })
    .finally(() => sequelize.close());
}
module.exports = { manter };
