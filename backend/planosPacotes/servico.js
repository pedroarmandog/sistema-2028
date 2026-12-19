"use strict";
const crypto = require("node:crypto"),
  { Op } = require("sequelize"),
  V = require("./validacao"),
  { modelos } = require("./modelos");
const padrao = {
  checkin: ["Pelagem", "Comportamento", "Cuidados especiais", "Pertences"],
  checkout: [
    "Banho realizado",
    "Tosa realizada",
    "Hidratação",
    "Escovação",
    "Corte de unhas",
    "Higienização dos ouvidos",
    "Escovação dental",
    "Desembolo",
  ],
  autoRelatorio: false,
  fotos: true,
  agradecimento: "Obrigado por confiar nos cuidados do seu pet à nossa equipe!",
  mensagemRelatorio:
    "Olá, {cliente}! O atendimento de {pet} foi finalizado. Confira os cuidados de hoje no relatório em anexo.",
  mensagemRenovacao:
    "Olá, {cliente}! O plano {plano} de {pet} vence em {vencimento}. Restam {restantes} serviços. Vamos renovar?",
  lembretes: [],
  hora: "09:00",
  capacidade: 1,
  duracao: 60,
};
const uuid = () => crypto.randomUUID();
function criar({
  ERP,
  agora = () => new Date(),
  midias,
  aposAgenda = async () => {},
}) {
  const db = ERP.sequelize,
    m = modelos(db),
    agenda = require("../services/clientePortal/agenda");
  let preparada = 0;
  const trans = (emp, fn) => agenda.serializar(ERP, emp, fn),
    opts = (t) => ({ transaction: t, logging: false });
  async function disponivel() {
    if (preparada > Date.now()) return true;
    try {
      await m.Config.findAll({ limit: 0, logging: false });
      preparada = Date.now() + 30000;
      return true;
    } catch (e) {
      if (
        /no such table|doesn't exist|unknown table/i.test(
          e.original?.message || e.message,
        )
      )
        return false;
      throw e;
    }
  }
  async function config(emp, t, exigir = true) {
    if (!(await disponivel()))
      throw V.falha("Prepare o módulo com preparar-planos-pacotes.js.", 503);
    const c = await m.Config.findByPk(emp, opts(t));
    if (exigir && (!c?.liberado || !c.ativo))
      throw V.falha(
        "Planos e Pacotes não está habilitado para esta empresa.",
        403,
      );
    return { registro: c, ...padrao, ...V.json(c?.dados) };
  }
  // Planos representam serviços: não movimentam produtos no estoque.
  // Bases anteriores ao granel podem não ter a marca auxiliar nas vendas.
  let esquemaVenda;
  async function camposVendaContrato(t) {
    if (!esquemaVenda || esquemaVenda.ate <= Date.now()) {
      const colunas = await db
        .getQueryInterface()
        .describeTable(ERP.Venda.getTableName(), opts(t));
      const campo =
        ERP.Venda.rawAttributes.estoqueProcessado?.field || "estoqueProcessado";
      esquemaVenda = {
        ate: Date.now() + 30000,
        estoque: Object.keys(colunas).some(
          (k) => k.toLowerCase() === campo.toLowerCase(),
        ),
      };
    }
    return [
      "id",
      "empresa_id",
      "clienteId",
      "cliente",
      "data",
      "itens",
      "totais",
      "totalPago",
      "pagamentos",
      "status",
      "observacoes",
      "createdAt",
      "updatedAt",
      ...(esquemaVenda.estoque ? ["estoqueProcessado"] : []),
    ];
  }
  async function proprio(M, emp, id, t) {
    // A validação de um serviço só precisa destes campos. SELECT * também
    // consultava colunas opcionais de imagens/metadados ausentes em bases legadas.
    const r = await M.findOne({
      where: { id, empresa_id: emp },
      ...opts(t),
      ...(M === ERP.Produto
        ? { attributes: ["id", "nome", "tipo", "preco"] }
        : M === ERP.Venda
          ? {
              attributes: [
                "id",
                "empresa_id",
                "totalPago",
                "pagamentos",
                "status",
              ],
            }
          : {}),
    });
    if (!r) throw V.falha("Registro não encontrado nesta empresa.", 404);
    return r;
  }
  const audit = async (emp, ator, acao, ref, dados, t) => {
    const row = await m.Evento.create(
      {
        id: uuid(),
        empresa_id: emp,
        usuario_id: ator || null,
        acao,
        referencia: String(ref),
        dados,
      },
      opts(t),
    );
    if (["checkin", "checkout", "renovacao"].includes(acao) && t)
      t.afterCommit(() => {
        setImmediate(() =>
          require("../relacionamento").obter()?.acordar?.(emp),
        );
      });
    return row;
  };
  async function profissional(emp, id, t) {
    if (!id) return "";
    const p = await proprio(ERP.Profissional, emp, V.inteiro(id), t);
    if (p.status && p.status !== "ativo")
      throw V.falha("Profissional inativo.");
    return p.nome;
  }
  async function salvarPlano(emp, b, id, ator) {
    return trans(emp, async (t) => {
      await config(emp, t);
      const nome = V.texto(b.nome, 160);
      if (!nome) throw V.falha("Informe o nome do plano.");
      if (!Array.isArray(b.itens) || !b.itens.length || b.itens.length > 100)
        throw V.falha("Selecione os serviços inclusos.");
      const itens = [];
      for (const it of b.itens) {
        const p = await proprio(ERP.Produto, emp, V.texto(it.servicoId, 64), t);
        if (!/^servi[cç]o$/i.test(p.tipo || ""))
          throw V.falha("Escolha um serviço existente em Itens.");
        if (itens.some((x) => x.servicoId === p.id))
          throw V.falha("Serviço duplicado.");
        itens.push({
          servicoId: p.id,
          nome: p.nome,
          quantidade: V.inteiro(it.quantidade, 1, 1000),
          preco: V.moeda(p.preco || 0),
          duracao: V.inteiro(it.duracao || 60, 5, 720),
        });
      }
      const dados = {
        itens,
        normal: V.moeda(itens.reduce((a, x) => a + x.quantidade * x.preco, 0)),
        instrucoes: V.texto(b.instrucoes, 4000),
        frequencia: V.texto(b.frequencia || "semanal", 40),
        cicloCobranca: V.inteiro(b.cicloCobranca || b.validade, 1, 3650),
      };
      const values = {
        nome,
        descricao: V.texto(b.descricao, 4000),
        valor: V.moeda(b.valor),
        validade: V.inteiro(b.validade, 1, 3650),
        renovavel: b.renovavel !== false,
        ativo: b.ativo !== false,
        dados,
      };
      const row = id ? await proprio(m.Plano, emp, id, t) : null;
      if (row && b.cicloCobranca == null && V.json(row.dados).cicloCobranca)
        values.dados.cicloCobranca = V.json(row.dados).cicloCobranca;
      const out = row
        ? await row.update(values, opts(t))
        : await m.Plano.create(
            { id: uuid(), empresa_id: emp, ...values },
            opts(t),
          );
      await audit(
        emp,
        ator,
        id ? "plano_editado" : "plano_criado",
        out.id,
        { modelo: values },
        t,
      );
      return out;
    });
  }
  async function previa(emp, b, t, opcoes = {}) {
    const cfg = await config(emp, t),
      p = await proprio(m.Plano, emp, b.planoId, t);
    if (!p.ativo) throw V.falha("Plano inativo.");
    const pet = await proprio(ERP.Pet, emp, V.inteiro(b.petId), t),
      cli = await proprio(ERP.Cliente, emp, V.inteiro(b.clienteId), t);
    if (Number(pet.cliente_id) !== cli.id)
      throw V.falha("O pet não pertence ao cliente.");
    const inicio = V.dia(b.inicio),
      fim = b.fim ? V.dia(b.fim) : V.somar(inicio, p.validade - 1);
    if (fim < inicio || fim > V.somar(inicio, 3650))
      throw V.falha("Validade inválida.");
    const dados = V.json(p.dados),
      it = dados.itens.find((x) => x.servicoId === b.recorrencia?.servicoId),
      datas = V.recorrencia(b.recorrencia, inicio, fim, {
        saldo: it?.quantidade,
      });
    if (datas.length && (!it || datas.length > it.quantidade))
      throw V.falha("Ocorrências excedem o saldo contratado.");
    const prof = await profissional(emp, b.recorrencia?.profissionalId, t);
    const disponibilidade = [];
    // Reaproveita as regras da agenda quando a empresa já as configurou.
    // Limites comerciais do portal (antecedência/horizonte) não limitam o ERP.
    let expediente;
    const PortalConfig = db.models.ClientePortalConfig;
    if (
      b.recorrencia?.automatico &&
      PortalConfig &&
      db.__clientePortalDisponivel !== false
    ) {
      try {
        const row = await PortalConfig.findByPk(emp, opts(t));
        const regras = V.json(row?.regras);
        if (row?.ativo && regras.dias?.length && regras.duracaoPadrao)
          expediente = {
            ...row.get({ plain: true }),
            regras: { ...regras, antecedencia: 0, horizonte: 3650 },
          };
      } catch (e) {
        if (
          e.original?.code !== "ER_NO_SUCH_TABLE" &&
          !/no such table/i.test(e.original?.message || "")
        )
          throw e;
      }
    }
    for (const dt of datas) {
      try {
        if (expediente) {
          try {
            await agenda
              .criarAgenda({
                ERP,
                m: {},
                agora: () => new Date(dt.data + "T00:00:00-03:00"),
              })
              .validar(
                expediente,
                {
                  petId: pet.id,
                  data: dt.data,
                  hora: dt.hora,
                  servicoId: it.servicoId,
                  profissionalId: b.recorrencia?.profissionalId,
                },
                {
                  ...opts(t),
                  portalServico: {
                    id: it.servicoId,
                    duracao: it.duracao,
                    profissionalNome: prof,
                    profissional: b.recorrencia?.profissionalId,
                  },
                  portalAgenda: [],
                },
              );
          } catch (e) {
            if ([400, 409].includes(e.status)) e.publica = true;
            throw e;
          }
        }
        try {
          await conflito(
            emp, pet.id, dt.data, dt.hora, it.duracao, prof, cfg, null, t,
          );
          disponibilidade.push({ ...dt, disponivel: true, bloqueante: false });
        } catch (e) {
          // Na contratação/renovação, coincidências informam a equipe sem bloquear.
          // Os demais usos de conflito (como editar um atendimento) permanecem iguais.
          if (e.status !== 409) throw e;
          disponibilidade.push({
            ...dt, disponivel: false, bloqueante: false,
            motivo: "Já existem agendamentos neste intervalo. " + e.message,
          });
        }
      } catch (e) {
        if (!opcoes.detalhada || ![400, 409].includes(e.status)) throw e;
        disponibilidade.push({ ...dt, disponivel: false, bloqueante: true, motivo: e.message });
      }
    }
    const resumo = {
      totalServicos: dados.itens.reduce((n, x) => n + Number(x.quantidade), 0),
      servicoRecorrente: it?.nome || null,
      quantidadeServico: Number(it?.quantidade || 0),
      agendamentos: datas.length,
      limitadoPeloSaldo: !!(
        b.recorrencia?.automatico &&
        it &&
        b.recorrencia.tipo !== "personalizada" &&
        V.recorrencia({ ...b.recorrencia, ajustes: undefined }, inicio, fim, {
          saldo: 1000,
        }).length > Number(it.quantidade)
      ),
      saldoSemAgendar: Math.max(0, Number(it?.quantidade || 0) - datas.length),
      valor: b.valor == null ? Number(p.valor) : V.moeda(b.valor),
      cicloCobranca: dados.cicloCobranca || p.validade,
      referenciaCobranca: V.somar(inicio, dados.cicloCobranca || p.validade),
      proximaRenovacao: p.renovavel ? V.somar(fim, 1) : null,
    };
    const previaHash = crypto
      .createHash("sha256")
      .update(
        JSON.stringify({
          plano: p.id,
          itens: dados.itens,
          inicio,
          fim,
          datas,
          resumo,
        }),
      )
      .digest("hex");
    return {
      plano: p,
      cliente: cli,
      pet,
      inicio,
      fim,
      itens: dados.itens.map((x) => ({ ...x, consumida: 0 })),
      datas,
      profissional: prof,
      disponibilidade,
      resumo,
      previaHash,
      disponivel: disponibilidade.every((x) => x.disponivel),
      podeConfirmar: disponibilidade.every((x) => !x.bloqueante),
    };
  }
  async function conflito(
    emp,
    pet,
    data,
    hora,
    duracao,
    prof,
    cfg,
    ignorar,
    t,
  ) {
    const start = new Date(data + "T00:00:00-03:00"),
      min = (h) =>
        Number(String(h).slice(0, 2)) * 60 + Number(String(h).slice(3, 5));
    const rows = await ERP.Agendamento.findAll({
      where: {
        empresa_id: emp,
        status: { [Op.notIn]: ["cancelado", "concluido"] },
        dataAgendamento: {
          [Op.gte]: start,
          [Op.lt]: new Date(+start + 86400000),
        },
        ...(ignorar ? { id: { [Op.ne]: ignorar } } : {}),
      },
      ...opts(t),
    });
    const ini = min(hora),
      fim = ini + duracao;
    const sobre = rows.filter((a) => {
      const ds =
        V.json(a.servicos, []).reduce(
          (n, x) =>
            n + Number(x.meta?.pacoteDuracao || x.meta?.portalDuracao || 0),
          0,
        ) || cfg.duracao;
      return ini < min(a.horario) + ds && fim > min(a.horario);
    });
    if (sobre.some((a) => a.petId === pet || (prof && a.profissional === prof)))
      throw V.falha(
        "Conflito de horário: pet ou profissional já reservado em " +
          data +
          ".",
        409,
      );
    const pontos = [
      [ini, 1],
      [fim, -1],
    ];
    for (const a of sobre) {
      const d =
        V.json(a.servicos, []).reduce(
          (n, x) =>
            n + Number(x.meta?.pacoteDuracao || x.meta?.portalDuracao || 0),
          0,
        ) || cfg.duracao;
      pontos.push(
        [Math.max(ini, min(a.horario)), 1],
        [Math.min(fim, min(a.horario) + d), -1],
      );
    }
    let n = 0;
    for (const [, q] of pontos.sort((a, b) => a[0] - b[0] || a[1] - b[1]))
      if ((n += q) > cfg.capacidade)
        throw V.falha(
          "Capacidade de atendimento atingida em " + data + ".",
          409,
        );
    await agenda.protegerReserva(
      ERP,
      {
        empresa_id: emp,
        petId: pet,
        dataAgendamento: start,
        horario: hora,
        profissional: prof,
        servicos: [{ meta: { portalDuracao: duracao } }],
      },
      ignorar,
      t,
    );
  }
  async function contratar(emp, b, ator) {
    return trans(emp, async (t) => {
      await config(emp, t);
      const chave = V.texto(b.chave, 100);
      if (!/^[a-z0-9_-]{8,100}$/i.test(chave))
        throw V.falha("Identificador da operação ausente.");
      const old = await m.Contrato.findOne({
        where: { empresa_id: emp, chave },
        ...opts(t),
      });
      const hash = crypto
        .createHash("sha256")
        .update(JSON.stringify({ ...b, chave: undefined }))
        .digest("hex");
      if (old) {
        if (V.json(old.dados).hash !== hash)
          throw V.falha("Operação já utilizada com outros dados.", 409);
        return old;
      }
      const ant = b.anteriorId
        ? await proprio(m.Contrato, emp, b.anteriorId, t)
        : null;
      if (ant && (ant.estado !== "ativo" || !V.json(ant.dados).renovavel))
        throw V.falha("Contrato indisponível para renovação.", 409);
      const pr = await previa(emp, b, t);
      if (b.previaHash && b.previaHash !== pr.previaHash)
        throw V.falha(
          "O plano ou as datas mudaram. Confira novamente a prévia.",
          409,
        );
      if (ant && pr.inicio <= ant.fim && b.encerrarAnterior !== true)
        throw V.falha(
          "Para renovar antes do vencimento, confirme o encerramento antecipado do ciclo anterior.",
          409,
        );
      if (ant && (ant.pet_id !== pr.pet.id || ant.cliente_id !== pr.cliente.id))
        throw V.falha("Renovação deve manter cliente e pet.");
      const valor = b.valor == null ? Number(pr.plano.valor) : V.moeda(b.valor),
        c = await m.Contrato.create(
          {
            id: uuid(),
            empresa_id: emp,
            cliente_id: pr.cliente.id,
            pet_id: pr.pet.id,
            plano_id: pr.plano.id,
            anterior_id: ant?.id || null,
            inicio: pr.inicio,
            fim: pr.fim,
            valor,
            chave,
            dados: {
              nome: pr.plano.nome,
              descricao: pr.plano.descricao,
              instrucoes: V.json(pr.plano.dados).instrucoes,
              frequencia: V.json(pr.plano.dados).frequencia,
              cicloCobranca: pr.resumo.cicloCobranca,
              referenciaCobranca: pr.resumo.referenciaCobranca,
              proximaRenovacao: pr.resumo.proximaRenovacao,
              recorrencia: b.recorrencia,
              avisosAgendamento: pr.disponibilidade.filter((x) => !x.disponivel && !x.bloqueante),

              cliente: pr.cliente.nome,
              pet: pr.pet.nome,
              renovavel: pr.plano.renovavel,
              itens: pr.itens,
              hash,
              observacoes: V.texto(b.observacoes, 4000),
            },
          },
          opts(t),
        );
      // Uma venda e um recebível representam a contratação. O consumo nunca cria receita.
      const forma = V.texto(b.formaPagamento || "A combinar", 100),
        pago = b.pago === true ? valor : 0,
        parcelas = V.inteiro(b.parcelas || 1, 1, 36);
      if (parcelas > 1 && pago)
        throw V.falha(
          "Contrate parcelado como pendente e confirme cada parcela ao receber.",
        );
      const venda = await ERP.Venda.create(
        {
          empresa_id: emp,
          clienteId: pr.cliente.id,
          cliente: pr.cliente.nome,
          data: agora(),
          itens: [
            {
              nome: pr.plano.nome,
              descricao: pr.plano.nome,
              tipo: "plano",
              produto: { nome: pr.plano.nome, tipo: "plano" },
              quantidade: 1,
              valorUnitario: valor,
              preco: valor,
              total: valor,
              origemPacote: c.id,
            },
          ],
          totais: {
            ...require("../../frontend/components/venda-calculos").calcularTotais(
              [
                {
                  ...require("../../frontend/components/venda-calculos").calcularItem(
                    1,
                    valor,
                    0,
                  ),
                },
              ],
            ),
            subtotal: valor,
            total: valor,
            totalGeral: valor,
          },
          totalPago: pago,
          pagamentos: pago
            ? [
                {
                  forma,
                  valor: pago,
                  data: agora(),
                  origem: "pacote",
                  usuarioId: ator,
                },
              ]
            : [],
          status: pago || valor === 0 ? "pago" : "pendente",
          observacoes: "Plano e pacote: " + c.id,
          estoqueProcessado: true,
        },
        { ...opts(t), fields: await camposVendaContrato(t) },
      );
      let primeiro = null;
      for (let i = 0; i < parcelas; i++) {
        const cent = Math.round(valor * 100),
          base = Math.floor(cent / parcelas),
          v = (base + (i < cent % parcelas ? 1 : 0)) / 100,
          r = await ERP.ContaReceber.create(
            {
              empresa_id: emp,
              clienteId: pr.cliente.id,
              clienteNome: pr.cliente.nome,
              descricao: pr.plano.nome,
              categoria: "Planos e Pacotes",
              valor: v,
              valorPago: pago ? v : 0,
              status: pago || v === 0 ? "pago" : "pendente",
              dataEmissao: V.hoje(agora()),
              dataVencimento: V.somar(pr.inicio, 30 * i),
              dataPagamento: pago ? V.hoje(agora()) : null,
              formaPagamento: forma,
              parcelas,
              parcelaNumero: i + 1,
              documentoOrigem: "pacote:" + c.id,
            },
            opts(t),
          );
        primeiro ??= r.id;
      }
      await c.update({ venda_id: venda.id, receber_id: primeiro }, opts(t));
      for (const dt of pr.datas) {
        const it = pr.itens.find((x) => x.servicoId === dt.servicoId);
        const ag = await ERP.Agendamento.create(
          {
            empresa_id: emp,
            petId: pr.pet.id,
            dataAgendamento: new Date(dt.data + "T" + dt.hora + ":00-03:00"),
            horario: dt.hora,
            profissional: pr.profissional,
            servico: it.nome,
            servicos: [itemAgenda(it, c)],
            valor: 0,
            status: "agendado",
          },
          opts(t),
        );
        await vincular(
          emp,
          c,
          ag,
          [{ servicoId: it.servicoId, quantidade: 1 }],
          t,
        );
        t.afterCommit(() => {
          // O agendamento já está persistido. Não retornar a Promise do Marketing:
          // ele usa a mesma fila por empresa e aguardaria esta contratação terminar.
          setImmediate(() => {
            Promise.resolve()
              .then(() => aposAgenda(ag, emp))
              .catch((e) => {
                console.warn(
                  "[Planos e Pacotes] Sincronização de lembrete pendente:",
                  e.name,
                );
              });
          });
        });
      }
      if (ant) {
        await ant.update(
          {
            estado: "renovado",
            dados: {
              ...V.json(ant.dados),
              encerradoEm: pr.inicio <= ant.fim ? pr.inicio : null,
            },
          },
          opts(t),
        );
        await cancelarSaidas(emp, ant.id, t);
        await cancelarFuturos(emp, ant.id, t, pr.inicio);
      }
      await audit(
        emp,
        ator,
        ant ? "renovacao" : "contratacao",
        c.id,
        { valor, pago, parcelas },
        t,
      );
      return c;
    });
  }
  function itemAgenda(it, c, q = 1) {
    return {
      id: it.servicoId,
      nome: it.nome,
      quantidade: q,
      valor: 0,
      unitario: it.preco,
      total: 0,
      desconto: 100,
      meta: { pacoteContrato: c.id, pacoteDuracao: it.duracao },
    };
  }
  async function vincular(emp, c, ag, itens, t) {
    if (ag.petId !== c.pet_id)
      throw V.falha("Pet incompatível com o contrato.");
    const dados = V.json(c.dados),
      data = V.hoje(new Date(ag.dataAgendamento));
    if (
      !["ativo", "renovado"].includes(c.estado) ||
      data < c.inicio ||
      data > c.fim ||
      (dados.encerradoEm && data >= dados.encerradoEm) ||
      ag.status === "concluido" ||
      ag.status === "cancelado"
    )
      throw V.falha("Contrato ou agendamento indisponível.", 409);
    const reservas = await m.Vinculo.findAll({
      where: { empresa_id: emp, contrato_id: c.id },
      ...opts(t),
    });
    for (const it of itens) {
      const s = dados.itens.find((s) => s.servicoId === it.servicoId);
      if (!s) throw V.falha("Serviço não incluído no plano.");
      let reservada = 0;
      for (const r of reservas) {
        const a = await proprio(ERP.Agendamento, emp, r.agendamento_id, t);
        if (a.status !== "cancelado" && a.status !== "concluido")
          reservada += V.json(r.itens, [])
            .filter((x) => x.servicoId === it.servicoId)
            .reduce((n, x) => n + x.quantidade, 0);
      }
      if (
        s.quantidade - s.consumida - reservada <
        V.inteiro(it.quantidade, 1, 1000)
      )
        throw V.falha(
          "Saldo já consumido ou reservado em outros atendimentos.",
          409,
        );
    }
    return m.Vinculo.create(
      {
        id: uuid(),
        empresa_id: emp,
        contrato_id: c.id,
        agendamento_id: ag.id,
        itens,
      },
      opts(t),
    );
  }
  async function ligar(emp, agId, b, ator) {
    return trans(emp, async (t) => {
      await config(emp, t);
      const c = await proprio(m.Contrato, emp, b.contratoId, t),
        ag = await proprio(ERP.Agendamento, emp, agId, t);
      if (
        await m.Vinculo.findOne({
          where: { empresa_id: emp, agendamento_id: ag.id },
          ...opts(t),
        })
      )
        throw V.falha("Agendamento já vinculado.", 409);
      const itens = (b.itens || []).map((x) => ({
        servicoId: V.texto(x.servicoId, 64),
        quantidade: V.inteiro(x.quantidade),
      }));
      if (
        !itens.length ||
        new Set(itens.map((x) => x.servicoId)).size !== itens.length
      )
        throw V.falha("Selecione serviços sem duplicidade.");
      const anteriores = V.json(ag.servicos, []);
      for (const it of itens) {
        const linhas = anteriores.filter(
          (x) =>
            String(
              x.id || x.produtoId || x.produto?.id || x.nome || x.produto?.nome,
            ) === it.servicoId,
        );
        if (
          linhas.length !== 1 ||
          Number(linhas[0].quantidade || 1) !== it.quantidade
        )
          throw V.falha("Serviço/quantidade deve corresponder ao agendamento.");
      }
      await vincular(emp, c, ag, itens, t);
      const ss = anteriores.map((x) => {
        const it = itens.find(
          (i) =>
            i.servicoId ===
            String(
              x.id || x.produtoId || x.produto?.id || x.nome || x.produto?.nome,
            ),
        );
        return it
          ? itemAgenda(
              V.json(c.dados).itens.find((i) => i.servicoId === it.servicoId),
              c,
              it.quantidade,
            )
          : x;
      });
      await ag.update(
        {
          servicos: ss,
          valor: V.moeda(
            ss.reduce(
              (n, x) =>
                n +
                Number(
                  x.total ?? Number(x.valor || 0) * Number(x.quantidade || 1),
                ),
              0,
            ),
          ),
        },
        opts(t),
      );
      await audit(
        emp,
        ator,
        "agendamento_vinculado",
        ag.id,
        { contrato: c.id },
        t,
      );
      return ag;
    });
  }
  async function fotos(emp, b) {
    for (const ref of b.fotos || []) {
      if (!midias || !(await midias.buscar(emp, ref)))
        throw V.falha("Foto não pertence à empresa.");
    }
  }
  async function atendimento(emp, ag, t) {
    let a = await m.Atendimento.findOne({
      where: { empresa_id: emp, agendamento_id: ag.id },
      ...opts(t),
    });
    if (!a) {
      const pet = await proprio(ERP.Pet, emp, ag.petId, t);
      await proprio(ERP.Cliente, emp, pet.cliente_id, t);
      a = await m.Atendimento.create(
        {
          id: uuid(),
          empresa_id: emp,
          agendamento_id: ag.id,
          pet_id: pet.id,
          cliente_id: pet.cliente_id,
        },
        opts(t),
      );
    }
    return a;
  }
  async function checkin(emp, id, b, ator) {
    return trans(emp, async (t) => {
      await config(emp, t);
      const ag = await proprio(ERP.Agendamento, emp, id, t);
      if (["cancelado", "concluido"].includes(ag.status))
        throw V.falha("Atendimento encerrado.", 409);
      const a = await atendimento(emp, ag, t),
        dados = V.campos(b);
      await fotos(emp, dados);
      const prof = await profissional(emp, b.profissionalId, t);
      await a.update(
        {
          chegada: a.chegada || agora(),
          checkin: { ...V.json(a.checkin), ...dados },
        },
        opts(t),
      );
      await require("../services/agendaOperacao").registrar(
        ERP,
        ag,
        { status: "checkin" },
        t,
        agora,
      );
      await ag.update(
        { status: "checkin", ...(prof ? { profissional: prof } : {}) },
        opts(t),
      );
      await audit(emp, ator, "checkin", a.id, {}, t);
      return a;
    });
  }
  async function fechar(emp, ag, b, ator, t) {
    const cfg = await config(emp, t),
      a = await atendimento(emp, ag, t);
    if (a.estado === "concluido") return a;
    if (a.estado === "estornado" || ag.status === "cancelado")
      throw V.falha("Atendimento cancelado ou com consumo estornado.", 409);
    if (V.hoje(new Date(ag.dataAgendamento)) > V.hoje(agora()))
      throw V.falha(
        "Reagende para a data real do atendimento antes de finalizar uma ocorrência futura.",
        409,
      );
    const prof = await profissional(emp, b.profissionalId, t);
    if (prof) await ag.update({ profissional: prof }, opts(t));
    const out = V.campos(b);
    await fotos(emp, out);
    const link = await m.Vinculo.findOne({
        where: { empresa_id: emp, agendamento_id: ag.id },
        ...opts(t),
      }),
      c = link ? await proprio(m.Contrato, emp, link.contrato_id, t) : null;
    let itens = b.executados;
    if (!Array.isArray(itens) || !itens.length || itens.length > 100)
      throw V.falha("Confirme os serviços efetivamente realizados.");
    itens = itens.map((x) => ({
      servicoId: V.texto(x.servicoId, 64),
      quantidade: V.inteiro(x.quantidade, 1, 1000),
    }));
    if (new Set(itens.map((x) => x.servicoId)).size !== itens.length)
      throw V.falha("Serviço executado duplicado.");
    const servicos = V.json(ag.servicos, []);
    const executados = [];
    let snapshot = null;
    if (c) {
      if (
        !["ativo", "renovado"].includes(c.estado) ||
        (V.json(c.dados).encerradoEm &&
          V.hoje(agora()) >= V.json(c.dados).encerradoEm) ||
        V.hoje(agora()) < c.inicio ||
        V.hoje(agora()) > c.fim
      )
        throw V.falha("Plano vencido, cancelado ou ainda não iniciado.", 409);
      snapshot = structuredClone(V.json(c.dados));
    }
    for (const it of itens) {
      const linha = servicos.find(
        (x) =>
          String(
            x.id || x.produtoId || x.produto?.id || x.nome || x.produto?.nome,
          ) === it.servicoId,
      );
      if (!linha || it.quantidade > Number(linha.quantidade || 1))
        throw V.falha("Serviço executado não corresponde ao agendamento.");
      executados.push({
        nome: V.texto(linha.nome || linha.produto?.nome),
        quantidade: it.quantidade,
      });
      const incluido =
        link &&
        V.json(link.itens, []).find((x) => x.servicoId === it.servicoId);
      if (!incluido) continue;
      const s = snapshot.itens.find((x) => x.servicoId === it.servicoId);
      if (
        !s ||
        it.quantidade > incluido.quantidade ||
        s.quantidade - s.consumida < it.quantidade
      )
        throw V.falha("Consumo superior ao saldo disponível.", 409);
      s.consumida += it.quantidade;
      await m.Consumo.create(
        {
          id: uuid(),
          empresa_id: emp,
          contrato_id: c.id,
          atendimento_id: a.id,
          agendamento_id: ag.id,
          servico_id: it.servicoId,
          quantidade: it.quantidade,
          saldo_apos: s.quantidade - s.consumida,
          usuario_id: ator || null,
          profissional: V.texto(ag.profissional, 160),
        },
        opts(t),
      );
    }
    if (c) await c.update({ dados: snapshot }, opts(t));
    const pet = await proprio(ERP.Pet, emp, ag.petId, t),
      cli = await proprio(ERP.Cliente, emp, pet.cliente_id, t);
    const empRow = await ERP.Empresa.findByPk(emp, opts(t));
    const proximo = c ? await proxima(emp, c.id, ag.id, t) : null;
    const preferencias = ator
      ? V.json(
          (
            await ERP.Usuario.findByPk(ator, {
              ...opts(t),
              attributes: ["preferencias"],
            })
          )?.preferencias,
        )
      : {};
    const cores = Object.values(preferencias.systemColors || {})
      .flat()
      .find((x) => x?.var === "--color-primary")?.hex;
    const relatorio = {
      empresa: empRow.nomeFantasia || empRow.nome || empRow.razaoSocial,
      contato: [empRow.telefone, empRow.email].filter(Boolean).join(" · "),
      endereco: typeof empRow.endereco === "string" ? empRow.endereco : [empRow.endereco?.logradouro, empRow.endereco?.numero, empRow.endereco?.bairro, empRow.endereco?.cidade, empRow.endereco?.estado].filter(Boolean).join(", "),
      agendamentoId: ag.id,
      iniciadoEm: V.json(a.checkin).iniciadoEm || null,
      prontoEm: V.json(a.checkin).prontoEm || null,
      cor: V.json(cfg.registro?.dados).corRelatorio || cores || "#ffaa33",
      tutor: cli.nome,
      pet: pet.nome,
      fotoPet: pet.foto_url || pet.foto || null,
      raca: pet.raca || "",
      profissional: ag.profissional || "",
      data: V.hoje(agora()),
      chegada: a.chegada,
      saida: agora(),
      checkin: V.json(a.checkin),
      checkout: out,
      executados,
      plano: c
        ? { nome: snapshot.nome, itens: snapshot.itens, fim: c.fim, proximo }
        : null,
      agradecimento: cfg.agradecimento,
    };
    await a.update(
      { checkout: out, saida: agora(), estado: "concluido", relatorio },
      opts(t),
    );
    await ag.update({ status: "concluido" }, opts(t));
    await audit(emp, ator, "checkout", a.id, { contrato: c?.id || null }, t);
    if (cfg.autoRelatorio)
      await saida(emp, "relatorio:" + a.id, "relatorio", a.id, agora(), {}, t);
    return a;
  }
  async function checkout(emp, id, b, ator) {
    return trans(emp, async (t) => {
      const ag = await proprio(ERP.Agendamento, emp, id, t);
      // O botão de cobrança pode concluir um atendimento integralmente coberto
      // sem criar outra venda. Conferir os valores atuais dentro da transação.
      if (b.semCobranca === true) {
        const link = await m.Vinculo.findOne({
          where: { empresa_id: emp, agendamento_id: ag.id },
          ...opts(t),
        });
        const servicos = V.json(ag.servicos, []);
        if (!link || !servicos.some((x) => x.meta?.pacoteContrato === link.contrato_id))
          throw V.falha("Este atendimento não está vinculado a um plano.", 409);
        if (
          V.moeda(ag.valor ?? 0) !== 0 ||
          servicos.some((x) => V.moeda(x.total ?? Number(x.valor || 0) * Number(x.quantidade || 1)) !== 0)
        )
          throw V.falha("Há adicionais a cobrar. Atualize o atendimento e realize o pagamento antes do checkout.", 409);
      }
      return fechar(emp, ag, b, ator, t);
    });
  }
  async function integrar(ag, values, t, ator) {
    const antigos = V.json(ag.servicos, []),
      marcados = antigos.filter((x) => x?.meta?.pacoteContrato);
    if (!marcados.length) return;
    await config(ag.empresa_id, t);
    const link = await m.Vinculo.findOne({
      where: { empresa_id: ag.empresa_id, agendamento_id: ag.id },
      ...opts(t),
    });
    if (!link) throw V.falha("Vínculo do plano precisa ser conferido.", 409);
    const c = await proprio(m.Contrato, ag.empresa_id, link.contrato_id, t);
    if (values.petId && values.petId !== ag.petId)
      throw V.falha("Não troque o pet de atendimento vinculado a plano.");
    if (
      ag.status === "concluido" &&
      values.status &&
      values.status !== "concluido"
    )
      throw V.falha(
        "Estorne o consumo no módulo de planos antes de alterar a finalização.",
        409,
      );
    if (values.servicos) {
      for (const item of marcados) {
        const r = values.servicos.find(
          (x) =>
            String(
              x.id || x.produtoId || x.produto?.id || x.nome || x.produto?.nome,
            ) === String(item.id),
        );
        if (
          !r ||
          r.meta?.pacoteContrato !== c.id ||
          Number(r.total) !== 0 ||
          Number(r.quantidade || 1) !== Number(item.quantidade || 1)
        )
          throw V.falha(
            "Altere os serviços cobertos pelo módulo de planos.",
            409,
          );
      }
    }
    const extrasParaCobranca = V.moeda(
      (values.servicos || antigos)
        .filter((x) => !x.meta?.pacoteContrato)
        .reduce(
          (n, x) =>
            n +
            Number(x.total ?? Number(x.valor || 0) * Number(x.quantidade || 1)),
          0,
        ),
    );
    if (values.valor != null && V.moeda(values.valor) > extrasParaCobranca)
      throw V.falha(
        "O pacote já possui cobrança própria. O valor do agendamento deve refletir somente adicionais.",
        409,
      );
    const final = { ...ag.toJSON(), ...values },
      data = V.hoje(new Date(final.dataAgendamento));
    if (
      !["cancelado", "concluido"].includes(final.status) &&
      (data < c.inicio ||
        data > c.fim ||
        !["ativo", "renovado"].includes(c.estado) ||
        (V.json(c.dados).encerradoEm && data >= V.json(c.dados).encerradoEm))
    )
      throw V.falha("Agendamento fora da validade do plano.", 409);
    if (values.status === "concluido") {
      const extra = V.moeda(
        antigos
          .filter((x) => !x.meta?.pacoteContrato)
          .reduce((n, x) => n + Number(x.total || 0), 0),
      );
      if (V.moeda(values.totalPago ?? ag.totalPago ?? 0) > extra)
        throw V.falha(
          "O pacote já possui cobrança própria. Confira os adicionais.",
        );
      await fechar(
        ag.empresa_id,
        ag,
        {
          executados: antigos.map((x) => ({
            servicoId: String(
              x.id || x.produtoId || x.produto?.id || x.nome || x.produto?.nome,
            ),
            quantidade: Number(x.quantidade || 1),
          })),
        },
        ator,
        t,
      );
    } else if (values.status === "checkin") {
      const a = await atendimento(ag.empresa_id, ag, t);
      if (!a.chegada) await a.update({ chegada: agora() }, opts(t));
    } else if (
      values.dataAgendamento ||
      values.horario ||
      values.profissional
    ) {
      const cfg = await config(ag.empresa_id, t),
        dur = marcados.reduce(
          (n, x) => n + Number(x.meta.pacoteDuracao || 60),
          0,
        );
      await conflito(
        ag.empresa_id,
        ag.petId,
        data,
        String(final.horario).slice(0, 5),
        dur,
        final.profissional,
        cfg,
        ag.id,
        t,
      );
    }
  }
  async function proxima(emp, id, ignorar, t) {
    const links = await m.Vinculo.findAll({
      where: { empresa_id: emp, contrato_id: id },
      ...opts(t),
    });
    const ids = links.map((x) => x.agendamento_id).filter((x) => x !== ignorar);
    if (!ids.length) return null;
    const a = await ERP.Agendamento.findOne({
      where: {
        empresa_id: emp,
        id: { [Op.in]: ids },
        status: { [Op.notIn]: ["cancelado", "concluido"] },
        dataAgendamento: { [Op.gte]: agora() },
      },
      order: [["dataAgendamento", "ASC"]],
      ...opts(t),
    });
    return a
      ? {
          id: a.id,
          data: V.hoje(new Date(a.dataAgendamento)),
          hora: String(a.horario).slice(0, 5),
        }
      : null;
  }
  async function cancelarSaidas(emp, ref, t) {
    const rows = await m.Saida.findAll({
      where: {
        empresa_id: emp,
        referencia: ref,
        tipo: "renovacao",
        estado: { [Op.notIn]: ["enviado", "cancelado"] },
      },
      ...opts(t),
    });
    for (const x of rows) {
      if (x.envio_id)
        await ERP.EnvioAgendado.update(
          { status: "cancelado" },
          {
            where: {
              id: x.envio_id,
              empresaId: emp,
              status: { [Op.in]: ["pendente", "erro"] },
            },
            ...opts(t),
          },
        );
      await x.update({ estado: "cancelado" }, opts(t));
    }
  }
  async function cancelarFuturos(emp, id, t, desde) {
    const links = await m.Vinculo.findAll({
      where: { empresa_id: emp, contrato_id: id },
      ...opts(t),
    });
    for (const l of links) {
      const a = await proprio(ERP.Agendamento, emp, l.agendamento_id, t);
      if (
        (!desde || V.hoje(new Date(a.dataAgendamento)) >= desde) &&
        !["concluido", "cancelado"].includes(a.status)
      )
        await a.update({ status: "cancelado" }, opts(t));
    }
  }
  async function cancelar(emp, id, ator) {
    return trans(emp, async (t) => {
      await config(emp, t);
      const c = await proprio(m.Contrato, emp, id, t);
      if (c.estado === "renovado") throw V.falha("Contrato já renovado.", 409);
      await c.update({ estado: "cancelado" }, opts(t));
      await cancelarSaidas(emp, id, t);
      await cancelarFuturos(emp, id, t);
      await audit(
        emp,
        ator,
        "contrato_cancelado",
        id,
        { financeiro: "preservado para conciliação" },
        t,
      );
      return c;
    });
  }
  async function estornar(emp, id, b, ator) {
    const motivo = V.texto(b.justificativa, 1000);
    if (motivo.length < 5) throw V.falha("Informe a justificativa do estorno.");
    return trans(emp, async (t) => {
      await config(emp, t);
      const r = await proprio(m.Consumo, emp, id, t);
      if (r.estornado) return r;
      const c = await proprio(m.Contrato, emp, r.contrato_id, t),
        d = structuredClone(V.json(c.dados)),
        it = d.itens.find((x) => x.servicoId === r.servico_id);
      if (!it || it.consumida < r.quantidade)
        throw V.falha("Saldo inconsistente. Confira o histórico.", 409);
      it.consumida -= r.quantidade;
      await c.update({ dados: d }, opts(t));
      await r.update({ estornado: true, justificativa: motivo }, opts(t));
      const a = await proprio(m.Atendimento, emp, r.atendimento_id, t);
      await a.update({ estado: "estornado" }, opts(t));
      await audit(
        emp,
        ator,
        "consumo_estornado",
        id,
        { justificativa: motivo },
        t,
      );
      return r;
    });
  }
  async function receber(emp, id, b, ator) {
    return trans(emp, async (t) => {
      await config(emp, t);
      const c = await proprio(m.Contrato, emp, id, t),
        r = await proprio(
          ERP.ContaReceber,
          emp,
          V.inteiro(b.receberId || c.receber_id),
          t,
        );
      if (r.documentoOrigem !== "pacote:" + c.id || c.estado === "cancelado")
        throw V.falha("Recebível incompatível ou contrato cancelado.", 409);
      const chave = V.texto(b.chave, 100);
      if (!/^[a-z0-9_-]{8,100}$/i.test(chave))
        throw V.falha("Identificador do recebimento ausente.");
      const todos = await m.Evento.findAll({
        where: { empresa_id: emp, acao: "recebimento", referencia: c.id },
        ...opts(t),
      });
      const anterior = todos.find((x) => V.json(x.dados).chave === chave);
      if (anterior) {
        const d = V.json(anterior.dados);
        if (d.receberId !== r.id || d.valor !== V.moeda(b.valor))
          throw V.falha("Recebimento já utilizado com outros dados.", 409);
        return r;
      }
      const delta = V.moeda(b.valor),
        novo = V.moeda(Number(r.valorPago) + delta);
      if (!delta || novo > Number(r.valor))
        throw V.falha("Recebimento excede o saldo ou está zerado.");
      const forma = V.texto(b.formaPagamento || r.formaPagamento, 100);
      if (!forma) throw V.falha("Informe a forma de pagamento.");
      await r.update(
        {
          valorPago: novo,
          status: novo === Number(r.valor) ? "pago" : "parcial",
          dataPagamento: V.hoje(agora()),
          formaPagamento: forma,
        },
        opts(t),
      );
      const venda = await proprio(ERP.Venda, emp, c.venda_id, t),
        total = V.moeda(Number(venda.totalPago) + delta);
      await venda.update(
        {
          totalPago: total,
          status: total === Number(c.valor) ? "pago" : "parcial",
          pagamentos: [
            ...V.json(venda.pagamentos, []),
            {
              forma,
              valor: delta,
              data: agora(),
              origem: "pacote",
              usuarioId: ator,
            },
          ],
        },
        opts(t),
      );
      await audit(
        emp,
        ator,
        "recebimento",
        id,
        { chave, receberId: r.id, valor: delta },
        t,
      );
      return r;
    });
  }
  async function saida(emp, chave, tipo, ref, data, dados, t) {
    return (
      await m.Saida.findOrCreate({
        where: { empresa_id: emp, chave },
        defaults: {
          id: uuid(),
          empresa_id: emp,
          chave,
          tipo,
          referencia: ref,
          data,
          dados,
        },
        ...opts(t),
      })
    )[0];
  }
  async function solicitarRelatorio(emp, id, ator, chave) {
    return trans(emp, async (t) => {
      await config(emp, t);
      const a = await proprio(m.Atendimento, emp, id, t);
      if (a.estado !== "concluido")
        throw V.falha("Relatório disponível após finalizar.", 409);
      const key = V.texto(chave, 100);
      if (!/^[a-z0-9_-]{8,100}$/i.test(key))
        throw V.falha("Identificador de envio ausente.");
      await audit(emp, ator, "relatorio_solicitado", id, {}, t);
      return saida(
        emp,
        "manual:" + id + ":" + key,
        "relatorio",
        id,
        agora(),
        {},
        t,
      );
    });
  }
  async function detalhe(emp, id) {
    await config(emp);
    const c = await proprio(m.Contrato, emp, id),
      venda = await proprio(ERP.Venda, emp, c.venda_id);
    return {
      ...c.toJSON(),
      situacao: situacao(c, venda),
      financeiro: {
        total: Number(c.valor),
        pago: Number(venda.totalPago),
        pendente: V.moeda(Number(c.valor) - Number(venda.totalPago)),
      },
      recebiveis: await ERP.ContaReceber.findAll({
        where: { empresa_id: emp, documentoOrigem: "pacote:" + id },
        order: [["parcelaNumero", "ASC"]],
      }),
      consumos: await m.Consumo.findAll({
        where: { empresa_id: emp, contrato_id: id },
        order: [["createdAt", "DESC"]],
      }),
      agendamentos: await m.Vinculo.findAll({
        where: { empresa_id: emp, contrato_id: id },
      }),
      proximo: await proxima(emp, id),
    };
  }
  function situacao(c, v) {
    if (c.estado !== "ativo") return c.estado;
    if (V.hoje(agora()) > c.fim) return "vencido";
    if (v && Number(v.totalPago) < Number(c.valor))
      return "aguardando_pagamento";
    if (V.json(c.dados).itens.every((x) => x.consumida >= x.quantidade))
      return "esgotado";
    if (c.fim <= V.somar(V.hoje(agora()), 7)) return "proximo_vencimento";
    return "ativo";
  }
  async function listar(emp, q = {}) {
    await config(emp);
    const where = { empresa_id: emp };
    for (const [k, col] of [
      ["clienteId", "cliente_id"],
      ["petId", "pet_id"],
      ["planoId", "plano_id"],
    ])
      if (q[k]) where[col] = q[k];
    if (q.inicio || q.fim)
      where.inicio = {
        ...(q.inicio ? { [Op.gte]: V.dia(q.inicio) } : {}),
        ...(q.fim ? { [Op.lte]: V.dia(q.fim) } : {}),
      };
    const rows = await m.Contrato.findAll({
      where,
      order: [["createdAt", "DESC"]],
    });
    const out = [];
    for (const c of rows) {
      const v = await proprio(ERP.Venda, emp, c.venda_id);
      out.push({
        ...c.toJSON(),
        situacao: situacao(c, v),
        pago: Number(v.totalPago),
      });
    }
    return out.filter((x) => !q.situacao || x.situacao === q.situacao);
  }
  return {
    ERP,
    db,
    m,
    agora,
    midias,
    opts,
    trans,
    config,
    disponivel,
    proprio,
    audit,
    salvarPlano,
    previa,
    contratar,
    ligar,
    checkin,
    checkout,
    integrar,
    estornar,
    cancelar,
    receber,
    saida,
    solicitarRelatorio,
    detalhe,
    listar,
    conflito,
    situacao,
    profissional,
  };
}
module.exports = { criar, padrao };
