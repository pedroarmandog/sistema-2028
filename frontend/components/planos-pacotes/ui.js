(() => {
  "use strict";
  if (window.PacotesUI) return;
  const E = (tag, text, attrs = {}) => {
    const n = document.createElement(tag);
    if (text != null) n.textContent = text;
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };
  function aviso(s, erro = false) {
    let n = document.getElementById("pp-feedback");
    if (!n) {
      n = E("div", null, { id: "pp-feedback", role: "status" });
      document.body.append(n);
    }
    n.className = "pp-feedback" + (erro ? " erro" : "");
    n.textContent = s;
    clearTimeout(n.timer);
    n.timer = setTimeout(() => n.remove(), 7000);
  }
  function botao(s, fn, tipo = "") {
    const b = E("button", s, { type: "button", class: "pp-btn " + tipo });
    b.onclick = async () => {
      b.disabled = true;
      try {
        await fn();
      } catch (e) {
        aviso(e.message, true);
      } finally {
        b.disabled = false;
      }
    };
    return b;
  }
  function campo(
    nome,
    valor,
    onchange,
    { tipo = "text", opcoes, min, step } = {},
  ) {
    const wrap = E("label", null, { class: "pp-field" });
    wrap.append(E("span", nome));
    let input;
    if (opcoes) {
      input = E("select");
      for (const [v, l] of opcoes) {
        const o = E("option", l, { value: v });
        input.append(o);
      }
    } else input = E(tipo === "textarea" ? "textarea" : "input");
    if (tipo !== "textarea" && !opcoes) input.type = tipo;
    if (tipo === "checkbox") input.checked = !!valor;
    else input.value = valor ?? "";
    if (min != null) input.min = min;
    if (step) input.step = step;
    input.onchange = () =>
      onchange(tipo === "checkbox" ? input.checked : input.value);
    wrap.append(input);
    return wrap;
  }
  function modal(titulo) {
    const d = E("dialog", null, { class: "pp-modal pp" }),
      head = E("div", null, { class: "pp-actions" });
    head.append(
      E("h2", titulo),
      botao("Fechar", () => d.close()),
    );
    d.append(head);
    document.body.append(d);
    d.addEventListener("close", () => d.remove());
    d.showModal();
    return d;
  }
  function card(titulo, texto) {
    const n = E("section", null, { class: "pp-card" });
    if (titulo) n.append(E("h2", titulo));
    if (texto) n.append(E("p", texto, { class: "pp-muted" }));
    return n;
  }
  const grid = (...nodes) => {
    const n = E("div", null, { class: "pp-grid" });
    n.append(...nodes);
    return n;
  };
  async function api(path, { method = "GET", body, admin = false } = {}) {
    let base = String(window.__API_BASE__ || window.VPS_URL || "/api").replace(
      /\/$/,
      "",
    );
    if (!/\/api$/.test(base)) base += "/api";
    const h = { "Content-Type": "application/json" };
    if (admin) {
      const token =
        window.getToken?.() ||
        document.cookie
          .split("; ")
          .find((x) => x.startsWith("admin_token="))
          ?.slice(12);
      if (token) h.Authorization = "Bearer " + decodeURIComponent(token);
    }
    const r = await fetch(
      base + (admin ? "/admin/planos-pacotes/" : "/planos-pacotes/") + path,
      {
        method,
        headers: h,
        credentials: "include",
        cache: "no-store",
        signal: AbortSignal.timeout(30000),
        body: body === undefined ? undefined : JSON.stringify(body),
      },
    );
    let d;
    try {
      d = await r.json();
    } catch {
      throw Error("Não foi possível ler a resposta do módulo.");
    }
    if (!r.ok)
      throw Object.assign(
        Error(d.erro || d.error || "Operação indisponível."),
        { status: r.status },
      );
    return d;
  }
  function busca(label, tipo, selecionar, extra = () => "", inicial = "") {
    const box = E("div", null, { class: "pp-field" }),
      inp = E("input", null, {
        type: "search",
        placeholder: label,
        "aria-label": label,
      }),
      lista = E("div", null, { class: "pp-search-results" });
    box.append(E("label", label), inp, lista);
    inp.value = inicial;
    let seq = 0;
    inp.oninput = () => {
      selecionar(null);
      const n = ++seq;
      clearTimeout(inp.timer);
      inp.timer = setTimeout(async () => {
        try {
          const r = await api(
            "busca/" + tipo + "?q=" + encodeURIComponent(inp.value) + extra(),
          );
          if (n !== seq) return;
          lista.replaceChildren();
          for (const it of r.itens)
            lista.append(
              botao(it.nome, () => {
                inp.value = it.nome;
                lista.replaceChildren();
                selecionar(it);
              }),
            );
          if (!r.itens.length)
            lista.append(E("p", "Nenhum registro encontrado."));
        } catch (e) {
          aviso(e.message, true);
        }
      }, 250);
    };
    return box;
  }
  function tabela(headers, rows) {
    const wrap = E("div", null, { class: "pp-table-wrap" }),
      table = E("table", null, { class: "pp-table" }),
      head = E("tr");
    for (const s of headers) head.append(E("th", s));
    const thead = E("thead");
    thead.append(head);
    const body = E("tbody");
    for (const row of rows) {
      const tr = E("tr");
      for (const value of row) {
        const td = E("td");
        if (value instanceof Node) td.append(value);
        else td.textContent = String(value ?? "—");
        tr.append(td);
      }
      body.append(tr);
    }
    table.append(thead, body);
    wrap.append(table);
    if (!rows.length)
      wrap.append(E("p", "Nenhum registro encontrado.", { class: "pp-muted" }));
    return wrap;
  }
  const dinheiro = (n) =>
      Number(n || 0).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
      }),
    data = (d) =>
      String(d || "")
        .slice(0, 10)
        .split("-")
        .reverse()
        .join("/");
  function barras(itens) {
    const n = E("div", null, { class: "pp-barras" });
    for (const it of itens || []) {
      const p = E("div");
      p.append(
        E("strong", it.nome),
        E(
          "p",
          it.consumida +
            " de " +
            it.quantidade +
            " utilizados · " +
            (it.quantidade - it.consumida) +
            " disponíveis",
        ),
      );
      const bar = E("progress", null, {
        max: it.quantidade,
        value: it.consumida,
      });
      p.append(bar);
      n.append(p);
    }
    return n;
  }
  const chave = () => crypto.randomUUID();
  window.PacotesUI = {
    E,
    aviso,
    botao,
    campo,
    modal,
    card,
    grid,
    api,
    busca,
    tabela,
    dinheiro,
    data,
    barras,
    chave,
  };
})();
