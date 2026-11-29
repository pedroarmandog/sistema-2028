"use strict";
function interceptar() {
  return async (req, res, next) => {
    try {
      const s = require("./index").obter(),
        match = /^\/(\d+)(?:\/(cancelar))?$/.exec(req.path);
      if (
        !s ||
        !match ||
        !["DELETE", "POST"].includes(req.method) ||
        !(await s.disponivel())
      )
        return next();
      const emp = req.user.empresaId,
        link = await s.m.Vinculo.findOne({
          where: { empresa_id: emp, agendamento_id: Number(match[1]) },
        });
      if (!link) return next();
      if (req.method === "DELETE")
        return res.status(409).json({
          erro: "Cancele o agendamento para preservar o histórico do pacote.",
        });
      const a = await s.proprio(s.ERP.Agendamento, emp, Number(match[1]));
      if (a.status === "concluido")
        return res.status(409).json({
          erro: "O atendimento tem consumo confirmado. Solicite estorno no módulo de planos.",
        });
      next();
    } catch (e) {
      res.status(e.status || 503).json({
        erro: e.status
          ? e.message
          : "Não foi possível conferir o vínculo do pacote.",
      });
    }
  };
}
module.exports = { interceptar };
