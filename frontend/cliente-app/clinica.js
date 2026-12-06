(() => {
  "use strict";
  const e = (tag, text) => {
    const n = document.createElement(tag);
    if (text) n.textContent = text;
    return n;
  };
  async function abrir() {
    const d = e("dialog");
    d.className = "card";
    d.style.cssText =
      "max-width:720px;width:calc(100% - 32px);max-height:85vh;overflow:auto;border:1px solid #dce2e8;border-radius:16px";
    const close = e("button", "Fechar");
    close.type = "button";
    close.onclick = () => d.close();
    d.append(close, e("h2", "Documentos e prevenção"));
    document.body.append(d);
    d.addEventListener("close", () => d.remove(), { once: true });
    d.showModal();
    try {
      const data = await window.ClienteAPI.request("/clinica");
      if (!data.registros.length && !data.documentos.length)
        d.append(
          e("p", "Nenhum registro clínico foi disponibilizado pela equipe."),
        );
      for (const r of data.registros) {
        const box = e("section");
        box.className = "card";
        box.append(
          e("strong", r.petNome + " · " + r.nome),
          e(
            "p",
            (r.tipo === "retorno"
              ? "Data recomendada: "
              : "Próxima aplicação: ") +
              (r.proximaData
                ? r.proximaData.split("-").reverse().join("/")
                : "Não programada"),
          ),
        );
        if (r.dataAplicacao)
          box.append(
            e(
              "p",
              "Aplicação: " + r.dataAplicacao.split("-").reverse().join("/"),
            ),
          );
        d.append(box);
      }
      for (const doc of data.documentos) {
        const box = e("section");
        box.className = "card";
        box.append(e("strong", doc.tipo.replaceAll("_", " ")));
        const a = e("a", "Baixar documento PDF");
        a.href =
          "/api/cliente-app/clinica/documentos/" +
          encodeURIComponent(doc.id) +
          "/pdf";
        a.target = "_blank";
        a.rel = "noopener";
        box.append(a);
        for (const file of doc.arquivos || []) {
          const link = e("a", "Baixar anexo: " + file.nome);
          link.href =
            "/api/cliente-app/clinica/documentos/" +
            encodeURIComponent(doc.id) +
            "/anexos/" +
            encodeURIComponent(file.id);
          link.target = "_blank";
          link.rel = "noopener";
          box.append(link);
        }
        d.append(box);
      }
    } catch (err) {
      d.append(e("p", err.message));
    }
  }
  function integrar() {
    const area = document.getElementById("conteudo");
    if (
      !area ||
      document.getElementById("navegacao")?.hidden ||
      area.querySelector("[data-clinica-tutor]")
    )
      return;
    const b = e("button", "Documentos e prevenção");
    b.type = "button";
    b.className = "btn secondary";
    b.dataset.clinicaTutor = "1";
    b.onclick = abrir;
    area.append(b);
  }
  new MutationObserver(() => integrar()).observe(document.body, {
    subtree: true,
    childList: true,
  });
  integrar();
})();
