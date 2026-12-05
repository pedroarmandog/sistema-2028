"use strict";
let instancia;
function obter() {
  return instancia;
}
function usar(opcoes) {
  if (!instancia || instancia.ERP !== opcoes.ERP)
    instancia = require("./servico").criar(opcoes);
  if (opcoes.verificarOAuth) instancia.verificarOAuth = opcoes.verificarOAuth;
  return instancia;
}
function instalar(app, { ERP, authUser, authAdmin, bloqueada }) {
  let rotas;
  const atender =
    (admin = false) =>
    (req, res, next) => {
      try {
        if (!rotas) {
          usar({
            ERP,
            bloqueada,
            midias: require("../services/midias").instancia(),
          });
          if (!instancia.midias)
            instancia.midias = require("../services/midias").instancia();
          rotas = require("./rotas").criar(instancia, { authUser, authAdmin });
        }
        const anterior = req.url;
        if (admin) req.url = "/admin" + req.url;
        return rotas(req, res, (err) => {
          req.url = anterior;
          next(err);
        });
      } catch {
        return res.status(503).json({ erro: "Relacionamento indisponível." });
      }
    };
  app.use("/api/relacionamento", atender());
  app.use("/api/admin/relacionamento", atender(true));
  return {
    iniciar() {
      usar({
        ERP,
        bloqueada,
        midias: require("../services/midias").instancia(),
      });
      let ocupado = false;
      const timer = setInterval(async () => {
        if (ocupado) return;
        ocupado = true;
        try {
          if (instancia) await instancia.automacoes.processar();
        } catch (e) {
          console.warn("[Relacionamento] Ciclo pendente:", e.name);
        } finally {
          ocupado = false;
        }
      }, 60000);
      timer.unref?.();
      return () => clearInterval(timer);
    },
  };
}
async function validarEnvio(e) {
  if (!instancia) return false;
  const c = require("./validacao").json(e.contexto);
  return c.relacionamentoCampanha
    ? instancia.campanhas.validar(e)
    : instancia.automacoes.validar(e);
}
async function agenda(ag, v, t) {
  if (instancia) await instancia.automacoes.agenda(ag, v, t);
}
module.exports = { instalar, obter, usar, validarEnvio, agenda };
