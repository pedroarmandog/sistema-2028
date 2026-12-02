"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  { JSDOM } = require("jsdom");
const root = path.resolve(__dirname, "../../frontend");
function dom(file) {
  return new JSDOM(fs.readFileSync(path.join(root, file), "utf8"), {
    url: "https://example.test/" + file,
  }).window.document;
}
function normalize(n) {
  if (n.nodeType === 8) return null;
  if (n.nodeType === 3) {
    const t = n.textContent.replace(/\s+/g, " ").trim();
    return t || null;
  }
  return {
    tag: n.tagName,
    attrs: [...n.attributes]
      .map((a) => [
        a.name,
        ["href", "src"].includes(a.name) && !a.value.startsWith("#")
          ? new URL(a.value, "https://example.test/dashboard.html").href
          : a.name === "class"
            ? a.value
                .split(/\s+/)
                .filter((c) => c !== "active")
                .join(" ")
            : a.value,
      ])
      .sort(),
    children: [...n.childNodes].map(normalize).filter(Boolean),
  };
}
test("Menus da Central são o mesmo HTML do Dashboard, com título e caminhos ajustados", () => {
  const dash = dom("dashboard.html"),
    connect = dom("integracoes/index.html");
  const side = dash.querySelector(".sidebar").cloneNode(true);
  assert.deepEqual(
    normalize(connect.querySelector(".sidebar")),
    normalize(side),
  );
  const header = dash.querySelector(".header").cloneNode(true);
  header.querySelector("h1").textContent = "Integrações";
  assert.deepEqual(
    normalize(connect.querySelector(".header")),
    normalize(header),
  );
  assert.equal(connect.querySelectorAll(".header").length, 1);
  assert.equal(connect.querySelectorAll(".sidebar").length, 1);
  for (const node of connect.querySelectorAll(
    ".sidebar [href], .header [href]",
  )) {
    const a = node.getAttribute("href");
    assert(a === "" || a.startsWith("/") || a.startsWith("#"), a);
  }
  for (const src of [
    "/dashboard.css",
    "/colors.css",
    "/custom-colors.js",
    "/logo-manager.js",
    "/api-config.js",
  ])
    assert(connect.querySelector(`[href="${src}"], [src="${src}"]`), src);
  assert.equal(connect.body.dataset.dashboardWidgets, "off");
  assert(!connect.querySelector('script[src*="sidebar-navigation"]'));
});
test("CSS da Central preserva botões/links do cabeçalho e menu, e o mesmo JS não inicia indicadores nesta página", () => {
  const css = fs.readFileSync(
    path.join(root, "integracoes/estilos.css"),
    "utf8",
  );
  assert(!/\.pc-connect\s+(?:button|a)\s*[{,]/.test(css));
  assert(!/\.pc-connect\s+\.sidebar\s*\{\s*display:\s*none/.test(css));
  assert(!css.includes("margin-left: 140px"));
  const js = fs.readFileSync(path.join(root, "dashboard.js"), "utf8");
  assert(js.includes('if (document.body.dataset.dashboardWidgets !== "off")'));
  const guard = js.slice(
    js.indexOf('if (document.body.dataset.dashboardWidgets !== "off")'),
    js.indexOf("// Garantir que submenus"),
  );
  assert(guard.includes("DashboardApp.init()"));
  assert(guard.includes("setInterval"));
});

test("Scripts compartilhados operam menu superior e lateral sem consultar indicadores do Dashboard", async (t) => {
  const { VirtualConsole } = require("jsdom");
  const errors = [],
    calls = [],
    virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", (e) => errors.push(e.message));
  const instance = new JSDOM(
    fs.readFileSync(path.join(root, "integracoes/index.html"), "utf8"),
    {
      url: "https://example.test/integracoes/index.html",
      runScripts: "outside-only",
      virtualConsole,
    },
  );
  t.after(() => instance.window.close());
  const w = instance.window;
  await new Promise((r) =>
    w.document.addEventListener("DOMContentLoaded", r, { once: true }),
  );
  w.fetch = async (url) => {
    calls.push(String(url));
    return {
      ok: true,
      json: async () =>
        String(url).includes("usuarios/me")
          ? { nome: "Gustavo", empresaNome: "Empresa teste" }
          : [],
    };
  };
  w.eval(fs.readFileSync(path.join(root, "dashboard.js"), "utf8"));
  for (const script of w.document.querySelectorAll("script:not([src])"))
    w.eval(script.textContent);
  w.eval(fs.readFileSync(path.join(root, "integracoes/menu.js"), "utf8"));
  w.document.dispatchEvent(new w.Event("DOMContentLoaded"));
  w.document.getElementById("inicioRapidoBtn").click();
  assert(w.document.querySelector(".dropdown").classList.contains("open"));
  w.document.querySelector(".menu-toggle").click();
  assert(w.document.querySelector(".sidebar").classList.contains("collapsed"));
  assert(
    w.document
      .querySelector(".main-content")
      .classList.contains("sidebar-collapsed"),
  );
  w.document.querySelector(".menu-toggle").click();
  assert(!w.document.querySelector(".sidebar").classList.contains("collapsed"));
  w.document.getElementById("leftBtnNovo").click();
  assert.equal(w.document.getElementById("leftSubNovo").style.display, "block");
  assert.equal(w.document.querySelectorAll("#integracoesMenuItem").length, 1);
  await new Promise((r) => setTimeout(r, 30));
  assert(calls.some((url) => url.includes("usuarios/me")));
  assert(
    !calls.some((url) => url.includes("/api/dashboard/")),
    JSON.stringify(calls),
  );
  assert.deepEqual(errors, []);
});
