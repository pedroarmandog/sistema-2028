"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto");
const { fixture } = require("./fixture.cjs");
test("grupo, permissões antigas ou ausência delas não bloqueiam a clínica", async (t) => {
  const f = await fixture(t),
    s = f.clinica;
  for (const perfil of [
    { grupoUsuario: "Usuários", permissoes: [] },
    { grupoUsuario: "Financeiro", permissoes: { "clinica.ler": false } },
    { grupoUsuario: "Recepção", permissoes: ["financeiro"] },
    { grupoUsuario: null, permissoes: null },
  ]) {
    await f.ERP.Usuario.update(perfil, { where: { id: 2 } });
    await s.S.permitir(f.ctxB, "ler");
    await s.S.permitir(f.ctxB, "exames");
    await s.S.gestor(f.ctxB);
    const nav = await s.navegacao(f.ctxB);
    assert.equal(nav.visivel, true);
    assert.equal(nav.autorizado, true);
    assert.equal((await s.contexto(f.ctxB)).acessoLivre, true);
    await s.central(f.ctxB);
    await s.pacientes(f.ctxB);
  }
});
test("usuário comum configura sua empresa e registra consulta sem vínculo ou concessão clínica", async (t) => {
  const f = await fixture(t),
    s = f.clinica;
  await f.ERP.Usuario.update(
    { grupoUsuario: "Usuários", permissoes: [] },
    { where: { id: 2 } },
  );
  await s.configurar(f.ctxB, { versao: 0, menuVisivel: true });
  const c = await s.iniciar(f.ctxB, { petId: 2, chave: crypto.randomUUID() }),
    done = await s.salvar(f.ctxB, c.id, {
      versao: 1,
      dados: { anamnese: { queixa: "Atendimento sem concessão adicional" } },
      finalizar: true,
    });
  assert.equal(done.estado, "finalizado");
  assert.equal(done.registro.profissional.usuarioId, 2);
  assert.equal(done.registro.profissional.crmv, null);
  await assert.rejects(
    s.emitirDocumento(f.ctxB, {
      chave: crypto.randomUUID(),
      controleId: c.id,
      tipo: "receita",
      confirmacaoResponsabilidade: true,
    }),
    (e) => e.status === 422 && !/permissão/i.test(e.message),
  );
});
test("configuração visual voluntária permanece por empresa, sem negar acesso ao módulo", async (t) => {
  const f = await fixture(t),
    s = f.clinica;
  await s.configurar(f.ctx, { versao: 0, menuVisivel: false });
  assert.equal((await s.navegacao(f.ctx)).oculto, true);
  assert.equal((await s.navegacao(f.ctxB)).visivel, true);
  await s.central(f.ctx);
});
test("liberação geral não aceita usuário inativo nem membro de outra empresa", async (t) => {
  const f = await fixture(t),
    s = f.clinica;
  await assert.rejects(
    s.navegacao({ id: 2, empresaId: 1 }),
    (e) => e.status === 403,
  );
  await assert.rejects(
    s.S.permitir({ id: 99999, empresaId: 1 }),
    (e) => e.status === 403,
  );
  await f.ERP.Usuario.update({ ativo: false }, { where: { id: 2 } });
  await assert.rejects(s.central(f.ctxB), (e) => e.status === 403);
});
test("concessões clínicas antigas não limitam operações e não atravessam a empresa", async (t) => {
  const f = await fixture(t),
    s = f.clinica;
  await f.ERP.Usuario.update(
    { grupoUsuario: "Financeiro", permissoes: [] },
    { where: { id: 2 } },
  );
  await s.m.Cadastro.create({
    id: crypto.randomUUID(),
    empresa_id: 2,
    tipo: "acesso",
    chave: "2",
    nome: "Permissão antiga",
    ativo: false,
    dados: { permissoes: [] },
  });
  await s.S.permitir(f.ctxB, "itens");
  await s.S.permitir(f.ctxB, "documentos");
  await s.S.gestor(f.ctxB);
  await assert.rejects(s.paciente(f.ctxB, 1), (e) => e.status === 404);
});
