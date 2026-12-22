"use strict";
function instalar(
  app,
  { db, authAdmin, env = process.env, store, fetchImpl, waFactory } = {},
) {
  // Sem opt-in não define modelos nem inicia workers/conexões.
  if (env.SALES_AI_ENABLED !== "1") {
    app.use("/api/admin/sales-ai", authAdmin, (q, p) =>
      p.status(503).json({ erro: "Sales AI desativado neste servidor." }),
    );
    return { iniciar: async () => {}, parar: async () => {} };
  }
  const m = require("./modelos").modelos(db),
    cofre = require("./segredos").cofre(env);
  const s = require("./servico").criarServico({
    db,
    m,
    cofre,
    env,
    store: store || require("./armazenamento").criar(env),
    fetchImpl,
    waFactory,
  });
  let pronto = false;
  app.use(
    "/api/admin/sales-ai",
    require("express")
      .Router()
      .use((q, p, n) => {
        if (!pronto)
          return authAdmin(q, p, () =>
            p
              .status(503)
              .json({
                erro: "Sales AI inicializando. Confirme a migração exclusiva do módulo.",
              }),
          );
        n();
      }),
    require("./rotas").rotas({ s, authAdmin, env }),
  );
  return {
    s,
    async iniciar() {
      try {
        cofre.validar();
        if (!(env.SALES_AI_SUPER_ADMIN_IDS || "").trim())
          throw Error("Super Admin não configurado");
        await require("./migracao").subir(db);
        await s.iniciar();
        pronto = true;
      } catch {
        await s.log("inicializacao_falhou", "", {}).catch(() => {});
        console.warn(
          "[Sales AI] Não iniciou. Confira SALES_AI_* e a migração. ERP preservado.",
        );
      }
    },
    async parar() {
      pronto = false;
      await s.parar();
    },
  };
}
module.exports = { instalar };
