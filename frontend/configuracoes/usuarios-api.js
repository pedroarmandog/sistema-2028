/* API autenticada compartilhada entre a listagem e o formulário. */
(() => {
  "use strict";
  let base = String(window.__API_BASE__ || window.VPS_URL || "").replace(
    /\/$/,
    "",
  );
  if (!base.endsWith("/api")) base += "/api";
  async function request(path, options = {}) {
    const response = await fetch(base + "/usuarios" + path, {
      credentials: "include",
      cache: "no-store",
      ...options,
      headers: { "Content-Type": "application/json", ...options.headers },
    });
    let data;
    try {
      data = await response.json();
    } catch {
      throw new Error(
        "O servidor retornou uma resposta inválida. Tente novamente.",
      );
    }
    if (!response.ok)
      throw new Error(
        data.error ||
          data.erro ||
          data.mensagem ||
          "Não foi possível concluir a operação.",
      );
    return data;
  }
  window.PetHubUsuariosAPI = { request };
})();
