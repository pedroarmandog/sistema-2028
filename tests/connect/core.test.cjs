"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { preparar } = require("./fixture.cjs");
test("OAuth PKCE real por HTTP: três empresas e cliente MCP oficial consultam somente dados próprios", async (t) => {
  const f = await preparar(t),
    grants = [];
  for (const i of [1, 2, 3]) grants.push(await f.grant(i));
  const {
      Client,
    } = require("../../backend/connect/node_modules/@modelcontextprotocol/sdk/dist/cjs/client/index.js"),
    {
      StreamableHTTPClientTransport,
    } = require("../../backend/connect/node_modules/@modelcontextprotocol/sdk/dist/cjs/client/streamableHttp.js");
  for (const [index, g] of grants.entries()) {
    const client = new Client(
      { name: "teste-pethub", version: "1" },
      { capabilities: {} },
    );
    t.after(() => client.close());
    await client.connect(
      new StreamableHTTPClientTransport(new URL(f.origin + "/mcp"), {
        requestInit: { headers: { Authorization: "Bearer " + g.access_token } },
      }),
    );
    const list = await client.listTools();
    assert(list.tools.length > 20);
    assert(list.tools.every((x) => x.annotations.readOnlyHint));
    assert(!list.tools.some((x) => /excluir|alterar|enviar/.test(x.name)));
    const r = await client.callTool({
      name: "consultar_clientes",
      arguments: {},
    });
    assert(!r.isError, JSON.stringify(r));
    const data = JSON.parse(r.content[0].text);
    assert(data.quantidade > 0);
    const raw = await f.ERP.Cliente.findAll({
      where: { empresa_id: index + 1 },
      attributes: ["id"],
    });
    assert.deepEqual(
      data.registros.map((x) => Number(x.id)),
      raw.map((x) => Number(x.id)),
    );
    assert(
      data.registros.every(
        (x) => !("cpf" in x) && !("email" in x) && !("telefone" in x),
      ),
    );
    const cross = await f.ERP.Cliente.findOne({
      where: { empresa_id: index === 0 ? 2 : 1 },
    });
    const missing = await client.callTool({
      name: "consultar_clientes",
      arguments: { id: cross.id },
    });
    assert.equal(JSON.parse(missing.content[0].text).quantidade, 0);
    const hacked = await client.callTool({
      name: "consultar_dados",
      arguments: { conjunto: "clientes", empresa_id: 2 },
    });
    assert(hacked.isError);
  }
});
test("descoberta, PKCE inválido, redirect, audiência e replay de código são bloqueados", async (t) => {
  const f = await preparar(t);
  assert.equal(
    (await f.request("/.well-known/oauth-protected-resource/mcp")).body
      .resource,
    f.s.recurso,
  );
  assert.equal(
    (await f.request("/mcp", { method: "POST", body: {} })).status,
    401,
  );
  const reg = await f.request("/oauth/register", {
    method: "POST",
    body: { redirect_uris: ["http://127.0.0.1/callback"] },
  });
  assert.equal(reg.status, 400);
  const g = await f.grant(1, "clientes offline_access");
  assert.equal(
    (
      await f.request("/oauth/token", {
        method: "POST",
        body: { ...g.body, code_verifier: "x".repeat(43) },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await f.request("/oauth/token", {
        method: "POST",
        body: { ...g.body, resource: "https://evil.example/mcp" },
      })
    ).status,
    400,
  );
  const replay = await f.request("/oauth/token", {
    method: "POST",
    body: g.body,
  });
  assert.equal(replay.status, 400);
  await assert.rejects(f.s.bearer(g.access_token), /revogada/);
});
test("refresh rotaciona, reutilização revoga família e desconexão não afeta outra autorização", async (t) => {
  const f = await preparar(t),
    a = await f.grant(1, "clientes offline_access"),
    b = await f.grant(1, "clientes offline_access");
  const body = {
    grant_type: "refresh_token",
    client_id: a.client.client_id,
    refresh_token: a.refresh_token,
    resource: f.s.recurso,
  };
  const next = await f.request("/oauth/token", { method: "POST", body });
  assert.equal(next.status, 200);
  assert.notEqual(next.body.refresh_token, a.refresh_token);
  await assert.rejects(f.s.bearer(a.access_token), /inválido/);
  await f.s.bearer(next.body.access_token);
  assert.equal(
    (await f.request("/oauth/token", { method: "POST", body })).status,
    400,
  );
  await assert.rejects(f.s.bearer(next.body.access_token), /revogada/);
  await f.s.bearer(b.access_token);
});
test("permissões atuais, empresa desativada, vínculo perdido e expiração são verificadas sem cache de autorização", async (t) => {
  const f = await preparar(t),
    g = await f.grant(1),
    ctx = await f.s.bearer(g.access_token);
  await f.ERP.Usuario.update(
    { grupoUsuario: "Usuário", permissoes: ["cliente.meus-clientes"] },
    { where: { id: 1 } },
  );
  const now = await f.s.bearer(g.access_token);
  assert.deepEqual(now.scopes, ["clientes"]);
  await assert.rejects(
    f.s.executar(now, "consultar_receber", {}),
    /autorizada/,
  );
  await f.s.m.Config.update({ ativo: false }, { where: { empresa_id: 1 } });
  await assert.rejects(f.s.bearer(g.access_token), /habilitado/);
  await f.s.m.Config.update({ ativo: true }, { where: { empresa_id: 1 } });
  await f.ERP.Usuario.update({ empresas: [2] }, { where: { id: 1 } });
  await assert.rejects(f.s.bearer(g.access_token), /indisponível/);
  await f.ERP.Usuario.update({ empresas: [1] }, { where: { id: 1 } });
  f.clock(new Date(Date.now() + 3600000));
  await assert.rejects(f.s.bearer(g.access_token), /expirado/);
});
test("IDOR nas conexões, escrita, SQL livre, campos secretos e origens estranhas são bloqueados", async (t) => {
  const f = await preparar(t),
    g = await f.grant(1),
    ctx = await f.s.bearer(g.access_token),
    id = ctx.conexao;
  assert.equal(
    (
      await f.request("/api/connect/conexoes/" + id + "/revogar", {
        emp: 2,
        method: "POST",
        body: {},
      })
    ).status,
    404,
  );
  for (const args of [
    { conjunto: "usuarios" },
    { conjunto: "clientes", campos: ["senha"] },
    { conjunto: "clientes", sql: "SELECT * FROM usuarios" },
    { conjunto: "clientes", ordenar: "id; DROP TABLE Clientes" },
    { conjunto: "clientes", filtros: { id: { $ne: null } } },
  ])
    await assert.rejects(f.s.executar(ctx, "consultar_dados", args));
  await assert.rejects(f.s.executar(ctx, "excluir_cliente", { id: 1 }));
  const cross = await f.request("/api/connect/autorizar", {
    emp: 1,
    method: "POST",
    body: {},
    headers: { Origin: "https://evil.example" },
  });
  assert.equal(cross.status, 403);
  const logs = await f.s.m.Auditoria.findAll();
  assert(logs.length >= 6);
  assert(logs.every((x) => !JSON.stringify(x).includes(g.access_token)));
});
test("schema legado sem empresa falha fechado e migração preserva registros e é idempotente", async (t) => {
  const f = await preparar(t),
    before = await f.ERP.Cliente.count(),
    g = await f.grant(1),
    ctx = await f.s.bearer(g.access_token);
  await require("../../backend/scripts/preparar-connect").preparar(f.db);
  assert.equal(await f.ERP.Cliente.count(), before);
  await f.db.getQueryInterface().removeColumn("grupos_clientes", "empresa_id");
  await assert.rejects(
    f.s.executar(ctx, "consultar_grupos_clientes", {}),
    (e) => e.code === "TENANT_SCHEMA_PENDING",
  );
});
