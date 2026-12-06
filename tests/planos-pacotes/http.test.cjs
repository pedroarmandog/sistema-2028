const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto"),
  { preparar } = require("./fixture.cjs");
test("contratação preserva snapshot, gera quatro agendamentos e uma cobrança sem duplicidade", async (t) => {
  const f = await preparar(t),
    { c, p, b } = await f.contratar();
  assert.equal(await f.s.m.Vinculo.count({ where: { contrato_id: c.id } }), 4);
  assert.equal(await f.ERP.Venda.count({ where: { empresa_id: 1 } }), 1);
  assert.equal(await f.ERP.ContaReceber.count({ where: { empresa_id: 1 } }), 1);
  const retry = await f.call(1, "contratos", "POST", b);
  assert.equal(retry.status, 201);
  assert.equal(retry.body.id, c.id);
  assert.equal(await f.s.m.Vinculo.count(), 4);
  const alt = await f.call(1, "planos/" + p.id, "PUT", {
    ...f.body(),
    nome: "Editado",
    valor: 999,
    itens: [{ servicoId: "banho-1", quantidade: 1 }],
  });
  assert.equal(alt.status, 200);
  const d = await f.call(1, "contratos/" + c.id);
  assert.equal(d.body.dados.nome, "Plano 1");
  assert.equal(Number(d.body.valor), 260);
  assert.equal(d.body.dados.itens[0].quantidade, 4);
  const links = await f.s.m.Vinculo.findAll({ where: { contrato_id: c.id } });
  for (const l of links) {
    const ag = await f.ERP.Agendamento.findByPk(l.agendamento_id);
    assert.equal(Number(ag.valor), 0);
    assert.equal(ag.servicos[0].meta.pacoteContrato, c.id);
  }
});
test("três empresas: IDs, corpo adulterado, cliente/pet/serviço cruzados e relatórios privados bloqueados", async (t) => {
  const f = await preparar(t),
    a = await f.contratar(1),
    b = await f.contratar(2),
    c = await f.contratar(3);
  for (const id of [2, 3]) {
    assert.equal((await f.call(id, "contratos/" + a.c.id)).status, 404);
    assert.equal(
      (await f.call(id, "planos/" + a.p.id, "PUT", f.body(id))).status,
      404,
    );
    assert.equal(
      (await f.call(id, "contratos/" + a.c.id + "/cancelar", "POST", {}))
        .status,
      404,
    );
    assert.equal(
      (await f.call(id, "contratos")).body.every((x) => x.empresa_id === id),
      true,
    );
  }
  assert.equal(
    (
      await f.call(1, "planos", "POST", {
        ...f.body(),
        empresa_id: 2,
        itens: [{ servicoId: "banho-2", quantidade: 4 }],
      })
    ).status,
    404,
  );
  const foreign = await f.call(1, "contratos", "POST", {
    ...a.b,
    chave: crypto.randomUUID(),
    petId: b.pet.id,
    clienteId: b.pet.cliente_id,
    empresa_id: 2,
  });
  assert.equal(foreign.status, 404);
  assert.equal((await f.call(null, "contratos")).status, 401);
});
test("check-in não consome, check-out baixa uma única vez e estorno exige autorização e justificativa", async (t) => {
  const f = await preparar(t),
    { c } = await f.contratar(),
    link = await f.s.m.Vinculo.findOne({ where: { contrato_id: c.id } }),
    id = link.agendamento_id;
  let r = await f.call(1, "agendamentos/" + id + "/checkin", "POST", {
    pelagem: "Com alguns nós",
    checklist: ["Tutor orientado"],
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(await f.s.m.Consumo.count(), 0);
  r = await f.call(1, "agendamentos/" + id + "/checkout", "POST", {
    executados: [{ servicoId: "banho-1", quantidade: 1 }],
    observacoes: "Tranquilo durante o banho.",
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const atendimento = r.body;
  assert.equal(atendimento.estado, "concluido");
  assert.equal(atendimento.relatorio.executados.length, 1);
  assert.equal(await f.s.m.Consumo.count(), 1);
  assert.equal(
    (await f.call(1, "contratos/" + c.id)).body.dados.itens[0].consumida,
    1,
  );
  assert.equal(
    (
      await f.call(1, "agendamentos/" + id + "/checkout", "POST", {
        executados: [{ servicoId: "banho-1", quantidade: 1 }],
      })
    ).status,
    200,
  );
  assert.equal(await f.s.m.Consumo.count(), 1);
  assert.equal(await f.ERP.Venda.count(), 1);
  const consumo = await f.s.m.Consumo.findOne();
  await f.ERP.Usuario.update(
    { grupoUsuario: "Usuario", permissoes: ["atendimento.agenda"] },
    { where: { id: 1 } },
  );
  assert.equal(
    (
      await f.call(1, "consumos/" + consumo.id + "/estornar", "POST", {
        justificativa: "Baixa incorreta",
      })
    ).status,
    403,
  );
  await f.ERP.Usuario.update(
    { grupoUsuario: "Acesso Total", permissoes: [] },
    { where: { id: 1 } },
  );
  assert.equal(
    (
      await f.call(1, "consumos/" + consumo.id + "/estornar", "POST", {
        justificativa: "",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await f.call(1, "consumos/" + consumo.id + "/estornar", "POST", {
        justificativa: "Baixa incorreta",
      })
    ).status,
    200,
  );
  assert.equal(
    (await f.call(1, "contratos/" + c.id)).body.dados.itens[0].consumida,
    0,
  );
  assert.equal(
    (await f.call(2, "relatorios/" + atendimento.id + "/pdf")).status,
    404,
  );
});
test("cancelamento e reagendamento não consomem; coincidência avisa, validade e excesso são rejeitados", async (t) => {
  const f = await preparar(t),
    { c, b } = await f.contratar();
  const p = await f.call(1, "previa", "POST", b);
  assert.equal(p.status, 200);
  assert.equal(p.body.podeConfirmar, true);
  assert.equal(p.body.disponivel, false);
  assert.equal(
    (
      await f.call(1, "previa", "POST", {
        ...b,
        recorrencia: { ...b.recorrencia, quantidade: 5 },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await f.call(1, "previa", "POST", {
        ...b,
        fim: f.hoje,
        recorrencia: b.recorrencia,
      })
    ).status,
    400,
  );
  const l = await f.s.m.Vinculo.findOne({ where: { contrato_id: c.id } });
  assert.equal(
    (
      await f.call(
        1,
        "agendamentos/" + l.agendamento_id + "/checkout",
        "POST",
        { executados: [{ servicoId: "banho-1", quantidade: 2 }] },
      )
    ).status,
    400,
  );
  assert.equal(await f.s.m.Consumo.count(), 0);
  const r = await f.call(1, "contratos/" + c.id + "/cancelar", "POST", {});
  assert.equal(r.status, 200);
  assert.equal(await f.s.m.Consumo.count(), 0);
  assert.equal(
    await f.ERP.Agendamento.count({
      where: { empresa_id: 1, status: "cancelado" },
    }),
    4,
  );
  assert.equal(await f.ERP.Venda.count(), 1);
});
test("recebimento parcial e renovação preservam ciclos e não presumem pagamento", async (t) => {
  const f = await preparar(t),
    { c, b } = await f.contratar();
  const p = { chave: crypto.randomUUID(), valor: 100, formaPagamento: "Pix" };
  let r = await f.call(1, "contratos/" + c.id + "/receber", "POST", p);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(Number(r.body.valorPago), 100);
  await f.call(1, "contratos/" + c.id + "/receber", "POST", p);
  assert.equal(Number((await f.ERP.Venda.findByPk(c.venda_id)).totalPago), 100);
  assert.equal(
    (
      await f.call(1, "contratos/" + c.id + "/receber", "POST", {
        ...p,
        chave: crypto.randomUUID(),
        valor: 200,
      })
    ).status,
    400,
  );
  r = await f.call(1, "contratos/" + c.id + "/renovar", "POST", {
    ...b,
    encerrarAnterior: true,
    chave: crypto.randomUUID(),
    recorrencia: { tipo: "nenhuma" },
    pago: false,
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.notEqual(r.body.id, c.id);
  assert.equal((await f.s.m.Contrato.findByPk(c.id)).estado, "renovado");
  assert.equal(
    Number((await f.ERP.Venda.findByPk(r.body.venda_id)).totalPago),
    0,
  );
  assert.equal(Number((await f.ERP.Venda.findByPk(c.venda_id)).totalPago), 100);
  assert.equal(await f.ERP.Venda.count(), 2);
});
