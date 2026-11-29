const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { fixture } = require("./fixture.cjs");
test("financeiro: CRUD e exportação de movimentos preservam empresa autenticada", async (t) => {
  const f = await fixture(t);
  let r = await f.api(1, "/api/movimentos-caixa", "POST", {
    tipo: "entrada",
    valor: 21,
    empresa_id: 2,
    usuarioId: 2,
    observacao: "Somente A",
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const id = r.body.id;
  assert.equal(r.body.empresa_id, 1);
  assert.equal(r.body.usuarioId, 1);
  for (const emp of [2, 3]) {
    assert.equal((await f.api(emp, "/api/movimentos-caixa/" + id)).status, 404);
    assert.equal(
      (await f.api(emp, "/api/movimentos-caixa/" + id, "PUT", { valor: 99 }))
        .status,
      404,
    );
    assert.equal(
      (await f.api(emp, "/api/movimentos-caixa/" + id, "DELETE")).status,
      404,
    );
    assert.deepEqual(
      (await f.api(emp, "/api/movimentos-caixa")).body.movimentos,
      [],
    );
  }
  assert.equal(
    (await f.api(1, "/api/movimentos-caixa")).body.resumo.entradas,
    21,
  );
  let c = await f.api(1, "/api/contas-receber", "POST", {
    clienteId: 2,
    valor: 100,
    dataVencimento: "2026-12-01",
  });
  assert.equal(c.status, 400);
  c = await f.api(1, "/api/contas-receber", "POST", {
    clienteId: 1,
    valor: 100,
    dataVencimento: "2026-12-01",
    empresa_id: 2,
  });
  assert.equal(c.status, 201, JSON.stringify(c.body));
  assert.equal(c.body.empresa_id, 1);
  assert.equal(
    (await f.api(2, "/api/contas-receber/" + c.body.id)).status,
    404,
  );
  assert.deepEqual((await f.api(3, "/api/contas-receber/todos")).body, []);
  assert.equal(
    (
      await f.api(1, "/api/contas-receber/" + c.body.id, "PUT", {
        clienteId: 2,
      })
    ).status,
    400,
  );
});
test("admin legítimo mantém acesso global; credencial ERP não vira admin mesmo com segredo conhecido no teste", async (t) => {
  const f = await fixture(t),
    jwt = require("jsonwebtoken");
  await f.ERP.Admin.create({
    id: 1,
    nome: "Admin",
    sobrenome: "Teste",
    email: "admin@example.test",
    senha: "teste-secret",
    cpf: "12345678901",
    telefone: "31999990000",
  });
  const token = f
    .load("backend/middleware/authAdmin.js")
    .gerarToken({ id: 1, email: "admin@example.test", nome: "Admin" });
  let r = await f.api(null, "/api/teste-admin/empresas", "GET", null, {
    Authorization: "Bearer " + token,
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.length, 3);
  r = await f.api(1, "/api/teste-admin/empresas");
  assert.equal(r.status, 401);
  const falso = jwt.sign(
    { id: 1, email: "admin@example.test", empresaId: 1, token_use: "erp" },
    "admin-isolado-outro-segredo-2026-mais32",
  );
  assert.equal(
    (
      await f.api(null, "/api/teste-admin/empresas", "GET", null, {
        Authorization: "Bearer " + falso,
      })
    ).status,
    401,
  );
  assert.equal((await f.api(1, "/api/usuarios/2")).status, 404);
  assert.equal(
    (
      await f.api(1, "/api/usuarios/2", "PUT", {
        empresas: [1],
        senha: "invasao",
      })
    ).status,
    404,
  );
  r = await f.api(1, "/api/usuarios");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(!JSON.stringify(r.body).includes("Gestor 2"));
  assert.ok(!JSON.stringify(r.body).includes("senha"));
});
test("tutor de outra empresa não vaza por include de um pet historicamente inconsistente", async (t) => {
  const f = await fixture(t);
  await f.ERP.Pet.create({
    id: 50,
    nome: "Legado inconsistente",
    empresa_id: 1,
    cliente_id: 2,
  });
  assert.equal((await f.api(1, "/api/pets/50")).status, 404);
  assert.ok(
    !JSON.stringify((await f.api(1, "/api/pets")).body).includes(
      "Tutor exclusivo 2",
    ),
  );
});
test("automações rejeitam contexto sem empresa e vínculos de outra empresa", async (t) => {
  const f = await fixture(t),
    v = f.load("backend/services/multiempresa/vinculosMensagem.js").validar;
  assert.equal(await v(f.ERP, 1, { clienteId: 1, petId: 1 }), 1);
  await assert.rejects(v(f.ERP, null, { clienteId: 1 }));
  await assert.rejects(v(f.ERP, 1, { clienteId: 2 }));
  await assert.rejects(v(f.ERP, 1, { petId: 2 }));
});
test("arquivo privado é segregado antes da leitura no adaptador; referência não atravessa empresas", async (t) => {
  const f = await fixture(t),
    objects = new Map();
  let leituras = 0;
  const media = require("../../backend/services/midias").criarServico({
    db: f.db,
    store: {
      gravar: async (k, b) => objects.set(k, b),
      ler: async (k) => {
        leituras++;
        return objects.get(k);
      },
    },
  });
  const bytes = await require("sharp")({
    create: { width: 2, height: 2, channels: 3, background: "#123456" },
  })
    .png()
    .toBuffer();
  const a = await media.salvar(1, bytes, "testes");
  assert.match(a.chave, /^empresas\/1\/testes\/privado\//);
  assert.ok(await media.buscar(1, a.url));
  assert.equal(await media.buscar(2, a.url), null);
  assert.equal(await media.buscar(3, a.url), null);
  assert.equal(await media.buscar(2, a.url, { publico: true }), null);
  await assert.rejects(media.referencia(2, a.url, "testes"));
  assert.equal(leituras, 0);
  assert.ok((await media.ler(1, a.url)).bytes.length);
  assert.equal(leituras, 1);
  f.app.use(
    "/uploads",
    f.load("backend/routes/midiasRoutes.js").leitor({ servico: media }),
  );
  assert.equal((await f.api(1, a.url)).status, 200);
  assert.equal((await f.api(2, a.url)).status, 404);
  assert.equal((await f.api(null, a.url)).status, 401);
});
test("dashboard estoque baixo não mistura itens das três empresas", async (t) => {
  const f = await fixture(t);
  await f.ERP.Produto.update(
    { estoqueAtual: 0, estoqueMinimo: 5 },
    { where: {} },
  );
  for (const emp of [1, 2, 3]) {
    const r = await f.api(emp, "/api/dashboard/produtos-estoque-baixo");
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const texto = JSON.stringify(r.body);
    assert.match(texto, new RegExp("Produto exclusivo " + emp));
    for (const outro of [1, 2, 3].filter((x) => x !== emp))
      assert.ok(!texto.includes("Produto exclusivo " + outro));
  }
});
test("migração: diagnóstico sem alteração; quarentena preservada; recuperação só com vínculo comprovado; repetição segura", async (t) => {
  const f = await fixture(t),
    M = f.load("backend/services/multiempresa/migracao.js");
  const orphan = await f.ERP.GrupoCliente.create({
    nome: "Grupo sem dono",
    descricao: "Não copiar",
  });
  await f.ERP.Cliente.update(
    { grupo_cliente: "Grupo sem dono" },
    { where: { id: 1 } },
  );
  const filtro = await f.ERP.UserFilter.create({
    usuarioId: 2,
    pagina: "teste",
    filtros: { segredo: "B" },
  });
  const unknown = await f.ERP.MovimentoCaixa.create({
    tipo: "entrada",
    valor: 8,
  });
  const antes = await f.ERP.GrupoCliente.count();
  const d = await M.executar(f.ERP);
  assert.equal(d.aplicado, false);
  assert.equal(await f.ERP.GrupoCliente.count(), antes);
  assert.equal((await orphan.reload()).empresa_id, null);
  const r = await M.executar(f.ERP, { aplicar: true });
  assert.equal(r.aplicado, true);
  assert.equal((await filtro.reload()).empresa_id, 2);
  assert.equal((await unknown.reload()).empresa_id, null);
  assert.equal((await orphan.reload()).empresa_id, null);
  const restored = await f.ERP.GrupoCliente.findOne({
    where: { empresa_id: 1, nome: "Grupo sem dono" },
  });
  assert.ok(restored);
  assert.notEqual(restored.descricao, "Não copiar");
  assert.deepEqual((await f.api(2, "/api/grupos-clientes")).body, []);
  const n = await f.ERP.GrupoCliente.count();
  assert.equal(
    (await M.executar(f.ERP, { aplicar: true })).recuperados.gruposPorVinculo,
    0,
  );
  assert.equal(await f.ERP.GrupoCliente.count(), n);
  assert.ok(
    await M.legadoModelo(f.db).findOne({
      where: {
        origem: f.ERP.GrupoCliente.getTableName(),
        registro: String(orphan.id),
      },
    }),
  );
  await assert.rejects(
    M.executar(f.ERP, {
      aplicar: true,
      mapa: [{ modelo: "GrupoCliente", id: restored.id, empresa_id: 2 }],
    }),
  );
});

test("notificações: endpoint ativo não pode migrar de empresa pelo body", async (t) => {
  const f = await fixture(t);
  const b = {
    endpoint: "https://push.example.test/so-a",
    keys: { auth: "teste", p256dh: "teste" },
    empresa_id: 2,
  };
  assert.equal((await f.api(1, "/api/push/subscribe", "POST", b)).status, 200);
  assert.equal((await f.api(2, "/api/push/subscribe", "POST", b)).status, 409);
  const row = await f.ERP.PushSubscription.findOne({
    where: { endpoint: b.endpoint },
  });
  assert.equal(row.empresa_id, 1);
});

test("impressora e etiqueta: anônimo bloqueado, preferências de A não aparecem em B/C", async (t) => {
  const f = await fixture(t);
  for (const [url, field] of [
    ["impressora", "tipo"],
    ["modelo-etiqueta", "modelo"],
  ]) {
    assert.equal((await f.api(null, "/api/" + url)).status, 401);
    assert.equal(
      (
        await f.api(1, "/api/" + url, "POST", {
          [field]: "Teste A",
          empresa_id: 2,
          usuario: "outro",
        })
      ).status,
      200,
    );
    assert.equal((await f.api(1, "/api/" + url)).body[field], "Teste A");
    for (const emp of [2, 3])
      assert.equal((await f.api(emp, "/api/" + url)).body[field], null);
  }
});

test("sessões: UUID de dispositivo não encerra ou transfere sessão de terceiro", async (t) => {
  const f = await fixture(t),
    ac = f.load("backend/controllers/acessosController.js");
  const row = await f.ERP.SessaoAtiva.create({
    usuario_id: 2,
    empresa_id: 2,
    token_hash: "hash-b",
    device_id: "dispositivo-b",
    ativo: true,
  });
  assert.equal(
    (
      await f.api(null, "/api/sessoes/encerrar-dispositivo", "POST", {
        device_id: "dispositivo-b",
      })
    ).status,
    401,
  );
  await ac.encerrarDispositivo("dispositivo-b", "hash-a");
  assert.equal((await row.reload()).ativo, true);
  await ac.heartbeatSessao("dispositivo-b", "hash-a");
  assert.equal((await row.reload()).token_hash, "hash-b");
  await f.ERP.EmpresaPainel.create({
    id: 1,
    nome_fantasia: "Painel A",
    cnpj: "11111111111111",
    data_vencimento: "2099-12-31",
    limite_acessos: 3,
  });
  await ac.registrarSessao(
    1,
    1,
    "hash-a",
    "127.0.0.1",
    "test",
    "dispositivo-b",
  );
  assert.equal((await row.reload()).usuario_id, 2);
  assert.equal(row.empresa_id, 2);
  assert.equal(row.token_hash, "hash-b");
  await ac.encerrarDispositivo("dispositivo-b", "hash-b");
  assert.equal((await row.reload()).ativo, false);
});

test("exportações de catálogo e faturamento são reais e exclusivas da empresa mesmo com filtro adulterado", async (t) => {
  const f = await fixture(t);
  for (const emp of [1, 2, 3])
    await f.ERP.Venda.create({
      empresa_id: emp,
      clienteId: emp,
      status: "pago",
      itens: [
        {
          produtoId: "produto-" + emp,
          nome: "Produto exclusivo " + emp,
          quantidade: 1,
          valor: 19.9,
          total: 19.9,
        },
      ],
    });
  for (const emp of [1, 2, 3]) {
    let r = await f.api(emp, "/api/relatorios/produtos", "POST", {
      empresa_id: 2,
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.produtos.length, 1);
    assert.equal(r.body.produtos[0].nome, "Produto exclusivo " + emp);
    r = await f.api(emp, "/api/relatorios/faturamento", "POST", {
      empresa_id: emp === 1 ? 2 : 1,
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(JSON.stringify(r.body).includes("Produto exclusivo " + emp));
    for (const outro of [1, 2, 3].filter((x) => x !== emp))
      assert.ok(!JSON.stringify(r.body).includes("Produto exclusivo " + outro));
  }
});
test("migração de schema legado adiciona empresa sem apagar grupo e substitui unicidade global por empresa", async (t) => {
  const f = await fixture(t),
    D = require("sequelize").DataTypes,
    q = f.db.getQueryInterface(),
    table = f.ERP.GrupoCliente.getTableName();
  await q.dropTable(table);
  await q.createTable(table, {
    id: { type: D.INTEGER, primaryKey: true, autoIncrement: true },
    nome: { type: D.STRING(100), allowNull: false },
    descricao: D.STRING,
    cor: D.STRING,
    createdAt: D.DATE,
    updatedAt: D.DATE,
  });
  await q.addIndex(table, ["nome"], {
    unique: true,
    name: "legado_nome_global",
  });
  await q.bulkInsert(table, [
    {
      nome: "Antigo sem dono",
      descricao: "Preservar",
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ]);
  const M = f.load("backend/services/multiempresa/migracao.js"),
    d = await M.executar(f.ERP);
  assert.ok(
    d.estruturas.some(
      (x) => x.tabela === table && x.adicionar === "empresa_id",
    ),
  );
  assert.ok(!(await q.describeTable(table)).empresa_id);
  await M.executar(f.ERP, { aplicar: true });
  assert.ok((await q.describeTable(table)).empresa_id);
  assert.equal(
    await f.ERP.GrupoCliente.count({ where: { empresa_id: null } }),
    1,
  );
  for (const emp of [1, 2, 3])
    assert.equal(
      (await f.api(emp, "/api/grupos-clientes", "POST", { nome: "Mesmo nome" }))
        .status,
      201,
    );
  assert.equal(
    (await f.api(1, "/api/grupos-clientes", "POST", { nome: "Mesmo nome" }))
      .status,
    409,
  );
  assert.equal(await f.ERP.GrupoCliente.count(), 4);
});
test("migração preserva envio inconsistente na quarentena e mantém envio válido elegível", async (t) => {
  const f = await fixture(t);
  const dados = {
    empresaId: 1,
    telefoneDestino: "5500000000000",
    conteudoFinal: "Teste sem envio",
    dataAgendada: new Date(),
    status: "pendente",
  };
  const bad = await f.ERP.EnvioAgendado.create({
      ...dados,
      contexto: { clienteId: 2 },
    }),
    good = await f.ERP.EnvioAgendado.create({
      ...dados,
      contexto: { clienteId: 1, petId: 1 },
    });
  const M = f.load("backend/services/multiempresa/migracao.js"),
    r = await M.executar(f.ERP, { aplicar: true });
  assert.equal(r.enviosBloqueados, 1);
  assert.equal((await bad.reload()).status, "cancelado");
  assert.equal((await good.reload()).status, "pendente");
  const copia = await M.legadoModelo(f.db).findOne({
    where: { origem: "EnvioAgendado", registro: String(bad.id) },
  });
  assert.equal(copia.dados.status, "pendente");
  assert.equal(copia.dados.conteudoFinal, dados.conteudoFinal);
  assert.equal(await f.ERP.EnvioAgendado.count(), 2);
});

test("compras: ID e chave fiscal não atravessam empresas; edição não transfere proprietário", async (t) => {
  const f = await fixture(t);
  const r = await f.ERP.Entrada.create({
    empresa_id: 1,
    numero: "nota-a",
    chaveAcesso: "chave-a",
  });
  for (const emp of [2, 3]) {
    assert.equal((await f.api(emp, "/api/entrada?chave=chave-a")).status, 404);
    assert.equal(
      (
        await f.api(emp, "/api/entrada/manual/" + r.id, "PUT", {
          empresa_id: emp,
          numero: "invadido",
        })
      ).status,
      404,
    );
    assert.equal(
      (await f.api(emp, "/api/entrada/manual/" + r.id, "DELETE")).status,
      404,
    );
    assert.equal(
      (await f.api(emp, "/api/entrada/" + r.id + "/danfe")).status,
      404,
    );
  }
  assert.equal(
    (
      await f.api(1, "/api/entrada/manual/" + r.id, "PUT", {
        empresa_id: 2,
        numero: "legítima",
      })
    ).status,
    200,
  );
  assert.equal((await r.reload()).empresa_id, 1);
  assert.equal(r.numero, "legítima");
});

test("preços alterados: rota antes pública exige JWT e não aceita empresa no filtro", async (t) => {
  const f = await fixture(t);
  await f.ERP.Produto.update(
    { ultimoPrecoAlterado: new Date("2026-11-27T12:00:00Z") },
    { where: {} },
  );
  const p = "/api/editar-produto?start=2026-11-01&end=2026-11-30&empresa_id=2";
  assert.equal((await f.api(null, p)).status, 401);
  for (const emp of [1, 2, 3]) {
    const r = await f.api(emp, p);
    assert.equal(r.status, 200);
    assert.equal(r.body.length, 1);
    assert.equal(r.body[0].nome, "Produto exclusivo " + emp);
  }
});
