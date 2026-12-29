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
    const { senha } = req.body || {};
    const usuario =
      typeof req.body?.usuario === "string" ? req.body.usuario.trim() : "";
    const deviceId = req.body.device_id || null;

    console.log("🔐 Tentativa de login:", usuario);
    console.log("📦 Dados recebidos:", {
      usuario,
      senha: senha ? "***" : "vazio",
    });

    // Validar dados
    if (!usuario || typeof senha !== "string" || !senha) {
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
        where: sequelize.where(
          sequelize.fn("LOWER", sequelize.col("usuario")),
          usuario.toLowerCase(),
        ),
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
            where: {
              [Op.and]: [{ ativo: true }, UEmpresa.filtro(Usuario, empresa.id)],
            },
            order: [["id", "ASC"]],
          });
          usuarioEncontrado = usuariosAtivos.find((u) =>
            UEmpresa.membros(u).includes(Number(empresa.id)),
          );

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
        where: sequelize.where(
          sequelize.fn("LOWER", sequelize.col("usuario")),
          usuario.toLowerCase(),
        ),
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

    // A conta inicial legada é recuperada após validar sua senha e a empresa.
    // Novos usuários comuns usam o perfil plural "Usuários" e não entram nesta regra.
    if (
      /^(usuario|usuário)$/i.test(
        String(usuarioEncontrado.grupoUsuario || "").trim(),
      )
    ) {
      await UsuariosEmpresa.repararInicial(_empresaId);
      const atualizado = await Usuario.findByPk(usuarioEncontrado.id, {
        attributes: ["grupoUsuario"],
      });
      usuarioEncontrado.setDataValue("grupoUsuario", atualizado.grupoUsuario);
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
    const usuarioData = UEmpresa.dto(usuarioEncontrado, empresaIdParaToken);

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

// Operações da empresa; nenhuma credencial do Admin central é reutilizada aqui.
const UEmpresa = require("../services/multiempresa/usuarios"),
  Seg = require("../services/multiempresa/contexto"),
  UsuariosEmpresa = require("../services/usuariosEmpresa");
const wrapUsuario = (fn) => async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  try {
    Seg.empresa(req);
    await fn(req, res);
  } catch (e) {
    if (e.name === "SequelizeUniqueConstraintError")
      return res
        .status(409)
        .json({ error: "Este login já está em uso. Escolha outro." });
    Seg.resposta(res, e);
  }
};
exports.contextoUsuarios = wrapUsuario(async (req, res) =>
  res.json(await UsuariosEmpresa.contexto(req)),
);
exports.listarUsuarios = wrapUsuario(async (req, res) =>
  res.json(await UsuariosEmpresa.listar(req)),
);
exports.buscarUsuario = wrapUsuario(async (req, res) =>
  res.json(await UsuariosEmpresa.buscar(req)),
);
exports.criarUsuario = wrapUsuario(async (req, res) =>
  res.status(201).json(await UsuariosEmpresa.mutar(req, "criar")),
);
exports.atualizarUsuario = wrapUsuario(async (req, res) =>
  res.json(await UsuariosEmpresa.mutar(req, "atualizar")),
);
exports.deletarUsuario = wrapUsuario(async (req, res) => {
  await UsuariosEmpresa.mutar(req, "excluir");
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
