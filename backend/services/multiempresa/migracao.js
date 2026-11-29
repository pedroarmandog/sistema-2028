"use strict";
const { DataTypes: D, Op, QueryTypes } = require("sequelize"),
  crypto = require("node:crypto");
const nomes = [
  "GrupoCliente",
  "Porte",
  "Raca",
  "Pelagem",
  "Box",
  "Agrupamento",
  "PerfilCliente",
  "PerfilProduto",
  "DescontoRelacao",
  "Periodicidade",
  "CategoriaFinanceira",
  "MovimentoCaixa",
  "PagamentoCaixa",
  "UserFilter",
];
function legadoModelo(db) {
  return (
    db.models.SegurancaLegado ||
    db.define(
      "SegurancaLegado",
      {
        chave: { type: D.STRING(64), primaryKey: true },
        origem: { type: D.STRING(120), allowNull: false },
        registro: { type: D.STRING(120), allowNull: false },
        motivo: { type: D.STRING(255), allowNull: false },
        dados: { type: D.JSON, allowNull: false },
      },
      { tableName: "seguranca_legados", timestamps: true },
    )
  );
}
async function* lotes(M, where) {
  let cursor;
  while (true) {
    const rows = await M.findAll({
      where:
        cursor === undefined
          ? where
          : { [Op.and]: [where, { id: { [Op.gt]: cursor } }] },
      order: [["id", "ASC"]],
      limit: 250,
    });
    if (!rows.length) return;
    for (const row of rows) yield row;
    cursor = rows.at(-1).id;
  }
}
async function executar(ERP, { aplicar = false, mapa = [] } = {}) {
  // O índice legado mistura models diretos e módulos { NomeDoModel, sequelize }.
  // Resolva e valide todos antes de executar qualquer DDL ou atualizar registros.
  const banco = ERP.sequelize,
    modelos = { ...ERP };
  for (const name of nomes) {
    const valor = ERP[name];
    const M =
      typeof valor?.getTableName === "function"
        ? valor
        : valor?.[name] || banco.models[name];
    if (typeof M?.getTableName !== "function" || M.sequelize !== banco)
      throw Error("Modelo Sequelize obrigatório inválido ou ausente: " + name);
    modelos[name] = M;
  }
  ERP = modelos;
  const db = ERP.sequelize,
    q = db.getQueryInterface(),
    legado = legadoModelo(db),
    C = require("./catalogos"),
    Catalogo = C.modelo(db),
    resultado = {
      aplicado: aplicar,
      estruturas: [],
      pendentes: {},
      recuperados: {},
      enviosBloqueados: 0,
    };
  async function guardar(origem, id, dados, motivo) {
    const chave = crypto
      .createHash("sha256")
      .update(origem + ":" + id)
      .digest("hex");
    await legado.findOrCreate({
      where: { chave },
      defaults: {
        origem,
        registro: String(id).slice(0, 120),
        dados: JSON.parse(JSON.stringify(dados)),
        motivo,
      },
    });
  }
  for (const name of nomes) {
    const M = ERP[name];
    if (!M) throw Error("Modelo obrigatório ausente: " + name);
    const table = M.getTableName();
    let schema;
    try {
      schema = await q.describeTable(table);
    } catch (e) {
      if (!/no such table|doesn't exist|unknown table/i.test(e.message))
        throw e;
      if (aplicar) {
        await M.sync();
        schema = await q.describeTable(table);
      } else {
        resultado.estruturas.push({ tabela: table, criar: true });
        continue;
      }
    }
    const campo = Object.keys(schema).find(
      (x) => x.toLowerCase() === "empresa_id",
    );
    if (!campo) {
      resultado.estruturas.push({ tabela: table, adicionar: "empresa_id" });
      if (aplicar)
        await q.addColumn(table, "empresa_id", {
          type: D.INTEGER,
          allowNull: true,
        });
    }
    const [rows] = await db.query(
      "SELECT COUNT(*) AS total FROM " +
        q.queryGenerator.quoteTable(table) +
        (campo || aplicar
          ? " WHERE " +
            q.queryGenerator.quoteIdentifier(campo || "empresa_id") +
            " IS NULL"
          : ""),
    );
    resultado.pendentes[name] = Number(rows[0].total);
    if (aplicar) {
      const indexes = await q.showIndex(table);
      for (const ix of indexes) {
        const fields = ix.fields.map((x) => x.attribute || x.name);
        if (
          ix.unique &&
          !ix.primary &&
          !fields.includes("empresa_id") &&
          ((["GrupoCliente", "Porte"].includes(name) &&
            fields.length === 1 &&
            fields[0] === "nome") ||
            (["Raca", "Pelagem"].includes(name) &&
              fields.includes("nome") &&
              fields.includes("tipo")))
        )
          await q.removeIndex(table, ix.name);
      }
      const fields = ["GrupoCliente", "Porte"].includes(name)
        ? ["empresa_id", "nome"]
        : ["Raca", "Pelagem"].includes(name)
          ? ["empresa_id", "nome", "tipo"]
          : ["empresa_id"];
      const existentes = await q.showIndex(table);
      if (
        !existentes.some(
          (i) =>
            JSON.stringify(i.fields.map((x) => x.attribute || x.name)) ===
            JSON.stringify(fields),
        )
      )
        await q.addIndex(table, fields, {
          name: ("mt_" + String(table) + "_" + fields.join("_")).slice(0, 63),
          unique: fields.length > 1,
        });
    }
  }
  const B = require("../importacao/modelos");
  if (aplicar) {
    await legado.sync();
    await Catalogo.sync();
    await B.preparar();
    const schema = await q.describeTable(B.Centro.getTableName());
    if (!schema.ativo)
      await q.addColumn(B.Centro.getTableName(), "ativo", {
        type: D.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      });
  } else {
    try {
      const schema = await q.describeTable(B.Centro.getTableName());
      if (!schema.ativo)
        resultado.estruturas.push({
          tabela: B.Centro.getTableName(),
          adicionar: "ativo",
        });
    } catch {
      resultado.estruturas.push({
        tabela: B.Centro.getTableName(),
        criar: true,
      });
    }
    return resultado;
  }
  // Cópias de segurança lógicas dos registros sem dono. Sem atribuir pela ordem/id da empresa.
  for (const name of nomes) {
    for await (const row of lotes(ERP[name], { empresa_id: null }))
      await guardar(
        ERP[name].getTableName(),
        row.id,
        row.toJSON(),
        "Proprietário não comprovado. Registro não exposto pelas APIs privadas.",
      );
  }
  const U = require("./usuarios");
  for (const name of ["MovimentoCaixa", "PagamentoCaixa", "UserFilter"]) {
    let n = 0;
    for await (const row of lotes(ERP[name], { empresa_id: null })) {
      let emp = null;
      if (name === "MovimentoCaixa" && row.caixaId) {
        const caixa = await ERP.Caixa.findByPk(row.caixaId);
        emp = caixa?.empresa_id;
        if (row.usuarioId) {
          const u = await ERP.Usuario.findByPk(row.usuarioId);
          if (!U.membros(u).includes(Number(emp))) emp = null;
        }
      }
      if (name === "PagamentoCaixa") {
        const cliente = await ERP.Cliente.findByPk(row.cliente_id);
        emp = cliente?.empresa_id;
        if (row.pet_id) {
          const pet = await ERP.Pet.findByPk(row.pet_id);
          if (
            !pet ||
            Number(pet.cliente_id) !== Number(cliente?.id) ||
            Number(pet.empresa_id) !== Number(emp)
          )
            emp = null;
        }
      }
      if (name === "UserFilter") {
        const u = await ERP.Usuario.findByPk(row.usuarioId),
          ids = U.membros(u);
        if (ids.length === 1) emp = ids[0];
      }
      if (Number.isSafeInteger(Number(emp)) && Number(emp) > 0) {
        await row.update({ empresa_id: Number(emp) });
        n++;
      }
    }
    resultado.recuperados[name] = n;
  }
  // Revisão manual opcional, validada: nenhuma empresa é inventada pelo migrador.
  for (const item of mapa) {
    const M = ERP[item.modelo];
    if (!nomes.includes(item.modelo) || !M)
      throw Error("Modelo não permitido no mapa.");
    const emp = Number(item.empresa_id);
    if (
      !Number.isSafeInteger(emp) ||
      emp < 1 ||
      !(await ERP.Empresa.findByPk(emp))
    )
      throw Error("Empresa inválida no mapa.");
    const row = await M.findByPk(item.id);
    if (!row) throw Error("Registro do mapa não encontrado.");
    if (row.empresa_id != null && Number(row.empresa_id) !== emp)
      throw Error(
        "Mapa não pode transferir registro já pertencente a outra empresa.",
      );
    await guardar(
      "mapa:" + M.getTableName(),
      row.id,
      row.toJSON(),
      "Atribuição explícita revisada pelo operador.",
    );
    await row.update({ empresa_id: emp });
  }
  // Nome de grupo presente no próprio cadastro é dado dessa empresa. Criar só o nome, sem copiar metadados globais de autoria desconhecida.
  let grupos = 0;
  const clientes = await ERP.Cliente.findAll({
    where: { empresa_id: { [Op.gt]: 0 }, grupo_cliente: { [Op.ne]: null } },
    attributes: ["empresa_id", "grupo_cliente"],
    group: ["empresa_id", "grupo_cliente"],
    raw: true,
  });
  for (const cli of clientes) {
    const nome = String(cli.grupo_cliente || "").trim();
    if (!nome) continue;
    const [, created] = await ERP.GrupoCliente.findOrCreate({
      where: { empresa_id: cli.empresa_id, nome },
      defaults: { descricao: "", cor: "#007bff" },
    });
    if (created) grupos++;
  }
  resultado.recuperados.gruposPorVinculo = grupos;
  // Unidades e marcas já usadas podem ser reconstruídas apenas a partir do produto da própria empresa.
  for (const campo of ["marca", "unidade"]) {
    const rows = await ERP.Produto.findAll({
      where: { empresa_id: { [Op.gt]: 0 }, [campo]: { [Op.ne]: null } },
      attributes: ["empresa_id", campo],
      group: ["empresa_id", campo],
      raw: true,
    });
    for (const row of rows) {
      const valor = String(row[campo] || "").trim();
      if (!valor) continue;
      await Catalogo.findOrCreate({
        where: {
          empresa_id: row.empresa_id,
          tipo: campo === "marca" ? "marcas" : "unidades",
          chave: C.chave(valor),
        },
        defaults: {
          ativo: true,
          dados:
            campo === "marca"
              ? { nome: valor }
              : {
                  unidade: valor,
                  descricao: valor,
                  pesavel: /^(kg|g|l|ml)$/i.test(valor),
                },
        },
      });
    }
  }
  // Filas antigas sem empresa ou com referências cruzadas são preservadas na quarentena e deixam de ser elegíveis para disparo.
  if (ERP.EnvioAgendado) {
    for await (const row of lotes(ERP.EnvioAgendado, {
      status: { [Op.in]: ["pendente", "enviando"] },
    })) {
      const emp = Number(row.empresaId);
      let valido = Number.isSafeInteger(emp) && emp > 0;
      let ctx = row.contexto;
      if (typeof ctx === "string") {
        try {
          ctx = JSON.parse(ctx);
        } catch {
          valido = false;
        }
      }
      if (valido && row.mensagemAutomaticaId) {
        const m = await ERP.MensagemAutomatica.findOne({
          where: { id: row.mensagemAutomaticaId, empresaId: emp },
        });
        valido = !!m;
      }
      for (const [campo, Model] of [
        ["clienteId", ERP.Cliente],
        ["petId", ERP.Pet],
        ["agendamentoId", ERP.Agendamento],
      ])
        if (valido && ctx?.[campo])
          valido = !!(await Model.findOne({
            where: { id: ctx[campo], empresa_id: emp },
          }));
      if (!valido) {
        await guardar(
          "EnvioAgendado",
          row.id,
          row.toJSON(),
          "Fila sem proprietário válido ou referência entre empresas.",
        );
        await row.update({ status: "cancelado" });
        resultado.enviosBloqueados++;
      }
    }
  }
  for (const name of nomes)
    resultado.pendentes[name] = await ERP[name].count({
      where: { empresa_id: null },
    });
  return resultado;
}
module.exports = { executar, nomes, legadoModelo };
