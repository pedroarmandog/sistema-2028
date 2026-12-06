(async () => {
  "use strict";
  if (window.__pacotesIntegracoes) return;
  window.__pacotesIntegracoes = true;
  function asset(tag, attrs) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  }
  if (!document.querySelector("link[data-pp-css]"))
    document.head.append(
      asset("link", {
        rel: "stylesheet",
        href: "/components/planos-pacotes/estilos.css?v=20261205-cuidados20",
        "data-pp-css": "1",
      }),
    );
  async function carregar() {
    for (const file of ["ui", "atendimento"]) {
      if (
        (file === "ui" && window.PacotesUI) ||
        (file === "atendimento" && window.PacotesAtendimento)
      )
        continue;
      await new Promise((resolve, reject) => {
        const n = asset("script", {
          src:
            "/components/planos-pacotes/" + file + ".js?v=20261205-cuidados20",
        });
        n.onload = resolve;
        n.onerror = reject;
        document.head.append(n);
      });
    }
  }
  await carregar();
  const { E, botao, api, card } = window.PacotesUI;
  function menu() {
    for (const sub of document.querySelectorAll("#atendimentoSubmenu"))
      if (!sub.querySelector("[data-planos-pacotes]")) {
        const a = E("a", null, {
          href: "/atendimento/planos-pacotes.html",
          class: "submenu-item",
          "data-planos-pacotes": "1",
        });
        a.append(E("span", "Planos e Pacotes"));
        sub.append(a);
      }
  }
  menu();
  let timer;
  new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(menu, 80);
  }).observe(document.body, { childList: true, subtree: true });
  const path = location.pathname,
    params = new URLSearchParams(location.search),
    main =
      document.querySelector(".main-content") || document.querySelector("main");
  if (!main) return;
  if (/agendamento-detalhes\.html$/.test(path) && params.get("id")) {
    async function atualizarCuidados() {
      try {
        const r = await api("agendamentos/" + params.get("id"));
        const sidebar = document.querySelector(".sidebar-right");
        if (!r.liberado || !sidebar) return;
        let box = document.getElementById("pp-care-sidebar");
        if (!box) {
          box = card("Cuidados e relatório");
          box.id = "pp-care-sidebar";
          box.classList.add("pp", "pp-sidebar-care");
        } else box.replaceChildren(E("h2", "Cuidados e relatório"));
        const action = botao("Check-in e Check-out", () =>
          window.PacotesAtendimento.abrir(params.get("id")),
        );
        action.classList.add("pp-sidebar-action");
        action.prepend(window.PacotesUI.icone("list"));
        box.append(action);
        if (
          r.atendimento &&
          ["concluido", "estornado"].includes(r.atendimento.estado) &&
          r.atendimento.relatorio
        ) {
          const report = botao("Visualizar relatório", () =>
            window.PacotesAtendimento.pdf(r.atendimento.id),
          );
          report.classList.add("pp-sidebar-action");
          report.prepend(window.PacotesUI.icone("arrow"));
          box.append(report);
        }
        const professional = sidebar.querySelector(".professional-section");
        if (professional) sidebar.insertBefore(box, professional);
        else sidebar.querySelector(".total-section")?.after(box);
      } catch (e) {
        if (![403, 503].includes(e.status))
          console.warn("[Planos e Pacotes]", e.message);
      }
    }
    await atualizarCuidados();
    window.addEventListener("pethub:atendimento-atualizado", atualizarCuidados);
    window.addEventListener("focus", atualizarCuidados);
  }

  if (
    /client-details\.html$/.test(path) ||
    /pets\/pet-details\.html$/.test(path)
  ) {
    const pet = /pets\//.test(path),
      id = pet ? params.get("pet_id") || params.get("id") : params.get("id");
    if (!id) return;
    try {
      const cfg = await api("config");
      if (!cfg.liberado || !cfg.ativo) return;
      const q = (pet ? "petId" : "clienteId") + "=" + encodeURIComponent(id),
        [rows, rel] = await Promise.all([
          api("contratos?" + q),
          api("relatorios?" + q),
        ]),
        box = card("Planos e Pacotes");
      box.classList.add("pp");
      for (const c of rows) {
        box.append(
          E("h3", c.dados.nome + " · " + c.dados.pet),
          E("p", c.situacao.replaceAll("_", " ")),
          window.PacotesUI.barras(c.dados.itens),
        );
      }
      for (const a of rel)
        box.append(
          botao(
            "Relatório de " +
              a.relatorio.pet +
              " · " +
              window.PacotesUI.data(a.relatorio.data),
            () => window.PacotesAtendimento.pdf(a.id),
          ),
        );
      box.append(
        E("a", "Abrir histórico e gerenciar planos", {
          href: "/atendimento/planos-pacotes.html?" + q,
          class: "pp-btn",
        }),
      );
      main.append(box);
    } catch (e) {
      console.warn(
        "[Planos e Pacotes] Histórico indisponível:",
        e.status || e.name,
      );
    }
  }
})().catch((e) =>
  console.warn(
    "[Planos e Pacotes] Integração complementar indisponível:",
    e.name,
  ),
);
