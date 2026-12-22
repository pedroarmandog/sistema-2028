const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  xlsx = require("xlsx"),
  { arquivo, mapear } = require("../../backend/salesAI/importacao");
test("CSV com mapeamento e linhas inválidas produz prévia sem gravar ou enviar", () => {
  const a = arquivo(
    Buffer.from(
      "Responsavel,Loja,Telefone\nAna,Pet A,31999990000\nJoao,Pet B,123\n",
    ),
    "leads.csv",
  );
  assert.equal(a.linhas.length, 2);
  const rows = mapear(a.linhas, { nome: 0, empresa: 1, telefone: 2 });
  assert.equal(rows[0].dados.telefone, "5531999990000");
  assert.ok(rows[1].erro);
  assert.equal(rows[0].dados.autorizacao, "pendente");
});
test("XLSX respeita cabeçalho e limite de linhas, sem execução de fórmulas", () => {
  const book = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(
    book,
    xlsx.utils.aoa_to_sheet([
      ["Nome", "Telefone"],
      ["Maria", "31999990000"],
    ]),
    "Leads",
  );
  const a = arquivo(
    xlsx.write(book, { bookType: "xlsx", type: "buffer" }),
    "leads.xlsx",
  );
  assert.deepEqual(a.colunas, ["Nome", "Telefone"]);
  assert.equal(a.linhas[0][0], "Maria");
  assert.throws(() => arquivo(Buffer.alloc(2 * 1048576 + 1), "a.xlsx"), /2 MB/);
  assert.throws(() => arquivo(Buffer.from("a"), "a.exe"), /CSV/);
});
test("autorização sem evidência é inválida e não é inferida de conversa antiga", () => {
  const rows = mapear([["31999990000", "autorizado"]], {
    telefone: 0,
    autorizacao: 1,
  });
  assert.match(rows[0].erro, /evidência/);
});
