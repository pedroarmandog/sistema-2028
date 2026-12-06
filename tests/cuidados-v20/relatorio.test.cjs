const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { preparar } = require("../planos-pacotes/fixture.cjs"),
  { spawnSync } = require("node:child_process");
const sharp = require("sharp");
async function concluir(t, fotos = false) {
  const f = await preparar(t),
    { c } = await f.contratar(),
    link = await f.s.m.Vinculo.findOne({ where: { contrato_id: c.id } });
  const ref = "/uploads/relatorio-foto-test.webp";
  if (fotos)
    f.armazenamento.set("1:" + ref, {
      bytes: await sharp({
        create: { width: 100, height: 80, channels: 3, background: "#efa847" },
      })
        .webp()
        .toBuffer(),
      tipo: "image/webp",
    });
  const r = await f.call(
    1,
    "agendamentos/" + link.agendamento_id + "/checkin",
    "POST",
    { observacoes: "Chegou tranquilo", fotos: fotos ? [ref] : [] },
  );
  assert.equal(r.status, 200);
  const a = await f.s.m.Atendimento.findByPk(r.body.id);
  await a.update({
    checkin: {
      ...a.checkin,
      iniciadoEm: "2026-12-01T13:10:00Z",
      prontoEm: "2026-12-01T13:50:00Z",
    },
  });
  f.definirAgora("2026-12-01T14:00:00Z");
  const out = await f.call(
    1,
    "agendamentos/" + link.agendamento_id + "/checkout",
    "POST",
    {
      executados: [{ servicoId: "banho-1", quantidade: 1 }],
      checklist: ["Escovação", "Corte de unhas"],
      pelagem: "Limpa e hidratada",
      observacoes: '<script>alert("x")</script> Observação',
      fotos: fotos ? [ref] : [],
    },
  );
  assert.equal(out.status, 200, JSON.stringify(out.body));
  return { f, c, a: out.body, link };
}
test("HTML offline seguro, com fotos incorporadas e snapshot do saldo; exportar não baixa nem dispara", async (t) => {
  const { f, c, a } = await concluir(t, true),
    R = f.load("backend/planosPacotes/relatorio.js");
  const counts = async () => [
    await f.s.m.Consumo.count(),
    await f.s.m.Saida.count(),
    await f.ERP.Venda.count(),
    await f.ERP.ContaReceber.count(),
  ];
  const antes = await counts();
  const primeiro = await f.call(1, "relatorios/" + a.id + "/html");
  assert.equal(primeiro.status, 200, JSON.stringify(primeiro.body));
  const response = await fetch(
    f.origin + "/api/planos-pacotes/relatorios/" + a.id + "/html",
    { headers: { Authorization: "Bearer " + f.tokens[1] } },
  );
  const html = await response.text();
  assert.match(response.headers.get("content-type"), /text\/html/);
  assert.match(html, /data:image\/jpeg;base64,/);
  assert.match(html, /&lt;script&gt;/);
  assert.ok(!html.includes("<script>"));
  assert.ok(!html.includes("/uploads/"));
  assert.ok(!html.includes("Bearer "));
  assert.match(html, /Escovação/);
  assert.match(html, /Corte de unhas/);
  assert.match(html, /10:10/);
  assert.match(html, /10:50/);
  assert.match(html, /50 min/);
  const contract = await f.s.m.Contrato.findByPk(c.id);
  const dados = structuredClone(contract.dados);
  dados.itens[0].consumida = 3;
  await contract.update({ dados });
  const loaded = await R.carregar(f.s, 1, a.id);
  assert.equal(loaded.m.plano.usados, 1);
  assert.equal(loaded.m.plano.restantes, 4); // 4 banhos + 1 hidratação
  const pdf = await f
    .load("backend/planosPacotes/pdf.js")
    .documento(f.s, 1, a.id, { salvar: false });
  const text = spawnSync("pdftotext", ["-layout", "-", "-"], {
    input: pdf.bytes,
  }).stdout.toString();
  assert.match(text, /Escovação/);
  assert.match(text, /10:10/);
  assert.match(text, /1 de 4/);
  await R.carregar(f.s, 1, a.id);
  assert.deepEqual(await counts(), antes);
  assert.equal((await f.s.m.Atendimento.findByPk(a.id)).pdf, null);
});
test("HTML e PDF exigem sessão e empresa; foto de outra empresa não entra no arquivo", async (t) => {
  const { f, a } = await concluir(t),
    R = f.load("backend/planosPacotes/relatorio.js");
  for (const ext of ["html", "pdf"]) {
    assert.equal(
      (await f.call(2, "relatorios/" + a.id + "/" + ext)).status,
      404,
    );
    assert.equal(
      (await f.call(null, "relatorios/" + a.id + "/" + ext)).status,
      401,
    );
  }
  const row = await f.s.m.Atendimento.findByPk(a.id),
    other = "/uploads/privada-outra-empresa.webp";
  f.armazenamento.set("2:" + other, {
    bytes: await sharp({
      create: { width: 8, height: 8, channels: 3, background: "#f00" },
    })
      .webp()
      .toBuffer(),
    tipo: "image/webp",
  });
  await row.update({
    relatorio: {
      ...row.relatorio,
      checkout: { ...row.relatorio.checkout, fotos: [other] },
    },
  });
  const loaded = await R.carregar(f.s, 1, a.id);
  assert.equal(loaded.m.fotos.length, 0);
});
test("avulso e registros antigos sem fotos ou plano omitem seções vazias; identidade usa somente logo própria", async (t) => {
  const { f, a } = await concluir(t),
    R = f.load("backend/planosPacotes/relatorio.js"),
    row = await f.s.m.Atendimento.findByPk(a.id);
  const logo = await sharp({
    create: { width: 100, height: 60, channels: 3, background: "#169288" },
  })
    .png()
    .toBuffer();
  await f.ERP.Empresa.update(
    { logo: "data:image/png;base64," + logo.toString("base64") },
    { where: { id: 1 } },
  );
  await row.update({
    relatorio: {
      empresa: "Empresa Um",
      pet: "Mel",
      tutor: "João",
      cor: "#b344aa",
      data: "2026-12-01",
      executados: [
        { nome: "Banho", quantidade: 1 },
        { nome: "Tosa", quantidade: 1 },
      ],
    },
  });
  const loaded = await R.carregar(f.s, 1, a.id),
    html = R.html(loaded.m);
  assert.match(html, /--accent:#b344aa/);
  assert.ok(loaded.m.logoBuffer);
  assert.match(html, /Tosa/);
  assert.ok(!html.includes("Seu pacote de cuidados"));
  assert.ok(!html.includes("Momentos do atendimento"));
  assert.ok(!html.includes("Cliente de plano"));
  const other = await R.html(
    R.modelo({ relatorio: { empresa: "Empresa Dois", pet: "Lua" } }),
  );
  assert.ok(!other.includes(logo.toString("base64")));
});
test("notas extensas e galeria geram PDF paginado sem perder o conteúdo final", async () => {
  const R = require("../../backend/planosPacotes/relatorio"),
    pdf = require("../../backend/planosPacotes/pdf");
  const long =
    "Uma observação extensa sobre os cuidados realizados. ".repeat(450) +
    " MARCADOR-FINAL";
  const bytes = await pdf.gerar({
    relatorio: {
      empresa: "Empresa de teste",
      pet: "Mel",
      checkout: { observacoes: long },
      executados: [{ nome: "Banho", quantidade: 1 }],
    },
  });
  const text = spawnSync("pdftotext", ["-layout", "-", "-"], {
    input: bytes,
  }).stdout.toString();
  assert.match(text, /MARCADOR-FINAL/);
  assert.ok(text.split("\f").length > 2);
});

test("atendimento avulso conclui sem contrato/baixa e exporta somente seus serviços", async (t) => {
  const f = await preparar(t),
    pet = await f.ERP.Pet.findOne({ where: { empresa_id: 1 } });
  const ag = await f.ERP.Agendamento.create({
    empresa_id: 1,
    petId: pet.id,
    dataAgendamento: new Date("2026-12-01T13:00:00Z"),
    horario: "10:00",
    status: "agendado",
    servico: "Banho avulso",
    servicos: [
      { id: "banho-1", nome: "Banho avulso", quantidade: 1, valor: 80 },
    ],
    valor: 80,
  });
  assert.equal(
    (
      await f.call(1, "agendamentos/" + ag.id + "/checkin", "POST", {
        cuidados: "Cuidados informados",
      })
    ).status,
    200,
  );
  const done = await f.call(1, "agendamentos/" + ag.id + "/checkout", "POST", {
    executados: [{ servicoId: "banho-1", quantidade: 1 }],
    observacoes: "Atendimento avulso",
  });
  assert.equal(done.status, 200);
  const out = await f.call(1, "relatorios/" + done.body.id + "/html");
  assert.equal(out.status, 200);
  assert.match(out.body, /Banho avulso/);
  assert.ok(!out.body.includes("Seu pacote de cuidados"));
  assert.equal(await f.s.m.Contrato.count(), 0);
  assert.equal(await f.s.m.Consumo.count(), 0);
  assert.equal(await f.ERP.Venda.count(), 0);
});
test("relatório histórico continua com saldo da conclusão depois de estorno autorizado", async (t) => {
  const { f, a } = await concluir(t),
    consumo = await f.s.m.Consumo.findOne();
  const r = await f.call(1, "consumos/" + consumo.id + "/estornar", "POST", {
    justificativa: "Registro incorreto para teste",
  });
  assert.equal(r.status, 200);
  const loaded = await f
    .load("backend/planosPacotes/relatorio.js")
    .carregar(f.s, 1, a.id);
  assert.match(loaded.m.estado, /estornado/);
  assert.equal(loaded.m.plano.usados, 1);
  assert.equal((await f.s.m.Consumo.findByPk(consumo.id)).estornado, true);
});

test("foto legada do pet em base64 é rasterizada, sem acesso externo ou referência privada", async (t) => {
  const { f, a } = await concluir(t),
    row = await f.s.m.Atendimento.findByPk(a.id);
  const photo = await sharp({
    create: { width: 12, height: 12, channels: 3, background: "#39aaff" },
  })
    .png()
    .toBuffer();
  await row.update({
    relatorio: {
      ...row.relatorio,
      fotoPet: "data:image/png;base64," + photo.toString("base64"),
    },
  });
  const R = f.load("backend/planosPacotes/relatorio.js"),
    loaded = await R.carregar(f.s, 1, a.id);
  assert.ok(loaded.m.petFoto);
  assert.equal((await sharp(loaded.m.petFoto).metadata()).format, "jpeg");
  assert.match(R.html(loaded.m), /class="avatar"/);
});
