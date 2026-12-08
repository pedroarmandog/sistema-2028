"use strict";
const { TextDecoder } = require("node:util");
const crypto = require("node:crypto"),
  xml2js = require("xml2js"),
  sax = require("sax");
const MAX_BYTES = 5 * 1024 * 1024,
  NS = "http://www.portalfiscal.inf.br/nfe";
const erro = (m, status = 422) =>
  Object.assign(Error(m), { status, publica: true });
const lista = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const texto = (v) =>
  typeof v === "string" || typeof v === "number" ? String(v) : "";
function original(base64) {
  if (
    typeof base64 !== "string" ||
    !base64 ||
    base64.length > Math.ceil(MAX_BYTES / 3) * 4 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(base64) ||
    base64.length % 4
  )
    throw erro("Arquivo XML ausente, inválido ou maior que 5 MB.", 400);
  const b = Buffer.from(base64, "base64");
  if (!b.length || b.length > MAX_BYTES || b.toString("base64") !== base64)
    throw erro("Arquivo XML inválido ou maior que 5 MB.", 400);
  return b;
}
function decodificar(b) {
  let encoding = "utf-8";
  if (b[0] === 255 && b[1] === 254) encoding = "utf-16le";
  else if (b[0] === 254 && b[1] === 255) encoding = "utf-16be";
  else {
    const declared = b
      .subarray(0, 200)
      .toString("ascii")
      .match(/encoding\s*=\s*["']([^"']+)["']/i)?.[1]
      ?.toLowerCase();
    if (declared) {
      if (
        !["utf-8", "utf8", "iso-8859-1", "windows-1252", "us-ascii"].includes(
          declared,
        )
      )
        throw erro("Codificação XML não suportada.");
      encoding = declared === "utf8" ? "utf-8" : declared;
    }
  }
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(b);
  } catch {
    throw erro("A codificação do XML é inválida.");
  }
}
function chaveValida(k) {
  if (!/^\d{44}$/.test(k)) return false;
  let s = 0,
    p = 2;
  for (let i = 42; i >= 0; i--) {
    s += Number(k[i]) * p;
    p = p === 9 ? 2 : p + 1;
  }
  const dv = 11 - (s % 11);
  return Number(k[43]) === (dv >= 10 ? 0 : dv);
}
async function analisar(bytes) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > MAX_BYTES)
    throw erro("Arquivo XML inválido ou maior que 5 MB.", 400);
  const xml = decodificar(bytes);
  if (/<!\s*(DOCTYPE|ENTITY)/i.test(xml))
    throw erro("XML com DTD ou entidades externas não é permitido.");
  let parsed;
  try {
    let depth = 0,
      nodes = 0;
    const p = sax.parser(true, { xmlns: true });
    p.onopentag = (n) => {
      if (++depth > 64 || ++nodes > 100000) throw Error("limite");
      if (
        ["NFe", "nfeProc", "infNFe", "emit", "dest", "det", "protNFe"].includes(
          n.local,
        ) &&
        n.uri !== NS
      )
        throw Error("namespace");
    };
    p.onclosetag = () => depth--;
    p.write(xml).close();
    parsed = await xml2js.parseStringPromise(xml, {
      explicitArray: false,
      trim: false,
      strict: true,
      tagNameProcessors: [xml2js.processors.stripPrefix],
    });
  } catch {
    throw erro(
      "XML fiscal malformado, com namespace inválido ou estrutura excessiva.",
    );
  }
  const proc = parsed.nfeProc,
    nota = proc?.NFe || parsed.NFe,
    inf = nota?.infNFe;
  if (
    !inf ||
    Array.isArray(inf) ||
    Array.isArray(nota) ||
    Array.isArray(proc) ||
    !inf.ide ||
    !inf.emit ||
    !inf.dest
  )
    throw erro("O arquivo deve conter uma única NF-e completa.");
  if (
    [inf.ide, inf.emit, inf.dest].some(
      (v) => !v || typeof v !== "object" || Array.isArray(v),
    ) ||
    !texto(inf.emit.xNome) ||
    !texto(inf.dest.xNome) ||
    texto(inf.emit.xNome).length > 60 ||
    texto(inf.dest.xNome).length > 60
  )
    throw erro("Identificação de emitente/destinatário inválida.");
  const ide = inf.ide,
    k = texto(inf.$?.Id).replace(/^NFe/, "");
  if (!chaveValida(k)) throw erro("Chave de acesso da NF-e inválida.");
  if (
    k.slice(0, 2) !== texto(ide.cUF) ||
    k.slice(2, 6) !==
      texto(ide.dhEmi || ide.dEmi)
        .slice(2, 7)
        .replace("-", "") ||
    k.slice(6, 20) !== texto(inf.emit.CNPJ) ||
    k.slice(20, 22) !== texto(ide.mod) ||
    Number(k.slice(22, 25)) !== Number(ide.serie) ||
    Number(k.slice(25, 34)) !== Number(ide.nNF) ||
    k[34] !== texto(ide.tpEmis)
  )
    throw erro("A chave de acesso diverge dos dados da NF-e.");
  const civil = texto(ide.dhEmi || ide.dEmi).slice(0, 10),
    d = new Date(civil + "T00:00:00Z");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(civil) ||
    !Number.isFinite(+d) ||
    d.toISOString().slice(0, 10) !== civil ||
    !["1", "2"].includes(texto(ide.tpAmb))
  )
    throw erro("Data ou ambiente fiscal inválido.");
  const itens = lista(inf.det);
  if (
    !itens.length ||
    itens.length > 1000 ||
    itens.some((d) => !d.prod || !texto(d.prod.xProd))
  )
    throw erro("NF-e sem produtos válidos ou com mais de 1.000 itens.");
  const total = inf.total?.ICMSTot;
  if (!total || !/^\d+(?:\.\d{1,2})?$/.test(texto(total.vNF)))
    throw erro("Valor total da NF-e ausente ou inválido.");
  const prot = proc?.protNFe?.infProt;
  if (Array.isArray(prot) || (prot && texto(prot.chNFe) !== k))
    throw erro("O protocolo de autorização não corresponde à NF-e.");
  const versao = texto(inf.$?.versao),
    danfe =
      texto(ide.mod) === "55" &&
      ["3.10", "4.00"].includes(versao) &&
      ["1", "6", "7"].includes(texto(ide.tpEmis)) &&
      ["1", "2"].includes(texto(ide.tpImp));
  return {
    bytes,
    xml,
    inf,
    ide,
    itens,
    prot,
    chave: k,
    numero: texto(ide.nNF),
    serie: texto(ide.serie),
    emitente: inf.emit,
    destinatario: inf.dest,
    total,
    versao,
    danfe,
    autorizado: !!(
      prot &&
      ["100", "150"].includes(texto(prot.cStat)) &&
      texto(prot.nProt)
    ),
    homologacao: texto(ide.tpAmb) === "2",
    sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
  };
}
function rascunho(n) {
  const t = n.total,
    transp = n.inf.transp || {};
  return {
    fornecedor: texto(n.emitente.xNome),
    numero: n.numero,
    serie: n.serie,
    chaveAcesso: n.chave,
    dataEmissao: texto(n.ide.dhEmi || n.ide.dEmi).slice(0, 10),
    valorTotal: t.vNF,
    totalProdutos: t.vProd,
    frete: t.vFrete || 0,
    seguro: t.vSeg || 0,
    desconto: t.vDesc || 0,
    despesa: t.vOutro || 0,
    icmsST: t.vST || 0,
    ipi: t.vIPI || 0,
    transportador: texto(transp.transporta?.xNome),
    fretePorConta: texto(transp.modFrete),
    observacao: texto(n.inf.infAdic?.infCpl),
    situacao: "pendente",
    itens: n.itens.map(({ prod: p }) => ({
      codigo: texto(p.cProd),
      ncm: texto(p.NCM),
      cfop: texto(p.CFOP),
      descricao: texto(p.xProd),
      unidade: texto(p.uCom),
      quantidade: texto(p.qCom),
      unitario: texto(p.vUnCom),
      totalBruto: texto(p.vProd),
      fator: 1,
      entEstoque: texto(p.qCom),
    })),
  };
}
module.exports = {
  analisar,
  original,
  rascunho,
  chaveValida,
  erro,
  MAX_BYTES,
  lista,
  texto,
};
