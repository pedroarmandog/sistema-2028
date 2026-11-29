"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  zlib = require("node:zlib"),
  crypto = require("node:crypto"),
  { once } = require("node:events"),
  { pipeline } = require("node:stream/promises"),
  { QueryTypes, Transaction } = require("sequelize");
async function criar(db, tabelas, destino) {
  const arquivo = path.resolve(destino),
    parcial = arquivo + ".partial",
    manifesto = arquivo + ".json";
  if (
    fs.existsSync(arquivo) ||
    fs.existsSync(parcial) ||
    fs.existsSync(manifesto)
  )
    throw Error("Destino de backup já existe. Não será sobrescrito.");
  for (const pasta of ["frontend", "logos"]) {
    const publica = path.resolve(__dirname, "../../", pasta);
    if (arquivo === publica || arquivo.startsWith(publica + path.sep))
      throw Error("Backup privado não pode ficar em pasta pública do sistema.");
  }
  fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 });
  const output = fs.createWriteStream(parcial, { flags: "wx", mode: 0o600 }),
    zip = zlib.createGzip(),
    digest = crypto.createHash("sha256"),
    resumo = [];
  let erro;
  const finished = pipeline(zip, output).catch((e) => {
    erro = e;
  });
  async function write(value) {
    if (erro) throw erro;
    const linha =
      JSON.stringify(value, (_, v) =>
        typeof v === "bigint" ? v.toString() : v,
      ) + "\n";
    digest.update(linha);
    if (!zip.write(linha)) await once(zip, "drain");
    if (erro) throw erro;
  }
  try {
    await db.transaction(
      { isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ },
      async (transaction) => {
        await write({
          formato: "pethub-preparacao-ecommerce-v1",
          criadoEm: new Date().toISOString(),
        });
        const qi = db.getQueryInterface(),
          g = qi.queryGenerator;
        for (const table of [...new Set(tabelas)]) {
          const schema = await qi.describeTable(table, {
            transaction,
            logging: false,
          });
          await write({ tabela: table, estrutura: schema });
          const pks = Object.entries(schema)
              .filter(([, v]) => v.primaryKey)
              .map(([k]) => k),
            pk = pks.length === 1 ? pks[0] : null;
          let ultima = null,
            offset = 0,
            total = 0;
          for (;;) {
            const where =
              pk && ultima != null
                ? " WHERE " + g.quoteIdentifier(pk) + " > :ultima"
                : "";
            const order = pk ? " ORDER BY " + g.quoteIdentifier(pk) : "";
            const rows = await db.query(
              "SELECT * FROM " +
                g.quoteTable(table) +
                where +
                order +
                " LIMIT 500" +
                (!pk ? " OFFSET :offset" : ""),
              {
                replacements: { ultima, offset },
                transaction,
                logging: false,
                type: QueryTypes.SELECT,
              },
            );
            for (const row of rows)
              await write({ tabela: table, registro: row });
            total += rows.length;
            if (rows.length < 500) break;
            if (pk) {
              const novo = rows.at(-1)[pk];
              if (String(novo) === String(ultima))
                throw Error("Backup sem avanço de paginação.");
              ultima = novo;
            } else offset += 500;
          }
          resumo.push({ tabela: table, registros: total });
        }
      },
    );
    zip.end();
    await finished;
    if (erro) throw erro;
    const hash = digest.digest("hex"),
      verificar = crypto.createHash("sha256");
    for await (const chunk of fs
      .createReadStream(parcial)
      .pipe(zlib.createGunzip()))
      verificar.update(chunk);
    if (hash !== verificar.digest("hex"))
      throw Error("Backup não passou na conferência de integridade.");
    const info = {
      arquivo,
      sha256Conteudo: hash,
      tabelas: resumo,
      criadoEm: new Date().toISOString(),
    };
    fs.writeFileSync(manifesto, JSON.stringify(info, null, 2), {
      flag: "wx",
      mode: 0o600,
    });
    fs.renameSync(parcial, arquivo);
    return { ...info, manifesto };
  } catch (e) {
    zip.destroy();
    await finished;
    throw e;
  }
}
async function criarPadrao(db, tabelas, dir) {
  const base =
    dir ||
    process.env.PETHUB_BACKUP_DIR ||
    path.resolve(process.cwd(), "backups-ecommerce");
  return criar(
    db,
    tabelas,
    path.join(
      base,
      "preparacao-" +
        new Date().toISOString().replace(/[:.]/g, "-") +
        "-" +
        crypto.randomUUID() +
        ".ndjson.gz",
    ),
  );
}
module.exports = { criar, criarPadrao };
