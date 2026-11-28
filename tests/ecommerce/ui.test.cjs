"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  { JSDOM } = require("jsdom");
const { documento } = require("../../backend/ecommerce/render"),
  V = require("../../backend/ecommerce/validacao");
const produto = {
  id: "kg",
  nome: "Ração Sênior",
  unidade: "KG",
  tipo: "produto",
  preco: 19.9,
  estoque: 15,
  galeria: [],
  descricao: "Cuidado diário.",
};
const tick = () => new Promise((r) => setImmediate(r));
function page(modelo = "loja") {
  const cfg = V.config({
      nome: "Demo",
      whatsapp: "5531000000000",
      privacidade: "Privacidade",
      politicas: "Política",
      pagamentos: ["retirada"],
    }),
    html = documento({
      loja: { slug: "demo", modelo, demo: true },
      cfg,
      produtos: [produto],
      base: "https://loja.example.com",
    });
  const dom = new JSDOM(html, {
    url: "https://loja.example.com/loja/demo",
    runScripts: "outside-only",
  });
  const w = dom.window;
  w.HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  w.eval(fs.readFileSync("frontend/components/venda-calculos.js", "utf8"));
  w.eval(fs.readFileSync("frontend/components/quantidades.js", "utf8"));
  return { dom, w, d: w.document };
}
test("UI: peso com vírgula recalcula no input e envia a quantidade revisada ao servidor", async () => {
  const { dom, w, d } = page(),
    requests = [];
  w.fetch = async (url, options) => {
    requests.push({ url, body: JSON.parse(options.body) });
    return {
      ok: true,
      text: async () =>
        JSON.stringify({
          itens: [{ ...produto, quantidade: 0.25, total: 4.98 }],
          subtotal: 4.98,
          desconto: 0,
          frete: 0,
          total: 4.98,
          cotacao_id: "a".repeat(64),
        }),
    };
  };
  w.eval(fs.readFileSync("frontend/ecommerce/dist/loja.js", "utf8"));
  d.querySelector("[data-add]").click();
  d.getElementById("ec-cart-open").click();
  const qty = d.querySelector('input[aria-label^="Quantidade"]');
  qty.value = "0,250";
  qty.dispatchEvent(new w.Event("input", { bubbles: true }));
  assert.match(d.getElementById("ec-subtotal").textContent, /4,98/);
  [...d.querySelectorAll("#ec-dialog-content button")]
    .find((b) => b.textContent === "Continuar para entrega")
    .click();
  d.querySelector('[name="nome"]').value = "Teste";
  d.querySelector('[name="telefone"]').value = "31000000000";
  [...d.querySelectorAll("button")]
    .find((b) => b.textContent === "Revisar pedido")
    .click();
  await tick();
  assert.equal(requests[0].body.itens[0].quantidade, 0.25);
  assert.match(d.getElementById("ec-dialog-content").textContent, /0,250 KG/);
  assert.match(d.getElementById("ec-dialog-content").textContent, /4,98/);
  dom.window.close();
});
test("UI: modelo institucional não apresenta carrinho nem botão de compra", () => {
  const { dom, w, d } = page("institucional");
  w.eval(fs.readFileSync("frontend/ecommerce/dist/loja.js", "utf8"));
  assert.equal(d.querySelector("#ec-cart-open"), null);
  assert.equal(d.querySelector("[data-add]"), null);
  assert.ok(d.querySelector('a[href="#demo-servico"]'));
  assert.ok(d.body.classList.contains("ec-institucional"));
  dom.window.close();
});
test("HTML do painel reaproveita o shell oficial e não duplica IDs", () => {
  const dom = new JSDOM(
    fs.readFileSync("frontend/ecommerce/painel.html", "utf8"),
  );
  const d = dom.window.document,
    ids = [...d.querySelectorAll("[id]")].map((n) => n.id);
  assert.equal(ids.length, new Set(ids).size);
  assert.ok(d.querySelector(".sidebar .sidebar-nav"));
  assert.ok(d.querySelector(".header #inicioRapidoBtn"));
  assert.ok(d.querySelector("main#ecp-root"));
  assert.ok(d.querySelector('link[href="/dashboard.css"]'));
  dom.window.close();
});
test("prévia conserva o modo de rascunho na navegação e não cadastra consumidores", async () => {
  const cfg = V.config({
      nome: "Prévia",
      whatsapp: "5531000000000",
      privacidade: "Privacidade",
      politicas: "Trocas",
    }),
    html = documento({
      loja: { slug: "previa", modelo: "loja" },
      cfg,
      produtos: [produto],
      base: "https://loja.example.com",
      preview: true,
      previewQuery: "preview=abc&exp=123",
    }),
    dom = new JSDOM(html, {
      url: "https://loja.example.com/loja/previa?preview=abc&exp=123",
      runScripts: "outside-only",
    }),
    w = dom.window,
    d = w.document;
  assert.equal(
    d.querySelector('meta[name="robots"]').content,
    "noindex,nofollow",
  );
  for (const a of d.querySelectorAll('a[href^="/loja/"]'))
    assert.match(a.href, /preview=abc/);
  assert.doesNotMatch(
    d.querySelector('link[rel="canonical"]').href,
    /preview=/,
  );
  let requests = 0;
  w.fetch = async () => {
    requests++;
    throw Error("Uma prévia não deve chamar a API de conta.");
  };
  w.HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  w.eval(fs.readFileSync("frontend/components/venda-calculos.js", "utf8"));
  w.eval(fs.readFileSync("frontend/components/quantidades.js", "utf8"));
  w.eval(fs.readFileSync("frontend/ecommerce/dist/loja.js", "utf8"));
  d.getElementById("ec-account").click();
  await tick();
  assert.equal(requests, 0);
  dom.window.close();
});

test("editor controlado: cores, favicon, imagens mobile, seções e banners ativos renderizam sem HTML arbitrário", () => {
  const V = require("../../backend/ecommerce/validacao"),
    { documento } = require("../../backend/ecommerce/render");
  const cfg = V.config({
    nome: "Pet Teste",
    titulo: "Cuidados",
    botoes: "#224466",
    cabecalho: "#ffffff",
    rodape: "#112233",
    fundo: "#fffaf0",
    cards: "reto",
    botoes_estilo: "arredondado",
    favicon: "/ecommerce/assets/higiene.webp",
    hero: "/ecommerce/assets/hero.webp",
    hero_mobile: "/ecommerce/assets/conforto.webp",
    titulos: { categorias: "Escolha seu cuidado" },
    banners: [
      { ativo: false, titulo: "Banner oculto" },
      {
        titulo: "Banner visível",
        imagem: "/ecommerce/assets/alimentacao.webp",
        imagem_mobile: "/ecommerce/assets/brinquedos.webp",
        botao: "Ver ração",
        destino: "catalogo",
      },
    ],
  });
  const html = documento({
    loja: { slug: "teste", modelo: "loja" },
    cfg,
    base: "https://loja.exemplo.com",
  });
  assert.match(html, /--ec-button-color:#224466/);
  assert.match(html, /ec-cards-reto ec-buttons-arredondado/);
  assert.match(html, /Escolha seu cuidado/);
  assert.match(html, /<source media="\(max-width:600px\)"/);
  assert.match(html, /href="\/ecommerce\/assets\/higiene.webp"/);
  assert.match(html, /Ver ração/);
  assert.doesNotMatch(html, /<h2>Banner oculto/);
  assert.throws(() => V.config({ botoes: "red;display:none" }));
  assert.throws(() =>
    V.config({ hero_mobile: "https://externo.test/imagem.png" }),
  );
});
