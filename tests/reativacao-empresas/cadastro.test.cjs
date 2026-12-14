const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { ambiente } = require("./fixture.cjs");
test("admin edita todos os dados de empresa ativa e sincroniza o cadastro correto, mantendo a assinatura e os outros tenants", async (t) => {
  const f = await ambiente(t),
    antes2 = JSON.stringify((await f.ERP.Empresa.findByPk(2)).toJSON());
  await f.ERP.Empresa.update(
    {
      endereco: { rua: "Antiga", numero: "10", cidade: "BH", bairro: "Centro" },
    },
    { where: { id: 1 } },
  );
  const dados = {
    nome_fantasia: "Nome corrigido",
    razao_social: "Razão corrigida",
    cnpj: "44.444.444/4444-44",
    email: "contato@pethub.test",
    cep: "30123-456",
    endereco: "Rua corrigida",
    telefone: "31999990000",
    valor_mensalidade: "1.234,56",
    data_vencimento: "2099-11-30",
  };
  const r = await f.cadastro(1, dados);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, "ATIVO");
  assert.equal(r.body.valor_mensalidade, 1234.56);
  assert.equal(r.body.empresa_sistema_id, 1);
  const erp = await f.ERP.Empresa.findByPk(1);
  assert.equal(erp.nome, dados.nome_fantasia);
  assert.equal(erp.cnpj, "44444444444444");
  assert.equal(erp.email, dados.email);
  assert.equal(erp.endereco.rua, dados.endereco);
  assert.equal(erp.endereco.numero, "10");
  assert.equal(erp.endereco.cep, "30123456");
  assert.equal(await f.ERP.PagamentoPainel.count(), 0);
  assert.equal(
    JSON.stringify((await f.ERP.Empresa.findByPk(2)).toJSON()),
    antes2,
  );
  assert.equal((await f.api(1, "/api/usuarios/me")).status, 200);
  assert.equal((await f.detalhes(1)).body.nome_fantasia, dados.nome_fantasia);
});
test("CNPJ já alterado no ERP: admin escolhe explicitamente o ID correto, corrige dados e reativa sem recriar a empresa", async (t) => {
  const f = await ambiente(t);
  await f.ERP.Empresa.update(
    { cnpj: "66666666666666", ativa: false, ativo: false },
    { where: { id: 1 } },
  );
  await f.ERP.EmpresaPainel.update(
    { status: "BLOQUEADO", data_vencimento: "2020-01-01" },
    { where: { id: 1 } },
  );
  const op = await f.opcoes(1);
  assert.equal(op.status, 200);
  assert.equal(op.body.empresa_sistema_id, null);
  assert.ok(op.body.candidatos.some((e) => e.id === 1));
  assert.ok(!op.body.candidatos.some((e) => e.id === 2));
  assert.equal((await f.call(1, "reativar")).status, 409);
  const r = await f.cadastro(1, {
    cnpj: "66666666666666",
    empresa_sistema_id: 1,
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, "BLOQUEADO");
  assert.equal((await f.call(1, "reativar")).status, 200);
  assert.equal((await f.api(1, "/api/usuarios/me")).status, 200);
  assert.equal(await f.ERP.Empresa.count(), 3);
  assert.equal((await f.ERP.Usuario.findByPk(1)).empresas[0], 1);
});
test("mudar CNPJ depois do vínculo não troca o painel, perde o limite de sessões ou ignora bloqueio", async (t) => {
  const f = await ambiente(t);
  assert.equal((await f.api(1, "/api/usuarios/me")).status, 200);
  await f.ERP.Empresa.update({ cnpj: "77777777777777" }, { where: { id: 1 } });
  const login = await f.api(null, "/api/usuarios/login", "POST", {
    usuario: "gestor1",
    senha: "senha-teste-1",
    device_id: "cnpj-alterado",
  });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  assert.equal(
    (await f.ERP.SessaoAtiva.findOne({ where: { usuario_id: 1 } })).empresa_id,
    1,
  );
  assert.equal((await f.call(1, "bloquear")).status, 200);
  assert.equal((await f.api(1, "/api/usuarios/me")).status, 403);
  assert.equal((await f.api(2, "/api/usuarios/me")).status, 200);
  assert.equal((await f.call(1, "reativar")).status, 200);
  assert.equal((await f.api(1, "/api/usuarios/me")).status, 200);
});
test("clientes não podem editar dados administrativos nem consultar candidatos de outras empresas", async (t) => {
  const f = await ambiente(t);
  for (const bearer of [null, f.tokens[1]]) {
    assert.equal(
      (await f.cadastro(2, { cnpj: "66666666666666" }, bearer)).status,
      401,
    );
    assert.equal((await f.opcoes(2, bearer)).status, 401);
  }
  assert.equal((await f.ERP.EmpresaPainel.findByPk(2)).cnpj, "22222222222222");
});
test("tentativas de apropriar vínculo ou CNPJ de outro cadastro são recusadas sem alterações", async (t) => {
  const f = await ambiente(t);
  const before = JSON.stringify(
    (await f.ERP.EmpresaPainel.findByPk(1)).toJSON(),
  );
  for (const dados of [
    { cnpj: "22.222.222/2222-22" },
    { empresa_sistema_id: 2 },
  ])
    assert.equal((await f.cadastro(1, dados)).status, 409);
  assert.equal(
    JSON.stringify((await f.ERP.EmpresaPainel.findByPk(1)).toJSON()),
    before,
  );
  assert.equal(
    (await f.cadastro(1, { email: "novo@pethub.test" })).status,
    200,
  );
  assert.equal((await f.cadastro(1, { empresa_sistema_id: 2 })).status, 409);
  assert.equal((await f.ERP.Empresa.findByPk(2)).email, null);
});
test("e-mail, CEP, CNPJ, mensalidade e datas inválidas não persistem; edição não muda status ou credenciais", async (t) => {
  const f = await ambiente(t);
  for (const dados of [
    { email: "invalido" },
    { cep: "123" },
    { cnpj: "123" },
    { valor_mensalidade: "-1" },
    { data_vencimento: "2026-02-30" },
  ])
    assert.equal(
      (await f.cadastro(1, dados)).status,
      400,
      JSON.stringify(dados),
    );
  await f.ERP.EmpresaPainel.update(
    { status: "BLOQUEADO" },
    { where: { id: 1 } },
  );
  const r = await f.cadastro(1, {
    email: "",
    status: "ATIVO",
    ativo: true,
    empresa_id: 2,
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.email, null);
  assert.equal(r.body.status, "BLOQUEADO");
  assert.equal((await f.ERP.Usuario.findByPk(1)).usuario, "gestor1");
  assert.equal(await f.ERP.PagamentoPainel.count(), 0);
});
test("falha na atualização do ERP desfaz dados administrativos e novo vínculo", async (t) => {
  const f = await ambiente(t),
    antes = JSON.stringify((await f.ERP.EmpresaPainel.findByPk(1)).toJSON());
  f.ERP.Empresa.addHook("beforeUpdate", "falhar", () => {
    throw Error("falha simulada");
  });
  assert.equal(
    (
      await f.cadastro(1, {
        nome_fantasia: "Não persistir",
        cnpj: "44444444444444",
      })
    ).status,
    500,
  );
  assert.equal(
    JSON.stringify((await f.ERP.EmpresaPainel.findByPk(1)).toJSON()),
    antes,
  );
  assert.equal((await f.opcoes(1)).body.empresa_sistema_id, null);
});

test("alteração de CNPJ pela rota real da empresa mantém vínculo, login e sessão; cliente não edita outro tenant", async (t) => {
  const f = await ambiente(t);
  f.app.use("/api/empresas", f.load("backend/routes/empresaRoutes.js"));
  const r = await f.api(1, "/api/empresas/1", "PUT", {
    cnpj: "77777777777777",
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await f.opcoes(1)).body.empresa_sistema_id, 1);
  assert.equal((await f.api(1, "/api/usuarios/me")).status, 200);
  assert.equal(
    (await f.api(1, "/api/empresas/2", "PUT", { email: "intruso@teste.test" }))
      .status,
    404,
  );
  assert.equal((await f.ERP.Empresa.findByPk(2)).email, null);
  assert.equal((await f.call(1, "bloquear")).status, 200);
  assert.equal((await f.api(1, "/api/usuarios/me")).status, 403);
  assert.equal((await f.call(1, "reativar")).status, 200);
  assert.equal((await f.api(1, "/api/usuarios/me")).status, 200);
});
