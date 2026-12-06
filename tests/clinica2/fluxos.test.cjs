const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  crypto = require("crypto");
const { fixture } = require("./fixture.cjs");
async function visita(f) {
  const pet = await f.ERP.Pet.findOne({ where: { empresa_id: 1 } });
  const c = await f.clinica.iniciar(f.ctx, {
    petId: pet.id,
    chave: crypto.randomUUID(),
  });
  return { pet, c };
}
const registro = (f, c, tipo, dados) =>
  f.clinica.adicionar(f.ctx, {
    chave: crypto.randomUUID(),
    controleId: c.id,
    tipo,
    dados,
  });
test("aplicação movimenta estoque uma vez, chave repetida não duplica e estorno preserva original", async (t) => {
  const f = await fixture(t),
    s = f.clinica,
    { c } = await visita(f);
  const prod = await f.ERP.Produto.create({
    id: "vac-1",
    empresa_id: 1,
    nome: "Insumo",
    tipo: "produto",
    unidade: "UN",
    estoqueAtual: 5,
  });
  const b = {
    chave: crypto.randomUUID(),
    controleId: c.id,
    tipo: "vacina",
    dados: {
      nome: "Vacina registrada",
      dataAplicacao: "2026-12-01",
      produtoId: prod.id,
      baixarEstoque: true,
      quantidade: 1,
      estoqueMovimentado: { quantidade: 99 },
    },
  };
  const r = await s.adicionar(f.ctx, b);
  assert.equal(Number((await prod.reload()).estoqueAtual), 4);
  assert.equal(r.dados.estoqueMovimentado.quantidade, 1);
  assert.equal((await s.adicionar(f.ctx, b)).id, r.id);
  assert.equal(Number((await prod.reload()).estoqueAtual), 4);
  await assert.rejects(
    registro(f, c, "vacina", { nome: "Futura", dataAplicacao: "2026-12-02" }),
    (e) => e.status === 400,
  );
  const undo = {
    versao: 1,
    justificativa: "Aplicação registrada incorretamente",
  };
  await s.estornarAplicacao(f.ctx, r.id, undo);
  await s.estornarAplicacao(f.ctx, r.id, undo);
  assert.equal(Number((await prod.reload()).estoqueAtual), 5);
  assert.equal((await s.lerRegistro(f.ctx, r.id)).row.estado, "cancelado");
});
test("exame recebido exige revisão veterinária e documentos só ficam públicos ao responsável após liberação", async (t) => {
  const f = await fixture(t),
    s = f.clinica,
    { c, pet } = await visita(f);
  const r = await registro(f, c, "exame", {
    nome: "Hemograma",
    indicacao: "Avaliação profissional",
  });
  const received = await s.atualizarRegistro(f.ctx, r.id, {
    versao: 1,
    estado: "recebido",
    dados: { resultadoTexto: "Resultado recebido" },
  });
  assert.equal(received.estado, "recebido");
  await assert.rejects(
    s.atualizarRegistro(f.ctx, r.id, {
      versao: 2,
      estado: "revisado",
      dados: {},
    }),
    (e) => e.status === 400,
  );
  const review = await s.atualizarRegistro(f.ctx, r.id, {
    versao: 2,
    estado: "revisado",
    dados: { avaliacao: "Avaliado pelo médico-veterinário" },
  });
  assert.equal(review.versao, 3);
  const doc = await s.emitirDocumento(f.ctx, {
    chave: crypto.randomUUID(),
    controleId: c.id,
    registroId: r.id,
    tipo: "relatorio",
    conteudo: "Documento revisado",
    confirmacaoResponsabilidade: true,
  });
  const tutor = { empresaId: 1, clienteId: pet.cliente_id };
  assert.equal((await s.paraTutor(tutor)).documentos.length, 0);
  await assert.rejects(
    s.documentoTutor(tutor, doc.id),
    (e) => e.status === 404,
  );
  await s.compartilhar(f.ctx, doc.id, { compartilhado: true });
  assert.equal((await s.paraTutor(tutor)).documentos.length, 1);
  assert.ok(
    (await s.documentoTutor(tutor, doc.id)).bytes.toString("ascii", 0, 5) ===
      "%PDF-",
  );
  await assert.rejects(
    s.documentoTutor({ empresaId: 2, clienteId: pet.cliente_id }, doc.id),
    (e) => e.status === 404,
  );
  await assert.rejects(
    s.documentoTutor({ empresaId: 1, clienteId: 999999 }, doc.id),
    (e) => e.status === 404,
  );
  await s.compartilhar(f.ctx, doc.id, { compartilhado: false });
  await assert.rejects(
    s.documentoTutor(tutor, doc.id),
    (e) => e.status === 404,
  );
});
test("receita arquiva PDF imutável; controlados não usam receita comum; prescrição não cria venda nem estoque", async (t) => {
  const f = await fixture(t),
    s = f.clinica,
    { c } = await visita(f),
    key = crypto.randomUUID();
  const item = {
    nome: "Medicamento informado pelo profissional",
    dose: "1",
    unidade: "comprimido",
    via: "oral",
    frequencia: "conforme prescrição",
    duracao: "conforme avaliação",
    quantidade: "1 caixa",
    classificacao: "comum",
    classificacaoConferida: true,
  };
  const b = {
    chave: key,
    controleId: c.id,
    tipo: "receita",
    itens: [item],
    confirmacaoResponsabilidade: true,
  };
  const d = await s.emitirDocumento(f.ctx, b);
  const before = await s.baixarDocumento(f.ctx, d.id);
  assert.equal((await s.emitirDocumento(f.ctx, b)).id, d.id);
  await f.ERP.Empresa.update({ nome: "Nome alterado" }, { where: { id: 1 } });
  const after = await s.baixarDocumento(f.ctx, d.id);
  assert.ok(before.bytes.equals(after.bytes));
  await assert.rejects(
    s.emitirDocumento(f.ctx, {
      ...b,
      chave: crypto.randomUUID(),
      itens: [{ ...item, classificacao: "controlado" }],
    }),
    (e) => e.status === 400,
  );
  assert.equal(await f.ERP.Venda.count(), 0);
  assert.equal(await f.ERP.HistoricoEstoque.count(), 0);
  assert.equal(
    (await s.exportarProntuario(f.ctx, c.pet.id)).bytes
      .subarray(0, 5)
      .toString(),
    "%PDF-",
  );
});
test("retorno cria um único agendamento e conclusão clínica atualiza recomendação de origem", async (t) => {
  const f = await fixture(t),
    s = f.clinica,
    { c } = await visita(f);
  const r = await registro(f, c, "retorno", {
      motivo: "Reavaliação",
      dataRecomendada: "2026-12-08",
    }),
    b = { versao: 1, data: "2026-12-08", hora: "14:00", servicoId: "banho-1" };
  const a = await s.agendarRetorno(f.ctx, r.id, b);
  assert.equal((await s.agendarRetorno(f.ctx, r.id, b)).id, a.id);
  assert.equal(
    (await s.m.Indice.findByPk(r.id)).agendamento_vinculado_id,
    a.id,
  );
  const linked = await s.iniciar(f.ctx, {
    agendamentoId: a.id,
    chave: crypto.randomUUID(),
  });
  await s.salvar(f.ctx, linked.id, {
    versao: 1,
    dados: { anamnese: { queixa: "Reavaliação" } },
    finalizar: true,
  });
  assert.equal((await s.lerRegistro(f.ctx, r.id)).row.estado, "realizado");
});
test("indexação é idempotente, preserva prontuário original e permite leitura unificada isolada", async (t) => {
  const f = await fixture(t),
    { pet } = await visita(f);
  const original = [
    {
      id: "registro-antigo",
      tipo: "queixas",
      conteudo: "<p>Queixa histórica</p>",
      dataEmissao: "01/11/2026",
    },
  ];
  const ag = await f.ERP.Agendamento.create({
    empresa_id: 1,
    petId: pet.id,
    dataAgendamento: new Date("2026-11-01T12:00:00Z"),
    horario: "09:00",
    status: "concluido",
    servico: "Consulta",
    prontuario: original,
  });
  const mig = f.load("backend/clinica2/migracao.js");
  assert.equal((await mig.indexar(f.ERP)).indexados, 1);
  assert.equal((await mig.indexar(f.ERP)).indexados, 0);
  assert.deepEqual((await ag.reload()).prontuario, original);
  const rows = await f.clinica.listarRegistros(f.ctx, { petId: pet.id });
  const old = rows.linhas.find((x) => x.origem === "legado");
  assert.equal(old.dados.texto, "Queixa histórica");
  assert.equal(
    (await f.clinica.lerRegistro(f.ctx, old.id)).row.dados.texto,
    "Queixa histórica",
  );
  await assert.rejects(
    f.clinica.lerRegistro(f.ctxB, old.id),
    (e) => e.status === 404,
  );
});

test("vacinação anterior em serviços permanece legível após indexação, sem simular data de aplicação ausente", async (t) => {
  const f = await fixture(t),
    s = f.clinica;
  const ag = await f.ERP.Agendamento.create({
    empresa_id: 1,
    petId: 1,
    dataAgendamento: new Date("2026-10-05T12:00:00Z"),
    horario: "09:00",
    status: "concluido",
    servico: "Vacinação",
    servicos: [
      {
        id: "produto-antigo",
        nome: "Vacina anterior",
        meta: { tipoEspecial: "vacina", lote: "L-01" },
      },
    ],
  });
  const before = JSON.stringify(ag.servicos);
  await f.load("backend/clinica2/migracao.js").indexar(f.ERP);
  const rows = await s.listarRegistros(f.ctx, { petId: 1, tipo: "vacina" });
  assert.equal(rows.total, 1);
  assert.equal(rows.linhas[0].dados.nome, "Vacina anterior");
  assert.equal(rows.linhas[0].dados.dataAplicacao, null);
  assert.equal(
    (await s.lerRegistro(f.ctx, rows.linhas[0].id)).row.dados.lote,
    "L-01",
  );
  assert.equal(JSON.stringify((await ag.reload()).servicos), before);
  await assert.rejects(
    s.estornarAplicacao(f.ctx, rows.linhas[0].id, {
      versao: 1,
      justificativa: "Tentativa de alterar legado",
    }),
    (e) => e.status === 409,
  );
});

test("anexos de exame exigem revisão e liberação explícita; acesso é retirado junto com o documento", async (t) => {
  const f = await fixture(t),
    s = f.clinica,
    { c, pet } = await visita(f),
    r = await registro(f, c, "exame", { nome: "Exame com laudo" });
  const bytes = await f.load("backend/clinica2/documentos.js").gerarPDF({
    id: "teste",
    titulo: "Laudo recebido",
    empresa: { nome: "Laboratório" },
    paciente: { nome: pet.nome },
    responsavel: { nome: "Tutor" },
    profissional: { nome: "Profissional", crmv: "123", uf: "MG" },
    data: new Date().toISOString(),
    itens: [],
    conteudo: "Resultado documental",
  });
  const uploaded = await s.anexar(f.ctx, r.id, {
    buffer: bytes,
    originalname: "laudo.pdf",
  });
  assert.equal(uploaded.estado, "recebido");
  await s.atualizarRegistro(f.ctx, r.id, {
    versao: 2,
    estado: "revisado",
    dados: { avaliacao: "Resultado conferido" },
  });
  const d = await s.emitirDocumento(f.ctx, {
      controleId: c.id,
      registroId: r.id,
      chave: crypto.randomUUID(),
      tipo: "relatorio",
      liberarAnexos: true,
      confirmacaoResponsabilidade: true,
    }),
    tutor = { empresaId: 1, clienteId: pet.cliente_id },
    fileId = uploaded.arquivos[0].id;
  await assert.rejects(
    s.anexoTutor(tutor, d.id, fileId),
    (e) => e.status === 404,
  );
  await s.compartilhar(f.ctx, d.id, { compartilhado: true });
  const list = await s.paraTutor(tutor);
  assert.equal(list.documentos[0].arquivos[0].nome, "laudo.pdf");
  assert.ok((await s.anexoTutor(tutor, d.id, fileId)).bytes.equals(bytes));
  await assert.rejects(
    s.anexoTutor({ empresaId: 2, clienteId: pet.cliente_id }, d.id, fileId),
    (e) => e.status === 404,
  );
  await s.compartilhar(f.ctx, d.id, { compartilhado: false });
  await assert.rejects(
    s.anexoTutor(tutor, d.id, fileId),
    (e) => e.status === 404,
  );
});
