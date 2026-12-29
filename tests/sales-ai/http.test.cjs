const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  express = require("express"),
  jwt = require("jsonwebtoken"),
  vm = require("node:vm"),
  fs = require("node:fs"),
  path = require("node:path"),
  { createRequire } = require("node:module"),
  { fixture } = require("./fixture.cjs");
async function servidor(t, opts) {
  const f = await fixture(t, opts),
    secret = "sales-tests-admin-secret-long-enough";
  const file = path.resolve(__dirname, "../../backend/middleware/authAdmin.js"),
    module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(file, "utf8"), {
    module,
    exports: module.exports,
    require: (name) =>
      name === "../models"
        ? {
            Admin: {
              findByPk: async (id) =>
                id === 1 || id === 2
                  ? { id, ativo: true, email: "admin" + id + "@teste.invalid" }
                  : null,
            },
          }
        : createRequire(file)(name),
    process: { env: { JWT_SECRET: secret } },
    console: { warn() {}, log() {}, error() {} },
  });
  const authAdmin = module.exports.authAdmin,
    app = express();
  app.use(
    "/api/admin/sales-ai",
    require("../../backend/salesAI/rotas").rotas({
      s: f.s,
      authAdmin,
      env: f.env,
    }),
  );
  const srv = app.listen(0, "127.0.0.1");
  await new Promise((r) => srv.once("listening", r));
  f.cleanup.push(
    () =>
      new Promise((r) => {
        srv.closeAllConnections();
        srv.close(r);
      }),
  );
  const origin = "http://127.0.0.1:" + srv.address().port;
  const token = (id = 1, use = "admin") =>
    jwt.sign(
      { id, email: "admin" + id + "@teste.invalid", token_use: use },
      secret,
    );
  const call = async (p, method = "GET", body, credential = token()) => {
    const r = await fetch(origin + "/api/admin/sales-ai/" + p, {
      method,
      headers: {
        ...(credential ? { Authorization: "Bearer " + credential } : {}),
        "Content-Type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: r.status, body: await r.json() };
  };
  return { ...f, origin, call, token };
}
module.exports = { servidor };
if (require.main === module) {
  test("rotas negam visitante, usuário de empresa, tutor e admin fora da lista", async (t) => {
    const f = await servidor(t);
    for (const credential of [
      "",
      f.token(1, "user"),
      f.token(1, "cliente"),
      f.token(2),
    ]) {
      const r = await f.call("estado", "GET", undefined, credential);
      assert.ok([401, 403].includes(r.status), JSON.stringify(r));
    }
    assert.equal((await f.call("estado")).status, 200);
  });
  test("CRM HTTP valida telefone, não envia na criação/importação e protege mídias privadas", async (t) => {
    const f = await servidor(t);
    assert.equal(
      (await f.call("leads", "POST", { nome: "x", telefone: "123" })).status,
      400,
    );
    const r = await f.call("leads", "POST", {
      nome: "Novo",
      telefone: "31988887777",
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.pausado, false);
    assert.equal(r.body.autorizacao, "autorizado");
    assert.equal(f.sent.length, 0);
    assert.equal(
      (
        await f.call("leads/" + r.body.id + "/enviar", "POST", {
          conteudos: [{ texto: "oi" }],
          confirmar: false,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await f.call("leads/" + r.body.id + "/enviar", "POST", {
          conteudos: [{ texto: "oi" }],
          confirmar: true,
        })
      ).status,
      202,
    );
    assert.equal(f.sent.length, 0);
    assert.equal((await f.call("midias/missing/arquivo")).status, 404);
    assert.equal(
      (await f.call("midias/missing/arquivo", "GET", undefined, "")).status,
      401,
    );
  });
  test("simulador não chama socket e teste Groq requer confirmação adicional", async (t) => {
    const f = await servidor(t);
    const r = await f.call("simulador", "POST", {
      conteudos: [{ texto: "Oi {{nome}}" }],
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.enviado, false);
    assert.equal(r.body.eventos[0].texto, "Oi Lead de teste");
    assert.equal(
      (await f.call("simulador", "POST", { testarIA: true })).status,
      400,
    );
    assert.equal(f.sent.length, 0);
  });
  test("histórico HTTP nunca entrega credenciais ou envelope Baileys", async (t) => {
    const f = await servidor(t),
      l = await f.lead();
    await f.s.receber({
      jid: l.telefone + "@s.whatsapp.net",
      id: "secret",
      texto: "Olá",
      data: f.now(),
      historico: true,
      raw: "ENVELOPE-SECRETO",
    });
    const c = await f.m.Conversation.findOne(),
      r = await f.call("conversas/" + c.id + "/mensagens");
    assert.equal(r.status, 200);
    assert.ok(!JSON.stringify(r.body).includes("ENVELOPE-SECRETO"));
    assert.equal(r.body[0].texto, "Olá");
  });
}
if (require.main === module)
  test("conectar responde 202 sem esperar socket, QR ou pareamento", async (t) => {
    let resolve,
      state = { status: "desconectado" };
    const f = await servidor(t, {
      waOptions: {
        state: () => state,
        conectar: async () => {
          state = { status: "conectando", etapa: "carregando_baileys" };
          await new Promise((r) => (resolve = r));
          return state;
        },
      },
    });
    const response = await f.call("whatsapp/conectar", "POST", {
      confirmar: true,
    });
    assert.equal(response.status, 202);
    assert.equal(response.body.status, "conectando");
    assert.equal(f.sent.length, 0);
    resolve();
  });
