const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { servidor } = require("./http.test.cjs");

test("API distingue lista inválida, seleção vazia e excesso sem criar leads", async (t) => {
  const f = await servidor(t);
  for (const [body, expected] of [
    [{}, /não foi recebida como lista/],
    [{ ids: "chat" }, /não foi recebida como lista/],
    [{ ids: [] }, /Nenhuma conversa foi selecionada/],
    [
      { ids: Array.from({ length: 101 }, (_, i) => "chat-" + i) },
      /recebidas 101 conversas/,
    ],
  ]) {
    const r = await f.call("conversas/importar", "POST", body);
    assert.equal(r.status, 400);
    assert.match(r.body.erro, expected);
  }
  assert.equal(await f.m.Lead.count(), 0);
  assert.equal(await f.m.Followup.count(), 0);
  assert.equal(f.sent.length, 0);
});
