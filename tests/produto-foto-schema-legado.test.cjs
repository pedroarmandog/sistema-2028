"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  sharp = require("sharp");
const { fixture } = require("./multiempresa/fixture.cjs"),
  { criarServico } = require("../backend/services/produtoImagens"),
  { consultarItens } = require("../backend/services/consultaItensCompativel");
async function setup(t, { legado = true } = {}) {
  const f = await fixture(t, { sessoesReais: true });
  const api = f.api;
  f.api = (emp, path, options) =>
    typeof options === "object"
      ? api(emp, path, options.method, options.body)
      : api(emp, path, options);
  const objetos = new Map(),
    store = {
      async gravar(k, bytes) {
        objetos.set(k, Buffer.from(bytes));
      },
      async ler(k) {
        const b = objetos.get(k);
        if (!b) throw Error("Objeto ausente");
        return b;
      },
    };
  const media = require("../backend/services/midias").criarServico({
    db: f.db,
    store,
  });
  const service = criarServico({ Produto: f.ERP.Produto, midias: media });
  f.load("backend/services/produtoImagens.js").instancia = () => service;
  if (legado)
    await f.db
      .getQueryInterface()
      .removeColumn(f.ERP.Produto.getTableName(), "imagemVersoes");
  const bytes = await sharp({
    create: { width: 480, height: 360, channels: 3, background: "#2266aa" },
  })
    .png()
    .toBuffer();
  return {
    ...f,
    media,
    service,
    store,
    objetos,
    bytes,
    foto: "data:image/png;base64," + bytes.toString("base64"),
  };
}
const save = (f, emp, id, body) =>
  f.api(emp, "/api/itens/" + id, { method: "PUT", body });
test("PUT e POST com imagem funcionam sem imagemVersoes; leitura e miniatura permanecem após nova instância", async (t) => {
  const f = await setup(t);
  const update = await save(f, 1, "produto-1", { imagem: f.foto });
  assert.equal(update.status, 200, JSON.stringify(update.body));
  assert.match(update.body.imagem, /^\/uploads\/produtos\//);
  assert(!Object.hasOwn(update.body, "imagemVersoes"));
  const list = await f.api(1, "/api/itens");
  assert.equal(list.status, 200);
  const saved = list.body.find((r) => r.id === "produto-1");
  assert.equal(saved.imagem, update.body.imagem);
  const instance = criarServico({
    Produto: f.ERP.Produto,
    midias: require("../backend/services/midias").criarServico({
      db: f.db,
      store: f.store,
    }),
  });
  const thumb = await instance.imagem(1, "produto-1");
  assert.equal((await sharp(thumb.bytes).metadata()).width, 160);
  const created = await f.api(1, "/api/itens", {
    method: "POST",
    body: {
      id: "produto-foto-novo",
      nome: "Kit caixa teste",
      imagem: f.foto,
      custoBase: 0,
      preco: 29,
      estoqueAtual: 1,
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.match(created.body.imagem, /^\/uploads\/produtos\//);
  assert.equal(
    (await f.api(1, "/api/itens/produto-foto-novo")).body.imagem,
    created.body.imagem,
  );
  const repeated = await f.api(1, "/api/itens", {
    method: "POST",
    body: { nome: "Kit caixa teste", imagem: f.foto },
  });
  assert.equal(repeated.status, 200);
  assert.equal(repeated.body.id, "produto-foto-novo");
  const reused = await f.service.preparar(1, created.body.imagem);
  assert(reused.imagem);
});
test("Três empresas: imagem de produto estrangeiro não pode ser modificada ou lida, e arquivos não são misturados", async (t) => {
  const f = await setup(t);
  for (const emp of [1, 2, 3]) {
    const r = await save(f, emp, "produto-" + emp, { imagem: f.foto });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  for (const emp of [2, 3]) {
    assert.equal(
      (await save(f, emp, "produto-1", { imagem: f.foto })).status,
      404,
    );
    assert.equal((await f.api(emp, "/api/itens/produto-1/imagem")).status, 404);
    await assert.rejects(
      f.service.imagem(emp, "produto-1"),
      (e) => e.status === 404,
    );
  }
  const paths = [];
  for (const emp of [1, 2, 3]) {
    const p = await consultarItens(f.ERP.Produto, "findOne", {
      where: { id: "produto-" + emp, empresa_id: emp },
    });
    paths.push(p.imagem);
    assert.equal((await f.media.buscar(emp, p.imagem)).empresa_id, emp);
  }
  assert.equal(new Set(paths).size, 3);
  assert(
    [...f.objetos.keys()].every((k) =>
      /^empresas\/[123]\/produtos\/privado\//.test(k),
    ),
  );
  assert.equal((await f.api(null, "/api/itens/produto-1/imagem")).status, 401);
});
test("Preparação adiciona somente a coluna opcional, é idempotente e passa a persistir variantes sem reiniciar", async (t) => {
  const f = await setup(t);
  await save(f, 1, "produto-1", { imagem: f.foto });
  const before = await f.db
    .getQueryInterface()
    .describeTable(f.ERP.Produto.getTableName());
  const { preparar } = require("../backend/scripts/preparar-imagens-produtos");
  assert.equal((await preparar(f.ERP.Produto)).criada, true);
  assert.equal((await preparar(f.ERP.Produto)).criada, false);
  const after = await f.db
    .getQueryInterface()
    .describeTable(f.ERP.Produto.getTableName());
  assert.deepEqual(
    Object.keys(after).filter((k) => !Object.hasOwn(before, k)),
    ["imagemVersoes"],
  );
  const photo = await f.service.imagem(1, "produto-1");
  assert.equal((await sharp(photo.bytes).metadata()).format, "webp");
  const p = await f.ERP.Produto.findByPk("produto-1");
  assert.equal(p.imagemVersoes.versao, 1);
  assert.equal(p.empresa_id, 1);
  assert.equal(p.nome, "Produto exclusivo 1");
});
test("Falha do armazenamento preserva a imagem anterior e nunca é tratada como salvamento bem-sucedido", async (t) => {
  const f = await setup(t);
  await save(f, 1, "produto-1", { imagem: f.foto });
  const before = (await f.api(1, "/api/itens/produto-1")).body.imagem;
  f.store.gravar = async () => {
    throw Object.assign(Error("Armazenamento indisponível"), { status: 503 });
  };
  const fail = await save(f, 1, "produto-1", { imagem: f.foto });
  assert.equal(fail.status, 503);
  assert.equal((await f.api(1, "/api/itens/produto-1")).body.imagem, before);
});
test("Importação com foto no schema legado e remoção explícita da foto respeitam o cadastro", async (t) => {
  const f = await setup(t);
  const imported = await f.api(1, "/api/itens/import", {
    method: "POST",
    body: [{ id: "importado-foto", nome: "Foto importada", imagem: f.foto }],
  });
  assert.equal(imported.status, 200, JSON.stringify(imported.body));
  assert.equal(imported.body.imported, 1, JSON.stringify(imported.body));
  const p = (await f.api(1, "/api/itens/importado-foto")).body;
  assert(p.imagem);
  const remove = await save(f, 1, "importado-foto", { imagem: null });
  assert.equal(remove.status, 200);
  assert.equal(remove.body.imagem, null);
});
test("Compatibilidade não esconde falhas de schema em outras colunas e não ignora indisponibilidade do banco", async () => {
  const {
    camposGravacao,
  } = require("../backend/services/gravacaoItensCompativel");
  const err = Error("Banco indisponível");
  const M = {
    getTableName: () => "itens",
    sequelize: {
      getQueryInterface: () => ({
        describeTable: async () => {
          throw err;
        },
      }),
    },
  };
  await assert.rejects(
    camposGravacao(M, { imagemVersoes: {} }),
    (e) => e === err,
  );
  const n = { imagem: "foto", nome: "x" };
  assert.equal(await camposGravacao(M, n), n);
});

test("Schema preparado mantém variantes, custo zero, preço e estoque na edição de foto", async (t) => {
  const f = await setup(t, { legado: false });
  const r = await save(f, 1, "produto-1", {
    imagem: f.foto,
    custoBase: 0,
    preco: 29,
    estoqueAtual: 1,
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.imagemVersoes.versao, 1);
  const p = await f.ERP.Produto.findByPk("produto-1");
  assert.equal(p.imagemVersoes.origem, p.imagem);
  assert.equal(Number(p.custoBase), 0);
  assert.equal(Number(p.preco), 29);
  assert.equal(Number(p.estoqueAtual), 1);
  const same = await save(f, 1, "produto-1", {
    nome: "Kit caixa de areia teste",
  });
  assert.equal(same.status, 200);
  assert.equal(same.body.imagem, p.imagem);
  assert.equal(same.body.imagemVersoes.sha256, p.imagemVersoes.sha256);
});
test("Preparação recusa ausência do identificador da empresa sem alterar estrutura ou atribuir proprietários", async () => {
  let chamadas = 0;
  const M = {
    getTableName: () => "itens",
    sequelize: {
      getQueryInterface: () => ({
        describeTable: async () => ({ imagem: {} }),
        addColumn: async () => {
          chamadas++;
        },
      }),
    },
  };
  await assert.rejects(
    require("../backend/scripts/preparar-imagens-produtos").preparar(M),
    /empresa_id/,
  );
  assert.equal(chamadas, 0);
});
