"use strict";
const { Op } = require("sequelize"),
  crypto = require("crypto"),
  V = require("./validacao"),
  { serializar, payload } = require("../services/clientePortal/agenda");
function criar({ ERP, midias, agora = () => new Date(), comunicacao } = {}) {
  const m = require("./modelos").modelos(ERP.sequelize),
    S = require("./seguranca").criar(ERP, m),
    uuid = () => crypto.randomUUID();
  const opts = (t) => ({ transaction: t, logging: false }),
    trans = (emp, fn) => serializar(ERP, emp, fn),
    json = V.json;
  const registro = (ag, id) => json(ag.prontuario, []).find((x) => x.id === id);
  async function audit(emp, autor, acao, id, dados = {}, t) {
    await m.Auditoria.create(
      {
        id: uuid(),
        empresa_id: emp,
        autor_id: autor || null,
        acao,
        referencia: String(id),
        dados,
      },
      opts(t),
    );
  }
  async function navegacao(ctx) {
    // A existência do link não concede acesso clínico. Somente a opção de
    // ocultação da empresa controla a visibilidade; as APIs continuam protegidas.
    await S.usuario(ctx);
    const cfg = await m.Config.findOne({
      where: { empresa_id: ctx.empresaId },
    });
    const oculto = json(cfg?.dados).menuVisivel === false;
    let autorizado = true;
    try {
      await S.permitir(ctx);
    } catch (e) {
      if (e.status !== 403) throw e;
      autorizado = false;
    }
    return {
      visivel: !oculto,
      oculto,
      autorizado,
      motivo: oculto
        ? "configuracao_empresa"
        : autorizado
          ? "disponivel"
          : "sem_permissao",
    };
  }
  async function contexto(ctx) {
    await S.permitir(ctx);
    const [cfg, a] = await Promise.all([
      m.Config.findOne({ where: { empresa_id: ctx.empresaId } }),
      m.Autor.findOne({
        where: { empresa_id: ctx.empresaId, usuario_id: ctx.id, ativo: true },
      }),
    ]);
    return {
      config: cfg ? json(cfg.dados) : { menuVisivel: true, automacoes: false },
      configVersao: cfg?.versao || 0,
      veterinario: !!a,
      permissoes: json((await S.usuario(ctx)).permissoes, []),
    };
  }
  async function controle(ctx, id, t) {
    const ctl = await S.proprio(m.Controle, ctx.empresaId, id, t),
      ag = await S.proprio(
        ERP.Agendamento,
        ctx.empresaId,
        ctl.agendamento_id,
        t,
      );
    await S.paciente(ctx.empresaId, ctl.pet_id, t);
    return { ctl, ag };
  }
  async function lerRegistro(ctx, id, t) {
    const idx = await S.proprio(m.Indice, ctx.empresaId, id, t),
      ag = await S.proprio(
        ERP.Agendamento,
        ctx.empresaId,
        idx.agendamento_id,
        t,
      );
    await S.paciente(ctx.empresaId, idx.pet_id, t);
    const raw =
      idx.origem === "legado"
        ? json(ag.prontuario, [])[idx.posicao]
        : registro(ag, id);
    const row =
      idx.origem === "legado" && raw
        ? {
            ...raw,
            id: idx.id,
            tipo: idx.tipo,
            estado: "historico",
            versao: 1,
            origem: "legado",
            dados: { texto: V.plain(raw.conteudo || "") },
          }
        : raw;
    if (!row && idx.origem !== "legado_servico")
      throw V.falha(
        "Registro histórico não localizado. Reindexe os registros anteriores.",
        409,
      );
    if (idx.origem === "legado_servico")
      return { idx, ag, row: registroServico(idx, ag) };
    return { idx, ag, row };
  }
  function registroServico(idx, ag) {
    const raw = json(ag.servicos, [])[idx.posicao];
    if (!raw) throw V.falha("Registro anterior não localizado.", 409);
    const meta = raw.meta || {},
      date = (v) =>
        /^\d{4}-\d{2}-\d{2}/.test(String(v || ""))
          ? String(v).slice(0, 10)
          : null;
    return {
      id: idx.id,
      tipo: idx.tipo,
      estado: "historico",
      versao: 1,
      origem: "legado_servico",
      dataEmissao: meta.dataAplic || null,
      profissional: ag.profissional
        ? { nome: ag.profissional, crmv: null, uf: null }
        : null,
      dados: {
        nome: raw.nome || meta.nome || "Aplicação anterior",
        dataAplicacao: date(meta.dataAplic),
        proximaData: date(meta.proximaDose) || date(meta.renovacao),
        lote: meta.lote || null,
        dose: meta.dose || null,
        texto:
          "Registro do atendimento anterior. Campos não informados foram preservados sem preenchimento automático.",
      },
    };
  }
  async function gravarLinha(emp, ag, row, t) {
    const rows = [...json(ag.prontuario, [])],
      pos = rows.findIndex((x) => x.id === row.id);
    if (pos >= 0) rows[pos] = row;
    else rows.push(row);
    await ag.update({ prontuario: rows }, opts(t));
  }
  async function iniciar(ctx, b) {
    await S.permitir(ctx, "agenda");
    V.chaves(b, [
      "chave",
      "petId",
      "agendamentoId",
      "data",
      "hora",
      "servicoId",
      "profissionalId",
    ]);
    const key = V.chave(b.chave);
    return trans(ctx.empresaId, async (t) => {
      const anterior = await m.Controle.findOne({
        where: { empresa_id: ctx.empresaId, chave: key },
        ...opts(t),
      });
      if (anterior) {
        if (
          (b.petId && Number(b.petId) !== anterior.pet_id) ||
          (b.agendamentoId &&
            Number(b.agendamentoId) !== anterior.agendamento_id)
        )
          throw V.falha("Chave já utilizada com outros dados.", 409);
        return detalhe(ctx, anterior.id, t);
      }
      let ag;
      if (b.agendamentoId) {
        ag = await S.proprio(
          ERP.Agendamento,
          ctx.empresaId,
          V.inteiro(b.agendamentoId),
          t,
        );
        if (["cancelado"].includes(ag.status))
          throw V.falha("Agendamento cancelado.", 409);
      } else {
        const { pet } = await S.paciente(ctx.empresaId, b.petId, t);
        let servico;
        if (b.servicoId)
          servico = await S.proprio(
            ERP.Produto,
            ctx.empresaId,
            String(b.servicoId),
            t,
          );
        if (servico && !/^servi[cç]o$/i.test(servico.tipo || ""))
          throw V.falha("Selecione um serviço do cadastro oficial.");
        const data = V.data(b.data || V.hoje(agora())),
          hora = V.hora(
            b.hora ||
              new Intl.DateTimeFormat("en-GB", {
                timeZone: "America/Sao_Paulo",
                hour: "2-digit",
                minute: "2-digit",
                hour12: false,
              }).format(agora()),
          );
        let prof = "";
        if (b.profissionalId)
          prof = (
            await S.proprio(
              ERP.Profissional,
              ctx.empresaId,
              V.inteiro(b.profissionalId),
              t,
            )
          ).nome;
        const values = payload({
          empresaId: ctx.empresaId,
          petId: pet.id,
          data,
          hora,
          servico: servico?.nome || "Atendimento clínico",
          servicos: servico
            ? [
                {
                  id: servico.id,
                  nome: servico.nome,
                  quantidade: 1,
                  valor: Number(servico.preco) || 0,
                  total: Number(servico.preco) || 0,
                },
              ]
            : [],
          profissional: prof,
          valor: Number(servico?.preco) || 0,
        });
        await require("../services/clientePortal/agenda").protegerReserva(
          ERP,
          values,
          null,
          t,
        );
        ag = await ERP.Agendamento.create(values, opts(t));
        const novoId = ag.id;
        t.afterCommit(() => {
          setImmediate(() =>
            Promise.resolve(
              require("../services/marketingScheduler").sincronizarAgendamento(
                ag,
                ctx.empresaId,
              ),
            ).catch(() => {}),
          );
        });
      }
      await S.paciente(ctx.empresaId, ag.petId, t);
      const existing = await m.Controle.findOne({
        where: { empresa_id: ctx.empresaId, agendamento_id: ag.id },
        ...opts(t),
      });
      if (existing) return detalhe(ctx, existing.id, t);
      const ctl = await m.Controle.create(
        {
          id: uuid(),
          empresa_id: ctx.empresaId,
          pet_id: ag.petId,
          agendamento_id: ag.id,
          autor_id: ctx.id,
          chave: key,
        },
        opts(t),
      );
      const row = {
        id: ctl.id,
        tipo: "clinica2",
        versao: 1,
        estado: "rascunho",
        dataEmissao: agora().toISOString(),
        autorId: ctx.id,
        dados: {},
      };
      await gravarLinha(ctx.empresaId, ag, row, t);
      await m.Indice.create(
        {
          id: ctl.id,
          empresa_id: ctx.empresaId,
          pet_id: ag.petId,
          agendamento_id: ag.id,
          controle_id: ctl.id,
          tipo: "consulta",
          estado: "rascunho",
          versao: 1,
          data: agora(),
          chave: "consulta:" + ag.id,
        },
        opts(t),
      );
      await audit(ctx.empresaId, ctx.id, "atendimento_criado", ctl.id, {}, t);
      return detalhe(ctx, ctl.id, t);
    });
  }
  async function detalhe(ctx, id, t) {
    await S.permitir(ctx);
    const { ctl, ag } = await controle(ctx, id, t),
      p = await S.paciente(ctx.empresaId, ctl.pet_id, t);
    return {
      id: ctl.id,
      versao: ctl.versao,
      estado: ctl.estado,
      finalizadoEm: ctl.finalizado_em,
      agendamentoId: ag.id,
      agendamentoStatus: ag.status,
      pet: p.pet,
      cliente: p.cliente,
      registro: registro(ag, ctl.id),
      profissionalId: ctl.profissional_id,
    };
  }
  async function salvar(ctx, id, b) {
    const allowed = ["versao", "dados", "finalizar"];
    V.chaves(b, allowed);
    return trans(ctx.empresaId, async (t) => {
      const vet = await S.veterinario(ctx, t),
        { ctl, ag } = await controle(ctx, id, t);
      if (["finalizado", "historico"].includes(ctl.estado))
        throw V.falha(
          "Atendimento finalizado. Registre uma evolução ou retificação, preservando o original.",
          409,
        );
      if (ctl.versao !== V.inteiro(b.versao))
        throw V.falha(
          "Outro usuário alterou este atendimento. Reabra a versão atual; seu texto não foi enviado novamente.",
          409,
        );
      const old = registro(ag, id),
        dados = V.objeto(b.dados || {});
      if (Buffer.byteLength(JSON.stringify(dados)) > 180000)
        throw V.falha("Conteúdo do atendimento excede o limite.");
      if (
        b.finalizar === true &&
        !V.plain(dados.anamnese?.queixa || dados.anamnese?.texto || "").trim()
      )
        throw V.falha("Registre a queixa ou anamnese antes de finalizar.");
      const version = ctl.versao + 1,
        estado = b.finalizar === true ? "finalizado" : "rascunho",
        row = {
          ...old,
          dados,
          versao: version,
          estado,
          atualizadoEm: agora().toISOString(),
          profissional: vet,
          autorId: ctx.id,
          ...(b.finalizar ? { finalizadoEm: agora().toISOString() } : {}),
        };
      const [n] = await m.Controle.update(
        {
          versao: version,
          estado,
          profissional_id: vet.id,
          finalizado_em: b.finalizar ? agora() : null,
        },
        {
          where: { id, empresa_id: ctx.empresaId, versao: ctl.versao },
          ...opts(t),
        },
      );
      if (!n) throw V.falha("Conflito de edição. Reabra o atendimento.", 409);
      await gravarLinha(ctx.empresaId, ag, row, t);
      await m.Indice.update(
        { versao: version, estado, profissional_id: vet.id },
        { where: { id, empresa_id: ctx.empresaId }, ...opts(t) },
      );
      const peso = Number(dados.exameFisico?.peso);
      if (
        dados.exameFisico?.peso != null &&
        String(dados.exameFisico.peso).trim() !== "" &&
        (!Number.isFinite(peso) || peso <= 0 || peso > 2000)
      )
        throw V.falha("Peso inválido.");
      // Peso tem uma chave estável: salvar o mesmo rascunho nunca gera duas medições.
      if (peso > 0 && b.finalizar === true) {
        const pid = crypto
          .createHash("sha256")
          .update("peso:" + id)
          .digest("hex")
          .slice(0, 36);
        await gravarLinha(
          ctx.empresaId,
          ag,
          {
            id: pid,
            tipo: "peso",
            dados: { peso, data: V.hoje(agora()) },
            dataEmissao: row.dataEmissao,
            profissional: vet,
            versao: version,
            origem: "clinica2",
          },
          t,
        );
        await m.Indice.upsert(
          {
            id: pid,
            empresa_id: ctx.empresaId,
            pet_id: ag.petId,
            agendamento_id: ag.id,
            controle_id: id,
            tipo: "peso",
            estado,
            versao: version,
            data: new Date(row.dataEmissao),
            profissional_id: vet.id,
            chave: "peso:" + id,
          },
          opts(t),
        );
      }
      if (b.finalizar && service.sincronizarRetornos)
        await service.sincronizarRetornos(
          ctx.empresaId,
          ag.id,
          "realizado",
          t,
          ctx.id,
        );
      await audit(
        ctx.empresaId,
        ctx.id,
        b.finalizar ? "atendimento_finalizado" : "rascunho_salvo",
        id,
        { anterior: old, atual: row },
        t,
      );
      return detalhe(ctx, id, t);
    });
  }
  async function adicionar(ctx, b) {
    V.chaves(b, ["chave", "controleId", "tipo", "dados"]);
    if (!V.tipos.includes(b.tipo)) throw V.falha("Tipo de registro inválido.");
    return trans(ctx.empresaId, async (t) => {
      const vet = await S.veterinario(ctx, t),
        { ctl, ag } = await controle(ctx, b.controleId, t),
        key = V.chave(b.chave),
        old = await m.Indice.findOne({
          where: { empresa_id: ctx.empresaId, chave: key },
          ...opts(t),
        });
      if (old) {
        if (old.tipo !== b.tipo || old.controle_id !== ctl.id)
          throw V.falha("Chave reutilizada.", 409);
        return (await lerRegistro(ctx, old.id, t)).row;
      }
      const dados = V.objeto(b.dados || {});
      delete dados.estoqueMovimentado;
      delete dados.agendamentoRetornoId;
      delete dados.compartilhado;
      await validarDados(ctx, b.tipo, dados, t);
      const row = {
        id: uuid(),
        tipo: b.tipo,
        dados,
        estado:
          b.tipo === "exame"
            ? "solicitado"
            : b.tipo === "retorno"
              ? "pendente"
              : b.tipo === "protocolo"
                ? "pendente"
                : "registrado",
        versao: 1,
        dataEmissao: agora().toISOString(),
        profissional: vet,
        autorId: ctx.id,
        origem: "clinica2",
      };
      if (
        ["vacina", "vermifugo", "antiparasitario"].includes(b.tipo) &&
        dados.baixarEstoque
      ) {
        const stock = require("../services/estoqueFracionado").criar({
          Produto: ERP.Produto,
          HistoricoEstoque: ERP.HistoricoEstoque,
        });
        const prod = await stock.produto(dados.produtoId, ctx.empresaId, t);
        if (prod.tipo !== "produto")
          throw V.falha("Vincule o insumo a um produto de estoque.");
        const qtd = require("../services/estoqueFracionado").Q.validar(
          dados.quantidade || 1,
          prod,
          { positivo: true },
        );
        await stock.mover(prod, -qtd, {
          transaction: t,
          operacao: "Aplicação clínica",
          observacao: "clinica:" + row.id,
        });
        row.dados = {
          ...dados,
          estoqueMovimentado: { produtoId: prod.id, quantidade: qtd },
        };
      } else delete row.dados.estoqueMovimentado;
      if (
        ["vacina", "vermifugo", "antiparasitario"].includes(b.tipo) &&
        dados.protocoloRegistroId
      ) {
        await service.aplicarEtapa(
          ctx,
          dados.protocoloRegistroId,
          dados.etapaNumero,
          { id: row.id, petId: ctl.pet_id, dataAplicacao: dados.dataAplicacao },
          t,
        );
        await ag.reload(opts(t));
      }
      if (b.tipo === "retificacao") {
        if (
          !dados.registroId ||
          V.texto(dados.justificativa, 1000, true).length < 10
        )
          throw V.falha("Identifique o registro e justifique a retificação.");
        const anterior = await lerRegistro(ctx, dados.registroId, t);
        if (anterior.idx.pet_id !== ctl.pet_id)
          throw V.falha("Retificação de outro paciente.", 404);
      }
      await gravarLinha(ctx.empresaId, ag, row, t);
      await m.Indice.create(
        {
          id: row.id,
          empresa_id: ctx.empresaId,
          pet_id: ag.petId,
          agendamento_id: ag.id,
          controle_id: ctl.id,
          tipo: b.tipo,
          estado: row.estado,
          versao: 1,
          data: agora(),
          proxima_data: dados.proximaData || dados.dataRecomendada || null,
          profissional_id: vet.id,
          chave: key,
        },
        opts(t),
      );
      await audit(
        ctx.empresaId,
        ctx.id,
        "registro_criado",
        row.id,
        { tipo: b.tipo },
        t,
      );
      return row;
    });
  }
  async function validarDados(ctx, tipo, d, t) {
    if (["vacina", "vermifugo", "antiparasitario"].includes(tipo)) {
      V.texto(d.nome, 180, true);
      V.data(d.dataAplicacao);
      if (d.dataAplicacao > V.hoje(agora()))
        throw V.falha(
          "Aplicação não pode ter data futura. Use um protocolo para programar.",
        );
      if (d.proximaData && d.proximaData < d.dataAplicacao)
        throw V.falha("Próxima aplicação anterior à aplicação registrada.");
      if (d.proximaData) V.data(d.proximaData);
      if (d.validade) V.data(d.validade);
      if (d.produtoId)
        await S.proprio(ERP.Produto, ctx.empresaId, String(d.produtoId), t);
      if (d.baixarEstoque && !d.produtoId)
        throw V.falha(
          "Selecione o produto efetivamente utilizado para baixar estoque.",
        );
    }
    if (tipo === "exame") {
      V.texto(d.nome, 180, true);
      if (d.previsao) V.data(d.previsao);
    }
    if (tipo === "retorno") {
      V.texto(d.motivo, 300, true);
      V.data(d.dataRecomendada);
    }
    if (tipo === "peso") {
      const peso = Number(d.peso);
      if (!Number.isFinite(peso) || peso <= 0 || peso > 2000)
        throw V.falha("Peso inválido.");
    }
    if (tipo === "evolucao") V.texto(d.descricao, 12000, true);
    if (tipo === "protocolo") {
      const protocolo = await S.proprio(
        m.Cadastro,
        ctx.empresaId,
        d.protocoloId,
        t,
      );
      if (protocolo.tipo !== "protocolo" || !protocolo.ativo)
        throw V.falha("Selecione um protocolo ativo.");
      if (!Array.isArray(d.datas) || !d.datas.length)
        throw V.falha("Defina as datas do protocolo.");
      for (const x of d.datas) V.data(x.data);
    }
  }
  async function atualizarRegistro(ctx, id, b) {
    V.chaves(b, ["versao", "dados", "estado"]);
    return trans(ctx.empresaId, async (t) => {
      const { idx, ag, row } = await lerRegistro(ctx, id, t);
      if (idx.origem?.startsWith("legado"))
        throw V.falha("Histórico preservado. Registre uma retificação.", 409);
      let vet;
      const reception =
        idx.tipo === "exame" &&
        ["solicitado", "aguardando", "recebido"].includes(
          b.estado || row.estado,
        );
      if (reception) {
        await S.permitir(ctx, "exames");
      } else vet = await S.veterinario(ctx, t);
      if (idx.versao !== V.inteiro(b.versao))
        throw V.falha(
          "O registro foi atualizado. Reabra antes de salvar.",
          409,
        );
      if (
        ["revisado", "cancelado"].includes(idx.estado) ||
        !["exame", "retorno", "protocolo"].includes(idx.tipo)
      )
        throw V.falha(
          "Registro preservado. Utilize retificação para corrigir.",
          409,
        );
      if (
        idx.tipo === "protocolo" &&
        (row.dados.datas || []).some((x) => x.aplicacaoId)
      )
        throw V.falha(
          "Protocolo com aplicações registradas. Corrija por retificação ou estorno da aplicação.",
          409,
        );
      if (
        idx.tipo === "retorno" &&
        b.estado === "agendado" &&
        !row.dados.agendamentoRetornoId
      )
        throw V.falha(
          "Utilize Agendar retorno para vincular à agenda oficial.",
        );
      const input = V.objeto(b.dados || {});
      for (const key of [
        "estoqueMovimentado",
        "agendamentoRetornoId",
        "compartilhado",
      ])
        if (key in input) throw V.falha("Campo gerenciado pelo sistema.");
      const dados = { ...row.dados, ...input };
      if (
        reception &&
        Object.keys(b.dados || {}).some(
          (k) =>
            ![
              "laboratorio",
              "resultadoTexto",
              "recebidoEm",
              "observacoes",
            ].includes(k),
        )
      )
        throw V.falha("A avaliação exige médico-veterinário.", 403);
      await validarDados(ctx, idx.tipo, dados, t);
      const estados =
        idx.tipo === "exame"
          ? ["solicitado", "aguardando", "recebido", "revisado", "cancelado"]
          : ["pendente", "agendado", "realizado", "cancelado"];
      if (b.estado && !estados.includes(b.estado))
        throw V.falha("Estado inválido.");
      if (
        b.estado === "revisado" &&
        (!vet || !V.texto(dados.avaliacao, 12000, true))
      )
        throw V.falha("Registre a avaliação profissional.");
      if (
        b.estado === "revisado" &&
        !row.arquivos?.length &&
        !String(dados.resultadoTexto || "").trim()
      )
        throw V.falha(
          "Anexe o resultado ou registre o resultado textual antes da revisão.",
        );
      const next = {
        ...row,
        dados,
        estado: b.estado || row.estado,
        versao: row.versao + 1,
        atualizadoEm: agora().toISOString(),
        ...(vet ? { revisor: vet } : {}),
        ...(b.estado === "recebido"
          ? { recebidoEm: agora().toISOString() }
          : {}),
        ...(b.estado === "revisado"
          ? { revisadoEm: agora().toISOString() }
          : {}),
      };
      await gravarLinha(ctx.empresaId, ag, next, t);
      await idx.update(
        {
          estado: next.estado,
          versao: next.versao,
          proxima_data: dados.proximaData || dados.dataRecomendada || null,
        },
        opts(t),
      );
      await cancelarEnvios(ctx.empresaId, id, t);
      await audit(
        ctx.empresaId,
        ctx.id,
        "registro_atualizado",
        id,
        { anterior: row, atual: next },
        t,
      );
      return next;
    });
  }
  async function listarRegistros(ctx, q = {}) {
    await S.permitir(ctx);
    const pg = V.pagina(q),
      where = { empresa_id: ctx.empresaId };
    if (q.petId) {
      await S.paciente(ctx.empresaId, q.petId);
      where.pet_id = V.inteiro(q.petId);
    }
    if (q.tipo) where.tipo = V.texto(q.tipo, 32, true);
    if (q.estado)
      where.estado =
        q.estado === "pendentes"
          ? { [Op.in]: ["solicitado", "aguardando", "recebido"] }
          : V.texto(q.estado, 24, true);
    if (q.vencimento) {
      const hoje = V.hoje(agora());
      where.proxima_data =
        q.vencimento === "atrasadas"
          ? { [Op.lt]: hoje }
          : {
              [Op.between]: [
                hoje,
                require("../services/marketingDatas").somar(hoje, 30),
              ],
            };
      where.estado = { [Op.notIn]: ["cancelado", "historico"] };
    }
    if (q.profissionalId) where.profissional_id = V.inteiro(q.profissionalId);
    if (q.inicio || q.fim)
      where.data = {
        ...(q.inicio
          ? { [Op.gte]: V.instante(V.data(q.inicio), "00:00") }
          : {}),
        ...(q.fim
          ? {
              [Op.lt]: new Date(+V.instante(V.data(q.fim), "00:00") + 86400000),
            }
          : {}),
      };
    const result = await m.Indice.findAndCountAll({
      where,
      order: [
        ["data", "DESC"],
        ["id", "ASC"],
      ],
      limit: pg.limit,
      offset: pg.offset,
    });
    const ids = [...new Set(result.rows.map((x) => x.agendamento_id))],
      ags = ids.length
        ? await ERP.Agendamento.findAll({
            where: { empresa_id: ctx.empresaId, id: { [Op.in]: ids } },
            attributes: ["id", "prontuario", "servicos", "profissional"],
          })
        : [];
    const mapa = new Map(ags.map((x) => [x.id, json(x.prontuario, [])]));
    const mapaAg = new Map(ags.map((x) => [x.id, x]));
    const pets = await ERP.Pet.findAll({
      where: {
        id: { [Op.in]: [...new Set(result.rows.map((x) => x.pet_id))] },
        [Op.or]: [{ empresa_id: ctx.empresaId }, { empresa_id: null }],
      },
      attributes: ["id", "nome"],
    });
    const petMap = new Map(pets.map((x) => [x.id, x.nome]));
    return {
      total: result.count,
      pagina: pg.pagina,
      linhas: result.rows.map((x) => ({
        indice: x,
        petNome: petMap.get(x.pet_id),
        ...(x.origem === "legado_servico"
          ? registroServico(x, mapaAg.get(x.agendamento_id))
          : x.origem === "legado"
            ? {
                ...((mapa.get(x.agendamento_id) || [])[x.posicao] || {}),
                id: x.id,
                tipo: x.tipo,
                origem: "legado",
                estado: "historico",
                versao: 1,
                dados: {
                  texto: V.plain(
                    (mapa.get(x.agendamento_id) || [])[x.posicao]?.conteudo ||
                      "",
                  ),
                },
              }
            : (mapa.get(x.agendamento_id) || []).find((r) => r.id === x.id)),
      })),
    };
  }
  async function cancelarEnvios(emp, id, t) {
    if (!ERP.EnvioAgendado) return;
    const rows = await ERP.EnvioAgendado.findAll({
      where: {
        empresaId: emp,
        status: "pendente",
        contexto: { clinicaRegistroId: id },
      },
      ...opts(t),
    });
    for (const row of rows) await row.update({ status: "cancelado" }, opts(t));
  }
  const service = {
    ERP,
    m,
    S,
    agora,
    midias,
    comunicacao,
    opts,
    trans,
    audit,
    contexto,
    navegacao,
    controle,
    lerRegistro,
    gravarLinha,
    iniciar,
    detalhe,
    salvar,
    adicionar,
    atualizarRegistro,
    listarRegistros,
    cancelarEnvios,
  };
  return service;
}
module.exports = { criar };
