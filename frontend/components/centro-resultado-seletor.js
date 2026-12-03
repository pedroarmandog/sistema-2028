(() => {
  "use strict";
  if (window.PetHubCentroResultado) return;
  const instancias = new WeakMap();
  const texto = (s) =>
    String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  const criar = (tag, text, attrs = {}) => {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    for (const [key, value] of Object.entries(attrs))
      el.setAttribute(key, value);
    return el;
  };
  function iniciar(input, carregar = () => ApiClient.getCentrosResultado()) {
    if (!input || instancias.has(input)) return instancias.get(input);
    let atual = null;
    input.autocomplete = "off";
    input.setAttribute("aria-haspopup", "dialog");
    input.setAttribute("aria-controls", "pethub-centro-dialog");
    input.setAttribute("aria-expanded", "false");
    async function abrir() {
      if (atual?.dialog.open) return;
      const dialog = criar("dialog", null, {
        id: "pethub-centro-dialog",
        class: "pethub-centro-dialog",
        "aria-labelledby": "pethub-centro-title",
      });
      const estado = { dialog, seq: 0, items: [] };
      atual = estado;
      const top = criar("div", null, { class: "pethub-centro-top" }),
        title = criar("h2", "Selecionar centro de resultado", {
          id: "pethub-centro-title",
        }),
        fechar = criar("button", "Fechar", { type: "button" });
      top.append(title, fechar);
      const label = criar("label", "Pesquisar centro de resultado", {
          for: "pethub-centro-busca",
        }),
        busca = criar("input", null, {
          id: "pethub-centro-busca",
          type: "search",
          placeholder: "Nome ou unidade de negócio",
          autocomplete: "off",
        });
      const status = criar("p", "", { role: "status", "aria-live": "polite" }),
        lista = criar("div", null, { class: "pethub-centro-lista" }),
        retry = criar("button", "Tentar novamente", { type: "button" });
      retry.hidden = true;
      dialog.append(top, label, busca, status, lista, retry);
      document.body.append(dialog);
      fechar.onclick = () => dialog.close();
      dialog.addEventListener("click", (e) => {
        if (e.target === dialog) {
          const r = dialog.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            dialog.close();
        }
      });
      dialog.addEventListener("close", () => {
        estado.seq++;
        dialog.remove();
        if (atual === estado) {
          atual = null;
          input.setAttribute("aria-expanded", "false");
          input.focus();
        }
      });
      function renderizar() {
        const q = texto(busca.value),
          items = estado.items.filter((i) =>
            texto(i.descricao + " " + i.unidade).includes(q),
          );
        lista.replaceChildren();
        status.textContent = items.length
          ? `${items.length} centro(s) disponível(is)`
          : q
            ? "Nenhum centro encontrado para esta pesquisa."
            : "Nenhum centro de resultado ativo disponível.";
        for (const item of items) {
          const b = criar("button", null, {
            type: "button",
            class: "pethub-centro-opcao",
          });
          b.append(criar("strong", item.descricao));
          if (item.unidade) b.append(criar("span", item.unidade));
          if (input.value === item.descricao)
            b.setAttribute("aria-pressed", "true");
          b.onclick = () => {
            input.value = item.descricao;
            input.dispatchEvent(new Event("input", { bubbles: true }));
            input.dispatchEvent(new Event("change", { bubbles: true }));
            dialog.close();
          };
          lista.append(b);
        }
      }
      async function consultar() {
        const seq = ++estado.seq;
        status.textContent = "Carregando centros de resultado…";
        retry.hidden = true;
        lista.replaceChildren();
        busca.disabled = true;
        try {
          const rows = await carregar();
          if (atual !== estado || seq !== estado.seq || !dialog.open) return;
          if (!Array.isArray(rows))
            throw Error("Resposta inválida ao carregar centros de resultado.");
          estado.items = rows
            .filter(
              (c) => c && ![false, 0, "false", "nao", "não"].includes(c.ativo),
            )
            .map((c) => ({
              descricao: String(
                c.descricao || c.display || c.name || "",
              ).trim(),
              unidade: String(
                c.unidade || c.unidadeNegocio || c.unidade_negocio || "",
              ).trim(),
            }))
            .filter((c) => c.descricao);
          busca.disabled = false;
          renderizar();
          busca.focus();
        } catch (e) {
          if (atual !== estado || seq !== estado.seq || !dialog.open) return;
          status.textContent =
            "Não foi possível carregar os centros de resultado. Tente novamente.";
          retry.hidden = false;
          busca.disabled = false;
        }
      }
      busca.addEventListener("input", renderizar);
      retry.onclick = consultar;
      dialog.showModal();
      input.setAttribute("aria-expanded", "true");
      await consultar();
    }
    input.addEventListener("click", abrir);
    input.addEventListener("keydown", (e) => {
      if (["Enter", " ", "ArrowDown"].includes(e.key)) {
        e.preventDefault();
        abrir();
      }
    });
    const api = { abrir };
    instancias.set(input, api);
    return api;
  }
  window.PetHubCentroResultado = { iniciar };
  const init = () => iniciar(document.getElementById("centroResultado"));
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", init, { once: true });
  else init();
})();
