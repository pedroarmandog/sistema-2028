const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  jwt = require("jsonwebtoken"),
  crypto = require("node:crypto"),
  { fixture } = require("../multiempresa/fixture.cjs");
const hash = (t) => crypto.createHash("sha256").update(t).digest("hex");
async function loginRender(f, body) {
  return new Promise((resolve, reject) => {
    const req = require("node:http").request(
      new URL("/api/usuarios/login", f.origin),
      {
        method: "POST",
        headers: {
          Host: "pethub-api-wdna.onrender.com",
          "X-Forwarded-Proto": "https",
          "Content-Type": "application/json",
        },
      },
      (res) => {
        let txt = "";
        res.on("data", (b) => (txt += b));
        res.on("end", () =>
          resolve({
            status: res.statusCode,
            body: JSON.parse(txt),
            headers: new Headers(
              Object.entries(res.headers).flatMap(([k, v]) =>
                Array.isArray(v) ? v.map((x) => [k, x]) : [[k, v]],
              ),
            ),
          }),
        );
      },
    );
    req.on("error", reject);
    req.end(JSON.stringify(body));
  });
}
test("login Render: cookie host-only Secure, JWT de empresa, recarga e três empresas com sessões independentes", async (t) => {
  const f = await fixture(t, { sessoesReais: true });
  const tokens = [];
  for (const emp of [1, 2, 3]) {
    let r = await loginRender(f, {
      usuario: "gestor" + emp,
      senha: "senha-teste-" + emp,
      device_id: "dispositivo-" + emp,
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const cookie = r.headers.get("set-cookie");
    assert.ok(cookie.includes("HttpOnly"));
    assert.ok(cookie.includes("Secure"));
    assert.ok(!cookie.includes("Domain="));
    tokens.push(r.body.token);
    const d = jwt.verify(r.body.token, f.secret);
    assert.equal(d.empresaId, emp);
    assert.ok(d.jti);
    for (const p of [
      "/api/usuarios/me",
      "/api/itens",
      "/api/clientes",
      "/api/pets",
      "/api/movimentos-caixa",
    ]) {
      r = await f.api(null, p, "GET", null, {
        Authorization: "Bearer " + tokens.at(-1),
      });
      assert.equal(r.status, 200, p + JSON.stringify(r.body));
    }
    assert.equal(
      (
        await f.api(null, "/api/usuarios/me", "GET", null, {
          Cookie: "pethub_token=" + tokens.at(-1),
        })
      ).body.empresaId,
      emp,
    );
  }
  const r = await f.api(
    null,
    "/api/usuarios/logout",
    "POST",
    { device_id: "dispositivo-2" },
    { Authorization: "Bearer " + tokens[0] },
  );
  assert.equal(r.status, 200);
  assert.equal(
    (
      await f.api(null, "/api/itens", "GET", null, {
        Authorization: "Bearer " + tokens[0],
      })
    ).status,
    401,
  );
  for (const token of tokens.slice(1))
    assert.equal(
      (
        await f.api(null, "/api/itens", "GET", null, {
          Authorization: "Bearer " + token,
        })
      ).status,
      200,
    );
});
test("falha do banco não vira 401, não autoriza dados e recupera com o mesmo JWT", async (t) => {
  const f = await fixture(t);
  const before = f.ERP.Usuario.findByPk;
  f.ERP.Usuario.findByPk = async () => {
    throw Object.assign(Error("conexão indisponível"), {
      name: "SequelizeConnectionError",
    });
  };
  let r = await f.api(1, "/api/itens");
  assert.equal(r.status, 503);
  assert.equal(r.body.sessionInvalid, false);
  assert.equal(r.body.retryable, true);
  assert.equal(r.headers.get("set-cookie"), null);
  f.ERP.Usuario.findByPk = before;
  r = await f.api(1, "/api/itens");
  assert.equal(r.status, 200);
  assert.ok(r.body.every((x) => x.empresa_id === 1));
});
test("cache de usuário não pula revogação; indisponibilidade da sessão retorna 503 sem invalidar token", async (t) => {
  const f = await fixture(t);
  assert.equal((await f.api(1, "/api/itens")).status, 200);
  const method = f.ERP.SessaoAtiva.findOne;
  f.ERP.SessaoAtiva.findOne = async () => {
    throw Error("Timeout ao ler sessão");
  };
  assert.equal((await f.api(1, "/api/itens")).status, 503);
  assert.equal((await f.api(1, "/api/usuarios/sessao-ativa")).status, 503);
  f.ERP.SessaoAtiva.findOne = method;
  await f.ERP.SessaoAtiva.create({
    usuario_id: 1,
    empresa_id: 99,
    token_hash: hash(f.tokens[1]),
    ativo: false,
  });
  const r = await f.api(1, "/api/itens");
  assert.equal(r.status, 401);
  assert.equal(r.body.encerrado, true);
  assert.equal(
    (await f.api(1, "/api/usuarios/sessao-ativa")).body.motivo,
    "sessao_encerrada",
  );
});
test("token expirado, assinatura falsa e vínculo trocado permanecem bloqueados", async (t) => {
  const f = await fixture(t);
  for (const token of [
    jwt.sign({ id: 1, empresaId: 1, exp: 1 }, f.secret),
    jwt.sign({ id: 1, empresaId: 2 }, f.secret),
    jwt.sign({ id: 1, empresaId: 1 }, "assinatura-errada"),
  ]) {
    const r = await f.api(null, "/api/itens", "GET", null, {
      Authorization: "Bearer " + token,
    });
    assert.equal(r.status, 401);
    assert.equal(r.body.sessionInvalid, true);
  }
  const r = await f.api(null, "/api/itens", "GET", null, {
    Authorization:
      "Bearer " + jwt.sign({ id: 1, empresaId: 1, exp: 1 }, f.secret),
  });
  assert.equal(r.body.expirado, true);
});
test("logout rejeita JWT forjado e não aceita device_id como autoridade", async (t) => {
  const f = await fixture(t);
  await f.ERP.SessaoAtiva.create({
    usuario_id: 2,
    empresa_id: 2,
    token_hash: hash(f.tokens[2]),
    ativo: true,
    device_id: "alvo",
  });
  let r = await f.api(
    null,
    "/api/usuarios/logout",
    "POST",
    { device_id: "alvo" },
    { Authorization: "Bearer " + jwt.sign({ id: 2 }, "falso") },
  );
  assert.equal(r.status, 401);
  assert.equal(
    (await f.ERP.SessaoAtiva.findOne({ where: { usuario_id: 2 } })).ativo,
    true,
  );
  r = await f.api(1, "/api/usuarios/logout", "POST", { device_id: "alvo" });
  assert.equal(r.status, 200);
  assert.equal(
    (await f.ERP.SessaoAtiva.findOne({ where: { usuario_id: 2 } })).ativo,
    true,
  );
});
test("JWT novo é único por login mesmo dentro do mesmo segundo", async (t) => {
  const f = await fixture(t),
    a = f.load("backend/middleware/authUser.js");
  const u = { id: 1, empresas: "[1]", grupoUsuario: "Usuario" };
  assert.notEqual(a.gerarTokenUsuario(u), a.gerarTokenUsuario(u));
});
test("mesmo usuário e IP não mesclam sessões: limite da empresa, revogação só das mais antigas", async (t) => {
  const f = await fixture(t, { sessoesReais: true }),
    a = f.load("backend/controllers/acessosController.js");
  const one = await a.registrarSessao(
    1,
    1,
    "one",
    "127.0.0.1",
    "desktop",
    "desktop",
  );
  const two = await a.registrarSessao(
    1,
    1,
    "two",
    "127.0.0.1",
    "mobile",
    "mobile",
  );
  assert.equal((await one.reload()).ativo, true);
  assert.equal((await two.reload()).ativo, true);
  await f.ERP.EmpresaPainel.update({ limite_acessos: 2 }, { where: { id: 1 } });
  const three = await a.registrarSessao(
    1,
    1,
    "three",
    "127.0.0.1",
    "outro",
    "outro",
  );
  assert.equal((await one.reload()).ativo, false);
  assert.equal((await two.reload()).ativo, true);
  assert.equal((await three.reload()).ativo, true);
});
test("requisições concorrentes compartilham validação de usuário e preservam escopo", async (t) => {
  const f = await fixture(t);
  const orig = f.ERP.Usuario.findByPk;
  let chamadas = 0;
  f.ERP.Usuario.findByPk = async (...args) => {
    chamadas++;
    await new Promise((r) => setTimeout(r, 30));
    return orig.apply(f.ERP.Usuario, args);
  };
  const rs = await Promise.all(
    Array.from({ length: 12 }, () => f.api(1, "/api/itens")),
  );
  assert.ok(
    rs.every(
      (r) => r.status === 200 && r.body.every((p) => p.empresa_id === 1),
    ),
  );
  assert.equal(chamadas, 1);
});
test("sessão mantida por semanas usa atividade real; sessão rastreada removida não vira sessão legada", async (t) => {
  const f = await fixture(t),
    a = f.load("backend/middleware/authUser.js");
  const old = jwt.sign(
    {
      id: 1,
      empresaId: 1,
      iat: Math.floor(Date.now() / 1000) - 21 * 86400,
      exp: Math.floor(Date.now() / 1000) + 9 * 86400,
    },
    f.secret,
  );
  assert.equal(
    (
      await f.api(null, "/api/itens", "GET", null, {
        Authorization: "Bearer " + old,
      })
    ).status,
    200,
  );
  const fresh = a.gerarTokenUsuario({
    id: 1,
    empresaId: 1,
    sessionTracked: true,
  });
  assert.equal(
    (
      await f.api(null, "/api/itens", "GET", null, {
        Authorization: "Bearer " + fresh,
      })
    ).status,
    401,
  );
});
test("empresa homônima não herda bloqueio de outro CNPJ; bloqueio próprio segue obrigatório", async (t) => {
  const f = await fixture(t);
  await f.ERP.EmpresaPainel.create({
    id: 11,
    nome_fantasia: "Empresa 1",
    cnpj: "22222222222222",
    status: "BLOQUEADO",
    data_vencimento: "2099-12-31",
  });
  assert.equal((await f.api(1, "/api/itens")).status, 200);
  assert.equal((await f.api(2, "/api/itens")).status, 403);
});
test("E-commerce indisponível não intercepta login ou verificação de identidade no host ERP", async (t) => {
  const f = await fixture(t),
    express = require("express"),
    app = express();
  app.use(express.json());
  app.use(require("cookie-parser")());
  const a = f.load("backend/middleware/authUser.js"),
    m = f.load("backend/ecommerce/index.js").instalar(app, {
      ERP: f.ERP,
      authUser: a.authUser,
      authAdmin: (req, res) => res.sendStatus(401),
    });
  m.m.Dominio.findOne = async () => {
    throw Error("Domínios indisponíveis");
  };
  m.m.Loja.findOne = async () => {
    throw Error("Loja indisponível");
  };
  app.use("/api/usuarios", f.load("backend/routes/usuarioRoutes.js"));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  t.after(
    () =>
      new Promise((r) => {
        server.closeAllConnections();
        server.close(r);
      }),
  );
  const base = "http://127.0.0.1:" + server.address().port;
  let r = await fetch(base + "/api/usuarios/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ usuario: "gestor1", senha: "senha-teste-1" }),
  });
  assert.equal(r.status, 200, await r.clone().text());
  const body = await r.json();
  r = await fetch(base + "/api/usuarios/me", {
    headers: { Authorization: "Bearer " + body.token },
  });
  assert.equal(r.status, 200, await r.clone().text());
});
test("header e cookie de sessões independentes não se confundem no heartbeat ou logout", async (t) => {
  const f = await fixture(t);
  for (const id of [1, 2])
    await f.ERP.SessaoAtiva.create({
      usuario_id: id,
      empresa_id: id,
      token_hash: hash(f.tokens[id]),
      ativo: true,
    });
  const headers = {
    Authorization: "Bearer " + f.tokens[1],
    Cookie: "pethub_token=" + f.tokens[2],
  };
  let r = await f.api(null, "/api/usuarios/heartbeat", "POST", {}, headers);
  assert.equal(r.body.empresaId, 1);
  r = await f.api(
    null,
    "/api/usuarios/logout",
    "POST",
    { device_id: "de-outro" },
    headers,
  );
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("set-cookie"), null);
  assert.equal((await f.api(2, "/api/usuarios/me")).status, 200);
  assert.equal((await f.api(1, "/api/usuarios/me")).status, 401);
});
test("login com empresas em JSON legado valida vínculo; senha errada não limpa sessão atual", async (t) => {
  const f = await fixture(t);
  await f.ERP.Usuario.update(
    { empresas: JSON.stringify([{ id: "1" }]) },
    { where: { id: 1 } },
  );
  let r = await f.api(null, "/api/usuarios/login", "POST", {
    usuario: "gestor1",
    senha: "senha-teste-1",
  });
  assert.equal(r.status, 200);
  assert.equal(jwt.verify(r.body.token, f.secret).empresaId, 1);
  r = await f.api(
    null,
    "/api/usuarios/login",
    "POST",
    { usuario: "gestor1", senha: "errada" },
    { Cookie: "pethub_token=" + r.body.token },
  );
  assert.equal(r.status, 401);
  assert.equal(r.headers.get("set-cookie"), null);
});
test("falha ao persistir novo login não encerra sessões que já estavam funcionando", async (t) => {
  const f = await fixture(t, { sessoesReais: true });
  await f.ERP.EmpresaPainel.update({ limite_acessos: 1 }, { where: { id: 1 } });
  const old = await f.ERP.SessaoAtiva.create({
    usuario_id: 1,
    empresa_id: 1,
    token_hash: hash(f.tokens[1]),
    ativo: true,
  });
  const fn = f.ERP.SessaoAtiva.findOrCreate;
  f.ERP.SessaoAtiva.findOrCreate = async () => {
    throw Error("Falha de escrita temporária");
  };
  const r = await f.api(null, "/api/usuarios/login", "POST", {
    usuario: "gestor1",
    senha: "senha-teste-1",
  });
  assert.equal(r.status, 503);
  assert.equal(r.headers.get("set-cookie"), null);
  assert.equal((await old.reload()).ativo, true);
  f.ERP.SessaoAtiva.findOrCreate = fn;
  assert.equal((await f.api(1, "/api/itens")).status, 200);
});
