"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  jwt = require("jsonwebtoken"),
  { JSDOM } = require("jsdom"),
  { preparar } = require("./fixture.cjs");
const tick = () => new Promise((r) => setTimeout(r, 10));
async function until(fn) {
  for (let i = 0; i < 250; i++) {
    if (await fn()) return;
    await tick();
  }
  throw Error("Estado da interface não atingido.");
}
async function setup(t, { rejeitar, atrasar, confirmacaoAntiga = false } = {}) {
  const f = await preparar(t);
  await f.ERP.Admin.create({
    id: 88,
    nome: "Admin",
    sobrenome: "Teste",
    email: "salvar@example.test",
    senha: "senha-isolada",
    cpf: "11223344556",
    telefone: "31999990000",
    ativo: true,
  });
  const token = jwt.sign(
    { id: 88, email: "salvar@example.test", token_use: "admin" },
    "admin-isolado-outro-segredo-2026-mais32",
    { expiresIn: "1h" },
  );
  await f.s.m.Config.update(
    { ativo: false, scopes: [], limite: 120 },
    { where: { empresa_id: 1 } },
  );
  const dom = new JSDOM(
    fs.readFileSync(
      path.join(__dirname, "../../frontend/integracoes/admin.html"),
      "utf8",
    ),
    { url: f.origin + "/integracoes/admin.html", runScripts: "outside-only" },
  );
  t.after(() => dom.window.close());
  const w = dom.window;
  await new Promise((r) =>
    w.document.addEventListener("DOMContentLoaded", r, { once: true }),
  );
  w.document.cookie = "admin_token=" + encodeURIComponent(token) + "; path=/";
  const chamadas = [];
  w.fetch = async (url, opts = {}) => {
    chamadas.push({
      url,
      method: opts.method || "GET",
      body: opts.body && JSON.parse(opts.body),
    });
    if (opts.method === "PATCH") {
      if (atrasar) await atrasar();
      if (rejeitar)
        return {
          ok: false,
          status: rejeitar.status,
          json: async () => ({ erro: rejeitar.mensagem }),
        };
    }
    const response = await fetch(f.origin + url, {
      ...opts,
      headers: { ...opts.headers, Origin: f.s.origin },
    });
    if (confirmacaoAntiga && opts.method === "PATCH" && response.ok)
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    return response;
  };
  const source =
    process.env.CONNECT_UI_SOURCE ||
    path.join(__dirname, "../../frontend/integracoes/ui.js");
  w.eval(fs.readFileSync(source, "utf8"));
  w.document.dispatchEvent(new w.Event("DOMContentLoaded"));
  await until(
    () => w.document.querySelectorAll("#companies > section").length === 3,
  );
  const card = (id) =>
    w.document.querySelector('[data-connect-empresa="' + id + '"]') ||
    w.document.querySelectorAll("#companies > section")[id - 1];
  return { ...f, w, chamadas, card, token };
}
function escolher(
  card,
  { ativo = true, scopes = ["clientes", "pets"], limite = 120 } = {},
) {
  card.querySelector("input[type=checkbox]").checked = ativo;
  for (const e of card.querySelectorAll("input[type=checkbox][value]"))
    e.checked = scopes.includes(e.value);
  card.querySelector("input[type=number]").value = String(limite);
}
function salvar(card) {
  [...card.querySelectorAll("button")]
    .find((b) => b.textContent === "Salvar empresa")
    .click();
}
test("Admin salva, confirma no card, persiste após recarregar e libera somente a empresa selecionada", async (t) => {
  const f = await setup(t),
    card = f.card(1),
    other = f.card(2);
  escolher(card, { ativo: true, scopes: ["clientes", "pets"], limite: 99 });
  escolher(other, { ativo: false, scopes: ["marketing"], limite: 57 });
  salvar(card);
  await until(() =>
    f
      .card(1)
      .querySelector("[data-connect-resultado]")
      ?.textContent.includes("salva e confirmada"),
  );
  assert.match(
    f.card(1).querySelector("[data-connect-estado]").textContent,
    /MCP ativo/,
  );
  const m = await f.s.m.Config.findByPk(1);
  assert.equal(m.ativo, true);
  assert.deepEqual(m.scopes, ["clientes", "pets"]);
  assert.equal(m.limite, 99);
  assert.equal(other, f.card(2));
  assert.equal(other.querySelector("input[type=checkbox]").checked, false);
  assert.equal((await f.s.m.Config.findByPk(2)).ativo, true);
  const status = await f.request("/api/connect/status", { emp: 1 });
  assert.equal(status.status, 200);
  assert.equal(status.body.ativo, true);
  assert.deepEqual(status.body.scopes, ["clientes", "pets"]);
  const reload = await f.request("/api/admin/connect/empresas", {
    bearer: f.token,
  });
  assert.equal(reload.body.empresas.find((x) => x.id === 1).ativo, true);
  assert.equal(f.chamadas.filter((x) => x.method === "PATCH").length, 1);
});
test("Desativar pelo botão persiste e bloqueia autorização MCP já existente", async (t) => {
  const f = await setup(t);
  await f.s.m.Config.update(
    { ativo: true, scopes: ["clientes"] },
    { where: { empresa_id: 1 } },
  );
  const g = await f.grant(1, "clientes");
  await f.s.bearer(g.access_token);
  const c = f.card(1);
  escolher(c, { ativo: false, scopes: ["clientes"] });
  salvar(c);
  await until(() =>
    c
      .querySelector("[data-connect-resultado]")
      ?.textContent.includes("MCP desativado"),
  );
  await assert.rejects(f.s.bearer(g.access_token), /habilitado/);
});
test("Erro da API aparece junto do botão e nunca exibe sucesso", async (t) => {
  const f = await setup(t, {
      rejeitar: { status: 403, mensagem: "Origem não autorizada." },
    }),
    c = f.card(1);
  escolher(c);
  salvar(c);
  await until(() =>
    c
      .querySelector("[data-connect-resultado]")
      ?.textContent.includes("Origem não autorizada"),
  );
  const msg = c.querySelector("[data-connect-resultado]");
  assert.equal(msg.getAttribute("role"), "alert");
  assert(!msg.textContent.includes("salva e confirmada"));
  assert.equal(c.querySelector("button").disabled, false);
  assert.equal((await f.s.m.Config.findByPk(1)).ativo, false);
});
test("Enquanto salva indica progresso e bloqueia duplo clique; backend antigo é confirmado por leitura", async (t) => {
  let liberar;
  const esperar = new Promise((r) => (liberar = r)),
    f = await setup(t, { atrasar: () => esperar, confirmacaoAntiga: true }),
    c = f.card(1);
  escolher(c);
  salvar(c);
  assert.match(c.querySelector("button").textContent, /Salvando/);
  assert.equal(c.querySelector("button").disabled, true);
  assert([...c.querySelectorAll("input")].every((i) => i.disabled));
  c.querySelector("button").click();
  liberar();
  await until(() =>
    c
      .querySelector("[data-connect-resultado]")
      ?.textContent.includes("salva e confirmada"),
  );
  assert.equal(f.chamadas.filter((x) => x.method === "PATCH").length, 1);
  assert(
    f.chamadas.filter((x) => x.url.startsWith("/api/admin/connect/empresas?"))
      .length >= 2,
  );
});
test("Limite inválido é explicado no card antes de enviar PATCH", async (t) => {
  const f = await setup(t),
    c = f.card(1);
  escolher(c, { limite: 0 });
  salvar(c);
  await until(() =>
    c
      .querySelector("[data-connect-resultado]")
      ?.textContent.includes("entre 1 e 600"),
  );
  assert.equal(f.chamadas.filter((x) => x.method === "PATCH").length, 0);
});

test("gravação concorrente divergente não recebe confirmação falsa de sucesso", async (t) => {
  const f = await setup(t);
  f.s.m.Config.addHook("afterUpsert", "colisao-teste", async () => {
    await f.s.m.Config.update({ ativo: false }, { where: { empresa_id: 1 } });
  });
  t.after(() => f.s.m.Config.removeHook("afterUpsert", "colisao-teste"));
  const r = await f.request("/api/admin/connect/empresas/1", {
    bearer: f.token,
    method: "PATCH",
    body: { ativo: true, scopes: ["clientes"], limite: 120 },
  });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, "CONNECT_CONFIG_NOT_CONFIRMED");
  assert.equal((await f.s.m.Config.findByPk(1)).ativo, false);
});
