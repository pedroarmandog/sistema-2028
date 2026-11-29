"use strict";
function decimal(tipo) {
  const m = /^(?:DECIMAL|NUMERIC)\s*\(\s*(\d+)\s*,\s*(\d+)\s*\)/i.exec(
    String(tipo),
  );
  return m
    ? {
        precisao: Number(m[1]),
        escala: Number(m[2]),
        inteiros: Number(m[1]) - Number(m[2]),
      }
    : null;
}
function compativel(tipo) {
  const d = decimal(tipo);
  return !!d && d.escala >= 3 && d.inteiros >= 12;
}
function destino(tipo) {
  const d = decimal(tipo),
    s = String(tipo).toUpperCase();
  if (
    !d &&
    !/^(TINYINT|SMALLINT|MEDIUMINT|INT|INTEGER|BIGINT|FLOAT|DOUBLE|REAL)\b/.test(
      s,
    )
  )
    throw Error(
      "Tipo de estoque não suportado para conversão automática: " + tipo,
    );
  const escala = Math.max(3, d?.escala || 0),
    inteiros = Math.max(12, d?.inteiros || (/^BIGINT\b/.test(s) ? 20 : 0));
  if (inteiros + escala > 65 || escala > 30)
    throw Error(
      "A precisão existente exige revisão manual; nenhuma redução será aplicada: " +
        tipo,
    );
  return {
    precisao: inteiros + escala,
    escala,
    inteiros,
    unsigned: /\bUNSIGNED\b/i.test(s),
  };
}
module.exports = { decimal, compativel, destino };
