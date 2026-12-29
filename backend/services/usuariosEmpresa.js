"use strict";
// Regras do módulo Usuários. O Admin da plataforma continua em /api/admin.
const { Op } = require("sequelize");
const bcrypt = require("bcryptjs");
const S = require("./multiempresa/contexto");
const U = require("./multiempresa/usuarios");
const ERP = require("../models");
const PERFIS = ["Acesso Total", "Administradores", "Usuários"];
const normalizar = (v) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
const administrador = (u) =>
  [
    "admin",
    "administrador",
    "administradores",
    "master",
    "acesso total",
  ].includes(normalizar(u?.grupoUsuario));
function permissoes(u) {
  let p = u?.permissoes;
  if (typeof p === "string") {
    try {
      p = JSON.parse(p);
    } catch {
      p = [];
    }
  }
  return Array.isArray(p)
    ? p
    : p && typeof p === "object"
      ? Object.keys(p).filter((k) => p[k] === true)
      : [];
}
const gerencia = (u) =>
  administrador(u) ||
  permissoes(u).some((p) =>
    [
      "configuracao.usuario",
      "configuracao.usuarios",
      "usuario.gerenciar",
    ].includes(p),
  );
const ativo = (u) =>
  ![false, 0, "0", "false", null, undefined].includes(u?.ativo);
const invalidar = (id) =>
  require("../middleware/authUser").invalidateUserCache(id);
async function usuarios(emp, transaction) {
  return (
    await ERP.Usuario.findAll({
      where: U.filtro(ERP.Usuario, emp),
      order: [["id", "ASC"]],
      transaction,
    })
  ).filter((u) => U.membros(u).includes(emp));
}
async function bloquearEmpresa(emp, transaction) {
  const e = await ERP.Empresa.findByPk(emp, {
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  if (!e) throw S.falha("Empresa não encontrada.", 404);
  return e;
}
// Recupera apenas o primeiro cadastro legado identificável pelo instante de criação.
// Não cria usuário, não muda senha e não promove contas compartilhadas ou personalizadas.
async function repararInicial(emp) {
  const promovido = await ERP.sequelize.transaction(async (transaction) => {
    const e = await bloquearEmpresa(emp, transaction),
      lista = await usuarios(emp, transaction);
    if (lista.some((u) => ativo(u) && administrador(u))) return;
    const primeiro = lista[0];
    const intervalo = Math.abs(
      new Date(primeiro?.createdAt).getTime() - new Date(e.createdAt).getTime(),
    );
    if (
      primeiro &&
      ativo(primeiro) &&
      U.membros(primeiro).length === 1 &&
      normalizar(primeiro.grupoUsuario) === "usuario" &&
      permissoes(primeiro).length === 0 &&
      Number.isFinite(intervalo) &&
      intervalo <= 5 * 60 * 1000
    ) {
      await primeiro.update(
        { grupoUsuario: "Administradores" },
        { transaction },
      );
      return primeiro.id;
    }
  });
  if (promovido) invalidar(promovido);
}
async function ator(req, transaction) {
  const u = await ERP.Usuario.findByPk(req.user.id, { transaction });
  if (!u || !ativo(u) || !U.membros(u).includes(S.empresa(req)))
    throw S.falha("Acesso não autorizado.", 403);
  return u;
}
async function contexto(req) {
  const emp = S.empresa(req);
  await repararInicial(emp);
  const u = await ator(req),
    empresa = await ERP.Empresa.findByPk(emp, { attributes: ["id", "nome"] });
  const profissionais =
    gerencia(u) && ERP.Profissional
      ? await ERP.Profissional.findAll({
          where: { empresa_id: emp },
          attributes: ["id", "nome"],
          order: [["nome", "ASC"]],
        })
      : [];
  return {
    usuario: U.dto(u, emp),
    empresa,
    podeGerenciar: gerencia(u),
    podeAlterarPermissoes: administrador(u),
    perfis: administrador(u) ? PERFIS : ["Usuários"],
    profissionais,
  };
}
async function listar(req) {
  const ctx = await contexto(req),
    emp = S.empresa(req);
  let rows = ctx.podeGerenciar ? await usuarios(emp) : [await ator(req)];
  const q = normalizar(req.query.busca).slice(0, 200),
    status = req.query.status;
  rows = rows.filter(
    (u) =>
      (!q ||
        [u.id, u.nome, u.usuario, u.grupoUsuario].some((v) =>
          normalizar(v).includes(q),
        )) &&
      (!status ||
        (status === "ativo"
          ? ativo(u)
          : status === "inativo"
            ? !ativo(u)
            : false)),
  );
  rows.sort(
    (a, b) =>
      String(a.nome).localeCompare(String(b.nome), "pt-BR") || a.id - b.id,
  );
  if (req.query.paginado !== "1") return rows.map((u) => U.dto(u, emp));
  const total = rows.length,
    tamanho = [10, 25, 50, 100].includes(Number(req.query.tamanho))
      ? Number(req.query.tamanho)
      : 50;
  const pagina = Math.min(
    Math.max(1, parseInt(req.query.pagina, 10) || 1),
    Math.max(1, Math.ceil(total / tamanho)),
  );
  return {
    usuarios: rows
      .slice((pagina - 1) * tamanho, pagina * tamanho)
      .map((u) => U.dto(u, emp)),
    total,
    pagina,
    tamanho,
    podeGerenciar: ctx.podeGerenciar,
  };
}
async function buscar(req) {
  await repararInicial(S.empresa(req));
  const a = await ator(req);
  if (Number(req.params.id) !== Number(a.id) && !gerencia(a))
    throw S.falha("Sem permissão para consultar outras contas.", 403);
  return U.dto(await alvo(req), S.empresa(req));
}
async function alvo(req, transaction) {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1)
    throw S.falha("Usuário não encontrado.", 404);
  const u = await ERP.Usuario.findByPk(id, { transaction });
  if (!u || !U.membros(u).includes(S.empresa(req)))
    throw S.falha("Usuário não encontrado.", 404);
  return u;
}
function texto(v, campo) {
  if (typeof v !== "string" || !v.trim() || v.trim().length > 255)
    throw S.falha(`${campo} é obrigatório e deve ter até 255 caracteres.`);
  return v.trim();
}
function senhaValida(v) {
  if (
    typeof v !== "string" ||
    !v.trim() ||
    v.length < 6 ||
    Buffer.byteLength(v, "utf8") > 72
  )
    throw S.falha(
      "A senha deve ter pelo menos 6 caracteres e no máximo 72 bytes.",
    );
  return v;
}
function perfil(v) {
  const p = PERFIS.find((p) => normalizar(p) === normalizar(v));
  if (!p) throw S.falha("Selecione um perfil de acesso válido.");
  return p;
}
function status(v) {
  if (v === true || v === 1 || v === "sim") return true;
  if (v === false || v === 0 || v === "nao" || v === "não") return false;
  throw S.falha("Informe um status válido.");
}
async function dados(req, a, u, transaction) {
  const body = req.body || {},
    emp = S.empresa(req),
    novo = !u,
    proprio = u && Number(a.id) === Number(u.id),
    admin = administrador(a),
    d = {};
  if (!proprio && !gerencia(a))
    throw S.falha("Sem permissão para gerenciar usuários.", 403);
  if (u && U.membros(u).length > 1) {
    if (!proprio)
      throw S.falha(
        "Conta compartilhada: a gestão de outra pessoa exige o Admin central.",
        403,
      );
    if (
      ["grupoUsuario", "ativo", "profissionalId", "permissoes"].some(
        (k) => body[k] !== undefined,
      )
    )
      throw S.falha(
        "Esta conta tem acesso a mais de uma empresa. Edite seu nome, login ou senha; perfil e status exigem gestão central.",
        403,
      );
  }
  if (u && !admin && administrador(u) && !proprio)
    throw S.falha(
      "Somente um administrador pode alterar outra conta administrativa.",
      403,
    );
  for (const k of ["nome", "usuario"])
    if (novo || body[k] !== undefined)
      d[k] = texto(body[k], k === "nome" ? "Nome" : "Login");
  if (d.usuario) d.usuario = d.usuario.toLowerCase();
  if (d.usuario) {
    const where = ERP.sequelize.where(
      ERP.sequelize.fn("LOWER", ERP.sequelize.col("usuario")),
      d.usuario.toLowerCase(),
    );
    const existente = await ERP.Usuario.findOne({ where, transaction });
    if (existente && Number(existente.id) !== Number(u?.id))
      throw S.falha("Este login já está em uso. Escolha outro.", 409);
  }
  if (novo || body.grupoUsuario !== undefined) {
    d.grupoUsuario =
      u && body.grupoUsuario === u.grupoUsuario
        ? u.grupoUsuario
        : perfil(body.grupoUsuario ?? "Usuários");
    if (
      !admin &&
      (novo
        ? administrador(d)
        : normalizar(d.grupoUsuario) !== normalizar(u.grupoUsuario))
    )
      throw S.falha(
        "Somente um administrador pode alterar perfis de acesso.",
        403,
      );
  }
  if (novo || body.ativo !== undefined) {
    d.ativo = status(body.ativo ?? true);
    if (proprio && !gerencia(a) && d.ativo !== ativo(u))
      throw S.falha("Sem permissão para alterar o status da conta.", 403);
  }
  if (body.permissoes !== undefined) {
    if (!admin)
      throw S.falha("Somente um administrador pode alterar permissões.", 403);
    if (
      !Array.isArray(body.permissoes) ||
      body.permissoes.length > 500 ||
      body.permissoes.some(
        (p) => typeof p !== "string" || !/^[\w.:-]{1,120}$/.test(p),
      )
    )
      throw S.falha("Permissões inválidas.");
    d.permissoes = [...new Set(body.permissoes)];
  } else if (novo) d.permissoes = [];
  if (body.profissionalId !== undefined) {
    if (!gerencia(a)) {
      if (String(body.profissionalId || "") !== String(u?.profissionalId || ""))
        throw S.falha(
          "Sem permissão para alterar o vínculo profissional.",
          403,
        );
    } else {
      const id =
        body.profissionalId === "" || body.profissionalId === null
          ? null
          : Number(body.profissionalId);
      if (
        id !== null &&
        (!Number.isSafeInteger(id) ||
          id < 1 ||
          !(await ERP.Profissional.findOne({
            where: { id, empresa_id: emp },
            transaction,
          })))
      )
        throw S.falha("Profissional não encontrado nesta empresa.");
      d.profissionalId = id;
    }
  }
  const novaSenha =
    typeof body.senha === "string" && body.senha.trim() === ""
      ? undefined
      : body.senha;
  if (novo || novaSenha !== undefined) {
    d.senha = senhaValida(novaSenha);
    if (
      proprio &&
      (typeof body.senhaAtual !== "string" ||
        !(await bcrypt.compare(body.senhaAtual, u.senha)))
    )
      throw S.falha(
        "Informe sua senha atual corretamente para definir uma nova senha.",
        403,
      );
  }
  if (novo) d.empresas = [emp]; // O navegador nunca escolhe a empresa da conta.
  return d;
}
async function mutar(req, tipo) {
  const emp = S.empresa(req);
  await repararInicial(emp);
  const result = await ERP.sequelize.transaction(async (transaction) => {
    await bloquearEmpresa(emp, transaction); // Serializa a proteção do último administrador.
    const a = await ator(req, transaction),
      u = tipo === "criar" ? null : await alvo(req, transaction);
    if (tipo === "excluir") {
      if (!gerencia(a) || (!administrador(a) && administrador(u)))
        throw S.falha("Sem permissão para excluir esta conta.", 403);
      if (Number(u.id) === Number(a.id))
        throw S.falha("Você não pode excluir seu próprio acesso.", 409);
      if (U.membros(u).length > 1)
        throw S.falha(
          "Conta compartilhada deve ser gerenciada pelo Admin central.",
          403,
        );
    }
    const d = tipo === "excluir" ? null : await dados(req, a, u, transaction);
    if (
      u &&
      ativo(u) &&
      administrador(u) &&
      (tipo === "excluir" ||
        d.ativo === false ||
        (d.grupoUsuario !== undefined && !administrador(d)))
    ) {
      const outros = (await usuarios(emp, transaction)).filter(
        (x) => x.id !== u.id && ativo(x) && administrador(x),
      );
      if (!outros.length)
        throw S.falha(
          "A empresa precisa manter pelo menos um administrador ativo.",
          409,
        );
    }
    if (tipo === "excluir") {
      await u.destroy({ transaction });
      return { id: u.id, excluido: true };
    }
    const salvo = u
      ? await u.update(d, { transaction })
      : await ERP.Usuario.create(d, { transaction });
    // Desativa sessões existentes ao bloquear uma conta; senha nova invalida outras sessões rastreadas.
    if (ERP.SessaoAtiva && (d.ativo === false || d.senha !== undefined)) {
      const where = { usuario_id: salvo.id, ativo: true };
      if (
        d.ativo !== false &&
        Number(a.id) === Number(salvo.id) &&
        req.user.tokenHash
      )
        where.token_hash = { [Op.ne]: req.user.tokenHash };
      await ERP.SessaoAtiva.update(
        { ativo: false, encerrado_em: new Date() },
        { where, transaction },
      );
    }
    return U.dto(salvo, emp);
  });
  invalidar(result.id);
  return result;
}
module.exports = {
  contexto,
  listar,
  buscar,
  mutar,
  repararInicial,
  administrador,
  gerencia,
  senhaValida,
  texto,
};
