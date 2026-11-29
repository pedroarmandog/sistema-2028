"use strict";
const express = require("express"),
  V = require("./validacao");
let singleton;
function instancia() {
  return singleton;
}
function instalar(app, { ERP, authUser, authAdmin }) {
  if (singleton) return singleton;
  const s = require("./servico").criar({ ERP }),
    m = s.m;
  let status = { ate: 0, ok: false };
  async function disponivel() {
    if (status.ate > Date.now()) return status.ok;
    try {
      await m.Loja.findOne({ attributes: ["empresa_id"], logging: false });
      status = { ate: Date.now() + 30000, ok: true };
    } catch (e) {
      if (
        /(doesn't exist|no such table|unknown table)/i.test(
          e.original?.message || e.message,
        )
      ) {
        status = { ate: Date.now() + 30000, ok: false };
      } else throw e;
    }
    return status.ok;
  }
  require("./estoque").instalar(s, disponivel);
  let http;
  try {
    http = require("./http").criar(s, { authUser, authAdmin, disponivel });
  } catch (e) {
    console.error(
      "[E-commerce] Revise ECOMMERCE_BASE_URL. O ERP permanece disponível.",
    );
    const fallback = express.Router();
    fallback.use((req, res) =>
      res.status(503).json({
        erro: "Configuração do E-commerce inválida. Revise ECOMMERCE_BASE_URL no servidor.",
      }),
    );
    http = { router: fallback };
  }

  const assets = express.static(
    require("path").resolve(__dirname, "../../frontend/ecommerce"),
    { index: false, maxAge: "1h" },
  );
  const packedAssets = express.static(
    require("path").resolve(__dirname, "../../frontend/ecommerce/dist"),
    { index: false, maxAge: "1h" },
  );
  const hosts = new Map();
  const hostsERP = new Set([
    "pethub-api-wdna.onrender.com",
    "pethubflow.com.br",
    "www.pethubflow.com.br",
    "api.pethubflow.com.br",
    "localhost",
    "127.0.0.1",
  ]);
  for (const valor of [
    process.env.ECOMMERCE_BASE_URL,
    process.env.RENDER_EXTERNAL_HOSTNAME,
  ]) {
    try {
      if (valor)
        hostsERP.add(
          new URL(
            valor.includes("://") ? valor : "https://" + valor,
          ).hostname.toLowerCase(),
        );
    } catch {}
  }
  async function dominio(host) {
    const key = String(host || "")
      .split(":")[0]
      .toLowerCase();
    // APIs/HTML do host da plataforma não dependem da descoberta de domínio de loja.
    if (hostsERP.has(key)) return null;
    let r = hosts.get(key);
    if (r && r.ate > Date.now()) return r.d;
    if (!(await disponivel())) return null;
    const d = await m.Dominio.findOne({
      where: { host: key },
    });
    hosts.set(key, { d, ate: Date.now() + 10000 });
    if (hosts.size > 1000) hosts.delete(hosts.keys().next().value);
    return d;
  }
  app.use(async (req, res, next) => {
    try {
      if (req.path === "/.well-known/pethub-loja") {
        if (!(await disponivel())) return res.sendStatus(404);
        const h = String(req.headers.host || "")
            .split(":")[0]
            .toLowerCase(),
          domain = await m.Dominio.findOne({ where: { host: h } });
        if (!domain) return res.sendStatus(404);
        return res
          .set("Cache-Control", "no-store")
          .json({ prova: V.hash(domain.desafio) });
      }
      const d = await dominio(req.headers.host);
      req.ecomDominio = d;
      if (d) {
        if (!d.ativo || !d.verificado || !d.https)
          return res
            .status(503)
            .type("text")
            .send("Domínio da loja pendente de configuração ou desvinculado.");
        const r = await m.Loja.findByPk(d.empresa_id);
        if (!r || r.estado !== "publicado" || !r.publicado || r.plano === "erp")
          return res.status(404).type("text").send("Loja indisponível.");
        if (req.path === "/") return res.redirect(302, "/loja/" + r.slug);
        if (req.path === "/robots.txt")
          return res
            .type("text/plain")
            .send(
              "User-agent: *\nDisallow: /api/\nDisallow: /ecommerce/\nSitemap: https://" +
                d.host +
                "/loja/" +
                r.slug +
                "/sitemap.xml",
            );
        if (!d.principal) {
          const primary = await m.Dominio.findOne({
            where: {
              empresa_id: d.empresa_id,
              verificado: true,
              https: true,
              principal: true,
              ativo: true,
            },
          });
          if (primary && primary.host !== d.host)
            return res.redirect(
              308,
              "https://" + primary.host + req.originalUrl,
            );
        }
        if (req.path.startsWith("/uploads/")) {
          const publicImage = await require("../services/midias")
            .instancia()
            .buscar(null, req.path, { publico: true });
          if (!publicImage) return res.sendStatus(404);
          return require("../routes/midiasRoutes").leitor()(
            Object.assign(Object.create(req), { url: req.url.slice(8) }),
            res,
            next,
          );
        }
        if (!(
          (req.path.startsWith("/loja/" + r.slug) &&
            (!req.path.slice(("/loja/" + r.slug).length) ||
              /^[/\?]/.test(req.path.slice(("/loja/" + r.slug).length)))) ||
          req.path.startsWith("/api/loja/" + r.slug + "/") ||
          /^\/ecommerce\/(loja\.(css|js)|calculos\.js|quantidades\.js|assets\/[^/]+)$/.test(
            req.path,
          )
        ))
          return res.status(404).type("text").send("Página não encontrada.");
      }
      if (
        ["/ecommerce/calculos.js", "/ecommerce/quantidades.js"].includes(
          req.path,
        )
      ) {
        if (!["GET", "HEAD"].includes(req.method)) return res.sendStatus(405);
        return res.sendFile(
          require("path").resolve(
            __dirname,
            "../../frontend/components/" +
              (req.path.endsWith("/calculos.js")
                ? "venda-calculos.js"
                : "quantidades.js"),
          ),
        );
      }
      if (req.path.startsWith("/ecommerce/"))
        return packedAssets(
          Object.assign(Object.create(req), {
            url: req.url.slice("/ecommerce".length),
          }),
          res,
          () =>
            assets(
              Object.assign(Object.create(req), {
                url: req.url.slice("/ecommerce".length),
              }),
              res,
              next,
            ),
        );
      if (/^\/(api\/ecommerce|api\/loja|loja)(\/|$)/.test(req.path))
        return http.router(req, res, next);
      next();
    } catch (e) {
      res.status(e.status || 503).json({
        erro: e.publica
          ? e.message
          : "E-commerce indisponível temporariamente.",
      });
    }
  });
  singleton = { ...s, disponivel, hosts };
  return singleton;
}
async function escopo(req, res, next) {
  const s = singleton;
  if (!s || !req.user) return next();
  const path = req.originalUrl || req.url || "";
  if (
    /^\/api\/(ecommerce|loja|pethub-ia|push)\//.test(path) ||
    /^\/ecommerce\//.test(path) ||
    path.split("?")[0] === "/configuracoes/pethub-ia.html"
  )
    return next();
  // Verificar identidade/sessão não exige disponibilidade do canal comercial.
  if (
    /^\/api\/usuarios\/(me|logout|perfil|preferencias|heartbeat|sessao-ativa)(\?|$|\/)/.test(
      path,
    )
  )
    return next();
  if (!(await s.disponivel())) return next();
  const r = await s.m.Loja.findByPk(req.user.empresaId, {
    attributes: ["plano"],
  });
  if (r?.plano !== "ecommerce") return next();
  if (
    /^\/api\/usuarios\/(me|logout|perfil|preferencias|heartbeat|sessao-ativa)(\?|$|\/)/.test(
      path,
    )
  )
    return next();
  return res.status(403).json({
    erro: "Seu contrato libera o E-commerce. Os módulos do ERP não estão contratados.",
    destino: "/ecommerce/painel.html",
  });
}
module.exports = { instalar, instancia, escopo };
