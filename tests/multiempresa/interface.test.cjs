const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  { JSDOM } = require("jsdom");
const root = path.resolve(__dirname, "../.."),
  read = (p) => fs.readFileSync(path.join(root, p), "utf8");
test("grupos: paginação usa dados reais, escapa texto e não mantém contagem fictícia", () => {
  const html = read("frontend/grupos-clientes.html"),
    dom = new JSDOM(html, {
      url: "https://erp.example.test/grupos-clientes.html",
      runScripts: "outside-only",
    }),
    w = dom.window;
  const source = read("frontend/grupos-clientes.js");
  w.eval(
    source.slice(
      0,
      source.indexOf("document.addEventListener('DOMContentLoaded'"),
    ) +
      "\n" +
      source.slice(source.lastIndexOf("function escapeGrupo")) +
      "\nwindow.Manager=GruposClientesManager;",
  );
  const m = Object.create(w.Manager.prototype);
  Object.assign(m, { currentPage: 1, itemsPerPage: 50, filteredGrupos: [] });
  m.renderTable();
  assert.match(
    w.document.getElementById("paginationInfo").textContent,
    /0-0 de 0/,
  );
  m.filteredGrupos = Array.from({ length: 51 }, (_, i) => ({
    id: i + 1,
    nome: i === 0 ? "<img src=x onerror=alert(1)>" : "Grupo " + i,
    quantidadeClientes: 2,
  }));
  m.renderTable();
  assert.equal(w.document.querySelectorAll("#gruposTableBody tr").length, 50);
  assert.equal(w.document.querySelectorAll("#gruposTableBody img").length, 0);
  assert.match(
    w.document.getElementById("paginationInfo").textContent,
    /1-50 de 51/,
  );
  m.setupEventListeners();
  w.document.querySelector("[data-action=next] i").click();
  assert.equal(m.currentPage, 2);
  assert.equal(w.document.querySelectorAll("#gruposTableBody tr").length, 1);
  assert.equal(w.document.getElementById("itemsPerPage").value, "50");
  dom.window.close();
});
test("centros: seleção recarrega a API ao reabrir, mantém descrição e não mistura unidade no campo", async () => {
  const dom = new JSDOM('<div><input id="centroResultado"></div>', {
      url: "https://erp.example.test/item/novo-produto.html",
      runScripts: "outside-only",
    }),
    w = dom.window;
  let n = 0;
  w.ApiClient = {
    getCentrosResultado: async () => {
      n++;
      return [{ descricao: "Centro " + n, unidade: "Saúde" }];
    },
  };
  w.HTMLDialogElement.prototype.showModal = function(){ this.open=true; };
  w.HTMLDialogElement.prototype.close = function(){ this.open=false;this.dispatchEvent(new w.Event('close')); };
  w.eval(read("frontend/components/centro-resultado-seletor.js"));
  const s = read("frontend/item/novo-produto.js"),
    a = s.indexOf("async function fetchCentroResultados()"),
    b = s.indexOf("// Registrar quick-new para agrupamento", a);
  w.eval(s.slice(a, b));
  w.configurarDropdownCentroResultado();
  const input = w.document.getElementById("centroResultado");
  input.click();
  await new Promise((r) => setImmediate(r));
  w.document.querySelector("#centro-resultado-opcoes .select-item[role=option]").click();
  assert.equal(input.value, "Centro 1");
  input.click();
  await new Promise((r) => setImmediate(r));
  assert.equal(n, 2);
  assert.match(
    w.document.querySelector("#centro-resultado-opcoes .select-item[role=option]").textContent,
    /Centro 2/,
  );
  dom.window.close();
});
test("PWA gestor offline não reutiliza resposta privada armazenada por outra sessão", async () => {
  const handlers = {},
    ctx = {
      self: {
        addEventListener: (n, fn) => (handlers[n] = fn),
        location: { origin: "https://erp.example.test" },
      },
      console: { log() {}, warn() {} },
      URL,
      Response,
      fetch: async () => {
        throw Error("offline");
      },
      caches: {
        match: () => {
          throw Error("Cache privado não deve ser consultado");
        },
      },
    };
  vm.runInNewContext(read("frontend/mobile/service-worker.js"), ctx);
  let result;
  handlers.fetch({
    request: { url: "https://erp.example.test/api/clientes", method: "GET" },
    respondWith: (p) => (result = p),
  });
  const r = await result;
  assert.equal(r.status, 503);
  assert.equal((await r.json()).offline, true);
});
