const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { fixture } = require("./fixture.cjs");
test("3 empresas e JWTs reais: grupos não vazam, não transferem dono e contagem vem do banco", async (t) => {
  const f = await fixture(t);
  let r = await f.api(1, "/api/grupos-clientes", "POST", {
    nome: "VIP A",
    empresa_id: 2,
    cor: "#112233",
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const id = r.body.id;
  assert.equal(r.body.empresa_id, 1);
  for (const emp of [2, 3]) {
    assert.deepEqual((await f.api(emp, "/api/grupos-clientes")).body, []);
    assert.equal((await f.api(emp, "/api/grupos-clientes/" + id)).status, 404);
    assert.equal(
      (
        await f.api(emp, "/api/grupos-clientes/" + id, "PUT", {
          nome: "Invadido",
        })
      ).status,
      404,
    );
    assert.equal(
      (await f.api(emp, "/api/grupos-clientes/" + id, "DELETE")).status,
      404,
    );
  }
  await f.ERP.Cliente.update({ grupo_cliente: "VIP A" }, { where: { id: 1 } });
  await f.ERP.Cliente.update({ grupo_cliente: "VIP A" }, { where: { id: 2 } });
  r = await f.api(1, "/api/grupos-clientes");
  assert.equal(r.body[0].quantidadeClientes, 1);
  assert.equal(
    (await f.api(1, "/api/grupos-clientes/" + id, "DELETE")).status,
    409,
  );
  await f.api(1, "/api/grupos-clientes/" + id, "PUT", {
    nome: "Renomeado A",
    empresa_id: 2,
  });
  assert.equal((await f.ERP.Cliente.findByPk(1)).grupo_cliente, "Renomeado A");
  assert.equal((await f.ERP.Cliente.findByPk(2)).grupo_cliente, "VIP A");
  assert.equal(
    (await f.api(2, "/api/grupos-clientes", "POST", { nome: "Renomeado A" }))
      .status,
    201,
  );
});
test("centros: fonte única da empresa, ativo, renomeação de vínculo e exclusão não destrutiva", async (t) => {
  const f = await fixture(t);
  let r = await f.api(1, "/api/centros", "POST", {
    descricao: "Clínica A",
    unidade: "Saúde",
    empresa_id: 2,
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const slug = r.body.slug;
  assert.ok(
    (await f.api(1, "/api/centros")).body.some(
      (x) => x.descricao === "Clínica A",
    ),
  );
  assert.ok(
    !(await f.api(2, "/api/centros")).body.some(
      (x) => x.descricao === "Clínica A",
    ),
  );
  assert.equal(
    (await f.api(2, "/api/centros/" + slug, "PUT", { descricao: "Outro" }))
      .status,
    404,
  );
  await f.ERP.Produto.update(
    { centroResultado: "Clínica A" },
    { where: { id: "produto-1" } },
  );
  assert.equal(
    (
      await f.api(1, "/api/centros/" + slug, "PUT", {
        descricao: "Clínica A revisada",
      })
    ).status,
    200,
  );
  assert.equal(
    (await f.ERP.Produto.findByPk("produto-1")).centroResultado,
    "Clínica A revisada",
  );
  await f.api(1, "/api/centros/" + slug, "DELETE");
  assert.ok(
    !(await f.api(1, "/api/centros")).body.some((x) => x.slug === slug),
  );
  assert.ok(
    (await f.api(1, "/api/centros?todos=1")).body.some(
      (x) => x.slug === slug && x.ativo === false,
    ),
  );
  assert.equal(await f.B.Centro.count({ where: { slug } }), 1);
});
test("IDOR: Acesso Total da empresa não acessa produto, cliente ou pet de outra empresa", async (t) => {
  const f = await fixture(t);
  assert.equal((await f.api(1, "/api/itens/produto-2", "DELETE")).status, 404);
  assert.equal(
    (await f.api(1, "/api/itens/produto-2", "PUT", { nome: "Invadido" }))
      .status,
    404,
  );
  assert.equal((await f.api(1, "/api/clientes/2", "DELETE")).status, 404);
  assert.equal((await f.api(1, "/api/pets/2")).status, 404);
  assert.equal(
    (await f.api(1, "/api/pets", "POST", { nome: "Pet errado", cliente_id: 2 }))
      .status,
    400,
  );
  assert.ok(await f.ERP.Produto.findByPk("produto-2"));
  assert.ok(await f.ERP.Cliente.findByPk(2));
});
test("autenticação: cookie de ID e JWT com vínculo falso não autenticam; login continua público", async (t) => {
  const f = await fixture(t),
    jwt = require("jsonwebtoken");
  assert.equal(
    (
      await f.api(null, "/api/grupos-clientes", "GET", null, {
        Cookie: "usuarioLogadoId=1",
      })
    ).status,
    401,
  );
  const forged = jwt.sign({ id: 1, empresaId: 2 }, f.secret);
  assert.equal(
    (
      await f.api(null, "/api/grupos-clientes", "GET", null, {
        Authorization: "Bearer " + forged,
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await f.api(null, "/api/usuarios", "POST", {
        usuario: "intruso",
        senha: "qualquer",
        empresas: [2],
      })
    ).status,
    401,
  );
  assert.notEqual(
    (
      await f.api(null, "/api/usuarios/login", "POST", {
        usuario: "inexistente",
        senha: "errada",
      })
    ).body.mensagem,
    "Não autenticado. Faça login.",
  );
});
test("filtros, marcas e tags são privados e não aceitam usuário/dono enviado no corpo", async (t) => {
  const f = await fixture(t);
  await f.api(1, "/api/user-filters", "POST", {
    pagina: "meus-itens",
    usuarioId: 2,
    filtros: { busca: "Segredo A" },
  });
  assert.deepEqual(
    (await f.api(2, "/api/user-filters?pagina=meus-itens&usuarioId=1")).body
      .filtros,
    {},
  );
  await f.api(1, "/api/marcas", "POST", { nome: "Marca particular A" });
  assert.deepEqual((await f.api(2, "/api/marcas")).body, []);
  await f.api(1, "/api/pet-tags", "POST", { tag: "Observação A" });
  assert.ok(
    !(await f.api(3, "/api/pet-tags")).body.tags.includes("Observação A"),
  );
});
