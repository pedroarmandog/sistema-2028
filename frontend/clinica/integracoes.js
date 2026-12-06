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
  async function start() {
    const side = document.querySelector(".sidebar");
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
      if (!response.ok) return;
      const cfg = await response.json();
      if (!cfg.visivel) return;
    } catch {
      return;
    }
    const css = make("link", null, {
      rel: "stylesheet",
      href: "/clinica/clinica.css?v=20261206-clinica21",
    });
    document.head.append(css);
    // Preserve toda a navegação existente; o grupo clínico é complementar.
    const nav =
      side.querySelector("nav") || side.querySelector(".sidebar-menu") || side;
    if (!side.querySelector("[data-clinica-menu]")) {
      const group = make("details", null, {
        "data-clinica-menu": "1",
        class: "cl-menu",
      });
      const title = make("summary", "♧ Clínica");
      group.append(title);
      for (const [key, label] of [
        ["central", "Visão geral"],
        ["prontuarios", "Prontuários"],
        ["prevencao", "Vacinas e protocolos"],
        ["exames", "Exames"],
        ["retornos", "Retornos"],
        ["documentos", "Documentos"],
        ["cadastros", "Cadastros"],
        ["config", "Configurações clínicas"],
      ])
        group.append(
          make("a", label, { href: "/clinica/index.html?secao=" + key }),
        );
      nav.append(group);
    }
    const petPage = /\/pets\/pet-details\.html$/.test(pathname),
      agPage = /\/agendamento-detalhes\.html$/.test(pathname);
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
