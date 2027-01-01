"use strict";
// Cliente, pet, marca de idempotência e checkpoint usam a mesma transação.
const crypto = require("node:crypto");
const { Op } = require("sequelize");
const B = require("./modelos");
const I = require("../clienteInteligencia");
const V = require("./vinculoTutor");
const P = require("./pets");
const { campos, normalizar } = require("./campos");
const hash = (v) =>
  crypto.createHash("sha256").update(JSON.stringify(v)).digest("hex");
const preenchido = (v) => v != null && String(v).trim() !== "";
const fortes = ["codigoComercial", "cpf", "cnpj", "email"];
const identidade = (k, v) =>
  ["cpf", "cnpj"].includes(k) ? V.digitos(v) : V.texto(v);
function candidatos(clientes, d) {
  const tel = V.telefone(d.telefone);
  return clientes.filter(
    (c) =>
      fortes.some(
        (k) =>
          preenchido(d[k]) &&
          preenchido(c[k]) &&
          identidade(k, d[k]) === identidade(k, c[k]),
      ) ||
      (tel &&
        V.texto(d.nome) === V.texto(c.nome) &&
        V.telefones(c).includes(tel)),
  );
}
function normalizarPet(raw) {
  const base = Object.fromEntries(
    Object.entries(raw)
      .filter(([k, v]) => k.startsWith("pet_") && preenchido(v))
      .map(([k, v]) => [k.slice(4), v]),
  );
  if (!Object.keys(base).length) return null;
  const d = P.normalizar(base);
  for (const k of [
    "pedigree_rg",
    "alimentacao",
    "tags",
    "alergias",
    "foto_url",
  ]) {
    if (!preenchido(base[k])) continue;
    const value = String(base[k]).trim();
    if (value.length > (k === "pedigree_rg" ? 255 : 2000))
      throw I.erro("Pet · " + k + ": conteúdo muito longo.");
    if (k === "foto_url" && !/^\/uploads\/[\w/%.() -]+$/.test(value)) {
      let url;
      try {
        url = new URL(value);
      } catch {
        throw I.erro(
          "Foto do pet: informe uma URL HTTPS ou um caminho /uploads/.",
        );
      }
      if (url.protocol !== "https:" || url.username || url.password)
        throw I.erro("Foto do pet: informe uma URL HTTPS sem credenciais.");
    }
    d[k] = value;
  }
  d.origem_importacao = String(base.origem_importacao || "legado").trim();
  if (!/^[\p{L}\p{N} _.-]{1,80}$/u.test(d.origem_importacao))
    throw I.erro("Origem do código do pet inválida.");
  return d;
}
function encontrarPet(pets, d, cid) {
  if (!d) return null;
  const fortes = pets.filter(
    (p) =>
      (d.chip && p.chip === d.chip) ||
      (d.codigo_legado &&
        p.codigo_legado === d.codigo_legado &&
        p.origem_importacao === d.origem_importacao),
  );
  if (fortes.length > 1)
    throw I.erro("Microchip e código legado apontam para pets diferentes.");
  if (fortes.length && String(fortes[0].cliente_id) !== String(cid))
    throw I.erro(
      "Pet já pertence a outro tutor. A importação não transfere animais.",
    );
  if (fortes.length) return fortes[0];
  const nomes = pets.filter(
    (p) =>
      String(p.cliente_id) === String(cid) &&
      V.texto(p.nome) === V.texto(d.nome),
  );
  if (nomes.length > 1)
    throw I.erro(
      "Há mais de um pet com este nome no tutor. Informe microchip ou código legado para identificar o animal.",
    );
  if (
    nomes.length &&
    ((d.chip && nomes[0].chip && d.chip !== nomes[0].chip) ||
      (d.codigo_legado &&
        nomes[0].codigo_legado &&
        d.codigo_legado !== nomes[0].codigo_legado))
  )
    throw I.erro(
      "Pet com mesmo nome possui identificadores diferentes. Confira o cadastro antes de importar.",
    );
  return nomes[0] || null;
}
async function analisar(arquivo, mapa, empresa, usuario) {
  const db = B.sequelize,
    Cliente = db.models.Cliente,
    Pet = db.models.Pet || require("../../models/Pet");
  const permitidos = campos("clientes"),
    usados = mapa.filter((k) => k && k !== "ignorar");
  if (
    !usados.includes("nome") ||
    usados.some((k) => !Object.hasOwn(permitidos, k)) ||
    new Set(usados).size !== usados.length
  )
    throw I.erro(
      "Mapeamento inválido. Associe o Nome do tutor e não repita campos.",
    );
  const clientes = await Cliente.findAll({ where: { empresa_id: empresa } });
  const pets = await Pet.findAll({
    where: { empresa_id: empresa },
    attributes: { exclude: ["foto_url"] },
  });
  const feitas = new Set(
    (
      await B.Linha.findAll({
        where: { empresa_id: empresa, tipo: "clientes" },
        attributes: ["hash"],
      })
    ).map((r) => r.hash),
  );
  const linhas = [],
    vistos = new Set(),
    grupos = new Map();
  for (let i = 0; i < arquivo.linhas.length; i++) {
    const source = arquivo.linhas[i];
    if (!source.some(preenchido)) continue;
    const row = { linha: i + 2, conjunto: 1, acao: "criar", originais: source };
    try {
      const raw = {};
      mapa.forEach((k, n) => {
        if (Object.hasOwn(permitidos, k)) raw[k] = source[n];
      });
      const parsed = require("./normalizarCliente").preparar(raw);
      const dados = require("./servico").converter("clientes", parsed.dados);
      row.dados = dados;
      row.avisos = parsed.avisos;
      if (Object.keys(parsed.preservados).length)
        dados.observacoes = [
          dados.observacoes,
          "[Dados da importação para conferência]",
          ...Object.entries(parsed.preservados).map(([k, v]) => `${k}: ${v}`),
        ]
          .filter(Boolean)
          .join("\n");
      row.pet = normalizarPet(raw);
      const matches = candidatos(clientes, dados);
      if (matches.length > 1)
        throw I.erro(
          "Identificadores do tutor apontam para clientes diferentes. Confira a linha.",
        );
      const c = matches[0];
      if (
        dados.codigoComercial &&
        (!c || String(c.codigoComercial) !== String(dados.codigoComercial))
      )
        throw I.erro("Código comercial do tutor não encontrado nesta empresa.");
      const group = c?._grupo || (c ? "id:" + c.id : "linha:" + row.linha);
      row.clienteGrupo = group;
      if (c && !c._grupo) {
        row.existente = String(c.id);
        row.versao = c.updatedAt?.toISOString();
        row.acao = "vincular";
      }
      if (grupos.has(group)) {
        const first = grupos.get(group);
        for (const [k, v] of Object.entries(dados))
          if (
            preenchido(first[k]) &&
            identidade(k, first[k]) !== identidade(k, v)
          )
            throw I.erro(
              "O mesmo tutor possui dados divergentes nas linhas do arquivo. Padronize os dados antes de importar.",
            );
        Object.assign(first, dados);
      } else {
        grupos.set(group, { ...dados });
        if (!c)
          clientes.push({
            ...dados,
            id: "arquivo:" + row.linha,
            _grupo: group,
          });
      }
      const pet = encontrarPet(pets, row.pet, c?.id || "arquivo:" + row.linha);
      if (pet) {
        row.petExistente = String(pet.id);
        row.petVersao = pet.updatedAt?.toISOString();
      }
      row.classificacao = [
        c ? "Tutor identificado" : "Novo tutor",
        row.pet
          ? pet
            ? "Pet já cadastrado; dados preservados por padrão"
            : "Novo pet vinculado ao tutor"
          : "Somente cliente",
      ].join(" · ");
      // Pets do próprio arquivo são conferidos novamente na transação de gravação.
    } catch (e) {
      if (!e.status) throw e;
      row.erro = e.message;
      row.acao = "ignorar";
    }
    linhas.push(row);
  }
  for (const row of linhas) {
    if (row.erro) continue;
    row.dados = { ...grupos.get(row.clienteGrupo) };
    row.hash = hash([
      "clientes-pets-v1",
      Object.entries(row.dados).sort(),
      row.pet && Object.entries(row.pet).sort(),
    ]);
    if (feitas.has(row.hash) || vistos.has(row.hash)) {
      row.repetida = true;
      row.acao = "ignorar";
      row.aviso = "Esta linha já foi importada ou está repetida.";
    }
    vistos.add(row.hash);
  }
  const id = crypto.randomUUID();
  await B.Lote.create({
    id,
    empresa_id: empresa,
    usuario_id: usuario,
    tipo: "clientes",
    dados: JSON.stringify(linhas),
    expira: new Date(Date.now() + 3600000),
  });
  return {
    token: id,
    conjunto: true,
    linhas,
    centros: [],
    resumo: {
      total: linhas.length,
      validos: linhas.filter((r) => !r.erro).length,
      erros: linhas.filter((r) => r.erro).length,
      duplicados: linhas.filter(
        (r) => r.repetida || r.existente || r.petExistente,
      ).length,
      avisos: linhas.filter((r) => r.avisos?.length).length,
      pets: linhas.filter((r) => !r.erro && r.pet).length,
    },
  };
}
async function gravarLote({
  db,
  job,
  slice,
  escolhas,
  transaction,
  relatorio,
}) {
  const empresa = job.empresa_id,
    Cliente = db.models.Cliente,
    Pet = db.models.Pet || require("../../models/Pet");
  const cont = { criados: 0, atualizados: 0, ignorados: 0, rejeitados: 0 };
  const clientes = await Cliente.findAll({
    where: { empresa_id: empresa },
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  const pets = await Pet.findAll({
    where: { empresa_id: empresa },
    attributes: { exclude: ["foto_url"] },
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  const grupos = slice.map((row) =>
    hash(["clientes-pets-grupo", job.id, row.clienteGrupo]),
  );
  const marcas = new Map(
    (
      await B.Linha.findAll({
        where: {
          empresa_id: empresa,
          tipo: "cliente_grupo",
          hash: { [Op.in]: grupos },
        },
        transaction,
      })
    ).map((r) => [r.hash, r]),
  );
  const feitas = new Set(
    (
      await B.Linha.findAll({
        where: {
          empresa_id: empresa,
          tipo: "clientes",
          hash: { [Op.in]: slice.map((r) => r.hash).filter(Boolean) },
        },
        transaction,
      })
    ).map((r) => r.hash),
  );
  for (const row of slice) {
    const acao = escolhas[String(row.linha)] || row.acao;
    const entry = { linha: row.linha, conjunto: true, acao };
    if (row.erro) {
      cont.rejeitados++;
      relatorio.push({ ...entry, motivo: row.erro });
      continue;
    }
    if (row.repetida || acao === "ignorar" || feitas.has(row.hash)) {
      cont.ignorados++;
      relatorio.push({
        ...entry,
        motivo: row.aviso || "Ignorado ou já importado.",
      });
      continue;
    }
    let cliente, pet, dados, petDados, grupo, marca;
    try {
      if (!["criar", "atualizar", "vincular"].includes(acao))
        throw I.erro("Ação inválida.");
      dados = { ...row.dados };
      delete dados.codigoComercial;
      petDados = normalizarPet(
        Object.fromEntries(
          Object.entries(row.pet || {}).map(([k, v]) => ["pet_" + k, v]),
        ),
      );
      grupo = hash(["clientes-pets-grupo", job.id, row.clienteGrupo]);
      marca = marcas.get(grupo);
      const matches = candidatos(clientes, row.dados);
      if (matches.length > 1)
        throw I.erro("Identificadores do tutor ficaram ambíguos. Reanalise.");
      cliente = marca
        ? clientes.find((c) => String(c.id) === String(marca.registro))
        : matches[0];
      if (
        marca &&
        (!cliente ||
          (matches.length && String(matches[0].id) !== String(cliente.id)))
      )
        throw I.erro("Vínculo do tutor mudou durante a importação. Reanalise.");
      if (
        !marca &&
        row.existente &&
        (!cliente || String(cliente.id) !== row.existente)
      )
        throw I.erro("Tutor alterado desde a prévia. Reanalise.");
      if (!marca && !row.existente && cliente)
        throw I.erro(
          "Tutor cadastrado após a prévia. Reanalise para conferir o vínculo.",
        );
      if (
        !marca &&
        acao === "atualizar" &&
        row.versao &&
        cliente?.updatedAt?.toISOString() !== row.versao
      )
        throw I.erro("Tutor atualizado após a prévia. Reanalise.");
      pet = encontrarPet(pets, petDados, cliente?.id || "novo");
      if (row.petExistente && (!pet || String(pet.id) !== row.petExistente))
        throw I.erro("Pet alterado desde a prévia. Reanalise.");
      if (
        acao === "atualizar" &&
        row.petVersao &&
        pet?.updatedAt?.toISOString() !== row.petVersao
      )
        throw I.erro("Pet atualizado após a prévia. Reanalise.");
      if (petDados && pet?.codigo_legado && !petDados.codigo_legado)
        petDados.origem_importacao = pet.origem_importacao;
      if (
        petDados &&
        pet &&
        acao === "atualizar" &&
        pet.codigo_legado &&
        petDados.codigo_legado &&
        (pet.codigo_legado !== petDados.codigo_legado ||
          pet.origem_importacao !== petDados.origem_importacao)
      )
        throw I.erro("Origem/código legado do pet diverge do cadastro.");
      if (!cliente)
        await Cliente.build({ ...dados, empresa_id: empresa }).validate();
      if (petDados)
        await Pet.build({
          ...pet?.get({ plain: true }),
          ...petDados,
          cliente_id: cliente?.id || 1,
          empresa_id: empresa,
        }).validate();
    } catch (e) {
      if (!e.status && e.name !== "SequelizeValidationError") throw e;
      cont.rejeitados++;
      relatorio.push({ ...entry, acao: "rejeitado", motivo: e.message });
      continue;
    }
    // Erros de persistência interrompem e revertem o lote inteiro; nunca deixam cliente sem pet por falha parcial.
    if (!cliente) {
      cliente = await Cliente.create(
        { ...dados, empresa_id: empresa, importacao_ref: grupo },
        { transaction },
      );
      entry.clienteCriado = 1;
      clientes.push(cliente);
    } else if (acao === "atualizar" && !marca) {
      await cliente.update(dados, { transaction });
      entry.clienteAtualizado = 1;
    } else entry.clienteVinculado = 1;
    if ((entry.clienteCriado || entry.clienteAtualizado) && dados.cadastro_original)
      await I.salvar(db, empresa, cliente.id, { cadastro_original: dados.cadastro_original },
        { transaction, lote: job.lote_id });
    if (petDados) {
      if (!pet) {
        pet = await Pet.create(
          {
            ...petDados,
            cliente_id: cliente.id,
            empresa_id: empresa,
            importacao_ref: hash([job.id, row.hash]),
          },
          { transaction },
        );
        entry.petCriado = 1;
        pets.push(pet);
      } else if (acao === "atualizar") {
        await pet.update(petDados, { transaction });
        entry.petAtualizado = 1;
      } else entry.petMantido = 1;
    }
    if (!marca)
      await B.Linha.create(
        {
          empresa_id: empresa,
          tipo: "cliente_grupo",
          hash: grupo,
          registro: String(cliente.id),
        },
        { transaction },
      );
    await B.Linha.create(
      {
        empresa_id: empresa,
        tipo: "clientes",
        hash: row.hash,
        registro: String(cliente.id),
      },
      { transaction },
    );
    marcas.set(grupo, { registro: String(cliente.id) });
    feitas.add(row.hash);
    entry.aviso = !!row.avisos?.length;
    cont[
      entry.clienteCriado || entry.petCriado
        ? "criados"
        : entry.clienteAtualizado || entry.petAtualizado
          ? "atualizados"
          : "ignorados"
    ]++;
    relatorio.push({
      ...entry,
      cliente_id: cliente.id,
      pet_id: pet?.id,
      registro: String(cliente.id),
      motivo: [
        entry.clienteCriado
          ? "Cliente criado"
          : entry.clienteAtualizado
            ? "Cliente atualizado"
            : "Tutor preservado",
        petDados
          ? entry.petCriado
            ? "pet criado e vinculado"
            : entry.petAtualizado
              ? "pet atualizado; tutor preservado"
              : "pet existente preservado"
          : "sem pet nesta linha",
        ...(row.avisos || []),
      ].join(" · "),
    });
  }
  return cont;
}
function resumo(rows) {
  if (!rows.some((r) => r.conjunto)) return {};
  const total = (k) => rows.reduce((n, r) => n + Number(r[k] || 0), 0);
  return {
    conjunto: true,
    clientesCriados: total("clienteCriado"),
    clientesAtualizados: total("clienteAtualizado"),
    petsCriados: total("petCriado"),
    petsAtualizados: total("petAtualizado"),
    petsMantidos: total("petMantido"),
  };
}
module.exports = { analisar, gravarLote, normalizarPet, candidatos, resumo };
