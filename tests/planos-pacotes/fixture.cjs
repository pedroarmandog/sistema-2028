const { fixture } = require("../multiempresa/fixture.cjs");
async function preparar(t) {
  const f = await fixture(t, { sessoesReais: true });
  let agora = new Date("2026-12-01T13:00:00Z");
  const armazenamento = new Map();
  const midias = {
    async buscar(emp, ref) {
      return armazenamento.get(emp + ":" + ref) || null;
    },
    async ler(emp, ref) {
      const row = armazenamento.get(emp + ":" + ref);
      if (!row)
        throw Object.assign(Error("Arquivo não encontrado."), { status: 404 });
      return row;
    },
    async salvar(emp, bytes, modulo) {
      const ref =
        "/uploads/" +
        modulo +
        "/" +
        require("node:crypto").randomUUID() +
        ".pdf";
      armazenamento.set(emp + ":" + ref, { bytes, tipo: "application/pdf" });
      return { url: ref };
    },
  };
  const s = f.load("backend/planosPacotes/index.js").instalar(f.app, {
    ERP: f.ERP,
    authUser: f.load("backend/middleware/authUser.js").authUser,
    authAdmin: f.load("backend/middleware/authAdmin.js").authAdmin,
    midias,
    iniciar: false,
    agora: () => agora,
  });
  await f.db.sync();
  for (const id of [1, 2, 3]) {
    await s.m.Config.create({
      empresa_id: id,
      liberado: true,
      ativo: true,
      dados: { capacidade: 2 },
    });
    await f.ERP.Produto.create({
      id: "banho-" + id,
      empresa_id: id,
      nome: "Banho " + id,
      tipo: "servico",
      preco: 80,
      ativo: "sim",
    });
    await f.ERP.Produto.create({
      id: "hidratacao-" + id,
      empresa_id: id,
      nome: "Hidratação " + id,
      tipo: "servico",
      preco: 30,
      ativo: "sim",
    });
  }
  const hoje = require("../../backend/planosPacotes/validacao").hoje(agora);
  const body = (id = 1) => ({
    nome: "Plano " + id,
    valor: 260,
    validade: 60,
    renovavel: true,
    itens: [
      { servicoId: "banho-" + id, quantidade: 4, duracao: 60 },
      { servicoId: "hidratacao-" + id, quantidade: 1, duracao: 30 },
    ],
  });
  const call = (id, p, method = "GET", body) =>
    f.api(id, "/api/planos-pacotes/" + p, method, body);
  async function contratar(id = 1, extra = {}) {
    const p = await call(id, "planos", "POST", body(id));
    require("node:assert/strict").equal(p.status, 201, JSON.stringify(p.body));
    const pet = await f.ERP.Pet.findOne({ where: { empresa_id: id } });
    const b = {
      chave: require("node:crypto").randomUUID(),
      planoId: p.body.id,
      clienteId: pet.cliente_id,
      petId: pet.id,
      inicio: hoje,
      formaPagamento: "Pix",
      pago: false,
      recorrencia: {
        tipo: "semanal",
        quantidade: 4,
        hora: "10:00",
        servicoId: "banho-" + id,
      },
      ...extra,
    };
    const r = await call(id, "contratos", "POST", b);
    require("node:assert/strict").equal(r.status, 201, JSON.stringify(r.body));
    return { c: r.body, p: p.body, b, pet };
  }
  return {
    ...f,
    s,
    call,
    body,
    contratar,
    hoje,
    armazenamento,
    definirAgora: (valor) => {
      agora = new Date(valor);
    },
  };
}
module.exports = { preparar };
