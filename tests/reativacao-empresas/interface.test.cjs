const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  { JSDOM } = require("jsdom");
const root = path.resolve(__dirname, "../..");
async function pagina(t, { falha = false, vinculo = null } = {}) {
  const dom = new JSDOM(
      fs.readFileSync(
        path.join(root, "frontend/painel-admin/admin-dashboard.html"),
        "utf8",
      ),
      {
        url: "https://pethub.test/painel-admin/admin-dashboard.html",
        runScripts: "outside-only",
      },
    ),
    w = dom.window;
  t.after(() => w.close());
  const calls = [],
    errors = [];
  w.document.cookie = "admin_token=teste";
  w.console = { error() {}, log() {}, warn() {} };
  w.setTimeout = () => 0;
  w.setInterval = () => 0;
  w.addEventListener("error", (e) => {
    errors.push(e.error);
    e.preventDefault();
  });
  let empresa = {
    id: 1,
    nome_fantasia: "Empresa ativa",
    razao_social: "Razão",
    cnpj: "11111111111111",
    email: "contato@teste.test",
    cep: "30123456",
    endereco: "Rua antiga",
    telefone: "31999990000",
    valor_mensalidade: "59.90",
    data_vencimento: "2099-12-31",
    status: "ATIVO",
    pagamentos: [],
  };
  w.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (options.method === "PUT") {
      if (falha)
        return new Response(
          JSON.stringify({ error: "CNPJ já cadastrado em outra empresa." }),
          { status: 409 },
        );
      empresa = {
        ...empresa,
        ...JSON.parse(options.body),
        empresa_sistema_id: 1,
      };
      return new Response(JSON.stringify(empresa));
    }
    if (String(url).endsWith("/vinculo"))
      return new Response(
        JSON.stringify({
          empresa_sistema_id: vinculo,
          candidatos: [
            {
              id: 1,
              nome: "Empresa correta",
              cnpj: "66666666666666",
              email: "correto@teste.test",
            },
          ],
        }),
      );
    if (/\/empresas\/1$/.test(url))
      return new Response(JSON.stringify(empresa));
    if (String(url).includes("/empresas"))
      return new Response(JSON.stringify([empresa]));
    return new Response(
      JSON.stringify({
        total: 1,
        ativas: 1,
        vencidas: 0,
        bloqueadas: 0,
        faturamento_mensal: 59.9,
      }),
    );
  };
  w.eval(
    fs.readFileSync(
      path.join(root, "frontend/painel-admin/admin-dashboard.js"),
      "utf8",
    ),
  );
  await new Promise((r) => setImmediate(r));
  await w.abrirModalEmpresa(1);
  await w.abrirEdicaoEmpresa();
  return { w, calls, errors };
}
async function salvar(f) {
  f.w.document
    .getElementById("formEditarEmpresa")
    .dispatchEvent(
      new f.w.Event("submit", { bubbles: true, cancelable: true }),
    );
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
}
test("empresa ativa tem edição de todos os campos e envia somente mudanças, com confirmação do vínculo correto", async (t) => {
  const f = await pagina(t),
    d = f.w.document;
  assert.equal(d.getElementById("formEditarEmpresa").hidden, false);
  for (const id of [
    "editarNome",
    "editarRazao",
    "editarCnpj",
    "editarCep",
    "editarEndereco",
    "editarEmail",
    "editarTelefone",
    "editarMensalidade",
    "editarVencimento",
  ])
    assert.ok(d.getElementById(id));
  assert.equal(d.getElementById("editarEmail").value, "contato@teste.test");
  d.getElementById("editarCnpj").value = "66666666666666";
  d.getElementById("editarMensalidade").value = "99,90";
  d.getElementById("editarVinculoERP").value = "1";
  let aviso = "";
  f.w.showConfirm = async (msg) => {
    aviso = msg;
    return true;
  };
  await salvar(f);
  const put = f.calls.find((c) => c.options.method === "PUT");
  assert.ok(put);
  assert.deepEqual(JSON.parse(put.options.body), {
    cnpj: "66666666666666",
    valor_mensalidade: "99,90",
    empresa_sistema_id: 1,
  });
  assert.ok(aviso.includes("Empresa correta"));
  assert.ok(aviso.includes("6666"));
  assert.equal(d.getElementById("modalCnpj").textContent, "66.666.666/6666-66");
  assert.equal(d.getElementById("formEditarEmpresa").hidden, true);
  assert.deepEqual(f.errors, []);
});
test("cancelar edição não grava nada e falha do servidor mantém o formulário com dados digitados", async (t) => {
  const f = await pagina(t, { falha: true }),
    d = f.w.document;
  d.getElementById("editarNome").value = "Nome digitado";
  await salvar(f);
  assert.equal(d.getElementById("formEditarEmpresa").hidden, false);
  assert.equal(d.getElementById("editarNome").value, "Nome digitado");
  assert.ok(
    d
      .getElementById("editarEmpresaErro")
      .textContent.includes("CNPJ já cadastrado"),
  );
  assert.equal(d.getElementById("btnSalvarEdicaoEmpresa").disabled, false);
  const n = f.calls.length;
  d.getElementById("btnCancelarEdicaoEmpresa").click();
  assert.equal(d.getElementById("formEditarEmpresa").hidden, true);
  assert.equal(f.calls.length, n);
});
test("vínculo existente fica fixo na edição e não pode ser substituído pelo formulário", async (t) => {
  const f = await pagina(t, { vinculo: 1 }),
    select = f.w.document.getElementById("editarVinculoERP");
  assert.equal(select.value, "1");
  assert.equal(select.disabled, true);
  f.w.document.getElementById("editarEmail").value = "novo@teste.test";
  await salvar(f);
  const body = JSON.parse(
    f.calls.find((c) => c.options.method === "PUT").options.body,
  );
  assert.deepEqual(body, { email: "novo@teste.test" });
});
