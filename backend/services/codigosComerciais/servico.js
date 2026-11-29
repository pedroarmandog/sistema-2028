"use strict";
const { Op, DataTypes } = require("sequelize");
const { catalogo } = require("./catalogo");
const PULAR = "pethubCodigosInternos";
const instanciaKey = Symbol.for("pethub.codigos-comerciais.v1");
const falha = (m, status = 503) => Object.assign(Error(m), { status });
function empresa(v) {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n <= 0)
    throw falha("Empresa não identificada para o código comercial.", 403);
  return n;
}
function numero(v) {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < 1)
    throw falha("Sequência comercial fora do limite seguro.");
  return n;
}
function atributoSimples(a) {
  return (
    typeof a === "string" ||
    (Array.isArray(a) &&
      a.length === 2 &&
      typeof a[0] === "string" &&
      typeof a[1] === "string")
  );
}
function criar(models) {
  const db = models.sequelize,
    tabelas = require("./modelos")(db),
    cats = catalogo(models),
    porNome = new Map(cats.map((c) => [c.Model.name, c]));
  let disponibilidade,
    verificando,
    ultimoAviso = 0;
  async function leituraSegura(fn) {
    try {
      return await fn();
    } catch (e) {
      // A anotação visual não pode interromper leitura de login, lembretes ou histórico.
      if (Date.now() - ultimoAviso > 30000) {
        ultimoAviso = Date.now();
        console.warn(
          "[Códigos comerciais/leitura]",
          e.original?.code || e.code || e.name,
          e.message,
        );
      }
    }
  }
  async function pronto(force = false, transaction) {
    if (!force && disponibilidade?.ate > Date.now())
      return disponibilidade.valor;
    if (!force && verificando) return verificando;
    const task = (async () => {
      try {
        const r = await tabelas.Estado.findByPk("versao1", {
          raw: true,
          transaction,
        });
        const valor = r?.valor === "pronto";
        disponibilidade = { valor, ate: Date.now() + (valor ? 30000 : 5000) };
        return valor;
      } catch (e) {
        if (
          !/ER_NO_SUCH_TABLE|no such table|doesn.t exist/i.test(
            String(e.original?.code || "") + " " + e.message,
          )
        )
          throw e;
        disponibilidade = { valor: false, ate: Date.now() + 5000 };
        return false;
      }
    })();
    verificando = task;
    try {
      return await task;
    } finally {
      verificando = null;
    }
  }
  async function transacao(work) {
    for (let tentativa = 0; ; tentativa++) {
      try {
        return await db.transaction(work);
      } catch (e) {
        const codigo = String(e.original?.code || e.parent?.code || "");
        const numero = Number(e.original?.errno || e.parent?.errno);
        if (
          tentativa >= 3 ||
          !(
            /ER_LOCK_DEADLOCK|ER_LOCK_WAIT_TIMEOUT|ER_TIDB_WRITE_CONFLICT/.test(
              codigo,
            ) ||
            [1205, 1213, 9007].includes(numero) ||
            e.original?.sqlState === "40001"
          )
        )
          throw e;
        await new Promise((r) => setTimeout(r, 20 * (tentativa + 1) ** 2));
      }
    }
  }
  async function dono(c, row, transaction) {
    if (!c.vinculo || (c.vinculo.direto && row.empresa_id != null))
      return row.empresa_id == null ? null : empresa(row.empresa_id);
    const id = row[c.vinculo.campo];
    if (id == null) return null;
    const pai = await c.Parent.findByPk(id, {
      attributes: [
        "id",
        "empresa_id",
        ...(porNome.get(c.Parent.name)?.vinculo
          ? [porNome.get(c.Parent.name).vinculo.campo]
          : []),
      ],
      raw: true,
      transaction,
      [PULAR]: true,
    });
    if (!pai) return null;
    if (pai.empresa_id != null) return empresa(pai.empresa_id);
    const categoriaPai = porNome.get(c.Parent.name);
    return categoriaPai?.vinculo && categoriaPai.nome !== c.nome
      ? dono(categoriaPai, pai, transaction)
      : null;
  }
  async function garantir(c, emp, ids, transaction) {
    emp = empresa(emp);
    ids = [...new Set(ids.map(String))];
    if (!ids.length) return new Map();
    const work = async (tx) => {
      // INSERT IGNORE/upsert cria a trava persistente inclusive para a primeira operação da empresa.
      await tabelas.Sequencia.bulkCreate(
        [{ empresa_id: emp, categoria: c.categoria, ultimo: 0 }],
        { ignoreDuplicates: true, transaction: tx },
      );
      const seq = await tabelas.Sequencia.findOne({
        where: { empresa_id: emp, categoria: c.categoria },
        transaction: tx,
        lock: tx.LOCK.UPDATE,
      });
      if (!seq) throw falha("Não foi possível bloquear a sequência comercial.");
      const existentes = await tabelas.Registro.findAll({
        where: {
          empresa_id: emp,
          categoria: c.categoria,
          registro_id: { [Op.in]: ids },
        },
        transaction: tx,
        lock: tx.LOCK.UPDATE,
        raw: true,
      });
      const map = new Map(
        existentes.map((r) => [String(r.registro_id), numero(r.codigo)]),
      );
      let ultimo = Number(seq.ultimo);
      if (!Number.isSafeInteger(ultimo) || ultimo < 0)
        throw falha("Contador comercial inválido.");
      const novos = [];
      for (const id of ids)
        if (!map.has(id)) {
          ultimo = numero(ultimo + 1);
          map.set(id, ultimo);
          novos.push({
            empresa_id: emp,
            categoria: c.categoria,
            registro_id: id,
            codigo: ultimo,
          });
        }
      if (novos.length) {
        await tabelas.Registro.bulkCreate(novos, { transaction: tx });
        await seq.update({ ultimo }, { transaction: tx });
      }
      return map;
    };
    return transaction ? work(transaction) : transacao(work);
  }
  function anexar(row, code) {
    if (row?.setDataValue) {
      row.setDataValue("codigoComercial", code);
      row.changed("codigoComercial", false); // Metadado de apresentação não torna o registro alterado.
      if (!("codigoComercial" in row))
        Object.defineProperty(row, "codigoComercial", {
          configurable: true,
          get() {
            return this.getDataValue("codigoComercial");
          },
        });
    } else if (row) row.codigoComercial = code;
  }
  async function enriquecer(
    c,
    rows,
    transaction,
    { criarFaltantes = true } = {},
  ) {
    rows = (Array.isArray(rows) ? rows : rows ? [rows] : []).filter(
      (r) => r && r.id != null,
    );
    const grupos = new Map();
    for (const row of rows) {
      const emp = await dono(c, row, transaction);
      if (emp == null) continue;
      if (!grupos.has(emp)) grupos.set(emp, []);
      grupos.get(emp).push(row);
    }
    for (const [emp, rs] of grupos) {
      const ids = rs.map((r) => String(r.id));
      const existentes = await tabelas.Registro.findAll({
        where: {
          empresa_id: emp,
          categoria: c.categoria,
          registro_id: { [Op.in]: ids },
        },
        transaction,
        raw: true,
      });
      let map = new Map(
        existentes.map((r) => [String(r.registro_id), numero(r.codigo)]),
      );
      if (criarFaltantes && ids.some((id) => !map.has(id)))
        map = await garantir(c, emp, ids, transaction);
      for (const r of rs)
        if (map.has(String(r.id))) anexar(r, map.get(String(r.id)));
    }
    return rows;
  }
  async function enriquecerArvore(rows, Model, options) {
    const items = Array.isArray(rows) ? rows : rows ? [rows] : [];
    const c = porNome.get(Model.name);
    if (c) await enriquecer(c, items, options.transaction);
    for (const include of options.include || []) {
      const filhos = items.flatMap((r) => {
        const v = r?.[include.as];
        return Array.isArray(v) ? v : v ? [v] : [];
      });
      if (filhos.length && include.model)
        await enriquecerArvore(filhos, include.model, {
          ...include,
          transaction: options.transaction,
        });
    }
  }
  function prepararAtributos(options, Model) {
    if (
      options.group ||
      (options.raw && options.attributes?.some((a) => !atributoSimples(a)))
    )
      return;
    const c = porNome.get(Model.name);
    if (
      c &&
      Array.isArray(options.attributes) &&
      options.attributes.every(atributoSimples)
    ) {
      for (const field of [
        "id",
        c.vinculo?.campo || "empresa_id",
        ...(c.vinculo?.direto ? ["empresa_id"] : []),
      ])
        if (!options.attributes.includes(field)) options.attributes.push(field);
    }
    for (const include of options.include || [])
      if (include.model) prepararAtributos(include, include.model);
  }
  function instalar() {
    for (const c of cats) {
      const M = c.Model;
      if (M.__codigosComerciais) continue;
      M.__codigosComerciais = true;
      // Campo virtual: nunca entra em INSERT/UPDATE da tabela de negócio e não aceita atribuição do cliente.
      M.rawAttributes.codigoComercial = {
        type: DataTypes.VIRTUAL,
        get() {
          return this.getDataValue("codigoComercial");
        },
        set() {},
      };
      M.refreshAttributes();
      for (const method of ["create", "bulkCreate"]) {
        const original = M[method];
        M[method] = async function (values, options = {}) {
          if (
            options[PULAR] ||
            !(await pronto(disponibilidade?.valor === false))
          )
            return original.call(this, values, options);
          // Mantém transações do chamador. Operações avulsas passam a ser atômicas com seu código.
          if (options.transaction) return original.call(this, values, options);
          return transacao((transaction) =>
            original.call(this, values, { ...options, transaction }),
          );
        };
      }
      M.addHook("afterCreate", "codigo-comercial-v1", async (row, options) => {
        if (!options[PULAR] && (await pronto()))
          await enriquecer(c, row, options.transaction);
      });
      M.addHook(
        "afterBulkCreate",
        "codigos-comerciais-v1",
        async (rows, options) => {
          if (!options[PULAR] && (await pronto()))
            await enriquecer(c, rows, options.transaction);
        },
      );
      M.addHook("beforeFind", "codigo-comercial-campos-v1", async (options) => {
        await leituraSegura(async () => {
          if (!options[PULAR] && !options.group && (await pronto()))
            prepararAtributos(options, M);
        });
      });
      M.addHook(
        "afterFind",
        "codigo-comercial-leitura-v1",
        async (rows, options) => {
          await leituraSegura(async () => {
            if (
              !options[PULAR] &&
              !options.group &&
              !options.attributes?.some((a) => !atributoSimples(a)) &&
              (await pronto())
            )
              await enriquecerArvore(rows, M, options);
          });
        },
      );
    }
  }
  async function ids(categoria, emp, codigo) {
    emp = empresa(emp);
    if (
      !/^\d+$/.test(String(codigo || "")) ||
      !Number.isSafeInteger(Number(codigo)) ||
      Number(codigo) < 1 ||
      !(await pronto())
    )
      return [];
    const c = cats.find((c) => c.categoria === categoria);
    if (!c) return [];
    const r = await tabelas.Registro.findOne({
      where: { empresa_id: emp, categoria, codigo: numero(codigo) },
      raw: true,
    });
    if (!r) return [];
    // O índice preserva tombstones, mas pesquisas não podem ressuscitar registro excluído ou transferido.
    const row = await c.Model.findByPk(r.registro_id, {
      attributes: [
        "id",
        c.vinculo?.campo || "empresa_id",
        ...(c.vinculo?.direto ? ["empresa_id"] : []),
      ],
      raw: true,
      [PULAR]: true,
    });
    return row && (await dono(c, row)) === emp ? [row.id] : [];
  }
  async function busca(where, categoria, emp, termo) {
    const matches = await ids(categoria, emp, termo);
    if (!matches.length) return where;
    return { [Op.or]: [where || {}, { id: { [Op.in]: matches } }] };
  }
  async function mapa(categoria, emp, ids, transaction) {
    emp = empresa(emp);
    if (!(await pronto())) return new Map();
    const encontrados = await tabelas.Registro.findAll({
      where: {
        empresa_id: emp,
        categoria,
        registro_id: { [Op.in]: [...new Set(ids.map(String))] },
      },
      transaction,
      raw: true,
    });
    return new Map(
      encontrados.map((r) => [String(r.registro_id), numero(r.codigo)]),
    );
  }
  async function documento(emp, valor) {
    let out = valor;
    await leituraSegura(async () => {
      if (!(await pronto())) return;
      const base = valor?.toJSON ? valor.toJSON() : { ...valor };
      let itens = base.itens;
      if (typeof itens === "string") {
        try {
          itens = JSON.parse(itens);
        } catch {
          return;
        }
      }
      if (!Array.isArray(itens)) return;
      const identificador = (i) =>
        i.produto && typeof i.produto === "object"
          ? i.produto.id
          : (i.produtoId ?? i.idProduto);
      const codes = await mapa(
        "itens",
        emp,
        itens.map(identificador).filter((v) => v != null),
      );
      out = {
        ...base,
        itens: itens.map((i) => {
          const code = codes.get(String(identificador(i)));
          if (code == null) return i;
          return {
            ...i,
            codigoComercial: code,
            ...(i.produto && typeof i.produto === "object"
              ? { produto: { ...i.produto, codigoComercial: code } }
              : {}),
          };
        }),
      };
    });
    return out;
  }
  return {
    db,
    mapa,
    documento,
    tabelas,
    cats,
    pronto,
    dono,
    garantir,
    enriquecer,
    instalar,
    ids,
    busca,
    invalidar: () => (disponibilidade = null),
  };
}
function instancia(models) {
  models ||= require("../../models");
  const db = models.sequelize;
  return (db[instanciaKey] ||= criar(models));
}
function paraModel(Model) {
  return (
    Model?.sequelize?.[instanciaKey] || {
      busca: async (where) => where,
      ids: async () => [],
      documento: async (emp, valor) => valor,
    }
  );
}
module.exports = { criar, instancia, paraModel, PULAR };
