const { parentPort, workerData } = require("node:worker_threads");
try {
  const XLSX = require("xlsx"),
    bytes = Buffer.from(workerData.bytes);
  const xlsx = workerData.ext === "xlsx";
  // XLS exports may contain BIFF/OLE or tab-delimited text. Parse by content.
  const ole = bytes.subarray(0, 8).equals(Buffer.from("d0cf11e0a1b11ae1", "hex"));
  const biff = bytes[0] === 0x09 && [0x00, 0x02, 0x04, 0x08].includes(bytes[1]);
  const excel = xlsx || (workerData.ext === "xls" && (ole || biff));
  if (xlsx && (bytes[0] !== 0x50 || bytes[1] !== 0x4b))
    throw new Error("O arquivo não é XLSX.");
  if (!excel && bytes.includes(0))
    throw new Error("O arquivo deve conter uma planilha ou tabela de texto válida.");
  let entrada = bytes;
  if (!excel) {
    try {
      entrada = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      entrada = new TextDecoder("windows-1252").decode(bytes);
    }
  }
  const wb = XLSX.read(entrada, {
    type: excel ? "buffer" : "string",
    raw: true,
    cellFormula: true,
    cellHTML: false,
    sheetRows: 2502,
    bookVBA: true,
    cellDates: false,
    cellNF: true,
  });
  if (wb.vbaraw) throw new Error("Remova macros antes de importar.");
  const nomes = wb.SheetNames;
  const aba = workerData.aba || nomes[0];
  if (!nomes.includes(aba)) throw new Error("Selecione uma aba válida.");
  const sheet = wb.Sheets[aba],
    ref = XLSX.utils.decode_range(sheet["!fullref"] || sheet["!ref"] || "A1");
  if (ref.e.r > 2500 || ref.e.c > 79)
    throw new Error(
      "Limite de 2.500 linhas de dados e 80 colunas por arquivo.",
    );
  for (const [k, cell] of Object.entries(sheet)) {
    if (!k.startsWith("!") && (cell.f || cell.l))
      throw new Error("Remova fórmulas e links ativos antes de importar.");
    if (cell?.v != null && String(cell.v).length > 2000)
      throw new Error("Célula maior que 2.000 caracteres.");
  }
  const linhas = XLSX.utils.sheet_to_json(sheet, {
    header: 1,
    raw: false,
    defval: "",
    blankrows: true,
  });
  if (!linhas.length) throw new Error("Arquivo vazio.");
  const cabecalho = linhas.shift().map(String);
  // Datas nativas do Excel devem chegar como data civil, sem formato m/d/yy
  // ou deslocamento de fuso. Células de texto continuam validadas no backend.
  if (workerData.tipo === "clientes") {
    for (let r = 0; r < linhas.length; r++) for (let c = 0; c < cabecalho.length; c++) {
      const cell = sheet[XLSX.utils.encode_cell({r: ref.s.r + 1 + r, c: ref.s.c + c})];
      const formato = String(cell?.z || "").replace(/"[^"]*"|\[[^\]]*\]/g, "");
      if (cell?.t === "n" && XLSX.SSF.is_date(cell.z || "") && /[dy]/i.test(formato)) {
        const d = XLSX.SSF.parse_date_code(cell.v, {date1904: !!wb.Workbook?.WBProps?.date1904});
        if (d) linhas[r][c] = `${d.y}-${String(d.m).padStart(2,"0")}-${String(d.d).padStart(2,"0")}`;
      }
    }
  }
  if (!cabecalho.length) throw new Error("Cabeçalho ausente.");
  // Produtos: ler os números originais, sem transformar o formato visual
  // (R$, milhares, cores) em conteúdo. Clientes/pets e identificadores não mudam.
  if (workerData.tipo === "produtos") {
    const { sugerir } = require("./campos");
    const numericos = new Set(["preco", "custoBase", "estoqueAtual", "estoqueMinimo", "estoqueIdeal", "peso", "aliq_icms", "aliq_pis", "aliq_cofins", "aliq_ipi"]);
    for (let c = 0; c < cabecalho.length; c++) {
      if (!numericos.has(sugerir("produtos", cabecalho[c]))) continue;
      for (let r = 0; r < linhas.length; r++) {
        const cell = sheet[XLSX.utils.encode_cell({ r: ref.s.r + 1 + r, c: ref.s.c + c })];
        if (cell?.t === "n" && Number.isFinite(cell.v)) linhas[r][c] = String(cell.v);
      }
    }
  }

  parentPort.postMessage({ cabecalho, linhas, abas: nomes, aba });
} catch (e) {
  parentPort.postMessage({ erro: e.message });
}
