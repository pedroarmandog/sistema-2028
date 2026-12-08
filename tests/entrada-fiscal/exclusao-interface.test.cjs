const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  { JSDOM } = require("jsdom");
const root = path.resolve(__dirname, "../..");
async function pagina(t, { falhas = [] } = {}) {
  const dom = new JSDOM(
      fs.readFileSync(
        path.join(root, "frontend/compras/entrada-mercadoria.html"),
        "utf8",
      ),
      {
        url: "https://pethub.test/compras/entrada-mercadoria.html",
        runScripts: "outside-only",
        pretendToBeVisual: true,
      },
    ),
    w = dom.window;
  t.after(() => w.close());
  const calls = [],
    errors = [];
  w.console = { log() {}, debug() {}, warn() {}, error() {} };
  w.alert = () => {};
  w.requestAnimationFrame = (fn) => fn();
  w.setTimeout = () => 0;
  w.setInterval = () => 0;
  w.addEventListener("error", (e) => {
    errors.push(e.error);
    e.preventDefault();
  });
  w.fetch = async (url, o = {}) => {
    calls.push({ url, options: o });
    if (o.method === "DELETE") {
      const id = Number(url.split("/").at(-1));
      return new Response(
        JSON.stringify(
          falhas.includes(id)
            ? { error: "Estoque insuficiente para Produto teste." }
            : { success: true, estoquePreservado: true },
        ),
        { status: falhas.includes(id) ? 409 : 200 },
      );
    }
    return new Response(
      JSON.stringify(
        String(url) === "/api/entrada/manual"
          ? [1, 2].map((id) => ({
              id,
              fornecedor: "Fornecedor " + id,
              numero: "M-" + id,
              situacao: "concluido",
              valorTotal: 2000,
              itens: [],
              estoqueProcessado: false,
            }))
          : [],
      ),
    );
  };
  w.eval(
    fs.readFileSync(
      path.join(root, "frontend/compras/entrada-mercadoria.js"),
      "utf8",
    ),
  );
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  return { w, calls, errors };
}
async function excluir(f, ids) {
  const { w } = f;
  for (const id of ids) {
    const c = w.document.querySelector('tbody input[data-id="' + id + '"]');
    assert.ok(c);
    c.checked = true;
  }
  w.document.getElementById("btnIgnorar").click();
  const confirmar = w.document.getElementById("__btnConfirmarExcluir");
  assert.ok(confirmar);
  assert.ok(
    confirmar.parentElement.parentElement.textContent.includes(
      "estoque atual será mantido",
    ),
  );
  confirmar.click();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
}
test("falha real do servidor mantém nota na lista e mostra motivo em vez de sucesso falso", async (t) => {
  const f = await pagina(t, { falhas: [1] });
  await excluir(f, [1]);
  assert.ok(f.w.document.querySelector('tbody input[data-id="1"]'));
  assert.ok(f.w.document.body.textContent.includes("Estoque insuficiente"));
  assert.ok(f.w.document.body.textContent.includes("mantida(s) na lista"));
});
test("lote parcial remove somente sucesso, preserva falha e avisa sobre estoque legado", async (t) => {
  const f = await pagina(t, { falhas: [2] });
  await excluir(f, [1, 2]);
  assert.equal(f.w.document.querySelector('tbody input[data-id="1"]'), null);
  assert.ok(f.w.document.querySelector('tbody input[data-id="2"]'));
  assert.ok(
    f.w.document.body.textContent.includes("foi mantido por falta de rastreio"),
  );
  assert.equal(f.calls.filter((c) => c.options.method === "DELETE").length, 2);
});
