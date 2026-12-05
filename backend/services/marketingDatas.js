"use strict";
const hoje = (d = new Date()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(d));
function somar(d, n) {
  const x = new Date(d + "T12:00:00Z");
  x.setUTCDate(x.getUTCDate() + Number(n));
  return x.toISOString().slice(0, 10);
}
function instante(d, h = "09:00") {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(h))
    throw Error("Horário de mensagem inválido.");
  return new Date(d + "T" + h + ":00-03:00");
}
function agenda(ref, cfg, agora = new Date()) {
  const data = hoje(ref),
    atual = hoje(agora);
  if (data < atual) return [];
  const dias = [...new Set((cfg.dias || [0]).map(Number))].filter(
    (n) => Number.isInteger(n) && n >= 0 && n <= 365,
  );
  return dias
    .map((dia) => ({ dia, data: somar(data, -dia) }))
    .filter((x) => x.data >= atual)
    .map((x) => ({
      ...x,
      quando: new Date(
        Math.max(+instante(x.data, cfg.hora || "09:00"), +agora),
      ),
    }));
}
module.exports = { hoje, somar, instante, agenda };
