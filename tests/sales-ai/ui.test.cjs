const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  { JSDOM } = require("jsdom"),
  { servidor } = require("./http.test.cjs");
const wait = async (fn) => {
  for (let i = 0; i < 250; i++) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw Error("DOM não concluiu a operação.");
};
async function ui(t, options) {
  const f = await servidor(t, options);
  const dom = new JSDOM(
      fs.readFileSync(
        path.resolve(
          __dirname,
          "../../frontend/painel-admin/sales-ai/index.html",
        ),
        "utf8",
      ),
      { url: f.origin + "/painel-admin/sales-ai/", runScripts: "outside-only" },
    ),
    w = dom.window;
  f.cleanup.unshift(() => w.close());
  w.document.cookie = "admin_token=" + f.token() + "; path=/";
  w.structuredClone = structuredClone;
  w.AbortController = AbortController;
  w.AbortSignal = AbortSignal;
  w.FormData = FormData;
  w.Blob = Blob;
  w.File = File;
  const previewUrls = new Set();
  let previewIndex = 0;
  w.URL.createObjectURL = () => {
    const url = "blob:test-preview-" + ++previewIndex;
    previewUrls.add(url);
    return url;
  };
  w.URL.revokeObjectURL = (url) => previewUrls.delete(url);
  if (options?.fastPoll) {
    const native = w.setInterval.bind(w);
    w.setInterval = (fn, ms) => native(fn, ms === 10000 ? 30 : ms);
  }
  w.fetch = (u, o) => {
    assert.ok(String(u).startsWith(f.origin + "/api/admin/sales-ai/"));
    return fetch(u, o);
  };
  w.confirm = () => true;
  w.HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
    this.dispatchEvent(new w.Event("close"));
  };
  w.eval(
    fs.readFileSync(
      path.resolve(__dirname, "../../frontend/painel-admin/sales-ai/app.js"),
      "utf8",
    ),
  );
  await wait(
    () =>
      w.document.querySelector("h1")?.textContent === "Visão geral" &&
      w.document.querySelector(".metric"),
  );
  return { f, w, previewUrls };
}
function btn(w, text, scope = w.document) {
  return [...scope.querySelectorAll("button")].find(
    (b) => b.textContent === text,
  );
}
function fill(w, label, value, d = w.document) {
  const input = [...d.querySelectorAll("label.field")]
    .find((n) => n.querySelector("span")?.textContent === label)
    ?.querySelector("input,textarea,select");
  assert.ok(input, label);
  input.value = value;
  input.dispatchEvent(new w.Event("input", { bubbles: true }));
  input.dispatchEvent(new w.Event("change", { bubbles: true }));
}
test("onze abas administrativas carregam dados reais, sem disparos nem credenciais expostas", async (t) => {
  const { f, w } = await ui(t);
  const titles = [
    "Conversas",
    "Leads",
    "Funil de vendas",
    "Campanhas",
    "Automação de follow-ups",
    "Biblioteca de mensagens e mídias",
    "Inteligência artificial",
    "Relatórios",
    "Configurações",
    "Conexão WhatsApp",
  ];
  for (const title of titles) {
    btn(w, title, w.document.getElementById("sa-nav")).click();
    await wait(
      () => w.document.querySelector("main h1")?.textContent === title,
    );
    await new Promise((r) => setTimeout(r, 40));
    assert.ok(
      !w.document
        .querySelector("main")
        .textContent.includes("Não foi possível carregar"),
      title,
    );
  }
  assert.equal(f.sent.length, 0);
  assert.equal(await f.m.Followup.count(), 0);
});
test("cadastro visual cria lead disponível sem iniciar automação e renderiza texto sem injetar HTML", async (t) => {
  const { f, w } = await ui(t);
  btn(w, "Leads", w.document.getElementById("sa-nav")).click();
  await wait(() => btn(w, "Novo lead"));
  btn(w, "Novo lead").click();
  const d = w.document.querySelector("dialog");
  fill(w, "Responsável", "<img src=x onerror=alert(1)>", d);
  fill(w, "Pet shop", "Pet teste", d);
  fill(w, "Telefone com DDD", "31988887777", d);
  d.querySelector("form").dispatchEvent(
    new w.Event("submit", { bubbles: true, cancelable: true }),
  );
  await wait(() => !w.document.querySelector("dialog"));
  const l = await f.m.Lead.findOne();
  assert.ok(l);
  assert.equal(l.pausado, false);
  assert.equal(l.autorizacao, "autorizado");
  assert.equal(await f.m.Followup.count(), 0);
  assert.equal(f.sent.length, 0);
  await wait(() =>
    w.document.querySelector("table")?.textContent.includes("<img"),
  );
  assert.equal(w.document.querySelectorAll("table img").length, 0);
});
test("editor visual salva campanha com texto, imagem selecionável e múltiplos follow-ups em rascunho", async (t) => {
  const { f, w } = await ui(t);
  btn(w, "Campanhas", w.document.getElementById("sa-nav")).click();
  await wait(() => btn(w, "Nova campanha"));
  btn(w, "Nova campanha").click();
  await wait(() => w.document.querySelector("dialog form"));
  const d = w.document.querySelector("dialog");
  fill(w, "Nome", "Sequência teste", d);
  btn(w, "Adicionar etapa", d).click();
  await wait(() => d.querySelectorAll(".step").length === 2);
  assert.equal(d.querySelectorAll(".content").length, 2);
  const textareas = d.querySelectorAll(".content textarea");
  textareas[1].value = "Ainda tem interesse?";
  textareas[1].dispatchEvent(new w.Event("input"));
  d.querySelector("form").dispatchEvent(
    new w.Event("submit", { bubbles: true, cancelable: true }),
  );
  await wait(() => !w.document.querySelector("dialog"));
  const c = await f.m.Campaign.findOne();
  assert.equal(c.estado, "rascunho");
  assert.equal(c.dados.sequencia.length, 2);
  assert.equal(f.sent.length, 0);
});
test("clique em conectar inicia POST sem confirm nativo e mostra progresso e QR assíncrono", async (t) => {
  let state = { status: "desconectado", numero: null, qr: null },
    calls = 0,
    finish;
  const { f, w } = await ui(t, {
    waOptions: {
      state: () => state,
      conectar: async () => {
        calls++;
        state = { status: "conectando", etapa: "aguardando_qr", qr: null };
        await new Promise((r) => (finish = r));
        return state;
      },
    },
  });
  w.confirm = () => {
    throw Error("Confirm nativo não deve bloquear a conexão");
  };
  btn(w, "Conexão WhatsApp", w.document.getElementById("sa-nav")).click();
  await wait(() => w.document.querySelector("[data-sa-connect]"));
  const button = w.document.querySelector("[data-sa-connect]");
  button.click();
  await wait(() => calls === 1).catch(() => {
    throw Error(
      w.document.querySelector("[data-sa-connection-feedback]").textContent,
    );
  });
  await wait(() =>
    w.document
      .querySelector("[data-sa-connection-feedback]")
      .textContent.includes("Aguardando o QR"),
  );
  assert.equal(button.disabled, true);
  button.click();
  assert.equal(calls, 1);
  state = {
    status: "qr",
    etapa: "qr_disponivel",
    qr: "data:image/png;base64,dGVzdGU=",
    numero: null,
  };
  finish();
  btn(w, "Atualizar status").click();
  await wait(() => !w.document.querySelector("img.qr").hidden);
  assert.ok(
    w.document.querySelector("img.qr").src.startsWith("data:image/png"),
  );
  assert.equal(f.sent.length, 0);
});
test("erro de conexão permanece visível e permite tentar novamente", async (t) => {
  let state = { status: "desconectado", qr: null },
    calls = 0;
  const { w } = await ui(t, {
    waOptions: {
      state: () => state,
      conectar: async () => {
        calls++;
        state = {
          status: "erro",
          etapa: "autenticacao",
          qr: null,
          erro: {
            codigo: "AUTH_DECRYPT",
            mensagem: "Autenticação comercial precisa de revisão.",
          },
        };
        throw Error("falha simulada");
      },
    },
  });
  btn(w, "Conexão WhatsApp", w.document.getElementById("sa-nav")).click();
  await wait(() => w.document.querySelector("[data-sa-connect]"));
  w.document.querySelector("[data-sa-connect]").click();
  await wait(() =>
    w.document
      .querySelector("[data-sa-connection-feedback]")
      .textContent.includes("AUTH_DECRYPT"),
  );
  assert.equal(w.document.querySelector("[data-sa-connect]").disabled, false);
  btn(w, "Atualizar status").click();
  await wait(() => !btn(w, "Atualizar status").disabled);
  assert.match(
    w.document.querySelector("[data-sa-connection-feedback]").textContent,
    /Autenticação comercial/,
  );
  w.document.querySelector("[data-sa-connect]").click();
  await wait(() => calls === 2);
});
test("esquecer autenticação exige confirmação no próprio modal e cancelar não envia ação", async (t) => {
  let forget = 0;
  const { w } = await ui(t, {
    waOptions: {
      desconectar: async ({ apagar }) => {
        if (apagar) forget++;
        return { status: "desconectado", qr: null };
      },
    },
  });
  w.confirm = () => {
    throw Error("Não usar confirmação nativa");
  };
  btn(w, "Conexão WhatsApp", w.document.getElementById("sa-nav")).click();
  await wait(() => btn(w, "Esquecer autenticação"));
  btn(w, "Esquecer autenticação").click();
  await wait(() => w.document.querySelector("[data-sa-connection-confirm]"));
  btn(w, "Cancelar", w.document.querySelector("dialog")).click();
  await wait(() => !w.document.querySelector("dialog"));
  assert.equal(forget, 0);
  await wait(() => !btn(w, "Esquecer autenticação").disabled);
  btn(w, "Esquecer autenticação").click();
  await wait(() => w.document.querySelector("dialog"));
  btn(w, "Esquecer autenticação", w.document.querySelector("dialog")).click();
  await wait(() => forget === 1);
});
test("lista vazia informa sincronização e incorpora conversas que chegam sem reabrir a aba", async (t) => {
  const { f, w } = await ui(t, { fastPoll: true });
  btn(w, "Conversas", w.document.getElementById("sa-nav")).click();
  await wait(() =>
    w.document
      .querySelector("[data-sa-history-status]")
      ?.textContent.includes("0 conversas registradas"),
  );
  assert.match(
    w.document.querySelector("[data-sa-conversations]").textContent,
    /Nenhuma conversa recebida/,
  );
  await f.s.conversa({
    jid: "5531999990000@s.whatsapp.net",
    nome: "Pet Shop recém-recebido",
  });
  await f.s.atualizarSincronizacao({ estado: "lote_recebido", progresso: 100 });
  await wait(() =>
    w.document
      .querySelector("[data-sa-conversations]")
      .textContent.includes("Pet Shop recém-recebido"),
  );
  assert.match(
    w.document.querySelector("[data-sa-history-status]").textContent,
    /1 conversas registradas/,
  );
  assert.equal(await f.m.Lead.count(), 0);
  assert.equal(f.sent.length, 0);
});
test("conversa sem telefone aparece mas não pode ser selecionada para importação", async (t) => {
  const { f, w } = await ui(t);
  await f.s.conversa({ jid: "123123123123@lid", nome: "Contato LID" });
  btn(w, "Conversas", w.document.getElementById("sa-nav")).click();
  await wait(() => w.document.querySelector("[data-sa-conversations] input"));
  assert.equal(
    w.document.querySelector("[data-sa-conversations] input").disabled,
    true,
  );
  assert.match(
    w.document.querySelector("[data-sa-conversations]").textContent,
    /Telefone ainda não informado/,
  );
  btn(w, "Contato LID · sem mensagens").click();
  await wait(() =>
    w.document
      .querySelector("main")
      .textContent.includes("a importação para campanhas fica bloqueada"),
  );
  assert.equal(btn(w, "Importar conversa"), undefined);
  assert.equal(f.sent.length, 0);
});
test("importar selecionadas transforma conversas em leads sem arquivo e sem ativar campanha", async (t) => {
  const { f, w } = await ui(t);
  await f.s.conversa({
    jid: "5531999990000@s.whatsapp.net",
    nome: "Lead nativo",
  });
  btn(w, "Conversas", w.document.getElementById("sa-nav")).click();
  await wait(() => w.document.querySelector("[data-sa-conversations] input"));
  const check = w.document.querySelector("[data-sa-conversations] input");
  check.checked = true;
  check.dispatchEvent(new w.Event("change"));
  btn(w, "Importar selecionadas para Leads").click();
  await wait(() =>
    w.document
      .getElementById("sa-status")
      .textContent.includes("leads criados"),
  );
  const l = await f.m.Lead.findOne();
  assert.equal(l.nome, "Lead nativo");
  assert.equal(l.pausado, false);
  assert.equal(l.autorizacao, "autorizado");
  assert.equal(await f.m.Followup.count(), 0);
  assert.equal(f.sent.length, 0);
});
test("atualização da lista preserva o rascunho do atendimento aberto", async (t) => {
  const { f, w } = await ui(t, { fastPoll: true }),
    l = await f.lead();
  btn(w, "Conversas", w.document.getElementById("sa-nav")).click();
  await wait(() => btn(w, l.nome + " · sem mensagens"));
  btn(w, l.nome + " · sem mensagens").click();
  await wait(() => w.document.querySelector(".content textarea"));
  const draft = w.document.querySelector(".content textarea");
  draft.value = "Rascunho que não pode sumir";
  draft.dispatchEvent(new w.Event("input"));
  await f.s.conversa({
    jid: "5531999990001@s.whatsapp.net",
    nome: "Nova conversa durante atendimento",
  });
  await wait(() =>
    w.document
      .querySelector("[data-sa-conversations]")
      .textContent.includes("Nova conversa durante atendimento"),
  );
  assert.equal(w.document.querySelector(".content textarea"), draft);
  assert.equal(draft.value, "Rascunho que não pode sumir");
  assert.equal(f.sent.length, 0);
});

test("seleção da página acompanha a lista atualizada e importa exatamente os 100 marcados", async (t) => {
  const { f, w } = await ui(t);
  await f.m.Conversation.bulkCreate(
    Array.from({ length: 100 }, (_, i) => ({
      id: "selecao-" + String(i).padStart(3, "0"),
      jid: String(5531980000000 + i) + "@s.whatsapp.net",
      nome: "Conversa " + i,
      dados: {},
    })),
  );
  btn(w, "Conversas", w.document.getElementById("sa-nav")).click();
  const checks = () => [
    ...w.document.querySelectorAll("[data-sa-conversations] input"),
  ];
  await wait(() => checks().length === 100);
  btn(w, "Selecionar página").click();
  assert.equal(checks().filter((c) => c.checked).length, 100);
  const nova = await f.s.conversa({
    jid: "5531980000100@s.whatsapp.net",
    nome: "Conversa recém-chegada",
  });
  await nova.update({ ultimaMensagem: new Date("2026-12-28T15:00:00Z") });
  btn(w, "Atualizar lista").click();
  await wait(() => btn(w, "Conversa recém-chegada · sem mensagens"));
  assert.equal(checks().filter((c) => c.checked).length, 99);
  assert.match(
    w.document.querySelector("[data-sa-selection-count]").textContent,
    /^99 de 100/,
  );
  btn(w, "Selecionar página").click();
  assert.match(
    w.document.querySelector("[data-sa-selection-count]").textContent,
    /^100 de 100/,
  );
  let payload;
  const nativeFetch = w.fetch;
  w.fetch = (u, o) => {
    if (String(u).endsWith("/conversas/importar")) payload = JSON.parse(o.body);
    return nativeFetch(u, o);
  };
  btn(w, "Importar selecionadas para Leads").click();
  await wait(() => payload);
  assert.equal(payload.ids.length, 100);
  assert.equal(payload.ids.includes("selecao-099"), false);
  await wait(() =>
    w.document
      .getElementById("sa-status")
      .textContent.includes("100 leads criados"),
  );
  assert.equal(await f.m.Lead.count(), 100);
  assert.equal((await f.m.Conversation.findByPk("selecao-099")).leadId, null);
  assert.equal(await f.m.Followup.count(), 0);
  assert.equal(f.sent.length, 0);
});

test("atualização remove a marcação de uma conversa já importada e limpar zera o contador", async (t) => {
  const { f, w } = await ui(t);
  const c = await f.s.conversa({
    jid: "5531980000100@s.whatsapp.net",
    nome: "Importada em outra aba",
  });
  btn(w, "Conversas", w.document.getElementById("sa-nav")).click();
  const checks = () => [
    ...w.document.querySelectorAll("[data-sa-conversations] input"),
  ];
  await wait(() => checks().length === 1);
  checks()[0].click();
  assert.match(
    w.document.querySelector("[data-sa-selection-count]").textContent,
    /^1 de 100/,
  );
  btn(w, "Limpar seleção").click();
  assert.equal(checks()[0].checked, false);
  assert.match(
    w.document.querySelector("[data-sa-selection-count]").textContent,
    /^0 de 100/,
  );
  checks()[0].click();
  await f.s.importarConversa([c.id]);
  btn(w, "Atualizar lista").click();
  await wait(() => checks()[0]?.disabled);
  assert.equal(checks()[0].checked, false);
  assert.match(
    w.document.querySelector("[data-sa-selection-count]").textContent,
    /^0 de 100/,
  );
  let calls = 0;
  const nativeFetch = w.fetch;
  w.fetch = (u, o) => {
    if (String(u).endsWith("/conversas/importar")) calls++;
    return nativeFetch(u, o);
  };
  btn(w, "Importar selecionadas para Leads").click();
  await wait(() =>
    w.document
      .getElementById("sa-status")
      .textContent.includes("Selecione pelo menos uma"),
  );
  assert.equal(calls, 0);
  assert.equal(f.sent.length, 0);
});

test("público de campanha seleciona todos além de 500, limpa e permite ajuste individual sem incluir bloqueados", async (t) => {
  const { f, w } = await ui(t);
  await f.m.Lead.bulkCreate(
    Array.from({ length: 506 }, (_, i) => ({
      id: "publico-" + String(i).padStart(3, "0"),
      telefone: String(5531970000000 + i),
      nome: "Lead " + i,
      autorizacao: i === 501 ? "descadastrado" : "autorizado",
      pausado: i === 502,
      pessoal: i === 503,
      etapa: i === 504 ? "convertido" : i === 505 ? "sem_interesse" : "novo",
    })),
  );
  btn(w, "Campanhas", w.document.getElementById("sa-nav")).click();
  await wait(() => btn(w, "Nova campanha"));
  btn(w, "Nova campanha").click();
  await wait(() => w.document.querySelector("dialog form"));
  const d = w.document.querySelector("dialog");
  const checks = () => [...d.querySelectorAll("[data-sa-audience] input")];
  assert.equal(checks().length, 506);
  assert.equal(checks().filter((c) => c.disabled).length, 5);
  btn(w, "Selecionar todos", d).click();
  assert.equal(checks().filter((c) => c.checked).length, 501);
  assert.match(
    d.querySelector("[data-sa-audience-count]").textContent,
    /^501 leads selecionados/,
  );
  checks()[0].click();
  assert.match(
    d.querySelector("[data-sa-audience-count]").textContent,
    /^500 leads selecionados/,
  );
  btn(w, "Limpar seleção", d).click();
  assert.equal(checks().filter((c) => c.checked).length, 0);
  await wait(() => !btn(w, "Selecionar todos", d).disabled);
  btn(w, "Selecionar todos", d).click();
  await wait(() => !btn(w, "Selecionar todos", d).disabled);
  btn(w, "Selecionar todos", d).click();
  assert.equal(checks().filter((c) => c.checked).length, 501);
  fill(w, "Nome", "Público completo", d);
  d.querySelector("form").dispatchEvent(
    new w.Event("submit", { bubbles: true, cancelable: true }),
  );
  await wait(() => !w.document.querySelector("dialog"));
  const c = await f.m.Campaign.findOne();
  assert.equal(c.dados.publico.length, 501);
  assert.equal(c.estado, "rascunho");
  assert.equal(await f.m.Followup.count(), 0);
  assert.equal(f.sent.length, 0);
});

test("erro de ativação aparece em aviso persistente e a campanha permanece em rascunho", async (t) => {
  const { f, w } = await ui(t),
    l = await f.lead();
  await f.campaign(l);
  await f.s.configurar({ ...(await f.s.config()), pausaGeral: true }, 1);
  btn(w, "Campanhas", w.document.getElementById("sa-nav")).click();
  await wait(() => btn(w, "iniciar"));
  btn(w, "iniciar").click();
  await wait(
    () => !w.document.querySelector("[data-sa-campaign-feedback]").hidden,
  );
  const feedback = w.document.querySelector("[data-sa-campaign-feedback]");
  assert.match(feedback.textContent, /Desative a pausa geral/);
  assert.equal(feedback.getAttribute("role"), "alert");
  w.document.getElementById("sa-status").textContent = "";
  assert.equal(feedback.hidden, false);
  assert.match(feedback.textContent, /Desative a pausa geral/);
  assert.equal((await f.m.Campaign.findOne()).estado, "rascunho");
  assert.equal(await f.m.Followup.count(), 0);
  assert.equal(f.sent.length, 0);
});

test("nova campanha começa com primeira mensagem sem atraso e Enviar agora antecipa a campanha antiga pela interface", async (t) => {
  const { f, w } = await ui(t),
    l = await f.lead();
  f.setNow("2026-12-28T13:00:00Z");
  const c = await f.campaign(l, {
    sequencia: [{ aposHoras: 24, conteudos: [{ texto: "Teste imediato" }] }],
  });
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  btn(w, "Campanhas", w.document.getElementById("sa-nav")).click();
  await wait(() => btn(w, "Enviar agora"));
  btn(w, "Enviar agora").click();
  await wait(() =>
    w.document
      .querySelector("[data-sa-campaign-feedback]")
      ?.textContent.includes("1 primeiras mensagens"),
  );
  assert.equal(
    (await f.m.Followup.findOne()).devido.toISOString(),
    f.now().toISOString(),
  );
  assert.equal(await f.m.Followup.count(), 1);
  assert.equal(f.sent.length, 0);
  btn(w, "Nova campanha").click();
  await wait(() => w.document.querySelector("dialog form"));
  const d = w.document.querySelector("dialog");
  const immediate = [...d.querySelectorAll("label.check")].find((n) =>
    n.textContent.startsWith("Enviar a primeira mensagem ao iniciar"),
  );
  assert.equal(immediate.querySelector("input").checked, true);
  immediate.querySelector("input").click();
  await wait(
    () =>
      [...d.querySelectorAll(".step input[type=number]")][0]?.value === "24",
  );
  immediate.querySelector("input").click();
  await wait(
    () => [...d.querySelectorAll(".step input[type=number]")][0]?.value === "0",
  );
  fill(w, "Nome", "Sem atraso", d);
  btn(w, "Selecionar todos", d).click();
  d.querySelector("form").dispatchEvent(
    new w.Event("submit", { bubbles: true, cancelable: true }),
  );
  await wait(() => !w.document.querySelector("dialog"));
  const nova = await f.m.Campaign.findOne({ where: { nome: "Sem atraso" } });
  assert.equal(nova.dados.sequencia[0].aposHoras, 0);
  assert.equal(nova.estado, "rascunho");
});

const testPNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII=",
  "base64",
);

test("imagem do computador sobe pelo formulário real, preserva texto, salva vínculo e vira imagem com legenda no worker", async (t) => {
  const { f, w, previewUrls } = await ui(t),
    l = await f.lead();
  f.setNow("2026-12-28T13:00:00Z");
  btn(w, "Campanhas", w.document.getElementById("sa-nav")).click();
  await wait(() => btn(w, "Nova campanha"));
  btn(w, "Nova campanha").click();
  await wait(() => w.document.querySelector("dialog form"));
  const d = w.document.querySelector("dialog"),
    content = d.querySelector(".content");
  fill(w, "Nome", "Imagem e legenda", d);
  fill(w, "Texto ou link", "Olá, {{nome}}! Veja nossa novidade.", content);
  btn(w, "Selecionar todos", d).click();
  const input = content.querySelector("[data-sa-image-file]");
  let opened = 0;
  input.click = () => {
    opened++;
  };
  btn(w, "Escolher imagem do computador", content).click();
  assert.equal(opened, 1);
  Object.defineProperty(input, "files", {
    configurable: true,
    value: [new File([testPNG], "campanha.png", { type: "image/png" })],
  });
  input.dispatchEvent(new w.Event("change"));
  assert.equal(d.querySelector('button[type="submit"]').disabled, true);
  await wait(() =>
    content
      .querySelector("[data-sa-upload-feedback]")
      .textContent.includes("Imagem anexada"),
  );
  await wait(() => content.querySelector("[data-sa-content-preview] img"));
  assert.equal(
    content.querySelector("textarea").value,
    "Olá, {{nome}}! Veja nossa novidade.",
  );
  assert.equal(previewUrls.size, 1);
  const med = await f.m.Media.findOne();
  assert.equal(med.nome, "campanha.png");
  assert.equal(med.tipo, "image/png");
  assert.ok(med.chave.startsWith("sales-ai/privado/"));
  assert.equal(content.querySelector("select").value, med.id);
  d.querySelector("form").dispatchEvent(
    new w.Event("submit", { bubbles: true, cancelable: true }),
  );
  await wait(() => !w.document.querySelector("dialog"));
  assert.equal(previewUrls.size, 0);
  const c = await f.m.Campaign.findOne();
  assert.equal(c.dados.sequencia[0].conteudos[0].mediaId, med.id);
  assert.equal(f.sent.length, 0);
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  await f.s.tick();
  assert.equal(f.sent.length, 1);
  assert.deepEqual(f.sent[0].body.image, testPNG);
  assert.equal(f.sent[0].body.caption, "Olá, Lead Teste! Veja nossa novidade.");
});

test("arquivo inválido ou grande mantém o texto e o anexo anterior; remover anexo não apaga o arquivo da biblioteca", async (t) => {
  const { f, w } = await ui(t);
  const med = await f.s.midias.salvar(testPNG, "anterior.png", "Campanhas");
  const l = await f.lead(),
    c = await f.campaign(l, {
      sequencia: [
        {
          aposHoras: 0,
          conteudos: [{ texto: "Texto preservado", mediaId: med.id }],
        },
      ],
    });
  btn(w, "Campanhas", w.document.getElementById("sa-nav")).click();
  await wait(() => btn(w, "Editar"));
  btn(w, "Editar").click();
  await wait(() => w.document.querySelector("dialog form"));
  const d = w.document.querySelector("dialog"),
    content = d.querySelector(".content"),
    input = content.querySelector("[data-sa-image-file]");
  await wait(() => content.querySelector("[data-sa-content-preview] img"));
  for (const [file, error] of [
    [
      new File(["script"], "arquivo.svg", { type: "image/svg+xml" }),
      /JPG, PNG ou WebP/,
    ],
    [
      new File([Buffer.alloc(9 * 1048576)], "grande.png", {
        type: "image/png",
      }),
      /até 8 MB/,
    ],
    [
      new File(["conteúdo falso"], "falsa.png", { type: "image/png" }),
      /Use JPG/,
    ],
  ]) {
    Object.defineProperty(input, "files", {
      configurable: true,
      value: [file],
    });
    input.dispatchEvent(new w.Event("change"));
    await wait(() =>
      error.test(
        content.querySelector("[data-sa-upload-feedback]").textContent,
      ),
    );
    assert.equal(content.querySelector("textarea").value, "Texto preservado");
    assert.equal(content.querySelector("select").value, med.id);
    assert.equal(d.querySelector('button[type="submit"]').disabled, false);
  }
  btn(w, "Remover anexo", content).click();
  assert.equal(content.querySelector("select").value, "");
  assert.equal(content.querySelector("[data-sa-content-preview] img"), null);
  d.querySelector("form").dispatchEvent(
    new w.Event("submit", { bubbles: true, cancelable: true }),
  );
  await wait(() => !w.document.querySelector("dialog"));
  assert.equal(
    (await f.m.Campaign.findByPk(c.id)).dados.sequencia[0].conteudos[0].mediaId,
    null,
  );
  assert.equal(await f.m.Media.count(), 1);
  assert.equal(f.sent.length, 0);
});

test("upload em andamento bloqueia salvar por teclado e permite concluir após o retorno", async (t) => {
  const { f, w } = await ui(t);
  btn(w, "Campanhas", w.document.getElementById("sa-nav")).click();
  await wait(() => btn(w, "Nova campanha"));
  btn(w, "Nova campanha").click();
  await wait(() => w.document.querySelector("dialog form"));
  const d = w.document.querySelector("dialog"),
    input = d.querySelector("[data-sa-image-file]");
  fill(w, "Nome", "Esperar upload", d);
  const native = w.fetch;
  let release,
    started = false;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  w.fetch = async (u, o) => {
    if (String(u).endsWith("/midias") && o.method === "POST") {
      started = true;
      await pending;
    }
    return native(u, o);
  };
  Object.defineProperty(input, "files", {
    configurable: true,
    value: [new File([testPNG], "espera.png", { type: "image/png" })],
  });
  input.dispatchEvent(new w.Event("change"));
  await wait(() => started);
  assert.equal(btn(w, "Adicionar etapa", d).disabled, true);
  d.querySelector("form").dispatchEvent(
    new w.Event("submit", { bubbles: true, cancelable: true }),
  );
  await wait(() =>
    [...d.querySelectorAll('[role="alert"]')].some((n) =>
      n.textContent.includes("Aguarde o envio"),
    ),
  );
  assert.equal(await f.m.Campaign.count(), 0);
  release();
  await wait(() =>
    d
      .querySelector("[data-sa-upload-feedback]")
      .textContent.includes("Imagem anexada"),
  );
  assert.equal(d.querySelector('button[type="submit"]').disabled, false);
  assert.equal(btn(w, "Adicionar etapa", d).disabled, false);
  assert.equal(f.sent.length, 0);
});

test("intervalo de disparos aparece na criação, valida mínimo e persiste na edição/reabertura da campanha", async (t) => {
  const { f, w } = await ui(t);
  btn(w, "Campanhas", w.document.getElementById("sa-nav")).click();
  await wait(() => btn(w, "Nova campanha"));
  btn(w, "Nova campanha").click();
  await wait(() => w.document.querySelector("dialog form"));
  let d = w.document.querySelector("dialog"),
    input = d.querySelector("[data-sa-campaign-interval]");
  assert.ok(input);
  assert.equal(input.type, "number");
  assert.equal(input.min, "1");
  assert.equal(input.step, "1");
  assert.equal(input.value, "60");
  fill(w, "Nome", "Campanha intervalo visual", d);
  fill(w, "Intervalo entre disparos (segundos)", "0", d);
  assert.equal(input.validity.rangeUnderflow, true);
  d.querySelector("form").dispatchEvent(
    new w.Event("submit", { bubbles: true, cancelable: true }),
  );
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(await f.m.Campaign.count(), 0);
  fill(w, "Intervalo entre disparos (segundos)", "5", d);
  d.querySelector("form").dispatchEvent(
    new w.Event("submit", { bubbles: true, cancelable: true }),
  );
  await wait(() => !w.document.querySelector("dialog"));
  const row = await f.m.Campaign.findOne();
  assert.equal(row.dados.intervaloEnvioSegundos, 5);
  assert.equal(f.sent.length, 0);
  await wait(() => btn(w, "Editar"));
  btn(w, "Editar").click();
  await wait(() => w.document.querySelector("dialog form"));
  d = w.document.querySelector("dialog");
  assert.equal(d.querySelector("[data-sa-campaign-interval]").value, "5");
  fill(w, "Intervalo entre disparos (segundos)", "120", d);
  d.querySelector("form").dispatchEvent(
    new w.Event("submit", { bubbles: true, cancelable: true }),
  );
  await wait(() => !w.document.querySelector("dialog"));
  await row.reload();
  assert.equal(row.dados.intervaloEnvioSegundos, 120);
  await wait(() => btn(w, "Editar"));
  btn(w, "Editar").click();
  await wait(() => w.document.querySelector("dialog form"));
  assert.equal(
    w.document.querySelector("[data-sa-campaign-interval]").value,
    "120",
  );
  assert.equal(f.sent.length, 0);
});

test("importados ficam disponíveis na tela e entram na campanha sem campo de autorização individual", async (t) => {
  const { f, w } = await ui(t);
  await f.s.importar({
    linhas: [
      ["Pet A", "31988883331"],
      ["Pet B", "31988883332"],
    ],
    mapa: { nome: 0, telefone: 1 },
    confirmar: true,
    admin: 1,
  });
  btn(w, "Leads", w.document.getElementById("sa-nav")).click();
  await wait(() =>
    w.document.querySelector("table")?.textContent.includes("Pet A"),
  );
  assert.ok(
    [...w.document.querySelectorAll("th")].some(
      (n) => n.textContent === "Disponibilidade",
    ),
  );
  assert.ok(
    ![...w.document.querySelectorAll("th")].some(
      (n) => n.textContent === "Autorização",
    ),
  );
  assert.doesNotMatch(
    w.document.querySelector("table").textContent,
    /pendente/,
  );
  assert.match(w.document.querySelector("table").textContent, /Disponível/);
  btn(w, "Editar").click();
  await wait(() => w.document.querySelector("dialog form"));
  let d = w.document.querySelector("dialog");
  assert.ok(
    ![...d.querySelectorAll("label.field span")].some(
      (n) => n.textContent === "Autorização comercial",
    ),
  );
  btn(w, "Fechar", d).click();
  btn(w, "Campanhas", w.document.getElementById("sa-nav")).click();
  await wait(() => btn(w, "Nova campanha"));
  btn(w, "Nova campanha").click();
  await wait(() => w.document.querySelector("dialog form"));
  d = w.document.querySelector("dialog");
  const choices = [...d.querySelectorAll("[data-sa-audience] input")];
  assert.equal(choices.length, 2);
  assert.ok(choices.every((n) => !n.disabled));
  btn(w, "Selecionar todos", d).click();
  fill(w, "Nome", "Campanha importada sem autorização individual", d);
  fill(w, "Intervalo entre disparos (segundos)", "1", d);
  d.querySelector("form").dispatchEvent(
    new w.Event("submit", { bubbles: true, cancelable: true }),
  );
  await wait(() => !w.document.querySelector("dialog"));
  await wait(() => btn(w, "iniciar"));
  btn(w, "iniciar").click();
  await wait(() =>
    w.document
      .querySelector("[data-sa-campaign-feedback]")
      ?.textContent.includes("Campanha ativa"),
  );
  assert.equal(await f.m.Enrollment.count(), 2);
  assert.equal(f.sent.length, 0);
  await f.s.tick();
  assert.equal(f.sent.length, 1);
});

test("retirar autorização manual não remove a opção de respeitar um descadastro solicitado", async (t) => {
  const { f, w } = await ui(t);
  btn(w, "Leads", w.document.getElementById("sa-nav")).click();
  await wait(() => btn(w, "Novo lead"));
  btn(w, "Novo lead").click();
  await wait(() => w.document.querySelector("dialog form"));
  let d = w.document.querySelector("dialog");
  fill(w, "Responsável", "Contato que pediu descadastro", d);
  fill(w, "Telefone com DDD", "31988884444", d);
  const stop = [...d.querySelectorAll("label.check")].find((n) =>
    n.textContent.includes("Não enviar mensagens"),
  );
  assert.ok(stop);
  assert.equal(stop.querySelector("input").checked, false);
  stop.querySelector("input").click();
  d.querySelector("form").dispatchEvent(
    new w.Event("submit", { bubbles: true, cancelable: true }),
  );
  await wait(() => !w.document.querySelector("dialog"));
  const l = await f.m.Lead.findOne();
  assert.equal(l.autorizacao, "descadastrado");
  assert.equal(l.pausado, true);
  await wait(() => btn(w, "Editar"));
  btn(w, "Editar").click();
  await wait(() => w.document.querySelector("dialog form"));
  d = w.document.querySelector("dialog");
  const checked = [...d.querySelectorAll("label.check")]
    .find((n) => n.textContent.includes("Não enviar mensagens"))
    .querySelector("input");
  assert.equal(checked.checked, true);
  assert.equal(checked.disabled, true);
  assert.ok(btn(w, "Registrar nova autorização expressa", d));
  assert.equal(f.sent.length, 0);
});

test("painel e relatório distinguem submissão, confirmação e erro do WhatsApp", async (t) => {
  const { f, w } = await ui(t);
  const l = await f.lead(),
    c = await f.campaign(l, {
      sequencia: [{ aposHoras: 0, conteudos: [{ texto: "Teste" }] }],
      intervaloEnvioSegundos: 1,
    });
  await f.s.estadoCampanha(c.id, "iniciar", true, 1);
  await f.s.tick();
  btn(w, "Atualizar").click();
  await wait(() => w.document.querySelectorAll(".metric").length > 10);
  const metric = (label) =>
    [...w.document.querySelectorAll(".metric")]
      .find((x) => x.querySelector("small")?.textContent === label)
      ?.querySelector("strong").textContent;
  await wait(() => metric("Aguardando confirmação do WhatsApp") === "1");
  assert.equal(metric("Aceitos pelo WhatsApp"), "0");
  const msg = await f.m.Message.findOne({ where: { direcao: "saida" } });
  await f.wa.callbacks.onStatus(
    {
      remoteJid: l.telefone + "@s.whatsapp.net",
      id: msg.chave.split(":").at(-1),
      fromMe: true,
    },
    { status: 0, codigo: "479" },
  );
  btn(w, "Relatórios").click();
  await wait(
    () =>
      w.document.querySelector("h1")?.textContent === "Relatórios" &&
      w.document.body.textContent.includes("479"),
  );
  assert.ok(w.document.body.textContent.includes("Sem confirmação"));
  assert.ok(w.document.body.textContent.includes("Aceitas pelo WhatsApp"));
  assert.equal(f.sent.length, 1);
});
