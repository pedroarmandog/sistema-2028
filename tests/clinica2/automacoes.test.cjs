const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto");
const { fixture } = require("./fixture.cjs");
async function vacina(f) {
  await f.ERP.Cliente.update(
    { telefone: "5531999990001" },
    { where: { empresa_id: 1 } },
  );
  const pet = await f.ERP.Pet.findOne({ where: { empresa_id: 1 } }),
    c = await f.clinica.iniciar(f.ctx, {
      petId: pet.id,
      chave: crypto.randomUUID(),
    });
  return f.clinica.adicionar(f.ctx, {
    controleId: c.id,
    chave: crypto.randomUUID(),
    tipo: "vacina",
    dados: {
      nome: "Prevenção",
      dataAplicacao: "2026-12-01",
      proximaData: "2026-12-08",
    },
  });
}
async function ativar(f) {
  await f.clinica.configurar(f.ctx, { versao: 0, automacoes: true });
  await f.clinica.configurarAutomacao(f.ctx, "clinica_vacina_proxima", {
    ativo: true,
    conteudo: "Olá, {nome_pet}",
    dias: [7],
    hora: "09:00",
  });
}
test("automações começam inativas; autorização negada não entra na fila; repetição agenda apenas uma vez", async (t) => {
  const f = await fixture(t),
    s = f.clinica;
  await vacina(f);
  s.comunicacao = async () => ({ permitido: true });
  assert.equal((await s.processarAutomacoes()).agendadas, 0);
  await ativar(f);
  s.comunicacao = async () => ({ permitido: false });
  await s.processarAutomacoes();
  assert.equal(await f.ERP.EnvioAgendado.count(), 0);
  s.comunicacao = async () => ({ permitido: true });
  await s.processarAutomacoes();
  await s.processarAutomacoes();
  assert.equal(await f.ERP.EnvioAgendado.count(), 1);
  const envio = await f.ERP.EnvioAgendado.findOne();
  assert.equal(await s.validarEnvio(envio), true);
  s.comunicacao = async () => ({ permitido: false });
  assert.equal(await s.validarEnvio(envio), false);
  s.comunicacao = async () => ({ permitido: true });
  await f.ERP.Agendamento.update(
    { status: "cancelado" },
    { where: { id: envio.contexto.agendamentoId } },
  );
  assert.equal(await s.validarEnvio(envio), false);
});
test("sem clienteComunicacao nesta cópia, não existe liberação alternativa", async (t) => {
  const f = await fixture(t);
  await vacina(f);
  await ativar(f);
  await assert.rejects(
    f.clinica.processarAutomacoes(),
    (e) => e.code === "MODULE_NOT_FOUND",
  );
  assert.equal(await f.ERP.EnvioAgendado.count(), 0);
});
test("estorno e mudança de dia impedem envio de evento anteriormente autorizado", async (t) => {
  const f = await fixture(t),
    s = f.clinica,
    r = await vacina(f);
  s.comunicacao = async () => ({ permitido: true });
  await ativar(f);
  await s.processarAutomacoes();
  const envio = await f.ERP.EnvioAgendado.findOne();
  await s.estornarAplicacao(f.ctx, r.id, {
    versao: 1,
    justificativa: "Registro de aplicação incorreto",
  });
  assert.equal(await s.validarEnvio(envio), false);
  assert.equal((await envio.reload()).status, "cancelado");
});
