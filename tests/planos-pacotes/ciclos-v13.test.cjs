const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const V = require("../../backend/planosPacotes/validacao");
const { preparar } = require("./fixture.cjs");
const motor = (regra, inicio = "2026-12-05", fim = "2027-01-03", saldo = 4) =>
  V.recorrencia(
    { automatico: true, hora: "10:00", servicoId: "banho-1", ...regra },
    inicio,
    fim,
    { saldo },
  );
const datas = (rows) => rows.map((x) => x.data);

test("quatro sábados reais, sem quinto banho; API não confia no saldo ou quantidade do navegador", () => {
  assert.deepEqual(
    datas(
      motor({ tipo: "semanal", diaSemana: 6, quantidade: 999, saldo: 999 }),
    ),
    ["2026-12-05", "2026-12-12", "2026-12-19", "2026-12-26"],
  );
  assert.equal(
    motor({ tipo: "semanal", diaSemana: 6 }, undefined, undefined, 1).length,
    1,
  );
  assert.equal(
    motor({ tipo: "semanal", diaSemana: 6 }, undefined, "2026-12-12").length,
    2,
  );
  assert.throws(
    () => motor({ tipo: "semanal", inicio: "2027-02-01" }),
    /Nenhuma ocorrência/,
  );
});
test("diário, quinzenal, intervalo, dias da semana, mensal e personalizado obedecem validade/saldo", () => {
  assert.deepEqual(datas(motor({ tipo: "diario" })), [
    "2026-12-05",
    "2026-12-06",
    "2026-12-07",
    "2026-12-08",
  ]);
  assert.deepEqual(datas(motor({ tipo: "quinzenal" })), [
    "2026-12-05",
    "2026-12-19",
    "2027-01-02",
  ]);
  assert.deepEqual(datas(motor({ tipo: "dias", intervalo: 10 })), [
    "2026-12-05",
    "2026-12-15",
    "2026-12-25",
  ]);
  assert.deepEqual(datas(motor({ tipo: "semana", dias: [1, 5] })), [
    "2026-12-07",
    "2026-12-11",
    "2026-12-14",
    "2026-12-18",
  ]);
  assert.deepEqual(
    datas(
      motor(
        { tipo: "mensal", modoMensal: "dia", diaMes: 31 },
        "2026-12-01",
        "2027-03-31",
      ),
    ),
    ["2026-12-31", "2027-01-31", "2027-02-28", "2027-03-31"],
  );
  assert.deepEqual(
    datas(
      motor(
        { tipo: "mensal", modoMensal: "semana", diaSemana: 5, ordemSemana: -1 },
        "2026-12-01",
        "2027-02-28",
      ),
    ),
    ["2026-12-25", "2027-01-29", "2027-02-26"],
  );
  assert.throws(
    () => motor({ tipo: "personalizada", datas: ["2026-12-05", "2026-12-05"] }),
    /duplicadas/,
  );
  assert.throws(
    () => motor({ tipo: "personalizada", datas: ["2027-02-05"] }),
    /validade/,
  );
  assert.throws(
    () =>
      motor(
        { tipo: "personalizada", datas: ["2026-12-05", "2026-12-12"] },
        undefined,
        undefined,
        1,
      ),
    /saldo/,
  );
  assert.deepEqual(motor({ tipo: "nenhuma" }), []);
});
test("ajuste individual conserva outras datas, suporta troca entre ocorrências e bloqueia fraude", () => {
  const r = motor({
    tipo: "semanal",
    ajustes: [{ origem: "2026-12-12", data: "2026-12-13", hora: "11:30" }],
  });
  assert.deepEqual(datas(r), [
    "2026-12-05",
    "2026-12-13",
    "2026-12-19",
    "2026-12-26",
  ]);
  assert.equal(r[1].hora, "11:30");
  assert.equal(r[0].hora, "10:00");
  assert.equal(
    motor({
      tipo: "semanal",
      ajustes: [
        { origem: "2026-12-05", data: "2026-12-12" },
        { origem: "2026-12-12", data: "2026-12-05" },
      ],
    }).length,
    4,
  );
  for (const ajuste of [
    { origem: "2026-12-06", data: "2026-12-07" },
    { origem: "2026-12-12", data: "2026-12-05" },
    { origem: "2026-12-12", data: "2027-02-01" },
  ])
    assert.throws(() => motor({ tipo: "semanal", ajustes: [ajuste] }));
});
async function proposta(f, extra = {}) {
  const p = await f.call(1, "planos", "POST", {
    ...f.body(),
    validade: 30,
    cicloCobranca: 15,
    ...extra,
  });
  assert.equal(p.status, 201, JSON.stringify(p.body));
  const pet = await f.ERP.Pet.findOne({ where: { empresa_id: 1 } });
  return {
    p: p.body,
    b: {
      chave: randomUUID(),
      planoId: p.body.id,
      clienteId: pet.cliente_id,
      petId: pet.id,
      inicio: "2026-12-05",
      fim: "2027-01-03",
      formaPagamento: "Pix",
      pago: false,
      recorrencia: {
        automatico: true,
        tipo: "semanal",
        diaSemana: 6,
        hora: "10:00",
        servicoId: "banho-1",
        quantidade: 999,
      },
    },
  };
}
test("prévia e contratação reais: quatro agendamentos, cinco serviços, zero consumo e ciclo independente", async (t) => {
  const f = await preparar(t),
    { b } = await proposta(f),
    preview = await f.call(1, "previa", "POST", b);
  assert.equal(preview.status, 200, JSON.stringify(preview.body));
  assert.equal(preview.body.resumo.totalServicos, 5); // 4 banhos + 1 hidratação.
  assert.equal(preview.body.resumo.agendamentos, 4);
  assert.equal(preview.body.resumo.limitadoPeloSaldo, true);
  assert.equal(preview.body.resumo.referenciaCobranca, "2026-12-20");
  assert.equal(preview.body.resumo.proximaRenovacao, "2027-01-04");
  assert.ok(preview.body.disponibilidade.every((x) => x.disponivel));
  const r = await f.call(1, "contratos", "POST", {
    ...b,
    previaHash: preview.body.previaHash,
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.dados.cicloCobranca, 15);
  assert.equal(
    await f.s.m.Vinculo.count({ where: { contrato_id: r.body.id } }),
    4,
  );
  assert.equal(await f.s.m.Consumo.count(), 0);
  const repetido = await f.call(1, "contratos", "POST", {
    ...b,
    previaHash: preview.body.previaHash,
  });
  assert.equal(repetido.body.id, r.body.id);
  assert.equal(await f.ERP.Venda.count({ where: { empresa_id: 1 } }), 1);
});
test("prévia avisa coincidência sem impedir contratação; ajuste individual limpa apenas seu aviso", async (t) => {
  const f = await preparar(t),
    { b } = await proposta(f);
  const primeiro = await f.call(1, "contratos", "POST", b);
  assert.equal(primeiro.status, 201);
  const segunda = { ...b, chave: randomUUID() };
  const preview = await f.call(1, "previa", "POST", segunda);
  assert.equal(preview.status, 200);
  assert.equal(preview.body.disponivel, false);
  assert.equal(preview.body.disponibilidade.length, 4);
  assert.equal(preview.body.podeConfirmar, true);
  assert.ok(preview.body.disponibilidade.every((x) => x.bloqueante === false));
  const contrato = await f.call(1, "contratos", "POST", segunda);
  assert.equal(contrato.status, 201);
  assert.equal(contrato.body.dados.avisosAgendamento.length, 4);
  const ajuste = await f.call(1, "previa", "POST", {
    ...segunda,
    recorrencia: {
      ...b.recorrencia,
      ajustes: [{ origem: "2026-12-05", data: "2026-12-06" }],
    },
  });
  assert.equal(
    ajuste.body.disponibilidade.filter((x) => x.disponivel).length,
    1,
  );
  assert.equal(await f.s.m.Contrato.count({ where: { empresa_id: 1 } }), 2);
});
test("mudança do catálogo invalida prévia; o servidor rejeita plano de outra empresa", async (t) => {
  const f = await preparar(t),
    { b, p } = await proposta(f),
    preview = await f.call(1, "previa", "POST", b);
  await f.call(1, "planos/" + p.id, "PUT", {
    ...f.body(),
    validade: 30,
    cicloCobranca: 15,
    itens: [{ servicoId: "banho-1", quantidade: 1 }],
  });
  const r = await f.call(1, "contratos", "POST", {
    ...b,
    previaHash: preview.body.previaHash,
  });
  assert.equal(r.status, 409);
  assert.match(r.body.erro, /mudaram/);
  assert.equal(await f.s.m.Contrato.count(), 0);
  assert.equal((await f.call(2, "previa", "POST", b)).status, 404);
});
test("auditoria é somente leitura e não infla saldo de contratos antigos", async (t) => {
  const f = await preparar(t),
    { b } = await proposta(f, {
      itens: [{ servicoId: "banho-1", quantidade: 1 }],
    });
  const r = await f.call(1, "contratos", "POST", b);
  assert.equal(r.status, 201);
  const antes = JSON.stringify(
    (await f.s.m.Contrato.findByPk(r.body.id)).toJSON(),
  );
  const relatorio =
    await require("../../backend/scripts/auditar-saldos-pacotes").auditar(
      f.ERP,
      1,
    );
  assert.equal(relatorio.analisados, 1);
  assert.equal(relatorio.somenteLeitura, true);
  assert.ok(
    relatorio.alertas.some((x) =>
      x.motivos.some((m) => m.codigo === "REVISAR_QUANTIDADE_UNICA"),
    ),
  );
  assert.equal(
    JSON.stringify((await f.s.m.Contrato.findByPk(r.body.id)).toJSON()),
    antes,
  );
  assert.equal(
    (
      await require("../../backend/scripts/auditar-saldos-pacotes").auditar(
        f.ERP,
        2,
      )
    ).analisados,
    0,
  );
});

test("prévia reutiliza expediente e bloqueios existentes sem limitar a contratação ao horizonte público do app", async (t) => {
  const f = await preparar(t),
    { b } = await proposta(f);
  const { DataTypes: D } = require("sequelize");
  const Model =
    f.db.models.ClientePortalConfig ||
    f.db.define("ClientePortalConfig", {
      empresa_id: { type: D.INTEGER, primaryKey: true },
      ativo: D.BOOLEAN,
      regras: D.JSON,
    });
  await Model.sync();
  await Model.upsert({
    empresa_id: 1,
    ativo: true,
    regras: {
      dias: [1, 2, 3, 4, 5, 6],
      inicio: "08:00",
      fim: "18:00",
      intervalo: 30,
      capacidade: 2,
      duracaoPadrao: 60,
      antecedencia: 1440,
      horizonte: 1,
      feriados: [],
      servicos: [],
      bloqueios: [
        {
          data: "2026-12-12",
          inicio: "09:00",
          fim: "11:00",
          profissional: null,
        },
      ],
    },
  });
  const r = await f.call(1, "previa", "POST", b);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(
    r.body.disponibilidade.map((x) => x.disponivel),
    [true, false, true, true],
  );
  const ajuste = await f.call(1, "previa", "POST", {
    ...b,
    recorrencia: {
      ...b.recorrencia,
      ajustes: [{ origem: "2026-12-12", data: "2026-12-14", hora: "14:00" }],
    },
  });
  assert.equal(ajuste.body.disponivel, true);
  const domingo = await f.call(1, "previa", "POST", {
    ...b,
    recorrencia: {
      ...b.recorrencia,
      ajustes: [{ origem: "2026-12-12", data: "2026-12-13" }],
    },
  });
  assert.equal(domingo.body.disponivel, false);
  assert.equal(
    (
      await f.call(1, "contratos", "POST", {
        ...b,
        recorrencia: { ...b.recorrencia, hora: "17:30" },
      })
    ).status,
    409,
  );
});

test("renovação automática cria novo ciclo, agenda e venda únicos e preserva o contrato anterior", async (t) => {
  const f = await preparar(t),
    { b } = await proposta(f);
  const antigo = await f.call(1, "contratos", "POST", b);
  assert.equal(antigo.status, 201);
  const original = structuredClone(antigo.body.dados);
  const renovar = {
    ...b,
    chave: randomUUID(),
    inicio: "2027-01-04",
    fim: "2027-02-02",
    pago: true,
  };
  const rota = "contratos/" + antigo.body.id + "/renovar";
  const novo = await f.call(1, rota, "POST", renovar);
  assert.equal(novo.status, 201, JSON.stringify(novo.body));
  assert.equal(novo.body.dados.itens[0].consumida, 0);
  assert.equal(novo.body.dados.itens[0].quantidade, 4);
  assert.equal(
    await f.s.m.Vinculo.count({ where: { contrato_id: novo.body.id } }),
    4,
  );
  assert.equal(
    await f.s.m.Vinculo.count({ where: { contrato_id: antigo.body.id } }),
    4,
  );
  const repetido = await f.call(1, rota, "POST", renovar);
  assert.equal(repetido.body.id, novo.body.id);
  assert.equal(await f.ERP.Venda.count({ where: { empresa_id: 1 } }), 2);
  const depois = await f.s.m.Contrato.findByPk(antigo.body.id);
  assert.deepEqual(depois.dados.itens, original.itens);
  assert.equal(depois.estado, "renovado");
  assert.equal((await f.call(2, rota, "POST", renovar)).status, 404);
});

test("coincidência surgida após a prévia não bloqueia e repetir a confirmação não duplica contrato ou cobrança", async (t) => {
  const f = await preparar(t), { b } = await proposta(f);
  const preview = await f.call(1, "previa", "POST", b);
  assert.equal(preview.body.podeConfirmar, true);
  assert.equal((await f.call(1, "contratos", "POST", b)).status, 201);
  const outro = { ...b, chave: randomUUID(), previaHash: preview.body.previaHash };
  const resultados = await Promise.all([
    f.call(1, "contratos", "POST", outro),
    f.call(1, "contratos", "POST", outro),
  ]);
  assert.ok(resultados.every((r) => r.status === 201));
  assert.equal(resultados[0].body.id, resultados[1].body.id);
  assert.equal(resultados[0].body.dados.avisosAgendamento.length, 4);
  assert.equal(await f.s.m.Contrato.count({ where: { empresa_id: 1 } }), 2);
  assert.equal(await f.s.m.Vinculo.count({ where: { empresa_id: 1 } }), 8);
  assert.equal(await f.ERP.Venda.count({ where: { empresa_id: 1 } }), 2);
  assert.equal(await f.s.m.Consumo.count(), 0);
});
