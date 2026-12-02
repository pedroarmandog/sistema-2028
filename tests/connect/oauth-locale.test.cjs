"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto"),
  { preparar } = require("./fixture.cjs");
async function pedidoBase(f) {
  const client = (
    await f.request("/oauth/register", {
      method: "POST",
      body: {
        client_name: "Cliente de teste",
        redirect_uris: ["https://chatgpt.com/connector/oauth/callback-teste"],
        token_endpoint_auth_method: "none",
      },
    })
  ).body;
  const verifier = crypto.randomBytes(32).toString("base64url");
  return {
    client,
    verifier,
    q: {
      response_type: "code",
      client_id: client.client_id,
      redirect_uri: client.redirect_uris[0],
      scope: "clientes pets offline_access",
      code_challenge: crypto
        .createHash("sha256")
        .update(verifier)
        .digest("base64url"),
      code_challenge_method: "S256",
      resource: f.s.recurso,
      state: "estado-locales-independente",
      ui_locales: "pt-PT",
    },
  };
}
test("URL OAuth com ui_locales=pt-PT abre consentimento, preserva PKCE/state e conclui troca de código", async (t) => {
  const f = await preparar(t),
    { client, verifier, q } = await pedidoBase(f);
  const r = await f.request("/oauth/authorize?" + new URLSearchParams(q));
  assert.equal(r.status, 303, JSON.stringify(r.body));
  const id = new URL(r.headers.get("location"), f.origin).searchParams.get(
    "pedido",
  );
  const detalhes = await f.request("/api/connect/pedido/" + id, { emp: 1 });
  assert.equal(detalhes.status, 200);
  assert.deepEqual(detalhes.body.scopes, ["clientes", "pets"]);
  const consent = await f.request("/api/connect/autorizar", {
    emp: 1,
    method: "POST",
    body: { pedido: id, permitir: true, scopes: ["clientes", "pets"] },
  });
  assert.equal(consent.status, 200);
  const redirect = new URL(consent.body.redirect);
  assert.equal(redirect.origin + redirect.pathname, client.redirect_uris[0]);
  assert.equal(redirect.searchParams.get("state"), q.state);
  const tokens = await f.request("/oauth/token", {
    method: "POST",
    body: {
      grant_type: "authorization_code",
      code: redirect.searchParams.get("code"),
      client_id: client.client_id,
      redirect_uri: q.redirect_uri,
      code_verifier: verifier,
      resource: q.resource,
    },
  });
  assert.equal(tokens.status, 200, JSON.stringify(tokens.body));
  assert.deepEqual((await f.s.bearer(tokens.body.access_token)).scopes, [
    "clientes",
    "pets",
  ]);
});
test("Idioma é opcional e limitado; parâmetros estranhos, duplicados e adulterações de segurança continuam bloqueados", async (t) => {
  const f = await preparar(t),
    { q } = await pedidoBase(f);
  for (const locale of [undefined, "pt-BR", "pt-PT en-US"]) {
    const data = { ...q };
    if (locale === undefined) delete data.ui_locales;
    else data.ui_locales = locale;
    assert.equal(
      (await f.request("/oauth/authorize?" + new URLSearchParams(data))).status,
      303,
    );
  }
  for (const extra of [
    { ui_locales: "a".repeat(257) },
    { ui_locales: "pt-PT\n" },
    { ui_locales: "pt-PT", empresa_id: "2" },
    { ui_locales: "pt-PT", code_challenge_method: "plain" },
    { ui_locales: "pt-PT", redirect_uri: "https://evil.example/callback" },
    { ui_locales: "pt-PT", resource: "https://evil.example/mcp" },
  ]) {
    const r = await f.request(
      "/oauth/authorize?" + new URLSearchParams({ ...q, ...extra }),
    );
    assert.equal(r.status, 400, JSON.stringify(r));
  }
  const dup = new URLSearchParams(q);
  dup.append("ui_locales", "en-US");
  assert.equal((await f.request("/oauth/authorize?" + dup)).status, 400);
});
