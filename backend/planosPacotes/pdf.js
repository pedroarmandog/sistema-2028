"use strict";
const PDFDocument = require("pdfkit");
const R = require("./relatorio");
async function gerar(input) {
  const m = input.secoes ? input : R.modelo(input);
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
        size: "A4",
        margin: 36,
        info: { Title: "Relatório de Atendimento", Author: m.empresa },
      }),
      chunks = [];
    doc.registerFont("ReportRegular", R.fonts.regular);
    doc.registerFont("ReportBold", R.fonts.bold);
    doc.on("data", (x) => chunks.push(x));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    const left = 36,
      width = 523,
      end = 799;
    let y = 36;
    const space = (h) => {
      if (y + h > end) {
        doc.addPage();
        y = 36;
      }
    };
    const text = (
      s,
      x,
      top,
      w = width,
      size = 10,
      color = "#243b4b",
      bold = false,
    ) => {
      doc
        .font(bold ? "ReportBold" : "ReportRegular")
        .fontSize(size)
        .fillColor(color);
      doc.text(String(s), x, top, { width: w, lineGap: 3 });
      return doc.y;
    };
    const height = (s, w = width, size = 10, bold = false) =>
      doc
        .font(bold ? "ReportBold" : "ReportRegular")
        .fontSize(size)
        .heightOfString(String(s), { width: w, lineGap: 3 });
    function heading(title, reserva = 110) {
      space(reserva);
      y += 16;
      y = text(title, left, y, width, 12, "#19384b", true) + 10;
    }
    function paragraph(label, value) {
      if (!value) return;
      const lw = 150,
        vw = width - lw - 24,
        h = Math.max(height(label, lw, 9), height(value, vw, 10)) + 20;
      // Long notes are split into paragraphs instead of drawing over the page edge.
      if (h > 650) {
        space(45);
        y = text(label, left, y, width, 10, "#617784", true) + 7;
        const words = String(value).split(/\s+/);
        let line = "";
        for (const word of words) {
          if (height(line + " " + word, width - 24) > 80 && line) {
            space(height(line, width - 24) + 15);
            y = text(line, left + 12, y, width - 24) + 10;
            line = word;
          } else line += (line ? " " : "") + word;
        }
        if (line) {
          space(height(line, width - 24) + 15);
          y = text(line, left + 12, y, width - 24) + 12;
        }
        return;
      }
      space(h);
      doc.roundedRect(left, y, width, h, 8).fill("#f5f7fa");
      text(label, left + 12, y + 10, lw, 9, "#617784");
      text(value, left + lw + 12, y + 10, vw, 10);
      y += h + 6;
    }
    function image(bytes, x, top, w, h) {
      if (!bytes) return false;
      try {
        doc.image(bytes, x, top, {
          fit: [w, h],
          align: "center",
          valign: "center",
        });
        return true;
      } catch {
        return false;
      }
    }
    const brandHeight = Math.max(
      108,
      height(m.empresa, width - 115, 18, true) + 70,
    );
    doc.roundedRect(left, y, width, brandHeight, 12).fill("#19384b");
    doc.rect(left, y, width, 5).fill(m.cor);
    const hasLogo = image(m.logoBuffer, left + 14, y + 18, 56, 48),
      brandX = left + (hasLogo ? 84 : 18);
    text(
      m.empresa,
      brandX,
      y + 18,
      width - (brandX - left) - 18,
      18,
      "#ffffff",
      true,
    );
    const meta = [m.data, m.id ? "Atendimento #" + m.id : ""]
      .filter(Boolean)
      .join(" · ");
    text(
      meta,
      brandX,
      y + brandHeight - 42,
      width - (brandX - left) - 18,
      8,
      "#d8e4ed",
    );
    y += brandHeight + 18;
    y =
      text("Relatório de atendimento", left, y, width, 23, "#19384b", true) + 5;
    y =
      text(
        "Um cuidado especial em cada detalhe.",
        left,
        y,
        width,
        9,
        "#617784",
      ) + 18;
    space(95);
    const petY = y,
      hasPet = image(m.petFoto, left, petY, 66, 66),
      px = left + (hasPet ? 80 : 0);
    y = text(m.pet, px, petY, width - (px - left), 19, "#19384b", true) + 3;
    for (const value of [m.raca, m.tutor ? "Tutor: " + m.tutor : "", m.estado])
      if (value) y = text(value, px, y, width - (px - left), 9, "#617784") + 2;
    y = Math.max(y, petY + (hasPet ? 76 : 0)) + 6;
    if (m.horarios.length) {
      space(62);
      const gap = 8,
        w = (width - gap * (m.horarios.length - 1)) / m.horarios.length;
      m.horarios.forEach((h, i) => {
        const x = left + i * (w + gap);
        doc.roundedRect(x, y, w, 54, 8).fill("#f2f5f9");
        text(h.label, x + 10, y + 9, w - 20, 8, "#617784");
        text(h.value, x + 10, y + 25, w - 20, 14, "#19384b", true);
      });
      y += 67;
    }
    if (m.profissional) paragraph("Profissional responsável", m.profissional);
    if (m.duracao) paragraph("Duração do atendimento", m.duracao);
    for (const s of m.secoes) {
      heading(s.titulo);
      if (s.tipo === "servicos") {
        for (let i = 0; i < s.itens.length; i += 2) {
          const w = (width - 10) / 2,
            items = s.itens.slice(i, i + 2),
            h = Math.max(...items.map((v) => height(v, w - 22, 10))) + 20;
          space(h);
          items.forEach((v, j) => {
            const x = left + j * (w + 10);
            doc.roundedRect(x, y, w, h, 7).fill("#edf8f3");
            text(v, x + 11, y + 10, w - 22, 10, "#256d48");
          });
          y += h + 7;
        }
      } else for (const l of s.linhas) paragraph(l.label, l.value);
    }
    if (m.plano) {
      const p = m.plano;
      heading("Seu pacote de cuidados — " + p.nome, 150);
      space(88);
      doc.roundedRect(left, y, width, 74, 10).fill("#f5f0fa");
      [
        [p.total, "Contratados"],
        [p.usados, "Utilizados"],
        [p.restantes, "Restantes"],
      ].forEach(([v, l], i) => {
        const x = left + (i * width) / 3;
        text(v, x + 14, y + 12, width / 3 - 28, 21, "#7952a3", true);
        text(l, x + 14, y + 40, width / 3 - 28, 9, "#617784");
      });
      y += 88;
      for (const i of p.itens)
        paragraph(
          i.nome,
          i.consumida +
            " de " +
            i.quantidade +
            " utilizados · " +
            Math.max(0, i.quantidade - i.consumida) +
            " disponíveis",
        );
      space(16);
      doc.roundedRect(left, y, width, 6, 3).fill("#e9dff4");
      if (p.porcentagem > 0)
        doc
          .roundedRect(left, y, (width * p.porcentagem) / 100, 6, 3)
          .fill(m.cor);
      y += 20;
      if (p.fim) paragraph("Validade do pacote", p.fim);
      if (p.proximo) paragraph("Próximo atendimento", p.proximo);
    }
    if (m.fotos.length) {
      heading("Momentos do atendimento", 220);
      for (let i = 0; i < m.fotos.length; i += 2) {
        space(188);
        m.fotos.slice(i, i + 2).forEach((f, j) => {
          const x = left + (j * (width + 10)) / 2;
          image(f.bytes, x, y, (width - 10) / 2, 155);
          text(f.titulo, x, y + 161, (width - 10) / 2, 9, "#617784");
        });
        y += 187;
      }
    }
    const footer = [
      m.agradecimento,
      m.empresa,
      m.contato,
      m.endereco,
      "Gerado através do PetHub",
    ]
      .filter(Boolean)
      .join("\n");
    const fh = height(footer, width - 28, 9) + 26;
    space(fh + 15);
    y += 12;
    doc.roundedRect(left, y, width, fh, 10).fill("#f2f7fa");
    text(footer, left + 14, y + 13, width - 28, 9, "#617784");
    doc.end();
  });
}
async function documento(s, emp, id, { salvar = true } = {}) {
  const { a, r, m } = await R.carregar(s, emp, id);
  if (salvar && a.pdf && r.documentoVersao === 20 && s.midias)
    return s.midias.ler(emp, a.pdf);
  const bytes = await gerar(m);
  if (salvar && s.midias) {
    const f = await s.midias.salvar(emp, bytes, "pacotes-relatorios", {
      imagem: false,
      publico: false,
    });
    await a.update({
      pdf: f.url,
      relatorio: {
        ...require("./validacao").json(a.relatorio),
        documentoVersao: 20,
      },
    });
  }
  return { bytes, tipo: "application/pdf" };
}
module.exports = { gerar, documento };
