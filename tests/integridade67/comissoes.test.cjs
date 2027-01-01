"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  fsp = require("node:fs/promises"),
  os = require("node:os"),
  path = require("node:path"),
  vm = require("node:vm"),
  { execFileSync } = require("node:child_process"),
  { fixture } = require("./fixture.cjs");
const periodo = { dataInicio: "01/01/2027", dataFim: "01/01/2027" };
async function cadastro(f) {
  const perfil = await f.m.PerfilComissao.create({
    empresa_id: 1,
    perfilVendedor: "PRODUTOS",
    tipo: "produto",
  });
  const vendedor = await f.m.PerfilComissao.create({
    empresa_id: 1,
    perfilVendedor: "PRODUTO",
    tipo: "vendedor",
  });
  const pessoas = [];
  for (const [id, nome] of [
    [10, "Gustavo"],
    [20, "Mariana"],
    [30, "Carlos"],
  ])
    pessoas.push(
      await f.m.Profissional.create({
        id,
        nome,
        codigo: "P" + id,
        empresa_id: 1,
        perfilComissao: vendedor.id,
      }),
    );
  await f.m.Comissao.create({
    empresa_id: 1,
    perfilProduto: "PRODUTOS",
    perfilVendedor: "PRODUTO",
    percentual: 5,
  });
  const p = await f.product("p", 1, {
    perfilComissao: "PRODUTOS",
    preco: 115.5,
  });
  return { perfil, pessoas, p };
}
async function venda(f, p, profissionalId) {
  return f.stock.gravarVenda(
    {
      status: "pago",
      data: new Date("2027-01-01T15:00:00Z"),
      profissionalId,
      itens: [{ produto: { id: p.id }, quantidade: 1, valorUnitario: 115.5 }],
    },
    1,
  );
}
test("perfil vendedor é regra: nomes reais vêm do vínculo profissional.perfilComissao, não do rótulo PRODUTO", async (t) => {
  const f = await fixture(t);
  await cadastro(f);
  const r = await f.call("/api/comissoes/por-perfil?perfil=PRODUTOS");
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.map((x) => x.profissionalNome).sort(), [
    "Carlos",
    "Gustavo",
    "Mariana",
  ]);
  assert.ok(r.body.every((x) => x.profissionalId && x.percentual === 5));
});
test("vínculos por ID permitem 5%, 3% e 4%; venda só credita seu responsável, com valores independentes", async (t) => {
  const f = await fixture(t),
    { perfil, p, pessoas } = await cadastro(f);
  const regras = pessoas.map((p, i) => ({
    profissionalId: p.id,
    percentual: [5, 3, 4][i],
  }));
  const cfg = await f.call(
    `/api/comissoes/perfil/${perfil.id}/profissionais`,
    "PUT",
    { regras },
  );
  assert.equal(cfg.status, 200, JSON.stringify(cfg.body));
  for (const pessoa of pessoas) await venda(f, p, pessoa.id);
  const r = await f.call("/api/relatorios/comissao", "POST", periodo);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.linhas.length, 3);
  assert.equal(r.body.pendencias.length, 0);
  const mapa = Object.fromEntries(
    r.body.linhas.map((l) => [l.profissionalId, l]),
  );
  assert.equal(mapa[10].valorComissao, 5.78);
  assert.equal(mapa[20].valorComissao, 3.47);
  assert.equal(mapa[30].valorComissao, 4.62);
  assert.equal(r.body.totais.totalComissoes, 13.87);
});
test("alterar perfil do produto e percentuais posteriores não reescreve a comissão histórica", async (t) => {
  const f = await fixture(t),
    { perfil, p } = await cadastro(f);
  await f.c.vincular(1, perfil.id, [{ profissionalId: 10, percentual: 5 }]);
  const v = await venda(f, p, 10);
  await f.c.vincular(1, perfil.id, [{ profissionalId: 10, percentual: 99 }]);
  await f.call("/api/itens/p", "PUT", {
    perfilComissao: "NOVO",
    estoqueAtual: 0,
  });
  const r = await f.c.relatorio(1, periodo);
  assert.equal(r.linhas[0].percentualComissao, 5);
  assert.equal(r.linhas[0].valorComissao, 5.78);
  assert.equal(Number((await p.reload()).estoqueAtual), 49);
  assert.equal((await v.reload()).itens[0].comissaoSnapshot.percentual, 5);
});
test("duas pessoas de nome igual são agrupadas por IDs distintos; troca de nome não transfere crédito", async (t) => {
  const f = await fixture(t),
    { perfil, p, pessoas } = await cadastro(f);
  await pessoas[1].update({ nome: "Gustavo" });
  await f.c.vincular(1, perfil.id, [
    { profissionalId: 10, percentual: 5 },
    { profissionalId: 20, percentual: 3 },
  ]);
  await venda(f, p, 10);
  await venda(f, p, 20);
  const r = await f.c.relatorio(1, periodo);
  assert.equal(r.linhas.length, 2);
  assert.equal(new Set(r.linhas.map((l) => l.profissionalId)).size, 2);
  assert.equal(r.totais.totalComissoes, 9.25);
});
test("histórico sem responsável ou taxa registrada vira pendência; consulta e recalcular não alteram venda", async (t) => {
  const f = await fixture(t),
    { p } = await cadastro(f);
  const v = await f.m.Venda.create({
    empresa_id: 1,
    status: "pago",
    profissional: "PRODUTO",
    data: new Date("2027-01-01T15:00:00Z"),
    itens: [
      {
        produto: { id: p.id, nome: p.nome, perfilComissao: "PRODUTOS" },
        quantidade: 1,
        valorUnitario: 115.5,
      },
    ],
  });
  const antes = JSON.stringify(v.itens);
  const r = await f.c.relatorio(1, periodo);
  assert.equal(r.linhas.length, 0);
  assert.equal(r.pendencias.length, 1);
  assert.equal(
    (
      await f.call("/api/relatorios/comissao/recalcular", "POST", {
        inicio: "2027-01-01",
        fim: "2027-01-01",
      })
    ).status,
    409,
  );
  assert.equal(JSON.stringify((await v.reload()).itens), antes);
});
test("sem responsável selecionado não distribuir a mesma venda a todos os membros", async (t) => {
  const f = await fixture(t),
    { p } = await cadastro(f);
  await venda(f, p, undefined);
  const r = await f.c.relatorio(1, periodo);
  assert.equal(r.linhas.length, 0);
  assert.equal(r.pendencias.length, 1);
});
test("vínculos, cálculo e relatório isolam empresas e rejeitam profissional estrangeiro", async (t) => {
  const f = await fixture(t),
    { perfil, p } = await cadastro(f);
  const outro = await f.m.Profissional.create({
    id: 99,
    nome: "Outro",
    codigo: "OUT",
    empresa_id: 2,
  });
  assert.equal(
    (
      await f.call(`/api/comissoes/perfil/${perfil.id}/profissionais`, "PUT", {
        regras: [{ profissionalId: 99, percentual: 5 }],
      })
    ).status,
    404,
  );
  await assert.rejects(venda(f, p, outro.id));
  assert.equal(Number((await p.reload()).estoqueAtual), 50);
  await venda(f, p, 10);
  const r = await f.call("/api/relatorios/comissao", "POST", periodo, 2);
  assert.equal(r.body.linhas.length, 0);
  assert.equal(
    (
      await f.call(
        "/api/comissoes/por-perfil?perfil=PRODUTOS",
        "GET",
        undefined,
        2,
      )
    ).body.length,
    0,
  );
});
test("PDF real usa consulta do servidor, nomes/IDs corretos e não aceita dados falsos do navegador", async (t) => {
  const f = await fixture(t),
    { p } = await cadastro(f);
  await venda(f, p, 10);
  const r = await f.call("/api/relatorios/comissao/pdf", "POST", {
    filtros: periodo,
    linhas: [
      { profissional: "FALSO", profissionalId: 999, valorComissao: 9999 },
    ],
    totais: { totalComissoes: 9999 },
  });
  assert.equal(
    r.status,
    200,
    Buffer.isBuffer(r.body)
      ? r.body.toString().slice(0, 30)
      : JSON.stringify(r.body),
  );
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "comissao67-"));
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, "relatorio.pdf");
  await fsp.writeFile(file, r.body);
  const texto = execFileSync("pdftotext", ["-layout", file, "-"], {
    encoding: "utf8",
  });
  assert.match(texto, /Gustavo.*ID 10/);
  assert.match(texto, /5,78/);
  assert.doesNotMatch(texto, /FALSO/);
});
test("exportação XLS efetiva separa homônimos pelo ID e registra pendências em aba própria", async (t) => {
  const f = await fixture(t),
    { perfil, p, pessoas } = await cadastro(f);
  await pessoas[1].update({ nome: "Gustavo" });
  await f.c.vincular(1, perfil.id, [
    { profissionalId: 10, percentual: 5 },
    { profissionalId: 20, percentual: 3 },
  ]);
  await venda(f, p, 10);
  await venda(f, p, 20);
  const dados = await f.c.relatorio(1, periodo);
  dados.pendencias = [
    { vendaId: 123, motivo: "responsavel_historico_nao_identificado" },
  ];
  const source = fs.readFileSync(
      path.join(__dirname, "../../frontend/atendimento/relatorios/comissao.js"),
      "utf8",
    ),
    start = source.indexOf("function exportarXlsComissao()"),
    end = source.indexOf("\nfunction ", start + 10);
  let workbook;
  const real = require("xlsx"),
    XLSX = {
      ...real,
      writeFile: (wb) => {
        workbook = wb;
      },
    };
  vm.runInNewContext(source.slice(start, end), {
    _dadosRelatorio: dados,
    _filtrosRelatorio: periodo,
    XLSX,
    mostrarNotificacao() {},
    console,
  });
  const ctx = {
    window: {},
    _dadosRelatorio: dados,
    _filtrosRelatorio: periodo,
    XLSX,
    mostrarNotificacao() {},
    console,
  };
  vm.runInNewContext(
    source.slice(start, end) + "\nexportarXlsComissao();",
    ctx,
  );
  assert.ok(workbook);
  const bytes = real.write(workbook, { type: "buffer", bookType: "xlsx" }),
    loaded = real.read(bytes, { type: "buffer" });
  assert.ok(loaded.SheetNames.includes("Pendencias"));
  const rows = real.utils.sheet_to_json(loaded.Sheets["Comissão"], {
    header: 1,
  });
  assert.ok(rows.some((r) => r[0] === 10 && String(r[1]).includes("Gustavo")));
  assert.ok(rows.some((r) => r[0] === 20 && String(r[1]).includes("Gustavo")));
});

test("itens da mesma venda podem ter responsáveis diferentes sem duplicar as regras do perfil", async (t) => {
  const f = await fixture(t),
    { p, perfil } = await cadastro(f);
  await f.c.vincular(1, perfil.id, [
    { profissionalId: 10, percentual: 5 },
    { profissionalId: 20, percentual: 3 },
  ]);
  const v = await f.stock.gravarVenda(
    {
      status: "pago",
      data: new Date("2027-01-01T15:00:00Z"),
      itens: [
        {
          produto: { id: p.id },
          profissionalId: 10,
          quantidade: 1,
          valorUnitario: 100,
        },
        {
          produto: { id: p.id },
          profissionalId: 20,
          quantidade: 1,
          valorUnitario: 100,
        },
      ],
    },
    1,
  );
  const r = await f.c.relatorio(1, periodo);
  assert.equal(r.linhas.length, 2);
  assert.equal(r.totais.totalComissoes, 8);
  assert.equal(Number((await p.reload()).estoqueAtual), 48);
  assert.equal(v.itens[0].comissaoSnapshot.profissionalId, 10);
  assert.equal(v.itens[1].comissaoSnapshot.profissionalId, 20);
});
test("novo cadastro de regras preserva regras anteriores desativadas e não aceita duplicidades", async (t) => {
  const f = await fixture(t),
    { perfil } = await cadastro(f);
  await f.c.vincular(1, perfil.id, [
    { profissionalId: 10, percentual: 5 },
    { profissionalId: 20, percentual: 3 },
  ]);
  await f.c.vincular(1, perfil.id, [{ profissionalId: 10, percentual: 4 }]);
  assert.equal(await f.m.RegraComissaoProfissional.count(), 2);
  assert.deepEqual(
    (await f.c.listar(1, perfil.id)).regras.map((x) => x.profissionalId),
    [10],
  );
  await assert.rejects(
    f.c.vincular(1, perfil.id, [
      { profissionalId: 10, percentual: 5 },
      { profissionalId: 10, percentual: 3 },
    ]),
  );
  assert.equal((await f.c.listar(1, perfil.id)).regras[0].percentual, 4);
});

test("tabela aditiva é idempotente e não remove regras/profissionais já existentes", async (t) => {
  const f = await fixture(t),
    { perfil } = await cadastro(f);
  await f.c.vincular(1, perfil.id, [{ profissionalId: 10, percentual: 5 }]);
  await f.m.RegraComissaoProfissional.sync();
  await f.m.RegraComissaoProfissional.sync();
  assert.equal(await f.m.RegraComissaoProfissional.count(), 1);
  assert.equal(await f.m.Comissao.count(), 1);
  assert.equal(await f.m.Profissional.count(), 3);
});
test("exclusão de profissional ou perfil referenciado retorna conflito e preserva os vínculos", async (t) => {
  const f = await fixture(t),
    { perfil } = await cadastro(f);
  await f.c.vincular(1, perfil.id, [{ profissionalId: 10, percentual: 5 }]);
  const { load } = require("./fixture.cjs");
  const pro = load("backend/controllers/profissionalController.js", {
      "../models": f.m,
      "../models/Profissional": { Profissional: f.m.Profissional },
    }),
    pc = load("backend/controllers/perfilComissaoController.js", {
      "../models": f.m,
    });
  const response = () => ({
    statusCode: 200,
    status(n) {
      this.statusCode = n;
      return this;
    },
    json(v) {
      this.body = v;
      return this;
    },
  });
  let r = response();
  await pro.deletarProfissional(
    { params: { id: 10 }, user: { empresaId: 1 } },
    r,
  );
  assert.equal(r.statusCode, 409);
  r = response();
  await pc.delete({ params: { id: perfil.id }, user: { empresaId: 1 } }, r);
  assert.equal(r.statusCode, 409);
  assert.equal(await f.m.Profissional.count(), 3);
  assert.equal(await f.m.RegraComissaoProfissional.count(), 1);
});

test("editar venda antiga sem snapshot não inventa percentual histórico com a regra atual", async (t) => {
  const f = await fixture(t),
    { p } = await cadastro(f);
  const v = await f.m.Venda.create({
    empresa_id: 1,
    status: "pago",
    estoqueProcessado: true,
    profissionalId: 10,
    data: new Date("2027-01-01T15:00:00Z"),
    itens: [
      {
        produto: { id: p.id, tipo: "produto" },
        quantidade: 1,
        valorUnitario: 115.5,
      },
    ],
  });
  await f.stock.gravarVenda({ profissionalId: 10 }, 1, v.id);
  const r = await f.c.relatorio(1, periodo);
  assert.equal(r.linhas.length, 0);
  assert.equal(r.pendencias[0].motivo, "historico_exige_revisao");
});
