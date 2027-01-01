"use strict";
const { Op } = require("sequelize"),
  C = require("../../../frontend/components/venda-calculos");
const fail = (m, status = 400) => Object.assign(Error(m), { status });
const text = (v) => String(v ?? "").trim(),
  norm = (v) => text(v).toLocaleLowerCase("pt-BR");
const json = (v, fallback) => {
  if (typeof v !== "string") return v ?? fallback;
  try {
    return JSON.parse(v);
  } catch {
    return fallback;
  }
};
function criar(m) {
  const {
    Profissional,
    PerfilComissao,
    Comissao,
    RegraComissaoProfissional: Regra,
    Venda,
    Cliente,
  } = m;
  const db = Profissional.sequelize;
  const preparar = (options) => require("./estrutura").preparar(Regra, options);
  async function contexto(empresa, transaction) {
    await preparar({ transaction });
    const options = { where: { empresa_id: empresa }, transaction };
    const [profissionais, perfis, legadas, diretas] = await Promise.all([
      Profissional.findAll(options),
      PerfilComissao.findAll(options),
      Comissao.findAll(options),
      Regra.findAll(options),
    ]);
    return { profissionais, perfis, legadas, diretas };
  }
  function porPerfil(ctx, perfil) {
    const nome = norm(perfil?.perfilVendedor ?? perfil),
      id = perfil?.id;
    const resultado = new Map(),
      ambiguos = new Set(),
      pendencias = [];
    for (const r of ctx.legadas.filter((r) => norm(r.perfilProduto) === nome)) {
      const vendedores = ctx.perfis.filter(
        (p) =>
          p.tipo !== "produto" &&
          norm(p.perfilVendedor) === norm(r.perfilVendedor),
      );
      let membros = [];
      if (vendedores.length === 1)
        membros = ctx.profissionais.filter(
          (p) => String(p.perfilComissao) === String(vendedores[0].id),
        );
      if (!membros.length && !vendedores.length) {
        const exatos = ctx.profissionais.filter(
          (p) => norm(p.nome) === norm(r.perfilVendedor),
        );
        if (exatos.length === 1) membros = exatos;
      }
      if (!membros.length) {
        pendencias.push({
          regraId: r.id,
          motivo: "perfil_vendedor_sem_vinculo_univoco",
        });
        continue;
      }
      for (const p of membros) {
        const key = String(p.id),
          pct = Number(r.percentual),
          anterior = resultado.get(key);
        if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
          ambiguos.add(key);
          continue;
        }
        if (anterior && anterior.percentual !== pct) {
          ambiguos.add(key);
          continue;
        }
        resultado.set(key, {
          profissionalId: p.id,
          profissionalNome: p.nome,
          percentual: pct,
          perfilProdutoId: id || null,
          origem: "perfil_vendedor",
        });
      }
    }
    for (const key of ambiguos) {
      resultado.delete(key);
      pendencias.push({
        profissionalId: key,
        motivo: "percentuais_conflitantes",
      });
    }
    const diretas = ctx.diretas.filter(
      (r) => String(r.perfilProdutoId) === String(id),
    );
    if (diretas.length) {
      resultado.clear();
      pendencias.length = 0;
    }
    // O cadastro de profissionais seleciona um perfil de PRODUTO. Esse vínculo
    // é direto por ID e não depende de haver um perfil de vendedor homônimo.
    const percentualValido = (v) =>
      v != null &&
      String(v).trim() !== "" &&
      Number.isFinite(Number(v)) &&
      Number(v) >= 0 &&
      Number(v) <= 100;
    const taxas = [
      ...new Set(
        ctx.legadas
          .filter(
            (r) =>
              norm(r.perfilProduto) === nome && percentualValido(r.percentual),
          )
          .map((r) => Number(r.percentual)),
      ),
    ];
    const membrosDiretos = ctx.profissionais.filter(
      (p) =>
        p.perfilComissao != null && String(p.perfilComissao) === String(id),
    );
    for (const p of membrosDiretos) {
      const percentual = percentualValido(p.comissao)
        ? Number(p.comissao)
        : taxas.length === 1
          ? taxas[0]
          : taxas.length === 0 &&
              percentualValido(perfil.percentual) &&
              Number(perfil.percentual) > 0
            ? Number(perfil.percentual)
            : null;
      resultado.set(String(p.id), {
        profissionalId: p.id,
        profissionalNome: p.nome,
        percentual,
        perfilProdutoId: id,
        origem: "cadastro_profissional",
      });
      if (percentual == null)
        pendencias.push({
          profissionalId: p.id,
          motivo:
            taxas.length > 1
              ? "percentuais_conflitantes"
              : "percentual_nao_definido",
        });
    }
    for (const r of diretas.filter((r) => r.ativo !== false && r.ativo !== 0)) {
      const p = ctx.profissionais.find(
        (p) => String(p.id) === String(r.profissionalId),
      );
      if (p)
        resultado.set(String(p.id), {
          profissionalId: p.id,
          profissionalNome: p.nome,
          percentual: Number(r.percentual),
          perfilProdutoId: id,
          origem: "vinculo_direto",
        });
      else
        pendencias.push({ regraId: r.id, motivo: "profissional_inexistente" });
    }
    return {
      regras: [...resultado.values()].sort((a, b) =>
        a.profissionalNome.localeCompare(b.profissionalNome),
      ),
      pendencias: pendencias.filter(
        (p) =>
          !p.profissionalId ||
          resultado.get(String(p.profissionalId))?.percentual == null,
      ),
    };
  }
  async function listar(empresa, perfil, transaction) {
    const ctx = await contexto(empresa, transaction),
      matches = ctx.perfis.filter(
        (p) =>
          p.tipo === "produto" &&
          (String(p.id) === String(perfil) ||
            norm(p.perfilVendedor) === norm(perfil)),
      );
    if (matches.length !== 1)
      return {
        regras: [],
        pendencias: [{ motivo: "perfil_produto_ausente_ou_ambiguo" }],
      };
    return porPerfil(ctx, matches[0]);
  }
  async function vincular(empresa, perfilId, regras) {
    if (!Array.isArray(regras) || !regras.length || regras.length > 500)
      throw fail("Lista de profissionais inválida.");
    await preparar();
    return db.transaction(async (transaction) => {
      const perfil = await PerfilComissao.findOne({
        where: { id: perfilId, empresa_id: empresa, tipo: "produto" },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!perfil)
        throw fail("Perfil de produto não encontrado nesta empresa.", 404);
      const ids = new Set();
      for (const r of regras) {
        if (ids.has(String(r.profissionalId)))
          throw fail("Profissional repetido.");
        ids.add(String(r.profissionalId));
        if (
          r.percentual == null ||
          String(r.percentual).trim() === "" ||
          !Number.isFinite(Number(r.percentual)) ||
          Number(r.percentual) < 0 ||
          Number(r.percentual) > 100 ||
          Number(Number(r.percentual).toFixed(2)) !== Number(r.percentual)
        )
          throw fail("Percentual deve estar entre 0 e 100.");
        if (
          !(await Profissional.findOne({
            where: { id: r.profissionalId, empresa_id: empresa },
            transaction,
          }))
        )
          throw fail("Profissional não encontrado nesta empresa.", 404);
      }
      // Desativação preserva a trilha da configuração anterior; nenhum histórico é excluído.
      await Regra.update(
        { ativo: false },
        {
          where: { empresa_id: empresa, perfilProdutoId: perfil.id },
          transaction,
        },
      );
      for (const r of regras) {
        const [row] = await Regra.findOrCreate({
          where: {
            empresa_id: empresa,
            perfilProdutoId: perfil.id,
            profissionalId: r.profissionalId,
          },
          defaults: { percentual: Number(r.percentual), ativo: true },
          transaction,
        });
        await row.update(
          { percentual: Number(r.percentual), ativo: true },
          { transaction },
        );
      }
      return listar(empresa, perfil.id, transaction);
    });
  }
  function responsavel(ctx, venda, item = {}) {
    const id = item.profissionalId ?? venda.profissionalId,
      nome = item.profissionalNome ?? item.profissional ?? venda.profissional;
    if (id != null && id !== "") {
      const p = ctx.profissionais.find((p) => String(p.id) === String(id));
      return p || null;
    }
    const rows = ctx.profissionais.filter((p) => norm(p.nome) === norm(nome));
    return rows.length === 1 ? rows[0] : null;
  }
  async function capturar(empresa, venda, antes, transaction) {
    const ctx = await contexto(empresa, transaction);
    const p = responsavel(ctx, venda);
    if (venda.profissionalId && !p)
      throw fail("Profissional da venda não pertence à empresa.", 404);
    if (p) {
      venda.profissionalId = p.id;
      venda.profissional = p.nome;
    }
    venda.itens = (venda.itens || []).map((item, index) => {
      const pro = responsavel(ctx, venda, item),
        perfil = item.produto?.perfilComissao ?? item.perfilComissao;
      if (item.profissionalId && !pro)
        throw fail("Profissional do item não pertence à empresa.", 404);
      const anterior = antes?.itens?.[index]?.comissaoSnapshot;
      const pctAntigo =
        anterior?.versao === 1 &&
        anterior.estado === "registrada" &&
        Number(anterior.empresaId) === Number(empresa) &&
        String(anterior.profissionalId) === String(pro?.id) &&
        String(antes.itens[index].produto?.id) === String(item.produto?.id)
          ? anterior
          : null;
      const matches = ctx.perfis.filter(
        (p) =>
          p.tipo === "produto" &&
          (String(p.id) === String(perfil) ||
            norm(p.perfilVendedor) === norm(perfil)),
      );
      const regraEncontrada =
        pro && matches.length === 1
          ? porPerfil(ctx, matches[0]).regras.find(
              (r) => String(r.profissionalId) === String(pro.id),
            )
          : null;
      const regra =
        regraEncontrada?.percentual != null ? regraEncontrada : null;
      const baseCentavos = C.centavos(
        item.totalFinal ??
          C.calcularItem(
            item.quantidade,
            item.valorUnitario,
            item.desconto || 0,
          ).totalFinal,
      );
      let snapshot;
      const antigaFinal =
        antes && ["pago", "parcial"].includes(norm(antes.status));
      if (antigaFinal && !pctAntigo) {
        // Não transformar a regra de hoje em um suposto fato histórico.
        snapshot = {
          versao: 1,
          empresaId: Number(empresa),
          estado: "pendente",
          motivo: "historico_exige_revisao",
          baseCentavos,
        };
      } else if (pro && (pctAntigo || regra)) {
        const percentual = pctAntigo?.percentual ?? regra.percentual;
        snapshot = {
          versao: 1,
          empresaId: Number(empresa),
          profissionalId: pro.id,
          profissionalNome: pro.nome,
          perfilProdutoId: pctAntigo?.perfilProdutoId ?? regra.perfilProdutoId,
          percentual,
          baseCentavos,
          valorCentavos: Math.round((baseCentavos * percentual) / 100),
          registradoEm: pctAntigo?.registradoEm ?? new Date().toISOString(),
          estado: ["pago", "parcial"].includes(norm(venda.status))
            ? "registrada"
            : "rascunho",
        };
      } else
        snapshot = {
          versao: 1,
          empresaId: Number(empresa),
          estado: "pendente",
          motivo: !pro
            ? "responsavel_nao_identificado"
            : "regra_de_comissao_nao_definida",
          baseCentavos,
        };
      return { ...item, comissaoSnapshot: snapshot };
    });
    return venda;
  }
  function dataBR(v, fim = false) {
    if (!v) return null;
    const s = String(v);
    const a = s.split("/");
    const iso = a.length === 3 ? `${a[2]}-${a[1]}-${a[0]}` : s.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw fail("Data inválida.");
    const d = new Date(iso + (fim ? "T23:59:59.999-03:00" : "T00:00:00-03:00"));
    if (!Number.isFinite(+d)) throw fail("Data inválida.");
    return d;
  }
  async function relatorio(empresa, filtros = {}) {
    const ctx = await contexto(empresa),
      where = { empresa_id: empresa };
    const inicio = dataBR(filtros.dataInicio),
      fim = dataBR(filtros.dataFim, true);
    if (inicio || fim)
      where.data = {
        ...(inicio ? { [Op.gte]: inicio } : {}),
        ...(fim ? { [Op.lte]: fim } : {}),
      };
    if (filtros.numeroVenda) where.id = filtros.numeroVenda;
    const clientes = Cliente
      ? await Cliente.findAll({
          where: { empresa_id: empresa },
          attributes: ["id", "grupo_cliente"],
        })
      : [];
    const linhas = [],
      pendencias = [];
    let offset = 0;
    while (true) {
      const rows = await Venda.findAll({
        where,
        order: [["id", "ASC"]],
        limit: 500,
        offset,
      });
      if (!rows.length) break;
      for (const venda of rows) {
        if (!["pago", "parcial"].includes(norm(venda.status))) continue;
        if (
          filtros.cliente &&
          filtros.cliente !== "Todos" &&
          norm(filtros.cliente) !== norm(venda.cliente)
        )
          continue;
        if (
          filtros.grupoCliente &&
          filtros.grupoCliente !== "Todos" &&
          norm(
            clientes.find((c) => String(c.id) === String(venda.clienteId))
              ?.grupo_cliente,
          ) !== norm(filtros.grupoCliente)
        )
          continue;
        for (const [index, item] of json(venda.itens, []).entries()) {
          const prod = item.produto || {},
            nome = prod.nome || item.nome || item.descricao || "",
            tipo = norm(prod.tipo || item.tipo);
          if (
            ["produto", "servico"].includes(norm(filtros.tipoRelatorio)) &&
            tipo !== norm(filtros.tipoRelatorio)
          )
            continue;
          if (
            filtros.produto &&
            filtros.produto !== "Todos" &&
            norm(filtros.produto) !== norm(nome)
          )
            continue;
          if (
            filtros.marca &&
            filtros.marca !== "Todos" &&
            norm(filtros.marca) !== norm(prod.marca || item.marca)
          )
            continue;
          const snap = item.comissaoSnapshot;
          const pro = responsavel(ctx, venda, item);
          let id, nomeProf, pct, base, valor;
          if (
            snap?.versao === 1 &&
            Number(snap.empresaId) === Number(empresa) &&
            snap.estado === "registrada" &&
            snap.profissionalId != null
          ) {
            id = snap.profissionalId;
            nomeProf =
              ctx.profissionais.find((p) => String(p.id) === String(id))
                ?.nome || snap.profissionalNome;
            pct = snap.percentual;
            base = snap.baseCentavos;
            valor = snap.valorCentavos;
          } else if (
            !snap &&
            pro &&
            item.percentualComissao != null &&
            item.valorComissao != null
          ) {
            id = pro.id;
            nomeProf = pro.nome;
            pct = Number(item.percentualComissao);
            base = C.centavos(
              item.totalFinal ??
                Number(item.quantidade || 1) * Number(item.valorUnitario || 0),
            );
            valor = C.centavos(item.valorComissao);
          } else {
            pendencias.push({
              vendaId: venda.id,
              indice: index,
              produto: nome,
              motivo:
                snap?.motivo ||
                (!pro
                  ? "responsavel_historico_nao_identificado"
                  : "percentual_historico_nao_registrado"),
            });
            continue;
          }
          if (
            !nomeProf ||
            ![Number(pct), Number(base), Number(valor)].every(
              Number.isFinite,
            ) ||
            Number(pct) < 0 ||
            Number(pct) > 100
          ) {
            pendencias.push({
              vendaId: venda.id,
              indice: index,
              motivo: "snapshot_inconsistente",
            });
            continue;
          }
          if (
            filtros.profissional &&
            filtros.profissional !== "Todos" &&
            String(filtros.profissional) !== String(id) &&
            norm(filtros.profissional) !== norm(nomeProf)
          )
            continue;
          linhas.push({
            vendaId: venda.id,
            data: venda.data,
            profissionalId: id,
            profissional: nomeProf,
            cliente: venda.cliente || "",
            produto: nome,
            produtoId: prod.id || item.produtoId,
            tipoProduto: tipo,
            marca: prod.marca || item.marca || "",
            perfilComissao: prod.perfilComissao || item.perfilComissao || "",
            quantidade: Number(item.quantidade ?? 1),
            valorUnitario: Number(item.valorUnitario || 0),
            totalVenda: Number(base) / 100,
            percentualComissao: Number(pct),
            valorComissao: Number(valor) / 100,
          });
        }
      }
      offset += rows.length;
      if (rows.length < 500) break;
    }
    return {
      linhas,
      pendencias,
      totais: {
        totalVendas:
          linhas.reduce((n, l) => n + C.centavos(l.totalVenda), 0) / 100,
        totalComissoes:
          linhas.reduce((n, l) => n + C.centavos(l.valorComissao), 0) / 100,
        qtdLinhas: linhas.length,
        qtdPendencias: pendencias.length,
      },
    };
  }
  return {
    preparar,
    listar,
    vincular,
    capturar,
    relatorio,
    contexto,
    porPerfil,
    responsavel,
  };
}
module.exports = { criar };
