"use strict";
const express = require("express"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  { Op } = require("sequelize"),
  V = require("./validacao"),
  { documento } = require("./render");
function criar(
  s,
  {
    authUser,
    authAdmin,
    disponivel,
    baseURL = process.env.ECOMMERCE_BASE_URL ||
      "https://pethub-api-wdna.onrender.com",
    contas = require("./contas").criar(s),
    dominios = require("./dominios").criar(s),
    imagens = () => require("../services/produtoImagens").instancia(),
  } = {},
) {
  const router = express.Router(),
    wrap = (fn) => async (req, res, next) => {
      try {
        await fn(req, res, next);
      } catch (e) {
        next(e);
      }
    };
  const base = new URL(baseURL);
  if (
    base.protocol !== "https:" &&
    !["localhost", "127.0.0.1"].includes(base.hostname)
  )
    throw Error("ECOMMERCE_BASE_URL exige HTTPS.");
  const rate = new Map();
  function limitar(max = 80) {
    return (req, res, next) => {
      const key =
        (req.user?.id
          ? "usuario:" + req.user.id
          : req.adminId
            ? "admin:" + req.adminId
            : require("./limites").clienteIP(req)) +
        ":" +
        req.path +
        ":" +
        "canal";
      const now = Date.now();
      let b = rate.get(key);
      if (!b || b.at < now - 60000) b = { at: now, n: 0 };
      rate.set(key, b);
      if (rate.size > 10000) rate.delete(rate.keys().next().value);
      if (++b.n > max)
        return res
          .status(429)
          .set("Retry-After", "60")
          .json({ erro: "Muitas tentativas. Aguarde um minuto." });
      next();
    };
  }
  function origem(req, res, next) {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    const origin = req.get("origin");
    if (req.get("sec-fetch-site") === "cross-site")
      return res.status(403).json({ erro: "Origem não autorizada." });
    if (origin) {
      let h;
      try {
        h = new URL(origin).host;
      } catch {}
      if (h !== req.get("host"))
        return res.status(403).json({ erro: "Origem não autorizada." });
    }
    if (!req.is("application/json") && !req.is("multipart/form-data"))
      return res.status(415).json({ erro: "Utilize JSON." });
    next();
  }
  router.use((req, res, next) => {
    if (req.path.startsWith("/api/"))
      res.set("X-Robots-Tag", "noindex, nofollow");
    next();
  });
  router.use(
    express.json({ limit: "150kb" }),
    require("cookie-parser")(),
    origem,
  );
  router.use((req, res, next) => {
    if (
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      req.is("application/json") &&
      (!req.body || typeof req.body !== "object" || Array.isArray(req.body))
    )
      return res.status(400).json({ erro: "Corpo JSON inválido." });
    next();
  });
  router.use(
    wrap(async (req, res, next) => {
      if (!(await disponivel()))
        throw V.fail(
          "Execute a migração do E-commerce antes de utilizar o módulo.",
          503,
        );
      next();
    }),
  );
  const tenant = wrap(async (req, res, next) => {
    const r = await s.m.Loja.findOne({ where: { slug: req.params.slug } });
    if (
      !r ||
      r.estado !== "publicado" ||
      r.plano === "erp" ||
      !r.publicado ||
      (req.ecomDominio && r.empresa_id !== req.ecomDominio.empresa_id)
    )
      throw V.fail("Loja indisponível.", 404);
    req.loja = r;
    req.conta = await contas.sessao(r.empresa_id, req.cookies[cookie(r)]);
    res.set("Cache-Control", "private, no-store");
    next();
  });
  const gestor = wrap(async (req, res, next) => {
    await s.permitido(req);
    const r = await s.loja(req.user.empresaId);
    if (r.plano === "erp" || ["desativado", "suspenso"].includes(r.estado))
      throw V.fail("E-commerce não está liberado para esta empresa.", 403);
    req.loja = r;
    res.set("Cache-Control", "no-store");
    next();
  });
  const privateUser = (req, res, next) => authUser(req, res, next),
    admin = (req, res, next) => authAdmin(req, res, next);
  const cookie = (r) => "ecom_" + r.slug;
  const baseLoja = async (r) => {
    const d = await s.m.Dominio.findOne({
      where: {
        empresa_id: r.empresa_id,
        verificado: true,
        https: true,
        principal: true,
        ativo: true,
      },
      order: [["createdAt", "ASC"]],
    });
    return d ? "https://" + d.host : base.origin;
  };
  const previewToken = (emp, exp) => {
    const secret = process.env.ECOMMERCE_SECRET || process.env.JWT_USER_SECRET;
    if (!secret || secret.length < 32)
      throw V.fail("Configure ECOMMERCE_SECRET.", 503);
    return crypto
      .createHmac("sha256", secret)
      .update("preview:" + emp + ":" + exp)
      .digest("hex");
  };
  router.get(
    "/api/ecommerce/acesso",
    privateUser,
    wrap(async (req, res) => {
      const r = await s.m.Loja.findByPk(req.user.empresaId);
      res.json(r ? s.contrato(r) : { estado: "nao_contratado", plano: "erp" });
    }),
  );
  router.use("/api/ecommerce/gestor", privateUser, gestor, limitar(150));
  router.get(
    "/api/ecommerce/gestor/config",
    wrap(async (req, res) =>
      res.json({
        loja: req.loja,
        categorias: await s.m.Categoria.findAll({
          where: { empresa_id: req.loja.empresa_id },
          order: [["ordem", "ASC"]],
        }),
        revisoes: await s.m.Revisao.findAll({
          where: { empresa_id: req.loja.empresa_id },
          attributes: ["id", "versao", "createdAt"],
          limit: 20,
          order: [["createdAt", "DESC"]],
        }),
      }),
    ),
  );
  router.put(
    "/api/ecommerce/gestor/config",
    wrap(async (req, res) =>
      res.json(await s.guardar(req.loja.empresa_id, req.body, req.user.id)),
    ),
  );
  router.post(
    "/api/ecommerce/gestor/publicar",
    wrap(async (req, res) =>
      res.json(await s.publicar(req.loja.empresa_id, req.user.id)),
    ),
  );
  router.post(
    "/api/ecommerce/gestor/recuperar/:id",
    wrap(async (req, res) =>
      res.json(
        await s.recuperar(req.loja.empresa_id, req.params.id, req.user.id),
      ),
    ),
  );
  router.get(
    "/api/ecommerce/gestor/preview",
    wrap(async (req, res) => {
      const exp = Date.now() + 10 * 60000;
      res.json({
        url:
          "/loja/" +
          req.loja.slug +
          "?preview=" +
          previewToken(req.loja.empresa_id, exp) +
          "&exp=" +
          exp,
      });
    }),
  );
  router.get(
    "/api/ecommerce/gestor/relatorios",
    wrap(async (req, res) =>
      res.json(
        await require("./relatorios").relatorio(
          s,
          req.loja.empresa_id,
          req.query,
        ),
      ),
    ),
  );
  router.get(
    "/api/ecommerce/gestor/alertas",
    wrap(async (req, res) =>
      res.json({
        empresa_id: req.loja.empresa_id,
        pedidos: (
          await s.m.Pedido.findAll({
            where: {
              empresa_id: req.loja.empresa_id,
              estado: "aguardando",
              expira: { [Op.gt]: s.agora() },
            },
            limit: 3,
            order: [["createdAt", "DESC"]],
          })
        ).map((p) => s.pedidoDTO(p)),
        pendentes: await s.m.Pedido.count({
          where: {
            empresa_id: req.loja.empresa_id,
            estado: "aguardando",
            expira: { [Op.gt]: s.agora() },
          },
        }),
      }),
    ),
  );
  router.get(
    "/api/ecommerce/gestor/resumo",
    wrap(async (req, res) => res.json(await s.resumo(req.loja.empresa_id))),
  );
  router.get(
    "/api/ecommerce/gestor/produtos",
    wrap(async (req, res) => {
      const produtos = await s.produtosERP(req.loja.empresa_id, req.query),
        ids = produtos.map((p) => p.id);
      res.json({
        produtos,
        publicacoes: await s.m.Publicacao.findAll({
          where: { empresa_id: req.loja.empresa_id, produto_id: ids },
        }),
      });
    }),
  );
  const enviarImagem = async (req, res, emp) => {
    const r = await imagens().imagem(emp, req.params.id, "media");
    res.set({
      "Content-Type": r.tipo,
      "Cache-Control": "private, max-age=60",
      "X-Content-Type-Options": "nosniff",
      ETag:
        '"' +
        crypto.createHash("sha256").update(r.bytes).digest("hex").slice(0, 32) +
        '"',
    });
    res.send(r.bytes);
  };
  router.get(
    "/api/ecommerce/gestor/produtos/:id/imagem",
    wrap(async (req, res) => {
      await s.produto(req.loja.empresa_id, req.params.id);
      await enviarImagem(req, res, req.loja.empresa_id);
    }),
  );
  router.get(
    "/api/ecommerce/gestor/produtos/:id",
    wrap(async (req, res) => {
      await s.produto(req.loja.empresa_id, req.params.id);
      res.json(
        await s.m.Publicacao.findOne({
          where: {
            empresa_id: req.loja.empresa_id,
            produto_id: req.params.id,
            canal: "loja",
          },
        }),
      );
    }),
  );
  router.put(
    "/api/ecommerce/gestor/produtos/:id",
    wrap(async (req, res) =>
      res.json(
        await s.publicarProduto(
          req.loja.empresa_id,
          req.params.id,
          req.body,
          req.user.id,
        ),
      ),
    ),
  );
  router.post(
    "/api/ecommerce/gestor/produtos/lote",
    wrap(async (req, res) => {
      const ids = req.body.ids;
      if (!Array.isArray(ids) || ids.length > 50)
        throw V.fail("Selecione até 50 produtos.");
      const resultado = [];
      for (const id of ids) {
        const old = await s.m.Publicacao.findOne({
          where: {
            empresa_id: req.loja.empresa_id,
            produto_id: String(id),
            canal: "loja",
          },
        });
        resultado.push(
          await s.publicarProduto(
            req.loja.empresa_id,
            id,
            { ...old?.toJSON(), ...req.body.alteracoes },
            req.user.id,
          ),
        );
      }
      res.json({ resultado });
    }),
  );
  router.get(
    "/api/ecommerce/gestor/pedidos",
    wrap(async (req, res) =>
      res.json(await s.listarPedidos(req.loja.empresa_id, req.query)),
    ),
  );
  router.post(
    "/api/ecommerce/gestor/pedidos/:id",
    wrap(async (req, res) =>
      res.json(
        await s.mudarPedido(
          req.loja.empresa_id,
          req.params.id,
          req.body,
          req.user.id,
        ),
      ),
    ),
  );
  router.get(
    "/api/ecommerce/gestor/eventos",
    wrap(async (req, res) =>
      res.json(
        await s.m.Evento.findAll({
          where: {
            empresa_id: req.loja.empresa_id,
            ...(req.query.alvo ? { alvo: V.txt(req.query.alvo, 100) } : {}),
          },
          limit: 100,
          order: [["id", "DESC"]],
        }),
      ),
    ),
  );
  router.get(
    "/api/ecommerce/gestor/clientes",
    wrap(async (req, res) =>
      res.json(
        await s.m.Conta.findAll({
          attributes: ["id", "nome", "email", "createdAt"],
          where: { empresa_id: req.loja.empresa_id },
          limit: 50,
          offset: Math.max(0, Number(req.query.offset) || 0),
        }),
      ),
    ),
  );
  router.post(
    "/api/ecommerce/gestor/categorias",
    wrap(async (req, res) =>
      res.json(await s.categoria(req.loja.empresa_id, req.body, req.user.id)),
    ),
  );
  router.get(
    "/api/ecommerce/gestor/cupons",
    wrap(async (req, res) =>
      res.json(
        await s.m.Cupom.findAll({
          where: { empresa_id: req.loja.empresa_id },
          limit: 100,
        }),
      ),
    ),
  );
  router.post(
    "/api/ecommerce/gestor/cupons",
    wrap(async (req, res) =>
      res.json(await s.cupom(req.loja.empresa_id, req.body, req.user.id)),
    ),
  );
  router.get(
    "/api/ecommerce/gestor/dominios",
    wrap(async (req, res) =>
      res.json(
        (
          await s.m.Dominio.findAll({
            where: { empresa_id: req.loja.empresa_id },
          })
        ).map(dominios.dto),
      ),
    ),
  );
  router.post(
    "/api/ecommerce/gestor/dominios",
    wrap(async (req, res) =>
      res.json(
        await dominios.adicionar(req.loja.empresa_id, req.body, req.user.id),
      ),
    ),
  );
  router.delete(
    "/api/ecommerce/gestor/dominios/:id",
    wrap(async (req, res) =>
      res.json(
        await dominios.remover(req.loja.empresa_id, req.params.id, req.user.id),
      ),
    ),
  );
  router.post(
    "/api/ecommerce/gestor/dominios/:id/verificar",
    limitar(5),
    wrap(async (req, res) =>
      res.json(
        await dominios.verificar(
          req.loja.empresa_id,
          req.params.id,
          req.user.id,
        ),
      ),
    ),
  );
  router.post(
    "/api/ecommerce/gestor/midia",
    require("../services/midias/upload")
      .upload("ecommerce", { publico: true })
      .single("imagem"),
    wrap(async (req, res) => {
      if (!req.file) throw V.fail("Envie uma imagem.");
      res.json({ url: req.file.url });
    }),
  );
  router.use("/api/ecommerce/admin", admin, limitar(180));
  router.get(
    "/api/ecommerce/admin/indicadores",
    wrap(async (req, res) => {
      const [total, publicadas, configurando, suspensas, pedidos, volume] =
        await Promise.all([
          s.m.Loja.count(),
          s.m.Loja.count({ where: { estado: "publicado" } }),
          s.m.Loja.count({ where: { estado: "configurando" } }),
          s.m.Loja.count({ where: { estado: "suspenso" } }),
          s.m.Pedido.count({ where: { demo: false } }),
          s.m.Pedido.sum("total", {
            where: { demo: false, pagamento: "pago" },
          }),
        ]);
      res.json({
        total,
        publicadas,
        configurando,
        suspensas,
        pedidos,
        volume: Number(volume || 0),
        assinaturas: null,
      });
    }),
  );
  router.post(
    "/api/ecommerce/admin/lojas/:emp/midia",
    wrap(async (req, res, next) => {
      const emp = Number(req.params.emp);
      await s.loja(emp);
      req.user = { id: req.adminId, empresaId: emp };
      next();
    }),
    require("../services/midias/upload")
      .upload("ecommerce", { publico: true })
      .single("imagem"),
    wrap(async (req, res) => {
      if (!req.file) throw V.fail("Envie uma imagem.");
      res.json({ url: req.file.url });
    }),
  );
  router.get(
    "/api/ecommerce/admin/lojas/:emp/dominios",
    wrap(async (req, res) =>
      res.json(
        await s.m.Dominio.findAll({
          where: { empresa_id: Number(req.params.emp) },
          limit: 30,
        }),
      ),
    ),
  );
  router.post(
    "/api/ecommerce/admin/lojas/:emp/dominios",
    wrap(async (req, res) =>
      res.json(
        await dominios.adicionar(Number(req.params.emp), req.body, req.adminId),
      ),
    ),
  );
  router.get(
    "/api/ecommerce/admin/lojas",
    wrap(async (req, res) => {
      res.json(
        await s.m.Loja.findAll({
          limit: 100,
          offset: Math.max(0, Number(req.query.offset) || 0),
          order: [["empresa_id", "ASC"]],
        }),
      );
    }),
  );
  router.get(
    "/api/ecommerce/admin/empresas",
    wrap(async (req, res) => {
      let where = {};
      if (req.query.cnpjs) {
        const docs = String(req.query.cnpjs).split(",").slice(0, 50),
          values = new Set();
        for (const raw of docs) {
          const n = raw.replace(/\D/g, "");
          if (n.length !== 14) continue;
          values.add(n);
          values.add(raw);
          values.add(
            n.slice(0, 2) +
              "." +
              n.slice(2, 5) +
              "." +
              n.slice(5, 8) +
              "/" +
              n.slice(8, 12) +
              "-" +
              n.slice(12),
          );
        }
        where.cnpj = { [Op.in]: [...values] };
      }
      const rows = await s.ERP.Empresa.findAll({
        attributes: ["id", "nome", "cnpj"],
        where,
        limit: 100,
        offset: req.query.cnpjs
          ? 0
          : Math.max(0, Number(req.query.offset) || 0),
        order: [["id", "ASC"]],
      });
      const stores = rows.length
        ? await s.m.Loja.findAll({
            where: { empresa_id: rows.map((r) => r.id) },
            attributes: [
              "empresa_id",
              "slug",
              "estado",
              "modelo",
              "plano",
              "versao",
              "demo",
            ],
          })
        : [];
      res.json(
        rows.map((e) => ({
          ...e.toJSON(),
          loja: stores.find((l) => l.empresa_id === e.id) || null,
        })),
      );
    }),
  );
  router.post(
    "/api/ecommerce/admin/painel/:id",
    wrap(async (req, res) =>
      res.json(
        await s.contratar(
          await s.empresaPainel(req.params.id),
          req.body,
          req.adminId,
        ),
      ),
    ),
  );
  router.post(
    "/api/ecommerce/admin/lojas/:emp",
    wrap(async (req, res) =>
      res.json(
        await s.contratar(Number(req.params.emp), req.body, req.adminId),
      ),
    ),
  );
  router.get(
    "/api/ecommerce/admin/lojas/:emp/config",
    wrap(async (req, res) =>
      res.json({ loja: await s.loja(Number(req.params.emp)) }),
    ),
  );
  router.put(
    "/api/ecommerce/admin/lojas/:emp/config",
    wrap(async (req, res) =>
      res.json(
        await s.guardar(
          Number(req.params.emp),
          req.body,
          "admin:" + req.adminId,
        ),
      ),
    ),
  );
  router.post(
    "/api/ecommerce/admin/lojas/:emp/publicar",
    wrap(async (req, res) =>
      res.json(
        await s.publicar(Number(req.params.emp), "admin:" + req.adminId),
      ),
    ),
  );
  router.get(
    "/api/ecommerce/admin/lojas/:emp/resumo",
    wrap(async (req, res) => res.json(await s.resumo(Number(req.params.emp)))),
  );
  router.get(
    "/api/ecommerce/admin/lojas/:emp/eventos",
    wrap(async (req, res) =>
      res.json(
        await s.m.Evento.findAll({
          where: { empresa_id: Number(req.params.emp) },
          order: [["id", "DESC"]],
          limit: 100,
        }),
      ),
    ),
  );
  router.post(
    "/api/ecommerce/admin/lojas/:emp/dominios/:id/verificar",
    limitar(5),
    wrap(async (req, res) =>
      res.json(
        await dominios.verificar(
          Number(req.params.emp),
          req.params.id,
          req.adminId,
        ),
      ),
    ),
  );
  router.get(
    "/api/loja/:slug/produtos/:id/imagem",
    limitar(180),
    wrap(async (req, res) => {
      const r = await s.m.Loja.findOne({ where: { slug: req.params.slug } });
      if (
        !r ||
        (req.ecomDominio && req.ecomDominio.empresa_id !== r.empresa_id)
      )
        throw V.fail("Imagem não encontrada.", 404);
      let preview = false;
      if (req.query.preview) {
        const exp = Number(req.query.exp);
        preview =
          exp > Date.now() &&
          exp < Date.now() + 11 * 60000 &&
          V.hash(previewToken(r.empresa_id, exp)) === V.hash(req.query.preview);
      }
      if (
        !preview &&
        (r.estado !== "publicado" || !r.publicado || r.plano === "erp")
      )
        throw V.fail("Imagem não encontrada.", 404);
      const p = await s.publicoProduto(r.empresa_id, req.params.id);
      if (!p.galeria.some((url) => url.startsWith("/api/loja/")))
        throw V.fail("Imagem não publicada.", 404);
      await enviarImagem(req, res, r.empresa_id);
    }),
  );
  router.get(
    "/api/loja/:slug/catalogo",
    limitar(),
    tenant,
    wrap(async (req, res) => res.json(await s.catalogo(req.loja, req.query))),
  );
  router.post(
    "/api/loja/:slug/cotacao",
    limitar(30),
    tenant,
    wrap(async (req, res) =>
      res.json(await s.calcular(req.loja, req.body, null, req.conta)),
    ),
  );
  router.post(
    "/api/loja/:slug/pedidos",
    limitar(15),
    tenant,
    wrap(async (req, res) => {
      if (!/^[a-f0-9]{64}$/.test(req.body.cotacao_id || ""))
        throw V.fail("Revise o pedido antes de confirmar o envio.");
      const r = await s.pedido(req.loja, req.body, req.conta);
      const cfg = req.loja.publicado;
      const link =
        (await baseLoja(req.loja)) +
        "/loja/" +
        req.loja.slug +
        "#pedido=" +
        r.pedido.id +
        ":" +
        r.token;
      r.whatsapp = req.loja.demo
        ? null
        : "https://wa.me/" +
          cfg.whatsapp +
          "?text=" +
          encodeURIComponent(
            [
              "Olá! Fiz o pedido " + r.pedido.id,
              "Cliente: " + r.pedido.dados.cliente.nome,
              ...r.pedido.itens.map(
                (i) =>
                  i.quantidade +
                  " " +
                  i.unidade +
                  " · " +
                  i.nome +
                  " — R$ " +
                  i.total.toFixed(2),
              ),
              r.pedido.dados.modalidade === "entrega"
                ? "Entrega: " +
                  r.pedido.dados.cliente.endereco +
                  " · CEP " +
                  r.pedido.dados.cliente.cep
                : "Retirada na loja",
              "Pagamento combinado: " + r.pedido.dados.forma,
              "Total: R$ " + r.pedido.total.toFixed(2),
              "Acompanhar: " + link,
            ].join("\n"),
          );
      res.status(201).json(r);
    }),
  );
  router.get(
    "/api/loja/:slug/pedidos/:id",
    limitar(40),
    tenant,
    wrap(async (req, res) => {
      const p = await s.m.Pedido.findOne({
        where: { empresa_id: req.loja.empresa_id, id: req.params.id },
      });
      if (
        !p ||
        !(
          req.conta?.id === p.conta_id ||
          V.hash(req.get("X-Pedido-Token") || "") === p.token_hash
        )
      )
        throw V.fail("Pedido não encontrado.", 404);
      res.json(s.pedidoDTO(p, true));
    }),
  );
  router.post(
    "/api/loja/:slug/conta/:acao",
    limitar(8),
    tenant,
    wrap(async (req, res) => {
      const action = req.params.acao,
        emp = req.loja.empresa_id;
      if (["entrar", "cadastrar"].includes(action)) {
        const r = await contas.entrar(emp, req.body, action === "cadastrar");
        res.cookie(cookie(req.loja), r.token, {
          httpOnly: true,
          secure: base.protocol === "https:",
          sameSite: "strict",
          path: "/api/loja/" + req.loja.slug,
          maxAge: 30 * 86400000,
        });
        return res.json(r.conta);
      }
      if (action === "recuperar")
        return res.json(
          await contas.recuperar(
            req.loja,
            req.body,
            (await baseLoja(req.loja)) + "/loja/" + req.loja.slug,
          ),
        );
      if (action === "redefinir")
        return res.json(await contas.redefinir(emp, req.body));
      if (action === "sair") {
        await contas.sair(emp, req.cookies[cookie(req.loja)]);
        res.clearCookie(cookie(req.loja), {
          path: "/api/loja/" + req.loja.slug,
        });
        return res.json({ ok: true });
      }
      if (!req.conta) throw V.fail("Entre na sua conta.", 401);
      if (action === "salvar")
        return res.json(await contas.salvar(req.conta, req.body));
      throw V.fail("Ação inválida.");
    }),
  );
  router.get(
    "/api/loja/:slug/conta",
    limitar(),
    tenant,
    wrap(async (req, res) => {
      if (!req.conta) return res.json(null);
      const pedidos = await s.m.Pedido.findAll({
        where: { empresa_id: req.loja.empresa_id, conta_id: req.conta.id },
        order: [["createdAt", "DESC"]],
        limit: 30,
      });
      res.json({
        ...contas.dto(req.conta),
        pedidos: pedidos.map((p) => s.pedidoDTO(p, true)),
      });
    }),
  );
  const page = wrap(async (req, res) => {
    const r = await s.m.Loja.findOne({ where: { slug: req.params.slug } });
    if (!r || (req.ecomDominio && r.empresa_id !== req.ecomDominio.empresa_id))
      throw V.fail("Loja indisponível.", 404);
    let preview = false;
    if (req.query.preview) {
      const exp = Number(req.query.exp),
        expected = previewToken(r.empresa_id, exp);
      preview =
        exp > Date.now() &&
        exp < Date.now() + 11 * 60000 &&
        V.hash(expected) === V.hash(req.query.preview);
      if (!preview) throw V.fail("Prévia expirada.", 403);
    }
    if (
      !preview &&
      (r.estado !== "publicado" || !r.publicado || r.plano === "erp")
    )
      throw V.fail("Loja indisponível.", 404);
    const cats = await s.m.Categoria.findAll({
      where: { empresa_id: r.empresa_id },
      order: [["ordem", "ASC"]],
      limit: 100,
    });
    const { produtos } = await s.catalogo(r, req.query);
    let produto;
    if (req.params.id)
      produto = await s.publicoProduto(r.empresa_id, req.params.id);
    res.set({
      "Content-Security-Policy":
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "private, no-store",
    });
    res.type("html").send(
      documento({
        loja: r,
        cfg: {
          ...(preview ? r.rascunho : r.publicado),
          portal_url: (preview ? r.rascunho : r.publicado).portal
            ? base.origin +
              "/cliente-app/app.html?loja=" +
              encodeURIComponent((preview ? r.rascunho : r.publicado).portal)
            : "",
        },
        categorias: cats.map((c) => c.toJSON()),
        produtos,
        produto,
        base: await baseLoja(r),
        preview,
        previewQuery: preview
          ? new URLSearchParams({
              preview: req.query.preview,
              exp: req.query.exp,
            }).toString()
          : "",
      }),
    );
  });
  router.get("/loja/:slug", limitar(120), page);
  router.get("/loja/:slug/produto/:id", limitar(120), page);
  router.get(
    "/loja/:slug/sitemap.xml",
    wrap(async (req, res) => {
      const r = await s.m.Loja.findOne({
        where: { slug: req.params.slug, estado: "publicado", demo: false },
      });
      if (
        !r ||
        (req.ecomDominio && r.empresa_id !== req.ecomDominio.empresa_id)
      )
        throw V.fail("Loja indisponível.", 404);
      const ps = await s.m.Publicacao.findAll({
        where: { empresa_id: r.empresa_id, ativo: true },
        attributes: ["produto_id"],
        limit: 2000,
      });
      const root = (await baseLoja(r)) + "/loja/" + r.slug;
      res
        .type("application/xml")
        .send(
          '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
            [
              root,
              ...ps.map(
                (p) => root + "/produto/" + encodeURIComponent(p.produto_id),
              ),
            ]
              .map((u) => "<url><loc>" + V.escape(u) + "</loc></url>")
              .join("") +
            "</urlset>",
        );
    }),
  );
  router.use(["/api/ecommerce", "/api/loja", "/loja"], (req, res) =>
    res.status(404).json({ erro: "Rota do E-commerce não encontrada." }),
  );
  router.use((err, req, res, next) => {
    if (err.name === "SequelizeUniqueConstraintError")
      err = V.fail(
        "Este endereço, e-mail ou código já está cadastrado. Escolha outro ou revise o cadastro existente.",
        409,
      );
    console.error(
      "[E-commerce]",
      err.status || 500,
      err.publica ? err.message : err.name,
    );
    if (res.headersSent) return next(err);
    res.status(err.status || 500).json({
      erro:
        err.publica || (err.status >= 400 && err.status < 500)
          ? err.message
          : "Não foi possível concluir a operação. Nenhum dado parcial foi confirmado.",
    });
  });
  return { router, baseLoja };
}
module.exports = { criar };
