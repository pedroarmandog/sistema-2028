"use strict";
const { Op } = require("sequelize"),
  V = require("./validacao");
const permitidos = new Set([
  "produto",
  "marca",
  "categoria",
  "nunca_comprou_produto",
  "deixou_produto",
  "compras",
  "quantidade",
  "frequencia_dias",
  "gasto",
  "ticket",
  "dias_sem_compra",
  "servico",
  "banhos_avulsos",
  "dias_sem_atendimento",
  "frequencia_servico",
  "pacote_ativo",
  "pacote_vencido",
  "nao_renovou",
  "dias_vencer_pacote",
  "grupo",
  "especie",
  "raca",
  "porte",
  "aniversario_cliente_mes",
  "aniversario_pet_mes",
  "ativo",
]);
function validar(f) {
  V.chaves(f, ["inicio", "fim", "modo", "regras"]);
  if (
    !["E", "OU"].includes(f.modo || "E") ||
    !Array.isArray(f.regras) ||
    f.regras.length > 20
  )
    throw V.erro("Use até vinte filtros e condições E/OU.");
  for (const r of f.regras) {
    V.chaves(r, ["campo", "operador", "valor", "dias"]);
    if (
      !permitidos.has(r.campo) ||
      !["igual", "contem", "minimo", "maximo"].includes(
        r.operador || "igual",
      ) ||
      !["string", "number", "boolean"].includes(typeof r.valor) ||
      String(r.valor).length > 200
    )
      throw V.erro("Filtro não permitido.");
    if (
      ["pacote_ativo", "pacote_vencido", "nao_renovou", "ativo"].includes(
        r.campo,
      ) &&
      typeof r.valor !== "boolean"
    )
      throw V.erro("Este filtro exige verdadeiro ou falso.");
    if (r.dias !== undefined) V.inteiro(r.dias, 1, 732);
    if (
      [
        "compras",
        "quantidade",
        "frequencia_dias",
        "gasto",
        "ticket",
        "dias_sem_compra",
        "banhos_avulsos",
        "dias_sem_atendimento",
        "frequencia_servico",
        "dias_vencer_pacote",
        "aniversario_cliente_mes",
        "aniversario_pet_mes",
      ].includes(r.campo) &&
      (!Number.isFinite(Number(r.valor)) || Number(r.valor) < 0)
    )
      throw V.erro("Filtro numérico inválido.");
  }
  if (f.inicio) V.data(f.inicio);
  if (f.fim) V.data(f.fim);
  return f;
}
const cmp = (v, r) => {
  if (r.operador === "minimo") return Number(v) >= Number(r.valor);
  if (r.operador === "maximo") return Number(v) <= Number(r.valor);
  if (r.operador === "contem") return V.norm(v).includes(V.norm(r.valor));
  return V.norm(v) === V.norm(r.valor);
};
async function executar(s, emp, f) {
  validar(f);
  const linhas = await require("./vendas").consultar(
    s,
    emp,
    { inicio: f.inicio, fim: f.fim },
    { interno: true },
  );
  const precisaHistorico = f.regras.some((r) =>
    ["nunca_comprou_produto", "deixou_produto", "dias_sem_compra"].includes(
      r.campo,
    ),
  );
  const historico = precisaHistorico
    ? await require("./vendas").consultar(
        s,
        emp,
        { fim: linhas.periodo.fim },
        { interno: true, historicoCompleto: true },
      )
    : linhas;
  const [clientes, pets, ags] = await Promise.all([
    s.ERP.Cliente.findAll({
      where: { empresa_id: emp },
      attributes: [
        "id",
        "nome",
        "telefone",
        "ativo",
        "grupo_cliente",
        "data_nascimento",
      ].filter((k) => s.ERP.Cliente.rawAttributes[k]),
      order: [["id", "ASC"]],
      limit: 10001,
      logging: false,
    }),
    s.ERP.Pet.findAll({
      where: { empresa_id: emp },
      attributes: [
        "id",
        "nome",
        "cliente_id",
        "especie",
        "raca",
        "porte",
        "dataNascimento",
        "data_nascimento",
      ].filter((k) => s.ERP.Pet.rawAttributes[k]),
      limit: 30001,
      logging: false,
    }),
    s.ERP.Agendamento.findAll({
      where: {
        empresa_id: emp,
        status: "concluido",
        dataAgendamento: {
          [Op.lt]: new Date(
            +new Date(linhas.periodo.fim + "T00:00:00-03:00") + 86400000,
          ),
        },
      },
      attributes: [
        "id",
        "petId",
        "servico",
        "servicos",
        "dataAgendamento",
      ].filter((k) => s.ERP.Agendamento.rawAttributes[k]),
      limit: 30001,
      logging: false,
    }),
  ]);
  if (clientes.length > 10000 || pets.length > 30000 || ags.length > 30000)
    throw V.erro("Base excede limite desta consulta. Refine o período.", 422);
  const racas = s.ERP.Raca
    ? await s.ERP.Raca.findAll({
        where: { empresa_id: emp },
        attributes: ["nome", "tipo"],
        limit: 5001,
        logging: false,
      })
    : [];
  if (racas.length > 5000)
    throw V.erro("Catálogo de raças excede o limite desta consulta.", 422);
  const especiePorRaca = new Map();
  for (const r of racas) {
    const k = V.norm(r.nome),
      v = V.norm(r.tipo);
    if (especiePorRaca.has(k) && especiePorRaca.get(k) !== v)
      especiePorRaca.set(k, null);
    else especiePorRaca.set(k, v);
  }
  for (const p of pets)
    if (!p.especie) p.especie = especiePorRaca.get(V.norm(p.raca)) || null;
  let contratos = [],
    vinculos = [];
  if (f.regras.some((r) => /pacote|renovou|banhos_avulsos/.test(r.campo))) {
    const p = s.pacotes();
    if (!p || !(await p.disponivel()))
      throw V.erro("Prepare Planos e Pacotes para usar este filtro.", 503);
    [contratos, vinculos] = await Promise.all([
      p.m.Contrato.findAll({
        where: { empresa_id: emp },
        limit: 20001,
        logging: false,
      }),
      p.m.Vinculo.findAll({
        where: { empresa_id: emp },
        attributes: ["agendamento_id"],
        limit: 30001,
        logging: false,
      }),
    ]);
    if (contratos.length > 20000 || vinculos.length > 30000)
      throw V.erro("Base de contratos excede limite desta consulta.", 422);
  }
  const now = s.agora(),
    hoje = V.hoje(now),
    dias = (d) => (d ? Math.floor((+now - +new Date(d)) / 86400000) : null),
    rows = [];
  const porHistorico = new Map(),
    porCliente = new Map(),
    petsPor = new Map(),
    agPorPet = new Map();
  for (const l of historico.registros) {
    const a = porHistorico.get(l.cliente_id) || [];
    a.push(l);
    porHistorico.set(l.cliente_id, a);
  }
  for (const l of linhas.registros) {
    const a = porCliente.get(l.cliente_id) || [];
    a.push(l);
    porCliente.set(l.cliente_id, a);
  }
  for (const p of pets) {
    const a = petsPor.get(p.cliente_id) || [];
    a.push(p);
    petsPor.set(p.cliente_id, a);
  }
  for (const a of ags) {
    const list = agPorPet.get(a.petId) || [];
    list.push(a);
    agPorPet.set(a.petId, list);
  }
  const vinculados = new Set(vinculos.map((v) => v.agendamento_id));
  for (const c of clientes) {
    const ls = porCliente.get(c.id) || [],
      hs = porHistorico.get(c.id) || [],
      ps = petsPor.get(c.id) || [],
      as = ps.flatMap((p) => agPorPet.get(p.id) || []),
      cs = contratos.filter((x) => x.cliente_id === c.id),
      compras = new Set(ls.map((l) => l.venda_id)).size,
      gasto = Math.round(ls.reduce((n, l) => n + l.valor_total, 0) * 100) / 100,
      dates = ls.map((l) => new Date(l.data)).sort((a, b) => b - a),
      ultimo =
        (precisaHistorico
          ? hs.map((x) => new Date(x.data)).sort((a, b) => b - a)[0]
          : dates[0]) || null,
      ad = as.map((a) => new Date(a.dataAgendamento)).sort((a, b) => b - a),
      razoes = [];
    const checks = f.regras.map((r) => {
      let ok = false;
      switch (r.campo) {
        case "produto":
          ok = ls.some((l) => cmp(l.produto_id, r) || cmp(l.nome, r));
          break;
        case "marca":
        case "categoria":
          ok = ls.some((l) => cmp(l[r.campo], r));
          break;
        case "nunca_comprou_produto":
          ok = !hs.some(
            (l) =>
              V.norm(l.produto_id) === V.norm(r.valor) ||
              V.norm(l.nome) === V.norm(r.valor),
          );
          break;
        case "deixou_produto": {
          const p = hs.filter(
            (l) =>
              V.norm(l.produto_id) === V.norm(r.valor) ||
              V.norm(l.nome) === V.norm(r.valor),
          );
          ok = p.length > 0 && p.every((l) => dias(l.data) >= (r.dias ?? 60));
          break;
        }
        case "compras":
          ok = cmp(compras, r);
          break;
        case "quantidade":
          ok = cmp(
            ls.reduce((n, l) => n + l.quantidade, 0),
            r,
          );
          break;
        case "gasto":
          ok = cmp(gasto, r);
          break;
        case "ticket":
          ok = cmp(compras ? gasto / compras : 0, r);
          break;
        case "frequencia_dias":
          ok =
            dates.length > 1 &&
            cmp(
              (+dates[0] - +dates.at(-1)) / 86400000 / Math.max(1, compras - 1),
              r,
            );
          break;
        case "dias_sem_compra":
          ok = ultimo && cmp(dias(ultimo), r);
          break;
        case "servico":
          ok = as.some(
            (a) =>
              cmp(a.servico, r) ||
              V.json(a.servicos, []).some((i) =>
                cmp(i.nome || i.produto?.nome, r),
              ),
          );
          break;
        case "frequencia_servico":
          ok = cmp(as.length, r);
          break;
        case "banhos_avulsos":
          ok = cmp(
            as.filter(
              (a) =>
                !vinculados.has(a.id) &&
                /banho/i.test(a.servico || JSON.stringify(a.servicos)),
            ).length,
            r,
          );
          break;
        case "dias_sem_atendimento":
          ok = ad[0] && cmp(dias(ad[0]), r);
          break;
        case "pacote_ativo":
          ok =
            cs.some(
              (x) => x.estado === "ativo" && x.inicio <= hoje && x.fim >= hoje,
            ) === Boolean(r.valor);
          break;
        case "pacote_vencido":
        case "nao_renovou":
          ok =
            cs.some(
              (x) =>
                x.estado === "ativo" &&
                x.fim < hoje &&
                !cs.some((n) => n.anterior_id === x.id),
            ) === Boolean(r.valor);
          break;
        case "dias_vencer_pacote":
          ok = cs.some(
            (x) =>
              x.estado === "ativo" &&
              x.fim >= hoje &&
              cmp(
                Math.ceil(
                  (+new Date(x.fim + "T23:59:59-03:00") - +now) / 86400000,
                ),
                r,
              ),
          );
          break;
        case "grupo":
          ok = cmp(c.grupo_cliente, r);
          break;
        case "ativo":
          ok = Boolean(c.ativo) === Boolean(r.valor);
          break;
        case "especie":
        case "raca":
        case "porte":
          ok = ps.some((p) => cmp(p[r.campo], r));
          break;
        case "aniversario_cliente_mes":
          ok =
            c.data_nascimento &&
            cmp(new Date(c.data_nascimento).getUTCMonth() + 1, r);
          break;
        case "aniversario_pet_mes":
          ok = ps.some(
            (p) =>
              (p.dataNascimento || p.data_nascimento) &&
              cmp(
                new Date(p.dataNascimento || p.data_nascimento).getUTCMonth() +
                  1,
                r,
              ),
          );
          break;
      }
      if (ok) razoes.push(r.campo);
      return !!ok;
    });
    const comprasRegras = f.regras.filter((r) =>
      ["produto", "marca", "categoria"].includes(r.campo),
    );
    if (
      (f.modo || "E") === "E" &&
      comprasRegras.length > 1 &&
      !ls.some((l) =>
        comprasRegras.every((r) =>
          r.campo === "produto"
            ? cmp(l.produto_id, r) || cmp(l.nome, r)
            : cmp(l[r.campo], r),
        ),
      )
    )
      continue;
    if (
      (f.modo || "E") === "E" ? !checks.every(Boolean) : !checks.some(Boolean)
    )
      continue;
    const elig = await s.elegibilidade(emp, c);
    rows.push({
      cliente_id: c.id,
      nome: c.nome,
      criterios: razoes,
      ultima_compra: ultimo?.toISOString() || null,
      compras,
      quantidade: ls.reduce((n, l) => n + l.quantidade, 0),
      valor_gasto: gasto,
      ticket_medio: compras ? Math.round((gasto / compras) * 100) / 100 : 0,
      produtos: [...new Set(ls.map((l) => l.nome))].slice(0, 30),
      marcas: [...new Set(ls.map((l) => l.marca))].filter(Boolean).slice(0, 20),
      elegivel: !!elig.permitido,
      motivo_elegibilidade: elig.motivo || null,
    });
  }
  return {
    quantidade: rows.length,
    elegiveis: rows.filter((x) => x.elegivel).length,
    registros: rows,
    criterios: f,
    avisos: [
      ...linhas.avisos,
      "Espécie é lida do pet ou do cadastro de raça da própria empresa; espécies ausentes/ambíguas não são inferidas.",
      "Métricas de compras usam o período informado. Nunca comprou/interrompeu/dias sem compra usam todo histórico até o fim. Interrupção usa dias (padrão 60).",
      "Aniversariantes são filtrados pelo mês informado.",
    ],
  };
}
module.exports = { validar, executar, permitidos: [...permitidos] };
