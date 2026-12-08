const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  cp = require("node:child_process");
const { xml, chave, ambiente } = require("./fixture.cjs");
function textoPDF(bytes) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pethub-danfe-"));
  try {
    const file = path.join(dir, "nota.pdf");
    fs.writeFileSync(file, bytes);
    return cp.execFileSync("pdftotext", ["-layout", file, "-"], {
      encoding: "utf8",
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
test("XML original completo persiste, seleção identifica entrada, DANFE usa snapshot e consultas não movimentam estoque", async (t) => {
  const f = await ambiente(t),
    bytes = xml(),
    r = await f.importar(bytes);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const id = r.data.id;
  const snapshot = JSON.stringify(
      await f.ERP.Produto.findAll({
        attributes: { exclude: ["imagemVersoes"] },
      }),
    ),
    financeiro = await f.ERP.Entrada.findByPk(id);
  assert.equal(financeiro.situacao, "pendente");
  assert.equal(financeiro.estoqueProcessado, false);
  const meta = await f.call("/" + id + "/documento");
  assert.equal(meta.data.disponivel, true);
  assert.equal(meta.data.danfeDisponivel, true);
  const raw = await f.call("/" + id + "/xml");
  assert.equal(raw.status, 200);
  assert.deepEqual(raw.bytes, bytes);
  assert.match(
    raw.headers.get("content-disposition"),
    new RegExp("NFe-" + chave() + "\\.xml"),
  );
  assert.match(raw.headers.get("cache-control"), /no-store/);
  const pdf = await f.call("/" + id + "/danfe");
  assert.equal(pdf.status, 200, JSON.stringify(pdf.data));
  assert.equal(pdf.bytes.subarray(0, 4).toString(), "%PDF");
  assert.match(pdf.headers.get("content-type"), /application\/pdf/);
  const text = textoPDF(pdf.bytes);
  for (const v of [
    "DANFE",
    "FORNECEDOR",
    "DESTINAT",
    "123456789",
    "135260000000001",
    "Produto de teste 1",
    "23099010",
    "5102",
    "102,00",
    "HOMOLOGA",
    "SEM VALOR FISCAL",
    "Página 1 de",
  ])
    assert.ok(text.includes(v), v);
  await f.ERP.Produto.update(
    { nome: "PRODUTO MODIFICADO DEPOIS", preco: 9999 },
    { where: { id: "produto-1" } },
  );
  assert.ok(
    !textoPDF((await f.call("/" + id + "/danfe")).bytes).includes(
      "PRODUTO MODIFICADO DEPOIS",
    ),
  );
  await f.ERP.Produto.update(
    { nome: "Produto exclusivo 1", preco: 19.9 },
    { where: { id: "produto-1" } },
  );
  const before = JSON.stringify(
    (await f.ERP.Entrada.findByPk(id)).get({ plain: true }),
  );
  await f.call("/" + id + "/xml");
  await f.call("/" + id + "/danfe");
  assert.equal(
    JSON.stringify((await f.ERP.Entrada.findByPk(id)).get({ plain: true })),
    before,
  );
  assert.equal(await f.ERP.HistoricoEstoque.count(), 0);
  assert.equal(await f.ERP.ContaReceber.count(), 0);
  const again = await f.importar(bytes);
  assert.equal(again.status, 200, JSON.stringify(again.data));
  assert.equal(again.data.saved.id, id);
  assert.equal(await f.ERP.Entrada.count(), 1);
  const second = await f.importar(xml({ numero: "124" }));
  assert.equal(second.status, 201);
  assert.notEqual(second.data.id, id);
  assert.deepEqual((await f.call("/" + id + "/xml")).bytes, bytes);
});
test("SaaS: IDs adulterados, XML e DANFE de outra empresa, sessão ausente e permissões são bloqueados", async (t) => {
  const f = await ambiente(t),
    r = await f.importar(xml()),
    id = r.data.id;
  for (const suffix of ["/xml", "/danfe", "/documento"])
    assert.equal((await f.call("/" + id + suffix, { empresa: 2 })).status, 404);
  assert.equal(
    (
      await f.call("/" + id + "/xml", {
        empresa: 2,
        method: "PUT",
        body: { xmlOriginalBase64: xml().toString("base64") },
      })
    ).status,
    404,
  );
  assert.equal(
    (await f.call("/" + id + "/xml", { empresa: null })).status,
    401,
  );
  await f.ERP.Usuario.update(
    { permissoes: ["cliente.novo"] },
    { where: { id: 1 } },
  );
  assert.equal((await f.call("/" + id + "/xml")).status, 403);
  assert.equal((await f.call("/" + id + "/danfe")).status, 403);
});
test("XMLs inválidos/XXE/oversize e protocolo/chave divergentes são rejeitados sem criar entrada ou fornecedor", async (t) => {
  const f = await ambiente(t);
  const cases = [
    Buffer.from("<NFe><quebrado>"),
    Buffer.from(
      '<!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><x>&e;</x>',
    ),
    Buffer.alloc(5 * 1024 * 1024 + 1, 65),
    Buffer.from(
      xml()
        .toString()
        .replace("chNFe>" + chave(), "chNFe>" + chave("999")),
    ),
    Buffer.from(xml().toString().replace("<nNF>123</nNF>", "<nNF>999</nNF>")),
  ];
  for (const b of cases) {
    const r = await f.importar(b);
    assert.ok([400, 413, 422].includes(r.status), JSON.stringify(r.data));
  }
  assert.equal(await f.ERP.Entrada.count(), 0);
  assert.equal(await f.ERP.Fornecedor.count(), 0);
  assert.equal(
    (
      await f.call("/generate-danfe", {
        method: "POST",
        body: { fornecedor: "Inventado" },
      })
    ).status,
    422,
  );
});
test("notas manuais e antigas sem XML mostram motivo; vinculação original não altera lançamento, estoque ou financeiro", async (t) => {
  const f = await ambiente(t),
    row = await f.ERP.Entrada.create({
      empresa_id: 1,
      fornecedor: "FORNECEDOR FICTÍCIO LTDA",
      numero: "123",
      serie: "1",
      chaveAcesso: chave(),
      valorTotal: 102,
      situacao: "concluido",
      itens: [],
    });
  await row.reload();
  const before = JSON.stringify(row.get({ plain: true }));
  const meta = (await f.call("/" + row.id + "/documento")).data;
  assert.equal(meta.disponivel, false);
  assert.equal(meta.podeVincular, true);
  assert.match(meta.mensagem, /XML original.*não está disponível/);
  assert.equal((await f.call("/" + row.id + "/xml")).status, 404);
  assert.equal((await f.call("/" + row.id + "/danfe")).status, 404);
  assert.equal(
    (
      await f.call("/" + row.id + "/xml", {
        method: "PUT",
        body: { xmlOriginalBase64: xml({ numero: "999" }).toString("base64") },
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await f.call("/" + row.id + "/xml", {
        method: "PUT",
        body: { xmlOriginalBase64: xml().toString("base64") },
      })
    ).status,
    200,
  );
  assert.deepEqual((await f.call("/" + row.id + "/xml")).bytes, xml());
  await row.reload();
  assert.equal(JSON.stringify(row.get({ plain: true })), before);
  assert.equal(await f.ERP.HistoricoEstoque.count(), 0);
  const manual = await f.ERP.Entrada.create({
    empresa_id: 1,
    numero: "M-123",
    itens: [],
    situacao: "pendente",
  });
  const m = (await f.call("/" + manual.id + "/documento")).data;
  assert.equal(m.disponivel, false);
  assert.equal(m.podeVincular, false);
  assert.equal(
    (
      await f.call("/" + manual.id + "/xml", {
        method: "PUT",
        body: { xmlOriginalBase64: xml().toString("base64") },
      })
    ).status,
    409,
  );
});
test("múltiplas páginas e informação adicional longa não cortam produtos nem repetem contagem", async (t) => {
  const f = await ambiente(t),
    r = await f.importar(
      xml({
        itens: 130,
        descricao:
          "Descrição extensa de ração para cães com diferentes nutrientes e instruções de conservação",
        extra: "Informações adicionais importantes. ".repeat(180),
      }),
    );
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const pdf = await f.call("/" + r.data.id + "/danfe");
  assert.equal(pdf.status, 200, JSON.stringify(pdf.data));
  const text = textoPDF(pdf.bytes);
  assert.match(text, /130/);
  assert.ok(text.includes("Informações adicionais importantes."));
  assert.ok((text.match(/Página \d+ de/g) || []).length > 2);
  assert.ok(!text.includes("DANFE (Simplificado)"));
});
test("nota sem protocolo é marcada sem autorização; modalidade não suportada mantém download XML", async (t) => {
  const f = await ambiente(t),
    r = await f.importar(xml({ protocolo: false }));
  assert.equal(r.status, 201);
  const pdf = await f.call("/" + r.data.id + "/danfe");
  assert.match(textoPDF(pdf.bytes), /SEM PROTOCOLO/);
  const unsupported = Buffer.from(
    xml({ numero: "125" })
      .toString()
      .replaceAll('versao="4.00"', 'versao="2.00"'),
  );
  const other = await f.importar(unsupported);
  assert.equal(other.status, 201);
  assert.deepEqual(
    (await f.call("/" + other.data.id + "/xml")).bytes,
    unsupported,
  );
  assert.equal((await f.call("/" + other.data.id + "/danfe")).status, 422);
});
test("XML legado na própria linha é recuperado sem escrever e não é confundido com tabela global", async (t) => {
  const f = await ambiente(t),
    { DataTypes } = require("sequelize");
  await f.db
    .getQueryInterface()
    .addColumn(f.ERP.Entrada.getTableName(), "xmlContent", {
      type: DataTypes.TEXT,
    });
  const row = await f.ERP.Entrada.create({
    empresa_id: 1,
    numero: "123",
    serie: "1",
    chaveAcesso: chave(),
    valorTotal: 102,
    itens: [],
  });
  await f.db.query(
    "UPDATE entradas_mercadoria SET xmlContent=:xml WHERE id=:id AND empresa_id=1",
    { replacements: { id: row.id, xml: xml().toString("utf8") } },
  );
  assert.deepEqual((await f.call("/" + row.id + "/xml")).bytes, xml());
  assert.equal((await f.call("/" + row.id + "/danfe")).status, 200);
  assert.equal(
    (await f.call("/" + row.id + "/xml", { empresa: 2 })).status,
    404,
  );
  const Doc = f.db.models.EntradaDocumentoFiscal;
  assert.equal(await Doc.count(), 0);
});
test("persistência sobrevive fechamento e nova conexão do servidor de teste com banco em arquivo", async () => {
  const { Sequelize } = require("sequelize"),
    vm = require("node:vm"),
    { createRequire } = require("node:module");
  const dir = fs.mkdtempSync(
      path.join(os.tmpdir(), "pethub-xml-persistencia-"),
    ),
    file = path.join(dir, "banco.sqlite");
  function conexao() {
    const db = new Sequelize({
      dialect: "sqlite",
      storage: file,
      logging: false,
      dialectModule: {
        ...require("../helpers/sqlite-caixa"),
        Database: class extends require("../helpers/sqlite-caixa").Database {
          constructor(filename, mode, done) {
            super(":memory:", mode, done);
            this.db.close();
            this.db = new (require("node:sqlite").DatabaseSync)(filename);
          }
        },
      },
    });
    const srcFile = path.resolve(__dirname, "../../backend/models/Entrada.js"),
      module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(srcFile, "utf8"), {
      module,
      exports: module.exports,
      require: (n) =>
        n === "./Cliente" ? { sequelize: db } : createRequire(srcFile)(n),
    });
    return { db, Entrada: module.exports };
  }
  let current = conexao();
  try {
    await current.db.sync();
    const row = await current.Entrada.create({
      empresa_id: 7,
      numero: "123",
      serie: "1",
      chaveAcesso: chave(),
      valorTotal: 102,
      itens: [],
    });
    let s = require("../../backend/services/entradaFiscal").criar({
      Entrada: current.Entrada,
    });
    await s.preparar();
    await s.gravar(
      7,
      row.id,
      await require("../../backend/services/entradaFiscal").analisar(xml()),
    );
    const id = row.id;
    await current.db.close();
    current = conexao();
    s = require("../../backend/services/entradaFiscal").criar({
      Entrada: current.Entrada,
    });
    const after = await s.original(7, id);
    assert.deepEqual(after.n.bytes, xml());
    assert.equal(after.n.chave, chave());
    await assert.rejects(
      () => s.original(8, id),
      /não encontrada nesta empresa/,
    );
  } finally {
    await current.db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test("código de barras CODE-128C inclui Start C, chave completa, módulo 103 e Stop", () => {
  const { simbolos } = require("../../backend/services/entradaFiscal/danfe"),
    k = chave(),
    codes = simbolos(k);
  assert.equal(codes[0], 105);
  assert.equal(codes.at(-1), 106);
  assert.equal(
    codes
      .slice(1, -2)
      .map((n) => String(n).padStart(2, "0"))
      .join(""),
    k,
  );
  const expected = JSON.parse(
    cp.execFileSync(
      "python",
      [
        "-c",
        "import json;from reportlab.graphics.barcode.code128 import Code128;b=Code128('" +
          k +
          "');b.validate();print(json.dumps(b.encode()))",
      ],
      { encoding: "utf8" },
    ),
  );
  assert.deepEqual(codes, expected);
});

test("falha ao persistir XML reverte entrada e fornecedor na mesma transação", async (t) => {
  const f = await ambiente(t),
    Doc = f.db.models.EntradaDocumentoFiscal;
  Doc.addHook("beforeCreate", "falhar", () => {
    throw Error("Falha simulada de armazenamento");
  });
  const r = await f.importar(xml());
  assert.equal(r.status, 500);
  assert.equal(await f.ERP.Entrada.count(), 0);
  assert.equal(await f.ERP.Fornecedor.count(), 0);
  assert.equal(await Doc.count(), 0);
  assert.equal(await f.ERP.HistoricoEstoque.count(), 0);
  Doc.removeHook("beforeCreate", "falhar");
  assert.equal((await f.importar(xml())).status, 201);
});
test("codificação ISO-8859-1 e UTF-16 preserva bytes; arquivo divergente não substitui original", async (t) => {
  const f = await ambiente(t);
  for (const [numero, encoding, nodeEncoding] of [
    ["126", "ISO-8859-1", "latin1"],
    ["127", "UTF-16", "utf16le"],
  ]) {
    const source = xml({ numero, encoding })
      .toString()
      .replace(/^\ufeff/, "");
    const bytes =
      nodeEncoding === "utf16le"
        ? Buffer.concat([
            Buffer.from([255, 254]),
            Buffer.from(source, nodeEncoding),
          ])
        : Buffer.from(source, nodeEncoding);
    const r = await f.importar(bytes);
    assert.equal(r.status, 201, JSON.stringify(r.data));
    assert.deepEqual((await f.call("/" + r.data.id + "/xml")).bytes, bytes);
    assert.equal((await f.call("/" + r.data.id + "/danfe")).status, 200);
    const other = Buffer.concat([
      bytes,
      Buffer.from(nodeEncoding === "utf16le" ? " \0" : " "),
    ]);
    assert.equal(
      (
        await f.call("/" + r.data.id + "/xml", {
          method: "PUT",
          body: { xmlOriginalBase64: other.toString("base64") },
        })
      ).status,
      409,
    );
    assert.deepEqual((await f.call("/" + r.data.id + "/xml")).bytes, bytes);
  }
});

test("fornecedor já cadastrado com CNPJ formatado é reaproveitado somente dentro da empresa", async (t) => {
  const f = await ambiente(t);
  await f.ERP.Fornecedor.create({
    empresa_id: 1,
    nome: "Nome comercial já cadastrado",
    cnpj: "12.345.678/0001-95",
  });
  await f.ERP.Fornecedor.create({
    empresa_id: 2,
    nome: "Outra empresa",
    cnpj: "12.345.678/0001-95",
  });
  assert.equal((await f.importar(xml())).status, 201);
  assert.equal(await f.ERP.Fornecedor.count({ where: { empresa_id: 1 } }), 1);
  assert.equal(await f.ERP.Fornecedor.count({ where: { empresa_id: 2 } }), 1);
});

test("regressão: rascunho, finalização e exclusão preservam entrada, custo e estorno do estoque", async (t) => {
  const f = await ambiente(t);
  const before = Number(
    (await f.ERP.Produto.findByPk("produto-1")).estoqueAtual,
  );
  const r = await f.call("/manual", {
    method: "POST",
    body: {
      numero: "M-regressao",
      situacao: "pendente",
      itens: [
        {
          produtoId: "produto-1",
          quantidade: 2,
          fator: 3,
          unitario: 30,
          entEstoque: 6,
        },
      ],
    },
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const id = r.data.id;
  assert.equal(
    Number((await f.ERP.Produto.findByPk("produto-1")).estoqueAtual),
    before,
  );
  const done = await f.call("/manual/" + id, {
    method: "PUT",
    body: { situacao: "concluido" },
  });
  assert.equal(done.status, 200, JSON.stringify(done.data));
  const product = await f.ERP.Produto.findByPk("produto-1");
  assert.equal(Number(product.estoqueAtual), before + 6);
  assert.equal(Number(product.custoBase), 10);
  assert.equal(
    (await f.call("/manual/" + id, { method: "DELETE", empresa: 2 })).status,
    404,
  );
  assert.equal(
    (await f.call("/manual/" + id, { method: "DELETE" })).status,
    200,
  );
  assert.equal(await f.ERP.Entrada.findByPk(id), null);
  assert.equal(
    Number((await f.ERP.Produto.findByPk("produto-1")).estoqueAtual),
    before,
  );
});
