const { fixture } = require("../multiempresa/fixture.cjs");
async function ambiente(t) {
  const f = await fixture(t, { sessoesReais: true });
  f.ERP.PagamentoPainel = f.load("backend/models/PagamentoPainel.js")(f.db);
  await f.ERP.PagamentoPainel.sync();
  const admin = await f.ERP.Admin.create({
    id: 8,
    nome: "Admin",
    sobrenome: "Teste",
    email: "admin@pethub.test",
    cpf: "12345678901",
    telefone: "31999990000",
    senha: "senha-admin-teste",
  });
  const adm = f.load("backend/middleware/authAdmin.js"),
    token = adm.gerarToken(admin);
  f.app.use("/api/admin", f.load("backend/routes/adminRoutes.js"));
  const call = (id, acao, body = {}, bearer = token) =>
    f.api(
      null,
      "/api/admin/empresas/" + id + "/" + acao,
      "POST",
      body,
      bearer ? { Authorization: "Bearer " + bearer } : {},
    );
  f.ERP.EmpresaPainel.hasMany(f.ERP.PagamentoPainel, {
    as: "pagamentos",
    foreignKey: "empresa_id",
  });
  const cadastro = (id, body, bearer = token) =>
    f.api(
      null,
      "/api/admin/empresas/" + id,
      "PUT",
      body,
      bearer ? { Authorization: "Bearer " + bearer } : {},
    );
  const opcoes = (id, bearer = token) =>
    f.api(
      null,
      "/api/admin/empresas/" + id + "/vinculo",
      "GET",
      null,
      bearer ? { Authorization: "Bearer " + bearer } : {},
    );
  const detalhes = (id) =>
    f.api(null, "/api/admin/empresas/" + id, "GET", null, {
      Authorization: "Bearer " + token,
    });
  return { ...f, call, cadastro, opcoes, detalhes };
}

module.exports = { ambiente };
