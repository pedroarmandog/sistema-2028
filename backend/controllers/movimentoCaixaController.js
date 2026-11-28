const { MovimentoCaixa } = require("../models/MovimentoCaixa");
const { Op } = require("sequelize");

// Listar todos os movimentos (com filtro opcional por período)
exports.listarMovimentos = async (req, res) => {
  try {
    const { dataInicio, dataFim } = req.query;

    let where = { empresa_id: req.user.empresaId };
    let filtroAtivo = false;

    if (dataInicio && dataFim) {
      const inicio = new Date(dataInicio + "T00:00:00");
      const fim = new Date(dataFim + "T23:59:59");
      where = {
        empresa_id: req.user.empresaId,
        data: { [Op.between]: [inicio, fim] },
      };
      filtroAtivo = true;
    }

    const movimentos = await MovimentoCaixa.findAll({
      where,
      order: [["data", "DESC"]],
    });

    // Calcular resumo financeiro
    let entradas = 0;
    let saidas = 0;
    movimentos.forEach((m) => {
      const valor = parseFloat(m.valor) || 0;
      if (m.tipo === "entrada") entradas += valor;
      else saidas += valor;
    });
    const saldo = entradas - saidas;

    res.json({
      movimentos,
      resumo: { entradas, saidas, saldo },
      filtroAtivo,
    });
  } catch (error) {
    console.error("Erro ao listar movimentos:", error);
    res.status(500).json({ erro: "Erro ao listar movimentos" });
  }
};

// Buscar movimento por ID
exports.buscarMovimento = async (req, res) => {
  try {
    const movimento = await MovimentoCaixa.findOne({
      where: { id: req.params.id, empresa_id: req.user.empresaId },
    });
    if (!movimento) {
      return res.status(404).json({ erro: "Movimento não encontrado" });
    }
    res.json(movimento);
  } catch (error) {
    console.error("Erro ao buscar movimento:", error);
    res.status(500).json({ erro: "Erro ao buscar movimento" });
  }
};

// Criar movimento
exports.criarMovimento = async (req, res) => {
  try {
    const dados = await dadosMovimento(req);
    const movimento = await MovimentoCaixa.create({
      ...dados,
      empresa_id: req.user.empresaId,
      usuarioId: req.user.id,
    });
    res.status(201).json(movimento);
  } catch (error) {
    console.error("Erro ao criar movimento:", error);
    res.status(500).json({ erro: "Erro ao criar movimento" });
  }
};

// Atualizar movimento
exports.atualizarMovimento = async (req, res) => {
  try {
    const movimento = await MovimentoCaixa.findOne({
      where: { id: req.params.id, empresa_id: req.user.empresaId },
    });
    if (!movimento) {
      return res.status(404).json({ erro: "Movimento não encontrado" });
    }
    await movimento.update(await dadosMovimento(req));
    res.json(movimento);
  } catch (error) {
    console.error("Erro ao atualizar movimento:", error);
    res.status(500).json({ erro: "Erro ao atualizar movimento" });
  }
};

// Deletar movimento
exports.deletarMovimento = async (req, res) => {
  try {
    const movimento = await MovimentoCaixa.findOne({
      where: { id: req.params.id, empresa_id: req.user.empresaId },
    });
    if (!movimento) {
      return res.status(404).json({ erro: "Movimento não encontrado" });
    }
    await movimento.destroy();
    res.json({ mensagem: "Movimento deletado com sucesso" });
  } catch (error) {
    console.error("Erro ao deletar movimento:", error);
    res.status(500).json({ erro: "Erro ao deletar movimento" });
  }
};

require("../services/multiempresa/guardaController")(module.exports);

async function dadosMovimento(req) {
  const S = require("../services/multiempresa/contexto"),
    b = S.limpar(req.body, MovimentoCaixa);
  if (b.caixaId != null)
    await S.proprio(
      require("../models/Caixa").Caixa,
      b.caixaId,
      S.empresa(req),
    );
  delete b.usuarioId;
  return b;
}
