/* Privacidade de interface. A autorização permanece exclusivamente no backend. */
(() => {
  if (window.__pethubEmpresaContexto) return;
  window.__pethubEmpresaContexto = true;
  const chave = "pethub_contexto_autenticado";
  let atual = null,
    checking = false;
  function limpar() {
    try {
      for (const k of Object.keys(localStorage))
        if (
          /^(clientes|pets|produtos|produtosLista|fornecedores|agendamentos|vendas|grupos|centros_list|blocked|filtro|meusItens|itensCache|dadosCliente)/i.test(
            k,
          )
        )
          localStorage.removeItem(k);
    } catch {}
  }
  // Retira caches de cadastros antigos sem empresa antes de a página consumir seus fallbacks.
  limpar();
  async function conferir() {
    if (checking) return;
    checking = true;
    try {
      const r = await fetch("/api/usuarios/me", {
        credentials: "include",
        cache: "no-store",
      });
      if (!r.ok) {
        limpar();
        return;
      }
      const u = await r.json(),
        id = String(u.empresaId) + ":" + String(u.id);
      const anterior = localStorage.getItem(chave);
      if ((atual && atual !== id) || (anterior && anterior !== id)) {
        limpar();
        localStorage.setItem(chave, id);
        location.reload();
        return;
      }
      atual = id;
      localStorage.setItem(chave, id);
    } catch {
    } finally {
      checking = false;
    }
  }
  window.addEventListener("storage", (e) => {
    if (e.key === chave && e.newValue && atual && e.newValue !== atual) {
      limpar();
      location.reload();
    } else if (
      /usuarioLogado|pethub_token|empresas|mobile.*auth/i.test(e.key || "")
    )
      conferir();
  });
  window.addEventListener("focus", conferir);
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) {
      limpar();
      location.reload();
    }
  });
  conferir();
})();
