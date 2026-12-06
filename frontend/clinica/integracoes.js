(() => {
  "use strict";
  if (window.PetHubClinicaIntegrada) return;
  window.PetHubClinicaIntegrada = true;
  const pathname = location.pathname;
  if (
    /^\/(cliente-app|mobile|login|ecommerce|painel-admin|comunidade)\//.test(
      pathname,
    )
  )
    return;
  const make = (tag, text, attrs = {}) => {
    const n = document.createElement(tag);
    if (text) n.textContent = text;
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };
  const entradas = [
    ["central", "Visão geral"],
    ["prontuarios", "Prontuários"],
    ["prevencao", "Vacinas e protocolos"],
    ["exames", "Exames"],
    ["retornos", "Retornos"],
    ["documentos", "Documentos e receituários"],
    ["cadastros", "Cadastros clínicos"],
    ["config", "Configurações clínicas"],
  ];
  let visivel = true;
  function aplicarVisibilidade(link) {
    link.hidden = !visivel;
    if (visivel) link.style.removeProperty("display");
    else link.style.setProperty("display", "none", "important");
  }
  function montarMenus() {
    if (typeof document === "undefined" || !document?.documentElement) return;
    for (const side of document.querySelectorAll(".sidebar")) {
      // Remover somente o grupo gerado pela integração anterior, sem tocar nos
      // botões ou cadastros do menu original do ERP.
      for (const old of side.querySelectorAll("details[data-clinica-menu]"))
        old.remove();
      const menus = [...side.querySelectorAll('[id="leftSubClinica"]')];
      if (!menus.length) {
        const anterior = [...side.querySelectorAll("a[href]")].find((a) => {
          try {
            return new URL(
              a.getAttribute("href"),
              location.href,
            ).pathname.endsWith("/item/clinica/medicamentos.html");
          } catch {
            return false;
          }
        });
        if (anterior?.parentElement?.classList.contains("submenu"))
          menus.push(anterior.parentElement);
      }
      for (const menu of menus) {
        const fragment = document.createDocumentFragment();
        for (const [secao, label] of entradas) {
          let link = menu.querySelector('[data-clinica-link="' + secao + '"]');
          if (!link) {
            link = [...menu.querySelectorAll("a[href]")].find((a) => {
              try {
                const u = new URL(a.getAttribute("href"), location.href);
                return (
                  u.pathname === "/clinica/index.html" &&
                  u.searchParams.get("secao") === secao
                );
              } catch {
                return false;
              }
            });
            if (link) link.dataset.clinicaLink = secao;
          }
          if (!link) {
            link = make("a", null, {
              href: "/clinica/index.html?secao=" + secao,
              class: "submenu-item",
              "data-clinica-link": secao,
            });
            link.append(make("span", label));
            fragment.append(link);
          }
          aplicarVisibilidade(link);
        }
        if (fragment.childNodes.length) menu.prepend(fragment);
      }
    }
  }
  // O acesso está no HTML de cada página. Este complemento também atende
  // sidebars inseridas/recriadas depois do carregamento, sem duplicar links.
  const observadorMenu = new MutationObserver(() => montarMenus());
  observadorMenu.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
  async function start() {
    const side = document.querySelector(".sidebar");
    montarMenus();
    if (!side) return;
    let base = String(
      window.__API_BASE__ || window.VPS_URL || window.API_URL || "/api",
    ).replace(/\/$/, "");
    if (!/\/api$/.test(base)) base += "/api";
    try {
      const response = await fetch(base + "/clinica/menu", {
        credentials: "include",
        cache: "no-store",
      });
      if (response.ok) {
        const cfg = await response.json();
        // Resposta antiga visivel=false pode representar falta de permissão,
        // e não uma opção de ocultação. A autorização permanece nas APIs.
        visivel = !(
          cfg.oculto === true ||
          (cfg.visivel === false && cfg.motivo === "configuracao_empresa")
        );
        montarMenus();
        if (!visivel) return;
      }
    } catch {
      // Falha da API não remove os acessos. A página de destino mantém a autenticação.
    }
    const css = make("link", null, {
      rel: "stylesheet",
      href: "/clinica/clinica.css?v=20261206-clinica21",
    });
    document.head.append(css);
    const petPage = /\/pets\/pet-details\.html$/.test(pathname),
      agPage = /\/agendamento-detalhes\.html$/.test(pathname);
    if (petPage && document.querySelector('[data-pet-profile="26"]')) return;
    if (!petPage && !agPage) return;
    const id = new URLSearchParams(location.search).get("id");
    if (!/^\d+$/.test(id || "")) return;
    const box = make("section", null, { class: "cl-root cl-integracao" });
    box.append(
      make(
        "h3",
        petPage ? "Prontuário e acompanhamento clínico" : "Atendimento clínico",
      ),
    );
    box.append(
      make(
        "p",
        "Consulte os registros clínicos, exames, documentos e retornos deste pet. Os registros anteriores permanecem disponíveis.",
      ),
    );
    box.append(
      make(
        "a",
        petPage ? "Abrir perfil clínico" : "Abrir atendimento clínico",
        {
          class: "cl-btn",
          href:
            "/clinica/index.html?" +
            (petPage ? "secao=prontuarios&petId=" : "agendamentoId=") +
            id,
        },
      ),
    );
    if (petPage) {
      const target = document.querySelector(".tabs");
      if (target) target.before(box);
      async function carregar() {
        for (const src of [
          "/clinica/clinica.js?v=20261206-clinica21",
          "/clinica/editor.js?v=20261206-clinica21",
        ])
          await new Promise((resolve, reject) => {
            const script = make("script", null, { src });
            script.onload = resolve;
            script.onerror = reject;
            document.head.append(script);
          });
      }
      await carregar();
      const overview = document.getElementById("detalhes");
      const label = document.querySelector('.tab[data-tab="detalhes"]');
      if (label) label.textContent = "VISÃO GERAL";
      const newTabs = [
        [
          "clinica-prontuario",
          "PRONTUÁRIO",
          (node) => window.PetHubClinica.timeline(node, id),
        ],
        [
          "clinica-exames",
          "EXAMES",
          (node) => window.PetHubClinica.registrosPet(node, id, "exame"),
        ],
      ];
      for (const [key, label, load] of newTabs) {
        const btn = make("button", label, {
            class: "tab",
            "data-tab": key,
            type: "button",
          }),
          panel = make("div", null, { id: key, class: "tab-content cl-root" });
        document.querySelector(".content")?.append(panel);
        target?.append(btn);
        btn.onclick = async () => {
          document
            .querySelectorAll(".tab,.tab-content")
            .forEach((x) => x.classList.remove("active"));
          btn.classList.add("active");
          panel.classList.add("active");
          try {
            await load(panel);
          } catch (e) {
            panel.textContent = e.message;
          }
        };
      }
      if (overview) {
        const summary = make("section", null, { class: "cl-root" });
        overview.prepend(summary);
        try {
          const p = await window.PetHubClinica.api("pacientes/" + id),
            card = window.PetHubClinica.card("Resumo clínico");
          card.append(
            window.PetHubClinica.fotoPet(p.pet),
            make(
              "p",
              p.alergiasEstado === "desconhecida"
                ? "Informação sobre alergias ainda não fornecida"
                : p.alergiasEstado === "nenhuma"
                  ? "Nenhuma alergia conhecida — confirmado"
                  : "Alergias: " +
                    (p.perfil.alergias ||
                      p.pet.alergias ||
                      "Consulte o prontuário"),
            ),
            make(
              "p",
              p.perfil.condicoes || "Condições clínicas ainda não informadas",
            ),
            window.PetHubClinica.button("Atualizar alertas clínicos", () =>
              window.PetHubClinica.perfil(id, p),
            ),
          );
          summary.append(card);
        } catch (e) {
          summary.textContent = e.message;
        }
      }
    } else {
      const target = document.getElementById("clinicaContent");
      if (target) target.prepend(box);
      else
        (
          document.querySelector("main") ||
          document.querySelector(".main-content")
        )?.prepend(box);
    }
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
