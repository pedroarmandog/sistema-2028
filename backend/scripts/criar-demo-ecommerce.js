"use strict";
// Opcional e explícito: cria DUAS empresas isoladas, sem usuários ERP e sem lançamentos reais.
require("dotenv").config();
const fs = require("node:fs"),
  path = require("node:path"),
  V = require("../ecommerce/validacao");
(async () => {
  if (!process.argv.includes("--confirmar-demo"))
    throw Error(
      "Execute com --confirmar-demo somente no banco em que deseja criar a demonstração.",
    );
  const ERP = require("../models"),
    db = ERP.sequelize;
  try {
    await db.authenticate();
    await require("../ecommerce/preflight").verificar(db);
    const m = await require("../ecommerce/modelos").migrar(db),
      s = require("../ecommerce/servico").criar({ ERP, m }),
      media = require("../services/midias").instancia();
    for (const [slug, modelo, nome] of [
      ["pethub-demonstracao", "loja", "Bem de Perto · Demonstração"],
      ["pethub-servicos-demo", "institucional", "Ateliê Pet · Demonstração"],
    ]) {
      let loja = await m.Loja.findOne({ where: { slug } });
      if (loja && !loja.demo)
        throw Error("Slug já utilizado por uma empresa real: " + slug);
      if (!loja)
        loja = await db.transaction(async (transaction) => {
          const emp = await ERP.Empresa.create(
            {
              nome: "[DEMONSTRAÇÃO ISOLADA] " + nome,
              ativo: true,
              ativa: true,
            },
            { transaction },
          );
          return m.Loja.create(
            {
              empresa_id: emp.id,
              slug,
              estado: "configurando",
              modelo,
              plano: "ecommerce",
              demo: true,
              rascunho: {},
            },
            { transaction },
          );
        });
      const emp = loja.empresa_id,
        images = {};
      for (const asset of [
        "hero",
        "alimentacao",
        "brinquedos",
        "conforto",
        "higiene",
      ]) {
        const r = await media.salvar(
          emp,
          fs.readFileSync(
            path.resolve(
              __dirname,
              "../../frontend/ecommerce/assets/" + asset + ".webp",
            ),
          ),
          "ecommerce",
          { publico: true },
        );
        images[asset] = r.url;
      }
      const cfg = V.config({
        nome,
        titulo:
          modelo === "loja"
            ? "Mais carinho.\nMais vida juntos."
            : "Cuidado que\nabraça.",
        descricao:
          modelo === "loja"
            ? "Nutrição, diversão e cuidado para cada fase do seu melhor amigo."
            : "Um tempo de carinho, bem-estar e atenção para o seu pet.",
        slogan: "Loja demonstrativa do PetHub. Sem vendas reais.",
        sobre:
          "Este é um ambiente de apresentação. Todos os produtos, serviços e pedidos desta loja são demonstrativos e ficam isolados dos dados das empresas reais.",
        hero: images.hero,
        privacidade:
          "Dados de teste são usados apenas para demonstrar o fluxo. Não informe dados pessoais reais.",
        politicas:
          "Não há compra real, entrega ou processamento de pagamento nesta demonstração.",
        retirada: true,
        pagamentos: ["retirada"],
        banners: [
          {
            titulo: "Diversão todos os dias",
            texto: "Conheça os brinquedos demonstrativos.",
            imagem: images.brinquedos,
          },
          {
            titulo: "Um lugar de aconchego",
            texto: "Conforto em cada detalhe.",
            imagem: images.conforto,
          },
        ],
      });
      const cats = {};
      for (const [k, n] of [
        ["alimentacao", "Alimentação"],
        ["brinquedos", "Brinquedos"],
        ["conforto", "Conforto"],
        ["higiene", "Higiene e cuidado"],
      ]) {
        const [cat] = await m.Categoria.findOrCreate({
          where: { empresa_id: emp, slug: k },
          defaults: { id: V.id(), nome: n, imagem: images[k] },
        });
        cats[k] = cat.id;
      }
      const rows =
        modelo === "loja"
          ? [
              ["racao", "Ração a granel para cães", 19.9, "KG", "alimentacao"],
              ["pato", "Pato de pelúcia", 29.9, "UN", "brinquedos"],
              ["cama", "Caminha aconchego", 129.9, "UN", "conforto"],
              ["kit", "Kit de cuidado diário", 59.9, "UN", "higiene"],
            ]
          : [
              ["banho-p", "Banho porte pequeno", 70, "UN", "higiene"],
              ["banho-m", "Banho porte médio", 90, "UN", "higiene"],
              ["banho-g", "Banho porte grande", 130, "UN", "higiene"],
              ["escovacao", "Escovação e carinho", 40, "UN", "higiene"],
            ];
      for (const [key, nome, preco, unidade, cat] of rows) {
        const id = "ecom-demo-" + emp + "-" + key;
        await ERP.Produto.findOrCreate({
          where: { id, empresa_id: emp },
          defaults: {
            nome: "[DEMO] " + nome,
            tipo: modelo === "loja" ? "produto" : "servico",
            finalidade: "revenda",
            unidade,
            preco,
            estoqueAtual: 100,
            custoBase: 0,
          },
        });
        await s.publicarProduto(
          emp,
          id,
          {
            ativo: true,
            nome,
            descricao:
              "Item fictício de demonstração do PetHub. Não corresponde a uma oferta real.",
            galeria: [images[cat]],
            categoria_id: cats[cat],
            promocao: key === "pato" ? 24.9 : null,
            destaque: true,
          },
          "demo",
        );
      }
      await loja.update({
        rascunho: cfg,
        publicado: cfg,
        estado: "publicado",
        versao: 1,
      });
      await s.audit(emp, "script_demo", "demo_preparada", emp);
      console.log(
        "Demonstração preparada: /loja/" + slug + " · empresa " + emp,
      );
    }
  } finally {
    await db.close();
  }
})().catch((e) => {
  console.error("Não foi possível preparar a demonstração:", e.message);
  process.exitCode = 1;
});
