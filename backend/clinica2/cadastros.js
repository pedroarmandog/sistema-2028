"use strict";
const { Op } = require("sequelize"),
  crypto = require("crypto"),
  V = require("./validacao");
const tipos = [
  "medicamento",
  "vacina",
  "periodicidade",
  "modelo",
  "protocolo",
  "perfil",
  "acesso",
];
function instalar(s) {
  const { ERP, m, S } = s,
    uuid = () => crypto.randomUUID();
  s.configurar = async (ctx, b) => {
    await S.gestor(ctx);
    V.chaves(b, [
      "versao",
      "menuVisivel",
      "automacoes",
      "cor",
      "profissionais",
    ]);
    return s.trans(ctx.empresaId, async (t) => {
      const row = await m.Config.findOne({
        where: { empresa_id: ctx.empresaId },
        ...s.opts(t),
      });
      if ((row?.versao || 0) !== V.inteiro(b.versao, 0))
        throw V.falha("Configuração alterada. Atualize a tela.", 409);
      const d = { ...V.json(row?.dados) };
      for (const k of ["menuVisivel", "automacoes"])
        if (b[k] !== undefined) {
          if (typeof b[k] !== "boolean") throw V.falha("Opção inválida.");
          d[k] = b[k];
          if (k === "automacoes" && b[k] === true && !d.ativadoEm)
            d.ativadoEm = V.hoje(s.agora());
        }
      if (b.cor !== undefined) {
        if (!/^#[0-9a-f]{6}$/i.test(b.cor)) throw V.falha("Cor inválida.");
        d.cor = b.cor;
      }
      if (b.profissionais) {
        if (!Array.isArray(b.profissionais) || b.profissionais.length > 100)
          throw V.falha("Limite de vínculos excedido.");
        for (const p of b.profissionais) {
          const user = await ERP.Usuario.findByPk(
            V.inteiro(p.usuarioId),
            s.opts(t),
          );
          if (
            !user ||
            !require("../services/multiempresa/usuarios")
              .membros(user)
              .includes(Number(ctx.empresaId))
          )
            throw V.falha("Usuário não pertence à empresa.", 404);
          if (!p.profissionalId) {
            await m.Autor.update(
              { ativo: false },
              {
                where: { empresa_id: ctx.empresaId, usuario_id: user.id },
                ...s.opts(t),
              },
            );
            continue;
          }
          const prof = await S.proprio(
              ERP.Profissional,
              ctx.empresaId,
              V.inteiro(p.profissionalId),
              t,
            ),
            uf = V.texto(p.uf, 2, true).toUpperCase();
          if (
            !String(prof.crmv || "").trim() ||
            !require("./seguranca").UFS.has(uf)
          )
            throw V.falha(
              "Profissional precisa de CRMV e UF. Atualize o cadastro oficial.",
            );
          const old = await m.Autor.findOne({
            where: { empresa_id: ctx.empresaId, usuario_id: user.id },
            ...s.opts(t),
          });
          const values = {
            id: old?.id || uuid(),
            empresa_id: ctx.empresaId,
            usuario_id: user.id,
            profissional_id: prof.id,
            uf,
            ativo: p.ativo !== false,
          };
          if (old) await old.update(values, s.opts(t));
          else await m.Autor.create(values, s.opts(t));
        }
      }
      const values = { dados: d, versao: (row?.versao || 0) + 1 };
      if (row) await row.update(values, s.opts(t));
      else
        await m.Config.create(
          { id: uuid(), empresa_id: ctx.empresaId, ...values },
          s.opts(t),
        );
      await s.audit(
        ctx.empresaId,
        ctx.id,
        "configuracao",
        ctx.empresaId,
        { campos: Object.keys(b) },
        t,
      );
      return { dados: d, versao: values.versao };
    });
  };
  s.profissionais = async (ctx) => {
    await S.permitir(ctx);
    return ERP.Profissional.findAll({
      where: { empresa_id: ctx.empresaId, status: "ativo" },
      attributes: ["id", "nome", "crmv"],
      order: [["nome", "ASC"]],
      limit: 500,
    });
  };
  s.habilitacoes = async (ctx) => {
    await S.gestor(ctx);
    const usuarios = await ERP.Usuario.findAll({
      where: require("../services/multiempresa/usuarios").filtro(
        ERP.Usuario,
        ctx.empresaId,
      ),
      attributes: ["id", "nome", "profissionalId"],
      order: [["nome", "ASC"]],
      limit: 500,
    });
    const profissionais = await ERP.Profissional.findAll({
      where: { empresa_id: ctx.empresaId },
      limit: 500,
    });
    return {
      usuarios,
      profissionais,
      vinculos: await m.Autor.findAll({ where: { empresa_id: ctx.empresaId } }),
    };
  };
  s.listarCadastros = async (ctx, q = {}) => {
    await S.permitir(ctx);
    const pg = V.pagina(q),
      w = { empresa_id: ctx.empresaId };
    if (q.tipo) {
      if (!tipos.includes(q.tipo)) throw V.falha("Tipo de cadastro inválido.");
      w.tipo = q.tipo;
    }
    if (q.chave) w.chave = V.chave(q.chave);
    if (q.q) w.nome = { [Op.like]: "%" + V.texto(q.q, 100) + "%" };
    if (q.ativo) w.ativo = q.ativo === "true";
    const result = await m.Cadastro.findAndCountAll({
      where: w,
      order: [
        ["nome", "ASC"],
        ["id", "ASC"],
      ],
      limit: pg.limit,
      offset: pg.offset,
    });
    return { linhas: result.rows, total: result.count, pagina: pg.pagina };
  };
  s.salvarCadastro = async (ctx, id, b) => {
    await S.permitir(ctx, "cadastros");
    if (b.tipo === "acesso") await S.gestor(ctx);
    if (b.tipo === "perfil" || b.tipo === "protocolo" || b.tipo === "modelo")
      await S.veterinario(ctx);
    V.chaves(b, ["tipo", "nome", "dados", "ativo", "versao", "chave"]);
    if (!tipos.includes(b.tipo)) throw V.falha("Tipo de cadastro inválido.");
    const dados = V.objeto(b.dados || {});
    if (
      b.tipo === "periodicidade" &&
      (!Number.isInteger(Number(dados.intervalo)) ||
        Number(dados.intervalo) <= 0 ||
        !["dias", "meses", "anos"].includes(dados.unidade))
    )
      throw V.falha("Informe intervalo e unidade.");
    if (b.tipo === "protocolo") {
      if (!Array.isArray(dados.etapas) || !dados.etapas.length)
        throw V.falha("Defina as etapas e os intervalos do protocolo.");
      for (const x of dados.etapas) {
        V.texto(x.nome, 180, true);
        V.inteiro(x.intervalo, 0, 3650);
      }
    }
    if (dados.produtoId)
      await S.proprio(ERP.Produto, ctx.empresaId, String(dados.produtoId));
    if (b.tipo === "acesso") {
      const user = await ERP.Usuario.findByPk(V.inteiro(b.chave));
      if (
        !user ||
        !require("../services/multiempresa/usuarios")
          .membros(user)
          .includes(Number(ctx.empresaId))
      )
        throw V.falha("Usuário não pertence à empresa.", 404);
      if (
        !Array.isArray(dados.permissoes) ||
        dados.permissoes.some(
          (x) =>
            ![
              "ler",
              "agenda",
              "exames",
              "documentos",
              "cadastros",
              "itens",
            ].includes(x),
        )
      )
        throw V.falha("Permissões inválidas.");
    }
    if (b.tipo === "perfil") {
      await S.paciente(ctx.empresaId, V.inteiro(b.chave));
      if (
        !["desconhecida", "nenhuma", "registrada"].includes(
          dados.alergiasEstado,
        )
      )
        throw V.falha("Selecione a situação das alergias.");
    }
    return s.trans(ctx.empresaId, async (t) => {
      const row = id ? await S.proprio(m.Cadastro, ctx.empresaId, id, t) : null;
      if (row && row.versao !== V.inteiro(b.versao))
        throw V.falha("Cadastro foi atualizado. Reabra a tela.", 409);
      if (row && row.tipo !== b.tipo)
        throw V.falha("Não altere o tipo do cadastro.");
      const anterior = row ? JSON.parse(JSON.stringify(row.dados)) : null;
      const values = {
        tipo: b.tipo,
        nome: V.texto(b.nome, 180, true),
        dados,
        ativo: b.ativo !== false,
        versao: (row?.versao || 0) + 1,
        chave: b.chave ? V.chave(b.chave) : null,
      };
      const result = row
        ? await row.update(values, s.opts(t))
        : await m.Cadastro.create(
            { id: uuid(), empresa_id: ctx.empresaId, ...values },
            s.opts(t),
          );
      await s.audit(
        ctx.empresaId,
        ctx.id,
        "cadastro_salvo",
        result.id,
        { anterior, atual: values },
        t,
      );
      return result;
    });
  };
  s.catalogo = async (ctx, q = {}) => {
    await S.permitir(ctx);
    const pg = V.pagina(q),
      term = V.texto(q.q || "", 100);
    const where = {
      empresa_id: ctx.empresaId,
      ...(term
        ? {
            [Op.or]: [
              { nome: { [Op.like]: "%" + term + "%" } },
              { principioAtivo: { [Op.like]: "%" + term + "%" } },
            ],
          }
        : {}),
    };
    if (q.tipo === "servico") where.tipo = { [Op.in]: ["servico", "serviço"] };
    const own = await ERP.Produto.findAndCountAll({
      where,
      order: [["nome", "ASC"]],
      limit: pg.limit,
      offset: pg.offset,
    });
    const refs =
      q.tipo === "servico"
        ? []
        : require("./medicamentos-referencia.json").filter((x) =>
            x.nome
              .toLocaleLowerCase("pt-BR")
              .includes(term.toLocaleLowerCase("pt-BR")),
          );
    return {
      personalizados: await m.Cadastro.findAll({
        where: {
          empresa_id: ctx.empresaId,
          tipo: "medicamento",
          ativo: true,
          ...(term
            ? {
                [Op.or]: [
                  { nome: { [Op.like]: "%" + term + "%" } },
                  {
                    dados: { principioAtivo: { [Op.like]: "%" + term + "%" } },
                  },
                ],
              }
            : {}),
        },
        limit: pg.limit,
        offset: pg.offset,
        order: [["nome", "ASC"]],
      }),
      linhas: own.rows,
      total: own.count,
      referencias: refs.slice(pg.offset, pg.offset + pg.limit).map((x) => ({
        ...x,
        somenteLeitura: true,
        origem: "catalogo_referencia",
        classificacaoClinica: "não validada",
      })),
      totalReferencias: refs.length,
    };
  };
}
module.exports = { instalar };
