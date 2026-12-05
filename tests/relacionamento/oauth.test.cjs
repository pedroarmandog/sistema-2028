"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict");
test("OAuth real: token antigo não ganha escrita, novo consentimento libera rascunho e revogação bloqueia", async (t) => {
  const f = await require("../connect/fixture.cjs").preparar(t),
    R = require("../../backend/relacionamento");
  for (const name of ["Campanha", "Contato"])
    f.ERP[name] = require("../../backend/models/" + name)(f.db);
  await f.ERP.Campanha.sync();
  await f.ERP.Contato.sync();
  const old = await f.grant(1);
  const s = R.usar({
    ERP: f.ERP,
    verificarComunicacao: async () => ({ permitido: true }),
  });
  await require("../../backend/scripts/preparar-relacionamento").preparar(f.db);
  await s.salvarConfig(
    1,
    {
      ativo: true,
      automacoes: true,
      segmentacao: true,
      campanhas: true,
      mcp: true,
      permissoes: {
        1: ["consultar", "segmentar", "criar", "aprovar", "executar"],
      },
    },
    1,
  );
  const antigo = await f.s.bearer(old.access_token);
  assert.equal(antigo.scopes.includes("marketing_executar"), false);
  assert.equal(
    require("../../backend/connect/ferramentas")
      .listar(antigo)
      .some((x) => x.name === "criar_campanha"),
    false,
  );
  const novo = await f.grant(
    1,
    "clientes pets planos agenda estoque vendas marketing marketing_segmentar marketing_criar marketing_executar offline_access",
  );
  const ctx = await f.s.bearer(novo.access_token);
  assert.ok(ctx.scopes.includes("marketing_executar"));
  const seg = await s.m.Segmentacao.create({
    empresa_id: 1,
    usuario_id: 1,
    nome: "Público",
    filtros: { regras: [] },
    dados: { cliente_ids: [1] },
  });
  const c = await f.s.executar(ctx, "criar_campanha", {
    chave: "oauth-rascunho",
    segmentacao_id: seg.id,
    nome: "Oferta",
    texto: "Olá, {nome_cliente}!",
  });
  assert.equal(c.estado, "rascunho");
  assert.equal(await f.ERP.EnvioAgendado.count(), 0);
  await assert.rejects(
    () => f.s.executar(ctx, "executar_campanha", { id: c.id }),
    /aprovação/,
  );
  await f.s.revogar({ empresa: 1, usuario: 1, u: ctx.u }, ctx.conexao);
  await assert.rejects(() => f.s.bearer(novo.access_token), /revogada/);
  await f.s.acessosUsuarios.salvar(
    1,
    await f.ERP.Usuario.findByPk(1),
    { ativo: false, scopes: [] },
    99,
    await f.s.config(1),
  );
  assert.equal((await f.s.permitidas(1, 1)).scopes.length, 0);
});
