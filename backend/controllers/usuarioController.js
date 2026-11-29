const { Usuario, Empresa, sequelize } = require("../models");
const { Op, QueryTypes } = require("sequelize");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const {
  gerarTokenUsuario,
  isEmpresaBloqueada,
  extractEmpresaId,
} = require("../middleware/authUser");
const jwt = require("jsonwebtoken");
const {
  verificarLimiteAcessos,
  registrarSessao,
  atualizarAtividade,
} = require("./acessosController");

// Login de usuário
exports.login = async (req, res) => {
  res.set?.("Cache-Control", "private, no-store");
  try {
    const { usuario, senha } = req.body;
    const deviceId = req.body.device_id || null;

    console.log("🔐 Tentativa de login:", usuario);
    console.log("📦 Dados recebidos:", {
      usuario,
      senha: senha ? "***" : "vazio",
    });

    // Validar dados
    if (!usuario || !senha) {
      console.log("⚠️  Dados incompletos na tentativa de login");
      return res
        .status(400)
        .json({ mensagem: "Usuário/Email e senha são obrigatórios" });
    }

    // Verificar se é um email (contém @)
    const isEmail = usuario.includes("@");

    let usuarioEncontrado = null;
    let loginViaEmpresa = false;

    if (isEmail) {
      // Primeiro: buscar usuário diretamente pelo campo 'usuario' (email)
      console.log("👤 Tentando login direto via email do usuário:", usuario);
      usuarioEncontrado = await Usuario.findOne({
        where: { usuario: usuario },
      });

      // Fallback: buscar via email da empresa (fluxo legado)
      if (!usuarioEncontrado) {
        console.log(
          "🏢 Usuário não encontrado direto, tentando via email da empresa:",
          usuario,
        );
        const empresa = await Empresa.findOne({
          where: { email: usuario },
        });

        if (empresa) {
          console.log("✅ Empresa encontrada:", empresa.nome);
          // Encontrar usuário ativo vinculado especificamente a esta empresa (campo `empresas`)
          const usuariosAtivos = await Usuario.findAll({
            where: { ativo: true },
            attributes: ["id", "nome", "usuario", "empresas", "senha", "ativo"],
            order: [["id", "ASC"]],
            limit: 2000,
          });
          usuarioEncontrado = usuariosAtivos.find((u) => {
            const arr = Array.isArray(u.empresas) ? u.empresas : [];
            return arr.some((item) => {
              if (item == null) return false;
              if (typeof item === "number")
                return Number(item) === Number(empresa.id);
              if (typeof item === "string")
                return String(item) === String(empresa.id);
              if (typeof item === "object") {
                const raw = item.id !== undefined ? item.id : item.empresaId;
                return raw != null && Number(raw) === Number(empresa.id);
              }
              return false;
            });
          });

          if (usuarioEncontrado) {
            loginViaEmpresa = true;
            console.log(
              "✅ Usando usuário vinculado à empresa:",
              usuarioEncontrado.nome,
            );
          } else {
            console.log(
              "⚠️ Nenhum usuário vinculado à empresa encontrado (login via email da empresa)",
            );
          }
        } else {
          console.log(
            "⚠️  Nenhum usuário ou empresa encontrado com email:",
            usuario,
          );
        }
      } else {
        console.log(
          "✅ Usuário encontrado diretamente pelo email:",
          usuarioEncontrado.nome,
        );
      }
    } else {
      // Buscar usuário pelo nome de usuário
      console.log("👤 Tentando login via nome de usuário:", usuario);
      usuarioEncontrado = await Usuario.findOne({
        where: { usuario: usuario },
      });
    }

    if (!usuarioEncontrado) {
      console.log("⚠️  Usuário/Email não encontrado:", usuario);
      return res
        .status(401)
        .json({ mensagem: "Usuário/Email ou senha inválidos" });
    }

    // ===== SANITIZAÇÃO DO CAMPO permissoes =====
    // O campo 'permissoes' no MySQL pode vir como:
    // - NULL
    // - string JSON
    // - array vazio []
    // Esta normalização garante que nunca quebre o código
    {
      let rawPermissoes = usuarioEncontrado.permissoes;
      if (rawPermissoes == null) {
        rawPermissoes = [];
      } else if (typeof rawPermissoes === "string") {
        try {
          rawPermissoes = JSON.parse(rawPermissoes);
        } catch (e) {
          console.warn(
            "[login] Erro ao fazer JSON.parse do campo permissoes:",
            e && e.message,
          );
          rawPermissoes = [];
        }
      }
      if (!Array.isArray(rawPermissoes)) {
        rawPermissoes = [];
      }
      // Usar setDataValue para garantir que o Sequelize internalize o valor corrigido
      try {
        usuarioEncontrado.setDataValue("permissoes", rawPermissoes);
      } catch (_) {
        usuarioEncontrado.permissoes = rawPermissoes;
      }
    }
    // ===== FIM DA SANITIZAÇÃO =====

    // Verificar se usuário está ativo
    if (!usuarioEncontrado.ativo) {
      console.log("⚠️  Usuário inativo:", usuarioEncontrado.usuario);
      return res.status(401).json({
        mensagem: "Usuário inativo. Entre em contato com o administrador.",
      });
    }

    // Verificar senha
    let senhaValida = false;

    console.log(
      "🔍 Verificando senha para usuário:",
      usuarioEncontrado.usuario,
    );
    // Comparar senha com hash do banco
    try {
      senhaValida = await bcrypt.compare(senha, usuarioEncontrado.senha);
      console.log("🔑 Comparação de senha hash:", senhaValida);
    } catch (bcryptError) {
      console.error("❌ Erro ao comparar senha:", bcryptError);
      senhaValida = false;
    }

    if (!senhaValida) {
      console.log("⚠️  Senha inválida");
      return res
        .status(401)
        .json({ mensagem: "Usuário/Email ou senha inválidos" });
    }

    console.log("✅ Login bem-sucedido para usuário:", usuarioEncontrado.nome);

    // Verificar se empresa está bloqueada antes de completar o login
    const _empresas = usuarioEncontrado.empresas;
    const _empresaId = extractEmpresaId(_empresas);
    if (!Number.isSafeInteger(Number(_empresaId)) || Number(_empresaId) < 1)
      return res.status(403).json({
        mensagem: "Usuário não associado a uma empresa.",
        semEmpresa: true,
      });
    const cookieOptions = require("../services/autenticacao/cookie").opcoes(
      req,
    );
    if (_empresaId && (await isEmpresaBloqueada(_empresaId))) {
      console.log("🚫 Empresa bloqueada para usuário:", usuarioEncontrado.nome);
      return res.status(403).json({
        mensagem:
          "Sistema bloqueado por falta de pagamento. Entre em contato com o suporte.",
        bloqueado: true,
      });
    }

    // Verificar limite de acessos simultâneos
    const limiteCheck = await verificarLimiteAcessos(_empresaId);

    // O limite é aplicado atomicamente ao registrar a nova sessão. Não revogar
    // sessões existentes antes de saber se o novo login foi persistido.

    // Se não temos empresaId a partir de usuario.empresas, não há como buscar (coluna empresa_id não existe)
    // O sistema usa apenas o campo JSON 'empresas' para armazenar as empresas
    let empresaIdParaToken = _empresaId || null;
    if (!empresaIdParaToken) {
      console.log(
        `[login] empresaId não encontrado no array empresas para usuario=${usuarioEncontrado.id}`,
      );
    }

    // Gerar JWT com empresaId (se encontrado) e configurar cookie
    const payloadUsuario = {
      ...usuarioEncontrado.toJSON(),
      sessionTracked: !!limiteCheck.empresaPainelId,
    };
    if (empresaIdParaToken) payloadUsuario.empresaId = empresaIdParaToken;
    const token = gerarTokenUsuario(payloadUsuario);

    // Registrar sessão ativa no banco
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    const clientIp =
      req.headers["x-forwarded-for"] ||
      req.connection?.remoteAddress ||
      req.ip ||
      "";
    const userAgent = req.headers["user-agent"] || "";
    // Se derivamos um empresaId novo para o token, reavaliar limiteCheck
    let limiteCheckToUse = limiteCheck;
    if (empresaIdParaToken && empresaIdParaToken !== _empresaId) {
      try {
        limiteCheckToUse = await verificarLimiteAcessos(empresaIdParaToken);
      } catch (e) {
        console.warn(
          "[login] falha ao recalcular verificarLimiteAcessos:",
          e && e.message,
        );
      }
    }

    if (limiteCheckToUse && limiteCheckToUse.empresaPainelId) {
      await registrarSessao(
        usuarioEncontrado.id,
        limiteCheckToUse.empresaPainelId,
        tokenHash,
        typeof clientIp === "string" ? clientIp.split(",")[0].trim() : "",
        userAgent,
        deviceId,
      );
      console.log(
        `📝 Sessão registrada para usuário ${usuarioEncontrado.id} na empresa painel ${limiteCheckToUse.empresaPainelId}`,
      );
    } else {
      console.log(
        `[login] empresaPainelId ausente para empresaId=${_empresaId} (recalc:${empresaIdParaToken}); sessão NÃO registrada no DB`,
      );
    }

    // Cookie host-only por padrão; domínio explícito somente se válido para este host.
    res.cookie("pethub_token", token, cookieOptions);

    // Remover senha antes de retornar
    const usuarioData = usuarioEncontrado.toJSON();
    delete usuarioData.senha;

    console.log("📤 Enviando resposta:", {
      id: usuarioData.id,
      nome: usuarioData.nome,
    });

    // Retornar token também no body para clientes que usam Authorization header
    return res
      .status(200)
      .json({ ...usuarioData, empresaId: empresaIdParaToken, token });
  } catch (error) {
    console.error("ERRO LOGIN:", error);
    return res.status(error.status === 403 ? 403 : 503).json({
      mensagem:
        error.status === 403
          ? error.message
          : "Não foi possível concluir o login agora. Tente novamente.",
      code: "LOGIN_UNAVAILABLE",
      retryable: error.status !== 403,
    });
  }
};

// Operações de usuários limitadas à empresa e à permissão administrativa local.
const UEmpresa = require("../services/multiempresa/usuarios"),
  Seg = require("../services/multiempresa/contexto");
const wrapUsuario = (fn) => async (req, res) => {
  try {
    Seg.empresa(req);
    await fn(req, res);
  } catch (e) {
    Seg.resposta(res, e);
  }
};
exports.listarUsuarios = wrapUsuario(async (req, res) => {
  await UEmpresa.gerenciar(req, Usuario);
  const emp = Seg.empresa(req),
    rows = await Usuario.findAll({
      where: UEmpresa.filtro(Usuario, emp),
      attributes: { exclude: ["senha"] },
      order: [["nome", "ASC"]],
    });
  res.json(
    rows
      .filter((u) => UEmpresa.membros(u).includes(emp))
      .map((u) => UEmpresa.dto(u, emp)),
  );
});
exports.buscarUsuario = wrapUsuario(async (req, res) => {
  // Ler o próprio perfil não concede permissão de gerenciar outros usuários.
  if (Number(req.params.id) !== Number(req.user.id))
    await UEmpresa.gerenciar(req, Usuario);
  res.set("Cache-Control", "private, no-store");
  res.json(UEmpresa.dto(await UEmpresa.alvo(req, Usuario), Seg.empresa(req)));
});
function dadosUsuario(body, emp) {
  const d = {};
  for (const k of [
    "nome",
    "usuario",
    "senha",
    "grupoUsuario",
    "funcionario",
    "ativo",
    "permissoes",
  ])
    if (body[k] !== undefined) d[k] = body[k];
  d.empresas = [emp];
  return d;
}
exports.criarUsuario = wrapUsuario(async (req, res) => {
  await UEmpresa.gerenciar(req, Usuario);
  const emp = Seg.empresa(req);
  const u = await Usuario.create(dadosUsuario(req.body, emp));
  res.status(201).json(UEmpresa.dto(u, emp));
});
exports.atualizarUsuario = wrapUsuario(async (req, res) => {
  await UEmpresa.gerenciar(req, Usuario);
  const u = await UEmpresa.alvo(req, Usuario, { mutacao: true }),
    d = dadosUsuario(req.body, Seg.empresa(req));
  if (!d.senha?.trim()) delete d.senha;
  await u.update(d);
  require("../middleware/authUser").invalidateUserCache(u.id);
  res.json(UEmpresa.dto(u, Seg.empresa(req)));
});
exports.deletarUsuario = wrapUsuario(async (req, res) => {
  await UEmpresa.gerenciar(req, Usuario);
  const u = await UEmpresa.alvo(req, Usuario, { mutacao: true });
  if (Number(u.id) === Number(req.user.id))
    throw Seg.falha("Não exclua seu próprio acesso nesta operação.", 409);
  await u.destroy();
  require("../middleware/authUser").invalidateUserCache(u.id);
  res.json({ mensagem: "Usuário excluído." });
});

// Validar senha do usuário
exports.validarSenha = async (req, res) => {
  try {
    const { usuarioId, senha } = req.body;

    console.log("🔐 Validando senha para usuário ID:", usuarioId);

    if (!usuarioId || !senha) {
      return res.status(400).json({
        erro: "ID do usuário e senha são obrigatórios",
        valida: false,
      });
    }

    const usuario = await Usuario.findByPk(usuarioId);
    if (!usuario || !UEmpresa.membros(usuario).includes(Seg.empresa(req)))
      return res.status(404).json({ erro: "Usuário não encontrado" });

    if (!usuario) {
      console.log("⚠️  Usuário não encontrado:", usuarioId);
      return res
        .status(404)
        .json({ erro: "Usuário não encontrado", valida: false });
    }

    // Comparar senha
    const senhaValida = await bcrypt.compare(senha, usuario.senha);

    console.log("🔑 Senha válida:", senhaValida);

    return res.status(200).json({ valida: senhaValida });
  } catch (error) {
    console.error("❌ Erro ao validar senha:", error);
    return res
      .status(500)
      .json({ erro: "Erro ao validar senha", valida: false });
  }
};
