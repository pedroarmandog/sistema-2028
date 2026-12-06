"use strict";
const V = require("./validacao");
const fs = require("node:fs"),
  path = require("node:path");
const fonts = {
  regular: fs.readFileSync(path.join(__dirname, "fontes/OpenSans-Regular.ttf")),
  bold: fs.readFileSync(path.join(__dirname, "fontes/OpenSans-Semibold.ttf")),
};
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const texto = (v) =>
  typeof v === "string" || typeof v === "number" ? String(v) : "";
const date = (v, time = false) => {
  const dt = new Date(v);
  return v && Number.isFinite(+dt)
    ? new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Sao_Paulo",
        ...(time
          ? { hour: "2-digit", minute: "2-digit" }
          : { dateStyle: "long" }),
      }).format(dt)
    : "";
};
const dia = (v) =>
  /^\d{4}-\d{2}-\d{2}$/.test(v || "") ? v.split("-").reverse().join("/") : "";
const labels = {
  pelagem: "Pelagem",
  nos: "Nós / pelos embolados",
  parasitas: "Pulgas / carrapatos aparentes",
  comportamento: "Comportamento",
  observacoes: "Observações",
  ocorrencias: "Ocorrências",
  cuidados: "Cuidados especiais",
  observacoesTutor: "Informações do tutor",
  pertences: "Pertences",
  recomendacoes: "Recomendações",
};
function modelo({ relatorio: r, logoBuffer, fotos = [] }) {
  const chegada = r.chegada,
    inicio = r.iniciadoEm || r.checkin?.iniciadoEm,
    pronto = r.prontoEm || r.checkin?.prontoEm,
    saida = r.saida;
  const horarios = [
    ["Check-in", chegada],
    ["Início", inicio],
    ["Pronto", pronto],
    ["Check-out", saida],
  ]
    .filter(([, v]) => date(v, true))
    .map(([label, value]) => ({ label, value: date(value, true) }));
  const mins = Math.round((new Date(saida) - new Date(inicio)) / 60000);
  const secoes = [];
  const cuidados = [
    ...new Set(
      [
        ...(r.executados || []).map(
          (s) =>
            texto(s.nome) +
            (Number(s.quantidade) > 1
              ? " · " + Number(s.quantidade) + " serviços"
              : ""),
        ),
        ...(r.checkout?.checklist || []).map(texto),
      ].filter(Boolean),
    ),
  ];
  if (cuidados.length)
    secoes.push({
      titulo: "Serviços e cuidados realizados",
      tipo: "servicos",
      itens: cuidados,
    });
  for (const [titulo, dados] of [
    ["Registro da chegada", r.checkin],
    ["Avaliação e cuidados do pet", r.checkout],
  ]) {
    const linhas = Object.entries(labels)
      .map(([k, label]) => ({ label, value: texto(dados?.[k]) }))
      .filter((x) => x.value);
    if (
      titulo === "Registro da chegada" &&
      Array.isArray(dados?.checklist) &&
      dados.checklist.length
    )
      linhas.push({
        label: "Condições registradas",
        value: dados.checklist.map(texto).filter(Boolean).join(" · "),
      });
    if (linhas.length) secoes.push({ titulo, tipo: "avaliacao", linhas });
  }
  let plano;
  if (r.plano) {
    const itens = (r.plano.itens || []).map((it) => ({
      nome: texto(it.nome),
      quantidade: Math.max(0, Number(it.quantidade) || 0),
      consumida: Math.max(0, Number(it.consumida) || 0),
    }));
    plano = {
      nome: texto(r.plano.nome),
      itens,
      fim: dia(r.plano.fim),
      proximo: r.plano.proximo?.data
        ? dia(r.plano.proximo.data) +
          (r.plano.proximo.hora ? " às " + texto(r.plano.proximo.hora) : "")
        : "",
    };
    plano.total = itens.reduce((n, i) => n + i.quantidade, 0);
    plano.usados = itens.reduce((n, i) => n + i.consumida, 0);
    plano.restantes = Math.max(0, plano.total - plano.usados);
    plano.porcentagem = plano.total
      ? Math.min(100, (plano.usados / plano.total) * 100)
      : 0;
  }
  return {
    empresa: texto(r.empresa) || "Estabelecimento",
    contato: texto(r.contato),
    endereco: texto(r.endereco),
    cor: /^#[0-9a-f]{6}$/i.test(r.cor || "") ? r.cor : "#177e9a",
    pet: texto(r.pet),
    raca: texto(r.raca),
    tutor: texto(r.tutor),
    profissional: texto(r.profissional),
    id: texto(r.agendamentoId),
    data: dia(r.data) ? date(r.data + "T12:00:00Z") : "",
    estado:
      r.estado === "estornado"
        ? "Consumo estornado · registro histórico"
        : "Atendimento concluído",
    horarios,
    duracao:
      inicio && saida && Number.isFinite(mins) && mins >= 0
        ? mins + " min"
        : "",
    secoes,
    plano,
    logoBuffer,
    petFoto: fotos.find((f) => f.titulo === "Pet")?.bytes,
    fotos: fotos.filter((f) => f.titulo !== "Pet"),
    agradecimento:
      texto(r.agradecimento) ||
      "Obrigado por confiar os cuidados do seu pet à nossa equipe!",
  };
}
const imagem = (bytes) =>
  Buffer.isBuffer(bytes)
    ? "data:image/jpeg;base64," + bytes.toString("base64")
    : "";
const css = `@font-face{font-family:PetHubReport;src:url(data:font/ttf;base64,${fonts.regular.toString("base64")}) format('truetype');font-weight:400}@font-face{font-family:PetHubReport;src:url(data:font/ttf;base64,${fonts.bold.toString("base64")}) format('truetype');font-weight:600 900}*{box-sizing:border-box}body{margin:0;background:#edf2f6;color:#243b4b;font:14px/1.6 PetHubReport,system-ui,-apple-system,Segoe UI,sans-serif}article{max-width:900px;margin:24px auto;background:white;border:1px solid #e2e7ed;border-radius:18px;overflow:hidden}.hero{background:#19384b;color:#fff;padding:30px;border-top:6px solid var(--accent)}.brand{display:flex;gap:16px;align-items:center}.logo{width:68px;height:58px;object-fit:contain;background:white;border-radius:12px;padding:5px}.brand h2,.hero h1{margin:0}.hero h1{margin-top:24px;font-size:28px}.meta{margin-left:auto;text-align:right;font-size:12px;opacity:.85}.content{padding:26px}.pet{display:flex;gap:16px;align-items:center;margin-bottom:22px}.avatar{width:80px;height:80px;object-fit:cover;border-radius:18px}.pet h2{margin:0;font-size:24px}.muted{color:#667c89}.badge{display:inline-block;font-size:11px;background:#e6f5ec;color:#256d48;border-radius:18px;padding:2px 10px}.plan-name{margin-left:auto;color:#7852a3;background:#f2ebfa;padding:14px;border-radius:13px}.times{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:10px;margin:16px 0 24px}.time{background:#f3f6fa;border-radius:12px;padding:14px}.time strong{display:block;font-size:18px}.box{border:1px solid #dfe7ed;border-radius:12px;padding:18px;margin:18px 0}.box h3,h3{font-size:16px;margin:0 0 12px}.care{display:grid;grid-template-columns:1fr 1fr;gap:8px}.care div{border-radius:8px;padding:10px 14px;background:#edf8f3;color:#256d48}.rows{margin:0}.row{display:grid;grid-template-columns:minmax(110px,1fr) 2fr;gap:18px;margin:7px 0}.row dt{color:#647b89}.row dd{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}.stats{display:grid;grid-template-columns:repeat(3,1fr);text-align:center;color:#7952a3}.stats strong{display:block;font-size:24px}.progress{height:7px;border-radius:9px;background:#eee5f9;overflow:hidden;margin:15px 0}.progress i{display:block;height:100%;background:var(--accent)}.photos{display:grid;grid-template-columns:1fr 1fr;gap:14px}.photos figure{margin:0}.photos img{width:100%;max-height:310px;object-fit:contain;border-radius:12px;background:#f5f7fa}.photos figcaption{font-size:12px;text-align:center;color:#647b89}.footer{padding:25px;background:#f2f7fa;text-align:center;font-size:12px}.footer p{margin:5px 0}.fine{font-size:11px;color:#6b7e8b}@media(max-width:600px){article{margin:0;border:0;border-radius:0}.content,.hero{padding:18px}.brand{flex-wrap:wrap}.meta{margin:0;text-align:left}.pet{flex-wrap:wrap}.plan-name{margin-left:0}.care,.photos{grid-template-columns:1fr}.row{grid-template-columns:1fr;gap:1px}.hero h1{font-size:24px}}@page{size:A4;margin:12mm}@media print{body{background:white;font-size:10pt;print-color-adjust:exact;-webkit-print-color-adjust:exact}article{margin:0;border:0}.hero,.box,.time,figure,.row{break-inside:avoid}.box{margin:12px 0}.content{padding:16px 0}.photos img{max-height:220px}}`;
function html(input) {
  const m = input.secoes ? input : modelo(input);
  const img = (bytes, klass, alt) =>
    bytes
      ? `<img class="${klass}" src="${imagem(bytes)}" alt="${esc(alt)}">`
      : "";
  const section = (s) =>
    `<section class="box"><h3>${esc(s.titulo)}</h3>${s.tipo === "servicos" ? `<div class="care">${s.itens.map((i) => `<div>✓ ${esc(i)}</div>`).join("")}</div>` : `<dl class="rows">${s.linhas.map((l) => `<div class="row"><dt>${esc(l.label)}</dt><dd>${esc(l.value)}</dd></div>`).join("")}</dl>`}</section>`;
  const p = m.plano;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>Relatório de atendimento — ${esc(m.pet)}</title><style>${css}</style></head><body><article style="--accent:${m.cor}"><header class="hero"><div class="brand">${img(m.logoBuffer, "logo", "Logotipo do estabelecimento")}<div><h2>${esc(m.empresa)}</h2>${m.contato ? `<div>${esc(m.contato)}</div>` : ""}${m.endereco ? `<div>${esc(m.endereco)}</div>` : ""}</div><div class="meta">${esc(m.data)}${m.id ? `<br>Atendimento #${esc(m.id)}` : ""}</div></div><h1>Relatório de atendimento</h1><div>Um cuidado especial em cada detalhe.</div></header><main class="content"><div class="pet">${img(m.petFoto, "avatar", "Foto de " + m.pet)}<div><h2>${esc(m.pet)}</h2>${m.raca ? `<div class="muted">${esc(m.raca)}</div>` : ""}${m.tutor ? `<div class="muted">Tutor: ${esc(m.tutor)}</div>` : ""}<span class="badge">${esc(m.estado)}</span></div>${p ? `<div class="plan-name">${esc(p.nome)}<br><small>Cliente de plano</small></div>` : ""}</div>${m.horarios.length ? `<div class="times">${m.horarios.map((h) => `<div class="time"><small class="muted">${esc(h.label)}</small><strong>${esc(h.value)}</strong></div>`).join("")}</div>` : ""}${m.profissional || m.duracao ? `<p class="muted">${[m.profissional ? "Profissional: " + esc(m.profissional) : "", m.duracao ? "Duração: " + esc(m.duracao) : ""].filter(Boolean).join(" · ")}</p>` : ""}${m.secoes.map(section).join("")}${p ? `<section class="box"><h3>Seu pacote de cuidados · ${esc(p.nome)}</h3><div class="stats"><div><strong>${p.total}</strong>Contratados</div><div><strong>${p.usados}</strong>Utilizados</div><div><strong>${p.restantes}</strong>Restantes</div></div><div class="progress"><i style="width:${p.porcentagem}%"></i></div>${p.itens.map((i) => `<div class="fine">${esc(i.nome)}: ${i.consumida} de ${i.quantidade} utilizados · ${Math.max(0, i.quantidade - i.consumida)} disponíveis</div>`).join("")}${p.fim ? `<div class="row"><span>Validade</span><span>${esc(p.fim)}</span></div>` : ""}${p.proximo ? `<div class="row"><span>Próximo atendimento</span><strong>${esc(p.proximo)}</strong></div>` : ""}</section>` : ""}${m.fotos.length ? `<section class="box"><h3>Momentos do atendimento</h3><div class="photos">${m.fotos.map((f) => `<figure>${img(f.bytes, "", "Fotografia do atendimento")}<figcaption>${esc(f.titulo)}</figcaption></figure>`).join("")}</div></section>` : ""}</main><footer class="footer"><p>${esc(m.agradecimento)}</p><p>${esc(m.empresa)} · Relatório de atendimento</p><small class="fine">Gerado através do PetHub</small></footer></article></body></html>`;
}
async function carregar(s, emp, id) {
  const a = await s.proprio(s.m.Atendimento, emp, id);
  if (!["concluido", "estornado"].includes(a.estado))
    throw V.falha("Finalize o atendimento antes de gerar o relatório.", 409);
  const stored = V.json(a.relatorio);
  const r = {
    ...stored,
    checkin: stored.checkin || V.json(a.checkin),
    checkout: stored.checkout || V.json(a.checkout),
    chegada: stored.chegada || a.chegada,
    saida: stored.saida || a.saida,
    estado: a.estado,
    agendamentoId: stored.agendamentoId || a.agendamento_id,
  };
  const identidade = await require("../services/identidadeEmpresaPDF")
    .criarServico({
      Empresa: s.ERP.Empresa,
      lerMidia: s.midias
        ? (empresa, ref) => s.midias.ler(empresa, ref)
        : undefined,
    })
    .carregarIdentidade({ user: { empresaId: emp } });
  if (!r.empresa) r.empresa = identidade.nomeEmpresa;
  if (!r.pet || !r.tutor) {
    try {
      const pet = await s.proprio(s.ERP.Pet, emp, a.pet_id);
      const cli = await s.proprio(s.ERP.Cliente, emp, a.cliente_id);
      r.pet ||= pet.nome;
      r.tutor ||= cli.nome;
      r.raca ||= pet.raca;
      r.fotoPet ||= pet.foto_url || pet.foto;
    } catch (e) {
      if (e.status !== 404) throw e;
    }
  }
  const cfg = await s.config(emp, undefined, false);
  const fotos = [];
  let total = 0;
  async function normalizar(bytes) {
    return require("sharp")(bytes, { limitInputPixels: 25000000 })
      .rotate()
      .resize({
        width: 1400,
        height: 1400,
        fit: "inside",
        withoutEnlargement: true,
      })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 82 })
      .toBuffer();
  }
  // Referências de fotos são lidas pelo armazenamento autenticado da empresa, nunca por HTTP externo.
  for (const [titulo, refs] of [
    ["Chegada", r.checkin?.fotos],
    ["Após o atendimento", r.checkout?.fotos],
    ["Pet", r.fotoPet ? [r.fotoPet] : []],
  ]) {
    for (const ref of (cfg.fotos === false
      ? []
      : Array.isArray(refs)
        ? refs
        : []
    ).slice(0, 4)) {
      try {
        let f;
        // Fotos antigas do pet também podem estar incorporadas no próprio cadastro.
        // A referência vem do snapshot autenticado, e é rasterizada antes da exportação.
        if (
          titulo === "Pet" &&
          typeof ref === "string" &&
          /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=\r\n]+$/.test(ref)
        ) {
          if (ref.length > 12 * 1024 * 1024) continue;
          const bytes = Buffer.from(ref.slice(ref.indexOf(",") + 1), "base64");
          if (bytes.length > 8 * 1024 * 1024) continue;
          f = { bytes, tipo: "image/jpeg" };
        } else {
          if (!s.midias) continue;
          f = await s.midias.ler(emp, ref);
        }
        if (!f.tipo?.startsWith("image/")) continue;
        const bytes = await normalizar(f.bytes);
        total += bytes.length;
        if (total > 12 * 1024 * 1024)
          throw V.falha(
            "As imagens do relatório excedem o limite de exportação.",
            413,
          );
        fotos.push({ titulo, bytes });
      } catch (e) {
        if (e.status === 413)
          throw e; /* Imagens indisponíveis não quebram relatórios antigos. */
      }
    }
  }
  const logoBuffer =
    identidade.origem === "empresa" && identidade.logoBuffer
      ? await normalizar(identidade.logoBuffer)
      : null;
  return { a, r, m: modelo({ relatorio: r, logoBuffer, fotos }) };
}
module.exports = { modelo, html, carregar, esc, css, fonts };
