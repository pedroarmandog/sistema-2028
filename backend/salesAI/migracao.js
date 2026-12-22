"use strict";
// Migração aditiva e idempotente. Nunca usa alter/force ou modifica tabelas ERP.
async function subir(db) {
  const m = require("./modelos").modelos(db);
  for (const M of Object.values(m)) await M.sync();
  return m;
}
async function descer(db, { confirmar = false } = {}) {
  if (!confirmar)
    throw Error("Reversão destrutiva requer confirmar=true e backup.");
  const m = require("./modelos").modelos(db);
  for (const M of Object.values(m).reverse()) await M.drop();
}
module.exports = { subir, descer };
if (require.main === module) {
  subir(require("../models/Cliente").sequelize)
    .then(() => process.exit(0))
    .catch(() => {
      console.error(
        "Migração Sales AI falhou. Confira conexão e permissões do banco.",
      );
      process.exit(1);
    });
}
