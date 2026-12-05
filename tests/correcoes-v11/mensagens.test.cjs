"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { fixture } = require("../multiempresa/fixture.cjs"),
  D = require("../../backend/services/marketingDatas");
test("agendamento hoje não converte 1/2/3 dias passados em mensagens iguais; dias repetidos são únicos e fuso é Brasília", () => {
  let r = D.agenda(
    "2026-12-05T18:00:00Z",
    { hora: "08:00", dias: [0, 1, 2, 3, 0] },
    new Date("2026-12-05T14:00:00Z"),
  );
  assert.equal(r.length, 1);
  assert.equal(r[0].quando.toISOString(), "2026-12-05T14:00:00.000Z");
  r = D.agenda(
    "2026-12-08T18:00:00Z",
    { hora: "08:00", dias: [0, 1, 2, 3] },
    new Date("2026-12-05T10:00:00Z"),
  );
  assert.equal(r.length, 4);
  assert.equal(r[3].quando.toISOString(), "2026-12-05T11:00:00.000Z");
  assert.equal(D.hoje("2026-12-06T01:30:00Z"), "2026-12-05");
});
async function lab(t) {
  const f = await fixture(t, { sessoesReais: true });
  const E = f.load("backend/services/marketingEnvios.js");
  for (const id of [1, 2, 3]) {
    await f.ERP.Cliente.update(
      { telefone: "3199999000" + id, ativo: true },
      { where: { id } },
    );
    await f.ERP.MensagemAutomatica.create({
      id,
      empresaId: id,
      tipo: "lembrete_agendamento",
      titulo: "Lembrete",
      conteudo: "Olá",
      ativo: true,
    });
    await f.ERP.Agendamento.create({
      id,
      empresa_id: id,
      petId: id,
      dataAgendamento: new Date("2026-12-05T18:00:00Z"),
      horario: "15:00",
      servico: "Banho",
      status: "agendado",
    });
  }
  return { ...f, E };
}
test("enfileiramento simultâneo é idempotente por empresa/agendamento/dia; outro agendamento e outro dia continuam permitidos", async (t) => {
  const f = await lab(t),
    p = {
      empresaId: 1,
      mensagemAutomaticaId: 1,
      telefone: "31999990001",
      conteudoFinal: "Olá",
      dataAgendada: new Date("2026-12-05T11:00:00Z"),
      contexto: {
        agendamentoId: 1,
        tipoMensagem: "lembrete_agendamento",
        diasAntes: 0,
        disparoData: "2026-12-05",
      },
    };
  const [a, b] = await Promise.all([
    f.E.agendar(f.ERP, p),
    f.E.agendar(f.ERP, p),
  ]);
  assert.equal(a.id, b.id);
  assert.equal(await f.ERP.EnvioAgendado.count(), 1);
  await f.E.agendar(f.ERP, {
    ...p,
    empresaId: 2,
    mensagemAutomaticaId: 2,
    contexto: { ...p.contexto, agendamentoId: 2 },
  });
  await f.E.agendar(f.ERP, {
    ...p,
    dataAgendada: new Date("2026-12-06T11:00:00Z"),
    contexto: { ...p.contexto, disparoData: "2026-12-06" },
  });
  assert.equal(await f.ERP.EnvioAgendado.count(), 3);
  await assert.rejects(
    () => f.E.agendar(f.ERP, { ...p, empresaId: 3 }),
    /empresa/,
  );
});
test("pendências duplicadas antigas: apenas uma ganha o envio; reenviar mesmo ID não ganha segundo claim", async (t) => {
  const f = await lab(t),
    base = {
      empresaId: 1,
      mensagemAutomaticaId: 1,
      telefoneDestino: "31999990001",
      conteudoFinal: "Olá",
      dataAgendada: new Date(),
      status: "pendente",
      contexto: { agendamentoId: 1, diasAntes: 0 },
    };
  const a = await f.ERP.EnvioAgendado.create(base),
    b = await f.ERP.EnvioAgendado.create({
      ...base,
      contexto: { agendamentoId: 1, diasAntes: 1 },
    });
  assert.equal(await f.E.reservar(f.ERP, a), true);
  assert.equal(await f.E.reservar(f.ERP, b), false);
  assert.equal(await f.E.reservar(f.ERP, a), false);
  assert.equal((await b.reload()).status, "cancelado");
});
test("produto recorrente usa vencimento como ciclo estável, programa hora configurada e não avança se enfileiramento falhar", async (t) => {
  const f = await lab(t),
    R = f.load("backend/services/marketingRecorrencias.js"),
    now = new Date("2026-12-05T10:00:00Z");
  await f.ERP.MensagemAutomatica.create({
    empresaId: 1,
    tipo: "produto_recorrente",
    titulo: "Produto",
    conteudo: "Repor",
    ativo: true,
    configuracaoEnvio: { hora: "09:00" },
  });
  const l = await f.ERP.ProdutoLembreteRecorrente.create({
    empresa_id: 1,
    cliente_id: 1,
    produto_nome: "Ração",
    dias_lembrete: 30,
    ativo: true,
    status: "ativo",
    data_proximo_disparo: new Date("2026-12-04T12:00:00Z"),
  });
  let calls = [];
  const disparar = async (tipo, vars, tel, data, ctx, emp, opts) => {
    calls.push(ctx);
    return f.E.agendar(
      f.ERP,
      {
        empresaId: emp,
        mensagemAutomaticaId: 4,
        telefone: tel,
        conteudoFinal: "Repor",
        dataAgendada: new Date("2026-12-05T12:00:00Z"),
        contexto: { ...ctx, tipoMensagem: tipo },
      },
      opts,
    );
  };
  const opts = {
    ERP: f.ERP,
    disparar,
    garantirTemplate: async () => {},
    agora: now,
  };
  const r = await R.processar(opts);
  assert.equal(r.enfileirados, 1);
  assert.equal(calls[0].cicloData, "produto:" + l.id + ":2026-12-04");
  assert.equal(await f.ERP.EnvioAgendado.count(), 1);
  await R.processar(opts);
  assert.equal(calls.length, 1);
  assert.equal(D.hoje((await l.reload()).data_proximo_disparo), "2027-01-03");
  await l.update({ data_proximo_disparo: new Date("2026-12-04T12:00:00Z") });
  await R.processar({ ...opts, disparar: async () => null });
  assert.equal(D.hoje((await l.reload()).data_proximo_disparo), "2026-12-04");
  await f.ERP.MensagemAutomatica.update(
    { ativo: false },
    { where: { empresaId: 1, tipo: "produto_recorrente" } },
  );
  assert.equal((await R.processar(opts)).enfileirados, 0);
  assert.equal((await l.reload()).ativo, true);
});
test("reagendamento invalida só pendências antigas e o ciclo periódico não recria lembretes já preparados", async (t) => {
  const f = await lab(t),
    now = new Date("2026-12-05T14:00:00Z");
  await f.ERP.MensagemAutomatica.update(
    { configuracaoEnvio: { hora: "08:00", dias: [0, 1, 2, 3] } },
    { where: { id: 1 } },
  );
  let chamados = 0;
  const S = f.load("backend/services/marketingScheduler.js").criar({
    ERP: f.ERP,
    agora: () => now,
    recorrencias: async () => {},
    disparar: async (tipo, vars, tel, ref, ctx, emp) => {
      chamados++;
      for (const x of D.agenda(ref, { hora: "08:00", dias: [0, 1, 2, 3] }, now))
        await f.E.agendar(f.ERP, {
          empresaId: emp,
          mensagemAutomaticaId: emp,
          telefone: tel,
          conteudoFinal: "Lembrete",
          dataAgendada: x.quando,
          contexto: { ...ctx, tipoMensagem: tipo, disparoData: x.data },
        });
    },
  });
  await S.executarCiclo();
  const n = await f.ERP.EnvioAgendado.count();
  assert.equal(n, 3);
  const antes = chamados;
  await S.executarCiclo();
  assert.equal(chamados, antes);
  const ag = await f.ERP.Agendamento.findByPk(1);
  await ag.update({ dataAgendamento: new Date("2026-12-06T18:00:00Z") });
  await S.sincronizarAgendamento(ag, 1);
  assert.equal(
    await f.ERP.EnvioAgendado.count({
      where: { empresaId: 1, status: "cancelado" },
    }),
    1,
  );
  assert.ok(
    (await f.ERP.EnvioAgendado.count({
      where: { empresaId: 1, status: "pendente" },
    })) > 0,
  );
  await ag.update({ status: "cancelado" });
  await S.sincronizarAgendamento(ag, 1);
  assert.equal(
    await f.ERP.EnvioAgendado.count({
      where: { empresaId: 1, status: "pendente" },
    }),
    0,
  );
  assert.equal(
    await f.ERP.EnvioAgendado.count({
      where: { empresaId: 2, status: "pendente" },
    }),
    1,
  );
});
test("push status só confirma inscrição ativa do usuário e da empresa autenticados", async (t) => {
  const f = await lab(t);
  await f.ERP.PushSubscription.create({
    usuario_id: 1,
    empresa_id: 1,
    endpoint: "https://push.example/empresa1",
    keys: { auth: "test", p256dh: "test" },
    ativo: true,
  });
  let r = await f.api(1, "/api/push/status", "POST", {
    endpoint: "https://push.example/empresa1",
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.ativo, true);
  r = await f.api(2, "/api/push/status", "POST", {
    endpoint: "https://push.example/empresa1",
  });
  assert.equal(r.body.ativo, false);
  assert.equal("keys" in r.body, false);
  assert.equal(
    (
      await f.api(null, "/api/push/status", "POST", {
        endpoint: "https://push.example/empresa1",
      })
    ).status,
    401,
  );
});
test('controller real agenda somente um aviso hoje e respeita hora do produto recorrente',async t=>{const f=await lab(t),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),{createRequire}=require('node:module'),arquivo=path.resolve('backend/controllers/marketingController.js'),real=createRequire(arquivo),mod={exports:{}};class Clock extends Date{constructor(...args){super(...(args.length?args:['2026-12-05T10:00:00Z']));}};await f.ERP.MensagemAutomatica.update({configuracaoEnvio:{hora:'08:00',dias:[0,1,2,3,0]}},{where:{id:1}});vm.runInNewContext(fs.readFileSync(arquivo,'utf8'),{module:mod,exports:mod.exports,console:{log(){},warn(){},error(){}},Date:Clock,process,Buffer,setImmediate:()=>{},require:n=>n==='../models'?f.ERP:n==='../services/whatsappQueue'?{agendarEnvio:(p,o)=>f.E.agendar(f.ERP,p,o)}:n==='../services/whatsappService'?{substituirVariaveis:s=>s}:n==='../services/multiempresa/vinculosMensagem'?f.load('backend/services/multiempresa/vinculosMensagem.js'):real(n)});const disparar=mod.exports.dispararMensagemAutomatica;await Promise.all([disparar('lembrete_agendamento',{},'31999990001',new Date('2026-12-05T18:00:00Z'),{agendamentoId:1,petId:1},1),disparar('lembrete_agendamento',{},'31999990001',new Date('2026-12-05T18:00:00Z'),{agendamentoId:1,petId:1},1)]);assert.equal(await f.ERP.EnvioAgendado.count(),1);const e=await f.ERP.EnvioAgendado.findOne();assert.ok(e.contexto.agendamentoVersao);await f.ERP.MensagemAutomatica.create({empresaId:1,tipo:'produto_recorrente',titulo:'Produto',conteudo:'Ração',ativo:true,configuracaoEnvio:{hora:'09:00'}});await disparar('produto_recorrente',{},'31999990001',null,{clienteId:1,lembreteId:1,diasAntes:0,cicloData:'p1-2026-12-05',disparoData:'2026-12-05'},1);const rows=await f.ERP.EnvioAgendado.findAll({order:[['id','ASC']]});assert.equal(rows.length,2);assert.equal(rows[1].dataAgendada.toISOString(),'2026-12-05T12:00:00.000Z');});
