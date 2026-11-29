"use strict";
const V = require("./validacao"),
  { Op } = require("sequelize");
const substituir = (s, d) =>
  String(s).replace(/\{([a-z]+)\}/g, (x, k) => d[k] ?? x);
async function valido(s, envio) {
  const ctx = V.json(envio.contexto);
  if (!ctx.pacoteSaida) return true;
  if (!(await s.disponivel())) return false;
  const task = await s.m.Saida.findOne({
    where: {
      id: ctx.pacoteSaida,
      empresa_id: envio.empresaId,
      envio_id: envio.id,
    },
  });
  if (!task || task.estado === "cancelado") return false;
  const cfg = await s.config(envio.empresaId, undefined, false);
  if (!cfg.registro?.liberado || !cfg.registro.ativo) return false;
  if (task.tipo === "renovacao") {
    const c = await s.proprio(s.m.Contrato, envio.empresaId, task.referencia);
    if (c.estado !== "ativo" || !V.json(c.dados).renovavel) return false;
    const regra = V.json(task.dados).regra;
    if (!(cfg.lembretes || []).includes(regra)) return false;
    const restantes = V.json(c.dados).itens.reduce(
      (n, x) => n + x.quantidade - x.consumida,
      0,
    );
    if (
      (regra === "esgotado" && restantes !== 0) ||
      (regra === "saldo" && (restantes < 1 || restantes > 1))
    )
      return false;
  }
  return true;
}
async function planejar(s) {
  if (!(await s.disponivel())) return;
  const cfgs = await s.m.Config.findAll({
    where: { liberado: true, ativo: true },
  });
  const hoje = V.hoje(s.agora());
  for (const conf of cfgs) {
    const emp = conf.empresa_id,
      cfg = { ...require("./servico").padrao, ...V.json(conf.dados) },
      contratos = await s.m.Contrato.findAll({
        where: { empresa_id: emp, estado: "ativo" },
      });
    for (const c of contratos) {
      const d = V.json(c.dados);
      if (!d.renovavel) continue;
      const restante = d.itens.reduce(
        (n, x) => n + x.quantidade - x.consumida,
        0,
      );
      for (const regra of cfg.lembretes || []) {
        let data;
        if (
          (regra === "esgotado" && restante === 0) ||
          (regra === "saldo" && restante === 1)
        )
          data = hoje;
        else if (
          Number.isInteger(Number(regra)) &&
          /^-?\d+$/.test(String(regra))
        )
          data = V.somar(c.fim, -Number(regra));
        if (!data || data !== hoje) continue;
        const instante = new Date(data + "T" + cfg.hora + ":00-03:00");
        await s.saida(
          emp,
          "renovar:" + c.id + ":" + regra,
          "renovacao",
          c.id,
          instante,
          { regra },
        );
      }
    }
  }
}
async function processar(s) {
  if (!(await s.disponivel())) return;
  const { Saida } = s.m,
    agora = s.agora();
  await Saida.update(
    { estado: "pendente" },
    {
      where: {
        estado: "processando",
        updatedAt: { [Op.lt]: new Date(+agora - 10 * 60000) },
      },
    },
  );
  const tasks = await Saida.findAll({
    where: {
      estado: { [Op.in]: ["pendente", "enfileirado"] },
      data: { [Op.lte]: agora },
    },
    order: [["data", "ASC"]],
    limit: 50,
  });
  for (const task of tasks) {
    try {
      if (task.envio_id) {
        const e = await s.ERP.EnvioAgendado.findOne({
          where: { id: task.envio_id, empresaId: task.empresa_id },
        });
        if (e)
          await task.update({
            estado:
              e.status === "enviado"
                ? "enviado"
                : e.status === "erro"
                  ? "erro"
                  : e.status === "cancelado"
                    ? "cancelado"
                    : "enfileirado",
            erro: e.erroMensagem || null,
          });
        continue;
      }
      const [claim] = await Saida.update(
        { estado: "processando", tentativas: task.tentativas + 1 },
        { where: { id: task.id, estado: "pendente" } },
      );
      if (!claim) continue;
      let ref = null;
      if (task.tipo === "relatorio") {
        await require("./pdf").documento(s, task.empresa_id, task.referencia);
        const a = await s.proprio(
          s.m.Atendimento,
          task.empresa_id,
          task.referencia,
        );
        ref = a.pdf;
        if (!ref) throw Error("PDF ainda não persistido.");
      }
      await s.trans(task.empresa_id, async (t) => {
        const cfg = await s.config(task.empresa_id, t, false);
        if (!cfg.registro?.liberado || !cfg.registro.ativo) {
          await task.update({ estado: "cancelado" }, s.opts(t));
          return;
        }
        let cli,
          pet,
          plano,
          restantes = 0,
          consumidos = 0,
          contratados = 0;
        let c = null;
        if (task.tipo === "relatorio") {
          const a = await s.proprio(
            s.m.Atendimento,
            task.empresa_id,
            task.referencia,
            t,
          );
          if (a.estado !== "concluido") {
            await task.update({ estado: "cancelado" }, s.opts(t));
            return;
          }
          cli = await s.proprio(
            s.ERP.Cliente,
            task.empresa_id,
            a.cliente_id,
            t,
          );
          pet = await s.proprio(s.ERP.Pet, task.empresa_id, a.pet_id, t);
          plano = V.json(a.relatorio).plano;
        } else {
          c = await s.proprio(
            s.m.Contrato,
            task.empresa_id,
            task.referencia,
            t,
          );
          if (
            c.estado !== "ativo" ||
            !V.json(c.dados).renovavel ||
            !cfg.lembretes.includes(V.json(task.dados).regra)
          ) {
            await task.update({ estado: "cancelado" }, s.opts(t));
            return;
          }
          cli = await s.proprio(
            s.ERP.Cliente,
            task.empresa_id,
            c.cliente_id,
            t,
          );
          pet = await s.proprio(s.ERP.Pet, task.empresa_id, c.pet_id, t);
          plano = { ...V.json(c.dados), fim: c.fim };
        }
        for (const x of plano?.itens || []) {
          contratados += x.quantidade;
          consumidos += x.consumida;
        }
        restantes = contratados - consumidos;
        const emp = await s.ERP.Empresa.findByPk(task.empresa_id, s.opts(t));
        const dados = {
          cliente: cli.nome,
          pet: pet.nome,
          plano: plano?.nome || "",
          valor: c
            ? Number(c.valor).toLocaleString("pt-BR", {
                style: "currency",
                currency: "BRL",
              })
            : "",
          vencimento: plano?.fim?.split("-").reverse().join("/") || "",
          restantes,
          consumidos,
          contratados,
          empresa: emp.nomeFantasia || emp.nome,
        };
        const telefone = String(cli.telefone || cli.celular || "").replace(
          /\D/g,
          "",
        );
        if (telefone.length < 10) throw V.falha("Cliente sem telefone válido.");
        const texto = substituir(
          task.tipo === "relatorio"
            ? cfg.mensagemRelatorio
            : cfg.mensagemRenovacao,
          dados,
        );
        const e = await s.ERP.EnvioAgendado.create(
          {
            empresaId: task.empresa_id,
            telefoneDestino: telefone,
            conteudoFinal: texto,
            imagemPath: ref,
            status: "pendente",
            dataAgendada: s.agora(),
            contexto: {
              pacoteSaida: task.id,
              clienteId: cli.id,
              petId: pet.id,
            },
          },
          s.opts(t),
        );
        await task.update(
          { envio_id: e.id, estado: "enfileirado", erro: null },
          s.opts(t),
        );
      });
    } catch (e) {
      await task
        .update({
          estado: task.tentativas >= 2 ? "erro" : "pendente",
          data: new Date(+s.agora() + 300000),
          erro: String(
            e.publica ? e.message : "Não foi possível preparar o envio.",
          ).slice(0, 1000),
        })
        .catch(() => {});
    }
  }
}
function iniciar(s) {
  let ocupado = false;
  const timer = setInterval(async () => {
    if (ocupado) return;
    ocupado = true;
    try {
      await planejar(s);
      await processar(s);
    } catch (e) {
      console.warn("[Planos e Pacotes] ciclo pendente:", e.name);
    } finally {
      ocupado = false;
    }
  }, 60000);
  timer.unref?.();
  return () => clearInterval(timer);
}
module.exports = { substituir, valido, planejar, processar, iniciar };
