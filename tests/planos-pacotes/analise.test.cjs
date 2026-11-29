const { test } = require("node:test");
const assert = require("node:assert/strict");
const { preparar } = require("./fixture.cjs");
test("análise usa três empresas reais de teste, respeita filtros e não aceita empresa adulterada", async (t) => {
  const f = await preparar(t);
  const contratos = [];
  for (const emp of [1, 2, 3]) {
    const r = await f.contratar(emp);
    contratos.push(r);
    await f.s.m.Contrato.update(
      { createdAt: new Date("2026-12-01T10:00:00Z") },
      { where: { id: r.c.id }, silent: true },
    );
    await r.pet.update({
      foto_url: "https://example.org/pet-" + emp + ".webp",
    });
  }
  for (const emp of [1, 2, 3]) {
    const r = await f.call(emp, "analise?empresa_id=999&empresaId=2");
    assert.equal(r.status, 200);
    assert.equal(r.body.serie.length, 6);
    assert.equal(r.body.serie.at(-1).total, 1);
    assert.equal(r.body.renovacoes.length, 1);
    assert.equal(r.body.renovacoes[0].empresa_id, emp);
    assert.deepEqual(Object.keys(r.body.identidades), [
      String(contratos[emp - 1].pet.id),
    ]);
    assert.equal(r.body.comparacoes.vendidosMes, null);
  }
  const blocked = await f.call(2, "analise?petId=" + contratos[0].pet.id);
  assert.equal(blocked.status, 200);
  assert.deepEqual(blocked.body.renovacoes, []);
  assert.deepEqual(blocked.body.identidades, {});
  assert.ok(blocked.body.serie.every((x) => x.total === 0));
  const anonymous = await f.api(null, "/api/planos-pacotes/analise");
  assert.equal(anonymous.status, 401);
});
test("gráfico de 6/12 meses e personalizado valida intervalos e preenche meses sem registros com zero", async (t) => {
  const f = await preparar(t);
  await f.contratar();
  const twelve = await f.call(1, "analise?meses=12");
  assert.equal(twelve.status, 200);
  assert.equal(twelve.body.serie.length, 12);
  const custom = await f.call(
    1,
    "analise?graficoInicio=2026-10-01&graficoFim=2026-12-31",
  );
  assert.equal(custom.status, 200);
  assert.deepEqual(
    custom.body.serie.map((x) => x.mes),
    ["2026-10", "2026-11", "2026-12"],
  );
  assert.equal(custom.body.serie[0].total, 0);
  for (const q of [
    "meses=13",
    "graficoInicio=2026-12-01",
    "graficoInicio=2026-12-01&graficoFim=2026-10-01",
    "graficoInicio=2000-01-01&graficoFim=2026-01-01",
    "graficoInicio=2026-02-30&graficoFim=2026-03-01",
  ])
    assert.equal((await f.call(1, "analise?" + q)).status, 400, q);
});
test("comparações são calculadas a partir de contratos e pagamentos reais, sem divisão por zero", async (t) => {
  const f = await preparar(t),
    old = await f.contratar();
  await f.s.m.Contrato.update(
    { createdAt: new Date("2026-11-10T12:00:00Z") },
    { where: { id: old.c.id }, silent: true },
  );
  await f.ERP.Venda.update(
    {
      pagamentos: [
        { data: "2026-11-10T12:00:00Z", valor: 100 },
        { data: "2026-12-01T12:00:00Z", valor: 150 },
      ],
    },
    { where: { id: old.c.venda_id } },
  );
  const novo = await f.contratar(1, { recorrencia: { tipo: "nenhuma" } });
  await f.s.m.Contrato.update(
    { createdAt: new Date("2026-12-01T12:00:00Z") },
    { where: { id: novo.c.id }, silent: true },
  );
  const r = await f.call(1, "analise");
  assert.equal(r.status, 200);
  assert.equal(r.body.comparacoes.vendidosMes, 0);
  assert.equal(r.body.comparacoes.recebidoMes, 50);
  const empty = await f.call(3, "analise");
  assert.equal(empty.body.comparacoes.recebidoMes, null);
  assert.equal(empty.body.comparacoes.vendidosMes, null);
});
