const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  express = require("express");
test("módulo desativado não registra modelos, worker ou autenticação WhatsApp", async () => {
  let acessos = 0;
  const app = express(),
    db = new Proxy(
      {},
      {
        get() {
          acessos++;
          throw Error("Não acessar banco com Sales AI desativado");
        },
      },
    );
  const mod = require("../../backend/salesAI").instalar(app, {
    db,
    authAdmin: (q, p, n) => n(),
    env: { SALES_AI_ENABLED: "0" },
  });
  await mod.iniciar();
  await mod.parar();
  assert.equal(acessos, 0);
});
test("serviços comerciais não importam WhatsApp, filas ou modelos de empresas do ERP", () => {
  const dir = path.resolve(__dirname, "../../backend/salesAI");
  for (const file of fs.readdirSync(dir).filter((x) => x.endsWith(".js"))) {
    const s = fs.readFileSync(path.join(dir, file), "utf8");
    assert.doesNotMatch(
      s,
      /require\([^)]*(?:whatsappService|whatsappQueue|whatsappAuth|pethubIA|models\/Empresa)/,
      file,
    );
  }
});
test("migração cria somente tabelas Sales AI e não usa alterações destrutivas", async () => {
  const { Sequelize } = require("sequelize"),
    db = new Sequelize({
      dialect: "sqlite",
      storage: ":memory:",
      dialectModule: require("./sqlite.cjs"),
      logging: false,
    });
  try {
    await require("../../backend/salesAI/migracao").subir(db);
    const tables = await db.getQueryInterface().showAllTables();
    assert.equal(tables.length, 13);
    assert.ok(tables.every((t) => t.startsWith("sales_ai_")));
    await assert.rejects(
      () => require("../../backend/salesAI/migracao").descer(db),
      /confirma/,
    );
    assert.equal((await db.getQueryInterface().showAllTables()).length, 13);
  } finally {
    await db.close();
  }
});
