const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  crypto = require("crypto"),
  { preparar } = require("../planos-pacotes/fixture.cjs");
const { fixture } = require("./fixture.cjs");
test("atendimento espontâneo usa agenda/prontuário existentes, rascunho CAS e conclusão sem financeiro", async (t) => {
  const f = await fixture(t),
    pet = await f.ERP.Pet.findOne({ where: { empresa_id: 1 } }),
    s = f.clinica,
    b = { petId: pet.id, chave: crypto.randomUUID() };
  const c = await s.iniciar(f.ctx, b);
  assert.equal((await s.iniciar(f.ctx, b)).id, c.id);
  const first = await s.salvar(f.ctx, c.id, {
    versao: 1,
    dados: { anamnese: { queixa: "Coceira" }, exameFisico: { peso: 12 } },
  });
  assert.equal(first.versao, 2);
  await assert.rejects(
    s.salvar(f.ctx, c.id, { versao: 1, dados: {} }),
    (e) => e.status === 409,
  );
  await s.salvar(f.ctx, c.id, {
    versao: 2,
    dados: { anamnese: { queixa: "Coceira" }, exameFisico: { peso: 12 } },
    finalizar: true,
  });
  assert.equal(await s.m.Indice.count({ where: { tipo: "peso" } }), 1);
  assert.equal(await f.ERP.Venda.count(), 0);
  assert.equal(await f.ERP.ContaReceber.count(), 0);
  assert.equal(
    (await f.ERP.Agendamento.findByPk(c.agendamentoId)).status,
    "agendado",
  );
  await assert.rejects(
    s.salvar(f.ctx, c.id, { versao: 3, dados: {} }),
    (e) => e.status === 409,
  );
});
test("empresa B não acessa atendimento, paciente, registros ou cadastros da A", async (t) => {
  const f = await fixture(t),
    s = f.clinica,
    pet = await f.ERP.Pet.findOne({ where: { empresa_id: 1 } }),
    c = await s.iniciar(f.ctx, { petId: pet.id, chave: crypto.randomUUID() });
  await assert.rejects(s.detalhe(f.ctxB, c.id), (e) => e.status === 404);
  await assert.rejects(s.paciente(f.ctxB, pet.id), (e) => e.status === 404);
  assert.equal(
    (await s.pacientes(f.ctxB)).linhas.some((x) => x.pet.id === pet.id),
    false,
  );
  const r = await s.adicionar(f.ctx, {
    chave: crypto.randomUUID(),
    controleId: c.id,
    tipo: "exame",
    dados: { nome: "Hemograma" },
  });
  await assert.rejects(s.lerRegistro(f.ctxB, r.id), (e) => e.status === 404);
});
test("usuário sem vínculo profissional finaliza o atendimento com autoria real e sem CRMV inventado", async (t) => {
  const f = await fixture(t),
    s = f.clinica,
    pet = await f.ERP.Pet.findOne({ where: { empresa_id: 2 } }),
    c = await s.iniciar(f.ctxB, { petId: pet.id, chave: crypto.randomUUID() });
  const r = await s.salvar(f.ctxB, c.id, {
    versao: 1,
    dados: { anamnese: { queixa: "Teste" } },
    finalizar: true,
  });
  assert.equal(r.estado, "finalizado");
  assert.equal(r.registro.profissional.tipo, "usuario");
  assert.equal(r.registro.profissional.usuarioId, 2);
  assert.equal(r.registro.profissional.crmv, null);
  assert.equal(
    (await s.exportarProntuario(f.ctxB, pet.id)).bytes
      .subarray(0, 5)
      .toString(),
    "%PDF-",
  );
});
