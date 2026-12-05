const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  { JSDOM } = require("jsdom"),
  { preparar } = require("./fixture.cjs");

test("reprodução isolada: retornar afterCommit que usa a mesma fila cria espera circular", async () => {
  const agenda = require("../../backend/services/clientePortal/agenda");
  const ERP = {
    Empresa: { findByPk: async () => ({ id: 1 }) },
    sequelize: {
      transaction: async (fn) => {
        const callbacks = [],
          t = {
            LOCK: { UPDATE: true },
            afterCommit: (cb) => callbacks.push(cb),
          };
        const result = await fn(t);
        for (const cb of callbacks) await cb();
        return result;
      },
    },
  };
  const parada = agenda.serializar(ERP, 1, async (t) => {
    t.afterCommit(() => agenda.serializar(ERP, 1, async () => "marketing"));
    return "gravado";
  });
  const r = await Promise.race([
    parada,
    new Promise((resolve) => setTimeout(() => resolve("espera-circular"), 50)),
  ]);
  assert.equal(r, "espera-circular");
});

test("contratação responde após commit sem esperar Marketing na mesma fila; quatro lembretes continuam programados", async (t) => {
  const f = await preparar(t),
    p = await f.call(1, "planos", "POST", f.body());
  let liberar;
  const gate = new Promise((r) => {
    liberar = r;
  });
  const tarefas = [],
    vistos = [];
  const agenda = f.load("backend/services/clientePortal/agenda.js");
  const service = f.load("backend/planosPacotes/servico.js").criar({
    ERP: f.ERP,
    agora: () => new Date("2026-12-01T13:00:00Z"),
    aposAgenda: (ag, emp) => {
      const work = agenda.serializar(f.ERP, emp, async () => {
        await gate;
        vistos.push([ag.id, emp]);
      });
      tarefas.push(work);
      return work;
    },
  });
  const pet = await f.ERP.Pet.findOne({ where: { empresa_id: 1 } });
  const b = {
    chave: crypto.randomUUID(),
    planoId: p.body.id,
    clienteId: pet.cliente_id,
    petId: pet.id,
    inicio: f.hoje,
    recorrencia: {
      tipo: "semanal",
      hora: "10:00",
      quantidade: 4,
      servicoId: "banho-1",
    },
  };
  let timer;
  try {
    const result = await Promise.race([
      service.contratar(1, b, 1),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(Error("A confirmação aguardou o Marketing")),
          1500,
        );
      }),
    ]);
    clearTimeout(timer);
    assert.ok(result.id);
    assert.equal(
      await f.s.m.Vinculo.count({ where: { contrato_id: result.id } }),
      4,
    );
    await new Promise(setImmediate);
    assert.equal(tarefas.length, 4);
    assert.equal(vistos.length, 0);
    liberar();
    await Promise.all(tarefas);
    assert.equal(vistos.length, 4);
    const repetido = await service.contratar(1, b, 1);
    assert.equal(repetido.id, result.id);
    assert.equal(await f.ERP.Venda.count({ where: { empresa_id: 1 } }), 1);
    assert.equal((await f.call(1, "operacoes/" + b.chave)).body.id, result.id);
    assert.equal((await f.call(2, "operacoes/" + b.chave)).status, 404);
    assert.equal((await f.call(null, "operacoes/" + b.chave)).status, 401);
  } finally {
    clearTimeout(timer);
    liberar();
    await Promise.allSettled(tarefas);
  }
});

function ui(t, fetch) {
  const dom = new JSDOM("<!doctype html>", {
    url: "https://teste.invalid",
    runScripts: "outside-only",
  });
  t.after(() => dom.window.close());
  dom.window.fetch = fetch;
  dom.window.AbortSignal = AbortSignal;
  dom.window.eval(
    fs.readFileSync(
      path.resolve(__dirname, "../../frontend/components/planos-pacotes/ui.js"),
      "utf8",
    ),
  );
  return dom.window.PacotesUI;
}
const timeout = () =>
  Object.assign(Error("signal timed out"), { name: "TimeoutError" });
test("timeout após commit consulta a chave e recupera sucesso sem repetir POST", async (t) => {
  const calls = [],
    U = ui(t, async (url, o) => {
      calls.push([url, o.method]);
      if (o.method === "POST") throw timeout();
      return {
        ok: true,
        json: async () => ({ id: "contrato-confirmado", estado: "ativo" }),
      };
    });
  const r = await U.api("contratos", {
    method: "POST",
    body: { chave: "operacao-14" },
  });
  assert.equal(r.id, "contrato-confirmado");
  assert.equal(calls.length, 2);
  assert.equal(calls[0][1], "POST");
  assert.equal(calls[1][1], "GET");
  assert.match(calls[1][0], /operacoes\/operacao-14$/);
});
test("resultado desconhecido orienta conferência, mantém chave e não faz novo POST; erros de validação são preservados", async (t) => {
  let posts = 0;
  const U = ui(t, async (_, o) => {
    if (o.method === "POST") {
      posts++;
      throw timeout();
    }
    return {
      ok: false,
      status: 404,
      json: async () => ({ erro: "Ainda não confirmada" }),
    };
  });
  const b = { chave: "operacao-original" };
  await assert.rejects(
    U.api("contratos/x/renovar", { method: "POST", body: b }),
    (e) => e.resultadoIncerto && /pode ter sido salvo/.test(e.message),
  );
  assert.equal(b.chave, "operacao-original");
  assert.equal(posts, 1);
  const V = ui(t, async () => ({
    ok: false,
    status: 409,
    json: async () => ({ erro: "Conflito real" }),
  }));
  await assert.rejects(
    V.api("contratos", { method: "POST", body: b }),
    (e) => e.status === 409 && e.message === "Conflito real",
  );
});
