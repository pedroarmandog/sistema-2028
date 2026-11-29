const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  V = require("../../backend/planosPacotes/validacao"),
  { preparar } = require("./fixture.cjs");
const datas = (b, start = "2026-12-01", end = "2027-04-01") =>
  V.recorrencia(
    { hora: "10:30", servicoId: "banho", quantidade: 3, ...b },
    start,
    end,
  ).map((x) => x.data);
test("recorrência explícita: semanal, quinzenal, diária e vários dias da semana", () => {
  assert.deepEqual(datas({ tipo: "semanal", diaSemana: 5 }), [
    "2026-12-04",
    "2026-12-11",
    "2026-12-18",
  ]);
  assert.deepEqual(datas({ tipo: "quinzenal", diaSemana: 1 }), [
    "2026-12-07",
    "2026-12-21",
    "2027-01-04",
  ]);
  assert.deepEqual(datas({ tipo: "diario", inicio: "2026-12-05" }), [
    "2026-12-05",
    "2026-12-06",
    "2026-12-07",
  ]);
  assert.deepEqual(datas({ tipo: "semana", dias: [2, 5], quantidade: 4 }), [
    "2026-12-01",
    "2026-12-04",
    "2026-12-08",
    "2026-12-11",
  ]);
  assert.deepEqual(datas({ tipo: "semanal" }), [
    "2026-12-01",
    "2026-12-08",
    "2026-12-15",
  ]);
  assert.throws(() => datas({ tipo: "semanal", diaSemana: 7 }));
  assert.throws(() =>
    datas({ tipo: "diario", quantidade: 5 }, "2026-12-01", "2026-12-03"),
  );
});
test("mensal: dia do mês, primeira/última sexta e compatibilidade com meses curtos", () => {
  assert.deepEqual(datas({ tipo: "mensal", diaMes: 31 }), [
    "2026-12-31",
    "2027-01-31",
    "2027-02-28",
  ]);
  assert.deepEqual(
    datas({
      tipo: "mensal",
      modoMensal: "semana",
      diaSemana: 5,
      ordemSemana: 1,
    }),
    ["2026-12-04", "2027-01-01", "2027-02-05"],
  );
  assert.deepEqual(
    datas({
      tipo: "mensal",
      modoMensal: "semana",
      diaSemana: 5,
      ordemSemana: -1,
    }),
    ["2026-12-25", "2027-01-29", "2027-02-26"],
  );
  assert.deepEqual(
    datas({
      tipo: "mensal",
      modoMensal: "semana",
      diaSemana: 5,
      ordemSemana: 1,
      inicio: "2026-12-10",
      quantidade: 2,
    }),
    ["2027-01-01", "2027-02-05"],
  );
  assert.throws(() => datas({ tipo: "mensal", diaMes: 32 }));
  assert.throws(() =>
    datas({
      tipo: "mensal",
      modoMensal: "semana",
      diaSemana: 5,
      ordemSemana: 0,
    }),
  );
  assert.deepEqual(
    datas({
      tipo: "personalizada",
      quantidade: 2,
      datas: ["2026-12-12", "2026-12-03"],
    }),
    ["2026-12-03", "2026-12-12"],
  );
});
test("busca normalizada por API: caixa, acentos, cedilha, espaços e hífens sem cruzar empresa/tutor", async (t) => {
  const f = await preparar(t);
  for (const empresa of [1, 2, 3]) {
    await f.ERP.Cliente.update(
      { nome: "JOÃO Gonçalves - da Silva" },
      { where: { empresa_id: empresa } },
    );
    await f.ERP.Pet.update(
      { nome: "Mel - Açúcar" },
      { where: { empresa_id: empresa } },
    );
  }
  for (const empresa of [1, 2, 3])
    for (const q of [
      "joao",
      "JOÃO",
      "goncalves",
      "GONÇALVES",
      "joao-da silva",
      "  JOAO   SILVA ",
    ]) {
      const r = await f.call(
        empresa,
        "busca/clientes?q=" + encodeURIComponent(q) + "&empresaId=2",
      );
      assert.equal(r.status, 200);
      assert.equal(r.body.itens.length, 1, q);
      assert.equal(r.body.itens[0].id, empresa);
    }
  for (const q of ["mel-acucar", "MEL AÇÚCAR", "aCuCaR"]) {
    const r = await f.call(
      1,
      "busca/pets?clienteId=1&q=" + encodeURIComponent(q),
    );
    assert.equal(r.status, 200);
    assert.equal(r.body.itens.length, 1, q);
    assert.equal(r.body.itens[0].cliente_id, 1);
  }
  const cross = await f.call(1, "busca/pets?clienteId=2&q=mel");
  assert.equal(cross.status, 200);
  assert.equal(cross.body.itens.length, 0);
});
test("prévia e contratação persistem o mesmo dia escolhido; diária cria datas consecutivas", async (t) => {
  const f = await preparar(t),
    p = await f.call(1, "planos", "POST", f.body(1));
  const b = {
    chave: require("node:crypto").randomUUID(),
    planoId: p.body.id,
    clienteId: 1,
    petId: 1,
    inicio: f.hoje,
    formaPagamento: "Pix",
    recorrencia: {
      tipo: "semanal",
      diaSemana: 5,
      hora: "14:30",
      quantidade: 4,
      servicoId: "banho-1",
    },
  };
  const preview = await f.call(1, "previa", "POST", b);
  assert.equal(preview.status, 200, JSON.stringify(preview.body));
  assert.deepEqual(
    preview.body.datas.map((x) => x.data),
    ["2026-12-04", "2026-12-11", "2026-12-18", "2026-12-25"],
  );
  const r = await f.call(1, "contratos", "POST", b);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const links = await f.s.m.Vinculo.findAll({
    where: { contrato_id: r.body.id },
  });
  assert.equal(links.length, 4);
  const ags = await f.ERP.Agendamento.findAll({
    where: { empresa_id: 1 },
    order: [["dataAgendamento", "ASC"]],
  });
  assert.ok(ags.every((a) => a.horario === "14:30"));
  assert.deepEqual(
    ags.map((a) => V.hoje(new Date(a.dataAgendamento))),
    preview.body.datas.map((x) => x.data),
  );
  const diario = await f.contratar(2, {
    recorrencia: {
      tipo: "diario",
      hora: "09:00",
      quantidade: 3,
      servicoId: "banho-2",
    },
  });
  assert.equal(
    await f.s.m.Vinculo.count({ where: { contrato_id: diario.c.id } }),
    3,
  );
});
