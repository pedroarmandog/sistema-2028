"use strict";
function instalar(app, { ERP, authUser, authAdmin }) {
  app.use((req, res, next) => {
    if (req.path === "/integracoes/autorizar.html")
      res.set({
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "X-Frame-Options": "DENY",
        "Content-Security-Policy":
          "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      });
    next();
  });
  // Definir models somente após o bootstrap antigo, na primeira requisição.
  let service, router;
  const paths = [
    "/mcp",
    "/oauth",
    "/.well-known/oauth-protected-resource",
    "/.well-known/oauth-authorization-server",
    "/api/connect",
    "/api/admin/connect",
  ];
  app.use((req, res, next) => {
    if (!paths.some((p) => req.path === p || req.path.startsWith(p + "/")))
      return next();
    if (!process.env.CONNECT_ORIGIN)
      return res.status(503).json({
        erro: "Configure CONNECT_ORIGIN para habilitar PetHub Connect.",
        code: "CONNECT_CONFIG_PENDING",
      });
    try {
      if (!router) {
        require.resolve("@modelcontextprotocol/sdk/server/index.js");
        const express = require("express"),
          child = express();
        service = require("./servico").criar({
          ERP,
          origin: process.env.CONNECT_ORIGIN,
          bloqueada: require("../middleware/authUser").isEmpresaBloqueada,
        });
        require("./rotas").instalar(child, service, { authUser, authAdmin });
        router = child;
        const manter = async () => {
          try {
            await service.pronto();
            await require("../scripts/manter-connect").manter(ERP.sequelize);
          } catch (e) {
            console.warn("[Connect] Retenção pendente:", e.code || e.name);
          }
        };
        setTimeout(manter, 60000).unref();
        setInterval(manter, 24 * 60 * 60 * 1000).unref();
      }
      router(req, res, next);
    } catch (e) {
      console.warn("[Connect] Inicialização indisponível:", e.code || e.name);
      res.status(503).json({
        erro: "PetHub Connect indisponível.",
        code: "CONNECT_UNAVAILABLE",
      });
    }
  });
  return { obter: () => service };
}
module.exports = { instalar };
