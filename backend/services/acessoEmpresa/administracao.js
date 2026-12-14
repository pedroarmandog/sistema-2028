"use strict";
const { empresaDoPainel } = require("./vinculo"),
  { hoje, somarDias } = require("./datas");
const erro = (m, status) => Object.assign(Error(m), { status });
function criar(ERP, { invalidar = () => {}, agora = () => new Date() } = {}) {
  async function alterar(id, acao, body = {}) {
    if (!/^[1-9]\d*$/.test(String(id)) || !Number.isSafeInteger(Number(id)))
      throw erro("Empresa não encontrada", 404);
    await require("./modelo").preparar(ERP.sequelize);
    const result = await ERP.sequelize.transaction(async (transaction) => {
      const empresa = await ERP.EmpresaPainel.findByPk(id, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!empresa) throw erro("Empresa não encontrada", 404);
      const sistema = await empresaDoPainel(ERP, empresa, transaction),
        dia = hoje(agora());
      let pagamento = null;
      if (acao === "bloquear") {
        await empresa.update({ status: "BLOQUEADO" }, { transaction });
        await sistema.update({ ativa: false, ativo: false }, { transaction });
      } else {
        const vigente =
          empresa.status === "ATIVO" && empresa.data_vencimento >= dia;
        const registrar = acao === "pagamento" || !vigente;
        const data = registrar ? somarDias(dia, 30) : empresa.data_vencimento;
        await empresa.update(
          { status: "ATIVO", data_vencimento: data },
          { transaction },
        );
        await sistema.update({ ativa: true, ativo: true }, { transaction });
        if (registrar)
          pagamento = await ERP.PagamentoPainel.create(
            {
              empresa_id: empresa.id,
              valor: body.valor || empresa.valor_mensalidade,
              data_pagamento: dia,
              status: "PAGO",
              observacao:
                body.observacao ||
                (acao === "pagamento"
                  ? "Pagamento registrado manualmente"
                  : "Reativação pelo painel admin"),
            },
            { transaction },
          );
      }
      return { empresa, pagamento, empresaSistemaId: sistema.id };
    });
    invalidar(result.empresaSistemaId);
    return result;
  }
  return { alterar };
}
module.exports = { criar };
