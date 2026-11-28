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
    console.log(
      "🔍 Hash armazenado no banco:",
      usuarioEncontrado.senha
        ? usuarioEncontrado.senha.substring(0, 20) + "..."
        : "VAZIO",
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
    const _empresas = Array.isArray(usuarioEncontrado.empresas)
      ? usuarioEncontrado.empresas
      : [];
    const _empresaId = extractEmpresaId(_empresas);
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

    // Se há sessões para derrubar (limite excedido), derrubá-las antes de registrar a nova
    if (limiteCheck.sessoesDerrubar && limiteCheck.sessoesDerrubar.length > 0) {
      console.log(
        `⚡ Derrubando ${limiteCheck.sessoesDerrubar.length} sessão(ões) antiga(s) para empresa ${_empresaId}`,
      );
      const { SessaoAtiva } = require("../models");
      for (const sessao of limiteCheck.sessoesDerrubar) {
        await SessaoAtiva.update(
          { ativo: false },
          { where: { id: sessao.id, ativo: true } },
        );
      }
    }

    // Se não temos empresaId a partir de usuario.empresas, não há como buscar (coluna empresa_id não existe)
    // O sistema usa apenas o campo JSON 'empresas' para armazenar as empresas
    let empresaIdParaToken = _empresaId || null;
    if (!empresaIdParaToken) {
      console.log(
        `[login] empresaId não encontrado no array empresas para usuario=${usuarioEncontrado.id}`,
      );
    }

    // Gerar JWT com empresaId (se encontrado) e configurar cookie
    const payloadUsuario = { ...usuarioEncontrado.toJSON() };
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

    // Cookie HttpOnly (seguro) — enviado automaticamente pelo navegador
    // ⚠️ Em localhost (desenvolvimento), NÃO usar Secure nem Domain específico
    // para que o cookie funcione corretamente em HTTP (não HTTPS).
    const _isLocalhost =
      req.headers.host?.includes("localhost") ||
      req.headers.host?.includes("127.0.0.1") ||
      req.headers.host?.includes("::1");
    // Se COOKIE_DOMAIN não estiver configurado no .env, deriva o domínio raiz
    // automaticamente (ex: "api.pethubflow.com.br" → ".pethubflow.com.br")
    // para que o cookie seja válido em todos os subdomínios.
    const _hostParts = (req.hostname || "").split(".");
    const _rootDomain =
      _hostParts.length >= 3 ? "." + _hostParts.slice(-2).join(".") : null;
    const _cookieDomain = !_isLocalhost
      ? process.env.COOKIE_DOMAIN || _rootDomain
      : null;
    const _cookieSecure = !_isLocalhost
      ? process.env.COOKIE_SECURE === "1"
      : false;
    // IMPORTANTE: o frontend (desktop e mobile) usa same-origin (window.VPS_URL = "").
    // Por isso, o cookie é SEMPRE first-party e SameSite=Lax é suficiente e mais
    // compatível com PWA/iOS onde SameSite=None causa problemas de envio de cookie.
    // SameSite=None só é necessário se a API for chamada de outra origem (cross-site),
    // o que não é o caso — api.pethubflow.com.br é mesmo registrable domain (same-site).
    const _jwtCookieOptions = {
      httpOnly: true,
      // Quando Secure=true (HTTPS), usar Lax (first-party). Se o .env definir
      // COOKIE_SAMESITE explicitamente (ex: "None"), respeitar.
      sameSite: process.env.COOKIE_SAMESITE || "Lax",
      maxAge: 30 * 24 * 60 * 60 * 1000, // 30 dias — persistente (sobrevive ao fechar o navegador)
      path: "/",
    };
    if (_cookieDomain) _jwtCookieOptions.domain = _cookieDomain;
    if (_cookieSecure) _jwtCookieOptions.secure = true;

    // DEBUG: Log das opções do cookie
    console.log(`[login] 🍪 Definindo cookie pethub_token:`);
    console.log(
      `[login]   Domain: ${_jwtCookieOptions.domain || "não definido"}`,
    );
    console.log(`[login]   Secure: ${_jwtCookieOptions.secure || false}`);
    console.log(`[login]   SameSite: ${_jwtCookieOptions.sameSite}`);
    console.log(`[login]   Path: ${_jwtCookieOptions.path}`);
    console.log(
      `[login]   MaxAge: ${_jwtCookieOptions.maxAge}ms (${_jwtCookieOptions.maxAge / 1000 / 60 / 60 / 24} dias)`,
    );

    res.cookie("pethub_token", token, _jwtCookieOptions);

    // Remover senha antes de retornar
    const usuarioData = usuarioEncontrado.toJSON();
    delete usuarioData.senha;

    console.log("📤 Enviando resposta:", {
      id: usuarioData.id,
      nome: usuarioData.nome,
    });

    // Retornar token também no body para clientes que usam Authorization header
    return res.status(200).json({ ...usuarioData, token });
  } catch (error) {
    console.error("ERRO LOGIN:", error);
    // Retornar mensagem e stack para facilitar diagnóstico (remover em produção se necessário)
    return res.status(500).json({
      mensagem: "Erro ao fazer login",
      erro: error && error.message ? error.message : String(error),
      stack: error && error.stack ? error.stack : null,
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
  await UEmpresa.gerenciar(req, Usuario);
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
