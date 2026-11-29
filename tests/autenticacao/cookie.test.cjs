const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { CookieJar } = require("tough-cookie"),
  { opcoes } = require("../../backend/services/autenticacao/cookie");
test("reproduz domínio automático rejeitado no Render e comprova cookie host-only aceito", async () => {
  const jar = new CookieJar();
  await assert.rejects(
    jar.setCookie(
      "pethub_token=teste; Domain=.onrender.com; Path=/; Secure; HttpOnly",
      "https://pethub-api-wdna.onrender.com",
    ),
  );
  const options = opcoes({
    hostname: "pethub-api-wdna.onrender.com",
    headers: { "x-forwarded-proto": "https" },
  });
  assert.equal(options.domain, undefined);
  assert.equal(options.secure, true);
  await jar.setCookie(
    "pethub_token=teste; Path=/; Secure; HttpOnly; SameSite=Lax",
    "https://pethub-api-wdna.onrender.com",
  );
  assert.equal(
    await jar.getCookieString("https://pethub-api-wdna.onrender.com/api/itens"),
    "pethub_token=teste",
  );
  assert.equal(
    await jar.getCookieString("https://outra-empresa.onrender.com/api/itens"),
    "",
  );
});
test("localhost conserva HTTP; domínio inválido não é aceito como solução de login", () => {
  assert.equal(opcoes({ hostname: "localhost", headers: {} }).secure, false);
  const old = process.env.COOKIE_DOMAIN;
  process.env.COOKIE_DOMAIN = ".onrender.com";
  try {
    assert.throws(
      () => opcoes({ hostname: "pethub-api-wdna.onrender.com", headers: {} }),
      /COOKIE_DOMAIN/,
    );
  } finally {
    if (old === undefined) delete process.env.COOKIE_DOMAIN;
    else process.env.COOKIE_DOMAIN = old;
  }
});
