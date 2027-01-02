(() => {
  "use strict";
  if (window.__ecomIntegracao) return;
  window.__ecomIntegracao = true;
  const ready = () =>
    new Promise((r) =>
      document.readyState === "loading"
        ? document.addEventListener("DOMContentLoaded", r, { once: true })
        : r(),
    );
  const script = (src) =>
    new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = resolve;
      s.onerror = () =>
        reject(Error("Não foi possível carregar a interface E-commerce."));
      document.head.append(s);
    });
  function css() {
    if (document.querySelector("[data-ecp-css]")) return;
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = "/ecommerce/painel.css?v=20261128-ecom1";
    l.dataset.ecpCss = "1";
    document.head.append(l);
  }
  async function boot() {
    await ready();
    const admin = !!document.querySelector("#dashTableBody,#empresasTableBody");
    if (admin) {
      css();
      await script("/ecommerce/ui.js?v=20261128-ecom1");
      await script("/ecommerce/admin.js?v=20261128-ecom1");
      return;
    }
    const resp = await fetch("/api/ecommerce/acesso", {
      credentials: "include",
    });
    if (!resp.ok) return;
    const acesso = await resp.json();
    window.PetHubNavigation?.setCompanyPlan(acesso.plano);
    if (
      acesso.plano === "ecommerce" &&
      !location.pathname.startsWith("/ecommerce/") &&
      location.pathname !== "/configuracoes/pethub-ia.html"
    ) {
      location.replace("/ecommerce/painel.html");
      return;
    }
    if (
      acesso.estado === "nao_contratado" ||
      acesso.plano === "erp" ||
      ["suspenso", "desativado"].includes(acesso.estado)
    )
      return;
    function menu() {
      const m = document.querySelector(".sidebar-nav");
      if (m && !m.querySelector("[data-ecom-menu]")) {
        const a = document.createElement("a");
        a.href = "/ecommerce/painel.html";
        a.className = "nav-item";
        a.dataset.ecomMenu = "1";
        const icon = document.createElement("i");
        icon.className = "fas fa-store";
        const text = document.createElement("span");
        text.textContent = "E-commerce";
        a.append(icon, text);
        m.append(a);
      }
    }
    // O aviso é derivado dos pedidos persistidos; não inicia processo adicional no servidor.
    let stopped = false,
      timer,
      audio,
      soundOn = false,
      checking = false,
      soundId = "classico";
    try {
      soundId =
        localStorage.getItem("pethub-ecom-som:" + acesso.empresa_id) ||
        "classico";
    } catch {}
    const soundNames = [
      "classico",
      "suave",
      "pedido",
      "campainha",
      "cristal",
      "duplo",
      "sino",
      "alegre",
      "premium",
      "moderno",
    ];
    if (!soundNames.includes(soundId)) soundId = "classico";
    async function configureAudio() {
      if (!window.PortalAudio)
        await script(
          "/components/cliente-portal-audio.js?v=20261115-continuidade3",
        );
      audio ??= window.PortalAudio.criar();
      await audio.configure(
        {
          versao: 1,
          url: "/assets/portal-sons/" + soundId + ".wav",
          tipo: "padrao",
          volume: 35,
          intervalo: 30,
        },
        "ecommerce:" + acesso.empresa_id,
      );
    }
    async function checkOrders() {
      clearTimeout(timer);
      if (stopped || document.hidden || checking) return;
      checking = true;
      try {
        const r = await fetch("/api/ecommerce/gestor/alertas", {
          credentials: "include",
          cache: "no-store",
        });
        if ([401, 403].includes(r.status)) {
          stopped = true;
          audio?.dispose();
          return;
        }
        if (!r.ok) return;
        const data = await r.json();
        let box = document.getElementById("ecp-order-alert");
        if (!data.pendentes) {
          box?.remove();
          audio?.setPending(false);
          return;
        }
        if (!box) {
          box = document.createElement("aside");
          box.id = "ecp-order-alert";
          box.className = "ecp-order-alert";
          box.setAttribute("role", "status");
          document.body.append(box);
        }
        box.replaceChildren();
        const title = document.createElement("strong");
        title.textContent =
          data.pendentes + " pedido(s) online aguardando confirmação";
        box.append(title);
        for (const p of data.pedidos) {
          const row = document.createElement("section"),
            name = document.createElement("strong"),
            details = document.createElement("small"),
            a = document.createElement("a"),
            confirm = document.createElement("button");
          name.textContent = p.dados.cliente.nome;
          details.textContent =
            "#" +
            p.id.slice(0, 8) +
            " · " +
            p.itens.length +
            " item(ns) · " +
            Number(p.total).toLocaleString("pt-BR", {
              style: "currency",
              currency: "BRL",
            }) +
            " · " +
            p.dados.modalidade +
            " · " +
            new Date(p.criado).toLocaleTimeString("pt-BR", {
              timeZone: "America/Sao_Paulo",
              hour: "2-digit",
              minute: "2-digit",
            });
          a.href = "/ecommerce/painel.html#pedidos";
          a.textContent = "Visualizar pedido";
          confirm.type = "button";
          confirm.textContent = "Confirmar pedido";
          confirm.onclick = async () => {
            confirm.disabled = true;
            try {
              const r = await fetch(
                "/api/ecommerce/gestor/pedidos/" + encodeURIComponent(p.id),
                {
                  method: "POST",
                  credentials: "include",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ acao: "confirmar" }),
                },
              );
              const result = await r.json();
              if (!r.ok) throw Error(result.erro);
              checking = false;
              await checkOrders();
            } catch (e) {
              details.textContent = e.message;
            } finally {
              confirm.disabled = false;
            }
          };
          row.append(name, details, a, confirm);
          box.append(row);
        }
        const sound = document.createElement("button"),
          select = document.createElement("select");
        select.setAttribute("aria-label", "Som de novos pedidos");
        for (const id of soundNames) {
          const o = document.createElement("option");
          o.value = id;
          o.textContent = id[0].toUpperCase() + id.slice(1);
          select.append(o);
        }
        select.value = soundId;
        select.onchange = async () => {
          soundId = select.value;
          try {
            localStorage.setItem(
              "pethub-ecom-som:" + acesso.empresa_id,
              soundId,
            );
            if (soundOn) {
              await configureAudio();
              audio.setPending(true);
            }
          } catch {}
        };
        sound.type = "button";
        sound.textContent = soundOn ? "Silenciar som" : "Ativar som";
        sound.onclick = async () => {
          try {
            await configureAudio();
            soundOn = !soundOn;
            if (soundOn) {
              await audio.enable();
              audio.setPending(true);
            } else audio.setPending(false);
            sound.textContent = soundOn ? "Silenciar som" : "Ativar som";
          } catch (e) {
            title.textContent = e.message;
          }
        };
        box.append(select, sound);
        if (soundOn) audio?.setPending(true);
      } catch {
      } finally {
        checking = false;
        if (!stopped) timer = setTimeout(checkOrders, 30000);
      }
    }
    css();
    checkOrders();
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        clearTimeout(timer);
        checkOrders();
      }
    });
    window.addEventListener(
      "pagehide",
      () => {
        stopped = true;
        clearTimeout(timer);
        audio?.dispose();
      },
      { once: true },
    );
    menu();
    const observer = new MutationObserver(menu);
    observer.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => observer.disconnect(), 15000);
    const add = document.getElementById("btnAdicionarProduto");
    if (add && !document.getElementById("ecp-catalogo-btn")) {
      const a = document.createElement("a");
      a.id = "ecp-catalogo-btn";
      a.href = "/ecommerce/painel.html#produtos";
      a.className = "btn-action-secondary";
      a.textContent = "Publicar na loja";
      add.after(a);
    }
    if (
      /\/(novo-produto|editar-produto|pagina-produto)\.html$/.test(
        location.pathname,
      )
    ) {
      const id = new URLSearchParams(location.search).get("id");
      let publicacao = null;
      if (id) {
        const r = await fetch(
          "/api/ecommerce/gestor/produtos/" + encodeURIComponent(id),
          { credentials: "include" },
        );
        if (r.ok) publicacao = await r.json();
      }
      const label = document.createElement("label");
      label.style.cssText =
        "display:flex;gap:10px;align-items:center;padding:14px;border:1px solid #dbe4ed;border-radius:10px;margin:15px 0";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.id = "ecom-publicar-produto";
      if (window.modoClonar) {
        publicacao = null;
      }
      input.checked = !!publicacao?.ativo;
      label.append(
        input,
        document.createTextNode("Publicar este item na loja online"),
      );
      const target = document.querySelector(
        "form.cadastro-form,.content-wrapper,.produto-header,.main-content",
      );
      target?.prepend(label);
      if (location.pathname.endsWith("/pagina-produto.html")) {
        input.onchange = async () => {
          try {
            const r = await fetch(
              "/api/ecommerce/gestor/produtos/" + encodeURIComponent(id),
              {
                method: "PUT",
                credentials: "include",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ...publicacao, ativo: input.checked }),
              },
            );
            if (!r.ok) throw Error((await r.json()).erro);
            publicacao = await r.json();
          } catch (e) {
            input.checked = !input.checked;
            alert(e.message);
          }
        };
      }
      window.PetHubEcom = {
        async aposSalvar(produtoId) {
          if (!produtoId || !input.isConnected) return;
          try {
            const r = await fetch(
              "/api/ecommerce/gestor/produtos/" + encodeURIComponent(produtoId),
              {
                method: "PUT",
                credentials: "include",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ...publicacao, ativo: input.checked }),
              },
            );
            if (!r.ok) throw Error((await r.json()).erro);
          } catch (e) {
            alert(
              "O cadastro foi salvo no ERP. A publicação da loja precisa ser revisada: " +
                e.message,
            );
          }
        },
      };
    }
  }
  boot().catch((e) => {
    console.warn("[E-commerce]", e.message);
  });
})();
