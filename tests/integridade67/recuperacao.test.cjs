const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { fixture } = require("./fixture.cjs"),
  { criar } = require("../../backend/services/integridade/recuperacao");
async function setup(t) {
  const f = await fixture(t),
    p = await f.product();
  await f.db.transaction((transaction) =>
    f.stock.mover(p, 10, { transaction, operacao: "Entrada" }),
  );
  await p.update({ estoqueAtual: 0 });
  return { ...f, p, s: criar(f.m) };
}
test("auditoria é somente leitura e distingue IDs com nomes iguais", async (t) => {
  const f = await setup(t),
    outro = await f.product("outro", 1, { estoqueAtual: 199 });
  const n = await f.m.HistoricoEstoque.count(),
    r = await f.s.auditar(1);
  assert.equal(r.somenteLeitura, true);
  assert.equal(r.itens.length, 2);
  assert.equal(
    r.itens.find((x) => x.produtoId === "p").ultimoSaldoRegistrado,
    60,
  );
  assert.ok(r.itens.every((x) => x.recuperacaoAutomatica === false));
  assert.equal(Number((await f.p.reload()).estoqueAtual), 0);
  assert.equal(Number((await outro.reload()).estoqueAtual), 199);
  assert.equal(await f.m.HistoricoEstoque.count(), n);
});
test("recuperação exige aprovação/evidência, confere versão, é auditada e idempotente", async (t) => {
  const f = await setup(t),
    audit = (await f.s.auditar(1)).itens.find((x) => x.produtoId === "p"),
    plano = {
      id: "PLANO_67_TESTE",
      empresaId: 1,
      produtoId: "p",
      saldoConferido: 60,
      evidenciaHash: audit.evidenciaHash,
      confirmacao: "APLICAR",
      responsavel: "Gestor teste",
      evidenciaExterna: "Inventário físico conferido TESTE",
    };
  await assert.rejects(f.s.aplicar(1, { ...plano, evidenciaExterna: "" }));
  await assert.rejects(f.s.aplicar(2, plano));
  let r = await f.s.aplicar(1, plano);
  assert.equal(r.aplicado, true);
  assert.equal(Number((await f.p.reload()).estoqueAtual), 60);
  assert.equal((await f.s.aplicar(1, plano)).jaAplicado, true);
  assert.equal(
    await f.m.HistoricoEstoque.count({
      where: { operacao: "Recuperação auditada" },
    }),
    1,
  );
});
test("plano obsoleto e histórico incompleto nunca geram reparo automático", async (t) => {
  const f = await setup(t),
    e = (await f.s.auditar(1)).itens[0];
  await f.db.transaction((transaction) =>
    f.stock.mover(f.p, 1, { transaction, operacao: "Entrada" }),
  );
  await assert.rejects(
    f.s.aplicar(1, {
      id: "PLANO_TESTE_68",
      empresaId: 1,
      produtoId: "p",
      saldoConferido: 60,
      evidenciaHash: e.evidenciaHash,
      confirmacao: "APLICAR",
      responsavel: "Teste",
      evidenciaExterna: "Inventário TESTE",
    }),
    /mudou/,
  );
  const r = await f.s.auditar(1);
  assert.equal(r.itens[0].cadeiaCompleta, false);
  assert.equal(Number((await f.p.reload()).estoqueAtual), 1);
});

test("IDs de recuperação com sublinhado não confundem planos distintos", async (t) => {
  const f = await setup(t);
  const base = {
    empresaId: 1,
    produtoId: "p",
    saldoConferido: 60,
    confirmacao: "APLICAR",
    responsavel: "Teste",
    evidenciaExterna: "Inventário TESTE",
  };
  let e = (await f.s.auditar(1)).itens.find((x) => x.produtoId === "p");
  await f.s.aplicar(1, {
    ...base,
    id: "PLANOX67_TESTE",
    evidenciaHash: e.evidenciaHash,
  });
  e = (await f.s.auditar(1)).itens.find((x) => x.produtoId === "p");
  const r = await f.s.aplicar(1, {
    ...base,
    id: "PLANO_67_TESTE",
    saldoConferido: 61,
    evidenciaHash: e.evidenciaHash,
  });
  assert.equal(r.aplicado, true);
  assert.equal(Number((await f.p.reload()).estoqueAtual), 61);
});
