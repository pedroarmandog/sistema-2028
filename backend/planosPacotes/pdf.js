"use strict";
const PDFDocument = require("pdfkit");
async function gerar({ relatorio: r, logoBuffer, fotos = [] }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
        size: "A4",
        margin: 42,
        info: {
          Title: "Relatório de Atendimento",
          Author: r.empresa || "PetHub",
        },
      }),
      chunks = [];
    doc.on("data", (x) => chunks.push(x));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    const width = 511,
      acento = /^#[0-9a-f]{6}$/i.test(r.cor || "") ? r.cor : "#ffaa33";
    const espaco = (h) => {
      if (doc.y + h > 770) {
        doc.addPage();
        doc.y = 42;
      }
    };
    function titulo(s) {
      espaco(38);
      doc
        .moveDown(0.6)
        .fillColor("#172c40")
        .font("Helvetica-Bold")
        .fontSize(12)
        .text(s)
        .moveDown(0.5);
    }
    function linha(label, value) {
      if (value == null || value === "") return;
      espaco(38);
      doc.fillColor("#607080").font("Helvetica").fontSize(9).text(label);
      doc
        .fillColor("#223344")
        .fontSize(10)
        .text(String(value), { width })
        .moveDown(0.5);
    }
    if (logoBuffer) {
      try {
        doc.image(logoBuffer, 42, 42, { fit: [64, 48] });
        doc.y = 45;
        doc.x = 118;
      } catch {
        doc.x = 42;
      }
    }
    doc
      .fillColor("#172c40")
      .font("Helvetica-Bold")
      .fontSize(18)
      .text(r.empresa || "Estabelecimento");
    if (r.contato)
      doc
        .font("Helvetica")
        .fontSize(9)
        .fillColor("#607080")
        .text(r.contato, { width: 435 });
    doc.x = 42;
    doc.y = Math.max(doc.y, 105);
    doc.moveTo(42, doc.y).lineTo(553, doc.y).strokeColor("#dbe3ea").stroke();
    doc.moveDown().fontSize(21).text("Relatório de Atendimento");
    linha(
      "Data",
      new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Sao_Paulo",
        dateStyle: "long",
      }).format(new Date(r.data + "T12:00:00Z")),
    );
    titulo(r.pet);
    linha("Tutor", r.tutor);
    linha("Raça", r.raca);
    linha("Profissional", r.profissional);
    const quando = (d) =>
      d
        ? new Intl.DateTimeFormat("pt-BR", {
            timeZone: "America/Sao_Paulo",
            dateStyle: "short",
            timeStyle: "short",
          }).format(new Date(d))
        : null;
    linha("Check-in", quando(r.chegada));
    linha("Check-out", quando(r.saida));
    titulo("Serviços realizados");
    for (const s of r.executados || []) {
      espaco(25);
      doc
        .fillColor("#14834a")
        .fontSize(11)
        .text(
          "• " + s.nome + (s.quantidade > 1 ? " (" + s.quantidade + ")" : ""),
        )
        .moveDown(0.4);
    }
    for (const [nome, dados] of [
      ["Condições registradas na chegada", r.checkin],
      ["Observações do profissional", r.checkout],
    ]) {
      const campos = Object.entries(dados || {}).filter(
        ([k, v]) => !["fotos", "checklist"].includes(k) && v,
      );
      if (campos.length || (dados?.checklist || []).length) {
        titulo(nome);
        const labels = {
          pelagem: "Pelagem",
          nos: "Nós",
          parasitas: "Parasitas aparentes",
          comportamento: "Comportamento",
          ocorrencias: "Ocorrências",
          observacoesTutor: "Informações do tutor",
          cuidados: "Cuidados especiais",
          pertences: "Pertences",
          observacoes: "Observações",
          recomendacoes: "Recomendações",
        };
        for (const [k, v] of campos) linha(labels[k] || k, v);
        for (const item of dados.checklist || []) linha("Registro", item);
      }
    }
    if (r.plano) {
      titulo("Seu pacote de cuidados — " + r.plano.nome);
      for (const it of r.plano.itens) {
        espaco(68);
        doc.fillColor("#223344").fontSize(11).text(it.nome);
        doc
          .fontSize(10)
          .text(
            it.consumida +
              " de " +
              it.quantidade +
              " utilizados · " +
              (it.quantidade - it.consumida) +
              " disponíveis",
          );
        const y = doc.y + 5;
        doc.roundedRect(42, y, width, 7, 3).fill("#e3e7eb");
        if (it.consumida > 0)
          doc
            .roundedRect(
              42,
              y,
              width * Math.min(it.consumida / it.quantidade, 1),
              7,
              3,
            )
            .fill(acento);
        doc.y = y + 19;
      }
      linha("Vencimento", r.plano.fim.split("-").reverse().join("/"));
      if (r.plano.proximo)
        linha(
          "Próximo atendimento",
          r.plano.proximo.data.split("-").reverse().join("/") +
            " às " +
            r.plano.proximo.hora,
        );
    }
    for (const f of fotos) {
      espaco(205);
      titulo(f.titulo);
      try {
        const y = doc.y;
        doc.image(f.bytes, 42, y, { fit: [230, 170] });
        doc.y = y + 180;
      } catch {
        linha("Foto", "Não foi possível apresentar esta foto.");
      }
    }
    espaco(70);
    doc
      .moveDown()
      .strokeColor("#dbe3ea")
      .moveTo(42, doc.y)
      .lineTo(553, doc.y)
      .stroke();
    doc
      .moveDown()
      .font("Helvetica")
      .fontSize(9)
      .fillColor("#607080")
      .text(r.agradecimento || "Obrigado pela confiança!", { align: "center" });
    doc.end();
  });
}
async function documento(s, emp, id, { salvar = true } = {}) {
  const a = await s.proprio(s.m.Atendimento, emp, id);
  if (!["concluido", "estornado"].includes(a.estado))
    throw require("./validacao").falha(
      "Finalize o atendimento antes de gerar o relatório.",
      409,
    );
  if (a.pdf && s.midias) return s.midias.ler(emp, a.pdf);
  const identidade =
    await require("../services/identidadeEmpresaPDF").carregarIdentidade({
      user: { empresaId: emp },
    });
  const r = require("./validacao").json(a.relatorio),
    cfg = await s.config(emp, undefined, false),
    fotos = [];
  if (cfg.fotos && s.midias) {
    for (const [titulo, refs] of [
      ["Chegada", r.checkin?.fotos],
      ["Após o atendimento", r.checkout?.fotos],
      ["Pet", r.fotoPet ? [r.fotoPet] : []],
    ])
      for (const ref of refs || []) {
        try {
          const f = await s.midias.ler(emp, ref);
          if (f.tipo.startsWith("image/")) {
            const bytes = await require("sharp")(f.bytes, {
              limitInputPixels: 25000000,
            })
              .rotate()
              .jpeg({ quality: 88 })
              .toBuffer();
            fotos.push({ titulo, bytes });
          }
        } catch {}
      }
  }
  const bytes = await gerar({
    relatorio: r,
    logoBuffer: identidade.origem === "empresa" ? identidade.logoBuffer : null,
    fotos,
  });
  if (salvar && s.midias) {
    const f = await s.midias.salvar(emp, bytes, "pacotes-relatorios", {
      imagem: false,
      publico: false,
    });
    await a.update({ pdf: f.url });
  }
  return { bytes, tipo: "application/pdf" };
}
module.exports = { gerar, documento };
