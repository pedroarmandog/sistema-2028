const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM, VirtualConsole } = require("jsdom");
const { fixture } = require("../clinica2/fixture.cjs");
const html = fs.readFileSync(
  path.join(__dirname, "../../frontend/pets/pet-details.html"),
  "utf8",
);
const originalIds = [
  "painelMenuItem",
  "painelSubmenu",
  "itemMenuItem",
  "itemSubmenu",
  "leftBtnNovo",
  "leftCaretNovo",
  "leftSubNovo",
  "leftBtnEstoque",
  "leftCaretEstoque",
  "leftSubEstoque",
  "leftBtnClinica",
  "leftCaretClinica",
  "leftSubClinica",
  "clienteMenuItem",
  "clienteSubmenu",
  "petMenuItem",
  "petSubmenu",
  "atendimentoMenuItem",
  "atendimentoSubmenu",
  "attBtnVendas",
  "attCaretVendas",
  "attSubVendas",
  "attBtnCaixa",
  "attCaretCaixa",
  "attSubCaixa",
  "attBtnRelatorios",
  "attCaretRel",
  "attSubRelatorios",
  "comprasMenuItem",
  "comprasSubmenu",
  "compBtnRelatorios",
  "compCaretRel",
  "compSubRelatorios",
  "financeiroMenuItem",
  "financeiroSubmenu",
  "finBtnReceber",
  "finCaretReceber",
  "finSubReceber",
  "finBtnPagar",
  "finCaretPagar",
  "finSubPagar",
  "configuracaoMenuItem",
  "configuracaoSubmenu",
  "calendarioWidget",
  "inicioRapidoBtn",
  "inicioRapidoMenu",
  "petPhotoImg",
  "petAvatar",
  "petPhotoEditBtn",
  "petPhotoInput",
  "petPhotoRemoveBtn",
  "petName",
  "petId",
  "petClient",
  "petTags",
  "btnBack",
  "btnEdit",
  "btnInativar",
  "tabsActions",
  "btnAdd_vacinas",
  "btnPeriodicos",
  "btnAdd_vermifugos",
  "btnPeriodicos_vermifugos",
  "btnAdd_antiparasitarios",
  "btnPeriodicos_antiparasitarios",
  "detalhes",
  "petEspecie",
  "petGenero",
  "petPorte",
  "petPelagem",
  "petDataNascimento",
  "petIdade",
  "petChip",
  "petAlimentacao",
  "petAtivo",
  "petObservacao",
  "petAlergias",
  "btnShowChart",
  "btnShowList",
  "btnAddPeso",
  "chartPeso",
  "vacinas",
  "vermifugos",
  "antiparasitarios",
  "documentos",
  "btnAddDocumento",
  "docs-dynamic-list",
  "historico",
  "btnHistoricoRefresh",
  "btnHistoricoFilter",
  "toast-container",
  "historicoFilterModal",
  "hf-select-all",
  "hf-clear",
  "hf-ok",
  "hf-cancel",
  "pesoModal",
  "pesoData",
  "pesoKg",
  "pesoCancel",
  "pesoSave",
  "confirmDeleteModal",
  "confirmDeleteBtn",
  "pc-pet-erp",
];
async function until(fn) {
  for (let i = 0; i < 150; i++) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw Error("Estado esperado não foi renderizado");
}
async function page(t, { error = false, rich = false } = {}) {
  const f = await fixture(t);
  if (rich) {
    await f.contratar(1);
    await f.clinica.salvarCadastro(f.ctx, null, {
      tipo: "perfil",
      nome: "Resumo",
      chave: "1",
      ativo: true,
      dados: {
        alergiasEstado: "registrada",
        alergias: "Proteína de frango",
        condicoes: "Dermatite",
        medicacoes: "Medicação registrada",
      },
    });
    const c = await f.clinica.iniciar(f.ctx, {
      petId: 1,
      chave: crypto.randomUUID(),
    });
    await f.clinica.adicionar(f.ctx, {
      controleId: c.id,
      chave: crypto.randomUUID(),
      tipo: "vacina",
      dados: {
        nome: "Antirrábica",
        dataAplicacao: "2026-12-01",
        proximaData: "2027-12-01",
      },
    });
  }

  f.app.use(
    "/api/clinica",
    f.load("backend/clinica2/rotas.js").criar(f.clinica, {
      authUser: f.load("backend/middleware/authUser.js").authUser,
    }),
  );
  const d = new JSDOM(html, {
    url: f.origin + "/pets/pet-details.html?pet_id=1",
    runScripts: "outside-only",
    virtualConsole: new VirtualConsole(),
  });
  const w = d.window;
  t.after(() => w.close());
  w.AbortSignal = AbortSignal;
  w.structuredClone = structuredClone;
  w.confirm = () => true;
  w.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  w.fetch = async (u, o = {}) => {
    const url = new URL(u, f.origin);
    if (url.pathname === "/api/pets/1")
      return new Response(
        JSON.stringify({
          id: 1,
          nome: "Pet exclusivo 1",
          especie: "Canina",
          raca: "Labrador",
          ativo: true,
          cliente_id: 1,
          data_nascimento: "2021-01-15",
          alergias: "<img src=x onerror=alert(1)>",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    if (url.pathname.startsWith("/api/clinica/")) {
      if (error)
        return new Response(JSON.stringify({ erro: "Serviço indisponível" }), {
          status: 503,
        });
      return fetch(url, {
        ...o,
        headers: { ...o.headers, Authorization: "Bearer " + f.tokens[1] },
      });
    }
    return new Response(JSON.stringify([]), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  for (const file of [
    "pets/pet-details.js",
    "clinica/clinica.js",
    "clinica/editor.js",
    "pets/pet-profile.js",
  ])
    w.eval(
      fs.readFileSync(path.join(__dirname, "../../frontend", file), "utf8"),
    );
  await until(
    () =>
      w.document.getElementById("petName").textContent === "Pet exclusivo 1",
  );
  await until(
    () =>
      !w.document
        .getElementById("profileClinical")
        .textContent.includes("Carregando"),
  );
  return { ...f, w, d };
}
test("preserva IDs de ações, formulários e oito links clínicos sem IDs duplicados", () => {
  const now = new JSDOM(html);
  try {
    const ids = originalIds;
    for (const id of ids) assert.ok(now.window.document.getElementById(id), id);
    const current = [...now.window.document.querySelectorAll("[id]")].map(
      (n) => n.id,
    );
    assert.equal(current.length, new Set(current).size);
    assert.equal(
      now.window.document.querySelectorAll(
        "#leftSubClinica [data-clinica-link]",
      ).length,
      8,
    );
  } finally {
    now.window.close();
  }
});
test("perfil carrega pela API clínica real, usuário comum, sem dados de outra empresa", async (t) => {
  const { w } = await page(t);
  const $ = (id) => w.document.getElementById(id);
  assert.equal($("petEspecie").textContent, "Canina");
  assert.equal($("petRaca").textContent, "Labrador");
  assert.equal($("profileStatus").textContent, "Ativo");
  assert.ok(!$("profileClinical").textContent.includes("Pet exclusivo 2"));
  assert.match($("profileContracts").textContent, /Nenhum plano ativo/);
  assert.match($("profileAppointments").textContent, /Nenhum próximo/);
  assert.match(
    $("profileOpenRecord").href,
    /clinica\/index.html\?secao=prontuarios&petId=1/,
  );
  $("petAtivo").textContent = "Não";
  await until(() => $("profileStatus").textContent === "Inativo");
  w.document.querySelector('[data-tab="clinica-prontuario"]').click();
  await until(
    () =>
      $("profileTimeline").textContent &&
      !$("profileTimeline").textContent.includes("Carregando"),
  );
  assert.ok($("clinica-prontuario").classList.contains("active"));
  assert.ok(!$("detalhes").classList.contains("active"));
  w.document.querySelector('[data-tab="clinica-exames"]').click();
  await until(() => $("profileExams").querySelector(".cl-empty"));
  $("profileNewWeight").click();
  assert.ok($("detalhes").classList.contains("active"));
  assert.equal($("pesoModal").style.display, "flex");
});
test("gráfico mantém registro de peso e novo resumo recebe a atualização", async (t) => {
  const { w } = await page(t);
  const $ = (id) => w.document.getElementById(id);
  $("profileNewWeight").click();
  $("pesoData").value = "2026-12-06";
  $("pesoKg").value = "12.5";
  $("pesoSave").click();
  assert.match($("profileCurrentWeight").textContent, /12,5 kg/);
  assert.deepEqual(JSON.parse(w.localStorage.getItem("pet_1_pesos")), [
    { date: "2026-12-06", peso: 12.5 },
  ]);
  $("btnShowList").click();
  assert.match(w.document.querySelector(".peso-list").textContent, /12[,.]5/);
});
test("falha da clínica mantém os detalhes básicos e não apresenta plano ou estado inventados", async (t) => {
  const { w } = await page(t, { error: true });
  const $ = (id) => w.document.getElementById(id);
  assert.equal($("petName").textContent, "Pet exclusivo 1");
  assert.match($("profileClinical").textContent, /Serviço indisponível/);
  assert.doesNotMatch($("profileContracts").textContent, /Nenhum plano ativo/);
  assert.equal($("profileAlerts").querySelector("img"), null);
});

test("alertas, contratos e agenda exibem dados persistidos dos módulos existentes", async (t) => {
  const { w } = await page(t, { rich: true });
  const $ = (id) => w.document.getElementById(id);
  await until(() => $("profileAlerts").textContent.includes("Antirrábica"));
  assert.match($("profileAlerts").textContent, /Proteína de frango/);
  assert.match($("profileAlerts").textContent, /01\/12\/2027/);
  assert.match($("profileClinical").textContent, /Dermatite/);
  assert.match($("profileContracts").textContent, /Plano 1/);
  assert.match($("profileContracts").textContent, /260,00/);
  assert.ok(
    $("profileAppointments").querySelector(
      'a[href^="/agendamento-detalhes.html?id="]',
    ),
  );
  assert.doesNotMatch($("profileContracts").textContent, /Plano 2/);
});

test("Novo registro → Vacina abre o formulário do próprio pet e salva no endpoint de vacinas, sem sair para Novo Produto", async (t) => {
  const { w } = await page(t);
  const original = w.fetch;
  let gravacao;
  w.fetch = async (u, o = {}) => {
    if (String(u) === "/api/pets/1/vacinas" && o.method === "POST") {
      gravacao = JSON.parse(o.body);
      return new Response(JSON.stringify({ id: 777 }), { status: 201 });
    }
    return original(u, o);
  };
  const originalURL = w.location.href;
  w.document.getElementById("profileNewVaccine").click();
  await until(() => w.document.getElementById("_modalVacinaPet"));
  assert.equal(w.location.href, originalURL);
  assert.ok(w.document.getElementById("vacinas").classList.contains("active"));
  assert.equal(w.document.querySelector(".profile-new").open, false);
  w.document.getElementById("mv_nome").value = "V10";
  w.document.getElementById("mv_dose").value = "1 dose";
  w.document.querySelector('#_modalVacinaPet button[id$="_salvar"]').click();
  await until(() => gravacao);
  assert.equal(gravacao.nome, "V10");
  assert.equal(gravacao.dose, "1 dose");
});
test("atendimento clínico usa modal aberto e CSS centralizado apesar do reset; título duplicado é removido", async (t) => {
  const { w } = await page(t);
  const style = w.document.createElement("style");
  style.textContent =
    "*{margin:0;padding:0}" +
    fs.readFileSync(
      path.join(__dirname, "../../frontend/clinica/clinica.css"),
      "utf8",
    ) +
    fs.readFileSync(
      path.join(__dirname, "../../frontend/pets/pet-profile.css"),
      "utf8",
    );
  w.document.head.append(style);
  w.document.getElementById("profileNewVisit").click();
  await until(() => w.document.querySelector("dialog.cl-dialog[open]"));
  const dialog = w.document.querySelector("dialog.cl-dialog"),
    css = w.getComputedStyle(dialog);
  assert.equal(css.position, "fixed");
  assert.equal(css.marginTop, "auto");
  assert.equal(css.marginLeft, "auto");
  assert.equal(css.getPropertyValue("inset"), "0");
  assert.ok(dialog.textContent.includes("Novo atendimento"));
  assert.equal(w.document.querySelector(".profile-toolbar h1"), null);
  assert.ok(w.document.querySelector(".header h1"));
  assert.ok(w.document.getElementById("profileNewVaccine"));
  assert.equal(
    w.getComputedStyle(w.document.querySelector(".pet-profile-content"))
      .paddingTop,
    "10px",
  );
});
