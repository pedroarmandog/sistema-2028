"use strict";
const { Op } = require("sequelize");
const crypto = require("node:crypto"),
  { erro, texto } = require("./regras");
const tipos = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "audio/mpeg",
  "audio/ogg",
  "audio/mp4",
  "audio/wav",
  "audio/x-wav",
  "video/mp4",
  "application/pdf",
]);
function criarMidias({ m, store, config }) {
  async function gravar(bytes, nome, categoria, voz = false) {
    const cfg = await config();
    if (
      !Buffer.isBuffer(bytes) ||
      !bytes.length ||
      bytes.length > cfg.maxArquivoMB * 1048576
    )
      throw erro("Arquivo vazio ou acima do limite configurado.");
    const { fileTypeFromBuffer } = await import("file-type");
    const tipo = await fileTypeFromBuffer(bytes);
    if (!tipo || !tipos.has(tipo.mime))
      throw erro("Use JPG, PNG, WebP, MP3, OGG, M4A, WAV, MP4 ou PDF.");
    if (
      voz &&
      (tipo.mime !== "audio/ogg" ||
        !bytes.subarray(0, 200).includes(Buffer.from("OpusHead")))
    )
      throw erro(
        "Mensagem de voz requer OGG/Opus. Envie como arquivo de áudio ou use a conversão local.",
      );
    const total = Number(await m.Media.sum("tamanho")) || 0;
    if (total + bytes.length > cfg.storageMB * 1048576)
      throw erro("Limite de armazenamento comercial atingido.", 409);
    const id = crypto.randomUUID(),
      sha256 = crypto.createHash("sha256").update(bytes).digest("hex"),
      chave = "sales-ai/privado/" + id + "." + tipo.ext;
    await store.gravar(chave, bytes, tipo.mime, sha256);
    return m.Media.create({
      id,
      nome: texto(nome, 160),
      categoria: texto(categoria, 100),
      tipo: tipo.mime,
      chave,
      tamanho: bytes.length,
      sha256,
      voz,
    });
  }
  async function salvar(bytes, nome, categoria, voz = false) {
    const dono = crypto.randomUUID(),
      ate = new Date(Date.now() + 120000);
    let acquired = false;
    try {
      await m.Lease.create({ id: "upload", dono, ate });
      acquired = true;
    } catch (e) {
      if (e.name !== "SequelizeUniqueConstraintError") throw e;
      const [n] = await m.Lease.update(
        { dono, ate },
        { where: { id: "upload", ate: { [Op.lte]: new Date() } } },
      );
      acquired = n === 1;
    }
    if (!acquired)
      throw erro(
        "Outro arquivo comercial está sendo salvo. Aguarde e tente novamente.",
        409,
      );
    try {
      return await gravar(bytes, nome, categoria, voz);
    } finally {
      await m.Lease.update(
        { ate: new Date() },
        { where: { id: "upload", dono } },
      );
    }
  }
  async function ler(id) {
    const r = await m.Media.findByPk(id);
    if (!r) throw erro("Mídia comercial não encontrada.", 404);
    return { row: r, bytes: await store.ler(r.chave) };
  }
  async function conteudo(c) {
    if (!c.mediaId) return { text: c.texto };
    const { row: r, bytes } = await ler(c.mediaId);
    if (r.tipo.startsWith("image/"))
      return { image: bytes, caption: c.texto || undefined };
    if (r.tipo.startsWith("audio/")) {
      if (c.voz && !r.voz)
        throw erro("Esta mídia não é OGG/Opus para mensagem de voz.");
      return { audio: bytes, mimetype: r.tipo, ptt: !!c.voz };
    }
    if (r.tipo.startsWith("video/"))
      return { video: bytes, caption: c.texto || undefined };
    return {
      document: bytes,
      mimetype: r.tipo,
      fileName: r.nome,
      caption: c.texto || undefined,
    };
  }
  async function excluir(row) {
    if (!store.excluir)
      throw erro("Armazenamento não permite excluir arquivos.", 503);
    await store.excluir(row.chave);
    await row.destroy();
  }
  return { salvar, ler, conteudo, excluir };
}
// Conversão opcional, sem shell e sem dependência paga. Arquivos temporários são removidos.
async function converterVoz(bytes, env = process.env) {
  if (!env.SALES_AI_FFMPEG_PATH)
    throw erro(
      "Conversão local indisponível. Configure SALES_AI_FFMPEG_PATH ou envie OGG/Opus.",
    );
  const { fileTypeFromBuffer } = await import("file-type");
  const detectado = await fileTypeFromBuffer(bytes);
  if (!detectado || !detectado.mime.startsWith("audio/"))
    throw erro("Selecione um arquivo de áudio reconhecido.");
  const fs = require("node:fs/promises"),
    os = require("node:os"),
    path = require("node:path"),
    { execFile } = require("node:child_process");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sales-ai-"));
  try {
    const input = path.join(dir, "entrada"),
      out = path.join(dir, "voz.ogg");
    await fs.writeFile(input, bytes);
    await new Promise((resolve, reject) =>
      execFile(
        env.SALES_AI_FFMPEG_PATH,
        [
          "-nostdin",
          "-protocol_whitelist",
          "file,pipe",
          "-i",
          input,
          "-t",
          "300",
          "-vn",
          "-c:a",
          "libopus",
          "-b:a",
          "32k",
          "-ac",
          "1",
          out,
        ],
        { timeout: 30000, maxBuffer: 1024 * 1024 },
        (e) =>
          e
            ? reject(erro("Não foi possível converter este áudio."))
            : resolve(),
      ),
    );
    return await fs.readFile(out);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
module.exports = { criarMidias, converterVoz };
