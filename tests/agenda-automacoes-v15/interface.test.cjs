const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  { JSDOM } = require("jsdom");
const ler = (rel) =>
  fs.readFileSync(path.resolve(__dirname, "../..", rel), "utf8");
test("agenda renderiza badge ao lado do pet só com vínculo e mostra ação Iniciar e filtro persistível", (t) => {
  const dom = new JSDOM(
      '<div id="agendamentosTableBody"></div><span class="status-tag status-em_andamento active">Em andamento</span>',
      { runScripts: "outside-only", url: "https://teste.invalid" },
    ),
    w = dom.window;
  t.after(() => w.close());
  w.console = { log() {}, warn() {}, error() {} };
  w.fetch = async () => ({ ok: true, json: async () => [] });
  const source = ler("frontend/agendamentos-novo.js"),
    fim = source.lastIndexOf('document.addEventListener("DOMContentLoaded"');
  w.eval(source.slice(0, fim) + "\nwindow.ClasseAgenda = AgendamentosManager;");
  const manager = Object.create(w.ClasseAgenda.prototype);
  w.agendamentosManager = manager;
  manager.period = "day";
  manager.currentDate = new Date();
  manager.viewMode = "list";
  manager.filtros = {};
  manager.filterAgendamentos = () => manager.agendamentos;
  manager.agendamentos = [
    {
      id: 1,
      petNome: "BOBBY",
      clienteNome: "Thalyta",
      servico: "Banho",
      valor: 0,
      horario: "10:00",
      status: "em_andamento",
      planoVinculado: true,
    },
    {
      id: 2,
      petNome: "THOR",
      clienteNome: "Mariana",
      servico: "Banho avulso",
      valor: 90,
      horario: "11:00",
      status: "checkin",
      planoVinculado: false,
      servicos: [{ meta: { pacoteContrato: "falso" } }],
    },
  ];
  manager.renderAgendamentos();
  assert.equal(w.document.querySelectorAll(".plano-badge").length, 1);
  assert.ok(
    w.document.querySelector(".agendamento-pet-cliente strong .plano-badge"),
  );
  assert.equal(w.document.body.textContent.includes("Cliente de plano"), false);
  assert.match(w.document.body.textContent, /Em andamento/);
  const badge = w.document.querySelector(".status-badge");
  badge.click();
  assert.match(w.document.body.textContent, /Iniciar/);
  manager.updateStatusFilters();
  assert.equal(manager.filtros.status[0], "em_andamento");
});
test("Marketing omite finalizado e descreve os dois eventos sem horário fixo", (t) => {
  const dom = new JSDOM(
      '<div id="listaMensagensAtivas"></div><div id="listaMensagensInativas"></div><b id="badgeMensagensAtivas"></b><b id="badgeMensagensInativas"></b>',
      { runScripts: "outside-only", url: "https://teste.invalid" },
    ),
    w = dom.window;
  t.after(() => w.close());
  w.console = { log() {}, warn() {}, error() {} };
  w.eval(
    ler("frontend/marketing.js") +
      "\nwindow.testarRender = (lista) => { _mensagens = lista; renderizarMensagens(); };",
  );
  w.testarRender([
    {
      id: 1,
      ativo: true,
      tipo: "pet_chegou",
      titulo: "Pet chegou",
      configuracaoEnvio: { tipo: "no_dia", hora: "09:00" },
    },
    {
      id: 2,
      ativo: true,
      tipo: "atendimento_iniciado",
      titulo: "Atendimento iniciado",
      configuracaoEnvio: { tipo: "no_dia", hora: "09:00" },
    },
    {
      id: 3,
      ativo: true,
      tipo: "atendimento_finalizado",
      titulo: "Atendimento finalizado",
    },
    {
      id: 4,
      ativo: false,
      tipo: "pacote_finalizado",
      titulo: "Pacote finalizado",
    },
  ]);
  assert.match(w.document.body.textContent, /Ao realizar o check-in/);
  assert.match(w.document.body.textContent, /Ao iniciar o atendimento/);
  assert.equal(
    w.document.body.textContent.includes("Atendimento finalizado"),
    false,
  );
  assert.match(w.document.body.textContent, /Pacote finalizado/);
  assert.equal(w.document.body.textContent.includes("09:00"), false);
});
