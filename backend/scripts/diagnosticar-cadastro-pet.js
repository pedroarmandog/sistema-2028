"use strict";
// Diagnóstico somente leitura. Não retorna clientes, não cria pets e não prepara/migra tabelas.
(async () => {
  const ERP = require("../models"),
    { Op, literal } = require("sequelize"),
    originais = new Map(),
    logErro = console.error;
  let status = 200;
  try {
    let api;
    try {
      api = require("../services/codigosComerciais/servico");
      console.log("CODIGOS_COMERCIAIS_API:", typeof api.paraModel);
    } catch (e) {
      console.log("CODIGOS_COMERCIAIS_API:", e.code || e.name);
    }
    // Somente este processo: preserva a consulta real, mas impede retorno de registros.
    // O flag interno evita enriquecimento visual/escrita de códigos durante o diagnóstico.
    for (const metodo of ["count", "findAll"]) {
      const original = ERP.Cliente[metodo];
      originais.set(metodo, original);
      ERP.Cliente[metodo] = function (opcoes = {}) {
        return original.call(this, {
          ...opcoes,
          where: { [Op.and]: [opcoes.where || {}, literal("1 = 0")] },
          ...(metodo === "findAll" ? { limit: 0 } : {}),
          pethubCodigosInternos: true,
          logging: false,
        });
      };
    }
    console.error = (contexto, e) =>
      logErro(
        "ERRO_CADASTRO_PET_CLIENTES:",
        contexto,
        e?.original?.code || e?.parent?.code || e?.code || e?.name,
        e?.original?.sqlMessage || e?.parent?.sqlMessage || e?.message,
      );
    await require("../controllers/clienteController").getAllClientes(
      { user: { id: 0, empresaId: 1 }, query: {} },
      {
        set() {
          return this;
        },
        status(value) {
          status = value;
          return this;
        },
        json(body) {
          console.log(
            "RESULTADO_CADASTRO_PET_CLIENTES:",
            status,
            body.success
              ? "Consulta executada sem retornar dados de clientes."
              : body.error,
          );
          return this;
        },
      },
    );
    if (status >= 400) process.exitCode = 1;
  } catch (e) {
    logErro(
      "ERRO_DIAGNOSTICO_CADASTRO_PET:",
      e.original?.code || e.code || e.name,
      e.original?.sqlMessage || e.message,
    );
    process.exitCode = 1;
  } finally {
    for (const [metodo, original] of originais) ERP.Cliente[metodo] = original;
    console.error = logErro;
    await ERP.sequelize.close();
  }
})();
