"use strict";
// Somente diagnóstico: roda o handler real em processo separado e força LIMIT 0.
// Não inicia app, workers, WhatsApp ou migrações e não devolve linhas de produtos.
(async () => {
  const ERP = require("../models"),
    P = ERP.Produto,
    originalFind = P.findAll,
    originalError = console.error;
  let codigo = 200;
  try {
    P.findAll = function (options = {}) {
      return originalFind.call(this, { ...options, limit: 0, logging: false });
    };
    console.error = (message, e) =>
      originalError(
        "ERRO_LISTAGEM:",
        String(message),
        e?.original?.code || e?.code || e?.name || "",
        e?.original?.sqlMessage || e?.original?.message || e?.message || "",
      );
    const router = require("../routes/itemRoutes"),
      layer = router.stack.find(
        (x) => x.route?.path === "/" && x.route.methods.get,
      );
    if (!layer) throw Error("Handler de listagem não encontrado.");
    const req = {
      user: { id: 0, empresaId: 1 },
      query: { excludeAgrupamento: "MEDICAMENTOS", limit: "1", offset: "0" },
    };
    const res = {
      status(n) {
        codigo = n;
        return this;
      },
      json(body) {
        console.log(
          "RESULTADO_LISTAGEM:",
          codigo,
          Array.isArray(body)
            ? "OK (LIMIT 0, nenhum produto retornado)"
            : JSON.stringify(body),
        );
        return this;
      },
    };
    await layer.route.stack[0].handle(req, res);
    if (codigo >= 400) process.exitCode = 1;
  } catch (e) {
    originalError(
      "ERRO_DIAGNOSTICO:",
      e.original?.code || e.code || e.name,
      e.original?.sqlMessage || e.message,
    );
    process.exitCode = 1;
  } finally {
    P.findAll = originalFind;
    console.error = originalError;
    await ERP.sequelize.close();
  }
})();
