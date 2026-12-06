"use strict";
const { Op } = require("sequelize"),
  V = require("./validacao");
const UFS = new Set(
  "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(
    " ",
  ),
);
function criar(ERP, m) {
  async function usuario(ctx) {
    const u = await ERP.Usuario.findByPk(V.inteiro(ctx.id));
    if (
      !u ||
      !require("../services/multiempresa/usuarios")
        .membros(u)
        .includes(V.inteiro(ctx.empresaId)) ||
      u.ativo === false ||
      u.ativo === "nao"
    )
      throw V.falha("Acesso não autorizado.", 403);
    return u;
  }
  // Clínica disponível a todos os usuários autenticados da própria empresa.
  // Não consultar plano, grupo, permissoes ou cadastros de acesso clínico.
  const permitir = (ctx) => usuario(ctx);
  const gestor = (ctx) => usuario(ctx);
  async function autor(ctx, transaction) {
    const u = await usuario(ctx);
    const a = await m.Autor.findOne({
      where: { empresa_id: ctx.empresaId, usuario_id: ctx.id, ativo: true },
      transaction,
    });
    const prof = a
      ? await ERP.Profissional.findOne({
          where: {
            id: a.profissional_id,
            empresa_id: ctx.empresaId,
            status: "ativo",
          },
          transaction,
        })
      : null;
    if (prof)
      return {
        id: prof.id,
        nome: prof.nome,
        crmv: prof.crmv ? String(prof.crmv) : null,
        uf: a.uf || null,
        especialidade: prof.especialidade || "",
        usuarioId: u.id,
        tipo: "profissional",
      };
    return {
      id: null,
      nome: u.nome || u.usuario,
      crmv: null,
      uf: null,
      usuarioId: u.id,
      tipo: "usuario",
    };
  }
  // Identificação dos documentos, não autorização por papel ou plano.
  async function veterinario(ctx, transaction) {
    const p = await autor(ctx, transaction);
    if (!p.crmv?.trim() || !UFS.has(p.uf))
      throw V.falha(
        "Complete a identificação do profissional (CRMV e UF) nas configurações clínicas para emitir este documento.",
        422,
      );
    return p;
  }
  async function proprio(Model, emp, id, transaction) {
    const row = await Model.findOne({
      where: { id, empresa_id: V.inteiro(emp) },
      transaction,
    });
    if (!row) throw V.falha("Registro não encontrado.", 404);
    return row;
  }
  async function paciente(emp, id, transaction) {
    const p = await ERP.Pet.findOne({
      where: {
        id: V.inteiro(id),
        [Op.or]: [{ empresa_id: emp }, { empresa_id: null }],
      },
      transaction,
    });
    if (!p) throw V.falha("Paciente não encontrado.", 404);
    const c = await ERP.Cliente.findOne({
      where: { id: p.cliente_id, empresa_id: emp },
      transaction,
    });
    if (!c) throw V.falha("Paciente não encontrado.", 404);
    return { pet: p, cliente: c };
  }
  return { usuario, permitir, gestor, autor, veterinario, proprio, paciente };
}
module.exports = { criar, UFS };
