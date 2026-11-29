"use strict";
const { DataTypes: D } = require("sequelize");
function modelos(db) {
  const emp = { type: D.INTEGER, allowNull: false },
    id = { type: D.STRING(36), primaryKey: true, allowNull: false },
    json = { type: D.JSON, allowNull: false, defaultValue: {} },
    txt = { type: D.TEXT, allowNull: true };
  const definir = (n, attrs, indices = []) =>
    db.models["Pacotes" + n] ||
    db.define(
      "Pacotes" + n,
      { id, ...attrs },
      {
        tableName: "pacotes_" + n.toLowerCase(),
        indexes: [{ fields: ["empresa_id"] }, ...indices],
      },
    );
  const Config =
    db.models.PacotesConfig ||
    db.define(
      "PacotesConfig",
      {
        empresa_id: { ...emp, primaryKey: true },
        liberado: { type: D.BOOLEAN, defaultValue: false },
        ativo: { type: D.BOOLEAN, defaultValue: true },
        dados: json,
      },
      { tableName: "pacotes_config" },
    );
  return {
    Config,
    Plano: definir("Plano", {
      empresa_id: emp,
      nome: { type: D.STRING(160), allowNull: false },
      descricao: txt,
      valor: { type: D.DECIMAL(12, 2), allowNull: false },
      validade: { type: D.INTEGER, allowNull: false },
      renovavel: { type: D.BOOLEAN, defaultValue: true },
      ativo: { type: D.BOOLEAN, defaultValue: true },
      dados: json,
    }),
    Contrato: definir(
      "Contrato",
      {
        empresa_id: emp,
        cliente_id: { type: D.INTEGER, allowNull: false },
        pet_id: { type: D.INTEGER, allowNull: false },
        plano_id: { type: D.STRING(36), allowNull: false },
        anterior_id: { type: D.STRING(36), allowNull: true },
        inicio: { type: D.DATEONLY, allowNull: false },
        fim: { type: D.DATEONLY, allowNull: false },
        estado: { type: D.STRING(30), defaultValue: "ativo" },
        valor: { type: D.DECIMAL(12, 2), allowNull: false },
        venda_id: { type: D.INTEGER, allowNull: true },
        receber_id: { type: D.INTEGER, allowNull: true },
        chave: { type: D.STRING(100), allowNull: false },
        dados: json,
      },
      [
        { unique: true, fields: ["empresa_id", "chave"] },
        { fields: ["empresa_id", "pet_id", "fim"] },
        { unique: true, fields: ["anterior_id"] },
      ],
    ),
    Vinculo: definir(
      "Vinculo",
      {
        empresa_id: emp,
        contrato_id: { type: D.STRING(36), allowNull: false },
        agendamento_id: { type: D.INTEGER, allowNull: false },
        itens: json,
      },
      [
        { unique: true, fields: ["agendamento_id"] },
        { fields: ["empresa_id", "contrato_id"] },
      ],
    ),
    Atendimento: definir(
      "Atendimento",
      {
        empresa_id: emp,
        agendamento_id: { type: D.INTEGER, allowNull: false },
        cliente_id: { type: D.INTEGER, allowNull: false },
        pet_id: { type: D.INTEGER, allowNull: false },
        checkin: json,
        checkout: json,
        chegada: { type: D.DATE, allowNull: true },
        saida: { type: D.DATE, allowNull: true },
        estado: { type: D.STRING(20), defaultValue: "aberto" },
        relatorio: json,
        pdf: txt,
      },
      [{ unique: true, fields: ["agendamento_id"] }],
    ),
    Consumo: definir(
      "Consumo",
      {
        empresa_id: emp,
        contrato_id: { type: D.STRING(36), allowNull: false },
        atendimento_id: { type: D.STRING(36), allowNull: false },
        agendamento_id: { type: D.INTEGER, allowNull: false },
        servico_id: { type: D.STRING(64), allowNull: false },
        quantidade: { type: D.INTEGER, allowNull: false },
        saldo_apos: { type: D.INTEGER, allowNull: false },
        usuario_id: { type: D.INTEGER, allowNull: true },
        profissional: { type: D.STRING(160), allowNull: true },
        estornado: { type: D.BOOLEAN, defaultValue: false },
        justificativa: txt,
      },
      [
        { unique: true, fields: ["atendimento_id", "servico_id"] },
        { fields: ["empresa_id", "contrato_id"] },
      ],
    ),
    Evento: definir("Evento", {
      empresa_id: emp,
      usuario_id: { type: D.INTEGER, allowNull: true },
      acao: { type: D.STRING(80), allowNull: false },
      referencia: { type: D.STRING(64), allowNull: false },
      dados: json,
    }),
    Saida: definir(
      "Saida",
      {
        empresa_id: emp,
        chave: { type: D.STRING(150), allowNull: false },
        tipo: { type: D.STRING(20), allowNull: false },
        referencia: { type: D.STRING(36), allowNull: false },
        data: { type: D.DATE, allowNull: false },
        estado: { type: D.STRING(25), defaultValue: "pendente" },
        envio_id: { type: D.INTEGER, allowNull: true },
        tentativas: { type: D.INTEGER, defaultValue: 0 },
        erro: txt,
        dados: json,
      },
      [
        { unique: true, fields: ["empresa_id", "chave"] },
        { fields: ["estado", "data"] },
      ],
    ),
  };
}
async function migrar(db) {
  const m = modelos(db);
  for (const M of Object.values(m)) await M.sync();
  return m;
}
module.exports = { modelos, migrar };
