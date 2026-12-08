"use strict";
const { DataTypes, QueryTypes, Op, fn, col, where } = require("sequelize");
const X = require("./xml");
const AUSENTE =
  "O XML original desta nota fiscal não está disponível. Não foi possível gerar o DANFE ou realizar o download.";
function modelo(db) {
  return (
    db.models.EntradaDocumentoFiscal ||
    db.define(
      "EntradaDocumentoFiscal",
      {
        empresa_id: {
          type: DataTypes.INTEGER,
          primaryKey: true,
          allowNull: false,
        },
        entrada_id: {
          type: DataTypes.INTEGER,
          primaryKey: true,
          allowNull: false,
        },
        chave: { type: DataTypes.STRING(44), allowNull: false },
        sha256: { type: DataTypes.STRING(64), allowNull: false },
        original: { type: DataTypes.BLOB("long"), allowNull: false },
      },
      { tableName: "entrada_documentos_fiscais" },
    )
  );
}
function criar(ERP) {
  const db = ERP.Entrada.sequelize,
    Documento = modelo(db);
  let pronto;
  const preparar = () =>
    (pronto ??= Documento.sync().catch((e) => {
      pronto = null;
      throw e;
    }));
  const empresa = (v) => {
    const n = Number(v);
    if (!Number.isSafeInteger(n) || n < 1)
      throw X.erro("Empresa não identificada.", 403);
    return n;
  };
  async function entrada(emp, id, transaction) {
    emp = empresa(emp);
    if (!/^[1-9]\d*$/.test(String(id)) || !Number.isSafeInteger(Number(id)))
      throw X.erro("Entrada não encontrada.", 404);
    const row = await ERP.Entrada.findOne({
      where: { id, empresa_id: emp },
      transaction,
      ...(transaction ? { lock: transaction.LOCK.UPDATE } : {}),
    });
    if (!row) throw X.erro("Entrada não encontrada nesta empresa.", 404);
    return row;
  }
  function conferir(row, n, { vincular = false } = {}) {
    if (vincular && !X.chaveValida(String(row.chaveAcesso || "")))
      throw X.erro(
        "Esta entrada manual não possui chave fiscal para comprovar o vínculo.",
        409,
      );
    if (row.chaveAcesso && String(row.chaveAcesso) !== n.chave)
      throw X.erro("O XML pertence a outra nota fiscal.", 409);
    for (const [k, v] of [
      ["numero", n.numero],
      ["serie", n.serie],
    ])
      if (
        row[k] != null &&
        String(row[k]).trim() &&
        Number(row[k]) !== Number(v)
      )
        throw X.erro("Número ou série do XML divergem da entrada.", 409);
    if (
      vincular &&
      row.valorTotal != null &&
      Math.round(Number(row.valorTotal) * 100) !==
        Math.round(Number(n.total.vNF) * 100)
    )
      throw X.erro(
        "O valor da nota diverge da entrada. Nenhum lançamento foi alterado.",
        409,
      );
  }
  async function gravar(emp, id, n, transaction) {
    await preparar();
    const row = await entrada(emp, id, transaction);
    conferir(row, n);
    const old = await Documento.findOne({
      where: { empresa_id: empresa(emp), entrada_id: id },
      transaction,
      ...(transaction ? { lock: transaction.LOCK.UPDATE } : {}),
    });
    if (old) {
      if (old.sha256 !== n.sha256)
        throw X.erro(
          "Já existe um XML original diferente vinculado a esta entrada.",
          409,
        );
      return;
    }
    await Documento.create(
      {
        empresa_id: empresa(emp),
        entrada_id: id,
        chave: n.chave,
        sha256: n.sha256,
        original: n.bytes,
      },
      { transaction },
    );
  }
  async function original(emp, id) {
    await preparar();
    const row = await entrada(emp, id);
    const doc = await Documento.findOne({
      where: { empresa_id: empresa(emp), entrada_id: id },
    });
    let bytes;
    if (doc) {
      bytes = Buffer.from(doc.original);
      const n = await X.analisar(bytes);
      if (n.sha256 !== doc.sha256 || n.chave !== doc.chave)
        throw X.erro(
          "O XML armazenado falhou na verificação de integridade.",
          409,
        );
      conferir(row, n);
      return { row, n };
    }
    // Colunas legadas: leitura somente na mesma linha e empresa. Nunca procurar por nome/número ou em tabela global sem autoria.
    const cols = await db
      .getQueryInterface()
      .describeTable(ERP.Entrada.getTableName());
    const nomes = [
      "xmlContent",
      "xmlOriginal",
      "xml_content",
      "xml_original",
    ].filter((k) => Object.hasOwn(cols, k));
    if (nomes.length) {
      const q = db.getQueryInterface().queryGenerator;
      const rows = await db.query(
        `SELECT ${nomes.map((k) => q.quoteIdentifier(k)).join(",")} FROM ${q.quoteTable(ERP.Entrada.getTableName())} WHERE id=:id AND empresa_id=:emp`,
        { replacements: { id, emp: empresa(emp) }, type: QueryTypes.SELECT },
      );
      for (const k of nomes) {
        const v = rows[0]?.[k];
        if (!v) continue;
        const n = await X.analisar(
          Buffer.isBuffer(v) ? v : Buffer.from(v, "utf8"),
        );
        conferir(row, n);
        return { row, n };
      }
    }
    throw X.erro(AUSENTE, 404);
  }
  async function status(emp, id) {
    const row = await entrada(emp, id);
    try {
      const { n } = await original(emp, id);
      return {
        disponivel: true,
        danfeDisponivel: n.danfe,
        chave: n.chave,
        sha256: n.sha256,
        mensagem: n.danfe
          ? ""
          : "XML disponível. O DANFE desta modalidade fiscal não é suportado.",
      };
    } catch (e) {
      if (!e.status) throw e;
      return {
        disponivel: false,
        danfeDisponivel: false,
        podeVincular: X.chaveValida(String(row.chaveAcesso || "")),
        mensagem: e.message,
      };
    }
  }
  async function vincular(emp, id, bytes) {
    const n = await X.analisar(bytes);
    await preparar();
    await db.transaction(async (transaction) => {
      const row = await entrada(emp, id, transaction);
      conferir(row, n, { vincular: true });
      await gravar(emp, id, n, transaction);
    });
    return { success: true, chave: n.chave };
  }
  async function fornecedor(emp, n, transaction) {
    if (!ERP.Fornecedor) return;
    const cnpj = X.texto(n.emitente.CNPJ);
    let f = await ERP.Fornecedor.findOne({
      where: {
        empresa_id: empresa(emp),
        [Op.and]: where(
          fn(
            "REPLACE",
            fn("REPLACE", fn("REPLACE", col("cnpj"), ".", ""), "/", ""),
            "-",
            "",
          ),
          cnpj,
        ),
      },
      transaction,
    });
    if (!f)
      f = await ERP.Fornecedor.create(
        {
          empresa_id: empresa(emp),
          nome: X.texto(n.emitente.xNome),
          cnpj,
          inscEstadual: X.texto(n.emitente.IE),
        },
        { transaction },
      );
    return f;
  }
  return {
    Documento,
    preparar,
    entrada,
    gravar,
    original,
    status,
    vincular,
    conferir,
    fornecedor,
  };
}
module.exports = { criar, modelo, AUSENTE, ...X };
