"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  jwt = require("jsonwebtoken"),
  fs = require("node:fs"),
  path = require("node:path"),
  { JSDOM } = require("jsdom"),
  { preparar } = require("./fixture.cjs"),
  V = require("../../backend/connect/seguranca");
async function setup(t) {
  const f = await preparar(t);
  await f.ERP.Admin.create({
    id: 88,
    nome: "Admin",
    sobrenome: "Teste",
    email: "usuarios@example.test",
    senha: "senha-isolada",
    cpf: "11223344556",
    telefone: "31999990000",
    ativo: true,
  });
  const token = jwt.sign(
    { id: 88, email: "usuarios@example.test", token_use: "admin" },
    "admin-isolado-outro-segredo-2026-mais32",
    { expiresIn: "1h" },
  );
  return { ...f, token };
}
function patch(f, emp, id, body) {
  return f.request(`/api/admin/connect/empresas/${emp}/usuarios/${id}`, {
    bearer: f.token,
    method: "PATCH",
    body,
  });
}
const wait = async (fn) => {
  for (let i = 0; i < 300; i++) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw Error("UI sem resposta");
};
async function ui(t, f, page) {
  const dom = new JSDOM(
      fs.readFileSync(
        path.join(
          __dirname,
          `../../frontend/integracoes/${page === "admin" ? "admin" : "index"}.html`,
        ),
        "utf8",
      ),
      { url: f.origin + "/integracoes/", runScripts: "outside-only" },
    ),
    w = dom.window;
  t.after(() => w.close());
  await new Promise((r) =>
    w.document.addEventListener("DOMContentLoaded", r, { once: true }),
  );
  w.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new w.Event("close"));
  };
  if (page === "admin")
    w.document.cookie =
      "admin_token=" + encodeURIComponent(f.token) + "; path=/";
  w.fetch = (url, opts = {}) =>
    fetch(f.origin + url, {
      ...opts,
      headers: {
        ...opts.headers,
        Origin: f.s.origin,
        ...(page === "admin" ? {} : { Authorization: "Bearer " + f.tokens[1] }),
      },
    });
  w.eval(
    fs.readFileSync(
      path.join(__dirname, "../../frontend/integracoes/ui.js"),
      "utf8",
    ),
  );
  w.document.dispatchEvent(new w.Event("DOMContentLoaded"));
  return w;
}
test("Usuario legado reproduz bloqueio; Admin concede módulos, interface libera instruções e OAuth funciona", async (t) => {
  const f = await setup(t);
  await f.ERP.Usuario.update(
    { grupoUsuario: "Usuario", permissoes: [] },
    { where: { id: 1 } },
  );
  let r = await f.request("/api/connect/status", { emp: 1 });
  assert.equal(r.status, 200);
  assert.equal(r.body.motivo, "USER_SCOPES_EMPTY");
  assert.deepEqual(r.body.scopes, []);
  const gestor = await ui(t, f, "gestor");
  await wait(
    () => gestor.document.querySelectorAll("#platforms button").length === 3,
  );
  assert(
    [...gestor.document.querySelectorAll("#platforms button")].every(
      (b) => b.disabled,
    ),
  );
  const admin = await ui(t, f, "admin");
  await wait(
    () =>
      admin.document.querySelectorAll("[data-connect-empresa]").length === 3,
  );
  const card = admin.document.querySelector('[data-connect-empresa="1"]');
  [...card.querySelectorAll("button")]
    .find((b) => b.textContent === "Gerenciar usuários do Connect")
    .click();
  await wait(() => admin.document.querySelector('[data-connect-usuario="1"]'));
  const u = admin.document.querySelector('[data-connect-usuario="1"]');
  u.querySelector("[data-connect-user-active]").checked = true;
  for (const b of u.querySelectorAll("input[value]"))
    b.checked = ["clientes", "pets"].includes(b.value);
  [...u.querySelectorAll("button")]
    .find((b) => b.textContent === "Salvar usuário")
    .click();
  await wait(() => u.textContent.includes("Autorização salva e confirmada"));
  gestor.document.querySelector("#refresh").click();
  await wait(() =>
    [...gestor.document.querySelectorAll("#platforms button")].every(
      (b) => !b.disabled,
    ),
  );
  assert.match(
    gestor.document.querySelector("#feedback").textContent,
    /atualizadas/,
  );
  gestor.document.querySelector("#platforms button").click();
  await wait(() => gestor.document.querySelector("dialog"));
  assert.match(
    gestor.document.querySelector("dialog code").textContent,
    /\/mcp$/,
  );
  r = await f.request("/api/connect/status", { emp: 1 });
  assert.equal(r.body.motivo, "READY");
  assert.deepEqual(r.body.scopes, ["clientes", "pets"]);
  const g = await f.grant(1, "clientes pets");
  assert.deepEqual((await f.s.bearer(g.access_token)).scopes, [
    "clientes",
    "pets",
  ]);
  const {
    Client,
  } = require("../../backend/connect/node_modules/@modelcontextprotocol/sdk/dist/cjs/client/index.js");
  const {
    StreamableHTTPClientTransport,
  } = require("../../backend/connect/node_modules/@modelcontextprotocol/sdk/dist/cjs/client/streamableHttp.js");
  const client = new Client(
    { name: "usuario-legado", version: "1" },
    { capabilities: {} },
  );
  t.after(() => client.close());
  await client.connect(
    new StreamableHTTPClientTransport(new URL(f.origin + "/mcp"), {
      requestInit: { headers: { Authorization: "Bearer " + g.access_token } },
    }),
  );
  const consulta = await client.callTool({
    name: "consultar_clientes",
    arguments: {},
  });
  assert(!consulta.isError, JSON.stringify(consulta));
  const dados = JSON.parse(consulta.content[0].text);
  const ids = (
    await f.ERP.Cliente.findAll({
      where: { empresa_id: 1 },
      attributes: ["id"],
    })
  ).map((x) => x.id);
  assert.deepEqual(
    dados.registros.map((x) => x.id),
    ids,
  );
  const negada = await client.callTool({
    name: "consultar_dados",
    arguments: { conjunto: "pagar" },
  });
  assert(negada.isError);
  const saved = await f.ERP.Usuario.findByPk(1);
  assert.equal(saved.grupoUsuario, "Usuario");
  assert.deepEqual(saved.permissoes, []);
  assert.equal(
    (await patch(f, 1, 1, { ativo: false, scopes: [] })).status,
    200,
  );
  await assert.rejects(
    f.s.bearer(g.access_token),
    (e) => e.code === "CONNECT_USER_SCOPE_REQUIRED",
  );
});
test("Três empresas e IDs adulterados: concessão não cruza vínculos e usuário não se autoriza", async (t) => {
  const f = await setup(t);
  for (const id of [1, 2, 3])
    await f.ERP.Usuario.update(
      { grupoUsuario: "Usuario", permissoes: [] },
      { where: { id } },
    );
  assert.equal(
    (await patch(f, 1, 2, { ativo: true, scopes: ["clientes"] })).status,
    404,
  );
  assert.equal(
    (await patch(f, 1, 1, { ativo: true, scopes: ["clientes"], empresa_id: 2 }))
      .status,
    400,
  );
  const self = await f.request("/api/admin/connect/empresas/1/usuarios/1", {
    emp: 1,
    method: "PATCH",
    body: { ativo: true, scopes: ["clientes"] },
  });
  assert([401, 403].includes(self.status));
  assert.equal(
    (
      await f.request("/api/connect/config", {
        emp: 1,
        method: "PATCH",
        body: { scopes: ["clientes"] },
      })
    ).status,
    403,
  );
  for (const id of [1, 2, 3]) {
    const rows = await f.request(`/api/admin/connect/empresas/${id}/usuarios`, {
      bearer: f.token,
    });
    assert.equal(rows.status, 200);
    assert.deepEqual(
      rows.body.usuarios.map((u) => u.id),
      [id],
    );
  }
  assert.equal(
    (await patch(f, 1, 1, { ativo: true, scopes: ["clientes"] })).status,
    200,
  );
  for (const id of [1, 2, 3])
    assert.deepEqual(
      (await f.request("/api/connect/status", { emp: id })).body.scopes,
      id === 1 ? ["clientes"] : [],
    );
});
test("Permissões explícitas limitam concessões e alterações/revogação têm efeito em tokens existentes", async (t) => {
  const f = await setup(t);
  await f.ERP.Usuario.update(
    { grupoUsuario: "Usuario", permissoes: ["cliente"] },
    { where: { id: 1 } },
  );
  assert.equal(
    (await patch(f, 1, 1, { ativo: true, scopes: ["financeiro"] })).status,
    403,
  );
  assert.equal(
    (await patch(f, 1, 1, { ativo: true, scopes: ["clientes"] })).status,
    200,
  );
  const g = await f.grant(1, "clientes");
  await f.ERP.Usuario.update({ permissoes: ["pet"] }, { where: { id: 1 } });
  await assert.rejects(f.s.bearer(g.access_token));
  await f.ERP.Usuario.update({ permissoes: ["cliente"] }, { where: { id: 1 } });
  await f.s.bearer(g.access_token);
  await f.s.m.Config.update({ ativo: false }, { where: { empresa_id: 1 } });
  await assert.rejects(f.s.bearer(g.access_token), /habilitado/);
});
test("Tabela individual ausente mantém acessos legítimos sem liberar legado e exige preparação; falha de banco nega acesso", async (t) => {
  const f = await setup(t);
  await f.s.acessosUsuarios.M.drop();
  assert(
    (await f.request("/api/connect/status", { emp: 1 })).body.scopes.length > 0,
  );
  await f.ERP.Usuario.update(
    { grupoUsuario: "Usuario", permissoes: [] },
    { where: { id: 1 } },
  );
  assert.deepEqual(
    (await f.request("/api/connect/status", { emp: 1 })).body.scopes,
    [],
  );
  assert.equal(
    (await patch(f, 1, 1, { ativo: true, scopes: ["clientes"] })).status,
    503,
  );
  await require("../../backend/scripts/preparar-connect").preparar(f.db);
  assert.equal(
    (await patch(f, 1, 1, { ativo: true, scopes: ["clientes"] })).status,
    200,
  );
  const original = f.s.acessosUsuarios.M.findOne;
  f.s.acessosUsuarios.M.findOne = async () => {
    throw Error("Banco temporariamente indisponível");
  };
  t.after(() => (f.s.acessosUsuarios.M.findOne = original));
  assert.equal(
    (await f.request("/api/connect/status", { emp: 1 })).status,
    503,
  );
});
test("Preparação idempotente preserva configurações, conexões e concessões sem autorizar outros usuários", async (t) => {
  const f = await setup(t);
  const g = await f.grant(1, "clientes");
  await patch(f, 1, 1, { ativo: true, scopes: ["clientes"] });
  const before = await f.s.m.Config.findAll({ raw: true });
  const prepare = require("../../backend/scripts/preparar-connect").preparar;
  assert.equal((await prepare(f.db)).length, 9);
  await prepare(f.db);
  assert.deepEqual(await f.s.m.Config.findAll({ raw: true }), before);
  assert.equal(await f.s.acessosUsuarios.M.count(), 1);
  assert.equal(await f.s.m.Conexao.count(), 1);
  await f.s.bearer(g.access_token);
});
test("Normalização de permissões: JSON legado, mapa booleano e formato inválido sem promoção", () => {
  const p = (permissoes) =>
    V.perfilUsuario({ grupoUsuario: "Usuario", permissoes });
  assert.deepEqual(p(JSON.stringify(JSON.stringify(["cliente"]))).base, [
    "clientes",
  ]);
  assert.deepEqual(p({ cliente: true, financeiro: false }).base, ["clientes"]);
  assert.equal(p("{quebrado").valido, false);
  assert.equal(p([{ cliente: true }]).valido, false);
  assert.deepEqual(p([]).base, []);
  assert.equal(p([]).maximos.length, 14);
  assert.deepEqual(p(["operador_caixa"]).base, []);
  assert.equal(
    V.scopesUsuario({
      grupoUsuario: "Administradores",
      permissoes: ["operador_caixa"],
    }).length,
    14,
  );
  assert.deepEqual(
    V.scopesUsuario({
      grupoUsuario: "super-admin-desconhecido",
      permissoes: [],
    }),
    [],
  );
});
