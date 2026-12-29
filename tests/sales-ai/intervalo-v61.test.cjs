"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { fixture } = require("./fixture.cjs"),
  { servidor } = require("./http.test.cjs");
const { criarServico } = require("../../backend/salesAI/servico"),
  { cofre } = require("../../backend/salesAI/segredos");
async function leads(f, n = 3, offset = 0) {
  const a = [];
  for (let i = 0; i < n; i++)
    a.push(
      await f.s.salvarLead({
        nome: "Teste " + (offset + i),
        empresa: "Pet Teste",
        telefone: String(31980000000 + offset + i),
        autorizacao: "autorizado",
        evidencia: "Autorização fictícia para teste isolado",
        pausado: false,
      }),
    );
  return a;
}
const imediata = {
  sequencia: [{ aposHoras: 0, conteudos: [{ texto: "Teste de intervalo" }] }],
};
async function campanha(f, publico, segundos, extra = {}) {
  return f.campaign(publico[0], {
    ...imediata,
    publico: publico.map((l) => l.id),
    ...(segundos !== undefined ? { intervaloEnvioSegundos: segundos } : {}),
    ...extra,
  });
}
for (const seconds of [1, 5, 10, 60, 120])
  test(
    "Fila aplica " +
      seconds +
      " segundos entre envios e não mantém piso global de 60 segundos",
    async (t) => {
      const f = await fixture(t),
        p = await leads(f),
        c = await campanha(f, p, seconds),
        times = [];
      const original = f.wa.enviar;
      f.wa.enviar = async (...args) => {
        times.push(f.now().getTime());
        return original(...args);
      };
      assert.equal((await f.s.config()).intervaloEnvioSegundos, 60);
      await f.s.estadoCampanha(c.id, "iniciar", true, 1);
      await f.s.tick();
      assert.equal(f.sent.length, 1);
      f.advance(seconds * 1000 - 1);
      await f.s.tick();
      assert.equal(f.sent.length, 1, "Não antecipar o próximo disparo");
      f.advance(1);
      await f.s.tick();
      assert.equal(f.sent.length, 2);
      await f.s.tick();
      assert.equal(f.sent.length, 2, "Não enviar em rajada no mesmo instante");
      f.advance(seconds * 1000);
      await f.s.tick();
      assert.equal(f.sent.length, 3);
      assert.deepEqual(
        times.map((x, i) => (i ? x - times[i - 1] : 0)),
        [0, seconds * 1000, seconds * 1000],
      );
      assert.equal(
        (await f.m.Campaign.findByPk(c.id)).dados.intervaloEnvioSegundos,
        seconds,
      );
    },
  );
test("API grava, lê, duplica e edita intervalo; rejeita valores inválidos sem alterar o cadastro", async (t) => {
  const f = await servidor(t),
    p = await leads(f, 1),
    body = {
      nome: "Intervalo HTTP",
      dados: { ...imediata, publico: [p[0].id], intervaloEnvioSegundos: 1 },
    };
  let r = await f.call("campanhas", "POST", body);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const id = r.body.id;
  assert.equal(
    (await f.call("campanhas")).body.find((c) => c.id === id).dados
      .intervaloEnvioSegundos,
    1,
  );
  for (const value of [0, -1, 1.5, "", null, true, {}, 86401]) {
    r = await f.call("campanhas/" + id, "PUT", {
      ...body,
      dados: { ...body.dados, intervaloEnvioSegundos: value },
    });
    assert.equal(r.status, 400, JSON.stringify({ value, r }));
    assert.equal(
      (await f.m.Campaign.findByPk(id)).dados.intervaloEnvioSegundos,
      1,
    );
  }
  r = await f.call("campanhas/" + id, "PUT", {
    ...body,
    dados: { ...body.dados, intervaloEnvioSegundos: 120 },
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.dados.intervaloEnvioSegundos, 120);
  r = await f.call("campanhas/" + id + "/acao", "POST", { acao: "duplicar" });
  assert.equal(r.status, 200);
  assert.equal(r.body.dados.intervaloEnvioSegundos, 120);
  assert.equal(f.sent.length, 0);
});
test("Campanha legada sem o campo mantém o intervalo padrão global de 60 segundos", async (t) => {
  const f = await fixture(t),
    p = await leads(f, 2),
    c = await campanha(f, p);
  assert.equal(c.dados.intervaloEnvioSegundos, undefined);
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  await f.s.tick();
  assert.equal(f.sent.length, 1);
  f.advance(1000);
  await f.s.tick();
  assert.equal(f.sent.length, 1);
  f.advance(59000);
  await f.s.tick();
  assert.equal(f.sent.length, 2);
});
test("Intervalo persiste entre instâncias/reinícios e não é reiniciado ao recarregar o serviço", async (t) => {
  const f = await fixture(t),
    p = await leads(f, 2),
    c = await campanha(f, p, 120);
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  await f.s.tick();
  assert.equal(f.sent.length, 1);
  const outra = criarServico({
    db: f.db,
    m: f.m,
    cofre: cofre(f.env),
    store: f.store,
    env: f.env,
    agora: f.now,
    waFactory: () => f.wa,
  });
  await outra.preparar();
  f.advance(1);
  await outra.tick();
  assert.equal(f.sent.length, 1);
  f.advance(119998);
  await outra.tick();
  assert.equal(f.sent.length, 1);
  f.advance(1);
  await outra.tick();
  assert.equal(f.sent.length, 2);
});
test("Campanhas de 120 e 1 segundo têm relógios independentes, inclusive com fila grande da primeira", async (t) => {
  const f = await fixture(t),
    slow = await leads(f, 2),
    fast = await leads(f, 2, 10),
    a = await campanha(f, slow, 120),
    b = await campanha(f, fast, 1);
  await f.s.estadoCampanha(a.id, "iniciar", true, 1);
  await f.s.tick();
  assert.equal(f.sent.length, 1);
  const first = await f.m.Followup.findOne({ where: { campaignId: a.id } });
  await f.m.Followup.bulkCreate(
    Array.from({ length: 65 }, (_, i) => ({
      id: "fila-bloqueada-" + i,
      chave: "fila-bloqueada-" + i,
      leadId: slow[0].id,
      campaignId: a.id,
      enrollmentId: first.enrollmentId,
      estado: "pendente",
      devido: new Date(f.now().getTime() - 1),
      dados: first.dados,
      revisao: first.revisao,
    })),
  );
  await f.s.estadoCampanha(b.id, "iniciar", true, 1);
  f.advance(1000);
  await f.s.tick();
  assert.equal(f.sent.length, 2);
  assert.ok(
    f.sent[1].jid.includes(fast[0].telefone) ||
      f.sent[1].jid.includes(fast[1].telefone),
  );
  f.advance(1000);
  await f.s.tick();
  assert.equal(f.sent.length, 3);
  f.advance(118000);
  await f.s.tick();
  assert.equal(
    f.sent.length,
    4,
    "Outra campanha não adia a campanha de 120 segundos",
  );
});
test("Tarefas pausadas/canceladas não consomem intervalo nem impedem outra campanha pronta", async (t) => {
  const f = await fixture(t),
    p = await leads(f, 2),
    a = await campanha(f, [p[0]], 120),
    b = await campanha(f, [p[1]], 1);
  await f.s.estadoCampanha(a.id, "iniciar", true, 1);
  await f.s.estadoCampanha(a.id, "pausar", false, 1);
  await f.s.estadoCampanha(b.id, "iniciar", true, 1);
  const old = await f.m.Followup.findOne({ where: { campaignId: a.id } });
  await old.update({ devido: new Date(f.now().getTime() - 1) });
  await f.s.tick();
  assert.equal(f.sent.length, 1);
  assert.equal(f.sent[0].jid, p[1].telefone + "@s.whatsapp.net");
});
test("Conteúdos da mesma etapa preservam seu intervalo próprio e falha incerta não é repetida", async (t) => {
  const f = await fixture(t),
    p = await leads(f, 1),
    c = await campanha(f, p, 1, {
      sequencia: [
        {
          aposHoras: 0,
          conteudos: [
            { texto: "Parte 1", intervaloSegundos: 30 },
            { texto: "Parte 2", intervaloSegundos: 30 },
          ],
        },
      ],
    });
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  await f.s.tick();
  f.advance(1000);
  await f.s.tick();
  assert.equal(f.sent.length, 1);
  f.advance(29000);
  await f.s.tick();
  assert.equal(f.sent.length, 2);
  const p2 = await leads(f, 2, 20),
    c2 = await campanha(f, p2, 5);
  await f.s.estadoCampanha(c2.id, "iniciar", true, 1);
  f.advance(1000);
  const original = f.wa.enviar;
  f.wa.enviar = async () => {
    throw Error("Falha fictícia");
  };
  await f.s.tick();
  assert.equal(
    await f.m.Followup.count({
      where: { campaignId: c2.id, estado: "incerto" },
    }),
    1,
  );
  f.wa.enviar = original;
  f.advance(4999);
  await f.s.tick();
  assert.equal(f.sent.length, 2);
  f.advance(1);
  await f.s.tick();
  assert.equal(f.sent.length, 3);
  assert.equal(
    await f.m.Followup.count({
      where: { campaignId: c2.id, estado: "incerto" },
    }),
    1,
  );
});
test("Worker adaptativo acorda na ativação e executa disparos de 1 segundo sem a espera antiga de 15 segundos", async (t) => {
  const pending = new Map();
  let seq = 0;
  const timers = {
    setTimeout(fn, ms) {
      const id = ++seq;
      pending.set(id, { fn, ms });
      return { id, unref() {} };
    },
    clearTimeout(handle) {
      if (handle) pending.delete(handle.id);
    },
  };
  const f = await fixture(t, { workerTimers: timers });
  f.cleanup.push(() => f.s.parar());
  const next = async () => {
    assert.equal(pending.size, 1);
    const [id, task] = [...pending][0];
    pending.delete(id);
    f.advance(task.ms);
    await task.fn();
    return task.ms;
  };
  await f.s.iniciar();
  await next();
  assert.equal(
    [...pending.values()][0].ms,
    15000,
    "Ocioso não consulta o banco a cada segundo",
  );
  const p = await leads(f, 3),
    c = await campanha(f, p, 1);
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  assert.equal([...pending.values()][0].ms, 0);
  await next();
  assert.equal(f.sent.length, 1);
  assert.equal(await next(), 1000);
  assert.equal(f.sent.length, 2);
  assert.equal(await next(), 1000);
  assert.equal(f.sent.length, 3);
  await f.s.parar();
  assert.equal(pending.size, 0);
});

test("Um worker que perdeu a posse da fila não inicia envio nem sobrescreve o intervalo de outra instância", async (t) => {
  const f = await fixture(t),
    p = await leads(f, 1),
    c = await campanha(f, p, 1);
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  f.m.Message.addHook("afterCreate", "trocar-posse", async (msg) => {
    if (msg.direcao === "saida")
      await f.m.Lease.update(
        {
          dono: "outra-instancia",
          ate: new Date(f.now().getTime() + 120000),
          dados: { ultimoEnvio: f.now().toISOString(), marcador: "preservar" },
        },
        { where: { id: "worker" } },
      );
  });
  await f.s.tick();
  assert.equal(f.sent.length, 0);
  const lease = await f.m.Lease.findByPk("worker");
  assert.equal(lease.dono, "outra-instancia");
  assert.equal(lease.dados.marcador, "preservar");
  assert.equal(lease.dados.campanhas, undefined);
  assert.equal((await f.m.Followup.findOne()).estado, "incerto");
});

test("Intervalo planejado de 1200 segundos não vira atraso de servidor nem acrescenta dois minutos ao disparo", async (t) => {
  const f = await fixture(t),
    p = await leads(f, 2),
    c = await campanha(f, p, 1200),
    inicio = f.now().getTime();
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  await f.s.tick();
  assert.equal(f.sent.length, 1);
  f.advance(1000);
  await f.s.tick();
  const pendente = await f.m.Followup.findOne({
    where: { campaignId: c.id, estado: "pendente" },
  });
  assert.equal(pendente.devido.getTime(), inicio + 1200000);
  f.advance(1199000);
  await f.s.tick();
  assert.equal(f.sent.length, 2);
  assert.equal(
    await f.m.Log.count({ where: { evento: "tarefa_reagendada" } }),
    0,
  );
});
