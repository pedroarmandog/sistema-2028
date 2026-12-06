"use strict";
const crypto = require("crypto"),
  PDF = require("pdfkit"),
  V = require("./validacao"),
  R = require("../planosPacotes/relatorio");
function instalar(s) {
  const { ERP, m, S } = s;
  s.emitirDocumento = async (ctx, b) => {
    V.chaves(b, [
      "chave",
      "controleId",
      "registroId",
      "tipo",
      "conteudo",
      "itens",
      "confirmacaoResponsabilidade",
      "liberarAnexos",
    ]);
    return s.trans(ctx.empresaId, async (t) => {
      const vet = await S.veterinario(ctx, t),
        key = V.chave(b.chave),
        old = await m.Documento.findOne({
          where: { empresa_id: ctx.empresaId, chave: key },
          ...s.opts(t),
        });
      if (old) {
        if (old.tipo !== b.tipo || old.registro_id !== (b.registroId || null))
          throw V.falha("Chave já utilizada para outro documento.", 409);
        const existing = await s.controle(ctx, b.controleId, t);
        if (existing.ag.id !== old.agendamento_id)
          throw V.falha("Chave já utilizada em outro atendimento.", 409);
        return { id: old.id, tipo: old.tipo, compartilhado: old.compartilhado };
      }
      const { ctl, ag } = await s.controle(ctx, b.controleId, t),
        { pet, cliente } = await S.paciente(ctx.empresaId, ctl.pet_id, t);
      const kinds = [
        "receita",
        "solicitacao_exame",
        "carteira_vacinacao",
        "atestado_vacinacao",
        "atestado_saude",
        "relatorio",
        "termo_consentimento",
        "termo_responsabilidade",
        "encaminhamento",
      ];
      if (!kinds.includes(b.tipo)) throw V.falha("Documento não suportado.");
      if (b.confirmacaoResponsabilidade !== true)
        throw V.falha(
          "O médico-veterinário deve revisar e confirmar o conteúdo antes da emissão.",
        );
      const itens = [];
      if (b.tipo === "receita") {
        if (!Array.isArray(b.itens) || !b.itens.length || b.itens.length > 30)
          throw V.falha("Adicione os medicamentos prescritos.");
        for (const input of b.itens) {
          const item = V.objeto(input);
          V.texto(item.nome, 180, true);
          if (
            item.classificacao !== "comum" ||
            item.classificacaoConferida !== true
          )
            throw V.falha(
              "Controle especial ou classificação não conferida: emissão por receita comum indisponível. Utilize o procedimento específico aplicável.",
            );
          const custom = await m.Cadastro.findAll({
            where: {
              empresa_id: ctx.empresaId,
              tipo: "medicamento",
              [require("sequelize").Op.or]: [
                { nome: item.nome },
                ...(item.produtoId
                  ? [{ dados: { produtoId: item.produtoId } }]
                  : []),
              ],
            },
            ...s.opts(t),
          });
          if (custom.some((x) => V.json(x.dados).controlado === true))
            throw V.falha(
              "Medicamento personalizado sinalizado como controlado. Receita comum indisponível.",
            );
          const ref = require("./medicamentos-referencia.json").find(
            (r) => r.nome.toUpperCase() === item.nome.toUpperCase(),
          );
          if (ref?.controleInformativo === "Sim")
            throw V.falha(
              "O catálogo sinaliza controle especial. Não é permitida emissão por receita comum.",
            );
          if (item.produtoId) {
            const prod = await S.proprio(
              ERP.Produto,
              ctx.empresaId,
              String(item.produtoId),
              t,
            );
            if (
              ["sim", "true", "1"].includes(
                String(prod.controlado).toLowerCase(),
              )
            )
              throw V.falha("Produto controlado não pode usar receita comum.");
          }
          for (const k of [
            "dose",
            "unidade",
            "via",
            "frequencia",
            "duracao",
            "quantidade",
          ])
            V.texto(String(item[k] || ""), 200, true);
          itens.push(item);
        }
      }
      let record = null;
      if (b.registroId) {
        record = await s.lerRegistro(ctx, b.registroId, t);
        if (record.idx.pet_id !== pet.id || record.idx.agendamento_id !== ag.id)
          throw V.falha("Documento de outro atendimento.", 404);
      }
      if (
        b.liberarAnexos === true &&
        (!record ||
          record.idx.tipo !== "exame" ||
          record.idx.estado !== "revisado")
      )
        throw V.falha("A liberação de anexos exige um exame revisado.");
      const identidade = await require("../services/identidadeEmpresaPDF")
        .criarServico({
          Empresa: ERP.Empresa,
          lerMidia: (emp, ref) => s.midias.ler(emp, ref),
        })
        .carregarIdentidade({ user: { empresaId: ctx.empresaId } });
      const tipoTitulo = {
        receita: "Receita veterinária",
        solicitacao_exame: "Solicitação de exames",
        carteira_vacinacao: "Carteira de vacinação",
        atestado_vacinacao: "Atestado de vacinação",
        atestado_saude: "Atestado de saúde",
        relatorio: "Relatório clínico",
        termo_consentimento: "Termo de consentimento",
        termo_responsabilidade: "Termo de responsabilidade",
        encaminhamento: "Encaminhamento veterinário",
      };
      const snapshot = {
        tipo: b.tipo,
        titulo: tipoTitulo[b.tipo],
        empresa: {
          nome: identidade.nomeEmpresa,
          cnpj: identidade.empresa.cnpj || "",
          telefone: identidade.empresa.telefone || "",
          endereco: identidade.empresa.endereco || "",
        },
        paciente: {
          id: pet.id,
          nome: pet.nome,
          especie: pet.especie,
          raca: pet.raca,
          genero: pet.genero,
          nascimento: pet.data_nascimento,
        },
        responsavel: {
          nome: cliente.nome,
          telefone: cliente.telefone,
          cpf: cliente.cpf,
          endereco: cliente.endereco,
        },
        profissional: vet,
        data: s.agora().toISOString(),
        agendamentoId: ag.id,
        itens,
        conteudo: V.texto(b.conteudo || "", 20000),
        registro: record?.row || null,
        liberarAnexos: b.liberarAnexos === true,
      };
      if (b.tipo === "carteira_vacinacao") {
        const entries = [];
        let pagina = 1;
        while (true) {
          const result = await s.listarRegistros(ctx, {
            petId: pet.id,
            tipo: "vacina",
            limite: 100,
            pagina,
          });
          entries.push(...result.linhas);
          if (entries.length >= result.total) break;
          if (pagina++ >= 100)
            throw V.falha(
              "Carteira excede 10 mil registros. Solicite exportação técnica.",
              413,
            );
        }
        snapshot.aplicacoes = entries
          .filter((x) => x.estado !== "cancelado")
          .map((x) => ({
            dados: x.dados,
            profissional: x.profissional,
            data: x.dataEmissao,
          }));
      }
      const id = crypto.randomUUID(),
        bytes = await gerarPDF(
          { ...snapshot, id },
          identidade.origem === "empresa" ? identidade.logoBuffer : null,
        );
      if (!s.midias)
        throw V.falha("Armazenamento persistente indisponível.", 503);
      const file = await s.midias.salvar(
        ctx.empresaId,
        bytes,
        "clinica-documentos",
        { imagem: false, publico: false },
      );
      await m.Documento.create(
        {
          id,
          empresa_id: ctx.empresaId,
          pet_id: pet.id,
          agendamento_id: ag.id,
          registro_id: b.registroId || null,
          tipo: b.tipo,
          chave: key,
          snapshot,
          arquivo: file.url,
          sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
          compartilhado: false,
          profissional_id: vet.id,
          autor_id: ctx.id,
        },
        s.opts(t),
      );
      const row = {
        id,
        tipo: "documento",
        dados: { documentoId: id, tipo: b.tipo, titulo: snapshot.titulo },
        estado: "emitido",
        versao: 1,
        dataEmissao: s.agora().toISOString(),
        profissional: vet,
        origem: "clinica2",
      };
      await s.gravarLinha(ctx.empresaId, ag, row, t);
      await m.Indice.create(
        {
          id,
          empresa_id: ctx.empresaId,
          pet_id: pet.id,
          agendamento_id: ag.id,
          controle_id: ctl.id,
          tipo: "documento",
          estado: "emitido",
          versao: 1,
          data: s.agora(),
          profissional_id: vet.id,
          chave: "documento:" + key,
        },
        s.opts(t),
      );
      await s.audit(
        ctx.empresaId,
        ctx.id,
        "documento_emitido",
        id,
        {
          sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
          tipo: b.tipo,
        },
        t,
      );
      return { id, tipo: b.tipo, compartilhado: false };
    });
  };
  s.documentos = async (ctx, q = {}) => {
    await S.permitir(ctx, "documentos");
    const pg = V.pagina(q),
      where = { empresa_id: ctx.empresaId };
    if (q.petId) {
      await S.paciente(ctx.empresaId, q.petId);
      where.pet_id = V.inteiro(q.petId);
    }
    if (q.tipo) where.tipo = V.texto(q.tipo, 32);
    const r = await m.Documento.findAndCountAll({
      where,
      attributes: [
        "id",
        "pet_id",
        "agendamento_id",
        "tipo",
        "compartilhado",
        "profissional_id",
        "createdAt",
      ],
      order: [["createdAt", "DESC"]],
      limit: pg.limit,
      offset: pg.offset,
    });
    return { total: r.count, linhas: r.rows, pagina: pg.pagina };
  };
  s.baixarDocumento = async (ctx, id) => {
    await S.permitir(ctx, "documentos");
    const d = await S.proprio(m.Documento, ctx.empresaId, id);
    const r = await s.midias.ler(ctx.empresaId, d.arquivo);
    if (crypto.createHash("sha256").update(r.bytes).digest("hex") !== d.sha256)
      throw V.falha("Integridade do documento não confere.", 409);
    await s.audit(ctx.empresaId, ctx.id, "documento_exportado", id);
    return { ...r, nome: d.tipo + "-" + id + ".pdf" };
  };
  s.compartilhar = async (ctx, id, b) =>
    s.trans(ctx.empresaId, async (t) => {
      await S.autor(ctx, t);
      if (typeof b.compartilhado !== "boolean")
        throw V.falha("Opção inválida.");
      const d = await S.proprio(m.Documento, ctx.empresaId, id, t);
      if (d.registro_id) {
        const { idx } = await s.lerRegistro(ctx, d.registro_id, t);
        if (
          b.compartilhado &&
          (idx.estado === "cancelado" ||
            (idx.tipo === "exame" &&
              idx.estado !== "revisado" &&
              d.tipo !== "solicitacao_exame"))
        )
          throw V.falha(
            "Revise o exame antes de disponibilizar o documento.",
            409,
          );
        await s.cancelarEnvios(ctx.empresaId, idx.id, t);
        if (idx.tipo === "exame" && d.tipo !== "solicitacao_exame")
          await idx.update(
            { comunicacao_data: b.compartilhado ? V.hoje(s.agora()) : null },
            s.opts(t),
          );
      }
      await d.update({ compartilhado: b.compartilhado }, s.opts(t));
      await s.audit(
        ctx.empresaId,
        ctx.id,
        b.compartilhado ? "documento_liberado" : "documento_retirado",
        id,
        {},
        t,
      );
      return { id, compartilhado: d.compartilhado };
    });
  s.exportarProntuario = async (ctx, petId) => {
    await S.permitir(ctx, "documentos");
    const vet = await S.autor(ctx),
      { pet, cliente } = await S.paciente(ctx.empresaId, petId);
    const identidade = await require("../services/identidadeEmpresaPDF")
      .criarServico({
        Empresa: ERP.Empresa,
        lerMidia: (emp, ref) => s.midias.ler(emp, ref),
      })
      .carregarIdentidade({ user: { empresaId: ctx.empresaId } });
    let pagina = 1,
      texto = [];
    do {
      const r = await s.listarRegistros(ctx, { petId, pagina, limite: 100 });
      for (const row of r.linhas) {
        texto.push(
          "Registro: " +
            row.tipo +
            " · " +
            (row.dataEmissao || row.indice.data) +
            " · " +
            (row.estado || row.indice.estado),
        );
        if (row.profissional)
          texto.push(
            row.profissional.nome +
              " · CRMV-" +
              row.profissional.uf +
              " " +
              row.profissional.crmv,
          );
        const walk = (obj, prefix = "") => {
          for (const [k, v] of Object.entries(obj || {})) {
            if (["estoqueMovimentado", "compartilhado"].includes(k)) continue;
            if (v && typeof v === "object") walk(v, prefix + k + " / ");
            else texto.push(prefix + k + ": " + V.plain(String(v ?? "")));
          }
        };
        walk(row.dados);
        texto.push("");
      }
      if (pagina * 100 >= r.total) break;
      pagina++;
      if (pagina > 100)
        throw V.falha(
          "Prontuário muito extenso. Exporte os atendimentos individualmente.",
          413,
        );
    } while (true);
    const bytes = await gerarPDF(
      {
        id: crypto.randomUUID(),
        titulo: "Cópia do prontuário clínico",
        empresa: { nome: identidade.nomeEmpresa },
        paciente: { nome: pet.nome, especie: pet.especie, raca: pet.raca },
        responsavel: { nome: cliente.nome, telefone: cliente.telefone },
        profissional: vet,
        data: s.agora().toISOString(),
        agendamentoId: "histórico do paciente " + pet.id,
        itens: [],
        conteudo: texto.join("\n"),
      },
      identidade.origem === "empresa" ? identidade.logoBuffer : null,
    );
    await s.audit(ctx.empresaId, ctx.id, "prontuario_exportado", pet.id);
    return { bytes };
  };
  s.paraTutor = async (tutor) => {
    const pets = await ERP.Pet.findAll({
      where: {
        cliente_id: tutor.clienteId,
        [require("sequelize").Op.or]: [
          { empresa_id: tutor.empresaId },
          { empresa_id: null },
        ],
      },
      attributes: ["id"],
    });
    const rows = await m.Documento.findAll({
      where: {
        empresa_id: tutor.empresaId,
        pet_id: { [require("sequelize").Op.in]: pets.map((x) => x.id) },
        compartilhado: true,
      },
      attributes: ["id", "pet_id", "tipo", "createdAt", "snapshot"],
      order: [["createdAt", "DESC"]],
      limit: 100,
    });
    return {
      documentos: rows.map((x) => ({
        id: x.id,
        pet_id: x.pet_id,
        tipo: x.tipo,
        createdAt: x.createdAt,
        arquivos: x.snapshot?.liberarAnexos
          ? (x.snapshot.registro?.arquivos || []).map((f) => ({
              id: f.id,
              nome: f.nome,
              tipo: f.tipo,
            }))
          : [],
      })),
    };
  };
  s.documentoTutor = async (tutor, id) => {
    const d = await S.proprio(m.Documento, tutor.empresaId, id),
      { pet } = await S.paciente(tutor.empresaId, d.pet_id);
    if (Number(pet.cliente_id) !== Number(tutor.clienteId) || !d.compartilhado)
      throw V.falha("Documento não disponível.", 404);
    const f = await s.midias.ler(tutor.empresaId, d.arquivo);
    if (crypto.createHash("sha256").update(f.bytes).digest("hex") !== d.sha256)
      throw V.falha("Integridade do documento não confere.", 409);
    return { ...f, nome: d.tipo + ".pdf" };
  };
  s.anexoTutor = async (tutor, id, arquivoId) => {
    const doc = await S.proprio(m.Documento, tutor.empresaId, id),
      { pet } = await S.paciente(tutor.empresaId, doc.pet_id);
    if (
      Number(pet.cliente_id) !== Number(tutor.clienteId) ||
      !doc.compartilhado ||
      doc.snapshot?.liberarAnexos !== true
    )
      throw V.falha("Anexo não disponível.", 404);
    const f = (doc.snapshot.registro?.arquivos || []).find(
      (x) => x.id === arquivoId,
    );
    if (!f) throw V.falha("Anexo não disponível.", 404);
    return { ...(await s.midias.ler(tutor.empresaId, f.ref)), nome: f.nome };
  };
}
async function gerarPDF(d, logo) {
  return new Promise((resolve, reject) => {
    const doc = new PDF({
        size: "A4",
        margin: 42,
        info: { Title: d.titulo, Author: d.empresa.nome },
      }),
      chunks = [];
    doc.registerFont("Regular", R.fonts.regular);
    doc.registerFont("Bold", R.fonts.bold);
    doc.on("data", (x) => chunks.push(x));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    let y = 42;
    const txt = (s, size = 10, bold = false) => {
      doc
        .font(bold ? "Bold" : "Regular")
        .fontSize(size)
        .fillColor("#233a4b");
      doc.text(String(s), 42, y, { width: 511, lineGap: 3 });
      y = doc.y + 8;
    };
    const space = (h) => {
      if (y + h > 770) {
        doc.addPage();
        y = 42;
      }
    };
    if (logo) {
      try {
        doc.image(logo, 42, y, { fit: [75, 55] });
        y += 60;
      } catch {}
    }
    txt(d.empresa.nome, 18, true);
    for (const value of [
      d.empresa.cnpj,
      d.empresa.telefone,
      typeof d.empresa.endereco === "string" ? d.empresa.endereco : "",
    ])
      if (value) txt(value, 9);
    txt(d.titulo, 21, true);
    txt("Documento " + d.id + " · Atendimento #" + d.agendamentoId, 8);
    txt(
      new Date(d.data).toLocaleString("pt-BR", {
        timeZone: "America/Sao_Paulo",
      }),
      9,
    );
    txt(
      "Paciente: " +
        d.paciente.nome +
        " · " +
        (d.paciente.especie || "") +
        " · " +
        (d.paciente.raca || ""),
      11,
      true,
    );
    if (d.paciente.genero || d.paciente.nascimento)
      txt(
        "Sexo: " +
          (d.paciente.genero || "Não informado") +
          " · Nascimento: " +
          (d.paciente.nascimento || "Não informado"),
        9,
      );
    txt("Responsável pelo animal: " + d.responsavel.nome);
    if (d.responsavel.cpf)
      txt("Identificação do responsável: " + d.responsavel.cpf, 9);
    if (d.responsavel.telefone) txt("Contato: " + d.responsavel.telefone);
    for (const [i, item] of d.itens.entries()) {
      space(105);
      txt(
        i +
          1 +
          ". " +
          item.nome +
          (item.concentracao ? " — " + item.concentracao : ""),
        12,
        true,
      );
      txt(
        [
          "Dose: " + item.dose + " " + item.unidade,
          "Via: " + item.via,
          "Frequência: " + item.frequencia,
          "Duração: " + item.duracao,
          "Quantidade: " + item.quantidade,
        ].join(" · "),
      );
      if (item.orientacoes) txt(item.orientacoes);
    }
    if (d.conteudo) {
      space(50);
      txt(d.conteudo);
    }
    if (d.registro) {
      space(80);
      txt(
        d.registro.tipo === "exame"
          ? "Exame solicitado"
          : "Registro relacionado",
        12,
        true,
      );
      for (const [key, label] of Object.entries({
        nome: "Exame / registro",
        laboratorio: "Laboratório",
        indicacao: "Indicação clínica",
        prioridade: "Prioridade",
        observacoes: "Observações",
        dataAplicacao: "Aplicação",
        lote: "Lote",
        validade: "Validade",
        proximaData: "Próxima aplicação",
      })) {
        const value = d.registro.dados?.[key];
        if (typeof value === "string" && value) {
          space(55);
          txt(label + ": " + value);
        }
      }
    }
    for (const a of d.aplicacoes || []) {
      space(95);
      txt(
        [
          a.dados.nome || "Registro histórico de vacinação",
          a.dados.dataAplicacao || "Aplicação sem data informada",
          "Lote: " + (a.dados.lote || "Não informado"),
          "Próxima: " + (a.dados.proximaData || "Sem programação"),
        ].join(" · "),
      );
      if (a.dados.texto) txt(a.dados.texto);
      if (a.profissional?.crmv)
        txt(
          a.profissional.nome +
            " · CRMV-" +
            a.profissional.uf +
            " " +
            a.profissional.crmv,
          9,
        );
    }
    space(115);
    y += 20;
    txt("________________________________________________");
    txt(d.profissional.nome, 12, true);
    if (d.profissional.crmv && d.profissional.uf) {
      txt(
        "Médico-veterinário · CRMV-" +
          d.profissional.uf +
          " " +
          d.profissional.crmv,
        10,
      );
      txt("Assinatura do médico-veterinário", 9);
    } else {
      txt("Responsável pela emissão da cópia do prontuário", 10);
      txt(
        "A identificação do usuário não equivale a assinatura de médico-veterinário.",
        9,
      );
    }
    txt(
      "Documento para conferência e assinatura. A geração deste arquivo não equivale a assinatura eletrônica certificada.",
      8,
    );
    doc.end();
  });
}
module.exports = { instalar, gerarPDF };
