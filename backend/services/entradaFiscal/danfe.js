"use strict";
const PDFDocument = require("pdfkit"),
  { lista, texto, erro } = require("./xml");
const patterns = require("./code128.json");
const cash = (v) => {
  const s = texto(v);
  if (!s) return "";
  const [a, b = ""] = s.split(".");
  return a.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + (b ? "," + b : "");
};
const date = (v) =>
  texto(v).replace(
    /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}:\d{2}).*)?$/,
    (m, a, b, c, d) => `${c}/${b}/${a}${d ? " " + d : ""}`,
  );
const docFiscal = (v) => {
  const s = texto(v);
  return s.length === 14
    ? s.replace(/^(..)(...)(...)(....)(..)$/, "$1.$2.$3/$4-$5")
    : s.length === 11
      ? s.replace(/^(...)(...)(...)(..)$/, "$1.$2.$3-$4")
      : s;
};
const address = (e) =>
  [e?.xLgr, e?.nro, e?.xCpl, e?.xBairro, e?.xMun, e?.UF, e?.CEP]
    .filter(Boolean)
    .join(" · ");
function simbolos(chave) {
  const dados = chave.match(/../g).map(Number);
  let sum = 105;
  dados.forEach((n, i) => (sum += n * (i + 1)));
  return [105, ...dados, sum % 103, 106];
}
function barras(doc, chave, x, y, w, h) {
  const symbols = simbolos(chave),
    total = symbols.reduce(
      (n, v) => n + [...patterns[v]].reduce((n, c) => n + Number(c), 0),
      20,
    ),
    u = w / total;
  let pos = x + 10 * u;
  for (const v of symbols) {
    let bar = true;
    for (const width of patterns[v]) {
      const bw = Number(width) * u;
      if (bar) doc.rect(pos, y, bw, h).fill("black");
      pos += bw;
      bar = !bar;
    }
  }
}
function gerar(n) {
  if (!n.danfe)
    throw erro(
      "DANFE disponível somente para NF-e modelo 55, versões 3.10/4.00, emissão normal ou SVC e impressão retrato/paisagem. O XML original pode ser baixado.",
      422,
    );
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
        size: "A4",
        layout: texto(n.ide.tpImp) === "2" ? "landscape" : "portrait",
        margin: 18,
        bufferPages: true,
        info: {
          Title: `DANFE NF-e ${n.numero}`,
          Author: texto(n.emitente.xNome),
        },
      }),
      chunks = [];
    doc.on("data", (b) => chunks.push(b));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    try {
      const M = 18,
        W = doc.page.width - M * 2,
        BOTTOM = doc.page.height - 38;
      let y = M;
      function t(v, x, yy, w, size = 8, bold = false, align = "left", height) {
        doc
          .font(bold ? "Helvetica-Bold" : "Helvetica")
          .fontSize(size)
          .fillColor("black")
          .text(String(v ?? ""), x, yy, {
            width: w,
            align,
            lineGap: 0,
            ...(height ? { height, ellipsis: true } : {}),
          });
      }
      function cell(label, value, x, yy, w, h = 29, size = 8) {
        doc.lineWidth(0.45).rect(x, yy, w, h).stroke();
        t(label, x + 3, yy + 3, w - 6, 5.5, false, "left", 11);
        t(value, x + 3, yy + 14, w - 6, size, false, "left", h - 16);
      }
      function grid(values, h = 29) {
        const w = W / values.length;
        h = Math.max(
          h,
          ...values.map(
            ([l, v]) =>
              doc
                .font("Helvetica")
                .fontSize(8)
                .heightOfString(String(v ?? ""), { width: w - 6 }) + 24,
          ),
        );
        values.forEach(([l, v], i) => cell(l, v, M + w * i, y, w, h));
        y += h;
      }
      function title(v) {
        t(v, M, y + 3, W, 7, true);
        y += 14;
      }
      function aviso() {
        const message = n.homologacao
          ? "EMITIDA EM AMBIENTE DE HOMOLOGAÇÃO — SEM VALOR FISCAL"
          : !n.autorizado
            ? "SEM PROTOCOLO VÁLIDO DE AUTORIZAÇÃO — SEM VALOR FISCAL"
            : "";
        if (message) {
          t(message, M, y, W, 11, true, "center");
          y += 24;
        }
      }
      function topo(completo) {
        aviso();
        if (completo) {
          cell(
            `RECEBEMOS DE ${texto(n.emitente.xNome)} OS PRODUTOS CONSTANTES DA NOTA FISCAL INDICADA AO LADO`,
            "DATA DE RECEBIMENTO                         IDENTIFICAÇÃO E ASSINATURA DO RECEBEDOR",
            M,
            y,
            W - 100,
            32,
            7,
          );
          cell(
            "NF-e",
            `Nº ${n.numero}   SÉRIE ${n.serie}`,
            M + W - 100,
            y,
            100,
            32,
            9,
          );
          y += 37;
        }
        const h = 97,
          emitW = W * 0.45,
          danfeW = 78,
          keyW = W - emitW - danfeW;
        doc.rect(M, y, emitW, h).stroke();
        t(n.emitente.xNome, M + 5, y + 8, emitW - 10, 11, true, "center", 30);
        t(
          address(n.emitente.enderEmit),
          M + 6,
          y + 42,
          emitW - 12,
          7,
          false,
          "center",
          27,
        );
        t(
          `CNPJ ${docFiscal(n.emitente.CNPJ)}   IE ${texto(n.emitente.IE)}\nFone ${texto(n.emitente.enderEmit?.fone)}`,
          M + 5,
          y + 72,
          emitW - 10,
          7,
          false,
          "center",
          22,
        );
        const x = M + emitW;
        doc.rect(x, y, danfeW, h).stroke();
        t("DANFE", x + 3, y + 6, danfeW - 6, 12, true, "center");
        t(
          "Documento Auxiliar da Nota Fiscal Eletrônica",
          x + 4,
          y + 23,
          danfeW - 8,
          6.5,
          false,
          "center",
          24,
        );
        t(
          `${texto(n.ide.tpNF) === "0" ? "0 - ENTRADA" : "1 - SAÍDA"}\nNº ${n.numero}\nSÉRIE ${n.serie}`,
          x + 4,
          y + 52,
          danfeW - 8,
          8,
          true,
          "center",
          42,
        );
        const kx = x + danfeW;
        doc.rect(kx, y, keyW, h).stroke();
        barras(doc, n.chave, kx + 5, y + 7, keyW - 10, 39);
        t("CHAVE DE ACESSO", kx + 4, y + 49, keyW - 8, 5.5);
        t(
          n.chave.match(/.{1,4}/g).join(" "),
          kx + 4,
          y + 59,
          keyW - 8,
          6.5,
          true,
          "center",
          18,
        );
        t(
          "Consulta de autenticidade no Portal Nacional da NF-e\nwww.nfe.fazenda.gov.br/portal",
          kx + 4,
          y + 78,
          keyW - 8,
          6,
          false,
          "center",
          17,
        );
        y += h;
        grid(
          [
            ["NATUREZA DA OPERAÇÃO", texto(n.ide.natOp)],
            [
              "PROTOCOLO DE AUTORIZAÇÃO DE USO",
              n.prot
                ? `${texto(n.prot.nProt)} ${date(n.prot.dhRecbto)} (cStat ${texto(n.prot.cStat)})`
                : "SEM PROTOCOLO DE AUTORIZAÇÃO",
            ],
          ],
          31,
        );
        if (!completo) return;
        grid([
          ["INSCRIÇÃO ESTADUAL", texto(n.emitente.IE)],
          ["INSCRIÇÃO ESTADUAL DO SUBST. TRIBUTÁRIO", texto(n.emitente.IEST)],
          ["CNPJ", docFiscal(n.emitente.CNPJ)],
          ["REGIME TRIBUTÁRIO (CRT)", texto(n.emitente.CRT)],
        ]);
        title("DESTINATÁRIO / REMETENTE");
        const d = n.destinatario,
          e = d.enderDest || {};
        grid([
          ["NOME / RAZÃO SOCIAL", texto(d.xNome)],
          ["CNPJ / CPF", docFiscal(d.CNPJ || d.CPF)],
          ["DATA DA EMISSÃO", date(n.ide.dhEmi || n.ide.dEmi)],
        ]);
        grid([
          ["ENDEREÇO", [e.xLgr, e.nro, e.xCpl].filter(Boolean).join(", ")],
          ["BAIRRO / DISTRITO", texto(e.xBairro)],
          ["CEP", texto(e.CEP)],
        ]);
        grid([
          ["MUNICÍPIO / UF", `${texto(e.xMun)} / ${texto(e.UF)}`],
          ["FONE / FAX", texto(e.fone)],
          ["INSCRIÇÃO ESTADUAL", texto(d.IE)],
          ["ENTRADA / SAÍDA", date(n.ide.dhSaiEnt || n.ide.dSaiEnt)],
        ]);
        const f = n.inf.cobr?.fat;
        if (f) {
          title("FATURA");
          grid([
            ["NÚMERO", texto(f.nFat)],
            ["VALOR ORIGINAL", cash(f.vOrig)],
            ["DESCONTO", cash(f.vDesc)],
            ["VALOR LÍQUIDO", cash(f.vLiq)],
          ]);
        }
        title("CÁLCULO DO IMPOSTO");
        const v = n.total;
        grid([
          ["BASE CÁLCULO ICMS", cash(v.vBC)],
          ["VALOR ICMS", cash(v.vICMS)],
          ["BASE CÁLCULO ICMS ST", cash(v.vBCST)],
          ["VALOR ICMS ST", cash(v.vST)],
          ["VALOR TOTAL PRODUTOS", cash(v.vProd)],
        ]);
        grid([
          ["VALOR FRETE", cash(v.vFrete)],
          ["VALOR SEGURO", cash(v.vSeg)],
          ["DESCONTO", cash(v.vDesc)],
          ["OUTRAS DESPESAS", cash(v.vOutro)],
          ["VALOR IPI", cash(v.vIPI)],
          ["VALOR TOTAL DA NOTA", cash(v.vNF)],
        ]);
        grid([
          ["PIS", cash(v.vPIS)],
          ["COFINS", cash(v.vCOFINS)],
          ["II", cash(v.vII)],
          ["ICMS DESONERADO", cash(v.vICMSDeson)],
          ["FCP", cash(v.vFCP)],
          ["TRIBUTOS APROXIMADOS", cash(v.vTotTrib)],
        ]);
        const tr = n.inf.transp || {},
          transport = tr.transporta || {},
          vol = lista(tr.vol)[0] || {},
          veiculo = tr.veicTransp || {};
        title("TRANSPORTADOR / VOLUMES TRANSPORTADOS");
        grid([
          ["RAZÃO SOCIAL", texto(transport.xNome)],
          ["FRETE POR CONTA", texto(tr.modFrete)],
          ["CÓDIGO ANTT", texto(veiculo.RNTC)],
          ["PLACA / UF", `${texto(veiculo.placa)} ${texto(veiculo.UF)}`],
          ["CNPJ / CPF", docFiscal(transport.CNPJ || transport.CPF)],
        ]);
        grid([
          ["ENDEREÇO", texto(transport.xEnder)],
          ["MUNICÍPIO / UF", `${texto(transport.xMun)} ${texto(transport.UF)}`],
          ["INSCRIÇÃO ESTADUAL", texto(transport.IE)],
        ]);
        grid([
          ["QUANTIDADE", texto(vol.qVol)],
          ["ESPÉCIE", texto(vol.esp)],
          ["MARCA / NUMERAÇÃO", `${texto(vol.marca)} ${texto(vol.nVol)}`],
          ["PESO BRUTO", cash(vol.pesoB)],
          ["PESO LÍQUIDO", cash(vol.pesoL)],
        ]);
      }
      const cols = [
        ["CÓDIGO", 0.065],
        ["DESCRIÇÃO DOS PRODUTOS / SERVIÇOS", 0.275],
        ["NCM / SH", 0.068],
        ["CST / CSOSN", 0.05],
        ["CFOP", 0.043],
        ["UNID.", 0.037],
        ["QUANT.", 0.067],
        ["VALOR UNITÁRIO", 0.08],
        ["VALOR TOTAL", 0.075],
        ["BC ICMS", 0.07],
        ["V. ICMS", 0.057],
        ["V. IPI", 0.048],
        ["ALÍQ. ICMS / IPI", 0.065],
      ];
      const factor = cols.reduce((s, c) => s + c[1], 0);
      const widths = cols.map((c) => (W * c[1]) / factor);
      function cabItens() {
        title("DADOS DOS PRODUTOS / SERVIÇOS");
        let x = M;
        cols.forEach(([name], i) => {
          doc.rect(x, y, widths[i], 24).stroke();
          t(name, x + 2, y + 4, widths[i] - 4, 5, true, "left", 19);
          x += widths[i];
        });
        y += 24;
      }
      function pagina(itens = false) {
        doc.addPage();
        y = M;
        topo(false);
        if (itens) cabItens();
      }
      function wrap(value, w, size = 7) {
        doc.font("Helvetica").fontSize(size);
        const result = [];
        for (const paragraph of String(value).split("\n")) {
          let line = "";
          for (const word of paragraph.split(/\s+/)) {
            if (doc.widthOfString(word) > w) {
              if (line) {
                result.push(line);
                line = "";
              }
              let fragment = "";
              for (const ch of word) {
                if (doc.widthOfString(fragment + ch) > w) {
                  result.push(fragment);
                  fragment = "";
                }
                fragment += ch;
              }
              line = fragment;
              continue;
            }
            if (line && doc.widthOfString(line + " " + word) > w) {
              result.push(line);
              line = word;
            } else line += (line ? " " : "") + word;
          }
          result.push(line);
        }
        return result;
      }
      function flat(o, prefix = "") {
        const vals = [];
        for (const [k, v] of Object.entries(o || {})) {
          if (k === "$") continue;
          const name = prefix ? prefix + "." + k : k;
          if (v && typeof v === "object") vals.push(...flat(v, name));
          else if (texto(v)) vals.push(`${name}: ${texto(v)}`);
        }
        return vals;
      }
      topo(true);
      if (y > BOTTOM - 60) pagina();
      cabItens();
      for (const item of n.itens) {
        const p = item.prod,
          imp = item.imposto || {},
          icms =
            Object.values(imp.ICMS || {}).find(
              (v) => v && typeof v === "object",
            ) || {},
          ipi = imp.IPI?.IPITrib || {};
        const desc = [
          texto(p.xProd),
          texto(item.infAdProd),
          ...flat(imp.PIS, "PIS"),
          ...flat(imp.COFINS, "COFINS"),
          ...flat(imp.IBSCBS, "IBS/CBS"),
          ...flat(imp.IS, "IS"),
        ]
          .filter(Boolean)
          .join("\n");
        const lines = wrap(desc, widths[1] - 6);
        let first = true;
        while (lines.length) {
          if (y > BOTTOM - 24) pagina(true);
          const max = Math.max(1, Math.floor((BOTTOM - y - 6) / 9)),
            chunk = lines.splice(0, max),
            h = Math.max(24, chunk.length * 9 + 6);
          let x = M;
          const vals = first
            ? [
                texto(p.cProd),
                chunk.join("\n"),
                texto(p.NCM),
                texto(icms.orig) + texto(icms.CST || icms.CSOSN),
                texto(p.CFOP),
                texto(p.uCom),
                cash(p.qCom),
                cash(p.vUnCom),
                cash(p.vProd),
                cash(icms.vBC),
                cash(icms.vICMS),
                cash(ipi.vIPI),
                `${cash(icms.pICMS)} / ${cash(ipi.pIPI)}`,
              ]
            : ["", chunk.join("\n"), ...Array(11).fill("")];
          vals.forEach((v, i) => {
            doc.rect(x, y, widths[i], h).stroke();
            t(
              v,
              x + 3,
              y + 3,
              widths[i] - 6,
              i === 1 ? 7 : 6,
              false,
              i === 1 ? "left" : "right",
              h - 4,
            );
            x += widths[i];
          });
          y += h;
          first = false;
        }
      }
      const adicionais = [
        n.inf.infAdic?.infAdFisco,
        lista(n.inf.transp?.vol).length > 1
          ? flat(n.inf.transp.vol, "VOLUMES").join("\n")
          : "",
        address(n.emitente.enderEmit).length > 110
          ? "Endereço completo do emitente: " + address(n.emitente.enderEmit)
          : "",
        address(n.destinatario.enderDest).length > 110
          ? "Endereço completo do destinatário: " +
            address(n.destinatario.enderDest)
          : "",
        n.inf.infAdic?.infCpl,
        ...flat(n.inf.total?.IBSCBSTot, "TOTAIS IBS/CBS"),
        ...flat(n.inf.total?.ISTot, "TOTAIS IS"),
        ...flat(n.inf.cobr?.dup, "DUPLICATAS"),
        ...flat(n.inf.pag, "PAGAMENTO"),
        n.prot
          ? `Protocolo incluído no XML importado: ${texto(n.prot.nProt)}. Situação atual não consultada na SEFAZ.`
          : "Documento sem protocolo de autorização.",
      ]
        .filter(Boolean)
        .join("\n");
      const lines = wrap(adicionais, W - 8, 7);
      let first = true;
      while (lines.length) {
        if (y > BOTTOM - 50) pagina();
        title(
          first
            ? "DADOS ADICIONAIS — INFORMAÇÕES COMPLEMENTARES"
            : "DADOS ADICIONAIS — CONTINUAÇÃO",
        );
        const max = Math.max(1, Math.floor((BOTTOM - y - 8) / 9)),
          chunk = lines.splice(0, max),
          h = chunk.length * 9 + 8;
        doc.rect(M, y, W, h).stroke();
        t(chunk.join("\n"), M + 4, y + 4, W - 8, 7, false, "left", h - 4);
        y += h;
        first = false;
      }
      const range = doc.bufferedPageRange();
      for (let i = 0; i < range.count; i++) {
        doc.switchToPage(i);
        t(
          `NF-e ${n.numero} · Série ${n.serie}     Página ${i + 1} de ${range.count}`,
          M,
          doc.page.height - 25,
          W,
          7,
          false,
          "right",
          10,
        );
      }
      doc.end();
    } catch (e) {
      doc.destroy();
      reject(e);
    }
  });
}
module.exports = { gerar, simbolos };
