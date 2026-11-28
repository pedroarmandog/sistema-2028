// Buscar última chave Pix da empresa
exports.getUltimaChavePix = async (req, res) => {
  try {
    const empresaId = req.user?.empresaId;
    if (!empresaId) {
      return res
        .status(400)
        .json({ erro: "Empresa não identificada no token" });
    }
    const empresa = await Empresa.findByPk(empresaId);
    if (!empresa) {
      return res.status(404).json({ erro: "Empresa não encontrada" });
    }
    res.json({ ultimaChavePix: empresa.ultimaChavePix || "" });
  } catch (error) {
    console.error("Erro ao buscar última chave Pix:", error);
    res.status(500).json({ erro: "Erro ao buscar última chave Pix" });
  }
};

// Atualizar última chave Pix da empresa
exports.setUltimaChavePix = async (req, res) => {
  try {
    const empresaId = req.user?.empresaId;
    if (!empresaId) {
      return res
        .status(400)
        .json({ erro: "Empresa não identificada no token" });
    }
    const { ultimaChavePix } = req.body;
    if (typeof ultimaChavePix !== "string") {
      return res.status(400).json({ erro: "Chave Pix inválida" });
    }
    const empresa = await Empresa.findByPk(empresaId);
    if (!empresa) {
      return res.status(404).json({ erro: "Empresa não encontrada" });
    }
    empresa.ultimaChavePix = ultimaChavePix;
    await empresa.save();
    res.json({ sucesso: true, ultimaChavePix });
  } catch (error) {
    console.error("Erro ao atualizar última chave Pix:", error);
    res.status(500).json({ erro: "Erro ao atualizar última chave Pix" });
  }
};
const { Empresa, Usuario, sequelize } = require("../models");
const { Op, QueryTypes } = require("sequelize");
const fs = require("fs");
const path = require("path");

// Listar todas as empresas
exports.listarEmpresas = async (req, res) => {
  try {
    const id = require("../services/multiempresa/contexto").empresa(req);
    res.json(
      await Empresa.findAll({ where: { id }, order: [["nome", "ASC"]] }),
    );
  } catch (e) {
    require("../services/multiempresa/contexto").resposta(res, e);
  }
};

// Buscar empresa por ID
exports.buscarEmpresa = async (req, res) => {
  try {
    try {
      console.log(
        `[buscarEmpresa] req.user=${JSON.stringify(req.user)} requested=${req.params.id}`,
      );
    } catch (e) {}
    const empresa = await Empresa.findOne({
      where: {
        id: req.params.id,
        [require("sequelize").Op.and]: [{ id: req.user.empresaId }],
      },
    });
    if (!empresa) {
      return res.status(404).json({ erro: "Empresa não encontrada" });
    }

    // verificar acesso do usuário
    const empresaId = req.user?.empresaId;
    const grupo =
      req.user && req.user.grupoUsuario
        ? String(req.user.grupoUsuario).toLowerCase()
        : "";
    const isMaster = false;
    if (!isMaster && empresaId && Number(empresa.id) !== Number(empresaId)) {
      return res
        .status(403)
        .json({ erro: "Acesso negado à empresa solicitada" });
    }

    res.json(empresa);
  } catch (error) {
    console.error("Erro ao buscar empresa:", error);
    res.status(500).json({ erro: "Erro ao buscar empresa" });
  }
};

// Debug: retornar req.user e registro de Usuario (temporário)
exports.whoami = async (req, res) => {
  try {
    const usuario =
      req.user && req.user.id
        ? await Usuario.findByPk(req.user.id, {
            attributes: [
              "id",
              "nome",
              "usuario",
              "grupoUsuario",
              "empresas",
              "ativo",
            ],
          })
        : null;
    return res.json({ reqUser: req.user || null, usuarioDb: usuario });
  } catch (err) {
    console.error("Erro whoami:", err);
    return res.status(500).json({ error: "erro interno" });
  }
};

// Criar empresa
exports.criarEmpresa = (req, res) =>
  res
    .status(403)
    .json({ erro: "Criação de empresas é exclusiva do Admin central." });

// Atualizar empresa
exports.atualizarEmpresa = async (req, res) => {
  try {
    const empresa = await Empresa.findOne({
      where: {
        id: req.params.id,
        [require("sequelize").Op.and]: [{ id: req.user.empresaId }],
      },
    });
    if (!empresa) {
      return res.status(404).json({ erro: "Empresa não encontrada" });
    }

    const dados = req.body;

    for (const k of [
      "id",
      "ativo",
      "ativa",
      "status",
      "plano",
      "empresa_id",
      "empresaId",
    ])
      delete dados[k];
    if (dados.cnpj && dados.cnpj !== empresa.cnpj) {
      const cnpj = String(dados.cnpj).replace(/\D/g, "");
      const outra = await Empresa.findOne({
        where: {
          cnpj: { [require("sequelize").Op.in]: [dados.cnpj, cnpj] },
          id: { [require("sequelize").Op.ne]: empresa.id },
        },
      });
      if (outra)
        return res
          .status(409)
          .json({ erro: "CNPJ já vinculado a outra empresa." });
    }
    if (dados.logo !== undefined)
      dados.logo = await require("../services/midias")
        .instancia()
        .referencia(req.user.empresaId, dados.logo, "empresa", {
          anterior: empresa.logo,
          publico: true,
        });
    await empresa.update(dados);
    res.json(empresa);
  } catch (error) {
    console.error("Erro ao atualizar empresa:", error);
    res.status(500).json({ erro: "Erro ao atualizar empresa" });
  }
};

// Deletar empresa
exports.deletarEmpresa = (req, res) =>
  res
    .status(403)
    .json({ erro: "Exclusão de empresas é exclusiva do Admin central." });

require("../services/multiempresa/guardaController")(module.exports);
