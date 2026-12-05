"use strict";
const { Op } = require("sequelize"),
  V = require("./validacao");
function criar(s) {
  const { m, ERP } = s;
  async function carregar(ctx, id, t) {
    const r = await s.propria(m.Campanha, ctx.empresa, id, t),
      c = await ERP.Campanha.findOne({
        where: { id: r.campanha_id, empresaId: ctx.empresa },
        transaction: t,
      });
    if (!c) throw V.erro("Campanha não encontrada.", 404);
    return { r, c, d: V.json(r.dados) };
  }
  const conteudo = (c, d) => ({
    nome: c.nome,
    texto: c.mensagemTemplate,
    imagem: c.imagemPath || null,
    config: V.json(c.configuracao),
    cliente_ids: d.cliente_ids,
    excluidos: d.excluidos || [],
    media_hash: d.media_hash || null,
  });
  async function imagem(emp, ref) {
    if (!ref) return null;
    if (!s.midias) throw V.erro("Armazenamento de imagens indisponível.", 503);
    const a = await s.midias.ler(emp, ref);
    if (
      !a ||
      !a.bytes ||
      !["image/jpeg", "image/png", "image/webp"].includes(a.tipo)
    )
      throw V.erro("Imagem não pertence à empresa ou formato inválido.");
    return V.hash({
      bytes: Buffer.from(a.bytes).toString("base64"),
      tipo: a.tipo,
    });
  }
  async function publico(emp, d, t) {
    const ids = d.cliente_ids.filter((id) => !(d.excluidos || []).includes(id));
    if (ids.length > 2000)
      throw V.erro("Limite de dois mil destinatários por campanha.", 422);
    const rows = ids.length
        ? await ERP.Cliente.findAll({
            where: { empresa_id: emp, id: { [Op.in]: ids } },
            transaction: t,
          })
        : [],
      out = [],
      vistos = new Set();
    for (const c of rows) {
      const el = await s.elegibilidade(emp, c),
        n = V.telefone(c.telefone);
      const ok = el.permitido && !vistos.has(n);
      if (ok) vistos.add(n);
      out.push({
        cliente_id: c.id,
        nome: c.nome,
        elegivel: ok,
        motivo: !el.permitido ? el.motivo : !ok ? "Telefone duplicado." : null,
        numero: n,
      });
    }
    return out;
  }
  async function nova(ctx, b) {
    await s.permitir(ctx, "criar");
    V.chaves(b, [
      "chave",
      "segmentacao_id",
      "nome",
      "texto",
      "imagem",
      "data_agendada",
    ]);
    const chave = V.texto(b.chave, 100),
      nome = V.texto(b.nome, 200),
      texto = V.texto(b.texto, 5000);
    if (/\{(?!nome_cliente\}|nome_tutor\}|nome_empresa\})[^}]+\}/.test(texto))
      throw V.erro(
        "Variáveis permitidas: nome_cliente, nome_tutor, nome_empresa.",
      );
    const seg = await s.propria(m.Segmentacao, ctx.empresa, b.segmentacao_id),
      ids = V.json(seg.dados).cliente_ids;
    if (!Array.isArray(ids) || !ids.length || ids.length > 2000)
      throw V.erro("Selecione de um a dois mil clientes.");
    const mh = await imagem(ctx.empresa, b.imagem);
    const data = b.data_agendada ? new Date(b.data_agendada) : null;
    if (data && (!Number.isFinite(+data) || +data < +s.agora()))
      throw V.erro("Agendamento inválido.");
    const input_hash = V.hash(b);
    return s.trans(ctx.empresa, async (t) => {
      await s.permitir(ctx, "criar", "campanhas", t);
      const existente = await m.Campanha.findOne({
        where: { empresa_id: ctx.empresa, chave },
        transaction: t,
      });
      if (existente) {
        if (
          V.json(existente.dados).input_hash !== input_hash ||
          existente.usuario_id !== ctx.usuario
        )
          throw V.erro("Chave já utilizada para outra solicitação.", 409);
        return {
          id: existente.id,
          estado: existente.estado,
          reutilizada: true,
        };
      }
      const c = await ERP.Campanha.create(
        {
          empresaId: ctx.empresa,
          nome,
          mensagemTemplate: texto,
          imagemPath: b.imagem || null,
          status: "draft",
          configuracao: {
            relacionamento: true,
            data_agendada: data?.toISOString() || null,
          },
        },
        { transaction: t },
      );
      const r = await m.Campanha.create(
        {
          empresa_id: ctx.empresa,
          campanha_id: c.id,
          usuario_id: ctx.usuario,
          chave,
          segmentacao_id: seg.id,
          dados: {
            origem: ctx.mcp ? "mcp" : "erp",
            cliente_ids: [...new Set(ids)],
            excluidos: [],
            media_hash: mh,
            input_hash,
          },
        },
        { transaction: t },
      );
      await s.auditar(
        ctx,
        "campanha_rascunho",
        r.id,
        { origem: ctx.mcp ? "mcp" : "erp" },
        t,
      );
      return {
        id: r.id,
        estado: r.estado,
        versao: r.versao,
        aprovacao_necessaria: true,
      };
    });
  }
  async function visualizar(ctx, id) {
    await s.permitir(ctx, "consultar");
    const { r, c, d } = await carregar(ctx, id),
      p = await publico(ctx.empresa, d),
      envios = await ERP.EnvioAgendado.findAll({
        where: { empresaId: ctx.empresa, id: { [Op.in]: d.envio_ids || [] } },
        attributes: ["id", "status", "erroMensagem", "contexto", "dataEnvio"],
        logging: false,
      });
    const es = envios.filter(
      (e) => V.json(e.contexto).relacionamentoCampanha === r.id,
    );
    let status_whatsapp = "indisponivel";
    try {
      status_whatsapp =
        require("../services/whatsappService").obterStatus(String(ctx.empresa))
          ?.status || "desconhecido";
    } catch {}
    const empresa = await ERP.Empresa.findByPk(ctx.empresa);
    const contagem = Object.fromEntries(
      ["pendente", "enviando", "enviado", "erro", "cancelado"].map((k) => [
        k,
        es.filter((e) => e.status === k).length,
      ]),
    );
    return {
      id: r.id,
      campanha_id: c.id,
      origem: d.origem || "erp",
      status_whatsapp,
      impedimentos: [
        ...(!r.aprovada_hash ? ["Aprovação pendente."] : []),
        ...(!p.some((x) => x.elegivel)
          ? ["Nenhum destinatário elegível."]
          : []),
        ...(status_whatsapp !== "conectado"
          ? ["Envios aguardarão a conexão atual do WhatsApp."]
          : []),
      ],
      previas: p.slice(0, 3).map((x) => ({
        cliente_id: x.cliente_id,
        mensagem: V.substituir(c.mensagemTemplate, {
          nome_cliente: x.nome,
          nome_tutor: x.nome,
          nome_empresa: empresa.nomeFantasia || empresa.nome,
        }),
      })),
      nome: c.nome,
      texto: c.mensagemTemplate,
      imagem: c.imagemPath,
      configuracao: c.configuracao,
      estado: r.estado,
      versao: r.versao,
      aprovada: !!r.aprovada_hash && r.aprovada_hash === V.hash(conteudo(c, d)),
      hash: V.hash(conteudo(c, d)),
      publico: p.map(({ numero, ...row }) => row),
      excluidos: d.excluidos || [],
      quantidade: p.length,
      elegiveis: p.filter((x) => x.elegivel).length,
      contagem,
      envios: es.slice(0, 200).map((e) => ({
        id: e.id,
        status: e.status,
        erro: e.erroMensagem,
        data_envio: e.dataEnvio,
      })),
      aviso:
        "Enviado significa aceito pelo serviço WhatsApp. Entrega e leitura não são inferidas.",
    };
  }
  async function editar(ctx, id, b) {
    await s.permitir(ctx, "criar");
    V.chaves(b, ["nome", "texto", "imagem", "excluidos", "data_agendada"]);
    return s.trans(ctx.empresa, async (t) => {
      await s.permitir(ctx, "criar", "campanhas", t);
      const { r, c, d } = await carregar(ctx, id, t);
      if (!["rascunho", "aprovada"].includes(r.estado))
        throw V.erro(
          "Campanha já enfileirada; cancele e crie outro rascunho.",
          409,
        );
      if (b.nome !== undefined) c.nome = V.texto(b.nome, 200);
      if (b.texto !== undefined) c.mensagemTemplate = V.texto(b.texto, 5000);
      if (b.imagem !== undefined) {
        d.media_hash = await imagem(ctx.empresa, b.imagem);
        c.imagemPath = b.imagem || null;
      }
      if (b.excluidos !== undefined) {
        if (
          !Array.isArray(b.excluidos) ||
          b.excluidos.length > 2000 ||
          b.excluidos.some((x) => !d.cliente_ids.includes(x))
        )
          throw V.erro("Destinatários inválidos.");
        d.excluidos = [...new Set(b.excluidos)];
      }
      if (b.data_agendada !== undefined) {
        const data = b.data_agendada ? new Date(b.data_agendada) : null;
        if (data && (!Number.isFinite(+data) || +data < +s.agora()))
          throw V.erro("Agendamento inválido.");
        c.configuracao = {
          ...V.json(c.configuracao),
          data_agendada: data?.toISOString() || null,
        };
      }
      await c.save({ transaction: t });
      await r.update(
        {
          dados: d,
          estado: "rascunho",
          versao: r.versao + 1,
          aprovada_hash: null,
          aprovador_id: null,
        },
        { transaction: t },
      );
      await s.auditar(ctx, "campanha_alterada", r.id, { versao: r.versao }, t);
      return { id, versao: r.versao, aprovacao_necessaria: true };
    });
  }
  async function aprovar(ctx, id, b) {
    if (ctx.mcp) throw V.erro("Aprove no painel do PetHub.", 403);
    V.chaves(b, ["hash", "versao", "confirmar"]);
    if (b.confirmar !== true) throw V.erro("Confirmação explícita necessária.");
    return s.trans(ctx.empresa, async (t) => {
      await s.permitir(ctx, "aprovar", "campanhas", t);
      const { r, c, d } = await carregar(ctx, id, t);
      if (
        !["rascunho", "aprovada"].includes(r.estado) ||
        r.versao !== b.versao ||
        V.hash(conteudo(c, d)) !== b.hash
      )
        throw V.erro("O rascunho foi alterado. Revise novamente.", 409);
      const p = await publico(ctx.empresa, d, t);
      if (!p.some((x) => x.elegivel))
        throw V.erro("Nenhum destinatário elegível.", 409);
      const mh = await imagem(ctx.empresa, c.imagemPath);
      if (mh !== d.media_hash)
        throw V.erro("A imagem foi alterada. Salve o rascunho novamente.", 409);
      d.aprovacao = {
        usuario: ctx.usuario,
        em: s.agora().toISOString(),
        versao: r.versao,
        elegiveis: p
          .filter((x) => x.elegivel)
          .map((x) => ({ id: x.cliente_id, numero: x.numero })),
      };
      await r.update(
        {
          estado: "aprovada",
          aprovador_id: ctx.usuario,
          aprovada_hash: b.hash,
          dados: d,
        },
        { transaction: t },
      );
      await s.auditar(
        ctx,
        "campanha_aprovada",
        id,
        {
          versao: r.versao,
          hash: b.hash,
          quantidade: d.aprovacao.elegiveis.length,
        },
        t,
      );
      return { id, estado: "aprovada" };
    });
  }
  async function autorizada(ctx, r, c, d, t) {
    await s.permitir(ctx, "executar", "campanhas", t);
    if (
      ctx.mcp &&
      (!ctx.conexao || !s.verificarOAuth || !(await s.verificarOAuth(ctx)))
    )
      throw V.erro("Conexão OAuth indisponível ou revogada.", 403);
    await s.permitir(
      { empresa: ctx.empresa, usuario: r.aprovador_id },
      "aprovar",
      "campanhas",
      t,
    );
    if (
      !r.aprovada_hash ||
      r.aprovada_hash !== V.hash(conteudo(c, d)) ||
      d.aprovacao?.versao !== r.versao
    )
      throw V.erro("Aprovação inválida; revise o rascunho.", 409);
    if ((await imagem(ctx.empresa, c.imagemPath)) !== d.media_hash)
      throw V.erro("Mídia alterada; nova aprovação necessária.", 409);
  }
  async function executar(ctx, id) {
    await s.permitir(ctx, "executar");
    return s.trans(ctx.empresa, async (t) => {
      const { r, c, d } = await carregar(ctx, id, t);
      if (["enfileirada", "finalizada"].includes(r.estado))
        return { id, estado: r.estado, reutilizada: true };
      if (r.estado !== "aprovada")
        throw V.erro("Campanha precisa de aprovação no PetHub.", 409);
      await autorizada(ctx, r, c, d, t);
      const p = await publico(ctx.empresa, d, t),
        empresa = await ERP.Empresa.findByPk(ctx.empresa, { transaction: t });
      let n = 0;
      const envio_ids = [];
      for (const x of p) {
        if (
          !x.elegivel ||
          !d.aprovacao.elegiveis.some(
            (a) => a.id === x.cliente_id && a.numero === x.numero,
          )
        )
          continue;
        const contato = await ERP.Contato.create(
          {
            empresaId: ctx.empresa,
            campanhaId: c.id,
            nome: x.nome,
            numero: x.numero,
            meta: { clienteId: x.cliente_id, relacionamento: r.id },
          },
          { transaction: t },
        );
        const enviado = await ERP.EnvioAgendado.create(
          {
            empresaId: ctx.empresa,
            telefoneDestino: x.numero,
            conteudoFinal: V.substituir(c.mensagemTemplate, {
              nome_cliente: x.nome,
              nome_tutor: x.nome,
              nome_empresa: empresa.nomeFantasia || empresa.nome,
            }),
            imagemPath: c.imagemPath,
            status: "pendente",
            dataAgendada: V.json(c.configuracao).data_agendada || s.agora(),
            contexto: {
              campanhaId: c.id,
              contatoId: contato.id,
              clienteId: x.cliente_id,
              relacionamentoCampanha: r.id,
              versao: r.versao,
              executor: ctx.usuario,
              executor_mcp: !!ctx.mcp,
              executor_conexao: ctx.conexao || null,
              executor_scopes: ctx.scopes || [],
            },
          },
          { transaction: t },
        );
        envio_ids.push(enviado.id);
        n++;
      }
      await r.update(
        {
          estado: "enfileirada",
          dados: { ...d, quantidade_enfileirada: n, envio_ids },
        },
        { transaction: t },
      );
      await c.update({ status: "rodando" }, { transaction: t });
      await s.auditar(ctx, "campanha_enfileirada", id, { quantidade: n }, t);
      return { id, estado: "enfileirada", quantidade: n };
    });
  }
  async function cancelar(ctx, id) {
    return s.trans(ctx.empresa, async (t) => {
      await s.permitir(ctx, "executar", "campanhas", t);
      const { r, c, d } = await carregar(ctx, id, t);
      await r.update(
        { estado: "cancelada", aprovada_hash: null },
        { transaction: t },
      );
      await c.update({ status: "pausada" }, { transaction: t });
      const es = await ERP.EnvioAgendado.findAll({
        where: {
          empresaId: ctx.empresa,
          status: "pendente",
          id: { [Op.in]: d.envio_ids || [] },
        },
        transaction: t,
      });
      for (const e of es)
        if (V.json(e.contexto).relacionamentoCampanha === id)
          await e.update(
            { status: "cancelado", erroMensagem: "Cancelada pelo gestor." },
            { transaction: t },
          );
      await s.auditar(ctx, "campanha_cancelada", id, {}, t);
      return { id, estado: "cancelada" };
    });
  }
  async function validar(envio) {
    const ctx = V.json(envio.contexto),
      emp = Number(envio.empresaId);
    try {
      const { r, c, d } = await carregar(
        { empresa: emp },
        ctx.relacionamentoCampanha,
      );
      if (
        r.estado !== "enfileirada" ||
        c.status !== "rodando" ||
        ctx.versao !== r.versao
      )
        return false;
      await autorizada(
        {
          empresa: emp,
          usuario: ctx.executor,
          mcp: ctx.executor_mcp,
          conexao: ctx.executor_conexao,
          scopes: ctx.executor_scopes,
        },
        r,
        c,
        d,
      );
      const cli = await ERP.Cliente.findOne({
        where: { id: ctx.clienteId, empresa_id: emp },
      });
      if (
        !cli ||
        !d.aprovacao.elegiveis.some(
          (x) => x.id === cli.id && x.numero === V.telefone(cli.telefone),
        ) ||
        V.telefone(envio.telefoneDestino) !== V.telefone(cli.telefone)
      )
        return false;
      const empresa = await ERP.Empresa.findByPk(emp);
      if (
        envio.conteudoFinal !==
          V.substituir(c.mensagemTemplate, {
            nome_cliente: cli.nome,
            nome_tutor: cli.nome,
            nome_empresa: empresa.nomeFantasia || empresa.nome,
          }) ||
        (envio.imagemPath || null) !== (c.imagemPath || null)
      )
        return false;
      return (await s.elegibilidade(emp, cli)).permitido;
    } catch {
      return false;
    }
  }
  async function finalizar(emp, id) {
    await s.trans(emp, async (t) => {
      const { r, c, d } = await carregar({ empresa: emp }, id, t);
      if (r.estado !== "enfileirada") return;
      const falta = await ERP.EnvioAgendado.count({
        where: {
          empresaId: emp,
          id: { [Op.in]: d.envio_ids || [] },
          status: { [Op.in]: ["pendente", "enviando"] },
        },
        transaction: t,
      });
      if (!falta) {
        await r.update({ estado: "finalizada" }, { transaction: t });
        await c.update({ status: "finalizada" }, { transaction: t });
      }
    });
  }
  return {
    finalizar,
    nova,
    visualizar,
    editar,
    aprovar,
    executar,
    cancelar,
    validar,
  };
}
module.exports = { criar };
