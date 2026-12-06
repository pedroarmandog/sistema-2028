const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const { JSDOM } = require("jsdom");
const tick = () => new Promise((r) => setTimeout(r, 0));
test("mapeamento separa tutor/pet, prévia exibe ambos e confirmação mantém a ação de vínculo", async (t) => {
  const d = new JSDOM(
      '<div id="actions"></div><script data-tipo="clientes" data-alvo="#actions"></script>',
      { url: "https://pethub.test/clientes.html", runScripts: "outside-only" },
    ),
    w = d.window;
  t.after(() => w.close());
  await new Promise((r) =>
    w.document.addEventListener("DOMContentLoaded", r, { once: true }),
  );
  Object.defineProperty(w.document, "currentScript", {
    value: w.document.querySelector("script"),
  });
  const calls = [];
  w.fetch = async (url, o = {}) => {
    calls.push({ url, o });
    let data = {};
    if (url.endsWith("/campos"))
      data = {
        campos: {
          nome: ["Nome"],
          pet_nome: ["Pet · Nome"],
          pet_genero: ["Pet · Sexo"],
        },
        centros: [],
      };
    else if (url.endsWith("/operacoes/atual")) data = { operacao: null };
    else if (url.endsWith("/analisar"))
      data = {
        token: "teste",
        conjunto: true,
        cabecalho: ["nome", "pet_nome", "pet_sexo"],
        mapeamento: ["nome", "pet_nome", "pet_genero"],
        linhas: [
          {
            linha: 2,
            conjunto: 1,
            existente: "1",
            acao: "vincular",
            dados: { nome: "Ana" },
            pet: { nome: "Thor", genero: "Macho" },
          },
        ],
        resumo: { total: 1, pets: 1, erros: 0 },
      };
    else
      data = {
        operacao: {
          id: "job",
          conjunto: true,
          estado: "concluido",
          total: 1,
          processados: 1,
          petsCriados: 1,
          clientesCriados: 0,
        },
      };
    return { ok: true, status: 200, text: async () => JSON.stringify(data) };
  };
  w.eval(
    fs.readFileSync(
      path.join(__dirname, "../../frontend/importacao.js"),
      "utf8",
    ),
  );
  w.document.querySelector(".ph-import-launch").click();
  await tick();
  const input = w.document.querySelector("input[type=file]");
  Object.defineProperty(input, "files", {
    value: [
      new w.File(["nome;pet_nome;pet_sexo\nAna;Thor;Macho"], "clientes.csv"),
    ],
  });
  input.onchange();
  [...w.document.querySelectorAll("button")]
    .find((b) => b.textContent === "Analisar planilha")
    .click();
  await tick();
  assert.equal(
    w.document.querySelectorAll('optgroup[label="Dados do pet"]').length,
    3,
  );
  assert.match(
    w.document.querySelector(".table-wrap").textContent,
    /Pet · Nome = Thor/,
  );
  assert.equal(
    w.document.querySelector(".table-wrap select").value,
    "vincular",
  );
  w.document.querySelector("[data-confirmar]").click();
  await tick();
  const req = calls.find((c) => c.url.endsWith("/operacoes"));
  assert.ok(req);
  assert.equal(JSON.parse(req.o.body).token, "teste");
  assert.match(
    w.document.querySelector("[data-job-quantidade]").textContent,
    /1 pets criados/,
  );
});
