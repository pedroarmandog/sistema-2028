const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { fixture } = require("./fixture.cjs");
async function ativar(f, extra = {}) {
  const cfg = await f.s.config();
  await f.s.configurar(
    {
      ...cfg,
      ia: {
        ...cfg.ia,
        ativa: true,
        franquiaGratuitaConfirmada: true,
        modelo: "teste-gratuito",
        conhecimento:
          "PetHub tem agenda, planos e teste de 7 dias. Custa R$ 59,90.",
        limiteTokens: 20000,
        ...extra,
      },
    },
    1,
  );
  await f.s.chaveGroq("chave-ficticia");
}
test("IA desativada não consome API; confirmação de conta gratuita é obrigatória", async (t) => {
  let calls = 0;
  const f = await fixture(t, {
      fetchImpl: async () => {
        calls++;
      },
    }),
    l = await f.lead();
  await assert.rejects(() => f.s.groq.responder(l, []), /desativada/);
  await ativar(f, { franquiaGratuitaConfirmada: false });
  await assert.rejects(() => f.s.groq.responder(l, []));
  assert.equal(calls, 0);
});
test("429 encaminha humano e não impede o motor de follow-ups sem IA", async (t) => {
  let calls = 0;
  const f = await fixture(t, {
      fetchImpl: async () => {
        calls++;
        return new Response("{}", {
          status: 429,
          headers: { "content-type": "application/json", "retry-after": "600" },
        });
      },
    }),
    l = await f.lead();
  await ativar(f);
  await assert.rejects(
    () => f.s.groq.responder(l, [{ direcao: "entrada", texto: "Oi" }]),
    (e) => e.status === 429,
  );
  await assert.rejects(
    () => f.s.groq.responder(l, []),
    (e) => e.status === 429,
  );
  assert.equal(calls, 1);
  const c = await f.campaign(l);
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  f.advance(3600000);
  await f.s.tick();
  assert.equal(f.sent.length, 1);
  assert.equal(calls, 1);
});
test("limite local de requisições é persistente e renova no dia seguinte", async (t) => {
  let calls = 0;
  const f = await fixture(t, {
      fetchImpl: async () => {
        calls++;
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    texto: "Temos uma agenda para sua loja.",
                    humano: false,
                    resumo: "Perguntou sobre agenda",
                  }),
                },
              },
            ],
            usage: { total_tokens: 25 },
          }),
          { headers: { "content-type": "application/json" } },
        );
      },
    }),
    l = await f.lead();
  await ativar(f, { limiteDiario: 1 });
  await f.s.groq.responder(l, []);
  await assert.rejects(
    () => f.s.groq.responder(l, []),
    (e) => e.status === 429,
  );
  f.advance(86400000);
  await f.s.groq.responder(l, []);
  assert.equal(calls, 2);
  const rows = await f.m.Usage.findAll();
  assert.equal(rows.length, 2);
  assert.equal(rows[0].tokens, 25);
  assert.equal(rows[0].reservados, 0);
});
test("segredos não aparecem em configurações e credencial é cifrada no banco", async (t) => {
  const f = await fixture(t);
  await ativar(f);
  const row = await f.m.Settings.findByPk("principal");
  assert.ok(!row.segredos.includes("chave-ficticia"));
  assert.ok(!JSON.stringify(await f.s.config()).includes("chave-ficticia"));
  assert.equal((await f.s.segredos()).groqKey, "chave-ficticia");
});
test("Whisper usa apenas Groq e mantém orçamento de áudio e requisições", async (t) => {
  const calls = [];
  const f = await fixture(t, {
    fetchImpl: async (url, opts) => {
      calls.push({ url, opts });
      return new Response(
        JSON.stringify({ text: "Tenho interesse no PetHub" }),
        { headers: { "content-type": "application/json" } },
      );
    },
  });
  await ativar(f);
  assert.equal(
    await f.s.groq.transcrever(Buffer.from("fake audio"), "audio/ogg", 35),
    "Tenho interesse no PetHub",
  );
  assert.equal(
    calls[0].url,
    "https://api.groq.com/openai/v1/audio/transcriptions",
  );
  assert.ok(calls[0].opts.body instanceof FormData);
  assert.equal((await f.m.Usage.findOne()).audioSegundos, 35);
});
test("resposta recebida aciona copiloto; sugestão nunca é enviada automaticamente", async (t) => {
  const f = await fixture(t, {
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    texto: "Posso explicar a agenda do PetHub.",
                    humano: false,
                    etapa: "interessado",
                    resumo: "Quer saber sobre agenda",
                  }),
                },
              },
            ],
            usage: { total_tokens: 30 },
          }),
          { headers: { "content-type": "application/json" } },
        ),
    }),
    l = await f.lead();
  await l.update({ modo: "copiloto" });
  await ativar(f);
  await f.inbound(l, "Como funciona a agenda?");
  await f.s.tick();
  assert.equal(f.sent.length, 0);
  assert.equal(await f.m.Message.count({ where: { direcao: "sugestao" } }), 1);
});
test("IA automática é cancelada se ocorrer intervenção humana durante a geração", async (t) => {
  let f, l;
  f = await fixture(t, {
    fetchImpl: async () => {
      await f.s.assumir(l.id);
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  texto: "Olá, posso ajudar?",
                  humano: false,
                }),
              },
            },
          ],
        }),
        { headers: { "content-type": "application/json" } },
      );
    },
  });
  l = await f.lead();
  await l.update({ modo: "automatico" });
  await ativar(f);
  await f.inbound(l, "Olá");
  await f.s.tick();
  assert.equal(f.sent.length, 0);
});
test("condição numérica ausente da base comercial exige revisão humana", async (t) => {
  const f = await fixture(t, {
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    texto: "Ganhe 99 dias grátis.",
                    humano: false,
                  }),
                },
              },
            ],
          }),
          { headers: { "content-type": "application/json" } },
        ),
    }),
    l = await f.lead();
  await ativar(f);
  await assert.rejects(() => f.s.groq.responder(l, []), /numérica/);
});
