"use strict";
// Executa o processamento real com SELECTs LIMIT 0. Não retorna dados de clientes e não migra o banco.
(async () => {
  const ERP = require("../models"),
    originais = new Map(),
    log = console.error;
  let status = 200;
  try {
    for (const name of ["Agendamento", "Periodicidade"]) {
      const M = ERP[name],
        fn = M.findAll;
      originais.set(M, fn);
      M.findAll = function (o = {}) {
        return fn.call(this, { ...o, limit: 0, logging: false });
      };
    }
    console.error = (context, e) =>
      log(
        "ERRO_PERIODICOS:",
        context,
        e?.original?.code || e?.code || e?.name,
        e?.original?.sqlMessage || e?.message,
      );
    await require("../controllers/dashboardController").periodicos(
      { user: { id: 0, empresaId: 1 }, query: {} },
      {
        status(n) {
          status = n;
          return this;
        },
        json(value) {
          console.log(
            "RESULTADO_PERIODICOS:",
            status,
            Array.isArray(value)
              ? "OK - consulta sem retornar registros"
              : JSON.stringify(value),
          );
          return this;
        },
      },
    );
    if (status >= 400) process.exitCode = 1;
  } catch (e) {
    log(
      "ERRO_DIAGNOSTICO:",
      e.original?.code || e.code || e.name,
      e.original?.sqlMessage || e.message,
    );
    process.exitCode = 1;
  } finally {
    for (const [M, fn] of originais) M.findAll = fn;
    console.error = log;
    await ERP.sequelize.close();
  }
})();
