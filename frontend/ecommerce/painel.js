(async () => {
  "use strict";
  const U = window.EcomUI,
    { el, button, field, card, actions, dialog, api, table, aviso, dinheiro } =
      U,
    root = document.getElementById("ecp-root");
  let state,
    config,
    tab = "visao",
    productOffset = 0;
  const tabs = [
    ["visao", "Visão geral"],
    ["pedidos", "Pedidos"],
    ["produtos", "Produtos e serviços"],
    ["categorias", "Categorias"],
    ["clientes", "Clientes"],
    ["cupons", "Cupons"],
    ["aparencia", "Aparência"],
    ["entrega", "Entrega e pagamento"],
    ["dominio", "Domínio"],
    ["relatorios", "Relatórios e histórico"],
    ["ajuda", "Ajuda"],
  ];
  async function load() {
    state = await api("config");
    config = structuredClone(state.loja.rascunho);
    return state;
  }
  const guideSteps = [
    [
      "Identidade da loja",
      "aparencia",
      "Defina o nome, as cores e a frase da sua marca.",
    ],
    [
      "Logotipo",
      "aparencia",
      "Envie seu logotipo. A imagem fica no armazenamento persistente da empresa.",
    ],
    [
      "Banners",
      "aparencia",
      "Adicione fotos e chamadas para os destaques da sua loja.",
    ],
    [
      "Catálogo",
      "produtos",
      "Selecione explicitamente os produtos ou serviços que deseja publicar.",
    ],
    [
      "Categorias",
      "categorias",
      "Organize seu catálogo e escolha as fotos das categorias.",
    ],
    [
      "Recebimento",
      "entrega",
      "Configure retirada, regiões, taxas e pagamentos presenciais.",
    ],
    [
      "WhatsApp e serviços",
      "aparencia",
      "Informe o telefone com país e DDD e, se usar serviços, o endereço curto do PetHub Cliente.",
    ],
    [
      "Prévia",
      "aparencia",
      "Salve o rascunho e confira as prévias de computador e celular.",
    ],
    [
      "Publicação",
      "aparencia",
      "Complete as políticas e clique em Publicar quando tudo estiver revisado.",
    ],
    [
      "Pedidos",
      "pedidos",
      "Confirme, acompanhe e registre pagamentos apenas depois de recebê-los.",
    ],
  ];
  function guide(root) {
    const key = "pethub-ecom-guia:" + state.loja.empresa_id;
    let step;
    try {
      step = localStorage.getItem(key);
    } catch {}
    if (step === "depois" || step === "fim") return;
    const index = Math.max(0, Math.min(9, Number(step) || 0)),
      [title, page, text] = guideSteps[index],
      c = card(
        root,
        "Configuração guiada · " + (index + 1) + " de 10 · " + title,
      );
    c.append(el("p", text));
    actions(
      c,
      button("Abrir esta configuração", () => render(page)),
      button(
        index === 9 ? "Concluir guia" : "Concluir etapa e avançar",
        () => {
          try {
            localStorage.setItem(key, index === 9 ? "fim" : String(index + 1));
          } catch {}
          render(index === 9 ? "visao" : guideSteps[index + 1][1]);
        },
        true,
      ),
      button("Ver depois", () => {
        try {
          localStorage.setItem(key, "depois");
        } catch {}
        render();
      }),
    );
  }
  function header() {
    root.replaceChildren();
    const h = el("div", null, { class: "ecp-head" }),
      left = el("div");
    left.append(
      el("h2", "Sua presença online"),
      el(
        "p",
        state.loja.modelo === "loja"
          ? "Loja com catálogo e pedidos"
          : "Site institucional e serviços",
        { class: "ecp-muted" },
      ),
    );
    h.append(
      left,
      el("a", "Abrir site", {
        href: "/loja/" + state.loja.slug,
        target: "_blank",
        rel: "noopener",
        class: "ecp-button",
      }),
    );
    root.append(h);
    guide(root);
    const nav = el("nav", null, {
      class: "ecp-tabs",
      "aria-label": "Gestão do E-commerce",
    });
    for (const [id, nome] of tabs) {
      const b = button(nome, () => render(id));
      if (id === tab) b.classList.add("active");
      nav.append(b);
    }
    root.append(nav);
    const body = el("div");
    root.append(body);
    return body;
  }
  async function render(id = tab) {
    tab = id;
    location.hash = id;
    const body = header();
    try {
      await pages[id](body);
    } catch (e) {
      body.append(el("p", e.message, { role: "alert" }));
    }
  }
  async function save() {
    const r = await api("config", {
      method: "PUT",
      body: { versao: state.loja.versao, dados: config },
    });
    state.loja = r;
    aviso("Rascunho salvo.");
  }
  const cfgFields = (r, fields) => {
    for (const [k, label, type, options] of fields)
      field(r, label, config[k], (v) => (config[k] = v), { type, options });
  };
  async function media(root, label, current, onchange) {
    const wrap = el("div", null, { class: "ecp-media" }),
      title = el("p", label),
      img = el("img", null, { alt: label, loading: "lazy" }),
      input = el("input", null, {
        type: "file",
        accept: "image/jpeg,image/png,image/webp",
        "aria-label": "Enviar " + label,
      });
    if (current) img.src = current;
    else img.hidden = true;
    wrap.append(title, img, input);
    actions(
      wrap,
      button("Remover imagem", () => {
        onchange("");
        img.removeAttribute("src");
        img.hidden = true;
        input.value = "";
      }),
    );
    input.onchange = async () => {
      if (!input.files?.length) return;
      input.disabled = true;
      try {
        const form = new FormData();
        form.append("imagem", input.files[0]);
        const r = await api("midia", { method: "POST", form });
        onchange(r.url);
        img.src = r.url;
        img.hidden = false;
        aviso("Imagem enviada. Salve para aplicar à loja.");
      } catch (e) {
        aviso(e.message);
      } finally {
        input.disabled = false;
      }
    };
    root.append(wrap);
    return img;
  }
  const pages = {
    async visao(r) {
      const controls = card(r, "Resultados da loja"),
        periodo = {};
      field(controls, "Desde", "", (v) => (periodo.inicio = v), {
        type: "date",
      });
      field(controls, "Até", "", (v) => (periodo.fim = v), { type: "date" });
      const dashboard = el("div");
      r.append(dashboard);
      actions(controls, button("Aplicar período", refresh));
      async function refresh() {
        const q = new URLSearchParams(
            Object.entries(periodo).filter(([, v]) => v),
          ),
          s = await api("relatorios?" + q);
        dashboard.replaceChildren();
        const grid = el("div", null, { class: "ecp-grid" });
        dashboard.append(grid);
        for (const [k, nome, monetario] of [
          ["pedidos", "Pedidos recebidos"],
          ["pendentes", "Aguardando confirmação"],
          ["concluidos", "Vendas concluídas"],
          ["faturamento", "Faturamento recebido", true],
          ["ticket", "Ticket médio", true],
          ["publicados", "Itens publicados hoje"],
          ["sem_estoque", "Itens sem estoque hoje"],
        ]) {
          const c = card(grid, nome);
          c.append(
            el("div", monetario ? dinheiro(s[k]) : s[k], {
              class: "ecp-metric",
            }),
          );
        }
        const chart = card(dashboard, "Evolução dos recebimentos");
        if (!s.evolucao.length)
          chart.append(el("p", "Não há pagamentos recebidos neste período."));
        else {
          const bars = el("div", null, {
              class: "ecp-chart",
              role: "img",
              "aria-label": "Faturamento diário no período, em reais",
            }),
            max = Math.max(...s.evolucao.map((d) => d.total), 1);
          for (const d of s.evolucao) {
            const bar = el("div", null, {
              title: d.dia + " · " + dinheiro(d.total),
            });
            bar.style.height = Math.max(3, (d.total / max) * 100) + "%";
            bar.setAttribute("aria-label", d.dia + " " + dinheiro(d.total));
            bars.append(bar);
          }
          chart.append(bars);
          table(
            chart,
            ["Dia (Brasília)", "Recebido"],
            s.evolucao.map((d) => [d.dia, dinheiro(d.total)]),
          );
        }
        if (s.ranking_limitado) chart.append(el("p", s.nota));
        const row = el("div", null, { class: "ecp-grid" });
        dashboard.append(row);
        table(
          card(row, "Mais vendidos"),
          ["Item", "Quantidade", "Receita"],
          s.mais_vendidos.map((p) => [
            p.nome,
            p.quantidade + " " + p.unidade,
            dinheiro(p.total),
          ]),
        );
        table(
          card(row, "Pedidos recentes"),
          ["Cliente", "Total", "Estado"],
          s.recentes.map((p) => [
            p.dados.cliente.nome,
            dinheiro(p.total),
            p.estado,
          ]),
        );
      }
      await refresh();
      const c = card(r, "Sua loja online");
      c.append(
        el("p", "Estado comercial: " + state.loja.estado),
        el(
          "p",
          "Complete a identidade, selecione o catálogo, configure o recebimento e confira a prévia antes de publicar.",
        ),
      );
      actions(
        c,
        button("Editar aparência", () => render("aparencia")),
        button("Selecionar produtos", () => render("produtos")),
        button(
          "Publicar site",
          async () => {
            await save();
            await api("publicar", { body: {} });
            await load();
            render();
          },
          true,
        ),
      );
    },
    async pedidos(r) {
      let filtro = "",
        busca = "";
      const controls = card(r, "Pedidos da loja");
      const dates = {};
      field(controls, "Pesquisar pedido ou cliente", "", (v) => (busca = v));
      field(
        controls,
        "Situação",
        "",
        (v) => {
          filtro = v;
          refresh();
        },
        {
          options: [
            ["", "Todas"],
            ["aguardando", "Aguardando"],
            ["confirmado", "Confirmado"],
            ["concluido", "Concluído"],
            ["cancelado", "Cancelado"],
            ["expirado", "Expirado"],
          ],
        },
      );
      field(controls, "Desde", "", (v) => (dates.inicio = v), { type: "date" });
      field(controls, "Até", "", (v) => (dates.fim = v), { type: "date" });
      const list = el("div");
      r.append(list);
      let offset = 0;
      actions(
        controls,
        button("Filtrar", () => {
          offset = 0;
          refresh();
        }),
        button("Mais recentes", () => {
          offset = 0;
          refresh();
        }),
        button("Próxima página", () => {
          offset += 50;
          refresh();
        }),
      );
      async function refresh() {
        const q = new URLSearchParams({
          ...dates,
          estado: filtro,
          busca,
          offset,
        });
        if (!filtro) q.delete("estado");
        const ps = await api("pedidos?" + q);
        list.replaceChildren();
        table(
          list,
          ["Pedido", "Cliente", "Total", "Situação", "Ações"],
          ps.map((p) => {
            const a = el("div");
            a.append(button("Ver detalhes", () => detail(p)));
            return [
              p.id.slice(0, 8),
              p.dados.cliente.nome,
              dinheiro(p.total),
              p.estado + " / " + p.pagamento + " / " + p.entrega,
              a,
            ];
          }),
        );
      }
      await refresh();
      async function detail(p) {
        const { root: box, d } = dialog("Pedido " + p.id);
        box.append(
          el("p", p.dados.cliente.nome + " · " + p.dados.cliente.telefone),
          el("p", p.dados.cliente.endereco || "Retirada na loja"),
          el("p", "Observações: " + (p.dados.cliente.observacoes || "—")),
          el("p", "Pagamento combinado: " + p.dados.forma),
        );
        table(
          box,
          ["Item", "Quantidade", "Preço", "Subtotal"],
          p.itens.map((i) => [
            i.nome,
            i.quantidade + " " + i.unidade,
            dinheiro(i.preco),
            dinheiro(i.total),
          ]),
        );
        box.append(
          el("p", "Total: " + dinheiro(p.total)),
          el(
            "p",
            "A confirmação baixa o estoque e cria a venda pendente e o contas a receber. O recebimento só deve ser registrado depois de receber o valor.",
          ),
        );
        const mudar = async (body) => {
          await api("pedidos/" + p.id, { body });
          d.close();
          refresh();
        };
        actions(
          box,
          button("Confirmar pedido", () => mudar({ acao: "confirmar" }), true),
          button("Cancelar pedido", () => mudar({ acao: "cancelar" })),
          button("Concluir pedido", () => mudar({ acao: "concluir" })),
          button("Registrar pagamento recebido", () =>
            mudar({ acao: "pagamento" }),
          ),
        );
        let confirmarEstorno = false;
        field(
          box,
          "Confirmo que devolvi o valor recebido ao consumidor",
          false,
          (v) => (confirmarEstorno = v),
          { type: "checkbox" },
        );
        actions(
          box,
          button("Registrar devolução e cancelar", () =>
            mudar({ acao: "estornar", confirmarEstorno }),
          ),
        );
        field(
          box,
          "Etapa de entrega",
          p.entrega,
          (v) => mudar({ acao: "entrega", entrega: v }),
          {
            options: [
              ["aguardando", "Aguardando"],
              ["preparando", "Preparando"],
              ["pronto", "Pronto"],
              ["em_rota", "Em rota"],
              ["entregue", "Entregue"],
            ],
          },
        );
        const events = await api("eventos?alvo=" + p.id);
        table(
          box,
          ["Quando", "Ação", "Responsável"],
          events.map((e) => [
            new Date(e.createdAt).toLocaleString("pt-BR", {
              timeZone: "America/Sao_Paulo",
            }),
            e.acao,
            e.ator,
          ]),
        );
      }
    },
    async produtos(r) {
      let busca = "",
        semImagem = false;
      const selected = new Set(),
        controls = card(r, "Publicação do catálogo");
      field(controls, "Pesquisar no cadastro ERP", "", (v) => (busca = v));
      field(controls, "Somente sem imagem", false, (v) => (semImagem = v), {
        type: "checkbox",
      });
      const list = el("div");
      actions(
        controls,
        button("Buscar", () => {
          productOffset = 0;
          refresh();
        }),
        button("Publicar selecionados", () => lote({ ativo: true })),
        button("Ocultar selecionados", () => lote({ ativo: false })),
        button("Próxima página", () => {
          productOffset += 100;
          refresh();
        }),
      );
      field(
        controls,
        "Categoria dos selecionados",
        "",
        (v) => {
          if (v) lote({ categoria_id: v });
        },
        {
          options: [
            ["", "Escolher"],
            ...state.categorias.map((c) => [c.id, c.nome]),
          ],
        },
      );
      r.append(list);
      async function lote(alteracoes) {
        if (!selected.size) throw Error("Selecione produtos primeiro.");
        await api("produtos/lote", {
          body: { ids: [...selected], alteracoes },
        });
        selected.clear();
        refresh();
      }
      async function refresh() {
        const d = await api(
          "produtos?" + new URLSearchParams({ busca, offset: productOffset }),
        );
        const pubs = new Map(d.publicacoes.map((p) => [p.produto_id, p]));
        list.replaceChildren();
        table(
          list,
          ["Selecionar", "Item", "ERP", "Online", "Ação"],
          d.produtos
            .filter(
              (p) =>
                !semImagem ||
                (!pubs.get(p.id)?.galeria?.length &&
                  !(p.imagem && pubs.get(p.id)?.usar_imagem_erp !== false)),
            )
            .map((p) => {
              const pub = pubs.get(p.id),
                c = el("input", null, {
                  type: "checkbox",
                  "aria-label": "Selecionar " + p.nome,
                });
              c.onchange = () =>
                c.checked ? selected.add(p.id) : selected.delete(p.id);
              return [
                c,
                p.nome,
                p.tipo + " · " + dinheiro(p.preco) + " / " + p.unidade,
                pub?.ativo ? "Publicado" : "Oculto",
                button("Configurar", () => edit(p, pub)),
              ];
            }),
        );
      }
      async function edit(p, pub) {
        const { root: box, d } = dialog(p.nome);
        const b = structuredClone(
          pub || {
            ativo: false,
            nome: "",
            descricao: "",
            galeria: [],
            categoria_id: "",
            destaque: false,
          },
        );
        field(box, "Publicar na loja", b.ativo, (v) => (b.ativo = v), {
          type: "checkbox",
        });
        field(
          box,
          "Nome online (vazio acompanha o ERP)",
          b.nome,
          (v) => (b.nome = v),
        );
        field(box, "Descrição online", b.descricao, (v) => (b.descricao = v), {
          type: "textarea",
        });
        field(box, "Categoria", b.categoria_id, (v) => (b.categoria_id = v), {
          options: [
            ["", "Sem categoria"],
            ...state.categorias.map((c) => [c.id, c.nome]),
          ],
        });
        field(
          box,
          "Preço online (vazio acompanha o ERP)",
          b.preco,
          (v) => (b.preco = v),
        );
        field(box, "Preço promocional", b.promocao, (v) => (b.promocao = v));
        field(box, "Início da promoção", b.inicio, (v) => (b.inicio = v), {
          type: "datetime-local",
        });
        field(box, "Fim da promoção", b.fim, (v) => (b.fim = v), {
          type: "datetime-local",
        });
        field(box, "Destaque", b.destaque, (v) => (b.destaque = v), {
          type: "checkbox",
        });
        box.append(
          el(
            "p",
            "Preço do ERP: " +
              dinheiro(p.preco) +
              " / " +
              p.unidade +
              ". O estoque sempre acompanha o ERP.",
          ),
        );
        field(
          box,
          "Usar a foto cadastrada no ERP (acompanha atualizações)",
          b.usar_imagem_erp !== false,
          (v) => {
            b.usar_imagem_erp = v;
          },
          { type: "checkbox" },
        );
        if (p.imagem)
          box.append(
            el("img", null, {
              src:
                "/api/ecommerce/gestor/produtos/" +
                encodeURIComponent(p.id) +
                "/imagem",
              alt: "Foto atual do ERP",
              style: "max-width:120px;max-height:120px;object-fit:contain",
            }),
          );
        box.append(
          el(
            "small",
            "As fotos adicionais abaixo substituem a foto do ERP nesta loja.",
          ),
        );
        const coverPreview = await media(
          box,
          "Imagem principal",
          b.galeria[0] || "",
          (v) => {
            b.galeria[0] = v;
            drawGallery();
          },
        );
        const galleryBox = el("div", null, { class: "ecp-gallery-editor" }),
          files = el("input", null, {
            type: "file",
            accept: "image/jpeg,image/png,image/webp",
            multiple: "multiple",
            "aria-label": "Adicionar fotos do produto",
          });
        box.append(el("p", "Fotos do produto (até oito)"), galleryBox, files);
        function drawGallery() {
          galleryBox.replaceChildren();
          for (const [index, url] of b.galeria.entries()) {
            if (!url) continue;
            const tile = el("div"),
              img = el("img", null, {
                src: url,
                alt: "Foto " + (index + 1),
                loading: "lazy",
              });
            tile.append(
              img,
              button(index === 0 ? "Remover principal" : "Remover foto", () => {
                b.galeria.splice(index, 1);
                if (b.galeria[0]) {
                  coverPreview.src = b.galeria[0];
                  coverPreview.hidden = false;
                } else coverPreview.hidden = true;
                drawGallery();
              }),
            );
            galleryBox.append(tile);
          }
        }
        files.onchange = async () => {
          files.disabled = true;
          try {
            if (files.files.length + b.galeria.filter(Boolean).length > 8)
              throw Error("Selecione no máximo oito fotos no total.");
            for (const file of files.files) {
              const form = new FormData();
              form.append("imagem", file);
              const r = await api("midia", { method: "POST", form });
              if (!b.galeria[0]) b.galeria[0] = r.url;
              else b.galeria.push(r.url);
            }
            coverPreview.src = b.galeria[0];
            coverPreview.hidden = false;
            drawGallery();
            aviso("Fotos enviadas. Salve a publicação.");
          } catch (e) {
            aviso(e.message);
          } finally {
            files.disabled = false;
            files.value = "";
          }
        };
        drawGallery();
        actions(
          box,
          button(
            "Salvar publicação",
            async () => {
              b.galeria = b.galeria.filter(Boolean);
              await api("produtos/" + p.id, { method: "PUT", body: b });
              d.close();
              refresh();
            },
            true,
          ),
        );
      }
      await refresh();
    },
    async categorias(r) {
      const c = card(r, "Categorias");
      for (const cat of state.categorias) {
        const row = el("div", null, { class: "ecp-row" });
        row.append(
          el("span", cat.nome),
          button("Editar", () => editar(cat)),
        );
        c.append(row);
      }
      actions(
        c,
        button("Adicionar categoria", () => editar({ nome: "", ordem: 0 })),
      );
      async function editar(item) {
        const b = { ...item },
          { root: box, d } = dialog("Categoria");
        field(box, "Nome", b.nome, (v) => (b.nome = v));
        field(box, "Ordem", b.ordem, (v) => (b.ordem = v), { type: "number" });
        await media(box, "Imagem", b.imagem || "", (v) => (b.imagem = v));
        actions(
          box,
          button(
            "Salvar",
            async () => {
              await api("categorias", { body: b });
              d.close();
              await load();
              render("categorias");
            },
            true,
          ),
        );
      }
    },
    async clientes(r) {
      let offset = 0;
      const list = el("div");
      r.append(list);
      async function refresh() {
        list.replaceChildren();
        const data = await api("clientes?offset=" + offset);
        table(
          list,
          ["Nome", "E-mail", "Cadastro"],
          data.map((c) => [
            c.nome,
            c.email,
            new Date(c.createdAt).toLocaleDateString("pt-BR", {
              timeZone: "America/Sao_Paulo",
            }),
          ]),
        );
      }
      actions(
        r,
        button("Primeira página", () => {
          offset = 0;
          refresh();
        }),
        button("Próxima página", () => {
          offset += 50;
          refresh();
        }),
      );
      r.append(
        el(
          "p",
          "Contas da loja são separadas dos tutores do ERP. Nenhuma associação é feita apenas pelo nome ou telefone.",
        ),
      );
      await refresh();
    },
    async cupons(r) {
      const c = card(r, "Cupons e promoções"),
        cs = await api("cupons");
      table(
        c,
        ["Código", "Tipo", "Ativo", "Ação"],
        cs.map((x) => [
          x.codigo,
          x.dados.tipo,
          x.ativo ? "Sim" : "Não",
          button("Editar", () => edit(x)),
        ]),
      );
      actions(
        c,
        button("Criar cupom", () =>
          edit({
            codigo: "",
            ativo: true,
            dados: {
              tipo: "percentual",
              valor: 10,
              minimo: 0,
              limite: 100,
              por_cliente: 1,
            },
          }),
        ),
      );
      async function edit(item) {
        const b = structuredClone(item),
          { root: box, d } = dialog("Cupom");
        field(box, "Código", b.codigo, (v) => (b.codigo = v));
        field(box, "Ativo", b.ativo, (v) => (b.ativo = v), {
          type: "checkbox",
        });
        field(box, "Tipo", b.dados.tipo, (v) => (b.dados.tipo = v), {
          options: [
            ["percentual", "Percentual"],
            ["fixo", "Valor fixo"],
            ["frete", "Frete grátis"],
          ],
        });
        for (const [k, l] of [
          ["valor", "Valor"],
          ["minimo", "Pedido mínimo"],
          ["limite", "Uso total máximo"],
          ["por_cliente", "Usos por cliente"],
        ])
          field(box, l, b.dados[k], (v) => (b.dados[k] = v), {
            type: "number",
          });
        field(
          box,
          "Somente primeira compra",
          b.dados.primeira,
          (v) => (b.dados.primeira = v),
          { type: "checkbox" },
        );
        for (const [k, l] of [
          ["inicio", "Início"],
          ["fim", "Fim"],
        ])
          field(box, l, b.dados[k], (v) => (b.dados[k] = v), {
            type: "datetime-local",
          });
        b.dados.produtos ??= [];
        b.dados.categorias ??= [];
        const selectedProducts = new Set(b.dados.produtos),
          selectedCats = new Set(b.dados.categorias);
        box.append(
          el(
            "p",
            "Sem seleção, o cupom vale para todo o catálogo. Se preencher produtos e categorias, o item deve pertencer às duas seleções.",
          ),
        );
        const cats = card(box, "Categorias incluídas");
        for (const c of state.categorias)
          field(
            cats,
            c.nome,
            selectedCats.has(c.id),
            (on) => {
              on ? selectedCats.add(c.id) : selectedCats.delete(c.id);
              b.dados.categorias = [...selectedCats];
            },
            { type: "checkbox" },
          );
        const productBox = card(box, "Produtos incluídos"),
          matches = el("div", null, { class: "ecp-pick-list" });
        let busca = "";
        field(productBox, "Buscar produtos", "", (v) => (busca = v));
        actions(
          productBox,
          button("Buscar", findProducts),
          button("Limpar seleção", () => {
            selectedProducts.clear();
            b.dados.produtos = [];
            return findProducts();
          }),
        );
        productBox.append(matches);
        async function findProducts() {
          const result = await api(
            "produtos?busca=" + encodeURIComponent(busca),
          );
          matches.replaceChildren();
          for (const p of result.produtos.filter(
            (p) => String(p.tipo).toLowerCase() === "produto",
          ))
            field(
              matches,
              p.nome,
              selectedProducts.has(p.id),
              (on) => {
                on ? selectedProducts.add(p.id) : selectedProducts.delete(p.id);
                b.dados.produtos = [...selectedProducts];
              },
              { type: "checkbox" },
            );
          if (!matches.children.length)
            matches.append(el("p", "Nenhum produto encontrado."));
        }
        await findProducts();
        actions(
          box,
          button(
            "Salvar cupom",
            async () => {
              await api("cupons", { body: b });
              d.close();
              render("cupons");
            },
            true,
          ),
        );
      }
    },
    async aparencia(r) {
      const c = card(r, "Identidade e conteúdo");
      c.append(
        el(
          "p",
          "Modelo: " +
            state.loja.modelo +
            ". A troca de modelo é controlada pelo administrador. Salvar mantém o conteúdo em rascunho até publicar.",
        ),
      );
      cfgFields(c, [
        ["nome", "Nome da loja"],
        ["slogan", "Frase da marca"],
        ["titulo", "Título principal", "textarea"],
        ["descricao", "Texto principal", "textarea"],
        ["primaria", "Cor principal", "color"],
        ["secundaria", "Cor escura", "color"],
        ["fundo", "Cor de fundo", "color"],
        ["cabecalho", "Cor do cabeçalho", "color"],
        ["rodape", "Cor do rodapé", "color"],
        ["botoes", "Cor dos botões", "color"],
        [
          "cards",
          "Estilo dos cards",
          "text",
          [
            ["suave", "Suave"],
            ["reto", "Reto"],
            ["classico", "Clássico"],
          ],
        ],
        [
          "botoes_estilo",
          "Estilo dos botões",
          "text",
          [
            ["pill", "Pílula"],
            ["arredondado", "Arredondado"],
            ["reto", "Reto"],
          ],
        ],
        [
          "fonte",
          "Tipografia",
          "text",
          [
            ["sistema", "Sistema"],
            ["serifada", "Editorial"],
            ["geometrica", "Geométrica"],
          ],
        ],
        ["sobre", "Sobre a empresa", "textarea"],
        ["whatsapp", "WhatsApp com país e DDD"],
        ["email", "E-mail"],
        ["endereco", "Endereço"],
        ["horarios", "Horários de atendimento"],
        ["instagram", "Instagram (HTTPS)"],
        ["facebook", "Facebook (HTTPS)"],
        ["telefone", "Telefone"],
        ["termos", "Termos de compra", "textarea"],
        ["portal", "Endereço curto do PetHub Cliente"],
        ["politicas", "Políticas de atendimento e troca", "textarea"],
        ["privacidade", "Política de privacidade", "textarea"],
      ]);
      await media(c, "Logo", config.logo, (v) => (config.logo = v));
      await media(c, "Favicon", config.favicon, (v) => (config.favicon = v));
      await media(c, "Foto principal", config.hero, (v) => (config.hero = v));
      await media(
        c,
        "Foto principal para celular (opcional)",
        config.hero_mobile,
        (v) => (config.hero_mobile = v),
      );
      c.append(
        el(
          "small",
          "Foto principal: 1440 × 960 px; versão celular: 750 × 1000 px. Banners: 900 × 600 px. Ajuste o enquadramento antes de enviar.",
        ),
      );
      const banners = card(r, "Banners complementares");
      for (const b of config.banners) {
        const row = card(banners, b.titulo || "Banner");
        field(row, "Ativo", b.ativo !== false, (v) => (b.ativo = v), {
          type: "checkbox",
        });
        field(row, "Texto do botão", b.botao, (v) => (b.botao = v));
        field(row, "Destino", b.destino || "catalogo", (v) => (b.destino = v), {
          options: [
            ["catalogo", "Catálogo"],
            ["contato", "Contato"],
            ["servicos", "Serviços"],
          ],
        });
        field(
          row,
          "Categoria de destino (opcional)",
          b.categoria,
          (v) => (b.categoria = v),
          {
            options: [
              ["", "Não filtrar"],
              ...state.categorias.map((c) => [c.id, c.nome]),
            ],
          },
        );

        field(row, "Título", b.titulo, (v) => (b.titulo = v), {
          type: "textarea",
        });
        field(row, "Texto", b.texto, (v) => (b.texto = v));
        await media(row, "Imagem desktop", b.imagem, (v) => (b.imagem = v));
        await media(
          row,
          "Imagem celular (opcional)",
          b.imagem_mobile,
          (v) => (b.imagem_mobile = v),
        );
        for (const [k, l] of [
          ["inicio", "Início"],
          ["fim", "Fim"],
        ])
          field(row, l, b[k], (v) => (b[k] = v), { type: "datetime-local" });
        actions(
          row,
          button("Subir banner", () => {
            const i = config.banners.indexOf(b);
            if (i > 0)
              [config.banners[i - 1], config.banners[i]] = [
                b,
                config.banners[i - 1],
              ];
            render("aparencia");
          }),
          button("Descer banner", () => {
            const i = config.banners.indexOf(b);
            if (i < config.banners.length - 1)
              [config.banners[i + 1], config.banners[i]] = [
                b,
                config.banners[i + 1],
              ];
            render("aparencia");
          }),
          button("Remover banner", () => {
            config.banners = config.banners.filter((x) => x !== b);
            render("aparencia");
          }),
        );
      }
      actions(
        banners,
        button("Adicionar banner", () => {
          if (config.banners.length >= 8)
            throw Error("Máximo de oito banners.");
          config.banners.push({ titulo: "", texto: "", imagem: "" });
          render("aparencia");
        }),
      );
      const sec = card(r, "Ordem das seções");
      for (const k of [
        "categorias",
        "destaques",
        "promocoes",
        "servicos",
        "sobre",
        "contato",
      ])
        field(
          sec,
          "Exibir " + k,
          config.secoes.includes(k),
          (v) => {
            config.secoes = v
              ? [...config.secoes, k]
              : config.secoes.filter((x) => x !== k);
            render("aparencia");
          },
          { type: "checkbox" },
        );
      config.titulos ??= {};
      config.textos ??= {};
      for (const k of [
        "categorias",
        "destaques",
        "promocoes",
        "servicos",
        "sobre",
        "contato",
      ]) {
        field(
          sec,
          "Título · " + k,
          config.titulos[k],
          (v) => (config.titulos[k] = v),
        );
        field(
          sec,
          "Descrição · " + k,
          config.textos[k],
          (v) => (config.textos[k] = v),
          { type: "textarea" },
        );
      }
      config.categorias_destaque ??= [];
      for (const cat of state.categorias)
        field(
          sec,
          "Destacar categoria · " + cat.nome,
          config.categorias_destaque.includes(cat.id),
          (on) => {
            config.categorias_destaque = on
              ? [...new Set([...config.categorias_destaque, cat.id])]
              : config.categorias_destaque.filter((id) => id !== cat.id);
          },
          { type: "checkbox" },
        );
      for (const [i, k] of config.secoes.entries()) {
        const row = el("div", null, { class: "ecp-row" });
        row.append(
          el("span", k),
          button("Subir", () => {
            if (i > 0)
              [config.secoes[i - 1], config.secoes[i]] = [
                config.secoes[i],
                config.secoes[i - 1],
              ];
            render("aparencia");
          }),
          button("Descer", () => {
            if (i < config.secoes.length - 1)
              [config.secoes[i + 1], config.secoes[i]] = [
                config.secoes[i],
                config.secoes[i + 1],
              ];
            render("aparencia");
          }),
        );
        sec.append(row);
      }
      const edit = card(r, "Prévia e publicação");
      actions(
        edit,
        button("Restaurar aparência padrão", () => {
          if (
            !confirm(
              "Restaurar cores, imagens, estilos e ordem das seções no rascunho? Os produtos e pedidos serão preservados.",
            )
          )
            return;
          Object.assign(config, {
            primaria: "#78863b",
            secundaria: "#172333",
            fundo: "#fffdf8",
            cabecalho: "#ffffff",
            rodape: "#172333",
            botoes: "#78863b",
            fonte: "sistema",
            cards: "suave",
            botoes_estilo: "pill",
            logo: "",
            favicon: "",
            hero: "",
            hero_mobile: "",
            banners: [],
            titulos: {},
            textos: {},
            categorias_destaque: [],
            secoes: [
              "categorias",
              "destaques",
              "promocoes",
              "servicos",
              "sobre",
              "contato",
            ],
          });
          render("aparencia");
          aviso("Padrão aplicado ao editor. Salve e revise antes de publicar.");
        }),
        button("Salvar rascunho", save, true),
        button("Prévia desktop", () => preview(1200)),
        button("Prévia celular", () => preview(390)),
        button(
          "Publicar",
          async () => {
            await save();
            await api("publicar", { body: {} });
            await load();
            aviso("Site publicado.");
            render();
          },
          true,
        ),
      );
      for (const rev of state.revisoes)
        actions(
          edit,
          button(
            "Recuperar versão " +
              rev.versao +
              " · " +
              new Date(rev.createdAt).toLocaleString("pt-BR", {
                timeZone: "America/Sao_Paulo",
              }),
            async () => {
              await api("recuperar/" + rev.id, { body: {} });
              await load();
              render();
            },
          ),
        );
      async function preview(width) {
        await save();
        const p = await api("preview"),
          { root: box } = dialog("Prévia do rascunho"),
          wrap = el("div", null, { class: "ecp-preview-wrap" }),
          frame = el("iframe", null, {
            src: p.url,
            title: "Prévia da loja",
            sandbox: "allow-same-origin allow-scripts",
          });
        frame.style.maxWidth = width + "px";
        wrap.append(frame);
        box.append(wrap);
      }
    },
    async entrega(r) {
      const c = card(r, "Como o cliente recebe e paga");
      cfgFields(c, [
        ["retirada", "Permitir retirada", "checkbox"],
        ["entrega", "Permitir entrega", "checkbox"],
        ["frete", "Taxa de entrega padrão (R$)", "number"],
        [
          "frete_gratis",
          "Frete grátis a partir de (R$, zero desativa)",
          "number",
        ],
        ["prazo", "Prazo e região atendida"],
      ]);
      for (const [id, l] of [
        ["retirada", "Pagamento na retirada"],
        ["entrega", "Pagamento na entrega"],
        ["pix_presencial", "Pix presencial"],
      ])
        field(
          c,
          l,
          config.pagamentos.includes(id),
          (v) =>
            (config.pagamentos = v
              ? [...new Set([...config.pagamentos, id])]
              : config.pagamentos.filter((x) => x !== id)),
          { type: "checkbox" },
        );
      const ceps = card(r, "Faixas de CEP");
      ceps.append(
        el(
          "p",
          "Se não cadastrar faixas, o endereço deve ser conferido pela equipe antes da confirmação. Valores só se aplicam às áreas cadastradas.",
        ),
      );
      for (const row of config.ceps) {
        const g = el("div", null, { class: "ecp-grid" });
        ceps.append(g);
        for (const [k, l] of [
          ["inicio", "CEP inicial"],
          ["fim", "CEP final"],
          ["valor", "Taxa em R$"],
        ])
          field(g, l, row[k], (v) => (row[k] = v));
      }
      actions(
        ceps,
        button("Adicionar faixa", () => {
          config.ceps.push({ inicio: "", fim: "", valor: 0 });
          render("entrega");
        }),
      );
      actions(c, button("Salvar rascunho", save, true));
    },
    async dominio(r) {
      const c = card(r, "Domínio próprio"),
        ds = await api("dominios");
      c.append(
        el(
          "p",
          "Cadastre o domínio, prove a propriedade via TXT e adicione-o em Render → Settings → Custom Domains, no mesmo serviço. A validação verifica o TXT e o certificado HTTPS real. Não há contratação automática de domínio.",
        ),
      );
      let host = "",
        principal = true;
      field(c, "Domínio (sem https)", host, (v) => (host = v));
      field(
        c,
        "Usar como endereço principal",
        principal,
        (v) => (principal = v),
        { type: "checkbox" },
      );
      actions(
        c,
        button(
          "Cadastrar domínio",
          async () => {
            await api("dominios", { body: { host, principal } });
            render("dominio");
          },
          true,
        ),
      );
      for (const d of ds) {
        const row = card(r, d.host);
        if (!d.ativo) {
          row.append(el("p", "Domínio desvinculado."));
          actions(
            row,
            button("Reativar vínculo", async () => {
              await api("dominios", {
                body: { host: d.host, principal: true },
              });
              render("dominio");
            }),
          );
          continue;
        }
        actions(
          row,
          button("Desvincular domínio", async () => {
            await api("dominios/" + d.id, { method: "DELETE", body: {} });
            render("dominio");
          }),
        );
        row.append(
          el("p", "TXT: " + d.txt.nome),
          el("code", d.txt.valor),
          el(
            "p",
            "Propriedade: " +
              (d.verificado ? "verificada" : "pendente") +
              " · HTTPS: " +
              (d.https ? "válido" : "pendente"),
          ),
        );
        actions(
          row,
          button("Verificar DNS e HTTPS", async () => {
            await api("dominios/" + d.id + "/verificar", { body: {} });
            render("dominio");
          }),
        );
      }
    },
    async relatorios(r) {
      const controls = card(r, "Período do relatório");
      let inicio = "",
        fim = "";
      field(controls, "Desde", inicio, (v) => (inicio = v), { type: "date" });
      field(controls, "Até", fim, (v) => (fim = v), { type: "date" });
      const report = el("div");
      r.append(report);
      actions(controls, button("Atualizar relatório", refresh));
      async function refresh() {
        const q = new URLSearchParams({
            ...(inicio ? { inicio } : {}),
            ...(fim ? { fim } : {}),
          }),
          data = await api("relatorios?" + q);
        report.replaceChildren();
        const c = card(report, "Indicadores reais");
        table(
          c,
          ["Indicador", "Resultado"],
          [
            ["Pedidos", data.pedidos],
            ["Pendentes", data.pendentes],
            ["Concluídos", data.concluidos],
            ["Faturamento recebido", dinheiro(data.faturamento)],
            ["Ticket médio", dinheiro(data.ticket)],
            ["Itens publicados", data.publicados],
            ["Itens sem estoque", data.sem_estoque],
          ],
        );
        table(
          c,
          ["Mais vendidos", "Quantidade", "Faturamento dos itens"],
          data.mais_vendidos.map((p) => [
            p.nome,
            p.quantidade + " " + p.unidade,
            dinheiro(p.total),
          ]),
        );
        table(
          c,
          ["Dia (Brasília)", "Recebido"],
          data.evolucao.map((d) => [d.dia, dinheiro(d.total)]),
        );
        table(
          c,
          ["Pedidos recentes", "Cliente", "Total", "Estado"],
          data.recentes.map((p) => [
            p.id.slice(0, 8),
            p.dados.cliente.nome,
            dinheiro(p.total),
            p.estado,
          ]),
        );
        if (data.ranking_limitado) c.append(el("p", data.nota));
      }
      await refresh();
      const s = await api("resumo"),
        c = card(r, "Histórico administrativo");
      table(
        c,
        ["Indicador", "Resultado"],
        Object.entries(s).map(([k, v]) => [
          k,
          ["recebido", "confirmado"].includes(k) ? dinheiro(v) : v,
        ]),
      );
      const events = await api("eventos");
      table(
        c,
        ["Data", "Ação", "Alvo", "Responsável"],
        events.map((e) => [
          new Date(e.createdAt).toLocaleString("pt-BR", {
            timeZone: "America/Sao_Paulo",
          }),
          e.acao,
          e.alvo,
          e.ator,
        ]),
      );
      actions(
        c,
        button("Exportar histórico CSV", () => {
          const csv =
            "Data;Ação;Alvo;Responsável\r\n" +
            events
              .map((e) =>
                [e.createdAt, e.acao, e.alvo, e.ator]
                  .map((x) => '"' + String(x).replaceAll('"', '""') + '"')
                  .join(";"),
              )
              .join("\r\n");
          const a = el("a", null, {
            href: URL.createObjectURL(
              new Blob(["\ufeff" + csv], { type: "text/csv" }),
            ),
            download: "ecommerce-historico.csv",
          });
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        }),
      );
    },
    async ajuda(r) {
      actions(
        r,
        button("Reabrir configuração guiada", () => {
          try {
            localStorage.removeItem(
              "pethub-ecom-guia:" + state.loja.empresa_id,
            );
          } catch {}
          render("visao");
        }),
      );
      const c = card(r, "Operação segura");
      c.append(
        el(
          "p",
          "1. Publique apenas o catálogo que deseja vender online. Custos, margens e observações do ERP não são enviados ao consumidor.",
        ),
        el(
          "p",
          "2. O preço e o estoque são conferidos no servidor. Reservas duram 30 minutos. A confirmação do gestor gera a venda pendente e baixa o estoque, uma única vez.",
        ),
        el(
          "p",
          "3. Abrir o WhatsApp não confirma nem quita o pedido. Registre o pagamento apenas quando realmente recebido.",
        ),
        el(
          "p",
          "4. Serviços usam o PetHub Cliente e a agenda já existente. Configure o endereço curto do aplicativo em Aparência.",
        ),
        el(
          "p",
          "5. Domínio: faça o cadastro e o TXT, adicione o domínio no mesmo Web Service do Render e aguarde o HTTPS antes de validar.",
        ),
        el(
          "p",
          "6. A alteração de modelo ou contratação é exclusiva do administrador.",
        ),
      );
    },
  };
  try {
    await load();
    const scope = await fetch("/api/ecommerce/acesso", {
      credentials: "include",
    }).then((r) => r.json());
    if (scope.plano === "ecommerce") {
      document.querySelector(".sidebar")?.remove();
      const main = document.querySelector(".main-content");
      if (main) main.style.marginLeft = "0";
      document.querySelector(".header-right")?.replaceChildren(
        el("a", "Minha loja", { href: "/loja/" + state.loja.slug }),
        button("Sair", async () => {
          await fetch("/api/usuarios/logout", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: "{}",
          });
          location.href = "/login/login.html";
        }),
      );
    }
    const initial = location.hash.slice(1);
    await render(pages[initial] ? initial : "visao");
  } catch (e) {
    root.replaceChildren(
      el("h2", "E-commerce indisponível"),
      el("p", e.message),
    );
  }
})();
