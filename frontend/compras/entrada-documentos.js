(() => {
  "use strict";
  const base = "/api/entrada",
    MAX = 5 * 1024 * 1024;
  let ocupado = false,
    seq = 0,
    controle,
    metadata = null,
    metaId = null;
  const ids = () =>
    [
      ...document.querySelectorAll(
        '.entradas-table tbody input[type="checkbox"]:checked',
      ),
    ].map((n) => String(n.dataset.id));
  const headers = () => {
    const token = window.MobileAuth?.getToken?.();
    return token ? { Authorization: "Bearer " + token } : {};
  };
  async function request(url, options = {}) {
    const r = await fetch(url, {
      credentials: "include",
      cache: "no-store",
      headers: headers(),
      ...options,
    });
    if (!r.ok) {
      const d = await r.json().catch(() => ({}));
      throw Error(
        d.error || d.erro || "Não foi possível recuperar o documento fiscal.",
      );
    }
    return r;
  }
  async function arquivo(file) {
    if (!file || !file.size || file.size > MAX)
      throw Error("Selecione um XML de até 5 MB.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 16384)
      binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
    return { bytes, base64: btoa(binary) };
  }
  function decode(bytes) {
    let enc = "utf-8";
    if (bytes[0] === 255 && bytes[1] === 254) enc = "utf-16le";
    else if (bytes[0] === 254 && bytes[1] === 255) enc = "utf-16be";
    else {
      const decl = new TextDecoder("ascii")
        .decode(bytes.subarray(0, 200))
        .match(/encoding\s*=\s*["']([^"']+)["']/i);
      if (decl) enc = decl[1];
    }
    return new TextDecoder(enc, { fatal: true }).decode(bytes);
  }
  async function importar(file) {
    const { bytes, base64 } = await arquivo(file);
    const button = document.getElementById("btnImportarXML");
    if (button) button.disabled = true;
    try {
      const r = await request(base + "/import-xml", {
          method: "POST",
          headers: { ...headers(), "Content-Type": "application/json" },
          body: JSON.stringify({
            filename: file.name,
            xmlOriginalBase64: base64,
          }),
        }),
        d = await r.json();
      const saved = d.saved || d;
      if (!saved.id)
        throw Error(
          "O servidor não confirmou o salvamento da entrada e do XML.",
        );
      return { saved, existente: !!d.existente, text: decode(bytes) };
    } finally {
      if (button) button.disabled = false;
    }
  }
  window.PetHubEntradaDocumentos = { importar };
  function start() {
    const pdf = document.getElementById("btnDANFE"),
      xml = document.getElementById("btnDownloadXML"),
      mirror = document.getElementById("btnEspelho");
    if (!pdf || !xml) return;
    if (mirror) mirror.hidden = true;
    const footer = pdf.closest(".actions-footer"),
      hint = document.createElement("p");
    hint.id = "entradaDocumentoAviso";
    hint.setAttribute("role", "status");
    hint.style.cssText =
      "text-align:center;color:#697582;font-size:13px;margin:12px 8px;";
    footer.after(hint);
    const attach = document.createElement("button");
    attach.type = "button";
    attach.textContent = "Vincular XML original";
    attach.className = "btn-action-footer";
    attach.hidden = true;
    hint.after(attach);
    const orig = new Map([
      [pdf, pdf.innerHTML],
      [xml, xml.innerHTML],
    ]);
    function avisar(v) {
      hint.textContent = v;
    }
    function estado(message) {
      for (const [b, ok] of [
        [pdf, metadata?.danfeDisponivel],
        [xml, metadata?.disponivel],
      ]) {
        b.disabled = ocupado || !ok;
        b.classList.toggle("disabled-action", b.disabled);
        b.setAttribute("aria-busy", String(ocupado));
      }
      attach.hidden = !metadata?.podeVincular || !!metadata?.disponivel;
      attach.disabled = ocupado;
      if (message) avisar(message);
    }
    async function atualizar() {
      const chosen = ids(),
        n = ++seq;
      controle?.abort();
      metadata = null;
      metaId = null;
      estado();
      if (chosen.length !== 1) {
        avisar(
          chosen.length > 1
            ? "Selecione apenas uma nota fiscal para visualizar o DANFE ou baixar o XML."
            : "Selecione uma entrada de mercadoria que possua um XML fiscal vinculado.",
        );
        return;
      }
      metaId = chosen[0];
      avisar("Conferindo XML fiscal da entrada selecionada…");
      controle = new AbortController();
      try {
        const r = await request(
          base + "/" + encodeURIComponent(metaId) + "/documento",
          { signal: controle.signal },
        );
        const d = await r.json();
        if (n !== seq) return;
        metadata = d;
        estado(
          d.mensagem ||
            (d.disponivel
              ? "XML fiscal disponível."
              : "Esta entrada não possui XML fiscal vinculado."),
        );
      } catch (e) {
        if (n === seq && e.name !== "AbortError") estado(e.message);
      }
    }
    const urls = new Set();
    function guardar(url) {
      urls.add(url);
      setTimeout(() => {
        URL.revokeObjectURL(url);
        urls.delete(url);
      }, 300000);
    }
    window.addEventListener("pagehide", () => {
      for (const url of urls) URL.revokeObjectURL(url);
    });
    async function abrir(tipo) {
      const chosen = ids();
      if (
        ocupado ||
        chosen.length !== 1 ||
        chosen[0] !== metaId ||
        !metadata?.disponivel
      ) {
        avisar(
          "Selecione uma entrada de mercadoria que possua um XML fiscal vinculado.",
        );
        return;
      }
      const id = chosen[0];
      let tab;
      if (tipo === "danfe") {
        tab = window.open("about:blank", "_blank");
        if (!tab) {
          avisar(
            "O navegador bloqueou a nova aba. Permita pop-ups para este site e tente novamente.",
          );
          return;
        }
        tab.opener = null;
        tab.document.body.textContent = "Gerando DANFE…";
      }
      ocupado = true;
      const button = tipo === "danfe" ? pdf : xml;
      button.textContent =
        tipo === "danfe" ? "Gerando DANFE…" : "Baixando XML…";
      estado("Recuperando o documento fiscal…");
      try {
        const r = await request(
            base + "/" + encodeURIComponent(id) + "/" + tipo,
          ),
          mime = (r.headers.get("content-type") || "").split(";")[0];
        if (mime !== (tipo === "danfe" ? "application/pdf" : "application/xml"))
          throw Error(
            "O servidor retornou um formato de documento inesperado.",
          );
        const blob = await r.blob();
        if (!blob.size) throw Error("O documento recebido está vazio.");
        if (ids().length !== 1 || ids()[0] !== id) {
          tab?.close();
          return;
        }
        const url = URL.createObjectURL(blob);
        guardar(url);
        if (tab) tab.location.replace(url);
        else {
          const a = document.createElement("a");
          a.href = url;
          a.download = "NFe-" + metadata.chave + ".xml";
          document.body.append(a);
          a.click();
          a.remove();
        }
        avisar(
          tipo === "danfe"
            ? "DANFE aberto em uma nova aba."
            : "Download do XML original iniciado.",
        );
      } catch (e) {
        tab?.close();
        avisar(e.message);
      } finally {
        ocupado = false;
        for (const [b, markup] of orig) b.innerHTML = markup;
        estado();
      }
    }
    pdf.addEventListener("click", () => abrir("danfe"));
    xml.addEventListener("click", () => abrir("xml"));
    attach.addEventListener("click", () => {
      const current = ids();
      if (current.length !== 1 || current[0] !== metaId || ocupado) return;
      const id = current[0],
        input = document.createElement("input");
      input.type = "file";
      input.accept = ".xml,application/xml,text/xml";
      input.onchange = async () => {
        if (!input.files?.[0]) return;
        if (ids().length !== 1 || ids()[0] !== id) {
          avisar("A seleção foi alterada. Selecione novamente a nota correta.");
          return;
        }
        ocupado = true;
        let resultado;
        estado("Validando o XML original…");
        try {
          const { base64 } = await arquivo(input.files[0]);
          await request(base + "/" + encodeURIComponent(id) + "/xml", {
            method: "PUT",
            headers: { ...headers(), "Content-Type": "application/json" },
            body: JSON.stringify({ xmlOriginalBase64: base64 }),
          });
          resultado =
            "XML original vinculado. O estoque e o financeiro não foram alterados.";
        } catch (e) {
          resultado = e.message;
        } finally {
          ocupado = false;
          await atualizar();
          if (ids().length === 1 && ids()[0] === id) avisar(resultado);
        }
      };
      input.click();
    });
    document.addEventListener("change", (e) => {
      if (e.target.matches('#selectAll,.entradas-table input[type="checkbox"]'))
        atualizar();
    });
    const body = document.getElementById("entradasTableBody");
    if (body)
      new MutationObserver(() => atualizar()).observe(body, {
        childList: true,
      });
    atualizar();
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
