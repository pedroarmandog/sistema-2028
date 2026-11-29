const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { preparar } = require("./fixture.cjs"),
  { spawnSync } = require("node:child_process");
test("PDF real com e sem logo exibe somente campos informados e serviços executados", async () => {
  const { gerar } = require("../../backend/planosPacotes/pdf");
  const relatorio = {
    empresa: "Família de Teste",
    pet: "Thor",
    tutor: "Maria de Teste",
    data: "2026-12-01",
    chegada: "2026-12-01T13:00:00Z",
    saida: "2026-12-01T14:15:00Z",
    executados: [{ nome: "Banho completo", quantidade: 1 }],
    checkin: { pelagem: "Nós na pelagem" },
    checkout: { observacoes: "Tutor orientado" },
    plano: {
      nome: "Mensal",
      fim: "2026-12-30",
      itens: [{ nome: "Banho", quantidade: 4, consumida: 3 }],
      proximo: { data: "2026-12-08", hora: "10:00" },
    },
  };
  const bytes = await gerar({ relatorio });
  assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
  const text = spawnSync("pdftotext", ["-layout", "-", "-"], {
    input: bytes,
  }).stdout.toString();
  assert.match(text, /Thor/);
  assert.match(text, /10:00/);
  assert.match(text, /3 de 4/);
  assert.match(text, /1 disponíveis/);
  assert.ok(!text.includes("saudável"));
  assert.ok(!text.includes("Hidratação"));
  assert.ok(!bytes.includes(Buffer.from("/Subtype /Image")));
  const png = await require("sharp")({
    create: { width: 12, height: 12, channels: 3, background: "#ffaa33" },
  })
    .png()
    .toBuffer();
  const logo = await gerar({ relatorio, logoBuffer: png });
  assert.ok(logo.includes(Buffer.from("/Subtype /Image")));
});
test("lembretes são idempotentes, usam fila existente e perdem autorização após renovar", async (t) => {
  const f = await preparar(t),
    { c, b } = await f.contratar(),
    M = f.load("backend/planosPacotes/mensagens.js");
  await f.ERP.Cliente.update(
    { telefone: "31999990001" },
    { where: { id: c.cliente_id } },
  );
  await c;
  await f.s.m.Contrato.update({ fim: f.hoje }, { where: { id: c.id } });
  await f.s.m.Config.update(
    { dados: { lembretes: ["0"], hora: "09:00", capacidade: 2 } },
    { where: { empresa_id: 1 } },
  );
  await M.planejar(f.s);
  await M.planejar(f.s);
  assert.equal(await f.s.m.Saida.count(), 1);
  await M.processar(f.s);
  assert.equal(await f.ERP.EnvioAgendado.count(), 1);
  await M.processar(f.s);
  assert.equal(await f.ERP.EnvioAgendado.count(), 1);
  const envio = await f.ERP.EnvioAgendado.findOne();
  assert.equal(envio.empresaId, 1);
  assert.equal(await M.valido(f.s, envio), true);
  const r = await f.call(1, "contratos/" + c.id + "/renovar", "POST", {
    ...b,
    encerrarAnterior: true,
    chave: require("crypto").randomUUID(),
    recorrencia: { tipo: "nenhuma" },
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(await M.valido(f.s, envio), false);
  assert.equal((await envio.reload()).status, "cancelado");
});
test("falha na preparação do anexo não reabre atendimento nem duplica baixa; novo serviço lê histórico persistido", async (t) => {
  const f = await preparar(t),
    { c } = await f.contratar(),
    l = await f.s.m.Vinculo.findOne(),
    r = await f.call(
      1,
      "agendamentos/" + l.agendamento_id + "/checkout",
      "POST",
      { executados: [{ servicoId: "banho-1", quantidade: 1 }] },
    );
  assert.equal(r.status, 200);
  const cfg = await f.s.m.Config.findByPk(1);
  await cfg.update({ dados: { autoRelatorio: true } });
  await f.call(1, "relatorios/" + r.body.id + "/enviar", "POST", {
    chave: require("crypto").randomUUID(),
  });
  const pdf = f.load("backend/planosPacotes/pdf.js"),
    original = pdf.documento;
  pdf.documento = async () => {
    throw Error("R2 indisponível no teste");
  };
  await f.load("backend/planosPacotes/mensagens.js").processar(f.s);
  pdf.documento = original;
  assert.equal(await f.ERP.EnvioAgendado.count(), 0);
  assert.equal(await f.s.m.Consumo.count(), 1);
  assert.equal(
    (await f.s.m.Atendimento.findByPk(r.body.id)).estado,
    "concluido",
  );
  const novo = f.load("backend/planosPacotes/servico.js").criar({ ERP: f.ERP });
  const dados = await novo.detalhe(1, c.id);
  assert.equal(dados.dados.itens[0].consumida, 1);
  assert.equal(dados.consumos.length, 1);
});
test("fotos WebP persistentes são incorporadas no PDF; foto de outra empresa é rejeitada", async (t) => {
  const f = await preparar(t),
    { c } = await f.contratar(),
    l = await f.s.m.Vinculo.findOne(),
    ref = "/uploads/pacotes-fotos/teste.webp",
    bytes = await require("sharp")({
      create: { width: 24, height: 24, channels: 3, background: "#14834a" },
    })
      .webp()
      .toBuffer();
  f.armazenamento.set("2:" + ref, { bytes, tipo: "image/webp" });
  assert.equal(
    (
      await f.call(1, "agendamentos/" + l.agendamento_id + "/checkin", "POST", {
        fotos: [ref],
      })
    ).status,
    400,
  );
  f.armazenamento.set("1:" + ref, { bytes, tipo: "image/webp" });
  assert.equal(
    (
      await f.call(1, "agendamentos/" + l.agendamento_id + "/checkin", "POST", {
        fotos: [ref],
      })
    ).status,
    200,
  );
  const a = await f.call(
    1,
    "agendamentos/" + l.agendamento_id + "/checkout",
    "POST",
    { executados: [{ servicoId: "banho-1", quantidade: 1 }] },
  );
  assert.equal(a.status, 200);
  const pdf = await f
    .load("backend/planosPacotes/pdf.js")
    .documento(f.s, 1, a.body.id);
  assert.ok(pdf.bytes.includes(Buffer.from("/Subtype /Image")));
  const stored = await f.s.m.Atendimento.findByPk(a.body.id);
  assert.ok(stored.pdf.startsWith("/uploads/pacotes-relatorios/"));
  assert.equal((await f.s.midias.ler(1, stored.pdf)).tipo, "application/pdf");
  await assert.rejects(f.s.midias.ler(2, stored.pdf));
});
test("relatório concluído entra na fila existente com PDF privado, sem enviar no momento da baixa", async (t) => {
  const f = await preparar(t),
    { c } = await f.contratar(),
    l = await f.s.m.Vinculo.findOne();
  await f.ERP.Cliente.update(
    { telefone: "31999990001" },
    { where: { id: c.cliente_id } },
  );
  await f.s.m.Config.update(
    { dados: { autoRelatorio: true } },
    { where: { empresa_id: 1 } },
  );
  const r = await f.call(
    1,
    "agendamentos/" + l.agendamento_id + "/checkout",
    "POST",
    { executados: [{ servicoId: "banho-1", quantidade: 1 }] },
  );
  assert.equal(r.status, 200);
  assert.equal(await f.ERP.EnvioAgendado.count(), 0);
  await f.load("backend/planosPacotes/mensagens.js").processar(f.s);
  const e = await f.ERP.EnvioAgendado.findOne();
  assert.ok(e.imagemPath.startsWith("/uploads/pacotes-relatorios/"));
  assert.equal(e.empresaId, 1);
  assert.equal(e.status, "pendente");
  assert.equal((await f.s.midias.ler(1, e.imagemPath)).tipo, "application/pdf");
  await f.load("backend/planosPacotes/mensagens.js").processar(f.s);
  assert.equal(await f.ERP.EnvioAgendado.count(), 1);
  assert.equal(await f.s.m.Consumo.count(), 1);
});
