"use strict";
const V = require("./validacao");
const e = V.escape;
function documento({
  loja,
  cfg,
  categorias = [],
  produtos = [],
  produto,
  base,
  preview = false,
  previewQuery = "",
}) {
  cfg = { ...cfg, hero: cfg.hero || "/ecommerce/assets/hero.webp" };
  const root = base.replace(/\/$/, ""),
    prefix = "/loja/" + loja.slug,
    title = produto ? produto.nome + " | " + cfg.nome : cfg.titulo || cfg.nome,
    desc = produto ? produto.descricao : cfg.descricao;
  const href = (p) => {
      const u = new URL(prefix + p, "https://loja.invalid");
      if (preview)
        for (const [k, v] of new URLSearchParams(previewQuery))
          u.searchParams.set(k, v);
      return u.pathname + u.search + u.hash;
    },
    imagemURL = (src) => {
      if (!preview || !src?.startsWith("/api/loja/")) return src;
      const u = new URL(src, "https://loja.invalid");
      for (const [k, v] of new URLSearchParams(previewQuery))
        u.searchParams.set(k, v);
      return u.pathname + u.search;
    },
    imagem = (src, alt, cls = "", mobile = "") =>
      src
        ? `${mobile ? `<picture><source media="(max-width:600px)" srcset="${e(imagemURL(mobile))}">` : ""}<img class="${cls}" src="${e(imagemURL(src))}" alt="${e(alt)}" loading="lazy" decoding="async">${mobile ? "</picture>" : ""}`
        : '<span class="ec-placeholder" aria-hidden="true">🐾</span>';
  const card = (p) =>
    `<article class="ec-product"><a href="${href("/produto/" + encodeURIComponent(p.id))}">${imagem(p.galeria[0], p.nome)}<span class="ec-eyebrow">${p.tipo === "produto" ? (p.estoque > 0 ? "Disponível" : "Indisponível") : "Serviço"}</span><h3>${e(p.nome)}</h3></a><p class="ec-price">${dinheiro(p.preco)}${p.unidade === "KG" ? "<small> / kg</small>" : ""}</p>${p.tipo === "produto" && loja.modelo === "loja" ? `<button type="button" data-add="${e(p.id)}" ${p.estoque <= 0 ? "disabled" : ""}>Adicionar</button>` : `<a class="ec-button" href="${loja.demo ? "#demo-servico" : cfg.portal_url || "https://wa.me/" + cfg.whatsapp}">Solicitar horário</a>`}</article>`;
  const titulo = (k, fallback) => e(cfg.titulos?.[k] || fallback),
    texto = (k) =>
      cfg.textos?.[k]
        ? `<p class="ec-section-description">${e(cfg.textos[k])}</p>`
        : "";
  const sections = {
    categorias: `<section class="ec-section" id="categorias"><div class="ec-section-head"><div><p class="ec-eyebrow">Encontre o que precisa</p><h2>${titulo("categorias", "Um cuidado para cada momento")}</h2>${texto("categorias")}</div></div><div class="ec-categories">${categorias
      .filter(
        (c) =>
          !cfg.categorias_destaque?.length ||
          cfg.categorias_destaque.includes(c.id),
      )
      .map(
        (c) =>
          `<a href="${href("?categoria=" + c.id + "#catalogo")}">${imagem(c.imagem, c.nome)}<h3>${e(c.nome)}</h3></a>`,
      )
      .join("")}</div></section>`,
    destaques: `<section class="ec-section" id="catalogo"><div class="ec-section-head"><div><p class="ec-eyebrow">Selecionados para o seu pet</p><h2>${titulo("destaques", loja.modelo === "institucional" ? "Nossos cuidados" : "Explore a loja")}</h2>${texto("destaques")}</div><form class="ec-sort"><label>Ordenar<select name="ordem"><option value="nome">Nome</option><option value="preco">Menor preço</option></select></label></form></div><div class="ec-products">${produtos.map(card).join("") || "<p>O catálogo está sendo preparado. Fale com nossa equipe.</p>"}</div><button class="ec-secondary" id="ec-more" type="button">Carregar mais</button></section>`,
    promocoes: `<section class="ec-section"><h2>${titulo("promocoes", "Ofertas para seu pet")}</h2>${texto("promocoes")}<div class="ec-products">${
      produtos
        .filter((p) => p.preco < p.preco_base)
        .map(card)
        .join("") || "<p>Nenhuma oferta ativa no momento.</p>"
    }</div></section>`,
    servicos: `<section class="ec-service-band"><p class="ec-eyebrow">Cuidado de perto</p><h2>${titulo("servicos", "Seu melhor amigo merece esse carinho.")}</h2>${texto("servicos")}<p>Converse com a equipe e encontre o cuidado ideal para o seu pet.</p><a class="ec-button" href="${loja.demo ? "#demo-servico" : cfg.portal_url || "https://wa.me/" + cfg.whatsapp}">Solicitar atendimento</a></section>`,
    sobre: `<section class="ec-section ec-about" id="sobre"><div><p class="ec-eyebrow">Nossa história</p><h2>${titulo("sobre", "Conheça " + cfg.nome)}</h2>${texto("sobre")}</div><p>${e(cfg.sobre).replace(/\n/g, "<br>")}</p></section>`,
    contato: `<section class="ec-section ec-contact" id="contato"><h2>${titulo("contato", "Vamos conversar?")}</h2>${texto("contato")}<div><p>${e(cfg.endereco)}</p><p>${e(cfg.horarios)}</p><a href="${loja.demo ? "#demo-servico" : "https://wa.me/" + e(cfg.whatsapp)}">Falar pelo WhatsApp</a>${cfg.email ? `<a href="mailto:${e(cfg.email)}">${e(cfg.email)}</a>` : ""}${cfg.telefone ? `<p>${e(cfg.telefone)}</p>` : ""}${cfg.facebook ? `<a href="${e(cfg.facebook)}" rel="noopener noreferrer">Facebook</a>` : ""}${cfg.instagram ? `<a href="${e(cfg.instagram)}" rel="noopener noreferrer">Instagram</a>` : ""}</div></section>`,
  };
  const banner = cfg.banners.filter(
    (b) =>
      b.ativo !== false &&
      (!b.inicio || new Date(b.inicio) <= new Date()) &&
      (!b.fim || new Date(b.fim) >= new Date()),
  );
  const productPage = produto
    ? `<main class="ec-main ec-detail"><div class="ec-gallery">${produto.galeria.map((src) => imagem(src, produto.nome)).join("") || imagem("", produto.nome)}</div><div><a href="${href("")}">Voltar à loja</a><p class="ec-eyebrow">${e(cfg.nome)}</p><h1>${e(produto.nome)}</h1><p class="ec-price">${dinheiro(produto.preco)}${produto.unidade === "KG" ? " / kg" : ""}</p><p>${e(produto.descricao).replace(/\n/g, "<br>")}</p><p>Disponível: ${e(produto.estoque)} ${e(produto.unidade)}</p>${produto.tipo === "produto" && loja.modelo === "loja" ? `<label>Quantidade (${e(produto.unidade)})<input id="ec-weight" type="text" inputmode="decimal" value="1"></label><button data-add="${e(produto.id)}" ${produto.estoque <= 0 ? "disabled" : ""}>Adicionar ao carrinho</button>` : `<a class="ec-button" href="${loja.demo ? "#demo-servico" : cfg.portal_url || "https://wa.me/" + cfg.whatsapp}">Solicitar horário</a>`}</div><section class="ec-section"><h2>Você também pode gostar</h2><div class="ec-products">${produtos
        .filter((p) => p.id !== produto.id)
        .slice(0, 4)
        .map(card)
        .join("")}</div></section></main>`
    : "";
  const json = {
    loja: { slug: loja.slug, modelo: loja.modelo, demo: loja.demo },
    cfg,
    categorias,
    produtos: produto
      ? [produto, ...produtos.filter((p) => p.id !== produto.id)]
      : produtos,
    preview,
    previewQuery,
  };
  const schema = produto
    ? {
        "@context": "https://schema.org",
        "@type": "Product",
        name: produto.nome,
        description: produto.descricao,
        image: produto.galeria
          .filter(Boolean)
          .map((x) => new URL(x, base).href),
        offers: {
          "@type": "Offer",
          price: produto.preco,
          priceCurrency: "BRL",
          availability:
            "https://schema.org/" +
            (produto.estoque > 0 ? "InStock" : "OutOfStock"),
          url: root + prefix + "/produto/" + encodeURIComponent(produto.id),
        },
      }
    : {
        "@context": "https://schema.org",
        "@type": "Store",
        name: cfg.nome,
        url: root + prefix,
        telephone: cfg.whatsapp,
        address: cfg.endereco,
      };
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(title)}</title><meta name="description" content="${e(desc)}"><meta name="robots" content="${preview || loja.demo ? "noindex,nofollow" : "index,follow"}"><link rel="canonical" href="${e(root + prefix + (produto ? "/produto/" + encodeURIComponent(produto.id) : ""))}"><meta property="og:title" content="${e(title)}"><meta property="og:description" content="${e(desc)}"><meta property="og:type" content="website"><link rel="icon" href="${e(cfg.favicon || cfg.logo || "/ecommerce/assets/conforto.webp")}">${produto?.galeria[0] || cfg.hero ? `<meta property="og:image" content="${e(new URL(produto?.galeria[0] || cfg.hero, base).href)}">` : ""}<link rel="stylesheet" href="/ecommerce/loja.css?v=20261128-ecom1"><style>:root{--ec-primary:${cfg.primaria};--ec-button-color:${cfg.botoes || cfg.primaria};--ec-button-text:${onColor(cfg.botoes || cfg.primaria)};--ec-cream:${cfg.fundo || "#fffdf8"};--ec-header:${cfg.cabecalho || "#ffffff"};--ec-header-text:${onColor(cfg.cabecalho || "#ffffff")};--ec-footer:${cfg.rodape || cfg.secundaria};--ec-footer-text:${onColor(cfg.rodape || cfg.secundaria)};--ec-dark:${cfg.secundaria};--ec-on-primary:${onColor(cfg.primaria)};--ec-on-dark:${onColor(cfg.secundaria)}}</style><script type="application/ld+json">${JSON.stringify(schema).replace(/</g, "\\u003c")}</script></head><body class="ec-body ${loja.modelo === "institucional" ? "ec-institucional" : ""} ec-font-${cfg.fonte} ec-cards-${cfg.cards || "suave"} ec-buttons-${cfg.botoes_estilo || "pill"}"><a class="ec-skip" href="#ec-content">Ir ao conteúdo</a>${preview ? '<div class="ec-preview">Prévia do rascunho. Pedidos desativados.</div>' : ""}${loja.demo ? '<div class="ec-preview">Loja de demonstração. Nenhuma compra real ou pagamento será processado.</div>' : ""}<div class="ec-top"><span>${e(cfg.slogan || "Carinho em cada cuidado.")}</span><a href="#contato">Fale com a equipe</a></div><header class="ec-header"><div class="ec-header-main"><a class="ec-logo" href="${href("")}">${cfg.logo ? imagem(cfg.logo, cfg.nome) : "<span>🐾</span>"}<span>${e(cfg.nome)}</span></a>${loja.modelo === "institucional" ? `<p class="ec-header-note">${e(cfg.slogan)}</p>` : ""}<form class="ec-search" action="${href("")}">${preview ? [...new URLSearchParams(previewQuery)].map(([k, v]) => `<input type="hidden" name="${e(k)}" value="${e(v)}">`).join("") : ""}<label class="ec-sr" for="ec-search">Pesquisar</label><input id="ec-search" name="busca" placeholder="O que seu pet precisa hoje?" type="search"><button aria-label="Pesquisar">Buscar</button></form><button class="ec-link" id="ec-account">Minha conta</button>${loja.modelo === "loja" ? '<button id="ec-cart-open" class="ec-cart-button">Sacola <span id="ec-count">0</span></button>' : ""}</div><nav aria-label="Navegação principal"><a href="${href("#catalogo")}">${loja.modelo === "loja" ? "Todos os produtos" : "Nossos serviços"}</a><a href="${href("#categorias")}">Categorias</a><a href="${href("#sobre")}">Sobre nós</a><a href="${href("#contato")}">Contato</a><a class="ec-nav-cta" href="${loja.demo ? "#demo-servico" : "https://wa.me/" + e(cfg.whatsapp)}">Vamos cuidar do seu pet</a></nav></header><div class="ec-announcement">${e(cfg.prazo || "Cuidado, qualidade e uma equipe por perto.")}</div><div id="ec-content">${
    produto
      ? productPage
      : `<main class="ec-main"><section class="ec-hero"><div class="ec-hero-main">${cfg.hero ? `${cfg.hero_mobile ? `<picture><source media="(max-width:600px)" srcset="${e(cfg.hero_mobile)}">` : ""}<img src="${e(cfg.hero)}" width="1440" height="960" alt="" fetchpriority="high" decoding="async">${cfg.hero_mobile ? "</picture>" : ""}` : ""}<div class="ec-hero-copy"><p class="ec-eyebrow">Bem-vindo à ${e(cfg.nome)}</p><h1>${e(cfg.titulo || "Mais carinho.\nMais vida juntos.").replace(/\n/g, "<br>")}</h1><p>${e(cfg.descricao || "Tudo para cuidar de quem faz a sua vida mais feliz.")}</p><a class="ec-button" href="#${loja.modelo === "loja" ? "catalogo" : "servicos"}">${loja.modelo === "loja" ? "Conhecer a loja" : "Conhecer nossos cuidados"}</a></div></div><div class="ec-hero-aside">${
          banner.length
            ? banner
                .slice(0, 2)
                .map(
                  (b, i) =>
                    `<a class="ec-promo ec-promo-${i}" href="${b.categoria ? href("?categoria=" + encodeURIComponent(b.categoria) + "#catalogo") : href("#" + (b.destino || "catalogo"))}">${imagem(b.imagem, b.titulo, "", b.imagem_mobile)}<div><h2>${e(b.titulo)}</h2><p>${e(b.texto)}</p>${b.botao ? `<span class="ec-banner-cta">${e(b.botao)}</span>` : ""}</div></a>`,
                )
                .join("")
            : `<a class="ec-promo ec-promo-0" href="#catalogo"><div><span class="ec-paw">🐾</span><h2>Para cada fase,<br>um cuidado.</h2><p>Descubra nossas opções.</p></div></a><a class="ec-promo ec-promo-1" href="#contato"><div><h2>Bem pertinho<br>de você.</h2><p>Uma equipe pronta para ajudar.</p></div></a>`
        }</div></section>${
          banner.length > 2
            ? `<section class="ec-extra-banners">${banner
                .slice(2)
                .map(
                  (b) =>
                    `<a class="ec-promo" href="${b.categoria ? href("?categoria=" + encodeURIComponent(b.categoria) + "#catalogo") : href("#" + (b.destino || "catalogo"))}">${imagem(b.imagem, b.titulo, "", b.imagem_mobile)}<div><h2>${e(b.titulo)}</h2><p>${e(b.texto)}</p>${b.botao ? `<span class="ec-banner-cta">${e(b.botao)}</span>` : ""}</div></a>`,
                )
                .join("")}</section>`
            : ""
        }<div class="ec-benefits"><span>✓ Atendimento próximo</span><span>♡ Cuidado com seu pet</span>${cfg.retirada ? "<span>⌂ Retirada na loja</span>" : ""}${cfg.entrega ? "<span>↗ Entrega na região</span>" : ""}</div>${cfg.secoes.map((k) => `<div id="${k === "servicos" ? "servicos" : "section-" + k}">${sections[k]}</div>`).join("")}</main>`
  }</div><footer class="ec-footer"><div><h2>${e(cfg.nome)}</h2><p>${e(cfg.slogan)}</p></div><button class="ec-link" data-policy="politicas">Políticas de atendimento</button><button class="ec-link" data-policy="privacidade">Privacidade</button><button class="ec-link" data-policy="termos">Termos de compra</button><small>Tecnologia PetHub</small></footer><dialog id="ec-dialog" class="ec-dialog"><button type="button" class="ec-close" aria-label="Fechar">Fechar</button><div id="ec-dialog-content"></div></dialog><div id="ec-toast" role="status" aria-live="polite"></div><script id="ec-data" type="application/json">${JSON.stringify(json).replace(/</g, "\\u003c")}</script><script defer src="/ecommerce/calculos.js?v=20261128-ecom1"></script><script defer src="/ecommerce/quantidades.js?v=20261128-ecom1"></script><script defer src="/ecommerce/loja.js?v=20261128-ecom1"></script></body></html>`;
}
function onColor(hex) {
  const c = hex
    .slice(1)
    .match(/../g)
    .map((x) => parseInt(x, 16) / 255)
    .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 1.05 / (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] + 0.05) >= 4.5
    ? "#ffffff"
    : "#111827";
}
function dinheiro(n) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(n);
}
module.exports = { documento };
