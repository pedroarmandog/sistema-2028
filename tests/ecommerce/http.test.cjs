"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  express = require("express"),
  { fixture } = require("./fixture.cjs");
async function server(t, { s, ERP }, install = false) {
  const app = express();
  const authUser = (req, res, next) => {
    if (!req.get("X-Test-User"))
      return res.status(401).json({ erro: "Não autenticado." });
    req.user = { id: 1, empresaId: Number(req.get("X-Test-Empresa") || 1) };
    if (install)
      return require("../../backend/ecommerce").escopo(req, res, next);
    next();
  };
  const authAdmin = (req, res, next) => {
    if (req.get("X-Test-Admin") !== "1")
      return res.status(403).json({ erro: "Somente administrador." });
    req.adminId = 1;
    next();
  };
  if (install) {
    const singleton = require("../../backend/ecommerce").instalar(app, {
      ERP,
      authUser,
      authAdmin,
    });
    s = singleton;
  } else
    app.use(
      require("../../backend/ecommerce/http").criar(s, {
        authUser,
        authAdmin,
        disponivel: async () => true,
        baseURL: "http://localhost",
        imagens: () => ({
          imagem: async (emp, id) => ({
            bytes: Buffer.from("foto local isolada " + emp + ":" + id),
            tipo: "image/webp",
          }),
        }),
      }).router,
    );
  app.get("/api/privado", authUser, (req, res) => res.json({ erp: true }));
  const listener = app.listen(0, "127.0.0.1");
  await new Promise((r) => listener.once("listening", r));
  t.after(() => new Promise((r) => listener.close(r)));
  const origin = "http://127.0.0.1:" + listener.address().port;
  const get = (p, headers = {}) =>
      headers.Host
        ? new Promise((resolve, reject) => {
            require("node:http")
              .get(origin + p, { headers }, (r) => {
                const chunks = [];
                r.on("data", (c) => chunks.push(c));
                r.on("end", () =>
                  resolve({
                    status: r.statusCode,
                    headers: { get: (n) => r.headers[n] },
                    text: async () => Buffer.concat(chunks).toString(),
                    json: async () =>
                      JSON.parse(Buffer.concat(chunks).toString()),
                  }),
                );
              })
              .on("error", reject);
          })
        : fetch(origin + p, { headers }),
    post = (p, body, headers = {}) =>
      fetch(origin + p, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(body),
      });
  return { app, get, post, origin, s };
}
test("HTTP: SSR, catálogo público sem custo, permissões, CSRF, token de pedido e isolamento", async (t) => {
  const f = await fixture(t),
    { get, post } = await server(t, f);
  let r = await get("/loja/loja-1");
  assert.equal(r.status, 200);
  let html = await r.text();
  assert.match(html, /Loja 1/);
  assert.match(html, /application\/ld\+json/);
  assert.match(
    r.headers.get("content-security-policy"),
    /frame-ancestors 'self'/,
  );
  r = await get("/api/loja/loja-1/catalogo");
  const cat = await r.json();
  assert.equal(cat.produtos.length, 2);
  assert.ok(
    cat.produtos.every((p) => !("custoBase" in p) && !("empresa_id" in p)),
  );
  assert.equal((await get("/api/ecommerce/gestor/config")).status, 401);
  assert.equal(
    (await get("/api/ecommerce/admin/lojas", { "X-Test-User": "1" })).status,
    403,
  );
  assert.equal(
    (
      await get("/api/ecommerce/gestor/config", {
        "X-Test-User": "1",
        "X-Test-Empresa": "2",
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await post("/api/loja/loja-1/pedidos", f.body(), {
        Origin: "https://terceiro.invalid",
      })
    ).status,
    403,
  );
  r = await post("/api/loja/loja-1/pedidos", {
    ...f.body(),
    cotacao_id: (await f.s.calcular(await f.s.loja(1), f.body())).cotacao_id,
  });
  assert.equal(r.status, 201);
  const out = await r.json();
  assert.match(out.whatsapp, /^https:\/\/wa.me\//);
  assert.equal(out.pedido.pagamento, "pendente");
  assert.equal(
    (await get("/api/loja/loja-1/pedidos/" + out.pedido.id)).status,
    404,
  );
  assert.equal(
    (
      await get("/api/loja/loja-1/pedidos/" + out.pedido.id, {
        "X-Pedido-Token": out.token,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await get("/api/loja/loja-2/pedidos/" + out.pedido.id, {
        "X-Pedido-Token": out.token,
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await get("/api/ecommerce/gestor/pedidos", {
        "X-Test-User": "1",
        "X-Test-Empresa": "2",
      })
    ).status,
    200,
  );
  r = await get("/api/ecommerce/gestor/pedidos", {
    "X-Test-User": "1",
    "X-Test-Empresa": "2",
  });
  assert.deepEqual(await r.json(), []);
  assert.equal((await get("/api/loja/loja-1/inexistente")).status, 404);
  assert.equal(
    (await get("/loja/loja-1/sitemap.xml")).headers
      .get("content-type")
      .startsWith("application/xml"),
    true,
  );
});
test("HTTP: sessão HttpOnly por loja, perfil, pedido autenticado e API bloqueada sem permissão", async (t) => {
  const f = await fixture(t),
    { get, post } = await server(t, f);
  let r = await post("/api/loja/loja-1/conta/cadastrar", {
    nome: "Consumidor",
    email: "consumidor@teste.com",
    senha: "senha-segura-123",
  });
  assert.equal(r.status, 200);
  const set = r.headers.get("set-cookie");
  assert.match(set, /HttpOnly/);
  assert.match(set, /SameSite=Strict/);
  assert.match(set, /Path=\/api\/loja\/loja-1/);
  const Cookie = set.split(";")[0];
  r = await get("/api/loja/loja-1/conta", { Cookie });
  assert.equal((await r.json()).nome, "Consumidor");
  r = await get("/api/loja/loja-2/conta", { Cookie });
  assert.equal(await r.json(), null);
  await post(
    "/api/loja/loja-1/pedidos",
    {
      ...f.body(),
      cotacao_id: (await f.s.calcular(await f.s.loja(1), f.body())).cotacao_id,
    },
    { Cookie },
  );
  r = await get("/api/loja/loja-1/conta", { Cookie });
  assert.equal((await r.json()).pedidos.length, 1);
  f.s.ERP.Usuario = {
    findByPk: async () => ({ id: 1, permissoes: ["vendas.criar"] }),
  };
  assert.equal(
    (await get("/api/ecommerce/gestor/config", { "X-Test-User": "1" })).status,
    403,
  );
});
test("HTTP: rascunho não público, suspensão interrompe pedidos, modelo protegido do gestor, XSS escapado", async (t) => {
  const f = await fixture(t),
    { get, post } = await server(t, f);
  let loja = await f.s.loja(1);
  await f.s.guardar(
    1,
    {
      versao: loja.versao,
      dados: { ...loja.rascunho, nome: "<script>alert(1)</script>" },
    },
    1,
  );
  let html = await (await get("/loja/loja-1")).text();
  assert.doesNotMatch(html, /alert\(1\)/);
  await f.s.publicar(1, 1);
  html = await (await get("/loja/loja-1")).text();
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  await f.s.contratar(1, { estado: "suspenso" }, "admin");
  assert.equal((await get("/loja/loja-1")).status, 404);
  assert.equal(
    (
      await post("/api/loja/loja-1/pedidos", {
        ...f.body(),
        cotacao_id: (await f.s.calcular(await f.s.loja(1), f.body()))
          .cotacao_id,
      })
    ).status,
    404,
  );
  await f.s.contratar(1, { estado: "publicado" }, "admin");
  assert.equal((await get("/loja/loja-1")).status, 200);
});
test("HTTP real de integração: domínio verificado não dá acesso ao ERP e contrato E-commerce não acessa API do ERP", async (t) => {
  const f = await fixture(t);
  process.env.ECOMMERCE_SECRET = "s".repeat(40);
  await f.s.m.Dominio.create({
    id: "domain-id",
    empresa_id: 1,
    host: "lojaficticia.exemplo.com.br",
    desafio: "d",
    verificado: true,
    https: true,
    principal: true,
  });
  const { get, s, origin } = await server(t, f, true);
  assert.equal(
    (
      await get("/api/privado", {
        Host: "lojaficticia.exemplo.com.br",
        "X-Test-User": "1",
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await get("/ecommerce/painel.html", {
        Host: "lojaficticia.exemplo.com.br",
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await get("/api/loja/loja-2/catalogo", {
        Host: "lojaficticia.exemplo.com.br",
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await get("/api/loja/loja-1/catalogo", {
        Host: "lojaficticia.exemplo.com.br",
      })
    ).status,
    200,
  );
  await s.contratar(1, { plano: "ecommerce" }, "admin");
  assert.equal((await get("/api/privado", { "X-Test-User": "1" })).status, 403);
  assert.equal(
    (await get("/api/ecommerce/gestor/config", { "X-Test-User": "1" })).status,
    200,
  );
  assert.equal(
    (await get("/api/privado", { "X-Test-User": "1", "X-Test-Empresa": "2" }))
      .status,
    200,
  );
  await s.m.Dominio.create({
    id: "pending-domain",
    empresa_id: 1,
    host: "pendente.exemplo.com.br",
    desafio: "pending",
    verificado: false,
    https: false,
    ativo: true,
  });
  assert.equal(
    (
      await get("/api/privado", {
        Host: "pendente.exemplo.com.br",
        "X-Test-User": "1",
      })
    ).status,
    503,
  );
  const revoked = await fetch(
    origin + "/api/ecommerce/gestor/dominios/domain-id",
    {
      method: "DELETE",
      headers: { "Content-Type": "application/json", "X-Test-User": "1" },
      body: "{}",
    },
  );
  assert.equal(revoked.status, 200);
  assert.equal(
    (
      await get("/api/privado", {
        Host: "lojaficticia.exemplo.com.br",
        "X-Test-User": "1",
      })
    ).status,
    503,
  );
});

test("HTTP: fotos do ERP são reutilizadas somente na publicação e empresa autorizadas", async (t) => {
  const f = await fixture(t);
  await f.db.transaction(async (transaction) => {
    await f.ERP.Produto.update(
      { imagem: "/uploads/itens/foto-original.webp" },
      { where: { id: "kg", empresa_id: 1 }, transaction },
    );
  });
  const { get } = await server(t, f);
  const catalogo = await (await get("/api/loja/loja-1/catalogo")).json();
  const foto = catalogo.produtos.find((p) => p.id === "kg").galeria[0];
  assert.match(foto, /^\/api\/loja\/loja-1\/produtos\/kg\/imagem\?v=/);
  assert.equal((await get(foto)).status, 200);
  assert.equal((await get(foto.replace("loja-1", "loja-2"))).status, 404);
  await f.s.publicarProduto(
    1,
    "kg",
    { ativo: true, usar_imagem_erp: false },
    1,
  );
  assert.deepEqual((await f.s.publicoProduto(1, "kg")).galeria, []);
  assert.equal((await get(foto)).status, 404);
  await f.s.publicarProduto(1, "kg", { ativo: false }, 1);
  assert.equal((await get(foto)).status, 404);
});
