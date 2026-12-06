"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  { JSDOM } = require("jsdom");
const root = path.resolve(__dirname, "../.."),
  front = path.join(root, "frontend"),
  code = fs.readFileSync(path.join(front, "clinica/integracoes.js"), "utf8");
const secoes = [
  "central",
  "prontuarios",
  "prevencao",
  "exames",
  "retornos",
  "documentos",
  "cadastros",
  "config",
];
const tick = () => new Promise((r) => setImmediate(r));
function arquivos(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((x) =>
      x.isDirectory()
        ? arquivos(path.join(dir, x.name))
        : x.name.endsWith(".html")
          ? [path.join(dir, x.name)]
          : [],
    );
}
function dom(
  t,
  {
    file = "dashboard.html",
    fetchImpl = async () => ({
      ok: true,
      json: async () => ({ visivel: true }),
    }),
  } = {},
) {
  const d = new JSDOM(fs.readFileSync(path.join(front, file), "utf8"), {
    url: "https://example.test/" + file,
    runScripts: "outside-only",
  });
  t.after(() => d.window.close());
  d.window.fetch = fetchImpl;
  return d;
}
test("os 108 submenus estáticos do ERP contêm os novos acessos e preservam os cadastros anteriores", () => {
  let total = 0;
  for (const file of arquivos(front)) {
    const html = fs.readFileSync(file, "utf8");
    if (!/<div\b[^>]*\bid\s*=\s*["']leftSubClinica["']/i.test(html)) continue;
    const d = new JSDOM(html, {
      url:
        "https://example.test/" +
        path.relative(front, file).split(path.sep).join("/"),
    });
    try {
      const menu = d.window.document.getElementById("leftSubClinica");
      assert.ok(menu, file);
      assert.equal(
        menu.querySelectorAll("[data-clinica-link]").length,
        8,
        file,
      );
      for (const s of secoes) {
        const links = menu.querySelectorAll('[data-clinica-link="' + s + '"]');
        assert.equal(links.length, 1, file + ": " + s);
        assert.equal(
          links[0].getAttribute("href"),
          "/clinica/index.html?secao=" + s,
          file,
        );
      }
      for (const name of [
        "medicamentos.html",
        "vacina.html",
        "periodicidade.html",
      ])
        assert.ok(
          [...menu.querySelectorAll("a")].some((a) =>
            a.href.endsWith("/item/clinica/" + name),
          ),
          file + ": " + name,
        );
      assert.ok(d.window.document.getElementById("leftBtnClinica"), file);
      assert.ok(d.window.document.getElementById("leftCaretClinica"), file);
      total++;
    } finally {
      d.window.close();
    }
  }
  assert.equal(total, 108);
});
test("integração usa Item → Clínica, remove somente o antigo grupo gerado e não duplica os acessos", async (t) => {
  const d = dom(t),
    w = d.window,
    side = w.document.querySelector(".sidebar"),
    menu = w.document.getElementById("leftSubClinica");
  const old = w.document.createElement("details");
  old.dataset.clinicaMenu = "1";
  old.textContent = "Clínica antiga gerada";
  side.append(old);
  w.eval(code);
  await tick();
  await tick();
  assert.equal(menu.querySelectorAll("[data-clinica-link]").length, 8);
  assert.equal(side.querySelectorAll("details[data-clinica-menu]").length, 0);
  w.eval(code);
  await tick();
  assert.equal(menu.querySelectorAll("[data-clinica-link]").length, 8);
});
test("menu antigo sem os novos links é complementado mesmo se a API estiver indisponível", async (t) => {
  const d = dom(t, { fetchImpl: async () => ({ ok: false, status: 503 }) }),
    w = d.window,
    menu = w.document.getElementById("leftSubClinica");
  menu.querySelectorAll("[data-clinica-link]").forEach((n) => n.remove());
  w.eval(code);
  await tick();
  await tick();
  assert.equal(menu.querySelectorAll("[data-clinica-link]").length, 8);
  assert.ok(
    [...menu.querySelectorAll("[data-clinica-link]")].every((n) => !n.hidden),
  );
});
test("dropdown funciona com o controlador original da página e mostra os novos links no mesmo container", async (t) => {
  const d = dom(t),
    w = d.window;
  w.eval(code);
  await tick();
  const html = fs.readFileSync(path.join(front, "dashboard.html"), "utf8"),
    chunk = html.match(
      /\/\/ Toggle para submenu aninhado Clínica([\s\S]*?)\/\/ Toggle para submenus em Atendimento/,
    );
  assert.ok(chunk);
  w.eval(chunk[1]);
  const menu = w.document.getElementById("leftSubClinica"),
    btn = w.document.getElementById("leftBtnClinica");
  menu.style.display = "none";
  btn.click();
  assert.equal(menu.style.display, "block");
  assert.equal(menu.querySelectorAll("[data-clinica-link]").length, 8);
  btn.click();
  assert.equal(menu.style.display, "none");
});
test("configuração explícita de ocultação continua respeitada sem remover os links antigos", async (t) => {
  const d = dom(t, {
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({
          visivel: false,
          oculto: true,
          motivo: "configuracao_empresa",
        }),
      }),
    }),
    w = d.window;
  w.eval(code);
  await tick();
  await tick();
  const menu = w.document.getElementById("leftSubClinica");
  assert.ok(
    [...menu.querySelectorAll("[data-clinica-link]")].every(
      (a) => a.hidden && a.style.getPropertyPriority("display") === "important",
    ),
  );
  assert.equal(
    menu.querySelector('a[href$="medicamentos.html"]').hidden,
    false,
  );
});
test("sidebar inserida depois do carregamento recebe os acessos sem dependência de uma nova chamada à API", async (t) => {
  const d = new JSDOM(
    "<!doctype html><html><head></head><body></body></html>",
    { url: "https://example.test/dashboard.html", runScripts: "outside-only" },
  );
  t.after(() => d.window.close());
  const w = d.window;
  w.fetch = async () => ({ ok: false, status: 503 });
  w.eval(code);
  await tick();
  const side = w.document.createElement("aside");
  side.className = "sidebar";
  side.innerHTML =
    '<div id="leftSubClinica" class="submenu"><a href="/item/clinica/medicamentos.html">Medicamentos</a></div>';
  w.document.body.append(side);
  await tick();
  assert.equal(side.querySelectorAll("[data-clinica-link]").length, 8);
  side.append(w.document.createElement("span"));
  await tick();
  assert.equal(side.querySelectorAll("[data-clinica-link]").length, 8);
});

test("falta de permissão e resposta antiga ambígua não removem os novos acessos", async (t) => {
  for (const resposta of [
    {
      visivel: true,
      oculto: false,
      autorizado: false,
      motivo: "sem_permissao",
    },
    { visivel: false },
  ]) {
    const d = dom(t, {
        fetchImpl: async () => ({ ok: true, json: async () => resposta }),
      }),
      w = d.window;
    w.eval(code);
    await tick();
    await tick();
    const links = [
      ...w.document.querySelectorAll("#leftSubClinica [data-clinica-link]"),
    ];
    assert.equal(links.length, 8);
    assert.ok(links.every((a) => !a.hidden));
  }
});
