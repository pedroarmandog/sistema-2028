(() => {
  "use strict";
  if (window.PetHubCentroResultado) return;
  const instancias = new WeakMap();
  const normalizar = (s) =>
    String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  function iniciar(input, carregar = () => ApiClient.getCentrosResultado()) {
    if (!input || instancias.has(input)) return instancias.get(input);
    // Mesmo wrapper, classes e posicionamento usados pelo campo Categoria.
    let wrapper = input.closest(".input-with-icon") || input.parentElement;
    if (!wrapper.classList.contains("select-wrapper")) {
      const wrap = document.createElement("div");
      wrap.className = "select-wrapper";
      wrapper.replaceChild(wrap, input);
      wrap.appendChild(input);
      wrapper = wrap;
    }
    input.autocomplete = "off";
    input.spellcheck = false;
    input.setAttribute("aria-haspopup", "listbox");
    input.setAttribute("aria-expanded", "false");
    input.setAttribute("aria-controls", "centro-resultado-opcoes");
    let lista = null,
      items = [],
      sequencia = 0,
      carregando = false,
      filtrar = false,
      selecionando = false,
      falhou = false,
      restaurandoFoco = false;
    function fechar() {
      sequencia++;
      lista?.remove();
      lista = null;
      items = [];
      carregando = false;
      input.setAttribute("aria-expanded", "false");
    }
    function aviso(texto, repetir = false) {
      lista.replaceChildren();
      const item = document.createElement("div");
      item.className = "select-item no-results";
      item.textContent = texto;
      if (repetir) {
        item.setAttribute("role", "button");
        item.tabIndex = 0;
        item.onclick = (e) => {
          e.stopPropagation();
          consultar();
        };
        item.onkeydown = (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            consultar();
          }
        };
      }
      lista.appendChild(item);
    }
    function renderizar() {
      if (!lista || carregando || falhou) return;
      lista.replaceChildren();
      const q = filtrar ? normalizar(input.value) : "",
        visiveis = items.filter((i) =>
          normalizar(i.descricao + " " + i.unidade).includes(q),
        );
      for (const item of visiveis) {
        const opcao = document.createElement("div");
        opcao.className = "select-item";
        opcao.setAttribute("role", "option");
        opcao.setAttribute(
          "aria-selected",
          String(input.value === item.descricao),
        );
        opcao.tabIndex = 0;
        opcao.textContent = item.descricao;
        opcao.onmousedown = (e) => e.preventDefault();
        opcao.onclick = () => {
          selecionando = true;
          input.value = item.descricao;
          fechar();
          input.blur();
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new Event("change", { bubbles: true }));
          selecionando = false;
        };
        opcao.onkeydown = (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            opcao.click();
          } else if (e.key === "Escape") {
            e.preventDefault();
            restaurandoFoco = true;
            fechar();
            input.focus();
            restaurandoFoco = false;
          }
        };
        lista.appendChild(opcao);
      }
      if (!visiveis.length)
        aviso(q ? "Nenhum resultado" : "Nenhum centro disponível");
    }
    async function consultar() {
      if (!lista) return;
      const seq = ++sequencia;
      carregando = true;
      falhou = false;
      items = [];
      aviso("Carregando…");
      lista.setAttribute("aria-busy", "true");
      try {
        const rows = await carregar();
        if (seq !== sequencia || !lista) return;
        if (!Array.isArray(rows)) throw Error("Resposta inválida");
        items = rows
          .filter(
            (c) => c && ![false, 0, "false", "nao", "não"].includes(c.ativo),
          )
          .map((c) => ({
            descricao: String(c.descricao || c.display || c.name || "").trim(),
            unidade: String(
              c.unidade || c.unidadeNegocio || c.unidade_negocio || "",
            ).trim(),
          }))
          .filter((c) => c.descricao);
        carregando = false;
        lista.setAttribute("aria-busy", "false");
        renderizar();
      } catch (e) {
        if (seq !== sequencia || !lista) return;
        carregando = false;
        falhou = true;
        lista.setAttribute("aria-busy", "false");
        aviso("Não foi possível carregar. Clique para tentar novamente.", true);
      }
    }
    function abrir(e) {
      if (restaurandoFoco) return;
      e?.stopPropagation();
      filtrar = false;
      if (lista) {
        if (falhou) {
          consultar();
          return;
        }
        renderizar();
        return;
      }
      lista = document.createElement("div");
      lista.className = "select-dropdown";
      lista.id = "centro-resultado-opcoes";
      lista.setAttribute("role", "listbox");
      lista.setAttribute("aria-label", "Centros de resultado");
      wrapper.appendChild(lista);
      lista.style.left = input.offsetLeft + "px";
      lista.style.top = input.offsetTop + input.offsetHeight + 6 + "px";
      lista.style.minWidth = input.offsetWidth + "px";
      input.setAttribute("aria-expanded", "true");
      consultar();
    }
    input.addEventListener("focus", abrir);
    input.addEventListener("click", abrir);
    input.addEventListener("input", () => {
      if (selecionando) return;
      filtrar = true;
      if (!lista) {
        abrir();
        filtrar = true;
      }
      renderizar();
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        fechar();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        if (!lista) abrir();
        else lista.querySelector('[role="option"]')?.focus();
      } else if (e.key === "Enter" && lista) {
        e.preventDefault();
        lista.querySelector('[role="option"]')?.click();
      }
    });
    document.addEventListener("click", (e) => {
      if (!wrapper.contains(e.target)) fechar();
    });
    input.addEventListener("focusout", (e) => {
      if (!wrapper.contains(e.relatedTarget)) fechar();
    });
    const api = { abrir, fechar };
    instancias.set(input, api);
    return api;
  }
  window.PetHubCentroResultado = { iniciar };
  const init = () => iniciar(document.getElementById("centroResultado"));
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", init, { once: true });
  else init();
})();
