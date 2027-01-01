const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { fixture } = require("./fixture.cjs");
const { JSDOM } = require("jsdom"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const root = path.resolve(__dirname, "../..");
for (const arquivo of ["editar-produto.js", "novo-produto.js"])
  test(
    arquivo +
      ": prévia usa a resposta real e exibe os dois profissionais do perfil",
    async (t) => {
      const f = await fixture(t);
      const perfil = await f.m.PerfilComissao.create({
        empresa_id: 1,
        tipo: "produto",
        perfilVendedor: "PRODUTOS",
        percentual: 0,
      });
      for (const [id, nome] of [
        [1, "Bruno Silva"],
        [30001, "Ricardo"],
      ])
        await f.m.Profissional.create({
          id,
          nome,
          codigo: "P" + id,
          empresa_id: 1,
          perfilComissao: perfil.id,
        });
      const dom = new JSDOM(
        '<div class="form-group"><input id="perfilComissao"></div>',
      );
      const source = fs.readFileSync(
        path.join(root, "frontend/item", arquivo),
        "utf8",
      );
      const start = source.indexOf(
          "async function mostrarPainelComissaoProduto(",
        ),
        end = source.indexOf("\nasync function fetchPerfisValidadeNovo", start);
      assert.ok(start >= 0 && end > start);
      const ctx = {
        document: dom.window.document,
        ApiClient: {
          request: async (p) => {
            const r = await f.call("/api" + p);
            assert.equal(r.status, 200);
            return r.body;
          },
        },
        console,
      };
      const render = vm.runInNewContext(
        source.slice(start, end) + "\nmostrarPainelComissaoProduto;",
        ctx,
      );
      await render("PRODUTOS");
      const painel = dom.window.document.getElementById(
        "comissao-perfil-lista",
      );
      assert.match(painel.textContent, /Bruno Silva/);
      assert.match(painel.textContent, /Ricardo/);
      assert.match(painel.textContent, /Não definido/);
      assert.ok(!painel.textContent.includes("Nenhum profissional"));
      assert.ok(!painel.textContent.includes("0.00%"));
      await f.m.Comissao.create({
        empresa_id: 1,
        perfilProduto: "PRODUTOS",
        perfilVendedor: "Regra",
        percentual: 5,
      });
      await render("PRODUTOS");
      assert.equal(
        dom.window.document.querySelectorAll("#comissao-perfil-lista tbody tr")
          .length,
        2,
      );
      assert.equal(
        (
          dom.window.document
            .getElementById("comissao-perfil-lista")
            .textContent.match(/5\.00%/g) || []
        ).length,
        2,
      );
      dom.window.close();
    },
  );
test("editar profissional pré-seleciona somente o ID salvo, sem confundir o percentual com perfil", async () => {
  const dom = new JSDOM('<select id="perfilComissao"></select>'),
    source = fs.readFileSync(
      path.join(root, "frontend/configuracoes/cadastro-profissional.js"),
      "utf8",
    );
  const start = source.indexOf(
      "async function carregarPerfisComissaoProfissional(",
    ),
    end = source.indexOf("\nfunction inicializarCalendario", start);
  const editStart = source.indexOf("async function carregarDadosProfissional("),
    editEnd = source.indexOf("// Preencher formulário", editStart);
  let pessoa = { id: 1, nome: "Bruno Silva", perfilComissao: 7, comissao: 5 };
  const ctx = vm.createContext({
    document: dom.window.document,
    console: { log() {}, error() {}, warn() {} },
    fetch: async (url) => {
      assert.equal(url, "/api/perfis-comissao?tipo=produto");
      return {
        ok: true,
        json: async () => [
          { id: 7, perfilVendedor: "PRODUTOS", tipo: "produto" },
        ],
      };
    },
    ApiClient: { getProfissional: async () => pessoa },
    _profissionalEditandoDbId: null,
    preencherFormulario() {},
    mostrarNotificacao() {},
  });
  vm.runInContext(
    source.slice(start, end) + "\n" + source.slice(editStart, editEnd),
    ctx,
  );
  await ctx.carregarDadosProfissional(1);
  assert.equal(dom.window.document.getElementById("perfilComissao").value, "7");
  pessoa = { id: 1, nome: "Bruno Silva", perfilComissao: null, comissao: 7 };
  await ctx.carregarDadosProfissional(1);
  assert.equal(dom.window.document.getElementById("perfilComissao").value, "");
  dom.window.close();
});
