const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  { JSDOM } = require("jsdom");
const code = fs.readFileSync(
  path.join(__dirname, "../../frontend/compras/entrada-documentos.js"),
  "utf8",
);
async function page(t) {
  const d = new JSDOM(
      '<table class="entradas-table"><thead><input type="checkbox" id="selectAll"></thead><tbody id="entradasTableBody">' +
        [1, 2, 3, 4]
          .map(
            (id) => `<tr><td><input type="checkbox" data-id="${id}"></td></tr>`,
          )
          .join("") +
        '</tbody></table><div class="actions-footer"><button id="btnDANFE" disabled>DANFE</button><button id="btnDownloadXML" disabled>XML</button><button id="btnEspelho">Espelho</button></div>',
      {
        url: "https://pethub.test/compras/entrada-mercadoria.html",
        runScripts: "outside-only",
      },
    ),
    w = d.window;
  t.after(() => w.close());
  const calls = [],
    downloads = [],
    popups = [];
  let popupBloqueado = false;
  w.URL.createObjectURL = (blob) => {
    downloads.push(blob);
    return "blob:documento-" + downloads.length;
  };
  w.URL.revokeObjectURL = () => {};
  w.setTimeout = () => 0;
  w.fetch = async (url, options) => {
    calls.push({ url, options });
    const id = /entrada\/(\d+)/.exec(url)?.[1];
    if (url.endsWith("/documento"))
      return new Response(
        JSON.stringify(
          id === "1"
            ? { disponivel: true, danfeDisponivel: true, chave: "CHAVE1" }
            : id === "4"
              ? {
                  disponivel: true,
                  danfeDisponivel: false,
                  chave: "CHAVE4",
                  mensagem: "Modalidade não suportada para DANFE.",
                }
              : {
                  disponivel: false,
                  podeVincular: id === "3",
                  mensagem:
                    id === "2"
                      ? "Entrada manual sem XML fiscal vinculado."
                      : "O XML original desta nota fiscal não está disponível.",
                },
        ),
        { headers: { "Content-Type": "application/json" } },
      );
    if (url.endsWith("/danfe"))
      return new Response(Buffer.from("%PDF-1.4 PDF de teste"), {
        headers: { "Content-Type": "application/pdf" },
      });
    return new Response("<NFe>original</NFe>", {
      headers: { "Content-Type": "application/xml" },
    });
  };
  w.open = () => {
    if (popupBloqueado) return null;
    const tab = {
      document: { body: {} },
      location: {
        replace(url) {
          tab.url = url;
        },
      },
      close() {
        tab.closed = true;
      },
    };
    popups.push(tab);
    return tab;
  };
  w.HTMLAnchorElement.prototype.click = function () {
    calls.push({ download: this.download, href: this.href });
  };
  w.eval(code);
  await new Promise((r) => setImmediate(r));
  const tick = async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  };
  async function choose(ids) {
    for (const input of w.document.querySelectorAll("tbody input"))
      input.checked = ids.includes(Number(input.dataset.id));
    const target = w.document.querySelector("tbody input");
    target.dispatchEvent(new w.Event("change", { bubbles: true }));
    await tick();
  }
  return {
    w,
    calls,
    downloads,
    popups,
    choose,
    tick,
    setPopupBloqueado(v) {
      popupBloqueado = v;
    },
  };
}
test("seleção nenhuma/única/múltipla/manual atualiza botões imediatamente e Espelho fica oculto", async (t) => {
  const p = await page(t),
    $ = (id) => p.w.document.getElementById(id);
  assert.equal($("btnDANFE").disabled, true);
  assert.equal($("btnDownloadXML").disabled, true);
  assert.equal($("btnEspelho").hidden, true);
  await p.choose([1]);
  assert.equal($("btnDANFE").disabled, false);
  assert.equal($("btnDownloadXML").disabled, false);
  await p.choose([1, 3]);
  assert.equal($("btnDANFE").disabled, true);
  assert.match($("entradaDocumentoAviso").textContent, /apenas uma/);
  await p.choose([2]);
  assert.equal($("btnDownloadXML").disabled, true);
  assert.match($("entradaDocumentoAviso").textContent, /manual/);
  await p.choose([]);
  assert.equal($("btnDANFE").disabled, true);
  await p.choose([4]);
  assert.equal($("btnDANFE").disabled, true);
  assert.equal($("btnDownloadXML").disabled, false);
});
test("DANFE abre aba sincronamente, faz requisição autenticada por ID e XML inicia download com nome correto", async (t) => {
  const p = await page(t),
    $ = (id) => p.w.document.getElementById(id);
  await p.choose([1]);
  $("btnDANFE").click();
  assert.equal(p.popups.length, 1);
  assert.equal($("btnDANFE").disabled, true);
  await p.tick();
  assert.equal(p.popups[0].url, "blob:documento-1");
  assert.equal(p.popups[0].opener, null);
  assert.equal(
    p.calls.find((c) => c.url?.endsWith("/1/danfe")).options.credentials,
    "include",
  );
  $("btnDownloadXML").click();
  await p.tick();
  assert.ok(p.calls.some((c) => c.download === "NFe-CHAVE1.xml"));
  assert.equal(p.downloads.length, 2);
  p.setPopupBloqueado(true);
  $("btnDANFE").click();
  assert.match($("entradaDocumentoAviso").textContent, /bloqueou a nova aba/);
});
