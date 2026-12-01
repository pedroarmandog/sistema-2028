"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  jwt = require("jsonwebtoken"),
  { preparar } = require("./fixture.cjs");
test("Admin global controla add-on; usuário ERP não consegue habilitar empresas nem obter dados globais", async (t) => {
  const f = await preparar(t);
  await f.ERP.Admin.create({
    id: 8,
    nome: "Admin",
    sobrenome: "Teste",
    email: "admin-test@example.test",
    senha: "teste-privado",
    cpf: "12345678901",
    telefone: "31999990000",
    ativo: true,
  });
  const admin = jwt.sign(
    { id: 8, email: "admin-test@example.test", token_use: "admin" },
    "admin-isolado-outro-segredo-2026-mais32",
    { expiresIn: "1h" },
  );
  assert.equal(
    (await f.request("/api/admin/connect/empresas", { emp: 1 })).status,
    401,
  );
  const r = await f.request("/api/admin/connect/empresas", { bearer: admin });
  assert.equal(r.status, 200);
  assert.equal(r.body.empresas.length, 3);
  const g = await f.grant(2, "clientes"),
    disabled = await f.request("/api/admin/connect/empresas/2", {
      bearer: admin,
      method: "PATCH",
      body: { ativo: false, scopes: ["clientes"], limite: 30 },
    });
  assert.equal(disabled.status, 200);
  await assert.rejects(f.s.bearer(g.access_token), /habilitado/);
  assert.equal(
    (
      await f.request("/api/admin/connect/empresas/9999", {
        bearer: admin,
        method: "PATCH",
        body: { ativo: true, scopes: ["clientes"], limite: 30 },
      })
    ).status,
    404,
  );
});
test("usuário legado sem permissão e administrador com restrições explícitas não ganham módulos extras", async (t) => {
  const f = await preparar(t);
  await f.ERP.Usuario.update(
    { grupoUsuario: "Usuário", permissoes: [] },
    { where: { id: 1 } },
  );
  await assert.rejects(f.grant(1, "financeiro"), /CONSENT/);
  await f.ERP.Usuario.update(
    { grupoUsuario: "Administrador", permissoes: ["cliente.meus-clientes"] },
    { where: { id: 1 } },
  );
  const g = await f.grant(1, "clientes"),
    ctx = await f.s.bearer(g.access_token);
  assert.deepEqual(ctx.scopes, ["clientes"]);
  await assert.rejects(f.s.executar(ctx, "consultar_receber", {}));
});
