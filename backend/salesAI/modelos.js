"use strict";
const { DataTypes: D } = require("sequelize");
function modelos(db) {
  const id = { type: D.STRING(36), primaryKey: true };
  const str = (n = 200) => ({
    type: D.STRING(n),
    allowNull: false,
    defaultValue: "",
  });
  const num = (v = 0) => ({
    type: D.INTEGER,
    allowNull: false,
    defaultValue: v,
  });
  const bool = (v = false) => ({
    type: D.BOOLEAN,
    allowNull: false,
    defaultValue: v,
  });
  const json = () => ({ type: D.JSON, allowNull: false, defaultValue: {} });
  const date = () => ({ type: D.DATE, allowNull: true });
  const define = (name, fields, indexes = []) =>
    db.models["SalesAI" + name] ||
    db.define(
      "SalesAI" + name,
      { id, ...fields },
      {
        tableName:
          "sales_ai_" +
          name.replace(/[A-Z]/g, (c, i) => (i ? "_" : "") + c.toLowerCase()),
        indexes,
        timestamps: true,
      },
    );
  return {
    Settings: define("Settings", {
      dados: json(),
      segredos: { type: D.TEXT, allowNull: true },
    }),
    Lead: define("Leads", {
      telefone: { ...str(20), unique: true },
      nome: str(),
      empresa: str(),
      cidade: str(),
      estado: str(2),
      segmento: str(),
      origem: str(),
      observacoes: { type: D.TEXT },
      historico: { type: D.TEXT },
      etiquetas: json(),
      etapa: { ...str(40), defaultValue: "novo" },
      interesse: str(30),
      autorizacao: { ...str(20), defaultValue: "pendente" },
      evidencia: str(500),
      pessoal: bool(),
      pausado: bool(true),
      modo: { ...str(15), defaultValue: "manual" },
      revisao: num(),
      ultimoContato: date(),
      ultimaEntrada: date(),
      ultimoEnvio: date(),
      proximoFollowup: date(),
      resumo: { type: D.TEXT },
      humano: bool(true),
    }),
    Conversation: define("Conversations", {
      jid: { ...str(100), unique: true },
      nome: str(),
      leadId: { type: D.STRING(36) },
      ultimaMensagem: date(),
      ultimoAutor: str(20),
      dados: json(),
    }),
    Message: define(
      "Messages",
      {
        chave: { ...str(120), unique: true },
        leadId: { type: D.STRING(36) },
        conversationId: { type: D.STRING(36) },
        direcao: str(15),
        texto: { type: D.TEXT },
        mediaId: { type: D.STRING(36) },
        estado: str(30),
        dados: json(),
      },
      [{ fields: ["leadId", "createdAt"] }],
    ),
    Campaign: define("Campaigns", {
      nome: str(),
      descricao: { type: D.TEXT },
      objetivo: str(80),
      estado: { ...str(20), defaultValue: "rascunho" },
      dados: json(),
      versao: num(1),
    }),
    Enrollment: define(
      "Enrollments",
      {
        campaignId: { type: D.STRING(36) },
        leadId: { type: D.STRING(36) },
        estado: str(20),
        revisao: num(),
        tentativas: num(),
        dados: json(),
      },
      [{ unique: true, fields: ["campaignId", "leadId"] }],
    ),
    Followup: define(
      "Followups",
      {
        chave: { ...str(160), unique: true },
        leadId: { type: D.STRING(36) },
        campaignId: { type: D.STRING(36) },
        enrollmentId: { type: D.STRING(36) },
        estado: { ...str(20), defaultValue: "pendente" },
        devido: date(),
        revisao: num(),
        tentativas: num(),
        cursor: num(),
        dados: json(),
      },
      [{ fields: ["estado", "devido"] }],
    ),
    Template: define("Templates", {
      nome: str(),
      categoria: str(),
      dados: json(),
    }),
    Media: define("Media", {
      nome: str(),
      categoria: str(),
      tipo: str(100),
      chave: { ...str(200), unique: true },
      tamanho: num(),
      sha256: str(64),
      voz: bool(),
    }),
    Auth: define(
      "WhatsappAuth",
      {
        tipo: str(40),
        chave: str(160),
        valor: { type: D.TEXT, allowNull: false },
      },
      [{ unique: true, fields: ["tipo", "chave"] }],
    ),
    Usage: define("Usage", {
      dia: { ...str(10), unique: true },
      requisicoes: num(),
      tokens: num(),
      reservados: num(),
      audioSegundos: num(),
      dados: json(),
    }),
    Log: define(
      "Logs",
      { evento: str(60), referencia: str(100), dados: json() },
      [{ fields: ["createdAt"] }],
    ),
    Lease: define("Leases", { dono: str(36), ate: date(), dados: json() }),
  };
}
module.exports = { modelos };
