(() => {
  "use strict";
  if (window.__pethubConnectMenu) return;
  window.__pethubConnectMenu = true;
  const doc = document;
  function instalar() {
    const nav = doc.querySelector(".sidebar-nav");
    if (!nav || doc.getElementById("integracoesMenuItem")) return;
    const a = doc.createElement("a");
    a.className = "nav-item";
    a.id = "integracoesMenuItem";
    a.href = "/integracoes/index.html";
    const i = doc.createElement("i");
    i.className = "fas fa-plug";
    const span = doc.createElement("span");
    span.textContent = "Integrações";
    a.append(i, span);
    const config = nav
      .querySelector("#configuracaoMenuItem")
      ?.closest(".nav-item-with-submenu");
    if (config) config.after(a);
    else nav.append(a);
  }
  function iniciar() {
    instalar();
    const observer = new MutationObserver(instalar);
    observer.observe(doc.body, { childList: true, subtree: true });
    window.addEventListener("pagehide", () => observer.disconnect(), {
      once: true,
    });
  }
  if (doc.readyState === "loading")
    doc.addEventListener("DOMContentLoaded", iniciar);
  else iniciar();
})();
