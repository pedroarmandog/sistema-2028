"use strict";
const express = require("express"),
  cookieParser = require("cookie-parser"),
  V = require("./seguranca");
function instalar(app, s, { authUser, authAdmin }) {
  const r = express.Router();
  r.use(
    express.json({ limit: "64kb" }),
    express.urlencoded({ extended: false, limit: "16kb" }),
    cookieParser(),
  );
  r.use((req, res, next) => {
    res.set({
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    });
    const origin = req.headers.origin;
    const allowed = [s.origin, "https://chatgpt.com", "https://claude.ai"];
    if (origin && !allowed.includes(origin))
      return res.status(403).json({ erro: "Origem não autorizada." });
    if (origin)
      res.set({
        "Access-Control-Allow-Origin": origin,
        Vary: "Origin",
        "Access-Control-Allow-Headers":
          "Authorization, Content-Type, MCP-Protocol-Version, MCP-Session-Id, X-PetHub-Connect",
        "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
        "Access-Control-Expose-Headers":
          "WWW-Authenticate, MCP-Protocol-Version",
      });
    if (req.method === "OPTIONS") return res.sendStatus(204);
    next();
  });
  const run = (fn) => async (req, res, next) => {
    try {
      await fn(req, res, next);
    } catch (e) {
      if (res.headersSent) return next(e);
      const status = e.status || 503;
      if (status === 401)
        res.set(
          "WWW-Authenticate",
          `Bearer resource_metadata="${s.origin}/.well-known/oauth-protected-resource/mcp", error="invalid_token"`,
        );
      res.status(status).json({
        erro: e.status
          ? e.message
          : "PetHub Connect temporariamente indisponível.",
        code: e.code || "CONNECT_UNAVAILABLE",
        ...(req.path.startsWith("/oauth/")
          ? {
              error:
                {
                  INVALID_GRANT: "invalid_grant",
                  INVALID_SCOPE: "invalid_scope",
                  INVALID_TARGET: "invalid_target",
                  UNSUPPORTED_GRANT_TYPE: "unsupported_grant_type",
                }[e.code] || "invalid_request",
            }
          : {}),
      });
    }
  };
  const fresh = run(async (req, res, next) => {
    req.connect = await s.contexto(req);
    next();
  });
  const csrf = (req, res, next) => {
    if (
      !["GET", "HEAD"].includes(req.method) &&
      (req.headers["x-pethub-connect"] !== "1" ||
        (req.headers.origin && req.headers.origin !== s.origin))
    )
      return res
        .status(403)
        .json({ erro: "Confirmação da origem necessária." });
    next();
  };
  const adminEmpresa = (req, res, next) =>
    V.admin(req.connect.u)
      ? next()
      : res.status(403).json({ erro: "Administrador da empresa necessário." });
  // Limitar descoberta/registro/autorização por processo e IP sem armazenar payloads.
  const bucket = new Map();
  r.use((req, res, next) => {
    const minute = Math.floor(Date.now() / 60000),
      key = (req.socket.remoteAddress || "unknown") + ":" + minute;
    for (const [k, x] of bucket) if (x.minute < minute) bucket.delete(k);
    const v = bucket.get(key) || { minute, n: 0 };
    bucket.set(key, v);
    if (++v.n > 1200)
      return res
        .status(429)
        .set("Retry-After", "60")
        .json({ erro: "Limite atingido." });
    next();
  });
  const registros = new Map();
  r.use("/oauth/register", (req, res, next) => {
    const minute = Math.floor(Date.now() / 60000);
    for (const [key, value] of registros)
      if (value.minute < minute) registros.delete(key);
    for (const [key, max] of [
      [String(req.socket.remoteAddress), 10],
      ["global", 60],
    ]) {
      const item = registros.get(key) || { minute, n: 0 };
      registros.set(key, item);
      if (++item.n > max)
        return res
          .status(429)
          .set("Retry-After", "60")
          .json({ error: "temporarily_unavailable" });
    }
    next();
  });
  const metadata = {
    issuer: s.origin,
    authorization_endpoint: s.origin + "/oauth/authorize",
    token_endpoint: s.origin + "/oauth/token",
    registration_endpoint: s.origin + "/oauth/register",
    revocation_endpoint: s.origin + "/oauth/revoke",
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [
      ...V.scopesUsuario({ grupoUsuario: "Admin" }),
      ...Object.keys(require("../relacionamento/servico").ESCOPOS),
      "offline_access",
    ],
  };
  r.get(
    [
      "/.well-known/oauth-protected-resource/mcp",
      "/.well-known/oauth-protected-resource",
    ],
    (req, res) =>
      res.json({
        resource: s.recurso,
        authorization_servers: [s.origin],
        scopes_supported: metadata.scopes_supported,
        bearer_methods_supported: ["header"],
        resource_documentation: s.origin + "/integracoes/index.html",
      }),
  );
  r.get("/.well-known/oauth-authorization-server", (req, res) =>
    res.json(metadata),
  );
  r.post(
    "/oauth/register",
    run(async (req, res) => res.status(201).json(await s.registrar(req.body))),
  );
  r.get(
    "/oauth/authorize",
    run(async (req, res) =>
      res.redirect(
        303,
        "/integracoes/autorizar.html?pedido=" +
          encodeURIComponent(await s.pedido(req.query)),
      ),
    ),
  );
  r.post(
    "/oauth/token",
    run(async (req, res) => res.json(await s.trocar(req.body))),
  );
  r.post(
    "/oauth/revoke",
    run(async (req, res) => res.json(await s.oauthRevogar(req.body))),
  );
  r.use("/api/connect", authUser, fresh, csrf);
  r.get(
    "/api/connect/status",
    run(async (req, res) => {
      const c = req.connect,
        allow = await s
          .permitidas(c.usuario, c.empresa)
          .catch((e) =>
            e.code === "MODULE_DISABLED"
              ? { scopes: [], c: null }
              : Promise.reject(e),
          );
      const conexoes = await s.m.Conexao.findAll({
        attributes: [
          "id",
          "usuario_id",
          "plataforma",
          "scopes",
          "revogada",
          "ultima",
          "consultas",
          "createdAt",
        ],
        where: {
          empresa_id: c.empresa,
          ...(!V.admin(c.u) ? { usuario_id: c.usuario } : {}),
        },
        limit: 100,
        order: [["createdAt", "DESC"]],
      });
      res.json({
        ativo: !!allow.c?.ativo,
        endpoint: s.recurso,
        empresa: c.empresa,
        administrador: V.admin(c.u),
        scopes: allow.scopes,
        config_scopes: V.json(allow.c?.scopes),
        usuario: { id: c.usuario, nome: c.u.nome, grupo: c.u.grupoUsuario },
        escopos_usuario: allow.scopesUsuario || [],
        motivo: !allow.c?.ativo
          ? "MODULE_DISABLED"
          : !V.json(allow.c.scopes).length
            ? "COMPANY_SCOPES_EMPTY"
            : !(allow.scopesUsuario || []).length
              ? "USER_SCOPES_EMPTY"
              : !allow.scopes.length
                ? "NO_SCOPE_INTERSECTION"
                : "READY",
        conexoes,
      });
    }),
  );
  r.get(
    "/api/connect/pedido/:id",
    run(async (req, res) =>
      res.json(await s.detalhes(req.connect, req.params.id)),
    ),
  );
  r.post(
    "/api/connect/autorizar",
    run(async (req, res) => res.json(await s.autorizar(req.connect, req.body))),
  );
  r.post(
    "/api/connect/conexoes/:id/revogar",
    run(async (req, res) =>
      res.json(await s.revogar(req.connect, req.params.id)),
    ),
  );
  r.patch(
    "/api/connect/conexoes/:id",
    run(async (req, res) => {
      V.chaves(req.body, ["scopes"]);
      const ctx = req.connect,
        c = await s.m.Conexao.findOne({
          where: {
            id: req.params.id,
            empresa_id: ctx.empresa,
            ...(!V.admin(ctx.u) ? { usuario_id: ctx.usuario } : {}),
          },
        });
      if (!c) throw V.erro("Conexão não encontrada.", 404);
      const owner = await s.permitidas(c.usuario_id, c.empresa_id),
        sc = req.body.scopes;
      if (
        !Array.isArray(sc) ||
        !sc.length ||
        sc.some(
          (x) => !V.json(c.scopes).includes(x) || !owner.scopes.includes(x),
        )
      )
        throw V.erro(
          "Somente redução de escopos; ampliar exige nova autorização.",
          403,
        );
      await c.update({
        scopes: [
          ...sc,
          ...(V.json(c.scopes).includes("offline_access")
            ? ["offline_access"]
            : []),
        ],
      });
      res.json({ ok: true });
    }),
  );
  r.get(
    "/api/connect/historico",
    run(async (req, res) =>
      res.json(
        await s.m.Auditoria.findAll({
          where: {
            empresa_id: req.connect.empresa,
            ...(!V.admin(req.connect.u)
              ? { usuario_id: req.connect.usuario }
              : {}),
          },
          attributes: [
            "id",
            "conexao_id",
            "ferramenta",
            "resultado",
            "duracao",
            "registros",
            "createdAt",
          ],
          limit: 100,
          offset: V.inteiro(req.query.offset ?? 0, 0, 10000),
          order: [["createdAt", "DESC"]],
        }),
      ),
    ),
  );
  r.patch(
    "/api/connect/config",
    adminEmpresa,
    run(async (req, res) => {
      V.chaves(req.body, ["scopes"]);
      const c = await s.config(req.connect.empresa),
        a = req.body.scopes;
      if (
        !Array.isArray(a) ||
        a.some((x) => !V.scopesUsuario(req.connect.u).includes(x))
      )
        throw V.erro("Escopos inválidos.");
      await c.update({ scopes: a });
      res.json({ ok: true });
    }),
  );
  r.post(
    "/api/connect/testar",
    run(async (req, res) => {
      V.chaves(req.body, ["conexao_id"]);
      const c = await s.m.Conexao.findOne({
        where: {
          id: req.body.conexao_id,
          empresa_id: req.connect.empresa,
          usuario_id: req.connect.usuario,
          revogada: false,
        },
      });
      if (!c)
        throw V.erro("Autorize uma conexão própria antes de testar.", 404);
      const ctx = await s.validarConexao(c);
      res.json(await s.executar(ctx, "consultar_catalogo_dados", {}));
    }),
  );
  r.use(
    "/api/admin/connect",
    authAdmin,
    run(async (req, res, next) => {
      await s.pronto();
      next();
    }),
    csrf,
  );
  r.get(
    "/api/admin/connect/empresas/:id/usuarios",
    run(async (req, res) => {
      const emp = V.inteiro(req.params.id),
        offset = V.inteiro(req.query.offset ?? 0, 0, 10000);
      if (!(await s.ERP.Empresa.findByPk(emp, { attributes: ["id"] })))
        throw V.erro("Empresa não encontrada.", 404);
      const cfg = await s.m.Config.findByPk(emp),
        preparada = await s.acessosUsuarios.preparada();
      const U = require("../services/multiempresa/usuarios");
      const rows = await s.ERP.Usuario.findAll({
        where: U.filtro(s.ERP.Usuario, emp),
        attributes: [
          "id",
          "nome",
          "grupoUsuario",
          "ativo",
          "empresas",
          "permissoes",
        ],
        limit: 51,
        offset,
        order: [["id", "ASC"]],
      });
      const elegiveis = rows.filter((u) => V.membros(u).includes(emp)),
        usuarios = [];
      for (const u of elegiveis.slice(0, 50)) {
        const grant = await s.acessosUsuarios.obter(emp, u.id),
          perfil = V.perfilUsuario(u);
        usuarios.push({
          id: u.id,
          nome: u.nome,
          grupo: u.grupoUsuario,
          ativo: u.ativo,
          perfil_legado: perfil.legado,
          perfil_valido: perfil.valido,
          maximos: perfil.maximos.filter((x) =>
            V.json(cfg?.scopes).includes(x),
          ),
          escopos_efetivos: s.acessosUsuarios
            .efetivos(u, grant)
            .filter((x) => V.json(cfg?.scopes).includes(x)),
          concessao: grant
            ? {
                ativo: Boolean(grant.ativo),
                scopes: V.json(grant.scopes),
                atualizado_em: grant.updatedAt,
              }
            : null,
        });
      }
      res.json({
        empresa: emp,
        modulo_ativo: !!cfg?.ativo,
        preparada,
        usuarios,
        offset,
        mais: elegiveis.length > 50,
      });
    }),
  );
  r.patch(
    "/api/admin/connect/empresas/:id/usuarios/:usuario",
    run(async (req, res) => {
      const emp = V.inteiro(req.params.id),
        uid = V.inteiro(req.params.usuario);
      if (!(await s.ERP.Empresa.findByPk(emp, { attributes: ["id"] })))
        throw V.erro("Empresa não encontrada.", 404);
      const u = await s.ERP.Usuario.findByPk(uid, {
        attributes: [
          "id",
          "nome",
          "ativo",
          "grupoUsuario",
          "permissoes",
          "empresas",
        ],
      });
      if (!u || !V.membros(u).includes(emp))
        throw V.erro("Usuário não encontrado nesta empresa.", 404);
      const cfg = await s.m.Config.findByPk(emp),
        row = await s.acessosUsuarios.salvar(
          emp,
          u,
          req.body,
          req.adminId,
          cfg,
        );
      res.json({
        ok: true,
        usuario: {
          id: u.id,
          empresa: emp,
          ativo: Boolean(row.ativo),
          scopes: V.json(row.scopes),
          escopos_efetivos: s.acessosUsuarios
            .efetivos(u, row)
            .filter((x) => V.json(cfg?.scopes).includes(x)),
        },
      });
    }),
  );
  r.get(
    "/api/admin/connect/empresas",
    run(async (req, res) => {
      const rows = await s.ERP.Empresa.findAll({
        attributes: ["id", "nome"],
        limit: 50,
        offset: V.inteiro(req.query.offset ?? 0, 0, 10000),
        order: [["id", "ASC"]],
      });
      const { Op } = require("sequelize"),
        ids = rows.map((e) => e.id),
        where = { empresa_id: { [Op.in]: ids } };
      const [configs, conexoes, consultas, erros] = ids.length
        ? await Promise.all([
            s.m.Config.findAll({ where }),
            s.m.Conexao.count({
              where: { ...where, revogada: false },
              group: ["empresa_id"],
            }),
            s.m.Auditoria.count({ where, group: ["empresa_id"] }),
            s.m.Auditoria.count({
              where: { ...where, resultado: { [Op.ne]: "OK" } },
              group: ["empresa_id"],
            }),
          ])
        : [[], [], [], []];
      const maps = [configs, ...[conexoes, consultas, erros]].map(
        (items) => new Map(items.map((x) => [Number(x.empresa_id), x])),
      );
      const out = rows.map((e) => {
        const c = maps[0].get(e.id);
        return {
          id: e.id,
          nome: e.nome,
          ativo: !!c?.ativo,
          scopes: V.json(c?.scopes),
          limite: c?.limite || 120,
          conexoes: Number(maps[1].get(e.id)?.count || 0),
          consultas: Number(maps[2].get(e.id)?.count || 0),
          erros: Number(maps[3].get(e.id)?.count || 0),
        };
      });
      res.json({
        empresas: out,
        offset: Number(req.query.offset || 0),
        mais: rows.length === 50,
      });
    }),
  );
  r.patch(
    "/api/admin/connect/empresas/:id",
    run(async (req, res) => {
      V.chaves(req.body, ["ativo", "scopes", "limite"]);
      const empresa = V.inteiro(req.params.id);
      if (!(await s.ERP.Empresa.findByPk(empresa, { attributes: ["id"] })))
        throw V.erro("Empresa inexistente.", 404);
      if (
        typeof req.body.ativo !== "boolean" ||
        !Array.isArray(req.body.scopes) ||
        req.body.scopes.some(
          (x) =>
            !metadata.scopes_supported.includes(x) || x === "offline_access",
        )
      )
        throw V.erro("Configuração inválida.");
      await s.m.Config.upsert({
        empresa_id: empresa,
        ativo: req.body.ativo,
        scopes: req.body.scopes,
        limite: V.inteiro(req.body.limite ?? 120, 1, 600),
      });
      // Não confirmar apenas a execução do upsert: reler o estado persistido.
      const gravada = await s.m.Config.findByPk(empresa);
      const scopesGravados = V.json(gravada?.scopes);
      const esperado = [...new Set(req.body.scopes)].sort();
      if (
        !gravada ||
        Boolean(gravada.ativo) !== req.body.ativo ||
        Number(gravada.limite) !== V.inteiro(req.body.limite ?? 120, 1, 600) ||
        !Array.isArray(scopesGravados) ||
        JSON.stringify([...new Set(scopesGravados)].sort()) !==
          JSON.stringify(esperado)
      )
        throw V.erro(
          "Não foi possível confirmar a configuração gravada. Atualize a lista antes de tentar novamente.",
          409,
          "CONNECT_CONFIG_NOT_CONFIRMED",
        );
      res.json({
        ok: true,
        empresa: {
          id: empresa,
          ativo: Boolean(gravada.ativo),
          scopes: scopesGravados,
          limite: Number(gravada.limite),
          atualizado_em: gravada.updatedAt,
        },
      });
    }),
  );
  const bearer = run(async (req, res, next) => {
    const auth = req.headers.authorization || "";
    req.connect = await s.bearer(
      auth.startsWith("Bearer ") ? auth.slice(7) : "",
    );
    next();
  });
  let emCurso = 0;
  const capacidade = (req, res, next) => {
    if (emCurso >= 2)
      return res.status(429).set("Retry-After", "2").json({
        erro: "Consultas simultâneas ocupadas. Tente novamente.",
        code: "CONNECT_BUSY",
      });
    emCurso++;
    let liberado = false;
    const liberar = () => {
      if (!liberado) {
        liberado = true;
        emCurso--;
      }
    };
    res.once("finish", liberar);
    res.once("close", liberar);
    next();
  };
  r.all(
    "/mcp",
    capacidade,
    bearer,
    run(async (req, res) => {
      if (req.method !== "POST")
        return res.status(405).set("Allow", "POST").end();
      if (req.body?.method !== "tools/call") await s.limitar(req.connect);
      const { Server } = require("@modelcontextprotocol/sdk/server/index.js"),
        {
          StreamableHTTPServerTransport,
        } = require("@modelcontextprotocol/sdk/server/streamableHttp.js"),
        {
          ListToolsRequestSchema,
          CallToolRequestSchema,
        } = require("@modelcontextprotocol/sdk/types.js");
      const server = new Server(
        { name: "pethub-connect", version: "1.0.0" },
        { capabilities: { tools: {} } },
      );
      server.setRequestHandler(ListToolsRequestSchema, async () => ({
        tools: require("./ferramentas").listar(req.connect),
      }));
      server.setRequestHandler(CallToolRequestSchema, async (request) => {
        try {
          const result = await s.executar(
            req.connect,
            request.params.name,
            request.params.arguments || {},
          );
          return {
            content: [{ type: "text", text: JSON.stringify(result) }],
            structuredContent: result,
          };
        } catch (e) {
          return {
            isError: true,
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  erro: e.status ? e.message : "Consulta indisponível.",
                  code: e.code || "QUERY_UNAVAILABLE",
                }),
              },
            ],
          };
        }
      });
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      res.once("close", () => {
        transport.close().catch(() => {});
        server.close().catch(() => {});
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    }),
  );
  r.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    res
      .status(error.status === 413 ? 413 : 400)
      .json({ erro: "Requisição inválida.", code: "INVALID_REQUEST" });
  });
  app.use(r);
  return r;
}
module.exports = { instalar };
