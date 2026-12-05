const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm"),
  path = require("node:path");
function fila({
  valida = true,
  revogarAoEnviar = false,
  conectado = true,
  contexto = { pacoteSaida: "job-1" },
} = {}) {
  const calls = [],
    logs = [],
    mod = { exports: {} },
    envio = {
      id: 55,
      empresaId: 2,
      telefoneDestino: "31999990002",
      conteudoFinal: "Relatório",
      imagemPath: "/uploads/pacotes-relatorios/teste.pdf",
      contexto,
      tentativas: 0,
      async update(v) {
        Object.assign(this, v);
      },
    },
    service = {
      isConectado: () => conectado,
      async enviarMensagem(...args) {
        calls.push(args);
        if (revogarAoEnviar) valida = false;
        try {
          await args[4]?.autorizar?.();
          return { sucesso: true };
        } catch {
          return { sucesso: false };
        }
      },
    };
  const source =
    fs.readFileSync(
      path.join(__dirname, "../../backend/services/whatsappQueue.js"),
      "utf8",
    ) + "\nmodule.exports.teste=processarEnvio;";
  const req = (id) =>
    id === "./marketingPolitica"
      ? require("../../backend/services/marketingPolitica")
      : id === "../models"
        ? {}
        : id === "./whatsappService"
          ? service
          : id === "../planosPacotes"
            ? { validarEnvio: async () => valida }
            : id === "node-cron"
              ? {}
              : require(id);
  vm.runInNewContext(source, {
    module: mod,
    exports: mod.exports,
    require: req,
    console: { log() {}, warn() {}, error() {} },
    setTimeout,
    clearTimeout,
    setImmediate,
    Date,
    process,
  });
  return {
    calls,
    logs,
    envio,
    run: () => mod.exports.teste(envio, { create: async (x) => logs.push(x) }),
  };
}
test("fila envia PDF pela conexão existente com ID estável e segunda checagem; demais mensagens mantêm quatro argumentos", async () => {
  const f = fila();
  await f.run();
  assert.equal(f.envio.status, "enviado");
  assert.equal(f.calls[0].length, 5);
  assert.equal(f.calls[0][3], f.envio.imagemPath);
  assert.match(f.calls[0][4].mensagemId, /^PP[A-F0-9]{24}$/);
  const legado = fila({ contexto: { clienteId: 8 } });
  await legado.run();
  assert.equal(legado.calls[0].length, 4);
  assert.equal(legado.envio.status, "enviado");
  const invalido = fila({ contexto: "json inválido" });
  await invalido.run();
  assert.equal(invalido.calls[0].length, 4);
});
test("plano invalidado ou revogado durante preparação não é enviado; WhatsApp desconectado preserva pendência", async () => {
  const off = fila({ valida: false });
  await off.run();
  assert.equal(off.calls.length, 0);
  assert.equal(off.envio.status, "cancelado");
  const corrida = fila({ revogarAoEnviar: true });
  await corrida.run();
  assert.equal(corrida.envio.status, "cancelado");
  const descon = fila({ conectado: false });
  await descon.run();
  assert.equal(descon.calls.length, 0);
  assert.equal(descon.envio.tentativas, 0);
});
