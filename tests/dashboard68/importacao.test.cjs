const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { fixture } = require("./fixture.cjs");
const freeze = (t) =>
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2027-01-01T15:00:00Z"),
  });
for (const ext of ["csv", "xls", "xlsx"])
  test(
    ext +
      ": coluna data de cadastro é reconhecida, salva e não conta importados antigos em janeiro",
    async (t) => {
      freeze(t);
      const f = await fixture(t);
      const rows = [
        ["Nome", "Email", "Data de Cadastro"],
        ["Novembro", "nov@teste.local", "14/11/2026"],
        ["Dezembro", "dez@teste.local", "2026-12-05"],
        ["Novo janeiro", "jan@teste.local", "01/01/2027"],
        ["Sem data", "sem@teste.local", ""],
      ];
      const pre = await f.analisar(rows, { ext });
      assert.equal(pre.status, 200, JSON.stringify(pre.body));
      assert.equal(pre.body.precisaMapear, undefined);
      assert.equal(pre.body.resumo.erros, 0, JSON.stringify(pre.body.linhas));
      assert.equal(pre.body.mapeamento[2], "cadastro_original");
      const r = await f.api("/api/clientes/importacao/confirmar", {
        body: { token: pre.body.token, escolhas: {} },
      });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.criados, 4);
      const perfis = await f.I.modelos(f.db).Perfil.findAll();
      assert.equal(perfis.length, 3);
      const dashboard = await f.api("/api/dashboard/resumo");
      assert.equal(dashboard.body.clientes, 4);
      assert.equal(dashboard.body.clientesMes, 2);
      assert.equal(dashboard.body.entradasPethubMes, 4);
      assert.equal(
        (
          await f.m.Cliente.findOne({ where: { email: "nov@teste.local" } })
        ).createdAt.toISOString(),
        "2027-01-01T15:00:00.000Z",
      );
      assert.equal(
        (
          await f.api("/api/clientes/importacao/confirmar", {
            body: { token: pre.body.token, escolhas: {} },
          })
        ).body.criados,
        4,
      );
      assert.equal(await f.m.Cliente.count(), 4);
    },
  );
test("Excel com data nativa converte m/d/yy para data civil correta", async (t) => {
  freeze(t);
  const f = await fixture(t);
  const pre = await f.analisar(
    [
      ["Nome", "Data cadastro"],
      ["Cliente Excel", new Date("2026-11-14T12:00:00Z")],
    ],
    { ext: "xlsx" },
  );
  assert.equal(pre.status, 200, JSON.stringify(pre.body));
  assert.equal(pre.body.resumo.erros, 0, JSON.stringify(pre.body.linhas));
  assert.equal(pre.body.linhas[0].dados.cadastro_original, "2026-11-14");
});
test("datas impossíveis/futuras são rejeitadas na prévia; vazio continua opcional", async (t) => {
  freeze(t);
  const f = await fixture(t);
  const pre = await f.analisar([
    ["Nome", "Data de cadastro"],
    ["Inválida", "31/02/2026"],
    ["Futura", "02/01/2027"],
    ["Opcional", ""],
  ]);
  assert.equal(pre.status, 200);
  assert.equal(pre.body.resumo.erros, 2, JSON.stringify(pre.body));
  const r = await f.api("/api/clientes/importacao/confirmar", {
    body: { token: pre.body.token, escolhas: {} },
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.criados, 1);
  assert.equal(await f.m.Cliente.count(), 1);
});
test("reimportar data original não muda createdAt e uma coluna vazia preserva a original", async (t) => {
  freeze(t);
  const f = await fixture(t);
  const c = await f.m.Cliente.create({
    nome: "Antes",
    email: "identidade@teste.local",
    empresa_id: 1,
    createdAt: new Date("2026-12-01T15:00Z"),
  });
  let pre = await f.analisar([
    ["Nome", "Email", "Data de cadastro"],
    ["Nome atualizado", "identidade@teste.local", "14/11/2026"],
  ]);
  assert.equal(pre.body.linhas[0].existente, String(c.id));
  let r = await f.api("/api/clientes/importacao/confirmar", {
    body: { token: pre.body.token, escolhas: { 2: "atualizar" } },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.atualizados, 1);
  pre = await f.analisar([
    ["Nome", "Email", "Data de cadastro"],
    ["Outra edição", "identidade@teste.local", ""],
  ]);
  r = await f.api("/api/clientes/importacao/confirmar", {
    body: { token: pre.body.token, escolhas: { 2: "atualizar" } },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(
    (await c.reload()).createdAt.toISOString(),
    "2026-12-01T15:00:00.000Z",
  );
  assert.equal(
    (await f.I.obter(f.db, 1, c.id)).perfil.cadastro_original,
    "2026-11-14",
  );
  assert.equal(await f.m.Cliente.count(), 1);
});
test("operação durável em lotes preserva data original e contabiliza somente cadastros do mês", async (t) => {
  freeze(t);
  const f = await fixture(t);
  const pre = await f.analisar([
    ["Nome", "Email", "Data de cadastro"],
    ["Legado", "legado@teste.local", "14/11/2026"],
    ["Novo", "novo@teste.local", "01/01/2027"],
  ]);
  const r = await f.concluir(pre.body.token);
  assert.equal(r.estado, "concluido", JSON.stringify(r));
  assert.equal(r.criados, 2);
  const dashboard = await f.api("/api/dashboard/resumo");
  assert.equal(dashboard.body.clientesMes, 1);
  assert.equal(dashboard.body.entradasPethubMes, 2);
});
test("importação conjunta cliente + pet salva a data uma vez para o tutor", async (t) => {
  freeze(t);
  const f = await fixture(t);
  const pre = await f.analisar([
    ["Nome", "Email", "Data de cadastro", "Pet · Nome"],
    ["Tutor", "tutor@teste.local", "14/11/2026", "Pet A"],
    ["Tutor", "tutor@teste.local", "14/11/2026", "Pet B"],
  ]);
  assert.equal(pre.status, 200, JSON.stringify(pre.body));
  assert.equal(pre.body.resumo.erros, 0, JSON.stringify(pre.body));
  const r = await f.concluir(pre.body.token);
  assert.equal(r.estado, "concluido", JSON.stringify(r));
  assert.equal(await f.m.Cliente.count(), 1);
  assert.equal(await f.m.Pet.count(), 2);
  assert.equal(
    (await f.I.modelos(f.db).Perfil.findOne()).cadastro_original,
    "2026-11-14",
  );
  assert.equal((await f.api("/api/dashboard/resumo")).body.clientesMes, 0);
});
test("falha na data original reverte criação do cliente e marca de importação", async (t) => {
  freeze(t);
  const f = await fixture(t);
  const pre = await f.analisar([
    ["Nome", "Data de cadastro"],
    ["Teste rollback", "14/11/2026"],
  ]);
  f.I.modelos(f.db).Perfil.addHook("beforeCreate", "falha", () => {
    throw Error("falha simulada");
  });
  const r = await f.api("/api/clientes/importacao/confirmar", {
    body: { token: pre.body.token, escolhas: {} },
  });
  assert.equal(r.status, 500);
  assert.equal(await f.m.Cliente.count(), 0);
  assert.equal(await f.B.Linha.count(), 0);
  assert.equal((await f.B.Lote.findByPk(pre.body.token)).resultado, null);
});

test("listagem devolve data original e entrada técnica sem misturar perfil de outra empresa", async (t) => {
  freeze(t);
  const f = await fixture(t);
  const c = await f.m.Cliente.create({ nome: "Cliente", empresa_id: 1 });
  await f.I.salvar(f.db, 1, c.id, { cadastro_original: "14/11/2026" });
  await f.I.modelos(f.db).Perfil.create({
    empresa_id: 2,
    cliente_id: c.id,
    cadastro_original: "2020-01-01",
  });
  const r = await f.api("/api/clientes");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.clientes.length, 1);
  assert.equal(r.body.clientes[0].cadastro_original, "2026-11-14");
  assert.equal(r.body.clientes[0].entrada_pethub, "2027-01-01T15:00:00.000Z");
});
