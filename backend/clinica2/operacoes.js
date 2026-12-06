"use strict";
const { Op } = require("sequelize"),
  V = require("./validacao");
function instalar(s) {
  const { ERP, m, S } = s;
  s.compartilharRegistro = async (ctx, id, b) =>
    s.trans(ctx.empresaId, async (t) => {
      await S.veterinario(ctx, t);
      const { idx, ag, row } = await s.lerRegistro(ctx, id, t);
      if (
        !["vacina", "vermifugo", "antiparasitario", "retorno"].includes(
          idx.tipo,
        ) ||
        idx.origem?.startsWith("legado") ||
        idx.estado === "cancelado"
      )
        throw V.falha("Registro indisponível para compartilhamento.", 409);
      if (typeof b.compartilhado !== "boolean")
        throw V.falha("Opção inválida.");
      if (idx.versao !== V.inteiro(b.versao))
        throw V.falha("Registro alterado. Reabra a tela.", 409);
      const next = {
        ...row,
        versao: idx.versao + 1,
        dados: { ...row.dados, compartilhado: b.compartilhado },
      };
      await s.gravarLinha(ctx.empresaId, ag, next, t);
      await idx.update({ versao: next.versao }, s.opts(t));
      await s.cancelarEnvios(ctx.empresaId, id, t);
      await s.audit(
        ctx.empresaId,
        ctx.id,
        "registro_compartilhado",
        id,
        { compartilhado: b.compartilhado },
        t,
      );
      return next;
    });
  s.sincronizarRetornos = async (emp, agendamentoId, estado, t, autorId) => {
    if (!["realizado", "cancelado"].includes(estado)) return;
    const rows = await m.Indice.findAll({
      where: {
        empresa_id: emp,
        tipo: "retorno",
        agendamento_vinculado_id: agendamentoId,
        estado: { [Op.notIn]: ["realizado", "cancelado"] },
      },
      ...s.opts(t),
    });
    for (const idx of rows) {
      const { ag, row } = await s.lerRegistro({ empresaId: emp }, idx.id, t);
      const next = {
        ...row,
        estado,
        versao: idx.versao + 1,
        atualizadoEm: s.agora().toISOString(),
      };
      await s.gravarLinha(emp, ag, next, t);
      await idx.update({ estado, versao: next.versao }, s.opts(t));
      await s.cancelarEnvios(emp, idx.id, t);
      await s.audit(
        emp,
        autorId,
        "retorno_" + estado,
        idx.id,
        { agendamentoId },
        t,
      );
    }
  };
  s.agendarRetorno = async (ctx, id, b) => {
    await S.permitir(ctx, "agenda");
    V.chaves(b, ["versao", "data", "hora", "servicoId", "profissionalId"]);
    return s.trans(ctx.empresaId, async (t) => {
      const { idx, ag, row } = await s.lerRegistro(ctx, id, t);
      if (idx.tipo !== "retorno" || idx.estado === "cancelado")
        throw V.falha("Retorno indisponível.", 409);
      if (row.dados.agendamentoRetornoId) {
        return S.proprio(
          ERP.Agendamento,
          ctx.empresaId,
          row.dados.agendamentoRetornoId,
          t,
        );
      }
      if (idx.versao !== V.inteiro(b.versao))
        throw V.falha("Retorno alterado. Atualize.", 409);
      const produto = await S.proprio(
        ERP.Produto,
        ctx.empresaId,
        String(b.servicoId),
        t,
      );
      if (!/^servi[cç]o$/i.test(produto.tipo || ""))
        throw V.falha("Selecione um serviço.");
      const prof = b.profissionalId
        ? await S.proprio(
            ERP.Profissional,
            ctx.empresaId,
            V.inteiro(b.profissionalId),
            t,
          )
        : null;
      const data = V.data(b.data),
        hora = V.hora(b.hora);
      const A = require("../services/clientePortal/agenda"),
        values = A.payload({
          empresaId: ctx.empresaId,
          petId: ag.petId,
          data,
          hora,
          servico: produto.nome,
          servicos: [
            {
              id: produto.id,
              nome: produto.nome,
              quantidade: 1,
              valor: Number(produto.preco) || 0,
              total: Number(produto.preco) || 0,
            },
          ],
          profissional: prof?.nome || "",
          valor: Number(produto.preco) || 0,
        });
      await A.protegerReserva(ERP, values, null, t);
      const novo = await ERP.Agendamento.create(values, s.opts(t));
      const next = {
        ...row,
        estado: "agendado",
        versao: row.versao + 1,
        dados: {
          ...row.dados,
          agendamentoRetornoId: novo.id,
          dataAgendada: data,
          hora,
        },
      };
      await s.gravarLinha(ctx.empresaId, ag, next, t);
      await idx.update(
        {
          estado: "agendado",
          versao: next.versao,
          agendamento_vinculado_id: novo.id,
        },
        s.opts(t),
      );
      await s.cancelarEnvios(ctx.empresaId, id, t);
      await s.audit(
        ctx.empresaId,
        ctx.id,
        "retorno_agendado",
        id,
        { agendamentoId: novo.id },
        t,
      );
      t.afterCommit(() => {
        setImmediate(() =>
          Promise.resolve(
            require("../services/marketingScheduler").sincronizarAgendamento(
              novo,
              ctx.empresaId,
            ),
          ).catch(() => {}),
        );
      });
      return novo;
    });
  };
  s.lancarItem = async (ctx, id, b) => {
    await S.permitir(ctx, "itens");
    V.chaves(b, ["chave", "produtoId", "quantidade"]);
    return s.trans(ctx.empresaId, async (t) => {
      const { ctl, ag } = await s.controle(ctx, id, t);
      if (["concluido", "cancelado"].includes(ag.status))
        throw V.falha(
          "Atendimento financeiro encerrado. Utilize o fluxo oficial de adicionais.",
          409,
        );
      const key = V.chave(b.chave),
        old = await m.Auditoria.findOne({
          where: {
            empresa_id: ctx.empresaId,
            referencia: id,
            acao: "item_lancado",
          },
          ...s.opts(t),
        });
      if (old?.dados?.chave === key) return ag;
      const prod = await S.proprio(
          ERP.Produto,
          ctx.empresaId,
          String(b.produtoId),
          t,
        ),
        quantidade = require("../services/estoqueFracionado").Q.validar(
          b.quantidade,
          prod,
          { positivo: true },
        );
      const itens = [...V.json(ag.servicos, [])];
      if (itens.some((i) => i.meta?.clinicaChave === key)) return ag;
      itens.push({
        id: prod.id,
        nome: prod.nome,
        quantidade,
        valor: Number(prod.preco) || 0,
        total: Math.round(quantidade * Number(prod.preco || 0) * 100) / 100,
        meta: { clinicaControle: id, clinicaChave: key },
      });
      const valor = itens
        .filter((x) => !x.meta?.pacoteContrato)
        .reduce(
          (n, x) =>
            n +
            Number(x.total ?? Number(x.valor || 0) * Number(x.quantidade || 1)),
          0,
        );
      await ag.update({ servicos: itens, valor }, s.opts(t));
      await s.audit(
        ctx.empresaId,
        ctx.id,
        "item_lancado",
        id,
        { chave: key, produtoId: prod.id, quantidade },
        t,
      );
      return ag;
    });
  };
  s.estornarAplicacao = async (ctx, id, b) =>
    s.trans(ctx.empresaId, async (t) => {
      await S.veterinario(ctx, t);
      const { idx, ag, row } = await s.lerRegistro(ctx, id, t);
      if (idx.origem?.startsWith("legado"))
        throw V.falha(
          "Aplicação histórica preservada. Registre uma retificação.",
          409,
        );
      if (!["vacina", "vermifugo", "antiparasitario"].includes(idx.tipo))
        throw V.falha("Registro não é aplicação.");
      if (idx.estado === "cancelado") return row;
      if (idx.versao !== V.inteiro(b.versao))
        throw V.falha("Registro alterado.", 409);
      const motivo = V.texto(b.justificativa, 1000, true);
      if (motivo.length < 10) throw V.falha("Justifique o estorno.");
      const stock = row.dados.estoqueMovimentado;
      if (stock) {
        const service = require("../services/estoqueFracionado").criar({
          Produto: ERP.Produto,
          HistoricoEstoque: ERP.HistoricoEstoque,
        });
        const produto = await service.produto(
          stock.produtoId,
          ctx.empresaId,
          t,
        );
        await service.mover(produto, Number(stock.quantidade), {
          transaction: t,
          operacao: "Estorno de aplicação clínica",
          observacao: "clinica:" + id,
        });
      }
      if (s.estornarEtapa) {
        await s.estornarEtapa(ctx, row, t);
        await ag.reload(s.opts(t));
      }
      const next = {
        ...row,
        versao: row.versao + 1,
        estado: "cancelado",
        estorno: {
          justificativa: motivo,
          autorId: ctx.id,
          data: s.agora().toISOString(),
        },
      };
      await s.gravarLinha(ctx.empresaId, ag, next, t);
      await idx.update({ estado: "cancelado", versao: next.versao }, s.opts(t));
      await s.cancelarEnvios(ctx.empresaId, id, t);
      await s.audit(
        ctx.empresaId,
        ctx.id,
        "aplicacao_estornada",
        id,
        { anterior: row, atual: next },
        t,
      );
      return next;
    });
  s.anexar = async (ctx, id, file) => {
    await S.permitir(ctx, "exames");
    const { idx } = await s.lerRegistro(ctx, id);
    if (idx.tipo !== "exame") await S.veterinario(ctx);
    if (
      idx.origem?.startsWith("legado") ||
      ["finalizado", "cancelado", "revisado"].includes(idx.estado)
    )
      throw V.falha(
        "Registre um novo anexo ou retificação para preservar o histórico.",
        409,
      );
    if (!file || !file.buffer || file.buffer.length > 8 * 1024 * 1024)
      throw V.falha("Envie PDF ou imagem de até 8 MB.");
    const valid = await require("../services/midias/validar").validar(
      file.buffer,
      { imagem: false },
    );
    if (
      !["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(
        valid.tipo,
      )
    )
      throw V.falha("Envie somente PDF ou imagem.");
    if (!s.midias) throw V.falha("Armazenamento indisponível.", 503);
    const f = await s.midias.salvar(
      ctx.empresaId,
      valid.bytes,
      "clinica-anexos",
      { imagem: false, publico: false },
    );
    return s.trans(ctx.empresaId, async (t) => {
      const { idx, ag, row } = await s.lerRegistro(ctx, id, t);
      if (["revisado", "cancelado"].includes(idx.estado))
        throw V.falha("Registro preservado. Anexe uma retificação.", 409);
      const files = [...(row.arquivos || [])];
      if (files.length >= 12)
        throw V.falha("Máximo de 12 anexos por registro.");
      files.push({
        id: require("crypto").randomUUID(),
        nome: V.texto(file.originalname, 180, true),
        ref: f.url,
        tipo: valid.tipo,
        tamanho: valid.bytes.length,
        autorId: ctx.id,
        data: s.agora().toISOString(),
      });
      const next = {
        ...row,
        arquivos: files,
        versao: row.versao + 1,
        ...(idx.tipo === "exame"
          ? { estado: "recebido", recebidoEm: s.agora().toISOString() }
          : {}),
      };
      await s.gravarLinha(ctx.empresaId, ag, next, t);
      await idx.update({ versao: next.versao, estado: next.estado }, s.opts(t));
      await s.audit(
        ctx.empresaId,
        ctx.id,
        "anexo_recebido",
        id,
        { arquivoId: files.at(-1).id },
        t,
      );
      return next;
    });
  };
  s.baixarAnexo = async (ctx, id, arquivo) => {
    await S.permitir(ctx);
    const { row } = await s.lerRegistro(ctx, id),
      file = (row.arquivos || []).find((x) => x.id === arquivo);
    if (!file) throw V.falha("Arquivo não encontrado.", 404);
    return {
      ...(await s.midias.ler(ctx.empresaId, file.ref)),
      nome: file.nome,
    };
  };
}
module.exports = { instalar };
