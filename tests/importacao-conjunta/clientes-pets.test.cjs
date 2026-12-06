const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { fixture } = require("../multiempresa/fixture.cjs");
async function setup(t) {
  let processor;
  t.after(() => processor?.parar());
  const f = await fixture(t, { somenteModelos: true });
  const B = f.load("backend/services/importacao/modelos.js");
  await B.preparar();
  const O = f.load("backend/services/importacao/operacoes.js");
  await O.prepararEstrutura(f.db);
  const I = f.load("backend/services/clienteInteligencia.js");
  await I.preparar(f.db);
  const P = f.load("backend/services/importacao/pets.js");
  await P.prepararEstrutura(f.db);
  const C = f.load("backend/services/importacao/clientesPets.js");
  processor = O.criarProcessador({
    db: f.db,
    tamanho: 10,
    log: { info() {}, warn() {} },
  });

  async function finish(pre, choices = {}, emp = 1) {
    const j = await processor.iniciar(emp, 1, pre.token, choices, "clientes");
    for (let i = 0; i < 30; i++) {
      await processor.executarUma();
      const s = await processor.obter(emp, j.id);
      if (!["pendente", "processando"].includes(s.estado)) return s;
    }
    throw Error("Operação não terminou");
  }
  return { ...f, B, C, processor, finish };
}
const map = [
  "nome",
  "telefone",
  "pet_nome",
  "pet_especie",
  "pet_genero",
  "pet_data_nascimento",
  "pet_porte",
  "pet_alergias",
  "pet_alimentacao",
  "pet_pedigree_rg",
  "pet_tags",
  "pet_observacao",
  "pet_foto_url",
];
const row = [
  "Tutor novo",
  "31987654321",
  "Bobby",
  "Canina",
  "Macho",
  "15/02/2021",
  "Pequeno",
  "Frango",
  "Ração X",
  "RG-01",
  "Dócil, plano",
  "Atenção à pele",
  "https://example.test/bobby.jpg",
];
test("importa tutor com todos os campos do pet, cria vínculo real e não duplica na reimportação", async (t) => {
  const f = await setup(t),
    pre = await f.C.analisar({ linhas: [row] }, map, 1, 1);
  assert.equal(pre.resumo.erros, 0, JSON.stringify(pre.linhas));
  const r = await f.finish(pre);
  assert.equal(r.estado, "concluido", JSON.stringify(r));
  assert.equal(r.clientesCriados, 1);
  assert.equal(r.petsCriados, 1);
  const c = await f.ERP.Cliente.findOne({
      where: { nome: "Tutor novo", empresa_id: 1 },
    }),
    p = await f.ERP.Pet.findOne({
      where: { nome: "Bobby", cliente_id: c.id, empresa_id: 1 },
    });
  assert.equal(p.genero, "Macho");
  assert.equal(p.data_nascimento, "2021-02-15");
  assert.equal(p.alergias, "Frango");
  assert.equal(p.alimentacao, "Ração X");
  assert.equal(p.pedigree_rg, "RG-01");
  assert.equal(p.tags, "Dócil, plano");
  assert.equal(p.foto_url, "https://example.test/bobby.jpg");
  const again = await f.C.analisar({ linhas: [row] }, map, 1, 1);
  assert.equal(again.linhas[0].repetida, true);
  const rr = await f.finish(again);
  assert.equal(rr.petsCriados, 0);
  const report = await f.processor.relatorioFinal(1, r.id);
  assert.equal(report.relatorio[0].pet_id, p.id);
  assert.equal(report.relatorio[0].cliente_id, c.id);
});
test("um tutor com 23 pets atravessa checkpoints com um único cliente e reinício seguro", async (t) => {
  const f = await setup(t);
  const rows = Array.from({ length: 23 }, (_, i) => [
    "Tutor multi",
    "31986543210",
    "Pet " + i,
  ]);
  const pre = await f.C.analisar(
    { linhas: rows },
    ["nome", "telefone", "pet_nome"],
    1,
    1,
  );
  assert.equal(pre.resumo.erros, 0, JSON.stringify(pre.linhas));
  const r = await f.finish(pre);
  assert.equal(r.estado, "concluido", JSON.stringify(r));
  assert.equal(r.clientesCriados, 1);
  assert.equal(r.petsCriados, 23);
  assert.equal(
    await f.ERP.Cliente.count({
      where: { nome: "Tutor multi", empresa_id: 1 },
    }),
    1,
  );
  const c = await f.ERP.Cliente.findOne({
    where: { nome: "Tutor multi", empresa_id: 1 },
  });
  assert.equal(
    await f.ERP.Pet.count({ where: { cliente_id: c.id, empresa_id: 1 } }),
    23,
  );
});
test("tutor existente recebe novo pet sem apagar dados; atualizar só altera preenchidos", async (t) => {
  const f = await setup(t);
  const c = await f.ERP.Cliente.create({
    nome: "Ana",
    telefone: "31986543211",
    email: "ana@example.test",
    empresa_id: 1,
    observacoes: "Preservar",
  });
  const pre = await f.C.analisar(
    { linhas: [["Ana", "31986543211", "Luna", "Branca"]] },
    ["nome", "telefone", "pet_nome", "pet_pelagem"],
    1,
    1,
  );
  assert.equal(pre.linhas[0].acao, "vincular");
  const r = await f.finish(pre);
  assert.equal(r.clientesCriados, 0);
  assert.equal(r.petsCriados, 1);
  await c.reload();
  assert.equal(c.observacoes, "Preservar");
  const p = await f.ERP.Pet.findOne({
    where: { cliente_id: c.id, nome: "Luna" },
  });
  const update = await f.C.analisar(
    { linhas: [["Ana", "31986543211", "Luna", "Preta", "Observação nova"]] },
    ["nome", "telefone", "pet_nome", "pet_pelagem", "pet_observacao"],
    1,
    1,
  );
  const rr = await f.finish(update, { 2: "atualizar" });
  assert.equal(rr.petsAtualizados, 1);
  await p.reload();
  assert.equal(p.pelagem, "Preta");
  assert.equal(p.observacao, "Observação nova");
  assert.equal(p.cliente_id, c.id);
  await c.reload();
  assert.equal(c.email, "ana@example.test");
});
test("valida pet antes de gravar tutor; preserva importação somente do cliente e linha em branco", async (t) => {
  const f = await setup(t);
  const pre = await f.C.analisar(
    {
      linhas: [
        ["Invalido", "31987654321", "", "Canina"],
        ["Somente cliente", "31987654320", "", ""],
        ["", "", "", ""],
      ],
    },
    ["nome", "telefone", "pet_nome", "pet_especie"],
    1,
    1,
  );
  assert.equal(pre.resumo.erros, 1);
  const r = await f.finish(pre);
  assert.equal(r.rejeitados, 1);
  assert.equal(r.clientesCriados, 1);
  assert.equal(r.petsCriados, 0);
  assert.equal(await f.ERP.Cliente.count({ where: { nome: "Invalido" } }), 0);
});
test("não mistura empresas, não transfere pet por microchip e não mescla homônimos por nome", async (t) => {
  const f = await setup(t);
  const other = await f.ERP.Cliente.create({
    nome: "Tutor novo",
    telefone: "31987654321",
    empresa_id: 2,
  });
  const pre = await f.C.analisar({ linhas: [row] }, map, 1, 1);
  const r = await f.finish(pre);
  assert.equal(r.clientesCriados, 1);
  assert.equal(await f.ERP.Pet.count({ where: { cliente_id: other.id } }), 0);
  const owner = await f.ERP.Cliente.create({
    nome: "Dono chip",
    empresa_id: 1,
  });
  await f.ERP.Pet.create({
    nome: "Pet chip",
    cliente_id: owner.id,
    empresa_id: 1,
    chip: "CHIP-01",
  });
  const conflict = await f.C.analisar(
    { linhas: [["Outro", "31989999999", "Pet chip", "CHIP-01"]] },
    ["nome", "telefone", "pet_nome", "pet_chip"],
    1,
    1,
  );
  assert.equal(conflict.resumo.erros, 1);
  assert.match(conflict.linhas[0].erro, /outro tutor/);
  const hom = await f.C.analisar(
    {
      linhas: [
        ["Homônimo", "P1"],
        ["Homônimo", "P2"],
      ],
    },
    ["nome", "pet_nome"],
    1,
    1,
  );
  const h = await f.finish(hom);
  assert.equal(h.clientesCriados, 2);
  await assert.rejects(() => f.processor.obter(2, r.id), /não encontrada/);
});
test("falha na gravação do pet reverte cliente, marcas e checkpoint do mesmo lote", async (t) => {
  const f = await setup(t);
  const pre = await f.C.analisar({ linhas: [row] }, map, 1, 1);
  f.ERP.Pet.addHook("beforeCreate", "falharImportacao", () => {
    throw Error("falha simulada");
  });
  const r = await f.finish(pre);
  assert.equal(r.estado, "interrompido");
  assert.equal(r.processados, 0);
  assert.equal(await f.ERP.Cliente.count({ where: { nome: "Tutor novo" } }), 0);
  f.ERP.Pet.removeHook("beforeCreate", "falharImportacao");
  await f.processor.retomar(1, r.id);
  for (let i = 0; i < 4; i++) await f.processor.executarUma();
  const done = await f.processor.obter(1, r.id);
  assert.equal(done.estado, "concluido");
  assert.equal(done.petsCriados, 1);
  assert.equal(done.clientesCriados, 1);
});
test("cabeçalhos da planilha reconhecem automaticamente todos os campos do pet", () => {
  const {
    sugerir,
    campos,
  } = require("../../backend/services/importacao/campos");
  for (const key of Object.keys(campos("clientes")).filter((k) =>
    k.startsWith("pet_"),
  ))
    assert.equal(sugerir("clientes", key), key);
  assert.equal(sugerir("clientes", "pet_sexo"), "pet_genero");
  assert.equal(sugerir("clientes", "pet_observacoes"), "pet_observacao");
  assert.equal(sugerir("clientes", "Nome do tutor"), "nome");
});
test("HTTP analisa XLSX, oferece modelo com pets, confirma em lotes e exige acesso aos pets", async (t) => {
  const f = await setup(t),
    express = require("express"),
    jwt = require("jsonwebtoken"),
    XLSX = require("xlsx");
  const app = express();
  app.use(express.json());
  app.use(
    "/api/clientes/importacao",
    f.load("backend/routes/importacaoRoutes.js").criarRotas("clientes"),
  );
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  t.after(
    () =>
      new Promise((r) => {
        server.closeAllConnections();
        server.close(r);
      }),
  );
  const origin = "http://127.0.0.1:" + server.address().port,
    token = jwt.sign({ id: 1, empresaId: 1 }, f.secret, { expiresIn: "1h" });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([
      [
        "nome",
        "telefone",
        "pet_nome",
        "pet_sexo",
        "pet_data_nascimento",
        "pet_observacoes",
      ],
      ["Tutor XLSX", "31987654321", "Thor", "M", "01/04/2021", "Dócil"],
    ]),
    "Clientes",
  );
  const upload = () => {
    const form = new FormData();
    form.append(
      "arquivo",
      new Blob([XLSX.write(wb, { bookType: "xlsx", type: "buffer" })]),
      "clientes.xlsx",
    );
    return form;
  };
  const headers = { Authorization: "Bearer " + token };
  let response = await fetch(origin + "/api/clientes/importacao/modelo", {
    headers,
  });
  assert.equal(response.status, 200);
  assert.match(await response.text(), /Pet · Nome/);
  response = await fetch(origin + "/api/clientes/importacao/analisar", {
    method: "POST",
    headers,
    body: upload(),
  });
  const pre = await response.json();
  assert.equal(response.status, 200, JSON.stringify(pre));
  assert.equal(pre.conjunto, true);
  assert.equal(pre.resumo.erros, 0);
  assert.equal(pre.linhas[0].pet.genero, "Macho");
  response = await fetch(origin + "/api/clientes/importacao/confirmar", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ token: pre.token }),
  });
  assert.equal(response.status, 400);
  response = await fetch(origin + "/api/clientes/importacao/operacoes", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ token: pre.token }),
  });
  const started = await response.json();
  assert.equal(response.status, 202, JSON.stringify(started));
  for (let i = 0; i < 3; i++) await f.processor.executarUma();
  response = await fetch(
    origin + "/api/clientes/importacao/operacoes/" + started.operacao.id,
    { headers },
  );
  assert.equal((await response.json()).operacao.petsCriados, 1);
  await f.ERP.Usuario.update(
    { permissoes: ["cliente.novo"] },
    { where: { id: 1 } },
  );
  response = await fetch(origin + "/api/clientes/importacao/analisar", {
    method: "POST",
    headers,
    body: upload(),
  });
  assert.equal(response.status, 403);
  response = await fetch(origin + "/api/clientes/importacao/campos");
  assert.equal(response.status, 401);
});
test("fluxos sem campos de pet continuam importando clientes em lotes e produtos diretamente", async (t) => {
  const f = await setup(t),
    S = f.load("backend/services/importacao/servico.js");
  const pre = await S.analisar(
    "clientes",
    { linhas: [["Tutor sem pet", "tutor@example.test"]] },
    ["nome", "email"],
    1,
    null,
    1,
  );
  const r = await f.finish(pre);
  assert.equal(r.estado, "concluido", JSON.stringify(r));
  assert.equal(r.criados, 1);
  assert.equal(r.conjunto, undefined);
  const p = await S.analisar(
    "produtos",
    { linhas: [["Produto importado", 12.5, 19.9]] },
    ["nome", "custoBase", "preco"],
    1,
    null,
    1,
  );
  const done = await S.confirmar("produtos", 1, 1, p.token, {});
  assert.equal(done.criados, 1);
  const item = await f.ERP.Produto.findOne({
    where: { nome: "Produto importado", empresa_id: 1 },
    attributes: { exclude: ["imagemVersoes"] },
  });
  assert.equal(Number(item.preco), 19.9);
});
test("nova instância do processador retoma checkpoint sem repetir tutor nem pet", async (t) => {
  const f = await setup(t),
    rows = Array.from({ length: 15 }, (_, i) => [
      "Tutor retomada",
      "31989998888",
      "Animal " + i,
    ]);
  const pre = await f.C.analisar(
      { linhas: rows },
      ["nome", "telefone", "pet_nome"],
      1,
      1,
    ),
    job = await f.processor.iniciar(1, 1, pre.token, {}, "clientes");
  await f.processor.executarUma();
  assert.equal((await f.processor.obter(1, job.id)).processados, 10);
  await f.processor.parar();
  const next = f
    .load("backend/services/importacao/operacoes.js")
    .criarProcessador({ db: f.db, tamanho: 10, log: { info() {}, warn() {} } });
  try {
    for (let i = 0; i < 3; i++) await next.executarUma();
    const r = await next.obter(1, job.id);
    assert.equal(r.estado, "concluido");
    assert.equal(r.clientesCriados, 1);
    assert.equal(r.petsCriados, 15);
    assert.equal(
      await f.ERP.Cliente.count({
        where: { nome: "Tutor retomada", empresa_id: 1 },
      }),
      1,
    );
  } finally {
    await next.parar();
  }
});
