"use strict";
// Usa somente o transporte S3 existente; chave e tabela pertencem ao Sales AI.
function criar(env = process.env) {
  const transport =
    require("../services/midias/armazenamento").criarArmazenamento(env);
  return {
    ...transport,
    async excluir(chave) {
      if (!chave.startsWith("sales-ai/privado/"))
        throw Error("Chave fora do armazenamento comercial.");
      const { S3Client, DeleteObjectCommand } = require("@aws-sdk/client-s3");
      if (
        !env.MEDIA_S3_BUCKET ||
        !env.MEDIA_S3_ENDPOINT ||
        !env.MEDIA_S3_ACCESS_KEY_ID ||
        !env.MEDIA_S3_SECRET_ACCESS_KEY
      )
        throw Error("Armazenamento não configurado.");
      const client = new S3Client({
        endpoint: env.MEDIA_S3_ENDPOINT,
        region: env.MEDIA_S3_REGION || "auto",
        forcePathStyle: true,
        credentials: {
          accessKeyId: env.MEDIA_S3_ACCESS_KEY_ID,
          secretAccessKey: env.MEDIA_S3_SECRET_ACCESS_KEY,
        },
      });
      try {
        await client.send(
          new DeleteObjectCommand({ Bucket: env.MEDIA_S3_BUCKET, Key: chave }),
          { abortSignal: AbortSignal.timeout(15000) },
        );
      } finally {
        client.destroy();
      }
    },
  };
}
module.exports = { criar };
