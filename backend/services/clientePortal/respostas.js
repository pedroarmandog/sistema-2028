"use strict";
const V = require("./validacao");
const { Op } = require("sequelize");
function criarRespostas({ ERP, m, eventos }) {
  const M = require("./alertasModelos").modelos(ERP.sequelize).Resposta;
  async function registrar(p, acao, transaction) {
    const o = { transaction, logging: false }, proposta = V.json(p.proposta);
    if (!proposta.id) return;
    const [pet, cli] = await Promise.all([
      ERP.Pet.findOne({ where: { id: p.pet_id, cliente_id: p.cliente_id, [Op.or]: [{ empresa_id: p.empresa_id }, { empresa_id: null }] }, ...o }),
      ERP.Cliente.findOne({ where: { id: p.cliente_id, empresa_id: p.empresa_id }, ...o }),
    ]);
    const itens = V.json(p.servicos, []);
    await M.findOrCreate({ where: { id: V.hash(p.empresa_id + ":" + p.id + ":" + proposta.id) }, defaults: {
      empresa_id: p.empresa_id, solicitacao_id: p.id,
      dados: { aceita: acao === "aceitar_proposta", pet: pet?.nome || "Pet", cliente: cli?.nome || "Tutor", servico: itens.length ? itens.map(s => s.nome).join(" + ") : p.servico_nome, data: proposta.data, hora: proposta.hora, foto: pet?.foto_url ? "/api/cliente-portal/pets/" + p.pet_id + "/foto" : null, agendamentoId: p.agendamento_id || null },
    }, ...o });
  }
  async function pendentes(emp) {
    const rows = await M.findAll({ where: { empresa_id: emp, ciente_em: null }, order: [["createdAt", "ASC"], ["id", "ASC"]], limit: 100, logging: false });
    return rows.map(r => ({ id: r.id, ...V.json(r.dados), criadoEm: r.createdAt }));
  }
  async function ciente(emp, usuario, id) {
    if (!/^[a-f0-9]{64}$/.test(id)) throw V.falha("Resposta não encontrada.", 404);
    return require("./agenda").serializar(ERP, emp, async transaction => {
      const o = { transaction, logging: false }, row = await M.findOne({ where: { empresa_id: emp, id }, ...o });
      if (!row) throw V.falha("Resposta não encontrada.", 404);
      if (!row.ciente_em) {
        await row.update({ ciente_em: new Date(), ciente_por: usuario }, o);
        await eventos.gestor(emp, null, "resposta_ciente", "Resposta do tutor visualizada.", { respostaId: id }, "resposta-ciente:" + id, transaction);
        await eventos.auditar(emp, { tipo: "gestor", id: usuario }, "resposta_ciente", id, ["ciente_em"], transaction);
      }
      return { ok: true, id };
    });
  }
  return { registrar, pendentes, ciente };
}
module.exports = { criarRespostas };
