const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  { createRequire } = require("node:module");
const { fixture } = require("../multiempresa/fixture.cjs");
const { ambiente } = require("./fixture.cjs");
async function bloquearOriginal(f) {
  await f.ERP.Empresa.update(
    { ativa: false, ativo: false, cnpj: "11.111.111/1111-11" },
    { where: { id: 1 } },
  );
  await f.ERP.EmpresaPainel.update(
    { status: "BLOQUEADO", data_vencimento: "2020-01-01" },
    { where: { id: 1 } },
  );
}
test("reativar CNPJ formatado libera imediatamente login real e mesma sessão, sem alterar outras empresas", async (t) => {
  const f = await ambiente(t);
  await bloquearOriginal(f);
  const antes2 = JSON.stringify((await f.ERP.Empresa.findByPk(2)).toJSON());
  assert.equal((await f.api(1, "/api/usuarios/me")).status, 403);
  const loginBloqueado = await f.api(null, "/api/usuarios/login", "POST", {
    usuario: "gestor1",
    senha: "senha-teste-1",
    device_id: "antes",
  });
  assert.equal(loginBloqueado.status, 403);
  const r = await f.call(1, "reativar");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.empresa.status, "ATIVO");
  const empresa = await f.ERP.Empresa.findByPk(1);
  assert.equal(empresa.ativa, true);
  assert.equal(empresa.ativo, true);
  assert.equal((await f.api(1, "/api/usuarios/me")).status, 200);
  const login = await f.api(null, "/api/usuarios/login", "POST", {
    usuario: "gestor1",
    senha: "senha-teste-1",
    device_id: "depois",
  });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  assert.ok(login.body.token);
  assert.equal(
    JSON.stringify((await f.ERP.Empresa.findByPk(2)).toJSON()),
    antes2,
  );
  assert.equal(await f.ERP.PagamentoPainel.count(), 1);
});
test("painel ATIVO e ERP inativo são reparados sem novo pagamento ou alteração do vencimento vigente", async (t) => {
  const f = await ambiente(t);
  await f.ERP.Empresa.update(
    { ativa: false, ativo: false },
    { where: { id: 1 } },
  );
  const vencimento = (await f.ERP.EmpresaPainel.findByPk(1)).data_vencimento;
  assert.equal((await f.api(1, "/api/usuarios/me")).status, 403);
  for (let i = 0; i < 2; i++)
    assert.equal((await f.call(1, "reativar")).status, 200);
  assert.equal((await f.api(1, "/api/usuarios/me")).status, 200);
  assert.equal(await f.ERP.PagamentoPainel.count(), 0);
  assert.equal(
    (await f.ERP.EmpresaPainel.findByPk(1)).data_vencimento,
    vencimento,
  );
});
test("falha ao registrar pagamento desfaz reativação no painel e ERP", async (t) => {
  const f = await ambiente(t);
  await bloquearOriginal(f);
  f.ERP.PagamentoPainel.addHook("beforeCreate", "falha", () => {
    throw Error("falha simulada");
  });
  const r = await f.call(1, "reativar");
  assert.equal(r.status, 500);
  assert.equal((await f.ERP.EmpresaPainel.findByPk(1)).status, "BLOQUEADO");
  assert.equal((await f.ERP.Empresa.findByPk(1)).ativa, false);
  assert.equal(await f.ERP.PagamentoPainel.count(), 0);
  assert.equal((await f.api(1, "/api/usuarios/me")).status, 403);
});
test("sem vínculo, CNPJ divergente ou nomes iguais não liberam outra empresa e não dão falso sucesso", async (t) => {
  const f = await ambiente(t);
  await bloquearOriginal(f);
  await f.ERP.EmpresaPainel.update(
    { cnpj: "44444444444444", nome_fantasia: "Empresa 1" },
    { where: { id: 1 } },
  );
  const r = await f.call(1, "reativar");
  assert.equal(r.status, 409);
  assert.match(r.body.error, /vínculo único/);
  assert.equal((await f.ERP.EmpresaPainel.findByPk(1)).status, "BLOQUEADO");
  assert.equal((await f.ERP.Empresa.findByPk(1)).ativa, false);
  assert.equal(await f.ERP.PagamentoPainel.count(), 0);
  assert.equal((await f.api(2, "/api/usuarios/me")).status, 200);
});
test("CNPJ duplicado no ERP bloqueia associação ambígua sem modificar nenhum tenant", async (t) => {
  const f = await ambiente(t);
  await bloquearOriginal(f);
  await f.ERP.Empresa.create({
    id: 4,
    nome: "Empresa 1",
    cnpj: "11111111111111",
    ativa: false,
    ativo: false,
  });
  const r = await f.call(1, "reativar");
  assert.equal(r.status, 409);
  assert.equal((await f.ERP.Empresa.findByPk(4)).ativa, false);
  assert.equal((await f.ERP.Empresa.findByPk(1)).ativa, false);
  assert.equal(await f.ERP.PagamentoPainel.count(), 0);
});
test("pagamento e bloqueio administrativo sincronizam os dois cadastros e respeitam JWT administrativo", async (t) => {
  const f = await ambiente(t);
  await bloquearOriginal(f);
  assert.equal((await f.call(1, "reativar", {}, null)).status, 401);
  assert.equal((await f.call(1, "reativar", {}, f.tokens[1])).status, 401);
  const r = await f.call(1, "pagamento", { valor: 59.9 });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal((await f.api(1, "/api/usuarios/me")).status, 200);
  assert.equal((await f.call(1, "bloquear")).status, 200);
  assert.equal((await f.api(1, "/api/usuarios/me")).status, 403);
  assert.equal((await f.ERP.Empresa.findByPk(1)).ativo, false);
  assert.equal((await f.api(2, "/api/usuarios/me")).status, 200);
});
test("middleware com memória independente lê desbloqueio e bloqueio novos imediatamente", async (t) => {
  const f = await ambiente(t),
    filename = path.resolve(__dirname, "../../backend/middleware/authUser.js"),
    mod = { exports: {} },
    real = createRequire(filename);
  vm.runInNewContext(fs.readFileSync(filename, "utf8"), {
    module: mod,
    exports: mod.exports,
    process: { env: { JWT_USER_SECRET: f.secret } },
    console: { warn() {} },
    require: (n) =>
      n === "../models"
        ? f.ERP
        : n.startsWith(".")
          ? f.load(
              fs.existsSync(path.resolve(path.dirname(filename), n) + ".js")
                ? path.resolve(path.dirname(filename), n) + ".js"
                : path.resolve(path.dirname(filename), n, "index.js"),
            )
          : real(n),
  });
  f.app.get("/api/outro-processo", mod.exports.authUser, (req, res) =>
    res.json({ empresaId: req.user.empresaId }),
  );
  await bloquearOriginal(f);
  assert.equal((await f.api(1, "/api/outro-processo")).status, 403);
  assert.equal((await f.call(1, "reativar")).status, 200);
  assert.equal((await f.api(1, "/api/outro-processo")).status, 200);
  await f.call(1, "bloquear");
  assert.equal((await f.api(1, "/api/outro-processo")).status, 403);
});
test("cron mantém reativada vigente, mas vencimento posterior volta a bloquear automaticamente", async (t) => {
  const f = await ambiente(t);
  await bloquearOriginal(f);
  await f.call(1, "reativar");
  await f
    .load("backend/controllers/empresaPainelController.js")
    .verificarVencimentos();
  assert.equal((await f.api(1, "/api/usuarios/me")).status, 200);
  await f.ERP.EmpresaPainel.update(
    { status: "ATIVO", data_vencimento: "2020-01-01" },
    { where: { id: 1 } },
  );
  assert.equal((await f.api(1, "/api/usuarios/me")).status, 403);
  await f
    .load("backend/controllers/empresaPainelController.js")
    .verificarVencimentos();
  assert.equal((await f.ERP.EmpresaPainel.findByPk(1)).status, "BLOQUEADO");
  assert.equal((await f.api(2, "/api/usuarios/me")).status, 200);
});
test("normalização nas duas direções não confunde ID do painel com ID da empresa", async (t) => {
  const f = await ambiente(t);
  await f.ERP.EmpresaPainel.destroy({ where: { id: 1 } });
  await f.ERP.EmpresaPainel.create({
    id: 21,
    nome_fantasia: "Empresa 1",
    cnpj: "11.111.111/1111-11",
    status: "BLOQUEADO",
    valor_mensalidade: 59.9,
    data_vencimento: "2020-01-01",
  });
  await f.ERP.Empresa.update(
    { ativa: false, ativo: false },
    { where: { id: 1 } },
  );
  assert.equal((await f.call(21, "reativar")).status, 200);
  assert.equal((await f.api(1, "/api/usuarios/me")).status, 200);
  assert.equal(await f.ERP.Empresa.findByPk(21), null);
  assert.equal((await f.ERP.PagamentoPainel.findOne()).empresa_id, 21);
});
test("datas civis usam São Paulo no limite UTC e renovam mês/ano sem depender do fuso do servidor", () => {
  const D = require("../../backend/services/acessoEmpresa/datas");
  assert.equal(D.hoje(new Date("2026-12-15T01:00:00Z")), "2026-12-14");
  assert.equal(D.somarDias("2026-12-14", 30), "2027-01-13");
  assert.equal(D.somarDias("2026-01-31", 30), "2026-03-02");
});
test("CNPJs duplicados no painel não elegem arbitrariamente uma assinatura", async (t) => {
  const f = await ambiente(t);
  await f.ERP.EmpresaPainel.create({
    nome_fantasia: "Homônima",
    cnpj: "11.111.111/1111-11",
    status: "BLOQUEADO",
    data_vencimento: "2020-01-01",
  });
  const r = await f.call(1, "reativar");
  assert.equal(r.status, 409);
  assert.equal(await f.ERP.PagamentoPainel.count(), 0);
  assert.equal((await f.api(1, "/api/usuarios/me")).status, 503);
});
test("empresa enviada no corpo não troca o alvo administrativo; usuários inativos não são reativados", async (t) => {
  const f = await ambiente(t);
  await bloquearOriginal(f);
  await f.ERP.Usuario.update({ ativo: false }, { where: { id: 1 } });
  const antes = JSON.stringify((await f.ERP.Empresa.findByPk(2)).toJSON());
  assert.equal((await f.call(1, "reativar", { empresa_id: 2 })).status, 200);
  assert.equal(
    JSON.stringify((await f.ERP.Empresa.findByPk(2)).toJSON()),
    antes,
  );
  assert.equal((await f.ERP.Usuario.findByPk(1)).ativo, false);
  const login = await f.api(null, "/api/usuarios/login", "POST", {
    usuario: "gestor1",
    senha: "senha-teste-1",
  });
  assert.notEqual(login.status, 200);
});
