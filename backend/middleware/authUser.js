const jwt = require("jsonwebtoken");
const crypto = require("crypto");

const JWT_SECRET = process.env.JWT_USER_SECRET || "";
const JWT_EXPIRES_IN = "30d"; // JWT de longa duração — a validade real é controlada por ultima_atividade no DB (30 dias de inatividade)

// Tempo máximo de inatividade de sessão — fonte única em acessosController
const { SESSAO_TIMEOUT_MS } = require("../controllers/acessosController");

// Cache simples em memória para usuários e status de empresa
const USER_CACHE = new Map(); // key: userId -> { user, expiresAt }
const USER_CACHE_TTL = Number(process.env.USER_CACHE_TTL_MS) || 10 * 1000; // 10s default (reduzido de 60s para garantir sincronização)

const EMPRESA_BLOCKED_CACHE = new Map(); // key: empresaId -> { blocked, expiresAt }
const EMPRESA_CACHE_TTL = Number(process.env.EMPRESA_CACHE_TTL_MS) || 10 * 1000; // 10s default (reduzido de 5min para garantir bloqueio/desbloqueio imediato)

/** Exportado para permitir invalidação externa (ex: ao bloquear/reativar pelo painel) */
function invalidateEmpresaCache(empresaId) {
  if (empresaId != null) {
    EMPRESA_BLOCKED_CACHE.delete(String(empresaId));
    console.log(
      `[authUser] Cache de empresa ${empresaId} invalidado manualmente`,
    );
  }
}

/**
 * Verifica se a empresa do usuário está BLOQUEADA ou VENCIDA na tabela empresas_painel.
 * Retorna true se bloqueada/vencida, false caso contrário.
 * CORREÇÃO CRÍTICA: Se CNPJ não estiver cadastrado na tabela empresas_painel,
 * faz fallback para o campo `ativa` da tabela empresas (bloqueio manual pelo sistema).
 * Também verifica vencimento em tempo real (não depende apenas do cron).
 */
async function isEmpresaBloqueada(empresaId) {
  if (!empresaId) return false;
  try {
    const { Empresa, EmpresaPainel, sequelize } = require("../models");

    // Buscar empresa do sistema e seu CNPJ
    const empresa = await Empresa.findByPk(empresaId, {
      attributes: ["cnpj", "ativa", "ativo"],
    });
    if (!empresa)
      throw Object.assign(Error("Empresa não encontrada."), {
        status: 403,
        semEmpresa: true,
      });

    // Se a empresa tem os campos ativa/ativo como false, já bloqueia direto
    if (empresa.ativa === false || empresa.ativo === false) {
      console.log(
        `[authUser] isEmpresaBloqueada: empresa ${empresaId} bloqueada via campos ativa/ativo`,
      );
      return true;
    }

    // Verificar na tabela empresas_painel pelo CNPJ
    if (empresa.cnpj) {
      const cnpjLimpo = empresa.cnpj.replace(/\D/g, "");
      if (cnpjLimpo) {
        const painel = await EmpresaPainel.findOne({
          where: {
            [require("sequelize").Op.or]: [
              { cnpj: cnpjLimpo },
              sequelize.where(
                sequelize.fn(
                  "REPLACE",
                  sequelize.fn(
                    "REPLACE",
                    sequelize.fn(
                      "REPLACE",
                      sequelize.fn("REPLACE", sequelize.col("cnpj"), ".", ""),
                      "/",
                      "",
                    ),
                    "-",
                    "",
                  ),
                  " ",
                  "",
                ),
                cnpjLimpo,
              ),
            ],
          },
          attributes: ["id", "status", "data_vencimento"],
        });

        if (painel) {
          // Verificação 1: Status explícito BLOQUEADO
          if (painel.status === "BLOQUEADO") return true;

          // Verificação 2: Vencimento em tempo real (independente do cron!)
          // Se a data de vencimento já passou e o status não é ATIVO (está VENCIDO)
          if (painel.data_vencimento) {
            const hoje = new Date().toISOString().split("T")[0];
            if (painel.data_vencimento < hoje && painel.status !== "ATIVO") {
              // Marcar como bloqueado em tempo real no banco
              await EmpresaPainel.update(
                { status: "BLOQUEADO" },
                {
                  where: {
                    id: painel.id,
                    status: {
                      [require("sequelize").Op.in]: ["VENCIDO", "ATIVO"],
                    },
                  },
                },
              );
              console.log(
                `[authUser] isEmpresaBloqueada: empresa ${empresaId} BLOQUEADA automaticamente por vencimento (${painel.data_vencimento})`,
              );
              return true;
            }
          }

          // Status VENCIDO também bloqueia
          if (painel.status === "VENCIDO") return true;

          return false;
        }
      }
    }

    // Nome não identifica uma empresa: nunca herdar bloqueio de um homônimo.
    // Fallback final: campos ativa/ativo da tabela empresas
    if (empresa.ativa === false || empresa.ativo === false) return true;

    return false;
  } catch (e) {
    console.warn("[authUser] Erro ao verificar bloqueio:", e && e.name);
    throw e;
  }
}

/**
 * Normaliza o campo `empresas` do usuário para retornar apenas o ID numérico.
 * Aceita dois formatos:
 *   - Array de números:  [3]
 *   - Array de objetos:  [{ id: "1", nome: "..." }]  (formato legado)
 *   - String JSON:       "[3]" ou "[{\"id\":\"1\"}]"  (caso Sequelize não auto-parse)
 */
function extractEmpresaId(empresas) {
  return (
    require("../services/multiempresa/usuarios").membros({ empresas })[0] ||
    null
  );
}

// Compartilha somente validações em andamento. Falhas não são cacheadas.
const EM_CURSO = new Map();
async function umaVez(chave, fn) {
  if (EM_CURSO.has(chave)) return EM_CURSO.get(chave);
  const p = Promise.resolve().then(fn);
  EM_CURSO.set(chave, p);
  try {
    return await p;
  } finally {
    if (EM_CURSO.get(chave) === p) EM_CURSO.delete(chave);
  }
}
function falhaAuth(code, mensagem, extra = {}) {
  return Object.assign(Error(mensagem), {
    status: 401,
    code,
    sessionInvalid: true,
    ...extra,
  });
}
function tokenRequest(req) {
  const h = req.headers?.authorization;
  return typeof h === "string" && h.startsWith("Bearer ")
    ? h.slice(7).trim()
    : process.env.REQUIRE_AUTH_HEADER === "1"
      ? null
      : req.cookies?.pethub_token || null;
}
async function validarSessao(req) {
  if (!JWT_SECRET)
    throw Object.assign(Error("Autenticação não configurada no servidor."), {
      status: 503,
      code: "AUTH_UNAVAILABLE",
    });
  const token = tokenRequest(req);
  if (!token) throw falhaAuth("AUTH_REQUIRED", "Não autenticado. Faça login.");
  let d;
  try {
    d = jwt.verify(token, JWT_SECRET, { algorithms: ["HS256"] });
  } catch (e) {
    if (e.name === "TokenExpiredError")
      throw falhaAuth("AUTH_EXPIRED", "Token expirado.", { expirado: true });
    if (["JsonWebTokenError", "NotBeforeError"].includes(e.name))
      throw falhaAuth("AUTH_INVALID", "Token inválido.");
    throw e;
  }
  if ((d.token_use && d.token_use !== "erp") || (!d.empresaId && d.email))
    throw falhaAuth("AUTH_INVALID", "Credencial não autoriza acesso ao ERP.");
  const id = Number(d.id);
  if (!Number.isSafeInteger(id) || id < 1)
    throw falhaAuth("AUTH_INVALID", "Token inválido.");
  const ERP = require("../models"),
    key = id + ":" + (d.empresaId || "legado"),
    now = Date.now();
  let user = USER_CACHE.get(key);
  if (!user || user.expiresAt <= now) {
    const dados = await umaVez("usuario:" + key, async () => {
      const u = await ERP.Usuario.findByPk(id, {
        attributes: ["id", "empresas", "ativo", "grupoUsuario"],
      });
      const ids = require("../services/multiempresa/usuarios").membros(u);
      const emp = d.empresaId == null ? ids[0] : Number(d.empresaId);
      if (!u || [false, 0, "0", "false"].includes(u.ativo))
        throw falhaAuth("AUTH_USER_INVALID", "Usuário não autorizado.");
      if (!Number.isSafeInteger(emp) || emp < 1 || !ids.includes(emp))
        throw falhaAuth(
          "AUTH_COMPANY_INVALID",
          "Usuário ou vínculo de empresa não autorizado.",
        );
      return { id, empresaId: emp, grupoUsuario: u.grupoUsuario || null };
    });
    user = { user: dados, expiresAt: now + USER_CACHE_TTL };
    USER_CACHE.set(key, user);
    if (USER_CACHE.size > 5000)
      USER_CACHE.delete(USER_CACHE.keys().next().value);
  }
  const emp = user.user.empresaId,
    blocked = EMPRESA_BLOCKED_CACHE.get(String(emp));
  let bloqueada;
  if (blocked && blocked.expiresAt > now) bloqueada = blocked.blocked;
  else {
    bloqueada = await umaVez("empresa:" + emp, () => isEmpresaBloqueada(emp));
    EMPRESA_BLOCKED_CACHE.set(String(emp), {
      blocked: bloqueada,
      expiresAt: now + EMPRESA_CACHE_TTL,
    });
  }
  if (bloqueada)
    throw Object.assign(Error("Sistema bloqueado."), {
      status: 403,
      code: "COMPANY_BLOCKED",
      bloqueado: true,
    });
  const hash = crypto.createHash("sha256").update(token).digest("hex");
  const registro = await umaVez("sessao:" + hash, () =>
    ERP.SessaoAtiva.findOne({
      where: { token_hash: hash },
      attributes: ["id", "usuario_id", "ativo", "ultima_atividade"],
    }),
  );
  if (!registro && d.session_tracked === true)
    throw falhaAuth("AUTH_REVOKED", "Sessão encerrada.", { encerrado: true });
  if (registro) {
    if (Number(registro.usuario_id) !== id)
      throw falhaAuth("AUTH_INVALID", "Sessão não pertence ao usuário.");
    if (!registro.ativo)
      throw falhaAuth("AUTH_REVOKED", "Sessão encerrada.", { encerrado: true });
    if (
      registro.ultima_atividade &&
      Date.now() - new Date(registro.ultima_atividade).getTime() >
        SESSAO_TIMEOUT_MS
    ) {
      await ERP.SessaoAtiva.update(
        { ativo: false },
        { where: { id: registro.id, token_hash: hash } },
      );
      throw falhaAuth("AUTH_EXPIRED", "Sessão expirada por inatividade.", {
        expirado: true,
      });
    }
  }
  // Tokens anteriores ao rastreamento continuam exigindo usuário, empresa e JWT válidos.
  await umaVez("atividade:" + hash, () =>
    require("../controllers/acessosController").atualizarAtividade(hash),
  );
  return { ...user.user, tokenHash: hash };
}
function enviarErroAuth(res, e) {
  const status = e.status === 401 || e.status === 403 ? e.status : 503;
  res.set("Cache-Control", "private, no-store");
  if (status === 503) {
    res.set("Retry-After", "3");
    console.warn(
      "[Autenticação indisponível]",
      e.original?.code || e.code || e.name,
    );
    return res.status(503).json({
      mensagem: "Não foi possível validar a sessão agora. Tente novamente.",
      code: "AUTH_UNAVAILABLE",
      retryable: true,
      sessionInvalid: false,
    });
  }
  return res.status(status).json({
    mensagem: e.message,
    code: e.code || "AUTH_DENIED",
    sessionInvalid: e.sessionInvalid === true,
    ...(e.encerrado ? { encerrado: true } : {}),
    ...(e.expirado ? { expirado: true } : {}),
    ...(e.bloqueado ? { bloqueado: true } : {}),
    ...(e.semEmpresa ? { semEmpresa: true } : {}),
  });
}
async function authUser(req, res, next) {
  res.set("Cache-Control", "private, no-store");
  try {
    if (!req.__pethubAuth) {
      req.__pethubAuth = await validarSessao(req);
    }
    const { tokenHash, ...user } = req.__pethubAuth;
    req.user = user;
  } catch (e) {
    return enviarErroAuth(res, e);
  }
  try {
    return await require("../ecommerce").escopo(req, res, next);
  } catch (e) {
    return enviarErroAuth(res, e);
  }
}

/**
 * Gera um JWT para o usuário autenticado.
 */
function gerarTokenUsuario(usuario) {
  if (!JWT_SECRET)
    throw Object.assign(Error("Configure JWT_USER_SECRET no servidor."), {
      status: 503,
    });
  // Preferir campo `empresa_id` quando disponível (compatibilidade com migração)
  let empresaId = null;
  if (usuario && (usuario.empresa_id || usuario.empresaId)) {
    empresaId = Number(usuario.empresa_id || usuario.empresaId) || null;
  }
  if (!empresaId) {
    empresaId = extractEmpresaId(usuario.empresas);
  }

  return jwt.sign(
    {
      id: usuario.id,
      jti: crypto.randomUUID(),
      token_use: "erp",
      session_tracked: usuario.sessionTracked === true,
      empresaId,
      grupoUsuario: usuario.grupoUsuario,
    },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN },
  );
}

/**
 * Remove um usuário do cache de autenticação.
 * Chamar ao encerrar sessões externamente (admin) para forçar re-verificação imediata.
 */
function invalidateUserCache(userId) {
  if (userId)
    for (const key of USER_CACHE.keys())
      if (String(key).split(":")[0] === String(userId)) USER_CACHE.delete(key);
}

module.exports = {
  validarSessao,
  enviarErroAuth,
  tokenRequest,
  authUser,
  gerarTokenUsuario,
  isEmpresaBloqueada,
  extractEmpresaId,
  invalidateUserCache,
  invalidateEmpresaCache,
  JWT_SECRET,
};
