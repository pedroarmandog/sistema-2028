"use strict";
const { Op } = require("sequelize"),
  V = require("./validacao");
const UFS = new Set(
  "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(
    " ",
  ),
);
// Compatibilidade com os mesmos nomes administrativos e formatos de permissões
// já usados no ERP. Formato inválido não concede acesso.
const lista = (valor) => {
  let d = valor;
  for (let i = 0; i < 3 && typeof d === "string"; i++) {
    try {
      d = JSON.parse(d);
    } catch {
      return [];
    }
  }
  if (Array.isArray(d)) return d.every((x) => typeof x === "string") ? d : [];
  if (
    d &&
    typeof d === "object" &&
    Object.values(d).every((x) => typeof x === "boolean")
  )
    return Object.keys(d).filter((k) => d[k] === true);
  return [];
};
const PAPEIS_ADMIN = new Set([
  "admin",
  "administrador",
  "administradores",
  "acessototal",
  "master",
]);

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
  const admin = (u) =>
    PAPEIS_ADMIN.has(
      String(u?.grupoUsuario || "")
        .normalize("NFD")
        .replace(/[^a-zA-Z]/g, "")
        .toLowerCase(),
    );
  async function permitir(ctx, acao = "ler") {
    const u = await usuario(ctx),
      perms = lista(u.permissoes);
    const habilitado = await m.Autor.findOne({
      where: { empresa_id: ctx.empresaId, usuario_id: ctx.id, ativo: true },
    });
    const acesso = await m.Cadastro.findOne({
      where: {
        empresa_id: ctx.empresaId,
        tipo: "acesso",
        chave: String(ctx.id),
        ativo: true,
      },
    });
    const extras = V.json(acesso?.dados).permissoes || [];
    if (
      !admin(u) &&
      !perms.includes("clinica." + acao) &&
      !perms.includes("clinica") &&
      !extras.includes(acao) &&
      !habilitado
    )
      throw V.falha("Sem permissão clínica para esta ação.", 403);
    return u;
  }
  async function gestor(ctx) {
    const u = await usuario(ctx);
    if (!admin(u) && !lista(u.permissoes).includes("clinica.configurar"))
      throw V.falha("Configuração restrita ao gestor autorizado.", 403);
    return u;
  }
  async function veterinario(ctx, transaction) {
    await permitir(ctx, "registrar");
    const a = await m.Autor.findOne({
      where: { empresa_id: ctx.empresaId, usuario_id: ctx.id, ativo: true },
      transaction,
    });
    if (!a)
      throw V.falha(
        "Vincule seu usuário a um médico-veterinário ativo com CRMV e UF nas configurações clínicas.",
        403,
      );
    const prof = await ERP.Profissional.findOne({
      where: {
        id: a.profissional_id,
        empresa_id: ctx.empresaId,
        status: "ativo",
      },
      transaction,
    });
    if (!prof || !String(prof.crmv || "").trim() || !UFS.has(a.uf))
      throw V.falha("Identificação profissional incompleta.", 403);
    return {
      id: prof.id,
      nome: prof.nome,
      crmv: String(prof.crmv),
      uf: a.uf,
      especialidade: prof.especialidade || "",
    };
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
  return { usuario, admin, permitir, gestor, veterinario, proprio, paciente };
}
module.exports = { criar, UFS };
