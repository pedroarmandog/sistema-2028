"use strict";
const installed = new WeakSet();
function instalar(ERP) {
  if (installed.has(ERP.sequelize)) return;
  installed.add(ERP.sequelize);
  ERP.Agendamento.addHook(
    "afterUpdate",
    "clinica2Retornos",
    async (ag, options) => {
      if (
        !ag.changed("status") ||
        !["cancelado", "concluido"].includes(ag.status)
      )
        return;
      const s = await require("./index").paraERP(ERP);
      if (!s) return;
      const work = (t) =>
        s.sincronizarRetornos(
          ag.empresa_id,
          ag.id,
          ag.status === "concluido" ? "realizado" : "cancelado",
          t,
          null,
        );
      if (options.transaction) await work(options.transaction);
      else await s.trans(ag.empresa_id, work);
    },
  );
  ERP.Agendamento.addHook(
    "afterBulkUpdate",
    "clinica2RetornosEmLote",
    async (options) => {
      const estado = options.attributes?.status;
      if (!["cancelado", "concluido"].includes(estado)) return;
      const service = await require("./index").paraERP(ERP);
      if (!service) return;
      let pagina = 0;
      while (true) {
        const rows = await ERP.Agendamento.findAll({
          where: options.where,
          attributes: ["id", "empresa_id"],
          transaction: options.transaction,
          order: [["id", "ASC"]],
          limit: 100,
          offset: pagina * 100,
        });
        if (!rows.length) break;
        for (const ag of rows) {
          const work = (t) =>
            service.sincronizarRetornos(
              ag.empresa_id,
              ag.id,
              estado === "concluido" ? "realizado" : "cancelado",
              t,
              null,
            );
          if (options.transaction) await work(options.transaction);
          else await service.trans(ag.empresa_id, work);
        }
        pagina++;
      }
    },
  );
}
module.exports = { instalar };
