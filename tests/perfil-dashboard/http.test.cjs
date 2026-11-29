const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { fixture } = require("../multiempresa/fixture.cjs");
test("usuário comum lê o próprio perfil, sem senha e sem gerenciar usuários", async (t) => {
  const f = await fixture(t);
  await f.ERP.Usuario.update({ grupoUsuario: "Usuario" }, { where: { id: 1 } });
  let r = await f.api(1, "/api/usuarios/1");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.id, 1);
  assert.ok(!r.body.senha);
  assert.deepEqual(r.body.empresas, [1]);
  assert.equal((await f.api(1, "/api/usuarios/2")).status, 403);
  assert.equal((await f.api(1, "/api/usuarios")).status, 403);
  assert.equal(
    (await f.api(1, "/api/usuarios/2", "PUT", { nome: "invadido" })).status,
    403,
  );
  assert.equal((await f.api(1, "/api/usuarios/me")).body.empresaId, 1);
});
async function conectar(f, emp) {
  const ac = new AbortController();
  const res = await fetch(f.origin + "/api/usuarios/preferencias/eventos", {
    headers: { Authorization: "Bearer " + f.tokens[emp] },
    signal: ac.signal,
  });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/event-stream/);
  const reader = res.body.getReader();
  let buffer = "";
  async function proximo() {
    while (!buffer.includes("\n\n")) {
      const chunk = await reader.read();
      if (chunk.done) throw Error("Stream encerrado");
      buffer += new TextDecoder().decode(chunk.value);
    }
    const i = buffer.indexOf("\n\n"),
      frame = buffer.slice(0, i);
    buffer = buffer.slice(i + 2);
    const line = frame.split("\n").find((x) => x.startsWith("data: "));
    return JSON.parse(line.slice(6));
  }
  return { proximo, fechar: () => ac.abort() };
}
test("eventos de preferências existem, exigem autenticação e entregam somente dados do usuário", async (t) => {
  const f = await fixture(t);
  assert.equal(
    (await f.api(null, "/api/usuarios/preferencias/eventos")).status,
    401,
  );
  for (const id of [1, 2, 3])
    await f.ERP.Usuario.update(
      { preferencias: { etiqueta: "usuário-" + id } },
      { where: { id } },
    );
  const a = await conectar(f, 1),
    b = await conectar(f, 2);
  t.after(() => {
    a.fechar();
    b.fechar();
  });
  assert.equal((await a.proximo()).etiqueta, "usuário-1");
  assert.equal((await b.proximo()).etiqueta, "usuário-2");
  await f.api(1, "/api/usuarios/preferencias", "PUT", {
    etiqueta: "mudança-A",
  });
  assert.equal((await a.proximo()).etiqueta, "mudança-A");
  assert.equal(
    (await f.api(2, "/api/usuarios/preferencias")).body.etiqueta,
    "usuário-2",
  );
  assert.equal(
    (await f.api(3, "/api/usuarios/preferencias")).body.etiqueta,
    "usuário-3",
  );
});
