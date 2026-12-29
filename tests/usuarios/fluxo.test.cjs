"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  bcrypt = require("bcryptjs");
const { setup } = require("./fixture.cjs");
const noSecret = (value) => {
  const s = JSON.stringify(value);
  assert.doesNotMatch(s, /"senha"|\$2[aby]\$\d\d\$/);
};
const companhia = {
  nome_fantasia: "Empresa Usuários Teste",
  cnpj: "11222333000181",
  valor_mensalidade: "59.90",
  data_inicio: "2099-01-01",
  intervalo_dias: "30",
  usuario_nome: "Primeiro Gestor",
  usuario_email: "primeiro@example.test",
  usuario_senha: "primeira-senha-teste",
};
test("Admin Dashboard → primeiro administrador → CRUD, senha, inatividade e isolamento", async (t) => {
  const f = await setup(t),
    { api, login, ERP } = f;
  const criado = await api(
    f.ownerToken,
    "/api/admin/empresas/completa",
    "POST",
    companhia,
  );
  assert.equal(criado.status, 201, JSON.stringify(criado.body));
  assert.equal(criado.headers.get("set-cookie"), null);
  assert.equal(criado.body.usuario.token, undefined);
  noSecret(criado.body);
  assert.equal(criado.body.usuario.grupoUsuario, "Administradores");
  const emp = criado.body.empresaSistema.id,
    original = await ERP.Usuario.findByPk(criado.body.usuario.id),
    hash = original.senha;
  assert.ok(await bcrypt.compare(companhia.usuario_senha, hash));
  assert.deepEqual(original.empresas, [emp]);
  assert.equal(
    await ERP.SessaoAtiva.count({ where: { usuario_id: original.id } }),
    0,
  );
  const entrada = await login(companhia.usuario_email, companhia.usuario_senha);
  assert.equal(entrada.status, 200, JSON.stringify(entrada.body));
  noSecret(entrada.body);
  let token = entrada.body.token;
  assert.equal((await api(token, "/api/admin/teste")).status, 401);
  assert.equal((await api(f.ownerToken, "/api/usuarios/contexto")).status, 401);
  const ctx = await api(token, "/api/usuarios/contexto");
  assert.equal(ctx.status, 200, JSON.stringify(ctx.body));
  assert.equal(ctx.body.podeGerenciar, true);
  noSecret(ctx.body);
  let lista = await api(token, "/api/usuarios/?paginado=1");
  assert.equal(lista.body.total, 1);
  assert.equal(lista.body.usuarios[0].id, original.id);
  let add = await api(token, "/api/usuarios", "POST", {
    nome: "Colaborador",
    usuario: "colaborador-teste",
    senha: "nova-conta-teste",
    grupoUsuario: "Usuários",
    ativo: true,
    empresas: [2],
    empresa_id: 2,
  });
  assert.equal(add.status, 201, JSON.stringify(add.body));
  noSecret(add.body);
  const uid = add.body.id;
  assert.deepEqual(add.body.empresas, [emp]);
  assert.equal(
    (
      await api(token, "/api/usuarios", "POST", {
        nome: "Duplicado",
        usuario: "COLABORADOR-TESTE",
        senha: "outra-senha",
        grupoUsuario: "Usuários",
        ativo: true,
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await api(token, "/api/usuarios", "POST", {
        nome: "",
        usuario: "invalido",
        senha: "123",
        grupoUsuario: "Usuários",
        ativo: true,
      })
    ).status,
    400,
  );
  let staff = await login("COLABORADOR-TESTE", "nova-conta-teste");
  assert.equal(staff.status, 200);
  const st = staff.body.token;
  assert.equal(
    (await api(st, "/api/usuarios/contexto")).body.podeGerenciar,
    false,
  );
  assert.equal((await api(st, "/api/usuarios/?paginado=1")).body.total, 1);
  assert.equal((await api(st, "/api/usuarios/" + original.id)).status, 403);
  assert.equal(
    (
      await api(st, "/api/usuarios", "POST", {
        nome: "X",
        usuario: "x",
        senha: "123456",
        grupoUsuario: "Usuários",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await api(st, "/api/usuarios/" + uid, "PUT", {
        grupoUsuario: "Administradores",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await api(st, "/api/usuarios/" + uid, "PUT", {
        permissoes: ["usuario.gerenciar"],
      })
    ).status,
    403,
  );
  const staffRow = await ERP.Usuario.findByPk(uid),
    staffHash = staffRow.senha;
  assert.equal(
    (
      await api(st, "/api/usuarios/" + uid, "PUT", {
        nome: "Nome editado",
        senha: "",
      })
    ).status,
    200,
  );
  assert.equal((await ERP.Usuario.findByPk(uid)).senha, staffHash);
  assert.equal(
    (await api(token, "/api/usuarios/" + uid)).body.nome,
    "Nome editado",
  );
  assert.equal(
    (
      await api(st, "/api/usuarios/" + uid, "PUT", {
        senha: "segunda-senha",
        senhaAtual: "errada",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await api(st, "/api/usuarios/" + uid, "PUT", {
        senha: "segunda-senha",
        senhaAtual: "nova-conta-teste",
      })
    ).status,
    200,
  );
  assert.equal(
    (await login("colaborador-teste", "nova-conta-teste")).status,
    401,
  );
  assert.equal((await login("colaborador-teste", "segunda-senha")).status, 200);
  assert.equal(
    (
      await api(token, "/api/usuarios/" + original.id, "PUT", {
        nome: "Primeiro gestor editado",
        senha: "",
      })
    ).status,
    200,
  );
  assert.equal((await ERP.Usuario.findByPk(original.id)).senha, hash);
  assert.equal(
    (
      await api(token, "/api/usuarios/" + original.id, "PUT", {
        senha: "gestor-nova-senha",
        senhaAtual: companhia.usuario_senha,
      })
    ).status,
    200,
  );
  assert.equal(
    (await login(companhia.usuario_email, companhia.usuario_senha)).status,
    401,
  );
  const refreshed = await login(companhia.usuario_email, "gestor-nova-senha");
  assert.equal(refreshed.status, 200);
  token = refreshed.body.token;
  assert.equal(
    (
      await api(token, "/api/usuarios/" + uid, "PUT", {
        senha: "reset-pelo-admin",
      })
    ).status,
    200,
  );
  assert.equal((await login("colaborador-teste", "segunda-senha")).status, 401);
  assert.equal(
    (await login("colaborador-teste", "reset-pelo-admin")).status,
    200,
  );
  assert.equal(
    (await api(token, "/api/usuarios/" + uid, "PUT", { ativo: false })).status,
    200,
  );
  assert.equal(
    (await login("colaborador-teste", "reset-pelo-admin")).status,
    401,
  );
  assert.equal((await api(st, "/api/usuarios/contexto")).status, 401);
  let filtro = await api(
    token,
    "/api/usuarios/?paginado=1&status=inativo&busca=nome",
  );
  assert.equal(filtro.body.total, 1);
  assert.equal(filtro.body.usuarios[0].id, uid);
  assert.equal(
    (await api(token, "/api/usuarios/?paginado=1&busca=inexistente")).body
      .total,
    0,
  );
  assert.equal((await api(token, "/api/usuarios/2")).status, 404);
  assert.equal(
    (await api(token, "/api/usuarios/2", "PUT", { nome: "ataque" })).status,
    404,
  );
  assert.equal((await api(token, "/api/usuarios/2", "DELETE")).status, 404);
  assert.equal(
    (await api(token, "/api/usuarios/" + original.id, "PUT", { ativo: false }))
      .status,
    409,
  );
  assert.equal(
    (
      await api(token, "/api/usuarios/" + original.id, "PUT", {
        grupoUsuario: "Usuários",
      })
    ).status,
    409,
  );
  assert.equal(
    (await api(token, "/api/usuarios/" + original.id, "DELETE")).status,
    409,
  );
  const other = await api(token, "/api/usuarios", "POST", {
    nome: "Segundo gestor",
    usuario: "gestor-segundo",
    senha: "teste-segundo",
    grupoUsuario: "Administradores",
    ativo: true,
  });
  assert.equal(other.status, 201);
  assert.equal(
    (
      await api(token, "/api/usuarios/" + original.id, "PUT", {
        grupoUsuario: "Usuários",
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await api(token, "/api/usuarios", "POST", {
        nome: "Sem acesso",
        usuario: "sem-acesso",
        senha: "teste-123",
        grupoUsuario: "Usuários",
      })
    ).status,
    403,
  );
  const second = (await login("gestor-segundo", "teste-segundo")).body.token;
  assert.equal(
    (await api(second, "/api/usuarios/" + original.id, "DELETE")).status,
    200,
  );
  assert.equal(
    (
      await api(second, "/api/usuarios/" + other.body.id, "PUT", {
        ativo: false,
      })
    ).status,
    409,
  );
  noSecret((await api(second, "/api/usuarios")).body);
});
test("Conta inicial legada é recuperada sem duplicação ou mudança do hash; casos ambíguos preservados", async (t) => {
  const f = await setup(t),
    { ERP, auth, api } = f;
  const original = await ERP.Usuario.findByPk(1);
  await original.update({
    grupoUsuario: "Usuario",
    empresas: JSON.stringify([{ id: "1" }]),
  });
  const hash = original.senha;
  const loginLegado = await f.login("gestor1", "senha-teste-1");
  assert.equal(loginLegado.status, 200);
  assert.equal(loginLegado.body.grupoUsuario, "Administradores");
  const token = auth.gerarTokenUsuario(original.toJSON()),
    count = await ERP.Usuario.count();
  let r = await api(token, "/api/usuarios/contexto");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.usuario.id, 1);
  assert.equal(r.body.usuario.grupoUsuario, "Administradores");
  await original.reload();
  assert.equal(original.senha, hash);
  assert.equal(await ERP.Usuario.count(), count);
  assert.equal((await api(token, "/api/usuarios/?paginado=1")).body.total, 1);
  const two = await ERP.Usuario.findByPk(2);
  await two.update({ grupoUsuario: "Usuario", empresas: [2, 3] });
  const ambiguous = auth.gerarTokenUsuario(two.toJSON());
  assert.equal(
    (await api(ambiguous, "/api/usuarios/contexto")).body.podeGerenciar,
    false,
  );
  assert.equal((await ERP.Usuario.findByPk(2)).grupoUsuario, "Usuario");
  const three = await ERP.Usuario.findByPk(3);
  await three.update({
    grupoUsuario: "Usuario",
    createdAt: new Date("2020-01-01"),
  });
  const old = auth.gerarTokenUsuario(three.toJSON());
  assert.equal(
    (await api(old, "/api/usuarios/contexto")).body.podeGerenciar,
    false,
  );
});
test("Vínculos JSON legados, permissões delegadas, perfis personalizados e profissional de outra empresa", async (t) => {
  const f = await setup(t),
    { ERP, api, auth } = f,
    token = (await f.login("gestor1", "senha-teste-1")).body.token;
  const formatos = [
    [1],
    ["1"],
    [{ id: "1", nome: "Empresa 1" }],
    [{ empresaId: 1 }],
    JSON.stringify([1]),
    JSON.stringify(JSON.stringify([1])),
  ];
  const ids = [];
  for (let i = 0; i < formatos.length; i++)
    ids.push(
      (
        await ERP.Usuario.create({
          nome: "Legado " + i,
          usuario: "legado" + i,
          senha: "senha-legado",
          grupoUsuario: "Usuários",
          empresas: formatos[i],
        })
      ).id,
    );
  const list = await api(token, "/api/usuarios");
  assert.equal(list.status, 200);
  for (const id of ids)
    assert.ok(
      list.body.some((u) => u.id === id),
      "Falta vínculo legado " + id,
    );
  const delegate = await ERP.Usuario.create({
    nome: "Delegado",
    usuario: "delegado",
    senha: "teste-delegado",
    grupoUsuario: "Operador personalizado",
    permissoes: ["usuario.gerenciar"],
    empresas: [1],
  });
  const dt = auth.gerarTokenUsuario(delegate.toJSON());
  assert.equal(
    (await api(dt, "/api/usuarios/contexto")).body.podeGerenciar,
    true,
  );
  assert.equal(
    (
      await api(dt, "/api/usuarios", "POST", {
        nome: "Básico delegado",
        usuario: "delegado-basico",
        senha: "teste-criar",
        grupoUsuario: "Usuários",
      })
    ).status,
    201,
  );
  assert.equal(
    (
      await api(dt, "/api/usuarios", "POST", {
        nome: "Admin indevido",
        usuario: "delegado-admin",
        senha: "teste-criar",
        grupoUsuario: "Administradores",
      })
    ).status,
    403,
  );
  assert.equal(
    (await api(dt, "/api/usuarios/1", "PUT", { senha: "reset-admin-indevido" }))
      .status,
    403,
  );
  assert.equal(
    (
      await api(dt, "/api/usuarios/" + ids[0], "PUT", {
        permissoes: ["usuario.gerenciar"],
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await api(token, "/api/usuarios/" + delegate.id, "PUT", {
        nome: "Delegado editado",
        grupoUsuario: "Operador personalizado",
      })
    ).status,
    200,
  );
  const profissional = await ERP.Profissional.create({
    codigo: "P2",
    nome: "Outra empresa",
    empresa_id: 2,
  });
  assert.equal(
    (
      await api(token, "/api/usuarios/" + ids[0], "PUT", {
        profissionalId: profissional.id,
      })
    ).status,
    400,
  );
  const local = await ERP.Profissional.create({
    codigo: "P1",
    nome: "Da empresa",
    empresa_id: 1,
  });
  assert.equal(
    (
      await api(token, "/api/usuarios/" + ids[0], "PUT", {
        profissionalId: local.id,
      })
    ).status,
    200,
  );
  assert.equal(
    (await api(token, "/api/usuarios/contexto")).body.profissionais.length,
    1,
  );
  const shared = await ERP.Usuario.create({
    nome: "Compartilhado",
    usuario: "compartilhado",
    senha: "teste-compartilhado",
    grupoUsuario: "Usuários",
    empresas: [1, 2],
  });
  assert.equal(
    (
      await api(token, "/api/usuarios/" + shared.id, "PUT", {
        nome: "Alterar global",
      })
    ).status,
    403,
  );
  const sharedToken = auth.gerarTokenUsuario(shared.toJSON());
  assert.equal(
    (
      await api(sharedToken, "/api/usuarios/" + shared.id, "PUT", {
        senha: "nova-compartilhada",
        senhaAtual: "teste-compartilhado",
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await api(sharedToken, "/api/usuarios/" + shared.id, "PUT", {
        ativo: false,
      })
    ).status,
    403,
  );
  assert.equal(
    (await f.login("compartilhado", "nova-compartilhada")).status,
    200,
  );
  const long = "a".repeat(73);
  assert.equal(
    (
      await api(token, "/api/usuarios", "POST", {
        nome: "Senha longa",
        usuario: "longa",
        senha: long,
        grupoUsuario: "Usuários",
      })
    ).status,
    400,
  );
  const padded = "  senha com espaços  ";
  const created = await api(token, "/api/usuarios", "POST", {
    nome: "Com espaços",
    usuario: " COM-ESPACOS ",
    senha: padded,
    grupoUsuario: "Usuários",
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.usuario, "com-espacos");
  assert.equal((await f.login("com-espacos", padded)).status, 200);
  assert.equal((await f.login("com-espacos", padded.trim())).status, 401);
});
test("Paginação do backend usa o total filtrado e ajusta páginas fora do limite", async (t) => {
  const f = await setup(t),
    token = (await f.login("gestor1", "senha-teste-1")).body.token,
    hash = (await f.ERP.Usuario.findByPk(1)).senha;
  await f.ERP.Usuario.bulkCreate(
    Array.from({ length: 25 }, (_, i) => ({
      nome: "Página " + i,
      usuario: "pagina" + i,
      senha: hash,
      grupoUsuario: "Usuários",
      empresas: [1],
      ativo: i % 2 === 0,
    })),
  );
  let r = await f.api(token, "/api/usuarios/?paginado=1&pagina=2&tamanho=10");
  assert.equal(r.body.total, 26);
  assert.equal(r.body.usuarios.length, 10);
  assert.equal(r.body.pagina, 2);
  r = await f.api(
    token,
    "/api/usuarios/?paginado=1&pagina=99&tamanho=10&status=inativo",
  );
  assert.equal(r.body.total, 12);
  assert.equal(r.body.pagina, 2);
  assert.equal(r.body.usuarios.length, 2);
  assert.ok(r.body.usuarios.every((u) => u.ativo === false));
  r = await f.api(token, "/api/usuarios/?paginado=1&busca=xxxx");
  assert.equal(r.body.total, 0);
  assert.equal(r.body.pagina, 1);
  assert.equal(r.body.usuarios.length, 0);
});
