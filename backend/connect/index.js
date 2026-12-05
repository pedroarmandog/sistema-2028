"use strict";
let servicoAtual;
function verificarSDK() {
  const { Server } = require("@modelcontextprotocol/sdk/server/index.js");
  const {
    StreamableHTTPServerTransport,
  } = require("@modelcontextprotocol/sdk/server/streamableHttp.js");
  const {
    ListToolsRequestSchema,
    CallToolRequestSchema,
  } = require("@modelcontextprotocol/sdk/types.js");
  if (
    typeof Server !== "function" ||
    typeof StreamableHTTPServerTransport !== "function" ||
    !ListToolsRequestSchema ||
    !CallToolRequestSchema
  )
    throw Object.assign(Error("SDK incompatível."), {
      code: "CONNECT_SDK_INCOMPATIBLE",
    });
}
function falhaInicializacao(etapa, e) {
  if (etapa === "origem")
    return {
      erro: "CONNECT_ORIGIN inválido. Use somente a origem HTTPS, por exemplo https://pethub-api-wdna.onrender.com, sem /mcp, espaços ou aspas.",
      code: "CONNECT_ORIGIN_INVALID",
    };
  if (etapa === "sdk")
    return {
      erro: "SDK MCP ausente ou incompatível. No Render, instale as dependências com npm ci --prefix backend/connect --omit=dev e publique novamente.",
      code: "CONNECT_SDK_PENDING",
    };
  if (["MODULE_NOT_FOUND", "ERR_MODULE_NOT_FOUND"].includes(e.code))
    return {
      erro: "Uma dependência do Connect está ausente. Execute node backend/scripts/diagnosticar-connect.js no Render.",
      code: "CONNECT_DEPENDENCY_MISSING",
    };
  return {
    erro: "PetHub Connect indisponível. Execute node backend/scripts/diagnosticar-connect.js e confira o log [Connect] no Render.",
    code: "CONNECT_INIT_FAILED",
  };
}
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
    let etapa = "dependencias";
    try {
      if (!router) {
        // Validar a origem antes de procurar o SDK; não ecoar valores de ambiente.
        const seguranca = require("./seguranca");
        etapa = "origem";
        const origin = seguranca.origem(process.env.CONNECT_ORIGIN);
        etapa = "sdk";
        verificarSDK();
        etapa = "servico";
        const express = require("express"),
          child = express();
        service = require("./servico").criar({
          ERP,
          origin,
          bloqueada: require("../middleware/authUser").isEmpresaBloqueada,
        });
        servicoAtual=service;
        etapa = "rotas";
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
      etapa = "atendimento";
      router(req, res, next);
    } catch (e) {
      const codigo = e.code || e.name || "ERROR";
      // Somente etapa/código; nunca stack, tokens, URLs recebidas ou conteúdo do banco.
      console.warn(
        "[Connect] Inicialização indisponível:",
        codigo,
        "etapa=" + etapa,
      );
      if (res.headersSent) return next(e);
      res.status(503).json(falhaInicializacao(etapa, e));
    }
  });
  return { obter: () => service };
}
module.exports = { instalar, verificarSDK, falhaInicializacao, obter:()=>servicoAtual };
