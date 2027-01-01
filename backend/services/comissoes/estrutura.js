"use strict";
// Preparação restrita à tabela nova; nunca executar sync global, alter ou force.
const estados = new WeakMap();
const CODIGO = "COMISSOES_ESTRUTURA_INDISPONIVEL";
function diagnostico(error) {
  const causa = error?.cause || error;
  return {
    tipo: causa?.name || "Error",
    codigo: causa?.original?.code || causa?.parent?.code || causa?.code || null,
    numero: causa?.original?.errno || causa?.parent?.errno || null,
    tabela: "comissao_regras_profissionais",
  };
}
function indisponivel(cause) {
  return Object.assign(
    new Error(
      "Não foi possível preparar as comissões. Tente novamente ou contate o administrador.",
    ),
    {
      status: 503,
      code: CODIGO,
      publica: true,
      cause,
    },
  );
}
async function verificar(Model, transaction) {
  await Model.findAll({
    attributes: Object.keys(Model.rawAttributes),
    limit: 0,
    transaction,
    logging: false,
  });
}
async function preparar(Model, { transaction } = {}) {
  if (!Model || typeof Model.sync !== "function") throw indisponivel();
  const existente = estados.get(Model);
  if (existente?.pronto) return Model;
  if (transaction) {
    // MySQL/TiDB: DDL pode efetuar commit implícito. Dentro de uma venda,
    // apenas conferir a tabela; sua criação ocorre antes da transação.
    try {
      await verificar(Model, transaction);
      return Model;
    } catch (e) {
      throw indisponivel(e);
    }
  }
  if (existente?.promise) return existente.promise;
  const estado = { pronto: false };
  estados.set(Model, estado);
  estado.promise = (async () => {
    try {
      await Model.sync({ force: false, alter: false, logging: false });
      await verificar(Model);
      estado.pronto = true;
      return Model;
    } catch (e) {
      estados.delete(Model);
      console.error("[Comissoes] Falha ao preparar estrutura", diagnostico(e));
      throw indisponivel(e);
    }
  })();
  return estado.promise;
}
module.exports = { preparar, diagnostico, CODIGO };
