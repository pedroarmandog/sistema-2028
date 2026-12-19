"use strict";

// Chamado somente após validar empresa, tutor e pet. Nunca busca URLs externas.
async function lerFoto(midias, empresaId, referencia) {
  const { base64, validar } = require("../midias/validar");
  const original = String(referencia).startsWith("data:image/")
    ? { bytes: base64(referencia) }
    : await midias().ler(empresaId, referencia);
  const imagem = await validar(original.bytes, { imagem: true, otimizar: false });
  return { ...original, bytes: imagem.bytes, tipo: imagem.tipo };
}

module.exports = { lerFoto };
