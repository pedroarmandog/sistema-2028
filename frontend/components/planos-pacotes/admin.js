(async () => {
  "use strict";
  if (!window.PacotesUI) return;
  const U = window.PacotesUI;
  function atualizar() {
    for (const cell of document.querySelectorAll("[data-ia-company-id]")) {
      if (cell.closest("tr").querySelector("[data-pp-admin-cell]")) continue;
      const id = cell.dataset.iaCompanyId,
        b = U.botao("Planos e Pacotes", async () => {
          const cfg = await U.api("empresas/" + id, { admin: true }),
            d = U.modal("Planos e Pacotes · Liberação comercial");
          let liberado = cfg.liberado;
          d.append(
            U.E(
              "p",
              "A ativação libera o módulo para esta empresa. Agendamentos e automações convencionais continuam independentes.",
            ),
            U.campo("Módulo liberado", liberado, (v) => (liberado = v), {
              tipo: "checkbox",
            }),
            U.botao(
              "Salvar liberação",
              async () => {
                await U.api("empresas/" + id, {
                  admin: true,
                  method: "PUT",
                  body: { liberado },
                });
                d.close();
                U.aviso("Liberação atualizada.");
              },
              "primary",
            ),
          );
        });
      b.dataset.ppAdmin = "1";
      const td = U.E("td", null, { "data-pp-admin-cell": "1" });
      td.append(b);
      cell.after(td);
    }
  }
  let timer;
  new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(atualizar, 100);
  }).observe(document.body, { childList: true, subtree: true });
  atualizar();
})();
