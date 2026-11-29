const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm"),
  path = require("node:path");
const src = fs.readFileSync(
  path.join(__dirname, "../../frontend/dashboard.js"),
  "utf8",
);
const inicio = src.indexOf("async function carregarUsuarioLogado()");
const fn = src.slice(inicio, src.indexOf("// Injetar CSS", inicio));
test("cabeçalho usa /me com cookie de sessão e ignora identificador antigo", async () => {
  for (const base of [
    "/api",
    "https://api.exemplo.test",
    "https://api.exemplo.test/api/",
  ]) {
    const chamadas = [];
    const ctx = {
      window: { __API_BASE__: base },
      document: { cookie: "usuarioLogadoId=30002" },
      console,
      fetch: async (url, options) => {
        chamadas.push({ url, options });
        return {
          ok: true,
          json: async () => ({
            id: 1,
            nome: "Gestor correto",
            empresaNome: "Empresa correta",
          }),
        };
      },
    };
    vm.createContext(ctx);
    vm.runInContext(fn, ctx);
    const r = await ctx.carregarUsuarioLogado();
    assert.equal(r.nome, "Gestor correto");
    assert.equal(r.nomeEmpresa, "Empresa correta");
    assert.match(chamadas[0].url, /\/api\/usuarios\/me$/);
    assert.ok(!chamadas[0].url.includes("/api/api"));
    assert.equal(chamadas[0].options.credentials, "include");
  }
});
