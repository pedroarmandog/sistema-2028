const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  { JSDOM } = require("jsdom");
const { fixture } = require("./fixture.cjs");
async function until(fn) {
  for (let i = 0; i < 150; i++) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw Error("Interface não concluiu a operação esperada");
}
async function page(t, url = "/clinica/index.html?secao=prontuarios") {
  const f = await fixture(t);
  f.app.use(
    "/api/clinica",
    f.load("backend/clinica2/rotas.js").criar(f.clinica, {
      authUser: f.load("backend/middleware/authUser.js").authUser,
    }),
  );
  const dom = new JSDOM(
      '<!doctype html><main class="cl-root" id="clinica-root"></main>',
      { url: f.origin + url, runScripts: "outside-only" },
    ),
    w = dom.window;
  t.after(() => w.close());
  w.structuredClone = structuredClone;
  w.AbortSignal = AbortSignal;
  w.confirm = () => true;
  w.prompt = () => null;
  w.fetch = (u, o = {}) =>
    fetch(new URL(u, f.origin), {
      ...o,
      headers: { ...o.headers, Authorization: "Bearer " + f.tokens[1] },
    });
  w.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new w.Event("close"));
  };
  for (const file of ["clinica.js", "editor.js"])
    w.eval(
      fs.readFileSync(
        path.join(__dirname, "../../frontend/clinica", file),
        "utf8",
      ),
    );
  await until(() => w.document.querySelector("h1"));
  return { ...f, w, dom };
}
test("prontuários e editor renderizam dados reais e salvam anamnese pela API", async (t) => {
  const f = await page(t),
    w = f.w;
  await until(() => w.document.body.textContent.includes("Pet exclusivo 1"));
  assert.ok(!w.document.body.textContent.includes("Pet exclusivo 2"));
  const c = await f.clinica.iniciar(f.ctx, {
    petId: 1,
    chave: crypto.randomUUID(),
  });
  await w.PetHubClinica.editor(c.id);
  const d = w.document.querySelector("dialog[open]");
  assert.ok(d);
  assert.ok(d.textContent.includes("Anamnese"));
  const input = [...d.querySelectorAll("label")]
    .find((n) => n.textContent.includes("Queixa principal"))
    ?.querySelector("input");
  assert.ok(input);
  input.value = "Avaliação de pele";
  input.dispatchEvent(new w.Event("input", { bubbles: true }));
  [...d.querySelectorAll("button")]
    .find((n) => n.textContent === "Salvar rascunho")
    .click();
  await until(() => d.textContent.includes("Salvo em"));
  const actual = await f.clinica.detalhe(f.ctx, c.id);
  assert.equal(actual.registro.dados.anamnese.queixa, "Avaliação de pele");
});
test("central renderiza pacientes e indicadores, prevenção respeita filtro por pet", async (t) => {
  const f = await page(t, "/clinica/index.html?secao=central"),
    w = f.w;
  await until(() => w.document.querySelectorAll(".cl-stat").length === 8);
  assert.equal(w.document.querySelectorAll(".cl-error").length, 0);
  const section = w.document.createElement("section");
  w.document.body.append(section);
  await w.PetHubClinica.patient(1, section);
  assert.ok(
    section.textContent.includes(
      "Informação sobre alergias ainda não fornecida",
    ),
  );
  assert.ok(section.textContent.includes("Planos e contratos ativos"));
  assert.ok(!section.textContent.includes("Pet exclusivo 2"));
});

test("usuário comum abre configurações sem controles de permissão clínica e sem mistura entre empresas", async (t) => {
  const f = await page(t),
    w = f.w;
  await f.ERP.Usuario.update(
    { grupoUsuario: "Usuários", permissoes: [] },
    { where: { id: 2 } },
  );
  f.tokens[1] = require("jsonwebtoken").sign(
    { id: 2, empresaId: 2 },
    f.secret,
    { expiresIn: "1h" },
  );
  const target = w.document.createElement("section");
  w.document.body.append(target);
  await w.PetHubClinica.configuracoes(target);
  assert.ok(
    target.textContent.includes("Empresa e identificação profissional"),
  );
  assert.ok(!target.textContent.includes("Permissões da equipe"));
  assert.ok(!target.textContent.includes("Salvar permissões"));
  assert.ok(target.textContent.includes("Gestor 2"));
  assert.ok(!target.textContent.includes("Gestor 1"));
});

test("tela geral de permissões não oferece bloqueios clínicos e preserva os demais módulos", () => {
  const d = new JSDOM(
    fs.readFileSync(
      path.join(__dirname, "../../frontend/configuracoes/permissoes.html"),
      "utf8",
    ),
  );
  try {
    const doc = d.window.document;
    assert.equal(
      doc.querySelectorAll(
        '[data-permission="item.clinica"],[data-permission^="item.clinica."]',
      ).length,
      0,
    );
    assert.ok(
      doc.querySelectorAll('[data-permission^="financeiro"]').length > 0,
    );
    assert.ok(
      doc.querySelectorAll('[data-permission^="item.estoque"]').length > 0,
    );
  } finally {
    d.window.close();
  }
});
