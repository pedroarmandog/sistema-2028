const crypto = require("node:crypto");
function chave(numero = "123", serie = "1") {
  const s =
    "35" +
    "2612" +
    "12345678000195" +
    "55" +
    serie.padStart(3, "0") +
    numero.padStart(9, "0") +
    "1" +
    "12345678";
  let sum = 0,
    w = 2;
  for (let i = 42; i >= 0; i--) {
    sum += Number(s[i]) * w;
    w = w === 9 ? 2 : w + 1;
  }
  const dv = 11 - (sum % 11);
  return s + (dv >= 10 ? 0 : dv);
}
function xml({
  numero = "123",
  serie = "1",
  itens = 2,
  protocolo = true,
  extra = "",
  descricao = "Produto de teste",
  encoding = "UTF-8",
} = {}) {
  const k = chave(numero, serie);
  return Buffer.from(
    `\ufeff<?xml version="1.0" encoding="${encoding}"?>\n<nfeProc versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe versao="4.00" Id="NFe${k}"><ide><cUF>35</cUF><natOp>Compra de mercadorias</natOp><mod>55</mod><serie>${serie}</serie><nNF>${numero}</nNF><dhEmi>2026-12-08T10:20:30-03:00</dhEmi><tpNF>1</tpNF><tpImp>1</tpImp><tpEmis>1</tpEmis><tpAmb>2</tpAmb></ide><emit><CNPJ>12345678000195</CNPJ><xNome>FORNECEDOR FICTÍCIO LTDA</xNome><IE>123456789</IE><CRT>3</CRT><enderEmit><xLgr>Rua de Teste</xLgr><nro>10</nro><xBairro>Centro</xBairro><xMun>São Paulo</xMun><UF>SP</UF><CEP>01001000</CEP><fone>1133334444</fone></enderEmit></emit><dest><CNPJ>11111111111111</CNPJ><xNome>DESTINATÁRIO FICTÍCIO</xNome><IE>ISENTO</IE><enderDest><xLgr>Rua Exemplo</xLgr><nro>20</nro><xBairro>Bairro</xBairro><xMun>Belo Horizonte</xMun><UF>MG</UF><CEP>30000000</CEP></enderDest></dest>${Array.from({ length: itens }, (_, i) => `<det nItem="${i + 1}"><prod><cProd>P${i + 1}</cProd><xProd>${descricao} ${i + 1}</xProd><NCM>23099010</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>2.0000</qCom><vUnCom>25.5000000000</vUnCom><vProd>51.00</vProd></prod><imposto><ICMS><ICMS00><orig>0</orig><CST>00</CST><vBC>51.00</vBC><pICMS>18.00</pICMS><vICMS>9.18</vICMS></ICMS00></ICMS><PIS><PISAliq><CST>01</CST><vBC>51.00</vBC><pPIS>1.65</pPIS><vPIS>0.84</vPIS></PISAliq></PIS><COFINS><COFINSAliq><CST>01</CST><vCOFINS>3.88</vCOFINS></COFINSAliq></COFINS><IPI><IPITrib><CST>50</CST><pIPI>0.00</pIPI><vIPI>0.00</vIPI></IPITrib></IPI></imposto><infAdProd>Preservar informação fiscal ${i + 1}</infAdProd></det>`).join("")}<total><ICMSTot><vBC>${itens * 51}.00</vBC><vICMS>${(itens * 9.18).toFixed(2)}</vICMS><vBCST>0.00</vBCST><vST>0.00</vST><vProd>${itens * 51}.00</vProd><vFrete>0.00</vFrete><vSeg>0.00</vSeg><vDesc>0.00</vDesc><vII>0.00</vII><vIPI>0.00</vIPI><vPIS>1.68</vPIS><vCOFINS>7.76</vCOFINS><vOutro>0.00</vOutro><vNF>${itens * 51}.00</vNF><vTotTrib>20.00</vTotTrib></ICMSTot></total><transp><modFrete>9</modFrete><vol><qVol>2</qVol><esp>CAIXAS</esp><pesoL>10.000</pesoL><pesoB>11.000</pesoB></vol></transp><infAdic><infCpl>Documento fictício de homologação — conteúdo &amp; assinatura preservados. ${extra}</infCpl></infAdic></infNFe><Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><SignatureValue>ASSINATURA-FICTICIA-NAO-VALIDA</SignatureValue></Signature></NFe>${protocolo ? `<protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><chNFe>${k}</chNFe><dhRecbto>2026-12-08T10:20:40-03:00</dhRecbto><nProt>135260000000001</nProt><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e (simulado)</xMotivo></infProt></protNFe>` : ""}</nfeProc>\n`,
    "utf8",
  );
}
// Exercita o objeto de exportação real usado pelo app, sem conectar ao banco de produção.
function registroProducao(f) {
  const fs = require("node:fs"),
    path = require("node:path"),
    vm = require("node:vm");
  const source = fs.readFileSync(
    path.resolve(__dirname, "../../backend/models/index.js"),
    "utf8",
  );
  const exportsCode = source.slice(source.indexOf("module.exports = {"));
  const module = { exports: {} };
  const context = {
    module,
    sequelize: f.db,
    require(spec) {
      if (spec === "../services/midias")
        return { modelo: () => f.db.models.MidiaArquivo };
      return f.load("backend/models/" + spec.replace(/^\.\//, "") + ".js");
    },
  };
  for (const m of exportsCode.matchAll(/^  (\w+),/gm))
    context[m[1]] = f.ERP[m[1]];
  vm.runInNewContext(exportsCode, context);
  return module.exports;
}
async function ambiente(t) {
  const f = await require("../multiempresa/fixture.cjs").fixture(t, {
      somenteModelos: true,
    }),
    express = require("express"),
    jwt = require("jsonwebtoken");
  const app = express();
  app.use(express.json({ limit: "12mb" }));
  app.use(f.load("backend/middleware/authUser.js").authUser);
  const registry = registroProducao(f);
  const mov = f
    .load("backend/routes/movimentacoesEstoqueRoutes.js")
    .criarRotas(registry);
  app.use("/api", mov);
  app.use(
    "/api/entrada",
    f.load("backend/routes/entradaDocumentosRoutes.js").criar(registry, mov),
  );
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  t.after(
    () =>
      new Promise((r) => {
        server.closeAllConnections();
        server.close(r);
      }),
  );
  const base = "http://127.0.0.1:" + server.address().port;
  const call = async (path, { empresa = 1, method = "GET", body } = {}) => {
    const token = empresa
      ? jwt.sign({ id: empresa, empresaId: empresa }, f.secret, {
          expiresIn: "1h",
        })
      : null;
    const r = await fetch(base + "/api/entrada" + path, {
      method,
      headers: {
        ...(token ? { Authorization: "Bearer " + token } : {}),
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const bytes = Buffer.from(await r.arrayBuffer());
    let data;
    try {
      data = JSON.parse(bytes);
    } catch {}
    return { status: r.status, headers: r.headers, bytes, data };
  };
  const importar = (bytes, empresa = 1) =>
    call("/import-xml", {
      empresa,
      method: "POST",
      body: { xmlOriginalBase64: bytes.toString("base64") },
    });
  return { ...f, call, importar };
}
module.exports = { xml, chave, ambiente, registroProducao };
