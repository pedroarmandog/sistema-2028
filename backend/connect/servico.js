"use strict";
const crypto = require("node:crypto"),
  { Op } = require("sequelize"),
  V = require("./seguranca");
function criar({
  ERP,
  origin,
  agora = () => new Date(),
  bloqueada = async () => false,
}) {
  origin = V.origem(origin);
  const recurso = origin + "/mcp",
    db = ERP.sequelize,
    m = require("./modelos").modelos(db),
    queries = require("./consultas").criar(db);
  const acessosUsuarios = require("./acessosUsuarios").criar(db);
  let ready = false;
  async function pronto() {
    if (ready) return;
    for (const model of Object.values(m)) {
      let desc;
      try {
        desc = await db.getQueryInterface().describeTable(model.getTableName());
      } catch {
        throw V.erro(
          "Prepare o PetHub Connect com preparar-connect.js.",
          503,
          "CONNECT_SCHEMA_PENDING",
        );
      }
      if (Object.keys(model.rawAttributes).some((k) => !Object.hasOwn(desc, k)))
        throw V.erro(
          "Estrutura Connect incompatível; verifique a migração.",
          503,
          "CONNECT_SCHEMA_PENDING",
        );
    }
    ready = true;
  }
  async function user(id, emp) {
    const u = await ERP.Usuario.findByPk(id, {
      attributes: [
        "id",
        "nome",
        "ativo",
        "grupoUsuario",
        "permissoes",
        "empresas",
      ],
    });
    if (
      !u ||
      !u.ativo ||
      !V.membros(u).includes(Number(emp)) ||
      (await bloqueada(Number(emp)))
    )
      throw V.erro(
        "Autorização indisponível para este usuário/empresa.",
        403,
        "ACCESS_REVOKED",
      );
    return u;
  }
  async function config(emp) {
    const c = await m.Config.findByPk(emp);
    if (!c?.ativo)
      throw V.erro(
        "PetHub Connect não habilitado para esta empresa.",
        403,
        "MODULE_DISABLED",
      );
    return c;
  }
  async function permitidas(id, emp) {
    const [u, c] = await Promise.all([user(id, emp), config(emp)]);
    const grant = await acessosUsuarios.obter(emp, id);
    const scopesUsuario = acessosUsuarios.efetivos(u, grant);
    const relacionamento = require('../relacionamento').usar({ ERP, bloqueada, verificarOAuth: async (ctx) => { const atual=await validarConexao(await m.Conexao.findByPk(ctx.conexao)); return atual.empresa===ctx.empresa && atual.usuario===ctx.usuario && atual.scopes.includes('marketing_executar'); } });
    if (scopesUsuario.includes("marketing") && V.json(c.scopes).includes("marketing")) scopesUsuario.push(...await relacionamento.escopos(emp, id));
    return {
      u,
      c,
      grant,
      scopesUsuario,
      scopes: scopesUsuario.filter((x) => V.json(c.scopes).includes(x) || Object.hasOwn(require("../relacionamento/servico").ESCOPOS,x)),
    };
  }
  async function contexto(req) {
    await pronto();
    const emp = V.inteiro(req.user?.empresaId),
      id = V.inteiro(req.user?.id);
    const u = await user(id, emp);
    return { empresa: emp, usuario: id, u };
  }
  function selecionarScopes(requested, allowed) {
    if (
      !Array.isArray(requested) ||
      !requested.length ||
      new Set(requested).size !== requested.length ||
      requested.some((s) => !allowed.includes(s))
    )
      throw V.erro("Escopos inválidos ou sem permissão.", 403, "INVALID_SCOPE");
    return requested;
  }
  async function registrar(b) {
    await pronto();
    V.chaves(b, [
      "client_name",
      "redirect_uris",
      "grant_types",
      "response_types",
      "token_endpoint_auth_method",
      "client_uri",
      "logo_uri",
      "scope",
    ]);
    if (
      (b.token_endpoint_auth_method &&
        b.token_endpoint_auth_method !== "none") ||
      (b.grant_types &&
        (!Array.isArray(b.grant_types) ||
          b.grant_types.some(
            (g) => !["authorization_code", "refresh_token"].includes(g),
          ))) ||
      (b.response_types && JSON.stringify(b.response_types) !== '["code"]')
    )
      throw V.erro("Cliente deve usar Authorization Code público com PKCE.");
    if (
      !Array.isArray(b.redirect_uris) ||
      !b.redirect_uris.length ||
      b.redirect_uris.length > 5
    )
      throw V.erro("Informe de 1 a 5 redirects HTTPS.");
    const redirects = [
        ...new Set(b.redirect_uris.map((x) => V.publico(x).href)),
      ],
      nome = String(b.client_name || "Cliente MCP").slice(0, 120),
      id = V.segredo();
    await m.Cliente.create({ id, nome, redirects });
    return {
      client_id: id,
      client_name: nome,
      redirect_uris: redirects,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    };
  }
  async function pedido(q) {
    await pronto();
    V.chaves(q, [
      "response_type",
      "client_id",
      "redirect_uri",
      "scope",
      "state",
      "code_challenge",
      "code_challenge_method",
      "resource",
      "prompt",
      "ui_locales",
    ]);
    // Preferência de idioma opcional; não participa das permissões nem do callback.
    if (
      q.ui_locales !== undefined &&
      (typeof q.ui_locales !== "string" ||
        q.ui_locales.length > 256 ||
        !/^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*(?: [A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*)*$/.test(
          q.ui_locales,
        ))
    )
      throw V.erro("Preferência de idioma inválida.");
    const c = await m.Cliente.findByPk(String(q.client_id));
    if (
      !c ||
      q.response_type !== "code" ||
      q.code_challenge_method !== "S256" ||
      !/^[-_a-zA-Z0-9]{43}$/.test(q.code_challenge || "") ||
      q.resource !== recurso ||
      !q.state ||
      String(q.state).length > 512 ||
      !V.json(c.redirects).includes(q.redirect_uri)
    )
      throw V.erro("Pedido OAuth inválido.");
    const scopes = String(
      q.scope || V.scopesUsuario({ grupoUsuario: "Admin" }).join(" "),
    )
      .split(" ")
      .filter(Boolean);
    selecionarScopes(scopes, [
      ...V.scopesUsuario({ grupoUsuario: "Admin" }),
      ...Object.keys(require("../relacionamento/servico").ESCOPOS),
      "offline_access",
    ]);
    const id = V.segredo();
    await m.Pedido.create({
      id,
      cliente_id: c.id,
      dados: {
        redirect: q.redirect_uri,
        state: q.state,
        challenge: q.code_challenge,
        scopes,
        resource: recurso,
      },
      expira: new Date(+agora() + 600000),
    });
    return id;
  }
  async function obterPedido(id) {
    const p = await m.Pedido.findByPk(String(id));
    if (!p || p.usado || +p.expira < +agora())
      throw V.erro("Pedido expirado ou utilizado.", 400, "INVALID_GRANT");
    return p;
  }
  async function detalhes(ctx, id) {
    const p = await obterPedido(id),
      c = await m.Cliente.findByPk(p.cliente_id),
      allow = await permitidas(ctx.usuario, ctx.empresa),
      d = V.json(p.dados, {});
    return {
      pedido: id,
      cliente: c.nome,
      callback: new URL(d.redirect).origin,
      empresa: ctx.empresa,
      usuario: allow.u.nome,
      scopes: d.scopes.filter(
        (x) => x !== "offline_access" && allow.scopes.includes(x),
      ),
      renovacao: d.scopes.includes("offline_access"),
    };
  }
  async function autorizar(ctx, b) {
    V.chaves(b, ["pedido", "scopes", "permitir"]);
    const p = await obterPedido(b.pedido),
      d = V.json(p.dados, {}),
      url = new URL(d.redirect);
    url.searchParams.set("state", d.state);
    if (b.permitir === false) {
      await p.update({ usado: true });
      url.searchParams.set("error", "access_denied");
      return { redirect: url.href };
    }
    const allow = await permitidas(ctx.usuario, ctx.empresa),
      scopes = selecionarScopes(
        b.scopes,
        allow.scopes.filter((x) => d.scopes.includes(x)),
      ),
      code = V.segredo(),
      cid = V.segredo();
    await db.transaction(async (transaction) => {
      const [n] = await m.Pedido.update(
        { usado: true },
        {
          where: { id: p.id, usado: false, expira: { [Op.gt]: agora() } },
          transaction,
        },
      );
      if (n !== 1) throw V.erro("Pedido utilizado.", 400, "INVALID_GRANT");
      const client = await m.Cliente.findByPk(p.cliente_id, { transaction });
      await m.Conexao.create(
        {
          id: cid,
          empresa_id: ctx.empresa,
          usuario_id: ctx.usuario,
          cliente_id: p.cliente_id,
          plataforma: client.nome,
          scopes: [
            ...scopes,
            ...(d.scopes.includes("offline_access") ? ["offline_access"] : []),
          ],
        },
        { transaction },
      );
      await m.Codigo.create(
        {
          id: V.hash(code),
          empresa_id: ctx.empresa,
          usuario_id: ctx.usuario,
          conexao_id: cid,
          cliente_id: p.cliente_id,
          redirect: d.redirect,
          challenge: d.challenge,
          expira: new Date(+agora() + 120000),
        },
        { transaction },
      );
    });
    url.searchParams.set("code", code);
    return { redirect: url.href };
  }
  async function mint(c, transaction) {
    const access = V.segredo(),
      refresh = V.json(c.scopes).includes("offline_access")
        ? V.segredo()
        : null;
    await m.Token.create(
      {
        id: V.hash(access),
        empresa_id: c.empresa_id,
        usuario_id: c.usuario_id,
        conexao_id: c.id,
        cliente_id: c.cliente_id,
        refresh_hash: refresh ? V.hash(refresh) : null,
        refresh_expira: refresh ? new Date(+agora() + 30 * 86400000) : null,
        expira: new Date(+agora() + 900000),
        emissor: origin,
        audiencia: recurso,
      },
      { transaction },
    );
    return {
      access_token: access,
      token_type: "Bearer",
      expires_in: 900,
      scope: V.json(c.scopes).join(" "),
      ...(refresh ? { refresh_token: refresh } : {}),
    };
  }
  async function validarConexao(c) {
    if (!c || c.revogada)
      throw V.erro("Autorização revogada.", 401, "INVALID_TOKEN");
    const a = await permitidas(c.usuario_id, c.empresa_id);
    if (!a.scopes.length)
      throw V.erro(
        "Nenhum módulo autorizado para este usuário no Connect.",
        403,
        "CONNECT_USER_SCOPE_REQUIRED",
      );
    return {
      empresa: c.empresa_id,
      usuario: c.usuario_id,
      conexao: c.id,
      u: a.u,
      config: a.c,
      scopes: V.json(c.scopes).filter((x) => a.scopes.includes(x)),
    };
  }
  async function trocar(b) {
    await pronto();
    V.chaves(b, [
      "grant_type",
      "code",
      "redirect_uri",
      "client_id",
      "code_verifier",
      "resource",
      "refresh_token",
      "scope",
    ]);
    if (b.resource !== recurso)
      throw V.erro("Recurso OAuth inválido.", 400, "INVALID_TARGET");
    if (b.grant_type === "authorization_code") {
      const code = await m.Codigo.findByPk(V.hash(b.code || ""));
      if (
        !code ||
        code.cliente_id !== b.client_id ||
        code.redirect !== b.redirect_uri ||
        +code.expira <= +agora() ||
        !/^[-._~a-zA-Z0-9]{43,128}$/.test(b.code_verifier || "") ||
        !V.igual(
          crypto
            .createHash("sha256")
            .update(b.code_verifier)
            .digest("base64url"),
          code.challenge,
        )
      )
        throw V.erro("Código inválido.", 400, "INVALID_GRANT");
      const c = await m.Conexao.findByPk(code.conexao_id);
      await validarConexao(c);
      const result = await db.transaction(async (transaction) => {
        const [n] = await m.Codigo.update(
          { usado: true },
          {
            where: { id: code.id, usado: false, expira: { [Op.gt]: agora() } },
            transaction,
          },
        );
        if (n !== 1) {
          await m.Conexao.update(
            { revogada: true },
            { where: { id: c.id }, transaction },
          );
          return null;
        }
        return mint(c, transaction);
      });
      if (!result)
        throw V.erro(
          "Código reutilizado; conexão revogada.",
          400,
          "INVALID_GRANT",
        );
      return result;
    }
    if (b.grant_type === "refresh_token") {
      const old = await m.Token.findOne({
        where: {
          refresh_hash: V.hash(b.refresh_token || ""),
          cliente_id: String(b.client_id),
        },
      });
      if (
        !old ||
        +old.refresh_expira <= +agora() ||
        old.emissor !== origin ||
        old.audiencia !== recurso
      )
        throw V.erro("Refresh token inválido.", 400, "INVALID_GRANT");
      const c = await m.Conexao.findByPk(old.conexao_id);
      await validarConexao(c);
      if (b.scope && b.scope !== V.json(c.scopes).join(" "))
        throw V.erro(
          "Alteração de escopos exige nova autorização.",
          400,
          "INVALID_SCOPE",
        );
      const result = await db.transaction(async (transaction) => {
        const [n] = await m.Token.update(
          { usado: true },
          { where: { id: old.id, usado: false }, transaction },
        );
        if (n !== 1) {
          await m.Conexao.update(
            { revogada: true },
            { where: { id: c.id }, transaction },
          );
          return null;
        }
        return mint(c, transaction);
      });
      if (!result)
        throw V.erro(
          "Refresh reutilizado; conexão revogada.",
          400,
          "INVALID_GRANT",
        );
      return result;
    }
    throw V.erro("Grant não suportado.", 400, "UNSUPPORTED_GRANT_TYPE");
  }
  async function bearer(token) {
    await pronto();
    if (typeof token !== "string" || !/^[\w-]{43}$/.test(token))
      throw V.erro("Token necessário.", 401, "INVALID_TOKEN");
    const t = await m.Token.findByPk(V.hash(token));
    if (
      !t ||
      t.usado ||
      +t.expira <= +agora() ||
      t.emissor !== origin ||
      t.audiencia !== recurso
    )
      throw V.erro("Token inválido ou expirado.", 401, "INVALID_TOKEN");
    return validarConexao(await m.Conexao.findByPk(t.conexao_id));
  }
  async function limitar(ctx) {
    const window = Math.floor(+agora() / 60000),
      limits = [
        ["empresa", ctx.empresa, ctx.config.limite],
        ["usuario", ctx.empresa + ":" + ctx.usuario, 60],
        ["conexao", ctx.conexao, 60],
      ];
    await db.transaction(async (transaction) => {
      for (const [tipo, key, max] of limits) {
        const id = V.hash(tipo + ":" + key + ":" + window);
        await m.Limite.findOrCreate({
          where: { id },
          defaults: { janela: window, usos: 0 },
          transaction,
        });
        const [n] = await m.Limite.update(
          { usos: db.literal("usos + 1") },
          { where: { id, usos: { [Op.lt]: max } }, transaction },
        );
        if (n !== 1)
          throw V.erro(
            "Limite de consultas atingido. Aguarde um minuto.",
            429,
            "RATE_LIMITED",
          );
      }
    });
  }
  async function executar(ctx, nome, args) {
    await limitar(ctx);
    const start = Date.now();
    let result,
      code = "OK";
    try {
      if (nome === "consultar_catalogo_dados") {
        V.chaves(args || {}, []);
        result = await queries.catalogo(ctx);
        result.relacionamento = require("../relacionamento/mcp").catalogo();
      } else if (require('../relacionamento/mcp').NOMES.includes(nome)) {
        const latest = await validarConexao(await m.Conexao.findByPk(ctx.conexao));
        result = await require('../relacionamento/mcp').executar(require('../relacionamento').usar({ERP, bloqueada}), {...latest, mcp:true}, nome, args || {});
      } else if (nome === "gerar_consulta_analitica")
        result = await queries.analisar(ctx, args || {});
      else if (nome === "consultar_dados")
        result = await queries.consultar(ctx, args || {});
      else if (
        nome.startsWith("consultar_") &&
        Object.hasOwn(require("./catalogo").dados, nome.slice(10))
      ) {
        const target = nome.slice(10);
        V.chaves(args || {}, [
          "id",
          "busca",
          "filtros",
          "inicio",
          "fim",
          "campos",
          "expandir",
          "limite",
          "offset",
          "ordenar",
          "direcao",
        ]);
        result = await queries.consultar(ctx, { ...args, conjunto: target });
      } else throw V.erro("Ferramenta não encontrada.", 404, "TOOL_NOT_FOUND");
      const latest = await validarConexao(
        await m.Conexao.findByPk(ctx.conexao),
      );
      if (ctx.scopes.some((x) => !latest.scopes.includes(x)))
        throw V.erro(
          "Permissões alteradas durante a consulta.",
          403,
          "ACCESS_REVOKED",
        );
      if (Buffer.byteLength(JSON.stringify(result)) > 262144)
        throw V.erro(
          "Resposta excede 256 KiB; reduza campos ou limite.",
          413,
          "RESULT_TOO_LARGE",
        );
      return result;
    } catch (e) {
      code = e.code || "QUERY_UNAVAILABLE";
      throw e.status
        ? e
        : V.erro(
            "Consulta indisponível. Verifique a estrutura do módulo.",
            503,
            "QUERY_UNAVAILABLE",
          );
    } finally {
      await m.Auditoria.create({
        id: V.segredo(),
        empresa_id: ctx.empresa,
        usuario_id: ctx.usuario,
        conexao_id: ctx.conexao,
        ferramenta: nome.slice(0, 90),
        resultado: code.slice(0, 40),
        duracao: Date.now() - start,
        registros: result?.quantidade ?? result?.registros?.length ?? 0,
      });
      await m.Conexao.update(
        { ultima: agora(), consultas: db.literal("consultas + 1") },
        { where: { id: ctx.conexao, empresa_id: ctx.empresa } },
      );
    }
  }
  async function revogar(ctx, id) {
    const c = await m.Conexao.findOne({
      where: {
        id,
        empresa_id: ctx.empresa,
        ...(!V.admin(ctx.u) ? { usuario_id: ctx.usuario } : {}),
      },
    });
    if (!c) throw V.erro("Conexão não encontrada.", 404);
    await c.update({ revogada: true });
    return { ok: true };
  }
  async function oauthRevogar(b) {
    const t = await m.Token.findOne({
      where: {
        cliente_id: String(b.client_id),
        [Op.or]: [
          { id: V.hash(b.token || "") },
          { refresh_hash: V.hash(b.token || "") },
        ],
      },
    });
    if (t)
      await m.Conexao.update(
        { revogada: true },
        { where: { id: t.conexao_id, empresa_id: t.empresa_id } },
      );
    return {};
  }
  return {
    ERP,
    acessosUsuarios,
    m,
    db,
    origin,
    recurso,
    pronto,
    contexto,
    user,
    config,
    permitidas,
    registrar,
    pedido,
    detalhes,
    autorizar,
    trocar,
    bearer,
    limitar,
    executar,
    revogar,
    oauthRevogar,
    validarConexao,
    queries,
    agora,
  };
}
module.exports = { criar };
