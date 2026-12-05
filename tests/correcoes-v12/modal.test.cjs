"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm"),
  { JSDOM } = require("jsdom");
const src = fs.readFileSync("frontend/marketing.js", "utf8"),
  bloco = src.slice(
    src.indexOf("let revisaoWhatsapp ="),
    src.indexOf("async function carregarMensagens()"),
  );
function lab({ semAviso = false, semModal = false, erro = false } = {}) {
  const dom = new JSDOM(
    semModal
      ? "<body></body>"
      : `<body><div id="wppStatusIcon"></div><div id="wppNumeroExibido"></div><div id="wppStatusLabel"></div><div id="modalQRCode"><div class="modal-content">${semAviso ? "" : '<p id="wppErroConexao"></p>'}<div id="qrStatusDesconectado"></div><div id="qrStatusAguardando"><p></p></div><div id="qrStatusConectado"></div><div id="qrImageContainer"><img id="qrCodeImg"></div><p id="qrNumeroConectado"></p><button id="btnIniciarConexao"></button><div id="qrBtnDesconectar"></div></div></div></body>`,
  );
  const calls = [],
    timers = [],
    context = {
      API: "/api/marketing",
      document: dom.window.document,
      _sseSource: null,
      EventSource: class {
        close() {}
      },
      console,
      setInterval: (fn) => {
        timers.push(fn);
        return timers.length;
      },
      clearInterval: () => {},
      confirmar: async () => true,
      fecharModal: () => {},
      fetch: async (url, o) => {
        calls.push([url, o]);
        if (url.endsWith("/conectar"))
          return {
            ok: !erro,
            json: async () =>
              erro
                ? { erro: "Serviço temporariamente indisponível" }
                : { sucesso: true },
          };
        return {
          ok: true,
          json: async () => ({
            status: "aguardando_qr",
            qrBase64: "data:image/png;base64,dGVzdGU=",
          }),
        };
      },
    };
  vm.createContext(context);
  vm.runInContext(bloco, context);
  return { dom, context, calls, timers };
}
test("iniciar conexão com HTML antigo sem wppErroConexao não lança e chama conectar uma única vez", async () => {
  const f = lab({ semAviso: true });
  await Promise.all([
    f.context.iniciarConexaoWhatsapp(),
    f.context.iniciarConexaoWhatsapp(),
  ]);
  assert.equal(f.calls.filter(([url]) => url.endsWith("/conectar")).length, 1);
  assert.equal(
    f.calls.some(([url]) => url.endsWith("/resetar")),
    false,
  );
  assert.ok(f.dom.window.document.getElementById("wppErroConexao"));
  assert.equal(
    f.dom.window.document.getElementById("qrImageContainer").style.display,
    "block",
  );
  assert.equal(
    f.dom.window.document.getElementById("btnIniciarConexao").disabled,
    true,
  );
  assert.equal(
    f.dom.window.document.getElementById("wppErroConexao").textContent,
    "",
  );
});
test("elementos opcionais ausentes não quebram status nem deixam rejeição não tratada", async () => {
  const f = lab({ semModal: true });
  assert.doesNotThrow(() =>
    f.context.exibirWhatsapp({ status: "inicializando" }),
  );
  assert.doesNotThrow(() => f.context.avisarWhatsApp("Mensagem"));
  await f.context.iniciarConexaoWhatsapp();
});
test("falha HTTP fica visível e libera o botão, sem apagar a sessão", async () => {
  const f = lab({ semAviso: true, erro: true });
  await f.context.iniciarConexaoWhatsapp();
  assert.match(
    f.dom.window.document.getElementById("wppErroConexao").textContent,
    /temporariamente/,
  );
  assert.equal(
    f.dom.window.document.getElementById("btnIniciarConexao").disabled,
    false,
  );
  assert.equal(f.calls.length, 1);
  assert.ok(f.calls[0][0].endsWith("/conectar"));
});
test("reconexão automática mostra estado correto e não inicia outra conexão ou pede outro QR", () => {
  const f = lab();
  f.context.tratarEventoSSE({
    evento: "status",
    status: "inicializando",
    reconectando: true,
  });
  assert.match(
    f.dom.window.document.querySelector("#qrStatusAguardando p").textContent,
    /sessão salva/,
  );
  assert.equal(f.calls.length, 0);
  f.context.tratarEventoSSE({
    evento: "conectado",
    status: "conectado",
    numero: "5531999990000",
  });
  assert.equal(
    f.dom.window.document.getElementById("qrStatusConectado").style.display,
    "block",
  );
  assert.equal(
    f.dom.window.document.getElementById("qrImageContainer").style.display,
    "none",
  );
  assert.equal(
    f.dom.window.document.getElementById("wppStatusLabel").textContent,
    "Conectado",
  );
});
test("HTML entregue contém o aviso e troca a versão do script para impedir cache antigo", () => {
  const html = fs.readFileSync("frontend/marketing.html", "utf8");
  assert.equal((html.match(/id="wppErroConexao"/g) || []).length, 1);
  assert.match(html, /marketing\.js\?v=20261205-whatsapp12/);
});
