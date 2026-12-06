const crypto = require("node:crypto"),
  { preparar } = require("../planos-pacotes/fixture.cjs");
async function fixture(t) {
  const f = await preparar(t);
  await f.load("backend/clinica2/modelos.js").preparar(f.db);
  const s = f.load("backend/clinica2/index.js").criar({
    ERP: f.ERP,
    midias: f.s.midias,
    agora: () => new Date("2026-12-01T13:00:00Z"),
  });
  const p = await f.ERP.Profissional.create({
    codigo: "VET-1",
    nome: "Veterinário A",
    empresa_id: 1,
    status: "ativo",
    crmv: "12345",
  });
  await s.m.Autor.create({
    id: crypto.randomUUID(),
    empresa_id: 1,
    usuario_id: 1,
    profissional_id: p.id,
    uf: "MG",
    ativo: true,
  });
  return {
    ...f,
    clinica: s,
    ctx: { id: 1, empresaId: 1 },
    ctxB: { id: 2, empresaId: 2 },
  };
}

module.exports = { fixture };
