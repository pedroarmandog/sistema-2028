"use strict";
let instancia;
function obter() {
  return instancia;
}
function instalar(
  app,
  {
    ERP,
    authUser,
    authAdmin,
    iniciar = true,
    midias: midiasInjetadas,
    agora,
    adiar = false,
  },
) {
  let rotas;
  function preparar() {
    if (instancia) return instancia;
    const modelosERP = {
      ...ERP,
      ContaReceber: ERP.ContaReceber || require("../models/ContaReceber"),
    };
    const midias = midiasInjetadas || require("../services/midias").instancia();
    const s = require("./servico").criar({
      ERP: modelosERP,
      midias,
      agora,
      aposAgenda: (ag, emp) =>
        require("../services/marketingScheduler").sincronizarAgendamento(
          ag,
          emp,
        ),
    });
    rotas = require("./rotas").criar(s, { authUser, authAdmin });
    instancia = s;
    if (iniciar) s.parar = require("./mensagens").iniciar(s);
    return s;
  }
  for (const [prefix, tipo] of [
    ["/api/planos-pacotes", "gestor"],
    ["/api/admin/planos-pacotes", "admin"],
  ])
    app.use(prefix, (req, res, next) =>
      rotas
        ? rotas[tipo](req, res, next)
        : res.status(503).json({ erro: "Módulo iniciando. Tente novamente." }),
    );
  // No ERP o bootstrap antigo faz sequelize.sync(). Definir estes models somente
  // depois desse bootstrap preserva a migração explícita das tabelas novas.
  return adiar ? { iniciar: preparar } : preparar();
}
async function integrar(ag, values, t, ator) {
  const s = instancia;
  if (s) await s.integrar(ag, values, t, ator);
}
async function validarEnvio(envio) {
  if (!instancia) return false;
  return require("./mensagens").valido(instancia, envio);
}
module.exports = { instalar, obter, integrar, validarEnvio };
