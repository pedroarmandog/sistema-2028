"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const { JSDOM, VirtualConsole } = require("jsdom"),
  { setup } = require("./fixture.cjs");
const root = path.resolve(__dirname, "../..");
async function wait(fn) {
  for (let i = 0; i < 150; i++) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail("A interface não concluiu a operação esperada");
}
function browser(t, f, token, page, query = "", intercept) {
  const html = fs
    .readFileSync(
      path.join(root, "frontend/configuracoes", page + ".html"),
      "utf8",
    )
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
  const vc = new VirtualConsole();
  const errors = [];
  vc.on("jsdomError", (e) => {
    if (e.type !== "not implemented" && e.type !== "css parsing")
      errors.push(e.message);
  });
  const dom = new JSDOM(html, {
    url: f.origin + "/configuracoes/" + page + ".html" + query,
    runScripts: "outside-only",
    virtualConsole: vc,
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  w.TextEncoder = TextEncoder;
  w.confirm = () => true;
  w.fetch = async (url, opts = {}) => {
    if (intercept) {
      const result = await intercept(url, opts);
      if (result) return result;
    }
    return fetch(new URL(url, f.origin), {
      ...opts,
      headers: { ...opts.headers, Authorization: "Bearer " + token },
    });
  };
  w.eval(
    fs.readFileSync(
      path.join(root, "frontend/configuracoes/usuarios-api.js"),
      "utf8",
    ),
  );
  w.eval(
    fs.readFileSync(
      path.join(root, "frontend/configuracoes", page + ".js"),
      "utf8",
    ),
  );
  return { w, d: w.document, errors };
}
test("Listagem real: carregamento, paginação, busca, status e texto seguro", async (t) => {
  const f = await setup(t),
    admin = (await f.login("gestor1", "senha-teste-1")).body.token;
  const hash = (await f.ERP.Usuario.findByPk(1)).senha;
  await f.ERP.Usuario.bulkCreate(
    Array.from({ length: 12 }, (_, i) => ({
      nome: i === 0 ? "<img src=x onerror=alert(1)>" : "Pessoa " + i,
      usuario: "pessoa" + i,
      senha: hash,
      empresas: [1],
      grupoUsuario: "Usuários",
      ativo: i !== 0,
    })),
  );
  const { d, errors } = browser(t, f, admin, "usuario");
  assert.match(d.querySelector("tbody").textContent, /Carregando/);
  await wait(() => d.querySelector("tbody tr a"));
  assert.match(d.querySelector(".pagination-info").textContent, /13 usuários/);
  assert.equal(d.querySelectorAll("tbody tr").length, 13);
  assert.equal(d.querySelector("tbody img"), null);
  assert.match(d.querySelector("tbody").textContent, /<img/);
  d.querySelector("#itemsPerPage").value = "10";
  d.querySelector("#itemsPerPage").dispatchEvent(
    new d.defaultView.Event("change"),
  );
  await wait(() => d.querySelectorAll("tbody tr").length === 10);
  assert.match(d.querySelector(".page-info").textContent, /1–10 de 13/);
  d.querySelectorAll(".btn-page")[1].click();
  await wait(() => /11–13/.test(d.querySelector(".page-info").textContent));
  assert.equal(d.querySelectorAll("tbody tr").length, 3);
  d.querySelector("#statusFilter").value = "inativo";
  d.querySelector("#statusFilter").dispatchEvent(
    new d.defaultView.Event("change"),
  );
  await wait(() => /1–1 de 1/.test(d.querySelector(".page-info").textContent));
  d.querySelector("#searchUsuario").value = "inexistente";
  d.querySelector(".btn-pesquisar").click();
  await wait(() => /Nenhum usuário/.test(d.querySelector("tbody").textContent));
  assert.match(d.querySelector(".page-info").textContent, /0–0 de 0/);
  assert.equal(d.querySelector(".btn-page").disabled, true);
  assert.deepEqual(errors, []);
});
test("Falha de consulta tem mensagem e repetição; não se apresenta como ausência de usuários", async (t) => {
  const f = await setup(t),
    token = (await f.login("gestor1", "senha-teste-1")).body.token;
  let fail = true;
  const { d } = browser(t, f, token, "usuario", "", async (url) =>
    url.includes("paginado") && fail
      ? new Response(JSON.stringify({ error: "Falha simulada de consulta" }), {
          status: 503,
          headers: { "Content-Type": "application/json" },
        })
      : null,
  );
  await wait(() =>
    /Falha ao consultar/.test(d.querySelector("tbody").textContent),
  );
  assert.doesNotMatch(d.querySelector("tbody").textContent, /Nenhum usuário/);
  assert.match(d.querySelector(".page-info").textContent, /0–0 de 0/);
  fail = false;
  d.querySelector("tbody button").click();
  await wait(() => d.querySelector("tbody a"));
  assert.match(d.querySelector(".page-info").textContent, /1–1 de 1/);
});
test("Formulário cadastra e persiste uma conta real; edição mantém senha em branco", async (t) => {
  const f = await setup(t),
    token = (await f.login("gestor1", "senha-teste-1")).body.token;
  const { d } = browser(t, f, token, "novo-usuario");
  await wait(() => !d.querySelector("fieldset").disabled);
  assert.equal(d.querySelector("#grupoUsuario").value, "Usuários");
  assert.equal(d.querySelector("#senha").value, "");
  assert.equal(d.querySelector("#senha").required, true);
  d.querySelector("#nomeUsuario").value = "Usuário pelo formulário";
  d.querySelector("#usuario").value = "conta-via-form";
  d.querySelector("#senha").value = "senha-via-form";
  d.querySelector("#confirmarSenha").value = "senha-via-form";
  d.querySelector("form").dispatchEvent(
    new d.defaultView.Event("submit", { cancelable: true }),
  );
  let newUser;
  await wait(() =>
    /Salvando/.test(d.querySelector("#usuarioMensagem").textContent),
  );
  for (let i = 0; i < 100; i++) {
    newUser = await f.ERP.Usuario.findOne({
      where: { usuario: "conta-via-form" },
    });
    if (newUser) break;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.ok(newUser);
  assert.deepEqual(newUser.empresas, [1]);
  assert.equal((await f.login("conta-via-form", "senha-via-form")).status, 200);
  const form2 = browser(t, f, token, "novo-usuario", "?id=" + newUser.id);
  await wait(() => !form2.d.querySelector("fieldset").disabled);
  assert.equal(
    form2.d.querySelector("#nomeUsuario").value,
    "Usuário pelo formulário",
  );
  assert.equal(form2.d.querySelector("#senha").value, "");
  assert.equal(form2.d.querySelector("#senha").required, false);
  const oldHash = newUser.senha;
  form2.d.querySelector("#nomeUsuario").value = "Nome persistido";
  form2.d
    .querySelector("form")
    .dispatchEvent(new form2.w.Event("submit", { cancelable: true }));
  for (let i = 0; i < 100; i++) {
    await newUser.reload();
    if (newUser.nome === "Nome persistido") break;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.equal(newUser.nome, "Nome persistido");
  assert.equal(newUser.senha, oldHash);
  const form3 = browser(t, f, token, "novo-usuario", "?id=" + newUser.id);
  await wait(() => !form3.d.querySelector("fieldset").disabled);
  assert.equal(form3.d.querySelector("#nomeUsuario").value, "Nome persistido");
});
test("Interface do colaborador permite sua edição e oculta cadastro e troca de perfil", async (t) => {
  const f = await setup(t),
    u = await f.ERP.Usuario.create({
      nome: "Básico",
      usuario: "basico-ui",
      senha: "senha-basico",
      grupoUsuario: "Usuários",
      empresas: [1],
      ativo: true,
    });
  const token = (await f.login("basico-ui", "senha-basico")).body.token;
  const list = browser(t, f, token, "usuario");
  await wait(() => list.d.querySelector("tbody a"));
  assert.equal(list.d.querySelectorAll("tbody tr").length, 1);
  assert.equal(list.d.querySelector(".btn-adicionar-usuario").hidden, true);
  const form = browser(t, f, token, "novo-usuario", "?id=" + u.id);
  await wait(() => !form.d.querySelector("fieldset").disabled);
  assert.equal(form.d.querySelector("#grupoUsuario").disabled, true);
  assert.equal(form.d.querySelector("#ativo").disabled, true);
  assert.equal(form.d.querySelector("#senhaAtualGrupo").hidden, false);
  assert.equal(form.d.querySelector("#senhaAtual").value, "");
});
