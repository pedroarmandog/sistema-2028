"use strict";
const { Op } = require("sequelize"),
  D = require("./marketingDatas");
async function processar({
  ERP,
  disparar,
  garantirTemplate,
  agora = new Date(),
  empresaId,
} = {}) {
  const base = {
    ativo: true,
    status: "ativo",
    data_proximo_disparo: {
      [Op.lt]: D.instante(D.somar(D.hoje(agora), 1), "00:00"),
    },
    ...(empresaId ? { empresa_id: Number(empresaId) } : {}),
  };
  const rows = await ERP.ProdutoLembreteRecorrente.findAll({
    where: base,
    order: [
      ["data_proximo_disparo", "ASC"],
      ["id", "ASC"],
    ],
    limit: 500,
  });
  let enfileirados = 0,
    erros = 0;
  for (const row of rows)
    try {
      const emp = Number(row.empresa_id);
      if (!Number.isSafeInteger(emp) || emp < 1) continue;
      await garantirTemplate(emp);
      await require("./clientePortal/agenda").serializar(
        ERP,
        emp,
        async (transaction) => {
          const l = await ERP.ProdutoLembreteRecorrente.findOne({
            where: {
              id: row.id,
              empresa_id: emp,
              ativo: true,
              status: "ativo",
            },
            transaction,
          });
          if (
            !l ||
            !l.data_proximo_disparo ||
            D.hoje(l.data_proximo_disparo) > D.hoje(agora)
          )
            return;
          const c = await ERP.Cliente.findOne({
            where: { id: l.cliente_id, empresa_id: emp, ativo: true },
            transaction,
          });
          if (!c?.telefone) return;
          const template = await ERP.MensagemAutomatica.findOne({
            where: { empresaId: emp, tipo: "produto_recorrente", ativo: true },
            transaction,
          });
          if (!template) return;
          const dias = Number(l.dias_lembrete);
          if (!Number.isInteger(dias) || dias < 1 || dias > 3650)
            throw Error("Intervalo de produto recorrente inválido.");
          const pet = await ERP.Pet.findOne({
            where: {
              cliente_id: c.id,
              [Op.or]: [{ empresa_id: emp }, { empresa_id: null }],
            },
            attributes: ["id", "nome"],
            transaction,
          });
          const ciclo = D.hoje(l.data_proximo_disparo),
            vars = {
              nome_tutor: c.nome,
              nome_pet: pet?.nome || "seu pet",
              produto_nome: l.produto_nome,
              dias: String(dias),
            };
          const envio = await disparar(
            "produto_recorrente",
            vars,
            c.telefone,
            null,
            {
              clienteId: c.id,
              lembreteId: l.id,
              diasAntes: 0,
              cicloData: `produto:${l.id}:${ciclo}`,
              disparoData: D.hoje(agora),
            },
            emp,
            { transaction },
          );
          if (!envio || envio.status === "cancelado" || envio.status === "erro")
            return;
          const distancia = Math.floor(
              (+new Date(D.hoje(agora)) - +new Date(ciclo)) / 86400000,
            ),
            proxima = D.somar(ciclo, (Math.floor(distancia / dias) + 1) * dias);
          await l.update(
            {
              ultima_execucao: agora,
              data_proximo_disparo: D.instante(proxima, "09:00"),
            },
            { transaction },
          );
          enfileirados++;
        },
      );
    } catch (e) {
      erros++;
      console.warn("[ProdutoLembrete] Ciclo preservado:", e.name);
    }
  return { enfileirados, erros };
}
module.exports = { processar };
