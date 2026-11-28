"use strict";
const crypto = require("node:crypto");
const fail = (s, status = 400) =>
  Object.assign(Error(s), { status, publica: true });
const hash = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const id = () => crypto.randomUUID();
const txt = (s, n = 200) =>
  String(s ?? "")
    .trim()
    .slice(0, n);
const normal = (s) =>
  txt(s, 500)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
const slug = (s) =>
  normal(s)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
const num = (v, min = 0, max = 1e8) => {
  const raw = typeof v === "string" ? v.trim().replace(/R\$|\s/g, "") : v;
  const n = Number(
    typeof raw === "string" && raw.includes(",")
      ? raw.replace(/\./g, "").replace(",", ".")
      : raw,
  );
  if (!Number.isFinite(n) || n < min || n > max)
    throw fail("Valor fora dos limites permitidos.");
  return n;
};
const enumv = (v, list) => {
  if (!list.includes(v)) throw fail("Opção inválida.");
  return v;
};
const local = (s) => {
  s = txt(s, 300);
  if (!s) return "";
  if (
    /^\/ecommerce\/assets\/(hero|alimentacao|brinquedos|conforto|higiene)\.webp$/.test(
      s,
    )
  )
    return s;
  if (!/^\/uploads\/[a-z0-9/-]+\.[a-z0-9]+$/i.test(s) || s.includes(".."))
    throw fail("Utilize uma imagem enviada para esta loja.");
  return s;
};
const https = (s) => {
  s = txt(s, 500);
  if (!s) return "";
  let u;
  try {
    u = new URL(s);
  } catch {
    throw fail("Endereço inválido.");
  }
  if (u.protocol !== "https:" || u.username || u.password)
    throw fail("Use um endereço HTTPS.");
  return u.href;
};
function config(b = {}) {
  const colors = {};
  for (const k of [
    "primaria",
    "secundaria",
    "fundo",
    "cabecalho",
    "rodape",
    "botoes",
  ]) {
    const v =
      b[k] ||
      {
        primaria: "#78863b",
        secundaria: "#172333",
        fundo: "#fffdf8",
        cabecalho: "#ffffff",
        rodape: b.secundaria || "#172333",
        botoes: b.primaria || "#78863b",
      }[k];
    if (!/^#[0-9a-f]{6}$/i.test(v)) throw fail("Cor inválida.");
    colors[k] = v;
  }
  const sections = [
    "categorias",
    "destaques",
    "promocoes",
    "servicos",
    "sobre",
    "contato",
  ];
  const horarios = txt(b.horarios, 500);
  return {
    ...colors,
    nome: txt(b.nome, 150),
    slogan: txt(b.slogan, 300),
    titulo: txt(b.titulo, 150),
    descricao: txt(b.descricao, 500),
    sobre: txt(b.sobre, 4000),
    logo: local(b.logo),
    favicon: local(b.favicon),
    hero_mobile: local(b.hero_mobile),
    cards: enumv(b.cards || "suave", ["suave", "reto", "classico"]),
    botoes_estilo: enumv(b.botoes_estilo || "pill", [
      "pill",
      "arredondado",
      "reto",
    ]),
    titulos: Object.fromEntries(
      sections.map((k) => [k, txt(b.titulos?.[k], 120)]),
    ),
    textos: Object.fromEntries(
      sections.map((k) => [k, txt(b.textos?.[k], 500)]),
    ),
    categorias_destaque: (b.categorias_destaque || [])
      .slice(0, 30)
      .map((x) => txt(x, 36)),
    hero: local(b.hero),
    fonte: enumv(b.fonte || "sistema", ["sistema", "serifada", "geometrica"]),
    whatsapp: txt(b.whatsapp, 20).replace(/\D/g, ""),
    email: txt(b.email, 200),
    endereco: txt(b.endereco, 500),
    horarios,
    instagram: https(b.instagram),
    facebook: https(b.facebook),
    telefone: txt(b.telefone, 30),
    termos: txt(b.termos, 8000),
    portal: txt(b.portal, 80).replace(/[^a-zA-Z0-9-]/g, ""),
    politicas: txt(b.politicas, 8000),
    privacidade: txt(b.privacidade, 8000),
    retirada: b.retirada !== false,
    entrega: !!b.entrega,
    frete: num(b.frete || 0),
    frete_gratis: num(b.frete_gratis || 0),
    prazo: txt(b.prazo, 200),
    pagamentos: (b.pagamentos || ["retirada"])
      .filter((x) => ["retirada", "entrega", "pix_presencial"].includes(x))
      .slice(0, 3),
    ceps: (b.ceps || []).slice(0, 40).map((r) => {
      const inicio = txt(r.inicio, 20).replace(/\D/g, ""),
        fim = txt(r.fim, 20).replace(/\D/g, "");
      if (!/^\d{8}$/.test(inicio) || !/^\d{8}$/.test(fim) || inicio > fim)
        throw fail(
          "Informe faixas de CEP com oito dígitos e início menor ou igual ao fim.",
        );
      return { inicio, fim, valor: num(r.valor || 0) };
    }),
    secoes: (b.secoes || sections).filter(
      (s, i, a) => sections.includes(s) && a.indexOf(s) === i,
    ),
    banners: (b.banners || []).slice(0, 8).map((x) => ({
      ativo: x.ativo !== false,
      imagem_mobile: local(x.imagem_mobile),
      botao: txt(x.botao, 60),
      destino: enumv(x.destino || "catalogo", [
        "catalogo",
        "contato",
        "servicos",
      ]),
      titulo: txt(x.titulo, 100),
      texto: txt(x.texto, 200),
      imagem: local(x.imagem),
      categoria: txt(x.categoria, 36),
      inicio: date(x.inicio),
      fim: date(x.fim),
    })),
  };
}
function date(s) {
  if (!s) return null;
  if (
    typeof s === "string" &&
    /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2})?)?$/.test(s)
  ) {
    const parts = (s + "T00:00:00")
      .match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/)
      .slice(1)
      .map((x) => Number(x || 0));
    const [y, m, d, h, mi, se] = parts;
    if (
      y < 1900 ||
      m < 1 ||
      m > 12 ||
      d < 1 ||
      d > 31 ||
      h > 23 ||
      mi > 59 ||
      se > 59 ||
      new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10) !==
        s.slice(0, 10)
    )
      throw fail("Data inválida.");
    const target = Date.UTC(y, m - 1, d, h, mi, se),
      format = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Sao_Paulo",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      });
    let value = target;
    for (let i = 0; i < 3; i++) {
      const p = Object.fromEntries(
        format.formatToParts(new Date(value)).map((x) => [x.type, x.value]),
      );
      const diff =
        target -
        Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
      if (!diff) return new Date(value).toISOString();
      value += diff;
    }
    throw fail("Horário inválido no fuso de Brasília.");
  }
  const d = new Date(s);
  if (!Number.isFinite(+d)) throw fail("Data inválida.");
  return d.toISOString();
}
function limite(s, fim = false) {
  if (fim && typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s)) {
    date(s);
    const next = new Date(s + "T12:00:00Z");
    next.setUTCDate(next.getUTCDate() + 1);
    return new Date(
      +new Date(date(next.toISOString().slice(0, 10))) - 1,
    ).toISOString();
  }
  return date(s);
}
function cliente(b = {}) {
  const nome = txt(b.nome, 150),
    telefone = txt(b.telefone, 20).replace(/\D/g, ""),
    email = txt(b.email, 200).toLowerCase();
  if (
    nome.length < 2 ||
    telefone.length < 10 ||
    telefone.length > 15 ||
    (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
  )
    throw fail("Informe nome e telefone válidos.");
  return {
    nome,
    telefone,
    email,
    cep: txt(b.cep, 20).replace(/\D/g, ""),
    endereco: txt(b.endereco, 500),
    observacoes: txt(b.observacoes, 1000),
  };
}
const escape = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
module.exports = {
  fail,
  hash,
  id,
  txt,
  normal,
  slug,
  num,
  enumv,
  local,
  https,
  config,
  date,
  limite,
  cliente,
  escape,
};
