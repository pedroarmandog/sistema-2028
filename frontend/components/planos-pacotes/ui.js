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
      (
        document.querySelector("dialog.pp-modal[open]:last-of-type") ||
        document.body
      ).append(n);
    }
    (
      document.querySelector("dialog.pp-modal[open]:last-of-type") ||
      document.body
    ).append(n);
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
    if (tipo === "checkbox") {
      input.checked = !!valor;
      input.setAttribute("role", "switch");
      wrap.classList.add("pp-switch");
    } else input.value = valor ?? "";
    if (min != null) input.min = min;
    if (step) input.step = step;
    input.onchange = () =>
      onchange(tipo === "checkbox" ? input.checked : input.value);
    if (!opcoes && !["checkbox", "date", "time", "color"].includes(tipo))
      input.oninput = input.onchange;
    wrap.append(input);
    return wrap;
  }
  function modal(titulo) {
    const d = E("dialog", null, { class: "pp-modal pp" }),
      head = E("div", null, { class: "pp-modal-head" });
    const titleId = "pp-title-" + crypto.randomUUID();
    d.setAttribute("aria-labelledby", titleId);
    head.append(
      E("h2", titulo, { id: titleId }),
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
  async function api(
    path,
    { method = "GET", body, admin = false, timeout = 30000 } = {},
  ) {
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
    const payload = body === undefined ? undefined : JSON.stringify(body),
      contratacao =
        !admin &&
        method === "POST" &&
        /^contratos(?:\/[^/]+\/renovar)?$/.test(path) &&
        body?.chave;
    try {
      const r = await fetch(
        base + (admin ? "/admin/planos-pacotes/" : "/planos-pacotes/") + path,
        {
          method,
          headers: h,
          credentials: "include",
          cache: "no-store",
          signal: AbortSignal.timeout(timeout),
          body: payload,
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
    } catch (e) {
      if (e.status) throw e;
      if (contratacao) {
        // Consulta a operação já enviada, sem repetir a escrita nem gerar outra chave.
        try {
          return await api("operacoes/" + encodeURIComponent(body.chave), {
            timeout: 10000,
          });
        } catch (consulta) {
          if ([401, 403].includes(consulta.status)) throw consulta;
        }
        throw Object.assign(
          Error(
            "Não foi possível confirmar a resposta. O contrato pode ter sido salvo. Confira Planos contratados antes de abrir outra contratação. Se tentar novamente neste modal, mantenha os mesmos dados para reutilizar a operação e evitar duplicidade.",
          ),
          { resultadoIncerto: true },
        );
      }
      if (["TimeoutError", "AbortError"].includes(e.name))
        throw Error(
          "A operação demorou mais que o esperado. Tente novamente em instantes.",
        );
      throw e;
    }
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
      Number(
        typeof n === "string"
          ? n
              .trim()
              .replace(/R\$|\s/g, "")
              .replace(/\.(?=\d{3}(?:\D|$))/g, "")
              .replace(",", ".")
          : n || 0,
      ).toLocaleString("pt-BR", {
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

  const paths = {
    chart: "M4 19V9m6 10V4m6 15v-7m4 7H2",
    layers: "m12 3 10 6-10 6L2 9 12 3Zm-10 12 10 6 10-6M2 12l10 6 10-6",
    file: "M14 2H5v20h14V7l-5-5Zm0 0v6h5M8 13h8m-8 4h6",
    refresh:
      "M20 7a9 9 0 0 0-15-2L2 8m0-6v6h6m-4 9a9 9 0 0 0 15 2l3-3m0 6v-6h-6",
    bars: "M4 21V12m6 9V6m6 15V3m6 18H1",
    settings:
      "m9 3 6 0 1 3 3 1 2 3-2 3v3l-3 2-1 3H9l-1-3-3-2v-3l-2-3 2-3 3-1 1-3Zm6 9a3 3 0 1 0-6 0 3 3 0 0 0 6 0",
    plus: "M12 5v14M5 12h14",
    cart: "m3 3 2 2 2 11h12l2-9H6m3 13h.01M18 20h.01",
    dollar: "M12 2v20m5-16H9a4 4 0 0 0 0 8h6a4 4 0 0 1 0 8H6",
    calendar: "M5 5h14v16H5V5Zm3-3v6m8-6v6M5 10h14",
    card: "M3 5h18v14H3V5Zm0 5h18M6 15h4",
    warning: "m12 3 10 18H2L12 3Zm0 6v5m0 3h.01",
    check: "M22 11v1a10 10 0 1 1-6-9M8 11l4 4L22 5",
    target: "M22 12a10 10 0 1 1-10-10m5 10a5 5 0 1 1-5-5m0 5 9-9m-5 0h5v5",
    home: "m3 10 9-8 9 8M5 9v12h5v-7h4v7h5V9",
    arrow: "M5 12h14m-5-5 5 5-5 5",
    filter: "M3 4h18l-7 8v8l-4-2v-6L3 4",
    grid: "M3 3h7v7H3V3Zm11 0h7v7h-7V3ZM3 14h7v7H3v-7Zm11 0h7v7h-7v-7",
    list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
    paw: "M8 12c-2 2-5 5-3 7 2 2 4 0 7 0s5 2 7 0c2-2-1-5-3-7-2-2-6-2-8 0ZM4 9V6m5 0V3m6 3V3m5 6V6",
    clock: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 6v6l4 2",
    trash: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7",
    message: "M21 11a9 9 0 0 1-9 9H3l1-5a9 9 0 1 1 17-4ZM8 9h8m-8 4h5",
    user: "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM3 22v-3a9 9 0 0 1 18 0v3",
    edit: "m15 4 5 5M4 15 15 4a3 3 0 0 1 5 5L9 20l-6 1 1-6",
    save: "M3 3h15l3 3v15H3V3Zm4 0v7h10V3M7 21v-7h10v7",
  };
  function icone(name) {
    const n = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    for (const [k, v] of Object.entries({
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.7",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true",
      class: "pp-icon",
    }))
      n.setAttribute(k, v);
    const p = document.createElementNS(n.namespaceURI, "path");
    p.setAttribute("d", paths[name] || paths.layers);
    n.append(p);
    return n;
  }
  function acao(text, fn, icon, tipo = "") {
    const b = botao(text, fn, tipo);
    b.prepend(icone(icon));
    return b;
  }
  function badge(text, tone = "neutral") {
    return E("span", text, { class: "pp-badge " + tone });
  }
  function vazio(title, text, action) {
    const n = E("div", null, { class: "pp-empty" });
    n.append(
      icone("layers"),
      E("h3", title),
      E("p", text, { class: "pp-muted" }),
    );
    if (action) n.append(action);
    return n;
  }
  function identidade(pet, cliente, foto) {
    const n = E("div", null, { class: "pp-identity" }),
      a = E("span", null, { class: "pp-avatar" }),
      words = E("div");
    // Existing photo URLs are rendered only as images; never as HTML.
    if (
      foto &&
      /^(https:\/\/|data:image\/(png|jpeg|webp);base64,|\/(?!\/))/.test(foto)
    ) {
      const i = E("img", null, {
        src: foto,
        alt: "",
        loading: "lazy",
        referrerpolicy: "no-referrer",
      });
      i.onerror = () => a.replaceChildren(icone("paw"));
      a.append(i);
    } else a.append(icone("paw"));
    words.append(E("strong", pet || "Pet"), E("small", cliente || "—"));
    n.append(a, words);
    return n;
  }
  function metrica(label, value, icon, tone = "brand", delta = null) {
    const n = card();
    n.classList.add("pp-stat", tone);
    const symbol = E("span", null, { class: "pp-stat-icon" }),
      text = E("div");
    symbol.append(icone(icon));
    text.append(E("h2", label), E("strong", value, { class: "pp-stat-value" }));
    n.append(symbol, text);
    if (delta != null) {
      const change = E("div", null, { class: "pp-change" });
      change.append(
        badge(
          (delta >= 0 ? "+" : "") + delta + "%",
          delta >= 0 ? "success" : "danger",
        ),
        E("small", "vs. mês anterior"),
      );
      n.append(change);
    }
    return n;
  }
  function skeleton() {
    const n = E("div", null, {
      class: "pp-skeleton",
      role: "status",
      "aria-label": "Carregando Planos e Pacotes",
    });
    for (let i = 0; i < 8; i++) n.append(E("div"));
    return n;
  }
  function grafico(series) {
    const wrap = E("div", null, { class: "pp-chart" }),
      tip = E("div", null, { class: "pp-tooltip", role: "status" }),
      ns = "http://www.w3.org/2000/svg",
      svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 640 255");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Contratações de planos por mês");
    const add = (tag, attrs, text) => {
      const el = document.createElementNS(ns, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      if (text != null) el.textContent = text;
      svg.append(el);
      return el;
    };
    const max = Math.max(4, ...series.map((x) => x.total)),
      x = (i) => 48 + (i * 565) / Math.max(1, series.length - 1),
      y = (v) => 210 - (v * 170) / max;
    for (let i = 0; i < 5; i++) {
      const val = (max * i) / 4;
      add("line", {
        x1: 48,
        y1: y(val),
        x2: 613,
        y2: y(val),
        class: "pp-chart-grid",
      });
      add(
        "text",
        { x: 36, y: y(val) + 4, "text-anchor": "end" },
        Math.round(val),
      );
    }
    if (series.length) {
      const pts = series.map((r, i) => `${x(i)},${y(r.total)}`).join(" ");
      add("polygon", {
        points: `48,210 ${pts} ${x(series.length - 1)},210`,
        class: "pp-chart-area",
      });
      add("polyline", { points: pts, class: "pp-chart-line" });
      series.forEach((r, i) => {
        if (series.length <= 12 || i % Math.ceil(series.length / 10) === 0)
          add("text", { x: x(i), y: 237, "text-anchor": "middle" }, r.label);
        const point = add("circle", {
          cx: x(i),
          cy: y(r.total),
          r: 4,
          tabindex: 0,
          role: "img",
          "aria-label": r.label + ": " + r.total + " contratações",
          class: "pp-chart-point",
        });
        const show = () => {
          tip.textContent = r.label + " · " + r.total + " contratações";
          tip.hidden = false;
        };
        point.onmouseenter = point.onfocus = show;
        point.onmouseleave = point.onblur = () => (tip.hidden = true);
      });
    }
    tip.hidden = true;
    wrap.append(svg, tip);
    return wrap;
  }

  function calendario({
    inicio,
    fim,
    selecionadas = [],
    multiplo = true,
    onchange,
  }) {
    const box = E("section", null, {
      class: "pp-calendar",
      "aria-label": multiplo
        ? "Selecionar datas dos atendimentos"
        : "Selecionar primeira data",
    });
    let values = new Set(selecionadas),
      month = String(selecionadas[0] || inicio).slice(0, 7);
    const dateOf = (month, n) => month + "-" + String(n).padStart(2, "0");
    function move(delta) {
      const d = new Date(month + "-01T12:00:00Z");
      d.setUTCMonth(d.getUTCMonth() + delta);
      month = d.toISOString().slice(0, 7);
      render();
    }
    function render(focus) {
      const d = new Date(month + "-01T12:00:00Z");
      if (!Number.isFinite(d.getTime())) return;
      box.replaceChildren();
      const head = E("div", null, { class: "pp-calendar-head" }),
        prev = acao(
          "Mês anterior",
          () => move(-1),
          "arrow",
          "pp-calendar-prev",
        ),
        next = acao("Próximo mês", () => move(1), "arrow"),
        jump = E("input", null, {
          type: "month",
          "aria-label": "Mês do calendário",
          min: inicio.slice(0, 7),
          max: fim.slice(0, 7),
        });
      jump.value = month;
      jump.onchange = () => {
        if (/^\d{4}-\d{2}$/.test(jump.value)) {
          month =
            jump.value < inicio.slice(0, 7)
              ? inicio.slice(0, 7)
              : jump.value > fim.slice(0, 7)
                ? fim.slice(0, 7)
                : jump.value;
          render();
        }
      };
      prev.disabled = month <= inicio.slice(0, 7);
      next.disabled = month >= fim.slice(0, 7);
      head.append(prev, jump, next);
      const days = E("div", null, { class: "pp-calendar-days" });
      for (const name of ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"])
        days.append(E("span", name, { class: "pp-calendar-weekday" }));
      for (let i = 0; i < d.getUTCDay(); i++) days.append(E("span"));
      const last = new Date(
        Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
      ).getUTCDate();
      for (let n = 1; n <= last; n++) {
        const date = dateOf(month, n),
          b = botao(
            String(n),
            () => {
              if (multiplo) {
                if (values.has(date)) values.delete(date);
                else values.add(date);
              } else values = new Set([date]);
              onchange([...values].sort());
              render(date);
            },
            "pp-calendar-day",
          );
        b.dataset.date = date;
        b.setAttribute(
          "aria-label",
          new Date(date + "T12:00:00Z").toLocaleDateString("pt-BR", {
            dateStyle: "full",
            timeZone: "UTC",
          }),
        );
        b.setAttribute("aria-pressed", String(values.has(date)));
        b.disabled = date < inicio || date > fim;
        if (values.has(date)) {
          b.classList.add("selected");
          b.classList.add(
            date === [...values].sort()[0]
              ? "pp-first-date"
              : "pp-recurring-date",
          );
        }
        days.append(b);
      }
      const summary = E("div", null, {
        class: "pp-calendar-summary",
        "aria-live": "polite",
      });
      summary.append(
        E(
          "small",
          multiplo
            ? values.size + " data(s) selecionada(s)"
            : "Primeiro atendimento: " +
                data([...values].sort()[0]) +
                " · " +
                values.size +
                " ocorrência(s)",
        ),
      );
      if (multiplo) {
        const tags = E("div", null, { class: "pp-calendar-tags" });
        for (const date of [...values].sort())
          tags.append(
            botao(data(date) + " ×", () => {
              values.delete(date);
              onchange([...values].sort());
              render();
            }),
          );
        summary.append(tags);
      }
      const legend = E("div", null, { class: "pp-calendar-legend" });
      legend.append(
        E("span", "Primeiro atendimento"),
        E("span", "Atendimentos recorrentes"),
      );
      box.append(head, days, legend, summary);
      if (focus)
        box
          .querySelector('[data-date="' + focus + '"]')
          ?.focus({ preventScroll: true });
    }
    box.atualizarSelecao = (dates) => {
      values = new Set(dates);
      render();
    };
    render();
    return box;
  }
  window.PacotesUI = {
    calendario,
    icone,
    acao,
    badge,
    vazio,
    identidade,
    metrica,
    skeleton,
    grafico,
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
