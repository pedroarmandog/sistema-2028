const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto");
const { fixture } = require("./fixture.cjs");
async function setup(t) {
  const f = await fixture(t);
  f.app.use(
    "/api/clinica",
    f.load("backend/clinica2/rotas.js").criar(f.clinica, {
      authUser: f.load("backend/middleware/authUser.js").authUser,
    }),
  );
  return f;
}
test("HTTP valida autenticação, cabeçalho, vínculos profissionais e IDs de outra empresa", async (t) => {
  const f = await setup(t),
    call = (emp, path, method = "GET", body, headers = {}) =>
      f.api(emp, "/api/clinica/" + path, method, body, headers);
  assert.equal((await call(null, "pacientes")).status, 401);
  assert.equal(
    (
      await call(1, "atendimentos", "POST", {
        petId: 1,
        chave: crypto.randomUUID(),
      })
    ).status,
    403,
  );
  const own = await call(
    1,
    "atendimentos",
    "POST",
    { petId: 1, chave: crypto.randomUUID() },
    { "X-PetHub-Clinica": "1" },
  );
  assert.equal(own.status, 200, JSON.stringify(own.body));
  assert.equal((await call(2, "atendimentos/" + own.body.id)).status, 404);
  assert.equal((await call(1, "profissionais")).body.length, 1);
  assert.equal((await call(2, "profissionais")).body.length, 0);
  assert.equal((await call(1, "central")).status, 200);
  assert.equal((await call(1, "pacientes/1")).status, 200);
});
test("usuário da empresa recebe e revisa exame sem permissão adicional; documentos validam identificação", async (t) => {
  const f = await setup(t),
    s = f.clinica;
  await f.ERP.Usuario.update(
    { grupoUsuario: "Recepção", empresas: [1, 2] },
    { where: { id: 2 } },
  );
  await s.salvarCadastro(f.ctx, null, {
    tipo: "acesso",
    nome: "Recepção",
    chave: "2",
    dados: { permissoes: ["ler", "exames", "agenda", "documentos"] },
    ativo: true,
  });
  const reception = { id: 2, empresaId: 1 };
  const c = await s.iniciar(f.ctx, { petId: 1, chave: crypto.randomUUID() }),
    r = await s.adicionar(f.ctx, {
      controleId: c.id,
      chave: crypto.randomUUID(),
      tipo: "exame",
      dados: { nome: "Exame" },
    });
  const received = await s.atualizarRegistro(reception, r.id, {
    versao: 1,
    estado: "recebido",
    dados: { resultadoTexto: "Arquivo recebido" },
  });
  assert.equal(received.estado, "recebido");
  const reviewed = await s.atualizarRegistro(reception, r.id, {
    versao: 2,
    estado: "revisado",
    dados: { avaliacao: "Avaliação registrada" },
  });
  assert.equal(reviewed.estado, "revisado");
  assert.equal(reviewed.revisor.usuarioId, 2);
  await assert.rejects(
    s.emitirDocumento(reception, {
      chave: crypto.randomUUID(),
      controleId: c.id,
      tipo: "receita",
    }),
    (e) => e.status === 422,
  );
  await s.S.permitir({ id: 2, empresaId: 2 });
  await assert.rejects(
    s.detalhe({ id: 2, empresaId: 2 }, c.id),
    (e) => e.status === 404,
  );
});
test("protocolo registra etapa por aplicação, impede duplicação e restaura pendência no estorno", async (t) => {
  const f = await setup(t),
    s = f.clinica,
    c = await s.iniciar(f.ctx, { petId: 1, chave: crypto.randomUUID() });
  const template = await s.salvarCadastro(f.ctx, null, {
    tipo: "protocolo",
    nome: "Protocolo profissional",
    dados: { etapas: [{ nome: "Dose 1", intervalo: 0 }] },
  });
  const p = await s.adicionar(f.ctx, {
    controleId: c.id,
    chave: crypto.randomUUID(),
    tipo: "protocolo",
    dados: {
      protocoloId: template.id,
      datas: [{ nome: "Dose 1", data: "2026-12-01" }],
    },
  });
  const body = {
    controleId: c.id,
    tipo: "vacina",
    dados: {
      nome: "Dose 1",
      dataAplicacao: "2026-12-01",
      protocoloRegistroId: p.id,
      etapaNumero: 0,
    },
  };
  const a = await s.adicionar(f.ctx, { ...body, chave: crypto.randomUUID() });
  assert.equal((await s.lerRegistro(f.ctx, p.id)).row.estado, "realizado");
  await assert.rejects(
    s.adicionar(f.ctx, { ...body, chave: crypto.randomUUID() }),
    (e) => e.status === 409,
  );
  await s.estornarAplicacao(f.ctx, a.id, {
    versao: 1,
    justificativa: "Dose registrada incorretamente",
  });
  assert.equal((await s.lerRegistro(f.ctx, p.id)).row.estado, "pendente");
});

test("caminho antigo permite leitura a outro usuário autenticado da mesma empresa", async (t) => {
  const f = await setup(t),
    s = f.clinica,
    c = await s.iniciar(f.ctx, { petId: 1, chave: crypto.randomUUID() });
  await s.salvar(f.ctx, c.id, {
    versao: 1,
    dados: { anamnese: { queixa: "Conteúdo clínico restrito" } },
  });
  await f.ERP.Usuario.update(
    { grupoUsuario: "Financeiro", empresas: [1] },
    { where: { id: 2 } },
  );
  const ag = await f.ERP.Agendamento.findByPk(c.agendamentoId),
    safe = await f
      .load("backend/clinica2/legado.js")
      .filtrar(f.ERP, { id: 2, empresaId: 1 }, ag);
  assert.ok(safe.length > 0);
  assert.ok(JSON.stringify(safe).includes("Conteúdo clínico restrito"));
  const denied = await f.api(1, "/api/clinica/registros/nao-existe");
  assert.equal(denied.status, 404);
});

test("retirar a identificação profissional não bloqueia registro; itens repetidos não duplicam venda", async (t) => {
  const f = await setup(t),
    s = f.clinica,
    c = await s.iniciar(f.ctx, { petId: 1, chave: crypto.randomUUID() }),
    b = { chave: crypto.randomUUID(), produtoId: "produto-1", quantidade: 1 };
  await s.lancarItem(f.ctx, c.id, b);
  await s.lancarItem(f.ctx, c.id, b);
  const ag = await f.ERP.Agendamento.findByPk(c.agendamentoId);
  assert.equal(ag.servicos.length, 1);
  assert.equal(await f.ERP.Venda.count(), 0);
  assert.equal(
    Number((await f.ERP.Produto.findByPk("produto-1")).estoqueAtual),
    15,
  );
  await s.configurar(f.ctx, {
    versao: 0,
    profissionais: [{ usuarioId: 1, profissionalId: "", ativo: false }],
  });
  await assert.rejects(s.S.veterinario(f.ctx), (e) => e.status === 422);
  assert.equal((await s.S.autor(f.ctx)).tipo, "usuario");
});

test("arquivo clínico privado aceita usuário da mesma empresa e rejeita terceiros; retorno acompanha cancelamento", async (t) => {
  const f = await setup(t),
    s = f.clinica,
    objects = new Map();
  const media = require("../../backend/services/midias").criarServico({
    db: f.db,
    store: {
      gravar: async (k, b) => objects.set(k, b),
      ler: async (k) => objects.get(k),
    },
  });
  const image = await require("sharp")({
    create: { width: 2, height: 2, channels: 3, background: "#123456" },
  })
    .png()
    .toBuffer();
  const file = await media.salvar(1, image, "clinica-anexos");
  f.app.use(
    "/uploads",
    f.load("backend/routes/midiasRoutes.js").leitor({ servico: media }),
  );
  assert.equal((await f.api(1, file.url)).status, 200);
  await f.ERP.Usuario.update(
    { grupoUsuario: "Financeiro", empresas: [1] },
    { where: { id: 2 } },
  );
  const token = require("jsonwebtoken").sign(
    { id: 2, empresaId: 1, grupoUsuario: "Financeiro" },
    f.secret,
    { expiresIn: "1h" },
  );
  assert.equal(
    (
      await f.api(null, file.url, "GET", undefined, {
        Authorization: "Bearer " + token,
      })
    ).status,
    200,
  );
  assert.equal((await f.api(3, file.url)).status, 404);
  assert.equal((await f.api(null, file.url)).status, 401);
  const c = await s.iniciar(f.ctx, { petId: 1, chave: crypto.randomUUID() }),
    r = await s.adicionar(f.ctx, {
      controleId: c.id,
      chave: crypto.randomUUID(),
      tipo: "retorno",
      dados: { motivo: "Retorno", dataRecomendada: "2026-12-08" },
    }),
    a = await s.agendarRetorno(f.ctx, r.id, {
      versao: 1,
      data: "2026-12-08",
      hora: "14:00",
      servicoId: "banho-1",
    });
  f.load("backend/clinica2/hooks.js").instalar(f.ERP);
  await f.ERP.Agendamento.update(
    { status: "cancelado" },
    { where: { id: a.id, empresa_id: 1 } },
  );
  assert.equal((await s.lerRegistro(f.ctx, r.id)).row.estado, "cancelado");
});
