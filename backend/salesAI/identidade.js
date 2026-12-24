"use strict";
// LID é um identificador opaco. Nunca convertê-lo em telefone por seus dígitos.
function jid(v) {
  if (typeof v !== "string") return null;
  const n = v
    .replace(/:\d+@/, "@")
    .replace(/@hosted\.lid$/, "@lid")
    .replace(/@hosted$/, "@s.whatsapp.net");
  return /^\d{1,30}@lid$/.test(n) || /^[1-9]\d{9,14}@s\.whatsapp\.net$/.test(n)
    ? n
    : null;
}
const pn = (v) => {
  const n = jid(v);
  return n?.endsWith("@s.whatsapp.net") ? n : null;
};
const lista = (v) => [...new Set(v.map(jid).filter(Boolean))].slice(0, 8);
module.exports = { jid, pn, lista };
