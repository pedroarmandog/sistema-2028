"use strict";
const { erro, telefone, texto, etapas } = require("./regras");
const campos = [
  "nome",
  "empresa",
  "telefone",
  "cidade",
  "estado",
  "segmento",
  "origem",
  "observacoes",
  "historico",
  "etiquetas",
  "etapa",
  "interesse",
  "ultimoContato",
  "proximoFollowup",
  "autorizacao",
  "evidencia",
];
function arquivo(bytes, nome) {
  if (bytes.length > 2 * 1048576) throw erro("Importe arquivos até 2 MB.");
  if (!/\.(csv|xlsx)$/i.test(nome)) throw erro("Use CSV ou XLSX.");
  const xlsx = require("xlsx"),
    book = xlsx.read(bytes, {
      type: "buffer",
      cellFormula: false,
      cellHTML: false,
      sheetRows: 502,
    });
  if (book.SheetNames.length < 1) throw erro("Planilha vazia.");
  const rows = xlsx.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], {
    header: 1,
    defval: "",
    raw: false,
  });
  if (rows.length > 501) throw erro("Importe no máximo 500 linhas por vez.");
  if ((rows[0] || []).length > 40) throw erro("Use até 40 colunas.");
  return {
    colunas: (rows[0] || []).map((v, i) => texto(v, 80) || "Coluna " + (i + 1)),
    linhas: rows.slice(1).map((r) => r.slice(0, 40).map((v) => texto(v, 4000))),
    campos,
  };
}
function mapear(linhas, mapa) {
  if (!Array.isArray(linhas) || linhas.length > 500)
    throw erro("Limite de 500 linhas.");
  return linhas.map((row, i) => {
    try {
      const r = {};
      for (const k of campos)
        if (Number.isInteger(mapa[k]) && mapa[k] >= 0 && mapa[k] < 40)
          r[k] = texto(
            row[mapa[k]],
            k === "historico" || k === "observacoes" ? 4000 : 500,
          );
      r.telefone = telefone(r.telefone);
      if (r.etapa && !etapas.includes(r.etapa)) throw erro("Etapa inválida.");
      if (r.ultimoContato && isNaN(Date.parse(r.ultimoContato)))
        throw erro("Data do último contato inválida.");
      if (r.proximoFollowup && isNaN(Date.parse(r.proximoFollowup)))
        throw erro("Data do próximo follow-up inválida.");
      // Planilhas comuns precisam apenas do telefone. Mantém descadastro explícito.
      const situacao = texto(r.autorizacao)
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
      r.autorizacao = [
        "descadastrado",
        "descadastrada",
        "opt-out",
        "optout",
        "nao autorizado",
      ].includes(situacao)
        ? "descadastrado"
        : "autorizado";
      return { linha: i + 2, dados: r };
    } catch (e) {
      return { linha: i + 2, erro: e.publica ? e.message : "Linha inválida." };
    }
  });
}
module.exports = { arquivo, mapear, campos };
