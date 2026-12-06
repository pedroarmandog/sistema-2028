"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto");
const { fixture } = require("./fixture.cjs");
test("Administradores do cadastro existente acessam a configuração sem receber habilitação veterinária", async (t) => {
  const f = await fixture(t),
    s = f.clinica;
  await f.ERP.Usuario.update(
    { grupoUsuario: "Administradores", permissoes: [] },
    { where: { id: 2 } },
  );
  assert.equal(s.S.admin(await f.ERP.Usuario.findByPk(2)), true);
  await s.S.gestor(f.ctxB);
  await s.S.permitir(f.ctxB);
  const nav = await s.navegacao(f.ctxB);
  assert.equal(nav.visivel, true);
  assert.equal(nav.autorizado, true);
  await s.configurar(f.ctxB, { versao: 0, menuVisivel: true });
  await assert.rejects(s.S.veterinario(f.ctxB), (e) => e.status === 403);
});
test("papéis administrativos conhecidos são normalizados sem promover nomes parecidos", async (t) => {
  const f = await fixture(t),
    S = f.clinica.S;
  for (const papel of [
    "Administrador",
    "Administradores",
    "admin",
    "  acesso TOTAL  ",
    "AcessoTotal",
    "acesso_total",
    "MASTER",
  ])
    assert.equal(S.admin({ grupoUsuario: papel }), true, papel);
  for (const papel of [
    "Financeiro",
    "Recepção",
    "Usuários",
    "Administrador Financeiro",
    "superadmin",
    "",
    null,
  ])
    assert.equal(S.admin({ grupoUsuario: papel }), false, String(papel));
});
test("preparação concluída não oculta navegação por falta de permissão nem libera os dados", async (t) => {
  const f = await fixture(t),
    s = f.clinica;
  await f.ERP.Usuario.update(
    { grupoUsuario: "Financeiro", permissoes: [] },
    { where: { id: 2 } },
  );
  const nav = await s.navegacao(f.ctxB);
  assert.equal(nav.visivel, true);
  assert.equal(nav.oculto, false);
  assert.equal(nav.autorizado, false);
  assert.equal(nav.motivo, "sem_permissao");
  await assert.rejects(s.central(f.ctxB), (e) => e.status === 403);
  await assert.rejects(s.S.gestor(f.ctxB), (e) => e.status === 403);
});
test("somente configuração explícita da empresa oculta o menu e não se propaga para outra empresa", async (t) => {
  const f = await fixture(t),
    s = f.clinica;
  await s.configurar(f.ctx, { versao: 0, menuVisivel: false });
  const own = await s.navegacao(f.ctx);
  assert.equal(own.visivel, false);
  assert.equal(own.oculto, true);
  assert.equal(own.motivo, "configuracao_empresa");
  assert.equal((await s.navegacao(f.ctxB)).visivel, true);
  await assert.rejects(
    s.navegacao({ id: 2, empresaId: 1 }),
    (e) => e.status === 403,
  );
});
test("permissão clínica explícita em mapa booleano é reconhecida, sem converter valores falsos em autorização", async (t) => {
  const f = await fixture(t),
    s = f.clinica;
  await f.ERP.Usuario.update(
    {
      grupoUsuario: "Recepção",
      permissoes: { "clinica.ler": true, "clinica.configurar": false },
    },
    { where: { id: 2 } },
  );
  await s.S.permitir(f.ctxB);
  await assert.rejects(s.S.gestor(f.ctxB), (e) => e.status === 403);
  await assert.rejects(s.S.veterinario(f.ctxB), (e) => e.status === 403);
  await f.ERP.Usuario.update(
    { permissoes: { "clinica.ler": false } },
    { where: { id: 2 } },
  );
  await assert.rejects(s.S.permitir(f.ctxB), (e) => e.status === 403);
});
