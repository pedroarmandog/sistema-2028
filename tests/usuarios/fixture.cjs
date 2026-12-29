"use strict";
const { fixture } = require("../multiempresa/fixture.cjs");
const express = require("express");
async function setup(t) {
  const f = await fixture(t, { somenteModelos: true, sessoesReais: true });
  const app = express();
  app.use(express.json());
  app.use(require("cookie-parser")());
  app.use("/api/usuarios", f.load("backend/routes/usuarioRoutes.js"));
  const adm = f.load("backend/middleware/authAdmin.js");
  app.post(
    "/api/admin/empresas/completa",
    adm.authAdmin,
    f.load("backend/controllers/empresaPainelController.js").criarCompleta,
  );
  app.get("/api/admin/teste", adm.authAdmin, (req, res) =>
    res.json({ adminId: req.adminId }),
  );
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  t.after(
    () =>
      new Promise((r) => {
        server.closeAllConnections();
        server.close(r);
      }),
  );
  const origin = "http://127.0.0.1:" + server.address().port;
  async function api(token, path, method = "GET", body) {
    const r = await fetch(origin + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: r.status, body: await r.json(), headers: r.headers };
  }
  const login = (usuario, senha) =>
    api(null, "/api/usuarios/login", "POST", { usuario, senha });
  const owner = await f.ERP.Admin.create({
    nome: "Admin",
    sobrenome: "Teste",
    email: "owner@example.test",
    cpf: "12345678900",
    telefone: "3100000000",
    senha: "owner-senha-apenas-teste",
  });
  return {
    ...f,
    origin,
    api,
    login,
    ownerToken: adm.gerarToken(owner),
    auth: f.load("backend/middleware/authUser.js"),
  };
}
module.exports = { setup };
