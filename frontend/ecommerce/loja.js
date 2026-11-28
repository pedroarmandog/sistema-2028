(() => {
  "use strict";
  const data = JSON.parse(document.getElementById("ec-data").textContent),
    { loja, cfg } = data,
    base = "/api/loja/" + encodeURIComponent(loja.slug),
    key = "pethub-cart:" + loja.slug;
  const produtos = new Map(data.produtos.map((p) => [String(p.id), p]));
  let cart = [],
    conta = null,
    offset = 24;
  try {
    cart = JSON.parse(localStorage.getItem(key) || "[]");
    if (!Array.isArray(cart)) cart = [];
    cart = cart
      .filter(
        (i) =>
          i &&
          typeof i.id === "string" &&
          Number.isFinite(i.quantidade) &&
          i.quantidade > 0,
      )
      .slice(0, 50);
  } catch {}
  const $ = (s) => document.querySelector(s),
    el = (tag, text, attrs = {}) => {
      const n = document.createElement(tag);
      if (text != null) n.textContent = text;
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
      return n;
    };
  const qty = (n, u) =>
    Number(n).toLocaleString("pt-BR", {
      minimumFractionDigits: u === "KG" ? 3 : 0,
      maximumFractionDigits: 3,
    });
  const money = (n) =>
    Number(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const toast = (s) => {
    const n = $("#ec-toast");
    n.textContent = s;
    n.classList.add("visible");
    clearTimeout(n.timer);
    n.timer = setTimeout(() => n.classList.remove("visible"), 6000);
  };
  const button = (text, fn, cls) => {
    const b = el("button", text, {
      type: "button",
      ...(cls ? { class: cls } : {}),
    });
    b.onclick = async () => {
      b.disabled = true;
      try {
        await fn();
      } catch (e) {
        toast(e.message);
      } finally {
        b.disabled = false;
      }
    };
    return b;
  };
  async function api(
    path,
    { body, method = body ? "POST" : "GET", headers = {} } = {},
  ) {
    const r = await fetch(base + path, {
      method,
      headers: {
        ...headers,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      credentials: "same-origin",
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await r.text();
    let d;
    try {
      d = JSON.parse(text);
    } catch {
      throw Error(
        "A loja não conseguiu responder. Tente novamente em instantes.",
      );
    }
    if (!r.ok) throw Error(d.erro || "Não foi possível concluir.");
    return d;
  }
  function persist() {
    try {
      localStorage.setItem(key, JSON.stringify(cart));
    } catch {}
    $("#ec-count")?.replaceChildren(
      document.createTextNode(String(cart.length)),
    );
  }
  const dialog = $("#ec-dialog"),
    content = $("#ec-dialog-content");
  $(".ec-close").onclick = () => dialog.close();
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });
  function show(title) {
    content.replaceChildren(el("h2", title));
    if (!dialog.open) dialog.showModal();
    return content;
  }
  function field(root, label, name, value = "", type = "text") {
    const w = el("label", label),
      i = el("input", null, { name, type });
    i.value = value;
    w.append(i);
    root.append(w);
    return i;
  }
  function select(root, label, name, options) {
    const w = el("label", label),
      s = el("select", null, { name });
    for (const [v, t] of options) s.append(el("option", t, { value: v }));
    w.append(s);
    root.append(w);
    return s;
  }
  const quantity = (raw, p) => {
    const n = window.PetHubQuantidades.validar(raw, p, { positivo: true });
    if (p.unidade === "UN" && !Number.isInteger(n))
      throw Error("Quantidade em UN deve ser inteira.");
    return n;
  };
  function cartSubtotal() {
    return (
      cart.reduce(
        (sum, i) =>
          sum +
          window.PetHubCalculos.centavos(
            window.PetHubCalculos.calcularItem(
              i.quantidade,
              Number((produtos.get(i.id) || i).preco),
              0,
            ).totalFinal,
          ),
        0,
      ) / 100
    );
  }
  function add(id) {
    if (data.preview) throw Error("A prévia não aceita pedidos.");
    const p = produtos.get(String(id));
    if (!p || p.tipo !== "produto" || loja.modelo !== "loja") return;
    if (p.estoque <= 0) throw Error("Produto indisponível.");
    const qtd = quantity($("#ec-weight")?.value || 1, p),
      i = cart.find((x) => x.id === p.id);
    const total =
      (Math.round((i?.quantidade || 0) * 1000) + Math.round(qtd * 1000)) / 1000;
    if (total > p.estoque)
      throw Error("Quantidade maior que o estoque disponível.");
    if (i) i.quantidade = Number(total.toFixed(3));
    else
      cart.push({
        id: p.id,
        quantidade: qtd,
        nome: p.nome,
        preco: p.preco,
        unidade: p.unidade,
      });
    persist();
    toast("Adicionado à sacola.");
  }
  document.addEventListener("click", (e) => {
    if (data.preview) {
      const a = e.target.closest("a");
      if (a && new URL(a.href, location.href).origin !== location.origin) {
        e.preventDefault();
        toast("Os acessos externos ficam disponíveis na loja publicada.");
        return;
      }
    }
    const demo = e.target.closest('a[href="#demo-servico"]');
    if (demo) {
      e.preventDefault();
      show("Demonstração de serviços").append(
        el(
          "p",
          "Na loja publicada, este acesso encaminha o tutor ao PetHub Cliente da empresa para solicitar seu horário, ou ao WhatsApp configurado. Nenhum agendamento real é criado neste ambiente.",
        ),
      );
      return;
    }
    const b = e.target.closest("[data-add]");
    if (b) {
      try {
        add(b.dataset.add);
      } catch (err) {
        toast(err.message);
      }
    }
    const p = e.target.closest("[data-policy]");
    if (p)
      show(
        p.dataset.policy === "privacidade"
          ? "Privacidade"
          : p.dataset.policy === "termos"
            ? "Termos de compra"
            : "Políticas de atendimento",
      ).append(
        el("p", cfg[p.dataset.policy] || "Entre em contato com a loja."),
      );
  });
  function cartView() {
    const root = show("Sua sacola");
    if (!cart.length) {
      root.append(el("p", "Sua sacola está vazia."));
      return;
    }
    for (const i of cart) {
      const p = produtos.get(i.id) || i,
        row = el("div", null, { class: "ec-cart-row" }),
        name = el("div", p.nome);
      name.append(el("small", money(p.preco) + " / " + p.unidade));
      const input = el("input", null, {
        type: "text",
        inputmode: "decimal",
        "aria-label": "Quantidade de " + p.nome,
      });
      input.value = qty(i.quantidade, p.unidade);
      input.oninput = () => {
        try {
          i.quantidade = quantity(input.value, p);
          persist();
          const total = cartSubtotal();
          const sub = document.getElementById("ec-subtotal");
          if (sub) sub.textContent = "Subtotal dos produtos: " + money(total);
        } catch {}
      };
      input.onchange = () => {
        try {
          i.quantidade = quantity(input.value, p);
          persist();
        } catch (e) {
          toast(e.message);
          input.value = qty(i.quantidade, p.unidade);
        }
      };
      row.append(
        name,
        input,
        button("Remover", () => {
          cart = cart.filter((x) => x !== i);
          persist();
          cartView();
        }),
      );
      root.append(row);
    }
    const total = cartSubtotal();
    root.append(
      el("p", "Subtotal dos produtos: " + money(total), {
        class: "ec-price",
        id: "ec-subtotal",
      }),
      el(
        "p",
        "Preço, estoque, cupom e entrega serão conferidos antes do envio.",
      ),
      button("Continuar para entrega", checkout),
    );
  }
  $("#ec-cart-open")?.addEventListener("click", cartView);
  function checkout() {
    if (data.preview) throw Error("A prévia não aceita pedidos.");
    const root = show("Entrega e pagamento"),
      form = el("form");
    const saved = conta?.dados?.enderecos?.[0] || {};
    field(form, "Seu nome", "nome", conta?.nome || "");
    field(form, "Telefone com DDD", "telefone", "", "tel");
    field(form, "E-mail (opcional)", "email", conta?.email || "", "email");
    const mode = select(form, "Como quer receber?", "modalidade", [
      ...(cfg.retirada ? [["retirada", "Retirar na loja"]] : []),
      ...(cfg.entrega ? [["entrega", "Receber no endereço"]] : []),
    ]);
    field(form, "CEP para entrega", "cep", saved.cep || "");
    field(form, "Endereço completo e número", "endereco", saved.endereco || "");
    const payment = select(
      form,
      "Pagamento presencial",
      "forma",
      cfg.pagamentos.map((v) => [
        v,
        {
          retirada: "Pagar na retirada",
          entrega: "Pagar na entrega",
          pix_presencial: "Pix na retirada/entrega",
        }[v],
      ]),
    );
    const syncPayment = () => {
      for (const o of payment.options)
        o.disabled = o.value !== mode.value && o.value !== "pix_presencial";
      if (payment.selectedOptions[0]?.disabled)
        payment.value =
          [...payment.options].find((o) => !o.disabled)?.value || "";
    };
    mode.onchange = syncPayment;
    syncPayment();
    field(form, "Cupom (entre na conta para utilizar)", "cupom");
    field(form, "Observações (opcional)", "observacoes");
    root.append(form);
    form.append(
      button("Revisar pedido", async () => {
        const f = Object.fromEntries(new FormData(form)),
          body = {
            itens: cart.map((i) => ({ id: i.id, quantidade: i.quantidade })),
            cliente: {
              nome: f.nome,
              telefone: f.telefone,
              email: f.email,
              cep: f.cep,
              endereco: f.endereco,
              observacoes: f.observacoes,
            },
            modalidade: f.modalidade,
            forma: f.forma,
            cupom: f.cupom || "",
          };
        const cotacao = await api("/cotacao", { body });
        const box = show("Confira seu pedido"),
          totals = el("div", null, { class: "ec-cart-totals" });
        for (const i of cotacao.itens)
          totals.append(
            el(
              "p",
              qty(i.quantidade, i.unidade) +
                " " +
                i.unidade +
                " · " +
                i.nome +
                " — " +
                money(i.total),
            ),
          );
        for (const [k, l] of [
          ["subtotal", "Produtos"],
          ["desconto", "Desconto"],
          ["frete", "Entrega"],
          ["total", "Total"],
        ]) {
          const p = el("p", l);
          p.append(el("strong", money(cotacao[k])));
          totals.append(p);
        }
        box.append(
          totals,
          el(
            "p",
            "O pedido só será confirmado após a análise da loja. Nenhum pagamento online será realizado.",
          ),
        );
        const chave = crypto.randomUUID().replaceAll("-", "");
        box.append(
          button("Voltar e editar", checkout, "ec-secondary"),
          button("Enviar pedido", async () => {
            const result = await api("/pedidos", {
              body: { ...body, chave, cotacao_id: cotacao.cotacao_id },
            });
            cart = [];
            persist();
            const out = show("Pedido enviado!");
            out.append(
              el(
                "p",
                loja.demo
                  ? "Esta é uma demonstração. Nenhuma venda real foi realizada."
                  : "A loja recebeu seu pedido. Aguarde a confirmação.",
              ),
              el("p", "Total: " + money(result.pedido.total)),
            );
            const a = el("a", "Conversar com a loja no WhatsApp", {
              href: result.whatsapp,
              class: "ec-button",
              target: "_blank",
              rel: "noopener noreferrer",
            });
            if (result.whatsapp) out.append(a);
            out.append(
              button("Acompanhar pedido", () =>
                order(result.pedido.id, result.token),
              ),
            );
          }),
        );
      }),
    );
  }
  async function order(id, token) {
    const p = await api("/pedidos/" + encodeURIComponent(id), {
      headers: { "X-Pedido-Token": token },
    });
    const r = show("Seu pedido");
    r.append(
      el("p", "Pedido " + p.id),
      el("p", "Situação: " + p.estado),
      el("p", "Pagamento: " + p.pagamento),
      el("p", "Entrega: " + p.entrega),
    );
    for (const i of p.itens)
      r.append(
        el(
          "p",
          qty(i.quantidade, i.unidade) +
            " " +
            i.unidade +
            " · " +
            i.nome +
            " — " +
            money(i.total),
        ),
      );
    r.append(
      el("strong", "Total " + money(p.total)),
      button("Atualizar situação", () => order(id, token)),
    );
  }
  async function account() {
    if (data.preview) {
      show("Prévia da loja").append(
        el(
          "p",
          "A área de conta fica disponível na loja publicada. A prévia não cadastra consumidores.",
        ),
      );
      return;
    }
    conta = await api("/conta");
    const root = show(conta ? "Olá, " + conta.nome : "Minha conta");
    if (conta) {
      const form = el("form");
      field(form, "Nome", "nome", conta.nome);
      const address = conta.dados?.enderecos?.[0] || {};
      field(
        form,
        "Nome do endereço",
        "apelido",
        address.apelido || "Principal",
      );
      field(form, "CEP", "cep", address.cep || "");
      field(form, "Endereço", "endereco", address.endereco || "");
      form.append(
        button("Salvar meus dados", async () => {
          const f = Object.fromEntries(new FormData(form));
          conta = await api("/conta/salvar", {
            body: {
              nome: f.nome,
              enderecos: [
                { apelido: f.apelido, cep: f.cep, endereco: f.endereco },
              ],
              favoritos: conta.dados?.favoritos || [],
            },
          });
          toast("Dados salvos.");
        }),
      );
      root.append(form, el("h3", "Meus pedidos"));
      for (const p of conta.pedidos || []) {
        const card = el("div", null, { class: "ec-cart-totals" });
        card.append(
          el(
            "p",
            new Date(p.criado).toLocaleDateString("pt-BR", {
              timeZone: "America/Sao_Paulo",
            }) +
              " · " +
              p.estado +
              " · " +
              money(p.total),
          ),
          button("Ver pedido", () => order(p.id, "")),
          button(
            "Comprar novamente",
            () => {
              for (const i of p.itens) {
                if (!cart.some((x) => x.id === i.id))
                  cart.push({
                    id: i.id,
                    quantidade: i.quantidade,
                    nome: i.nome,
                    preco: i.preco,
                    unidade: i.unidade,
                  });
              }
              persist();
              cartView();
            },
            "ec-secondary",
          ),
        );
        root.append(card);
      }
      root.append(el("h3", "Favoritos"));
      for (const id of conta.dados?.favoritos || []) {
        const p = produtos.get(id);
        root.append(
          el("a", p?.nome || "Ver produto", {
            href: "/loja/" + loja.slug + "/produto/" + encodeURIComponent(id),
          }),
        );
      }
      root.append(
        button(
          "Sair",
          async () => {
            await api("/conta/sair", { body: {} });
            conta = null;
            account();
          },
          "ec-secondary",
        ),
      );
      return;
    }
    const form = el("form"),
      nome = field(form, "Nome (para cadastro)", "nome"),
      email = field(form, "E-mail", "email", "", "email"),
      senha = field(
        form,
        "Senha (mínimo de 10 caracteres no cadastro)",
        "senha",
        "",
        "password",
      );
    root.append(form);
    form.append(
      button("Entrar", async () => {
        await api("/conta/entrar", {
          body: { email: email.value, senha: senha.value },
        });
        account();
      }),
      button(
        "Criar conta",
        async () => {
          await api("/conta/cadastrar", {
            body: { nome: nome.value, email: email.value, senha: senha.value },
          });
          account();
        },
        "ec-secondary",
      ),
      button(
        "Esqueci a senha",
        async () => {
          const r = await api("/conta/recuperar", {
            body: { email: email.value },
          });
          toast(r.mensagem);
        },
        "ec-secondary",
      ),
    );
  }
  $("#ec-account").onclick = () => account().catch((e) => toast(e.message));
  if ($("#ec-weight")) {
    const fav = button(
      "Salvar nos favoritos",
      async () => {
        conta = await api("/conta");
        if (!conta) {
          await account();
          return;
        }
        const id = data.produtos[0].id,
          favoritos = [...new Set([...(conta.dados?.favoritos || []), id])];
        await api("/conta/salvar", {
          body: {
            nome: conta.nome,
            enderecos: conta.dados?.enderecos || [],
            favoritos,
          },
        });
        toast("Salvo nos favoritos.");
      },
      "ec-secondary",
    );
    $("#ec-weight").parentElement.after(fav);
  }
  function storeURL(path) {
    const u = new URL("/loja/" + loja.slug + path, location.origin);
    if (data.preview)
      for (const [k, v] of new URLSearchParams(data.previewQuery))
        u.searchParams.set(k, v);
    return u.pathname + u.search + u.hash;
  }
  function productCard(p) {
    produtos.set(String(p.id), p);
    const card = el("article", null, { class: "ec-product" }),
      a = el("a", null, {
        href: storeURL("/produto/" + encodeURIComponent(p.id)),
      });
    if (p.galeria[0])
      a.append(
        el("img", null, { src: p.galeria[0], alt: p.nome, loading: "lazy" }),
      );
    else a.append(el("span", "🐾", { class: "ec-placeholder" }));
    a.append(el("h3", p.nome));
    card.append(
      a,
      el("p", money(p.preco) + (p.unidade === "KG" ? " / kg" : ""), {
        class: "ec-price",
      }),
    );
    if (p.tipo === "produto" && loja.modelo === "loja") {
      const b = button("Adicionar", () => add(p.id));
      b.disabled = p.estoque <= 0;
      card.append(b);
    } else
      card.append(
        el("a", "Solicitar horário", {
          class: "ec-button",
          href: loja.demo
            ? "#demo-servico"
            : cfg.portal_url || "https://wa.me/" + cfg.whatsapp,
        }),
      );
    return card;
  }
  const more = $("#ec-more");
  if (more) {
    more.hidden = data.preview || data.produtos.length < 24;
    more.onclick = async () => {
      more.disabled = true;
      try {
        const q = new URLSearchParams(location.search);
        q.set("offset", offset);
        const r = await api("/catalogo?" + q);
        $(".ec-products").append(...r.produtos.map(productCard));
        offset = r.proxima;
        more.hidden = r.proxima == null;
      } catch (e) {
        toast(e.message);
      } finally {
        more.disabled = false;
      }
    };
  }
  $(".ec-sort select")?.addEventListener("change", (e) => {
    const u = new URL(location.href);
    u.searchParams.set("ordem", e.target.value);
    location.href = u.href;
  });
  const hash = new URLSearchParams(location.hash.slice(1));
  if (hash.has("pedido")) {
    const [id, token] = hash.get("pedido").split(":");
    order(id, token).catch((e) => toast(e.message));
  }
  if (hash.has("redefinir")) {
    const token = hash.get("redefinir"),
      root = show("Definir nova senha"),
      form = el("form"),
      senha = field(
        form,
        "Nova senha (mínimo de 10 caracteres)",
        "senha",
        "",
        "password",
      );
    form.append(
      button("Salvar senha", async () => {
        await api("/conta/redefinir", { body: { token, senha: senha.value } });
        history.replaceState(null, "", location.pathname);
        toast("Senha redefinida. Entre com sua nova senha.");
        account();
      }),
    );
    root.append(form);
  }
  persist();
})();
