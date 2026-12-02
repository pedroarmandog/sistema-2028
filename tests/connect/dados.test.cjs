"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { preparar } = require("./fixture.cjs");
test("dados reais de pets, itens, vendas, financeiro, marketing, agenda e planos; comparações com o ERP", async (t) => {
  const f = await preparar(t),
    g = await f.grant(1),
    ctx = await f.s.bearer(g.access_token),
    p = require("../../backend/planosPacotes/modelos").modelos(f.db);
  for (const m of Object.values(p)) await m.sync();
  f.ERP.Campanha = f.load("backend/models/Campanha.js")(f.db);
  await f.ERP.Campanha.sync();
  for (const id of [1, 2, 3]) {
    await f.ERP.Venda.create({
      empresa_id: id,
      clienteId: id,
      data: new Date(),
      itens: [{ nome: "Banho " + id, quantidade: 1, preco: 60, total: 60 }],
      totais: { final: 60, senha: "nunca" },
      totalPago: id * 20,
      status: "parcial",
    });
    await f.ERP.Entrada.create({
      empresa_id: id,
      fornecedor: "Compra " + id,
      dataEntrada: require("../../backend/services/contasPagar").diaBrasil(
        new Date(),
      ),
      valorTotal: 100,
      situacao: "parcial",
      pagamentos: [{ forma: "PIX", valor: 30, baixaFinanceira: true }],
    });
    await f.ERP.Campanha.create({
      empresaId: id,
      nome: "Campanha " + id,
      mensagemTemplate: "Segredo do template",
    });
    const plano = await p.Plano.create({
      id: "plano-" + id,
      empresa_id: id,
      nome: "Plano " + id,
      valor: 260,
      validade: 30,
    });
    await p.Contrato.create({
      id: "contrato-" + id,
      empresa_id: id,
      cliente_id: id,
      pet_id: id,
      plano_id: plano.id,
      inicio: require("../../backend/services/contasPagar").diaBrasil(
        new Date(),
      ),
      fim: require("../../backend/services/contasPagar").meses(
        require("../../backend/services/contasPagar").diaBrasil(new Date()),
        1,
      ),
      valor: 260,
      chave: "test-" + id,
      dados: {
        itens: [
          {
            servicoId: "produto-" + id,
            nome: "Banho",
            quantidade: 4,
            consumida: 1,
          },
        ],
      },
    });
  }
  const pets = await f.s.executar(ctx, "consultar_pets", {
    expandir: ["cliente_id"],
  });
  assert.equal(pets.registros.length, 1);
  assert.match(pets.registros[0].clientes.nome, /exclusivo 1/);
  const vendas = await f.s.executar(ctx, "consultar_vendas", {});
  assert.equal(vendas.registros.length, 1);
  assert.deepEqual(vendas.registros[0].totais, { final: 60 });
  assert.equal(vendas.registros[0].itens[0].quantidade, 1);
  assert(!JSON.stringify(vendas).includes("senha"));
  const pagar = await f.s.executar(ctx, "consultar_pagar", {}),
    row = await f.ERP.Entrada.findOne({ where: { empresa_id: 1 } }),
    canonical = require("../../backend/services/contasPagar").financeiro(row);
  assert.equal(pagar.registros[0].saldoPendente, canonical.saldoPendente);
  assert.equal(pagar.registros[0].saldoPendente, 70);
  assert.equal(pagar.registros[0].pagamentos, undefined);
  const c = await f.s.executar(ctx, "consultar_contratos", {
    expandir: ["pet_id", "cliente_id"],
  });
  assert.equal(c.registros[0].servicos[0].restantes, 3);
  const sum = await f.s.executar(ctx, "gerar_consulta_analitica", {
    conjunto: "contratos",
    metrica: "soma",
    campo: "valor",
  });
  assert.equal(Number(sum.registros[0].resultado), 260);
  const camp = await f.s.executar(ctx, "consultar_campanhas", {});
  assert.equal(camp.registros.length, 1);
  assert.equal(camp.registros[0].mensagemTemplate, undefined);
  const count = await f.s.executar(ctx, "gerar_consulta_analitica", {
    conjunto: "clientes",
    metrica: "contagem",
  });
  assert.equal(Number(count.registros[0].resultado), 1);
  // Relação cruzada legado: falhar fechado, inclusive sem pedir expansão.
  await f.ERP.Pet.update({ cliente_id: 2 }, { where: { id: 1 } });
  await assert.rejects(
    f.s.executar(ctx, "consultar_pets", {}),
    (e) => e.code === "RELATION_UNAVAILABLE",
  );
});
test("paginação não mistura empresas, busca usa valores escapados e limites são impostos", async (t) => {
  const f = await preparar(t),
    g = await f.grant(1, "clientes"),
    ctx = await f.s.bearer(g.access_token);
  for (let i = 0; i < 5; i++)
    await f.ERP.Cliente.create({ empresa_id: 1, nome: "Nome " + i });
  const a = await f.s.executar(ctx, "consultar_clientes", { limite: 2 }),
    b = await f.s.executar(ctx, "consultar_clientes", {
      limite: 2,
      offset: a.proximo_offset,
    });
  assert(a.mais);
  assert.equal(a.registros.length, 2);
  assert(!a.registros.some((x) => b.registros.some((y) => y.id === x.id)));
  const inj = await f.s.executar(ctx, "consultar_clientes", {
    busca: "' OR 1=1 --",
  });
  assert.equal(inj.quantidade, 0);
  await assert.rejects(
    f.s.executar(ctx, "consultar_clientes", { limite: 10000 }),
  );
  await assert.rejects(f.s.executar(ctx, "consultar_clientes", { offset: -1 }));
  await f.s.m.Config.update({ limite: 1 }, { where: { empresa_id: 1 } });
  const c = await f.s.bearer(g.access_token);
  await assert.rejects(
    f.s.executar(c, "consultar_clientes", {}),
    (e) => e.status === 429,
  );
});
test("permissões reduzidas, revogação individual e manutenção retêm dados de negócio", async (t) => {
  const f = await preparar(t),
    g = await f.grant(1, "clientes pets offline_access"),
    ctx = await f.s.bearer(g.access_token);
  const result = await f.request("/api/connect/conexoes/" + ctx.conexao, {
    emp: 1,
    method: "PATCH",
    body: { scopes: ["clientes"] },
  });
  assert.equal(result.status, 200);
  assert.deepEqual((await f.s.bearer(g.access_token)).scopes, ["clientes"]);
  const bad = await f.request("/api/connect/conexoes/" + ctx.conexao, {
    emp: 1,
    method: "PATCH",
    body: { scopes: ["clientes", "financeiro"] },
  });
  assert.equal(bad.status, 403);
  const total = await f.ERP.Cliente.count();
  const retention =
    await require("../../backend/scripts/manter-connect").manter(f.db, {
      agora: new Date(Date.now() + 100 * 86400000),
    });
  assert.equal(await f.ERP.Cliente.count(), total);
  assert(retention.connect_token >= 1);
  assert.equal(await f.s.m.Conexao.count(), 1);
});

test("as 30 projeções consultam definições reais do ERP, Planos, Portal, Fiscal e E-commerce por API do serviço", async (t) => {
  const f = await preparar(t);
  require("../../backend/planosPacotes/modelos").modelos(f.db);
  require("../../backend/ecommerce/modelos").modelos(f.db);
  f.load("backend/services/clientePortal/modelos.js").modelos(f.db);
  f.ERP.Campanha = f.load("backend/models/Campanha.js")(f.db);
  f.ERP.NotaFiscal = f.load("backend/models/NotaFiscal.js");
  await f.db.sync();
  const g = await f.grant(1),
    ctx = await f.s.bearer(g.access_token),
    defs = require("../../backend/connect/catalogo").dados;
  const catalogo = await f.s.executar(ctx, "consultar_catalogo_dados", {});
  assert.equal(catalogo.conjuntos.length, 30);
  assert(catalogo.conjuntos.every((x) => x.disponivel !== false));
  for (const nome of Object.keys(defs)) {
    const r = await f.s.executar(ctx, "consultar_" + nome, {});
    assert.equal(r.conjunto, nome);
    assert(Array.isArray(r.registros));
    assert.equal(typeof r.mais, "boolean");
  }
});
