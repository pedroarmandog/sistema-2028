"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  express = require("express");
test("bootstrap é inerte no ERP e sem CONNECT_ORIGIN falha só no novo módulo; consentimento não pode ser enquadrado", async (t) => {
  const original = process.env.CONNECT_ORIGIN;
  delete process.env.CONNECT_ORIGIN;
  t.after(() => {
    if (original !== undefined) process.env.CONNECT_ORIGIN = original;
    else delete process.env.CONNECT_ORIGIN;
  });
  const app = express();
  const module = require("../../backend/connect").instalar(app, {
    ERP: {},
    authUser() {},
    authAdmin() {},
  });
  app.get("/erp", (_, res) => res.json({ ok: true }));
  app.get("/integracoes/autorizar.html", (_, res) => res.send("Consentimento"));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  t.after(
    () =>
      new Promise((r) => {
        server.closeAllConnections();
        server.close(r);
      }),
  );
  const base = "http://127.0.0.1:" + server.address().port;
  assert.equal((await fetch(base + "/erp")).status, 200);
  assert.equal(module.obter(), undefined);
  assert.equal((await fetch(base + "/mcp")).status, 503);
  assert.equal(module.obter(), undefined);
  const c = await fetch(base + "/integracoes/autorizar.html");
  assert.equal(c.headers.get("x-frame-options"), "DENY");
  assert.match(
    c.headers.get("content-security-policy"),
    /frame-ancestors 'none'/,
  );
});
test("projeções MySQL/TiDB usam limite de execução local e quoting seguro, sem SET na conexão compartilhada", async () => {
  const { Sequelize } = require("sequelize"),
    db = new Sequelize("db", "test", "test", {
      dialect: "mysql",
      dialectModule: {},
      logging: false,
    }),
    queries = [];
  db.getQueryInterface().describeTable = async () => ({
    id: { type: "INT" },
    nome: { type: "VARCHAR(100)" },
    empresa_id: { type: "INT" },
    ativo: { type: "TINYINT" },
  });
  db.query = async (sql) => {
    queries.push(sql);
    return [];
  };
  const service = require("../../backend/connect/consultas").criar(db);
  await service.consultar(
    { empresa: 7, scopes: ["clientes"] },
    { conjunto: "clientes", busca: "'; DROP TABLE usuarios --" },
  );
  assert.match(queries[0], /^SELECT \/\*\+ MAX_EXECUTION_TIME\(3000\) \*\//);
  assert.match(queries[0], /`empresa_id` = 7/);
  assert.match(queries[0], /LIMIT 0, 26/);
  assert(!queries.some((x) => /^SET /i.test(x)));
  await db.close();
});
