(() => {
  "use strict";
  const el = (tag, text, attrs = {}) => {
    const n = document.createElement(tag);
    if (text != null) n.textContent = text;
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };
  function aviso(s) {
    let n = document.getElementById("ecp-feedback");
    if (!n) {
      n = el("div", null, {
        id: "ecp-feedback",
        class: "ecp-feedback",
        role: "status",
      });
      document.body.append(n);
    }
    n.textContent = s;
    clearTimeout(n.timer);
    n.timer = setTimeout(() => n.remove(), 8000);
  }
  function button(text, fn, primary = false) {
    const b = el("button", text, {
      type: "button",
      ...(primary ? { class: "ecp-primary" } : {}),
    });
    b.onclick = async () => {
      b.disabled = true;
      try {
        await fn();
      } catch (e) {
        aviso(e.message);
      } finally {
        b.disabled = false;
      }
    };
    return b;
  }
  function field(
    root,
    label,
    value,
    change,
    { options, type = "text", help } = {},
  ) {
    const w = el("label", null, {
        class: "ecp-field" + (type === "checkbox" ? " ecp-check" : ""),
      }),
      i = el(options ? "select" : type === "textarea" ? "textarea" : "input");
    if (options)
      for (const [v, l] of options) i.append(el("option", l, { value: v }));
    else if (type !== "textarea") i.type = type;
    if (type === "checkbox") i.checked = !!value;
    else
      i.value =
        type === "datetime-local" && value
          ? (() => {
              const p = Object.fromEntries(
                new Intl.DateTimeFormat("en-CA", {
                  timeZone: "America/Sao_Paulo",
                  year: "numeric",
                  month: "2-digit",
                  day: "2-digit",
                  hour: "2-digit",
                  minute: "2-digit",
                  hourCycle: "h23",
                })
                  .formatToParts(new Date(value))
                  .map((p) => [p.type, p.value]),
              );
              return (
                p.year +
                "-" +
                p.month +
                "-" +
                p.day +
                "T" +
                p.hour +
                ":" +
                p.minute
              );
            })()
          : (value ?? "");
    i.onchange = () =>
      change(
        type === "checkbox"
          ? i.checked
          : type === "number"
            ? Number(i.value)
            : i.value,
      );
    w.append(el("span", label), i);
    if (type === "datetime-local" && !help) help = "Horário de Brasília";
    if (help) w.append(el("small", help));
    root.append(w);
    return i;
  }
  function card(root, title) {
    const c = el("section", null, { class: "ecp-card" });
    c.append(el("h3", title));
    root.append(c);
    return c;
  }
  function actions(root, ...buttons) {
    const r = el("div", null, { class: "ecp-actions" });
    r.append(...buttons);
    root.append(r);
    return r;
  }
  function dialog(title) {
    const d = el("dialog", null, { class: "ecp-dialog" }),
      root = el("div", null, { class: "ecp-root" });
    root.append(
      button("Fechar", () => d.close()),
      el("h2", title),
    );
    d.append(root);
    d.addEventListener("close", () => d.remove());
    document.body.append(d);
    d.showModal();
    return { root, d };
  }
  async function api(
    path,
    { body, method = body ? "POST" : "GET", admin = false, form } = {},
  ) {
    const headers = {};
    if (admin) {
      const token =
        window.getToken?.() ||
        document.cookie
          .split("; ")
          .find((x) => x.startsWith("admin_token="))
          ?.slice(12);
      if (token) headers.Authorization = "Bearer " + decodeURIComponent(token);
    }
    if (body) headers["Content-Type"] = "application/json";
    const r = await fetch(
      "/api/ecommerce/" + (admin ? "admin/" : "gestor/") + path,
      {
        method,
        headers,
        credentials: "include",
        body: form || (body && JSON.stringify(body)),
      },
    );
    let d;
    try {
      d = await r.json();
    } catch {
      throw Error(
        "API do E-commerce indisponível. Confira o deploy do backend.",
      );
    }
    if (!r.ok)
      throw Object.assign(Error(d.erro || "Operação indisponível."), {
        status: r.status,
      });
    return d;
  }
  function table(root, headers, rows) {
    const wrap = el("div", null, { class: "ecp-table-wrap" }),
      t = el("table"),
      h = el("tr");
    for (const x of headers) h.append(el("th", x));
    const head = el("thead");
    head.append(h);
    t.append(head);
    const body = el("tbody");
    for (const row of rows) {
      const tr = el("tr");
      for (const val of row) {
        const td = el("td");
        td.append(
          val instanceof Node
            ? val
            : document.createTextNode(String(val ?? "")),
        );
        tr.append(td);
      }
      body.append(tr);
    }
    if (!rows.length) {
      const tr = el("tr");
      tr.append(
        el("td", "Nenhum registro encontrado.", { colspan: headers.length }),
      );
      body.append(tr);
    }
    t.append(body);
    wrap.append(t);
    root.append(wrap);
    return t;
  }
  const dinheiro = (n) =>
    Number(n || 0).toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
    });
  window.EcomUI = {
    el,
    aviso,
    button,
    field,
    card,
    actions,
    dialog,
    api,
    table,
    dinheiro,
  };
})();
