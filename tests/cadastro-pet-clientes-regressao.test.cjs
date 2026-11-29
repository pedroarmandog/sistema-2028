const { test } = require("node:test");
const assert = require("node:assert/strict");
const { fixture } = require("./multiempresa/fixture.cjs");

test("API clientes permanece disponível sem API opcional paraModel, inclusive ao abrir cadastro de pet", async (t) => {
  const f = await fixture(t, { sessoesReais: true });
  const codigos = f.load("backend/services/codigosComerciais/servico.js");
  delete codigos.paraModel;
  for (const empresa of [1, 2, 3]) {
    const r = await f.api(empresa, "/api/clientes?empresa_id=2&empresaId=3");
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.success, true);
    assert.equal(r.body.clientes.length, 1);
    assert.equal(r.body.pagination.total, 1);
    const own = await f.ERP.Cliente.findOne({ where: { empresa_id: empresa } });
    assert.equal(r.body.clientes[0].id, own.id);
    const busca = await f.api(
      empresa,
      "/api/clientes?search=" + encodeURIComponent(own.nome),
    );
    assert.equal(busca.status, 200, JSON.stringify(busca.body));
    assert.equal(busca.body.clientes.length, 1);
  }
  assert.equal((await f.api(null, "/api/clientes")).status, 401);
});

test("busca opcional de clientes e pets não impede consulta quando suas tabelas auxiliares falham", async (t) => {
  const f = await fixture(t, { sessoesReais: true });
  f.load("backend/services/codigosComerciais/servico.js").paraModel = () => ({
    async busca() {
      throw Object.assign(Error("Tabela auxiliar ausente"), {
        code: "ER_NO_SUCH_TABLE",
      });
    },
    async ids() {
      throw Object.assign(Error("Tabela auxiliar ausente"), {
        code: "ER_NO_SUCH_TABLE",
      });
    },
  });
  const c = await f.ERP.Cliente.findOne({ where: { empresa_id: 1 } }),
    p = await f.ERP.Pet.findOne({ where: { empresa_id: 1 } });
  assert.equal(
    (await f.api(1, "/api/clientes?search=" + encodeURIComponent(c.nome)))
      .status,
    200,
  );
  const pets = await f.api(1, "/api/pets?search=" + encodeURIComponent(p.nome));
  assert.equal(pets.status, 200, JSON.stringify(pets.body));
});

test("cadastro completo: lista tutores, grava e relê pet em três sessões, bloqueando vínculo com outro tenant", async (t) => {
  const f = await fixture(t, { sessoesReais: true });
  delete f.load("backend/services/codigosComerciais/servico.js").paraModel;
  for (const empresa of [1, 2, 3]) {
    const clientes = await f.api(empresa, "/api/clientes");
    assert.equal(clientes.status, 200);
    const cliente = clientes.body.clientes[0];
    const novo = await f.api(empresa, "/api/pets", "POST", {
      nome: "Novo pet " + empresa,
      cliente_id: cliente.id,
      raca: "SRD",
      empresa_id: empresa === 1 ? 2 : 1,
    });
    assert.equal(novo.status, 201, JSON.stringify(novo.body));
    assert.equal(novo.body.pet.empresa_id, empresa);
    assert.equal(novo.body.pet.cliente_id, cliente.id);
    const lista = await f.api(empresa, "/api/pets");
    assert.equal(lista.status, 200);
    assert.ok(lista.body.pets.some((p) => p.id === novo.body.pet.id));
    assert.ok(lista.body.pets.every((p) => p.empresa_id === empresa));
  }
  const c2 = await f.ERP.Cliente.findOne({ where: { empresa_id: 2 } });
  const recusado = await f.api(1, "/api/pets", "POST", {
    nome: "Não deve ser cadastrado",
    cliente_id: c2.id,
    empresa_id: 2,
  });
  assert.equal(recusado.status, 400);
  assert.equal(
    await f.ERP.Pet.count({ where: { nome: "Não deve ser cadastrado" } }),
    0,
  );
  await new Promise((r) => setImmediate(r));
});

test("códigos comerciais disponíveis continuam pesquisáveis, sem remover filtros de empresa ou tutor", async (t) => {
  const f = await fixture(t, { sessoesReais: true }),
    { Op } = require("sequelize");
  const pet1 = await f.ERP.Pet.findOne({ where: { empresa_id: 1 } }),
    c1 = await f.ERP.Cliente.findOne({ where: { empresa_id: 1 } }),
    pet2 = await f.ERP.Pet.findOne({ where: { empresa_id: 2 } });
  const chamadas = [];
  f.load("backend/services/codigosComerciais/servico.js").paraModel = () => ({
    async busca(where, categoria, empresa, termo) {
      chamadas.push({ categoria, empresa, termo });
      return {
        [Op.or]: [
          where,
          { id: categoria === "pets" ? pet1.id : c1.id },
          { id: pet2.id },
        ],
      };
    },
  });
  const c = await f.api(1, "/api/clientes?search=99999");
  assert.equal(c.status, 200);
  assert.deepEqual(
    c.body.clientes.map((x) => x.id),
    [c1.id],
  );
  const p = await f.api(1, "/api/pets?search=99999");
  assert.equal(p.status, 200);
  assert.deepEqual(
    p.body.pets.map((x) => x.id),
    [pet1.id],
  );
  const filter = await f.api(
    1,
    "/api/pets?search=99999&cliente_id=" + pet2.cliente_id,
  );
  assert.equal(filter.status, 200);
  assert.equal(filter.body.pets.length, 0);
  assert.deepEqual(
    chamadas.map((x) => x.categoria),
    ["clientes", "pets", "pets"],
  );
  assert.ok(chamadas.every((x) => x.empresa === 1));
});

test("falha real no banco continua sendo erro; a lista não responde sucesso vazio", async (t) => {
  const f = await fixture(t, { sessoesReais: true });
  const original = f.ERP.Cliente.count;
  f.ERP.Cliente.count = async () => {
    throw Error("Conexão indisponível no banco de teste");
  };
  t.after(() => (f.ERP.Cliente.count = original));
  const r = await f.api(1, "/api/clientes");
  assert.equal(r.status, 500);
  assert.equal(r.body.success, false);
  assert.equal(r.body.clientes, undefined);
});

test("MODULE_NOT_FOUND do log publicado: clientes e pesquisa de pets funcionam sem o arquivo de códigos", async (t) => {
  const f = await fixture(t, {
    sessoesReais: true,
    modulosAusentes: ["backend/services/codigosComerciais/servico"],
  });
  for (const empresa of [1, 2, 3]) {
    const lista = await f.api(empresa, "/api/clientes");
    assert.equal(lista.status, 200, JSON.stringify(lista.body));
    const nome = lista.body.clientes[0].nome;
    const busca = await f.api(
      empresa,
      "/api/clientes?search=" + encodeURIComponent(nome),
    );
    assert.equal(busca.status, 200, JSON.stringify(busca.body));
    assert.equal(busca.body.clientes.length, 1);
    const pets = await f.api(empresa, "/api/pets?search=exclusivo");
    assert.equal(pets.status, 200, JSON.stringify(pets.body));
    assert.ok(pets.body.pets.every((p) => p.empresa_id === empresa));
  }
});
