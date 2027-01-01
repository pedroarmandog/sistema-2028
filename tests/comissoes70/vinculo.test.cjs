const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { fixture } = require("./fixture.cjs");
async function setup(t, { taxas = [5], perfilPercentual = 0 } = {}) {
  const f = await fixture(t);
  const perfil = await f.m.PerfilComissao.create({
    empresa_id: 1,
    perfilVendedor: "PRODUTOS",
    tipo: "produto",
    percentual: perfilPercentual,
  });
  for (const [i, pct] of taxas.entries())
    await f.m.Comissao.create({
      empresa_id: 1,
      perfilProduto: "PRODUTOS",
      perfilVendedor: "Regra comercial " + i,
      percentual: pct,
    });
  for (const [id, nome] of [
    [1, "Bruno Silva"],
    [30001, "Ricardo"],
  ])
    await f.m.Profissional.create({
      id,
      nome,
      codigo: "P" + id,
      empresa_id: 1,
      perfilComissao: perfil.id,
    });
  const p = await f.product("p", 1, { perfilComissao: "PRODUTOS" });
  return { ...f, perfil, p };
}
const consulta = (f) => f.call("/api/comissoes/por-perfil?perfil=PRODUTOS");
test("perfil de produto salvo no profissional inclui Bruno e Ricardo automaticamente, sem perfil vendedor intermediário", async (t) => {
  const f = await setup(t),
    r = await consulta(f);
  assert.equal(r.status, 200);
  assert.deepEqual(
    r.body.map((x) => x.profissionalNome),
    ["Bruno Silva", "Ricardo"],
  );
  assert.deepEqual(
    r.body.map((x) => x.profissionalId),
    [1, 30001],
  );
  assert.ok(
    r.body.every(
      (x) => x.percentual === 5 && x.origem === "cadastro_profissional",
    ),
  );
  assert.equal(await f.m.RegraComissaoProfissional.count(), 0);
});
test("alterar o perfil na API muda a associação automaticamente e persiste após recarregar", async (t) => {
  const f = await setup(t),
    outro = await f.m.PerfilComissao.create({
      empresa_id: 1,
      tipo: "produto",
      perfilVendedor: "SERVIÇOS",
    });
  let r = await f.call("/api/profissionais/30001", "PUT", {
    perfilComissao: outro.id,
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(
    (await f.call("/api/profissionais/30001")).body.perfilComissao,
    outro.id,
  );
  assert.equal((await consulta(f)).body.length, 1);
  r = await f.call("/api/profissionais/30001", "PUT", {
    perfilComissao: String(f.perfil.id),
  });
  assert.equal(r.status, 200);
  assert.equal((await consulta(f)).body.length, 2);
  await f.call("/api/profissionais/30001", "PUT", {
    nome: "Ricardo atualizado",
  });
  assert.equal(
    (await f.call("/api/profissionais/30001")).body.perfilComissao,
    f.perfil.id,
  );
  await f.call("/api/profissionais/30001", "PUT", { perfilComissao: null });
  assert.equal((await consulta(f)).body.length, 1);
});
test("novo profissional selecionando o perfil aparece imediatamente na consulta", async (t) => {
  const f = await setup(t);
  const r = await f.call("/api/profissionais", "POST", {
    nome: "Mariana",
    codigo: "P500",
    perfilComissao: f.perfil.id,
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.ok(
    (await consulta(f)).body.some(
      (p) => p.profissionalId === r.body.id && p.profissionalNome === "Mariana",
    ),
  );
});
test("API recusa ID de perfil inválido e de outra empresa; preserva o vínculo anterior", async (t) => {
  const f = await setup(t),
    estrangeiro = await f.m.PerfilComissao.create({
      empresa_id: 2,
      tipo: "produto",
      perfilVendedor: "PRODUTOS",
    });
  for (const valor of [true, "abc", "1abc", 1.5, -1, 0])
    assert.equal(
      (await f.call("/api/profissionais/1", "PUT", { perfilComissao: valor }))
        .status,
      400,
    );
  assert.equal(
    (
      await f.call("/api/profissionais/1", "PUT", {
        perfilComissao: estrangeiro.id,
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await f.call("/api/profissionais", "POST", {
        nome: "Outra",
        codigo: "P600",
        perfilComissao: estrangeiro.id,
      })
    ).status,
    404,
  );
  assert.equal(
    (await f.m.Profissional.findByPk(1)).perfilComissao,
    f.perfil.id,
  );
  assert.equal(await f.m.Profissional.count(), 2);
});
test("mesmo nome de perfil não substitui a comparação por ID nem mistura empresas", async (t) => {
  const f = await setup(t);
  const vendedor = await f.m.PerfilComissao.create({
    empresa_id: 1,
    tipo: "vendedor",
    perfilVendedor: "PRODUTOS",
  });
  await f.m.Profissional.create({
    id: 4,
    nome: "Outro perfil",
    codigo: "P4",
    empresa_id: 1,
    perfilComissao: vendedor.id,
  });
  await f.m.Profissional.create({
    id: 5,
    nome: "Outra empresa",
    codigo: "P5",
    empresa_id: 2,
    perfilComissao: f.perfil.id,
  });
  const r = await consulta(f);
  assert.deepEqual(
    r.body.map((x) => x.profissionalNome),
    ["Bruno Silva", "Ricardo"],
  );
});
test("percentual individual e override explícito prevalecem sem esconder outros membros automáticos", async (t) => {
  const f = await setup(t);
  await (await f.m.Profissional.findByPk(1)).update({ comissao: 4 });
  await f.c.vincular(1, f.perfil.id, [
    { profissionalId: 30001, percentual: 3 },
  ]);
  const regras = (await consulta(f)).body;
  assert.equal(regras.length, 2);
  assert.equal(regras.find((x) => x.profissionalId === 1).percentual, 4);
  assert.equal(regras.find((x) => x.profissionalId === 30001).percentual, 3);
});
test("profissional vinculado sem percentual aparece com pendência, sem comissão zero inventada", async (t) => {
  const f = await setup(t, { taxas: [] });
  const r = await consulta(f);
  assert.equal(r.body.length, 2);
  assert.ok(r.body.every((x) => x.percentual === null));
  const detalhe = await f.c.listar(1, f.perfil.id);
  assert.equal(detalhe.pendencias.length, 2);
  const calculo = await f.call(
    "/api/comissoes/calcular?perfilProduto=PRODUTOS&profissionalId=1&valor=100",
  );
  assert.equal(calculo.status, 422);
  const v = await f.stock.gravarVenda(
    {
      status: "pago",
      profissionalId: 1,
      itens: [{ produto: { id: "p" }, quantidade: 1, valorUnitario: 100 }],
    },
    1,
  );
  assert.equal(v.itens[0].comissaoSnapshot.estado, "pendente");
  assert.equal(v.itens[0].comissaoSnapshot.valorCentavos, undefined);
});
test("percentuais legados conflitantes não escolhem arbitrariamente uma comissão", async (t) => {
  const f = await setup(t, { taxas: [5, 3] });
  assert.ok((await consulta(f)).body.every((x) => x.percentual === null));
  await (await f.m.Profissional.findByPk(1)).update({ comissao: 4 });
  const r = await consulta(f);
  assert.equal(r.body.find((x) => x.profissionalId === 1).percentual, 4);
  assert.equal(r.body.find((x) => x.profissionalId === 30001).percentual, null);
});
test("duas vendas usam seus responsáveis e relatório separa os profissionais sem duplicação", async (t) => {
  const f = await setup(t);
  for (const profissionalId of [1, 30001])
    await f.stock.gravarVenda(
      {
        status: "pago",
        data: new Date("2027-01-01T15:00:00Z"),
        profissionalId,
        itens: [{ produto: { id: "p" }, quantidade: 1, valorUnitario: 100 }],
      },
      1,
    );
  const r = await f.call("/api/relatorios/comissao", "POST", {
    dataInicio: "01/01/2027",
    dataFim: "01/01/2027",
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.linhas.length, 2);
  assert.equal(r.body.totais.totalComissoes, 10);
  assert.deepEqual(
    r.body.linhas.map((x) => x.profissionalId).sort((a, b) => a - b),
    [1, 30001],
  );
  assert.equal(Number((await f.p.reload()).estoqueAtual), 48);
});
test("trocar perfil e percentual não reescreve a comissão de uma venda já registrada", async (t) => {
  const f = await setup(t);
  const v = await f.stock.gravarVenda(
    {
      status: "pago",
      data: new Date("2027-01-01T15:00:00Z"),
      profissionalId: 1,
      itens: [{ produto: { id: "p" }, quantidade: 1, valorUnitario: 100 }],
    },
    1,
  );
  const snap = JSON.stringify(v.itens[0].comissaoSnapshot);
  await f.call("/api/profissionais/1", "PUT", {
    perfilComissao: null,
    comissao: 15,
  });
  assert.equal(
    JSON.stringify((await v.reload()).itens[0].comissaoSnapshot),
    snap,
  );
  const r = await f.c.relatorio(1, {
    dataInicio: "01/01/2027",
    dataFim: "01/01/2027",
  });
  assert.equal(r.linhas[0].percentualComissao, 5);
});
test("perfil com profissionais associados não pode ser excluído deixando referências órfãs", async (t) => {
  const f = await setup(t);
  const r = await f.call("/api/perfis-comissao/" + f.perfil.id, "DELETE");
  assert.equal(r.status, 409);
  assert.ok(await f.m.PerfilComissao.findByPk(f.perfil.id));
});

test("comissão zero explicitamente configurada continua válida", async (t) => {
  const f = await setup(t, { taxas: [0] });
  assert.ok((await consulta(f)).body.every((x) => x.percentual === 0));
  const v = await f.stock.gravarVenda(
    {
      status: "pago",
      profissionalId: 1,
      itens: [{ produto: { id: "p" }, quantidade: 1, valorUnitario: 100 }],
    },
    1,
  );
  assert.equal(v.itens[0].comissaoSnapshot.estado, "registrada");
  assert.equal(v.itens[0].comissaoSnapshot.valorCentavos, 0);
});
