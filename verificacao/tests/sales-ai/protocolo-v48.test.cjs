const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { resolver, revisao } = require("../../backend/salesAI/protocolo");
test("protocolo comercial usa revisão pública válida antes de helper desatualizado", async () => {
  let helpers = 0;
  const v = await resolver(
    {
      fetchLatestBaileysVersion: async () => {
        helpers++;
        return { version: [2, 3000, 1111111111] };
      },
    },
    {
      fetchImpl: async () =>
        new Response('"client_revision":1234567890', { status: 200 }),
    },
  );
  assert.deepEqual(v, [2, 3000, 1234567890]);
  assert.equal(helpers, 0);
});
test("metadados comerciais têm prazo real e fallback sem versão inventada", async () => {
  let signal;
  const v = await resolver(
    {
      fetchLatestWaWebVersion: async () => ({
        error: Error("fake"),
        version: [2, 3000, 9999999999],
      }),
      fetchLatestBaileysVersion: async () => ({
        version: [2, 3000, 1234567890],
        isLatest: true,
      }),
    },
    {
      fetchImpl: async (u, o) => {
        signal = o.signal;
        return new Promise(() => {});
      },
      prazoMs: 5,
    },
  );
  assert.equal(signal.aborted, true);
  assert.deepEqual(v, [2, 3000, 1234567890]);
  assert.equal(
    await resolver(
      {
        fetchLatestBaileysVersion: async () => ({
          version: [2, 3000, 1],
          isLatest: false,
        }),
      },
      { fetchImpl: null },
    ),
    undefined,
  );
});
test("parser não aceita erro HTTP ou valor arbitrário como revisão", () => {
  assert.equal(revisao("erro 405"), null);
  assert.equal(revisao('"client_revision":1'), null);
  assert.deepEqual(
    revisao('\\"client_revision\\":1234567890'),
    [2, 3000, 1234567890],
  );
});
