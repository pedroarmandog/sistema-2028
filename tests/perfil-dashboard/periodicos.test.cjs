const { test } = require("node:test");
const assert = require("node:assert/strict");
const { fixture } = require("../multiempresa/fixture.cjs");
async function preparar(t) {
  const f = await fixture(t);
  f.ERP.Agendamento.belongsTo(f.ERP.Pet, { as: "pet", foreignKey: "petId" });
  return f;
}
test("periódicos sem registros retorna JSON vazio e 200", async (t) => {
  const f = await preparar(t);
  const r = await f.api(1, "/api/dashboard/periodicos");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body, []);
});
test("periódicos mantém registros válidos, tolera conteúdo legado e isola três empresas", async (t) => {
  const f = await preparar(t);
  const hoje = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
  }).format(new Date());
  for (const id of [1, 2, 3]) {
    await f.ERP.Periodicidade.create({
      empresa_id: id,
      descricao: "Mensal",
      dias: 30,
    });
    const pet = await f.ERP.Pet.findOne({ where: { empresa_id: id } });
    await f.ERP.Agendamento.create({
      empresa_id: id,
      petId: pet.id,
      dataAgendamento: new Date(),
      horario: "12:00",
      servico: "Vacina",
      servicos: [
        null,
        42,
        [],
        { meta: { tipoEspecial: "vacina", renovacao: { invalido: true } } },
        {
          nome: "Vacina empresa " + id,
          meta: JSON.stringify({ tipoEspecial: "vacina", renovacao: hoje }),
        },
      ],
    });
  }
  for (const id of [1, 2, 3]) {
    const r = await f.api(id, "/api/dashboard/periodicos");
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.length, 1);
    assert.equal(r.body[0].servico, "Vacina empresa " + id);
    assert.equal(r.body[0].dataRenovacao, hoje);
  }
});
test("schema multiempresa pendente informa 503 sem consultar dados globais", async (t) => {
  const f = await preparar(t);
  let chamadas = 0;
  f.ERP.Periodicidade.findAll = async (options) => {
    chamadas++;
    assert.equal(options.where.empresa_id, 1);
    throw Object.assign(
      Error("Unknown column 'Periodicidade.empresa_id' in 'field list'"),
      {
        original: {
          sqlMessage:
            "Unknown column 'Periodicidade.empresa_id' in 'field list'",
        },
      },
    );
  };
  const r = await f.api(1, "/api/dashboard/periodicos");
  assert.equal(r.status, 503);
  assert.equal(r.body.code, "MULTIEMPRESA_SCHEMA_PENDING");
  assert.equal(chamadas, 1);
});
