const { Cliente, Pet, Venda } = require("../models");
const { Op } = require("sequelize");
// Usando importação centralizada do models/index.js com as associações configuradas

exports.createCliente = async (req, res) => {
  try {
    const {
      nome,
      cpf,
      rg,
      data_nascimento,
      sexo,
      telefone,
      email,
      cep,
      endereco,
      numero,
      complemento,
      bairro,
      cidade,
      estado,
      limite_credito,
      grupo_cliente,
      perfil_desconto,
      como_nos_conheceu,
      observacoes,
      proximidade,
      ativo,
      telefones_adicionais,
      emails_adicionais,
      lembrete_automatico_ativo,
      lembrete_automatico_dias,
      // Campos fiscais (2026-08-01)
      tipo_pessoa,
      cnpj,
      inscricao_estadual,
      indicador_ie,
      codigo_ibge_municipio,
      pais,
      codigo_pais,
    } = req.body;

    const imagem_perfil = req.file ? req.file.filename : null;

    // Converter tipo_pessoa: "fisica" → "F", "juridica" → "J"
    let tipoPessoaConvertido = null;
    if (tipo_pessoa) {
      const tp = String(tipo_pessoa).toLowerCase();
      if (tp === "fisica" || tp === "f") tipoPessoaConvertido = "F";
      else if (tp === "juridica" || tp === "j") tipoPessoaConvertido = "J";
    }

    // Processar telefones e emails adicionais
    let telefonesAdicionaisArray = null;
    let emailsAdicionaisArray = null;

    if (telefones_adicionais) {
      try {
        telefonesAdicionaisArray =
          typeof telefones_adicionais === "string"
            ? JSON.parse(telefones_adicionais)
            : telefones_adicionais;
      } catch (e) {
        console.log("Erro ao processar telefones_adicionais:", e);
      }
    }

    if (emails_adicionais) {
      try {
        emailsAdicionaisArray =
          typeof emails_adicionais === "string"
            ? JSON.parse(emails_adicionais)
            : emails_adicionais;
      } catch (e) {
        console.log("Erro ao processar emails_adicionais:", e);
      }
    }

    // Calcular idade se data_nascimento foi fornecida
    let idade = null;
    if (data_nascimento) {
      const hoje = new Date();
      const nascimento = new Date(data_nascimento);
      idade = hoje.getFullYear() - nascimento.getFullYear();
      const mes = hoje.getMonth() - nascimento.getMonth();
      if (mes < 0 || (mes === 0 && hoje.getDate() < nascimento.getDate())) {
        idade--;
      }
    }

    if (
      grupo_cliente &&
      !(await require("../models/GrupoCliente").findOne({
        where: { nome: grupo_cliente, empresa_id: req.user.empresaId },
      }))
    )
      return res.status(400).json({ error: "Grupo não pertence à empresa." });
    const cliente = await Cliente.create({
      nome,
      cpf: cpf || null,
      rg: rg || null,
      data_nascimento,
      idade,
      sexo: sexo || null,
      telefone: telefone || null,
      email: email || null,
      telefones_adicionais: telefonesAdicionaisArray,
      emails_adicionais: emailsAdicionaisArray,
      cep,
      endereco,
      numero,
      complemento,
      bairro,
      cidade,
      estado,
      limite_credito,
      grupo_cliente,
      perfil_desconto,
      como_nos_conheceu,
      observacoes,
      proximidade,
      ativo,
      imagem_perfil,
      empresa_id: req.user?.empresaId || null,
      lembrete_automatico_ativo:
        lembrete_automatico_ativo === "true" ||
        lembrete_automatico_ativo === true,
      lembrete_automatico_dias: lembrete_automatico_dias
        ? parseInt(lembrete_automatico_dias, 10) || 30
        : 30,
      // Campos fiscais
      tipo_pessoa: tipoPessoaConvertido,
      cnpj: cnpj || null,
      inscricao_estadual: inscricao_estadual || null,
      indicador_ie:
        indicador_ie !== undefined && indicador_ie !== ""
          ? parseInt(indicador_ie, 10)
          : 9,
      codigo_ibge_municipio: codigo_ibge_municipio || null,
      pais: pais || "Brasil",
      codigo_pais: codigo_pais || "1058",
    });

    res.status(201).json({
      success: true,
      message: "Cliente criado com sucesso",
      cliente: cliente,
    });

    // Push Notification: Novo cliente cadastrado
    const { notificarEmpresa } = require("../services/pushNotificationService");
    if (cliente.empresa_id) {
      setImmediate(async () => {
        try {
          await notificarEmpresa(cliente.empresa_id, "novo_cliente", {
            nome: cliente.nome,
          });
        } catch (err) {
          console.error("[Push] Erro ao notificar novo cliente:", err);
        }
      });
    }

    // Nota: boas_vindas é disparado no cadastro do primeiro pet (petController)
  } catch (err) {
    console.error("Erro ao criar cliente:", err);

    // Tratar erros de duplicidade (CPF/email já cadastrados)
    if (err.name === "SequelizeUniqueConstraintError") {
      const campos = (err.errors || []).map((e) => e.path);
      let mensagem = "Já existe um cliente com esses dados.";
      if (campos.includes("cpf")) {
        mensagem = "Já existe um cliente com este CPF.";
      } else if (campos.includes("email")) {
        mensagem = "Já existe um cliente com este e-mail.";
      }
      return res.status(409).json({
        success: false,
        error: mensagem,
        details: err.message,
      });
    }

    res.status(500).json({
      success: false,
      error: "Erro ao criar o cliente",
      details: err.message,
    });
  }
};

exports.getAllClientes = async (req, res) => {
  try {
    if (!req.user?.empresaId)
      return res.status(403).json({ error: "Empresa não identificada" });
    const search = req.query.search || req.query.q;
    let whereClause =
      require("../services/buscaItens").condicaoBuscaCampos(search, [
        "nome",
        "email",
        "telefone",
        "cpf",
        "id",
      ]) || {};
    // A consulta básica não depende da instalação/versão do código de exibição.
    // O filtro da empresa continua obrigatório, também após ampliar a pesquisa.
    whereClause = await require("../services/buscaItens").ampliarBuscaComercial(
      Cliente,
      whereClause,
      req.user.empresaId,
      search,
      "clientes",
    );

    // Filtro obrigatório por empresa
    if (req.user?.empresaId) {
      whereClause.empresa_id = req.user.empresaId;
    }

    const inteiro = (v, padrao, min, max) => {
      const n = Number(v);
      return Number.isFinite(n) && String(v ?? "").trim() !== ""
        ? Math.max(min, Math.min(Math.floor(n), max))
        : padrao;
    };
    const limit = inteiro(req.query.limit ?? req.query.pageSize, 100, 1, 1000);
    const page = inteiro(req.query.page, 1, 1, Number.MAX_SAFE_INTEGER);
    const offset = inteiro(
      req.query.offset,
      (page - 1) * limit,
      0,
      Number.MAX_SAFE_INTEGER,
    );
    const total = await Cliente.count({ where: whereClause });
    const clientes = await Cliente.findAll({
      where: whereClause,
      attributes: [
        "id",
        "nome",
        "email",
        "telefone",
        "cpf",
        "cidade",
        "ativo",
        "createdAt",
        "grupo_cliente",
        "imagem_perfil",
        "data_nascimento",
      ],
      order: [
        ["createdAt", "DESC"],
        ["id", "DESC"],
      ], // Ordem estável entre páginas
      limit,
      offset,
    });

    // Carregar em lote somente os pets dos tutores desta página e empresa.
    // Não usar JOIN aqui: vários pets não podem alterar a paginação de clientes.
    const ids = clientes.map((cliente) => cliente.id);
    const pets = ids.length
      ? await Pet.findAll({
          where: {
            empresa_id: req.user.empresaId,
            cliente_id: { [Op.in]: ids },
          },
          attributes: ["id", "cliente_id", "nome"],
          order: [["nome", "ASC"], ["id", "ASC"]],
        })
      : [];
    const petsPorCliente = new Map();
    for (const pet of pets) {
      const chave = String(pet.cliente_id);
      if (!petsPorCliente.has(chave)) petsPorCliente.set(chave, []);
      petsPorCliente.get(chave).push({ id: pet.id, nome: pet.nome });
    }
    // Cadastro original é uma data civil; createdAt permanece a entrada técnica no PetHub.
    const datasOriginais = new Map();
    if (ids.length) {
      const { Perfil } = await require("../services/clienteInteligencia").preparar(Cliente.sequelize);
      const perfis = await Perfil.findAll({
        where: { empresa_id: req.user.empresaId, cliente_id: { [Op.in]: ids } },
        attributes: ["cliente_id", "cadastro_original"],
      });
      for (const perfil of perfis) datasOriginais.set(String(perfil.cliente_id), perfil.cadastro_original);
    }
    const clientesComPets = clientes.map((cliente) => ({
      ...cliente.get({ plain: true }),
      cadastro_original: datasOriginais.get(String(cliente.id)) || null,
      entrada_pethub: cliente.createdAt,
      pets: petsPorCliente.get(String(cliente.id)) || [],
    }));

    const pagina = Math.floor(offset / limit) + 1;
    const pagination = {
      total,
      limit,
      offset,
      page: pagina,
      totalPages: Math.ceil(total / limit),
      hasNext: offset + clientes.length < total,
      hasMore: offset + clientes.length < total,
      returned: clientes.length,
      hasPrevious: offset > 0,
      hasPrev: offset > 0,
      nextOffset: offset + limit,
      previousOffset: Math.max(0, offset - limit),
    };
    res.set("Cache-Control", "private, no-store");
    const totalGeral = search
      ? await Cliente.count({ where: { empresa_id: req.user.empresaId } })
      : total;
    // Contrato usado pela tela publicada e pela exportação; manter também o alias em inglês.
    const paginacao = {
      ...pagination,
      paginas: pagination.totalPages,
      totalGeral,
    };
    res.json({
      success: true,
      clientes: clientesComPets,
      paginacao,
      pagination,
      total,
      limit,
      offset,
    });
  } catch (err) {
    console.error("Erro ao buscar clientes:", err);
    res.status(500).json({
      success: false,
      error: "Erro ao buscar os clientes",
    });
  }
};

exports.getClienteById = async (req, res) => {
  try {
    const { id } = req.params;

    // Buscar cliente incluindo pets relacionados e vendas (histórico)
    const cliente = await Cliente.findOne({
      where: { id: id, empresa_id: req.user.empresaId },
      include: [
        {
          model: Pet,
          as: "pets",
          where: { empresa_id: req.user.empresaId },
          required: false,
          // Incluir tags para que a UI de client-details possa renderizá-las
          attributes: [
            "id",
            "nome",
            "raca",
            "genero",
            "data_nascimento",
            "porte",
            "pelagem",
            "chip",
            "pedigree_rg",
            "alergias",
            "observacao",
            "tags",
            "ativo",
          ],
        },
        {
          model: Venda,
          as: "vendas",
          where: { empresa_id: req.user.empresaId },
          required: false,
          attributes: [
            "id",
            "data",
            "totais",
            "totalPago",
            "status",
            "createdAt",
          ],
          required: false,
        },
      ],
      order: [[{ model: Venda, as: "vendas" }, "data", "DESC"]],
    });

    if (!cliente) {
      return res.status(404).json({
        success: false,
        error: "Cliente não encontrado",
      });
    }

    // Enriquecer retorno com propriedade 'historico' esperada pelo frontend
    let clienteObj = cliente.get ? cliente.get({ plain: true }) : cliente;
    clienteObj.historico = (clienteObj.vendas || []).map((v) => ({
      id: v.id,
      codigoComercial: v.codigoComercial,
      data_hora: v.data,
      tipo: "Venda",
      total:
        v.totais && v.totais.final
          ? v.totais.final
          : (v.totais && v.totais.total) || null,
      pago: v.totalPago || null,
      status: v.status,
    }));

    res.json({
      success: true,
      cliente: clienteObj,
    });
  } catch (err) {
    console.error("Erro ao buscar cliente:", err);
    res.status(500).json({
      success: false,
      error: "Erro ao buscar o cliente",
    });
  }
};

exports.updateCliente = async (req, res) => {
  try {
    const { id } = req.params;
    const updates = { ...req.body };
    delete updates.empresa_id;
    delete updates.empresaId;
    delete updates.id;

    // Converter tipo_pessoa: "fisica" → "F", "juridica" → "J"
    if ("tipo_pessoa" in updates && updates.tipo_pessoa) {
      const tp = String(updates.tipo_pessoa).toLowerCase();
      if (tp === "fisica" || tp === "f") updates.tipo_pessoa = "F";
      else if (tp === "juridica" || tp === "j") updates.tipo_pessoa = "J";
    }

    // Converter campos vazios para null (campos opcionais)
    const camposOpcionais = [
      "cpf",
      "rg",
      "sexo",
      "telefone",
      "email",
      "cep",
      "endereco",
      "numero",
      "complemento",
      "bairro",
      "cidade",
      "estado",
      "cnpj",
      "inscricao_estadual",
      "codigo_ibge_municipio",
      "grupo_cliente",
      "perfil_desconto",
      "como_nos_conheceu",
      "observacoes",
      "proximidade",
    ];
    for (const campo of camposOpcionais) {
      if (
        campo in updates &&
        (updates[campo] === "" || updates[campo] === null)
      ) {
        updates[campo] = null;
      }
    }

    // Processar telefones e emails adicionais
    if (updates.telefones_adicionais) {
      try {
        updates.telefones_adicionais =
          typeof updates.telefones_adicionais === "string"
            ? JSON.parse(updates.telefones_adicionais)
            : updates.telefones_adicionais;
      } catch (e) {
        console.log(
          "Erro ao processar telefones_adicionais na atualização:",
          e,
        );
      }
    }

    if (updates.emails_adicionais) {
      try {
        updates.emails_adicionais =
          typeof updates.emails_adicionais === "string"
            ? JSON.parse(updates.emails_adicionais)
            : updates.emails_adicionais;
      } catch (e) {
        console.log("Erro ao processar emails_adicionais na atualização:", e);
      }
    }

    // Converter campos booleanos/numéricos enviados via FormData como string
    if ("lembrete_automatico_ativo" in updates) {
      updates.lembrete_automatico_ativo =
        updates.lembrete_automatico_ativo === "true" ||
        updates.lembrete_automatico_ativo === true;
    }
    if ("lembrete_automatico_dias" in updates) {
      updates.lembrete_automatico_dias =
        parseInt(updates.lembrete_automatico_dias, 10) || 30;
    }

    // Recalcular idade se data_nascimento foi atualizada
    if (updates.data_nascimento) {
      const hoje = new Date();
      const nascimento = new Date(updates.data_nascimento);
      updates.idade = hoje.getFullYear() - nascimento.getFullYear();
      const mes = hoje.getMonth() - nascimento.getMonth();
      if (mes < 0 || (mes === 0 && hoje.getDate() < nascimento.getDate())) {
        updates.idade--;
      }
    }

    if (
      updates.grupo_cliente &&
      !(await require("../models/GrupoCliente").findOne({
        where: { nome: updates.grupo_cliente, empresa_id: req.user.empresaId },
      }))
    )
      return res.status(400).json({ error: "Grupo não pertence à empresa." });
    const [updatedRows] = await Cliente.update(updates, {
      where: {
        id: id,
        ...(req.user?.empresaId ? { empresa_id: req.user.empresaId } : {}),
      },
    });

    if (updatedRows === 0) {
      return res.status(404).json({
        success: false,
        error: "Cliente não encontrado",
      });
    }

    const clienteAtualizado = await Cliente.findOne({
      where: { id: id, empresa_id: req.user.empresaId },
    });

    res.json({
      success: true,
      message: "Cliente atualizado com sucesso",
      cliente: clienteAtualizado,
    });
  } catch (err) {
    console.error("Erro ao atualizar cliente:", err);
    res.status(500).json({
      success: false,
      error: "Erro ao atualizar o cliente",
      details: err.message,
    });
  }
};

exports.deleteCliente = async (req, res) => {
  try {
    const { id } = req.params;

    // Verificar se o cliente existe e pertence à empresa
    const cliente = await Cliente.findOne({
      where: {
        id,
        ...(req.user?.empresaId ? { empresa_id: req.user.empresaId } : {}),
      },
    });
    if (!cliente) {
      return res.status(404).json({
        success: false,
        error: "Cliente não encontrado",
      });
    }

    // Deletar o cliente
    await cliente.destroy();

    res.json({
      success: true,
      message: "Cliente excluído com sucesso",
    });
  } catch (err) {
    console.error("Erro ao excluir cliente:", err);
    res.status(500).json({
      success: false,
      error: "Erro ao excluir o cliente",
    });
  }
};

require("../services/multiempresa/guardaController")(module.exports);
