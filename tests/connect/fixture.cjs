"use strict";
const { fixture } = require("../multiempresa/fixture.cjs"),
  crypto = require("node:crypto");
async function preparar(t) {
  const f = await fixture(t, { sessoesReais: true });
  let now = new Date();
  const s = require("../../backend/connect/servico").criar({
    ERP: f.ERP,
    origin: "https://pethub-api-wdna.onrender.com",
    agora: () => now,
  });
  await require("../../backend/scripts/preparar-connect").preparar(f.db);
  require("../../backend/connect/rotas").instalar(f.app, s, {
    authUser: f.load("backend/middleware/authUser.js").authUser,
    authAdmin: f.load("backend/middleware/authAdmin.js").authAdmin,
  });
  const scopes = require("../../backend/connect/seguranca").scopesUsuario({
    grupoUsuario: "Admin",
  });
  for (const id of [1, 2, 3])
    await s.m.Config.create({
      empresa_id: id,
      ativo: true,
      scopes,
      limite: 600,
    });
  async function request(
    url,
    { emp, method = "GET", body, bearer, headers = {} } = {},
  ) {
    const r = await fetch(f.origin + url, {
      method,
      redirect: "manual",
      headers: {
        "Content-Type": "application/json",
        "X-PetHub-Connect": "1",
        ...(emp ? { Authorization: "Bearer " + f.tokens[emp] } : {}),
        ...(bearer ? { Authorization: "Bearer " + bearer } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    let b;
    try {
      b = await r.json();
    } catch {
      b = null;
    }
    return { status: r.status, body: b, headers: r.headers };
  }
  async function grant(
    emp = 1,
    scope = "clientes pets planos agenda estoque vendas financeiro marketing compras fornecedores caixa orcamentos fiscal ecommerce offline_access",
  ) {
    const client = (
      await request("/oauth/register", {
        method: "POST",
        body: {
          client_name: "Cliente teste " + emp,
          redirect_uris: ["https://chatgpt.com/connector/callback"],
          token_endpoint_auth_method: "none",
        },
      })
    ).body;
    const verifier = crypto.randomBytes(32).toString("base64url"),
      challenge = crypto
        .createHash("sha256")
        .update(verifier)
        .digest("base64url");
    const params = {
      response_type: "code",
      client_id: client.client_id,
      redirect_uri: client.redirect_uris[0],
      code_challenge: challenge,
      code_challenge_method: "S256",
      scope,
      state: "csrf-independent-" + emp,
      resource: s.recurso,
    };
    const ar = await request("/oauth/authorize?" + new URLSearchParams(params));
    if (ar.status !== 303) throw Error("AUTHORIZE " + JSON.stringify(ar));
    const id = new URL(ar.headers.get("location"), f.origin).searchParams.get(
      "pedido",
    );
    const consent = await request("/api/connect/autorizar", {
      emp,
      method: "POST",
      body: {
        pedido: id,
        permitir: true,
        scopes: scope.split(" ").filter((x) => x !== "offline_access"),
      },
    });
    if (consent.status !== 200)
      throw Error("CONSENT " + JSON.stringify(consent));
    const code = new URL(consent.body.redirect).searchParams.get("code"),
      body = {
        grant_type: "authorization_code",
        code,
        client_id: client.client_id,
        redirect_uri: client.redirect_uris[0],
        code_verifier: verifier,
        resource: s.recurso,
      };
    const exchange = await request("/oauth/token", { method: "POST", body });
    if (exchange.status !== 200)
      throw Error("TOKEN " + JSON.stringify(exchange));
    return { ...exchange.body, client, code, verifier, body, pedido: id };
  }
  return { ...f, s, request, grant, clock: (d) => (now = d) };
}
module.exports = { preparar };
