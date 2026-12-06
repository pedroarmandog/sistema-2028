"use strict";
// Migração aditiva, executada somente sob solicitação explícita no ambiente de destino.
// O runner do ERP usa scripts próprios; este módulo também permite validação isolada.
module.exports = {
  versao: "clinica2-v21-001",
  async up(ERP, { indexarLegado = false } = {}) {
    await require("../backend/clinica2/modelos").preparar(ERP.sequelize);
    return indexarLegado
      ? require("../backend/clinica2/migracao").indexar(ERP)
      : { indexados: 0 };
  },
  async down() {
    throw Error(
      "Rollback preserva as tabelas e prontuários: desative o módulo e reverta apenas os arquivos. A remoção de dados clínicos não é automática.",
    );
  },
};
