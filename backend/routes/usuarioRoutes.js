const express = require("express");
const router = express.Router();
const crypto = require("crypto");
const usuarioController = require("../controllers/usuarioController");
const rateLimit = require("../middleware/rateLimit");
const { authUser, JWT_SECRET } = require("../middleware/authUser");
const jwt = require("jsonwebtoken");
const {
  encerrarSessaoPorToken,
  atualizarAtividade,
  heartbeatSessao,
  SESSAO_TIMEOUT_MS,
} = require("../controllers/acessosController");

// Rota de login (limite por minuto, aplicada somente no login)
// Ajuste: windowMs=60000 (1 minuto), max=150 pedidos por minuto (configurável)
router.post(
  "/login",
  rateLimit({ windowMs: 60000, max: 150 }),
  usuarioController.login,
);

// Alias para compatibilidade com frontend (frontend em Cloudflare Pages / Render)
// Reutiliza a mesma implementação de /login, sem duplicar lógica
router.post(
  "/usuarios/login",
  rateLimit({ windowMs: 60000, max: 150 }),
  usuarioController.login,
);

// Mesma validação do ERP; falha transitória retorna 503, não "sessão encerrada".
async function estadoSessao(req, res) {
  res.set("Cache-Control", "private, no-store");
  const A = require("../middleware/authUser");
  try {
    const user = await A.validarSessao(req);
    res.set("Cache-Control", "private, no-store");
    return res.json({ ativa: true, empresaId: user.empresaId });
  } catch (e) {
    if (e.status === 401) {
      const motivo = e.expirado
        ? "token_expirado"
        : e.encerrado
          ? "sessao_encerrada"
          : e.code === "AUTH_REQUIRED"
            ? "sem_token"
            : "token_invalido";
      return res.json({
        ativa: false,
        motivo,
        code: e.code,
        sessionInvalid: true,
      });
    }
    return A.enviarErroAuth(res, e);
  }
}
router.post("/heartbeat", estadoSessao);
router.get("/sessao-ativa", estadoSessao);

// Logout revoga somente o token apresentado, nunca um usuário ou dispositivo inteiro.
router.post("/logout", async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const A = require("../middleware/authUser"),
    token = A.tokenRequest(req);
  if (!token)
    return res
      .status(401)
      .json({ mensagem: "Não autenticado.", sessionInvalid: true });
  try {
    if (token) {
      const d = jwt.verify(token, JWT_SECRET, {
        algorithms: ["HS256"],
        ignoreExpiration: true,
      });
      if (d.token_use && d.token_use !== "erp")
        return res.status(401).json({ mensagem: "Credencial inválida." });
      const hash = crypto.createHash("sha256").update(token).digest("hex");
      await require("../models").SessaoAtiva.update(
        { ativo: false, encerrado_em: new Date() },
        { where: { token_hash: hash, usuario_id: Number(d.id) } },
      );
      A.invalidateUserCache(d.id);
    }
    if (!req.cookies?.pethub_token || req.cookies.pethub_token === token)
      res.clearCookie(
        "pethub_token",
        require("../services/autenticacao/cookie").opcoes(req, {
          maxAge: false,
        }),
      );
    res.set("Cache-Control", "private, no-store");
    return res.json({ mensagem: "Logout realizado com sucesso" });
  } catch (e) {
    if (["JsonWebTokenError", "NotBeforeError"].includes(e.name))
      return res
        .status(401)
        .json({ mensagem: "Token inválido.", sessionInvalid: true });
    return A.enviarErroAuth(res, e);
  }
});

// Rota de validação de senha
router.post("/validar-senha", authUser, usuarioController.validarSenha);

router.get("/preferencias/eventos", authUser, async (req, res, next) => {
  try {
    await require("../services/preferenciasEventos").abrir(req, res);
  } catch (e) {
    if (res.headersSent) return res.end();
    next(e);
  }
});

// Rotas de preferências do usuário autenticado
router.get("/preferencias", authUser, async (req, res) => {
  try {
    const { Usuario } = require("../models");
    const usuario = await Usuario.findByPk(req.user.id, {
      attributes: ["preferencias"],
    });
    return res.json(usuario?.preferencias || {});
  } catch (err) {
    console.error("[preferencias] Erro ao buscar:", err);
    return res.status(500).json({ error: "Erro interno do servidor" });
  }
});

router.put("/preferencias", authUser, async (req, res) => {
  try {
    const { Usuario } = require("../models");
    await Usuario.update(
      { preferencias: req.body },
      { where: { id: req.user.id } },
    );
    require("../services/preferenciasEventos").notificar(
      req.user.id,
      req.user.empresaId,
      req.body,
    );
    return res.json({ ok: true });
  } catch (err) {
    console.error("[preferencias] Erro ao salvar:", err);
    return res.status(500).json({ error: "Erro interno do servidor" });
  }
});

// GET /api/usuarios/me — retorna dados do usuário autenticado (usado pelo PWA mobile)
router.get("/me", authUser, async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  try {
    const { Usuario, Empresa } = require("../models");
    const u = await Usuario.findByPk(req.user.id, {
      attributes: ["id", "nome", "usuario", "grupoUsuario", "permissoes"],
    });
    if (!u) return res.status(404).json({ mensagem: "Usuário não encontrado" });

    let empresaNome = "";
    if (req.user.empresaId) {
      try {
        const emp = await Empresa.findByPk(req.user.empresaId, {
          attributes: ["nome"],
        });
        empresaNome = emp?.nome || "";
      } catch (_) {}
    }

    return res.json({
      id: u.id,
      nome: u.nome || u.usuario || "Usuário",
      empresaId: req.user.empresaId,
      grupoUsuario: req.user.grupoUsuario,
      empresaNome,
      // Somente a política do próprio usuário autenticado, sem credenciais ou vínculos de outras empresas.
      permissoes: u.permissoes ?? null,
    });
  } catch (err) {
    console.error("[/me] Erro:", err.message);
    return res.status(500).json({ mensagem: "Erro interno" });
  }
});

// Rotas de usuários
router.get("/contexto", authUser, usuarioController.contextoUsuarios);
router.get("/", authUser, usuarioController.listarUsuarios);
router.get("/:id", authUser, usuarioController.buscarUsuario);
router.post("/", authUser, usuarioController.criarUsuario);
router.put("/:id", authUser, usuarioController.atualizarUsuario);
router.delete("/:id", authUser, usuarioController.deletarUsuario);

module.exports = router;
