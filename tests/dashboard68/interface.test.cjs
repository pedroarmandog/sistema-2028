const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { JSDOM } = require("jsdom"),
  fs = require("node:fs"),
  path = require("node:path"),
  { root } = require("./fixture.cjs");
test("diálogo de importação oferece orientação e mapeamento de data original", async () => {
  const dom = new JSDOM('<div class="widget-actions"></div>', {
    url: "https://pethub.test/clientes.html",
    runScripts: "dangerously",
  });
  const win = dom.window;
  win.fetch = async (url) => ({
    ok: true,
    headers: { get: () => "application/json" },
    text: async () =>
      JSON.stringify(
        String(url).endsWith("/campos")
          ? {
              campos:
                require("../../backend/services/importacao/campos").campos(
                  "clientes",
                ),
              centros: [],
              limites: { linhas: 2500, megabytes: 5 },
            }
          : { operacao: null },
      ),
  });
  const script = win.document.createElement("script");
  script.dataset.tipo = "clientes";
  script.dataset.alvo = ".widget-actions";
  script.textContent = fs.readFileSync(
    path.join(root, "frontend/importacao.js"),
    "utf8",
  );
  win.document.body.append(script);
  win.document.dispatchEvent(new win.Event("DOMContentLoaded"));
  const launch = win.document.querySelector(".ph-import-launch");
  assert.ok(launch);
  await launch.onclick();
  const texto = win.document.querySelector("[data-cadastro-original]");
  assert.ok(texto);
  assert.match(texto.textContent, /dd\/mm\/aaaa/);
  assert.match(texto.textContent, /entrada no PetHub/);
  assert.ok(
    require("../../backend/services/importacao/campos").campos("clientes")
      .cadastro_original,
  );
  win.close();
});
