(async () => {
  "use strict";
  const U = window.EcomUI,
    { el, button, field, card, actions, dialog, api, table, aviso, dinheiro } =
      U,
    request = (p, o = {}) => api(p, { ...o, admin: true });
  let lojas = [],
    empresas = [],
    busy = false,
    offset = 0,
    overviewRender,
    indicadores;
  const byCNPJ = new Map();
  async function refresh() {
    if (busy) return;
    busy = true;
    try {
      [empresas, indicadores] = await Promise.all([
        request("empresas?offset=" + offset),
        request("indicadores"),
      ]);
      const docs = [
        ...new Set(
          [
            ...document.querySelectorAll(
              "#dashTableBody tr,#empresasTableBody tr",
            ),
          ]
            .map((tr) => (tr.cells[1]?.textContent || "").trim())
            .filter((x) => x.replace(/\D/g, "").length === 14),
        ),
      ].slice(0, 50);
      const visible = docs.length
        ? await request("empresas?cnpjs=" + encodeURIComponent(docs.join(",")))
        : [];
      const incoming = new Map([...empresas, ...visible].map((e) => [e.id, e]));
      for (const e of incoming.values()) {
        const c = String(e.cnpj || "").replace(/\D/g, "");
        if (c.length === 14) {
          const duplicate = [...incoming.values()].filter(
            (x) => String(x.cnpj || "").replace(/\D/g, "") === c,
          );
          byCNPJ.set(c, duplicate.length === 1 ? e : null);
        }
        lojas = lojas.filter((l) => l.empresa_id !== e.id);
        if (e.loja) lojas.push(e.loja);
      }
      while (byCNPJ.size > 1000) byCNPJ.delete(byCNPJ.keys().next().value);
      if (lojas.length > 1000) lojas = lojas.slice(-1000);
      document.querySelectorAll(".ecp-admin-cell").forEach((c) => c.remove());
      paint();
      overviewRender?.();
    } finally {
      busy = false;
    }
  }
  async function manage(e, loja) {
    const { root, d } = dialog("PetHub E-commerce · " + e.nome),
      b = {
        slug: loja?.slug || "",
        estado: loja?.estado || "configurando",
        plano: loja?.plano || "erp_ecommerce",
        modelo: loja?.modelo || "loja",
      };
    root.append(
      el(
        "p",
        "A contratação libera a gestão. O site só fica público depois que a aparência e as políticas forem publicadas. A escolha do modelo é exclusiva do Admin.",
      ),
    );
    field(root, "Endereço curto da loja", b.slug, (v) => (b.slug = v), {
      help: "Exemplo: familia-pet. Precisa ser único.",
    });
    field(root, "Modelo", b.modelo, (v) => (b.modelo = v), {
      options: [
        ["loja", "Loja com catálogo e carrinho"],
        ["institucional", "Site institucional e serviços"],
      ],
    });
    field(root, "Contrato", b.plano, (v) => (b.plano = v), {
      options: [
        ["erp", "Somente ERP"],
        ["ecommerce", "Somente E-commerce"],
        ["erp_ecommerce", "ERP e E-commerce"],
      ],
    });
    field(root, "Liberação comercial", b.estado, (v) => (b.estado = v), {
      options: [
        ["configurando", "Em configuração"],
        ["publicado", "Publicado (exige aparência publicada)"],
        ["suspenso", "Suspenso"],
        ["desativado", "Desativado"],
      ],
    });
    actions(
      root,
      button(
        "Salvar contrato",
        async () => {
          await request("lojas/" + e.id, { body: b });
          d.close();
          await refresh();
        },
        true,
      ),
    );
    if (loja) {
      actions(
        root,
        button("Configurar identidade e conteúdo", async () => {
          const current = await request("lojas/" + e.id + "/config"),
            { root: box, d: editor } = dialog("Identidade da loja · " + e.nome);
          let cfg = structuredClone(current.loja.rascunho);
          for (const [k, l, type] of [
            ["nome", "Nome da loja"],
            ["slogan", "Frase da marca"],
            ["titulo", "Título principal"],
            ["descricao", "Descrição", "textarea"],
            ["sobre", "Sobre a empresa", "textarea"],
            ["whatsapp", "WhatsApp"],
            ["email", "E-mail"],
            ["endereco", "Endereço"],
            ["horarios", "Horários"],
            ["primaria", "Cor principal", "color"],
            ["secundaria", "Cor escura", "color"],
            ["politicas", "Políticas de atendimento", "textarea"],
            ["privacidade", "Privacidade", "textarea"],
          ])
            field(box, l, cfg[k], (v) => (cfg[k] = v), { type });
          for (const [k, label] of [
            ["logo", "Logotipo inicial"],
            ["favicon", "Favicon"],
          ]) {
            const input = el("input", null, {
              type: "file",
              accept: "image/jpeg,image/png,image/webp",
            });
            const img = el("img", null, {
              src: cfg[k] || "",
              alt: label,
              style: "max-width:100px;max-height:80px;object-fit:contain",
            });
            img.hidden = !cfg[k];
            box.append(el("label", label), input, img);
            input.onchange = async () => {
              if (!input.files[0]) return;
              input.disabled = true;
              try {
                const form = new FormData();
                form.append("imagem", input.files[0]);
                const r = await request("lojas/" + e.id + "/midia", {
                  form,
                  method: "POST",
                });
                cfg[k] = r.url;
                img.src = r.url;
                img.hidden = false;
              } catch (err) {
                aviso(err.message);
              } finally {
                input.disabled = false;
              }
            };
          }
          const salvar = async () => {
            const result = await request("lojas/" + e.id + "/config", {
              method: "PUT",
              body: { versao: current.loja.versao, dados: cfg },
            });
            current.loja = result;
            aviso("Rascunho salvo.");
          };
          actions(
            box,
            button("Salvar rascunho", salvar, true),
            button(
              "Publicar configuração",
              async () => {
                await salvar();
                await request("lojas/" + e.id + "/publicar", { body: {} });
                editor.close();
                d.close();
                await refresh();
              },
              true,
            ),
          );
        }),
      );
      const s = await request("lojas/" + e.id + "/resumo");
      table(
        root,
        ["Indicador", "Resultado"],
        Object.entries(s).map(([k, v]) => [
          k,
          ["recebido", "confirmado"].includes(k) ? dinheiro(v) : v,
        ]),
      );
      root.append(
        el("a", "Abrir site", {
          href: "/loja/" + loja.slug,
          target: "_blank",
          rel: "noopener",
          class: "ecp-button",
        }),
      );
      actions(
        root,
        button(
          loja.estado === "suspenso"
            ? "Retomar configuração"
            : "Suspender site",
          async () => {
            await request("lojas/" + e.id, {
              body: {
                ...b,
                estado:
                  loja.estado === "suspenso" ? "configurando" : "suspenso",
              },
            });
            d.close();
            refresh();
          },
        ),
      );
      actions(
        root,
        button("Copiar link", async () => {
          await navigator.clipboard.writeText(
            location.origin + "/loja/" + loja.slug,
          );
          aviso("Link copiado.");
        }),
        button("Gerenciar domínio", async () => {
          const { root: box } = dialog("Domínios · " + e.nome);
          let host = "",
            principal = true;
          field(box, "Domínio", host, (v) => (host = v));
          field(box, "Principal", principal, (v) => (principal = v), {
            type: "checkbox",
          });
          const list = el("div");
          box.append(list);
          async function atualizar() {
            const ds = await request("lojas/" + e.id + "/dominios");
            list.replaceChildren();
            for (const dom of ds) {
              const r = card(list, dom.host);
              r.append(
                el(
                  "p",
                  dom.ativo === false
                    ? "Desvinculado"
                    : dom.verificado
                      ? "Verificado / HTTPS ativo"
                      : "Aguardando DNS e HTTPS",
                ),
              );
              if (dom.ativo !== false) {
                r.append(
                  el(
                    "p",
                    "TXT: _pethub." + dom.host + " = pethub=" + dom.desafio,
                  ),
                );
                actions(
                  r,
                  button("Verificar", async () => {
                    await request(
                      "lojas/" + e.id + "/dominios/" + dom.id + "/verificar",
                      { body: {} },
                    );
                    await atualizar();
                  }),
                );
              }
            }
          }
          actions(
            box,
            button(
              "Vincular domínio",
              async () => {
                await request("lojas/" + e.id + "/dominios", {
                  body: { host, principal },
                });
                await atualizar();
              },
              true,
            ),
          );
          await atualizar();
        }),
      );
      const ev = await request("lojas/" + e.id + "/eventos");
      table(
        root,
        ["Quando", "Ação", "Responsável"],
        ev.map((x) => [
          new Date(x.createdAt).toLocaleString("pt-BR"),
          x.acao,
          x.ator,
        ]),
      );
    }
  }
  function paint() {
    for (const id of ["dashTableBody", "empresasTableBody"]) {
      const body = document.getElementById(id);
      if (!body) continue;
      const head = body.closest("table")?.querySelector("thead tr");
      if (!head) continue;
      let th = head.querySelector("[data-ecom-column]");
      if (!th) {
        th = el("th", "E-commerce", { "data-ecom-column": "1" });
        head.append(th);
      }
      for (const tr of body.querySelectorAll("tr")) {
        if (tr.cells.length === 1 && tr.cells[0].colSpan > 1) {
          tr.cells[0].colSpan = head.children.length;
          continue;
        }
        let cell = tr.querySelector(".ecp-admin-cell");
        if (cell) continue;
        cell = el("td", null, { class: "ecp-admin-cell ecp-root" });
        cell.onclick = (e) => e.stopPropagation();
        const cnpj = (tr.cells[1]?.textContent || "").replace(/\D/g, ""),
          e = byCNPJ.get(cnpj);
        if (!e) {
          cell.append(el("small", "Vínculo por CNPJ pendente"));
        } else {
          const l = lojas.find((x) => x.empresa_id === e.id);
          cell.append(
            el(
              "small",
              l
                ? l.estado +
                    " · " +
                    (l.modelo === "loja" ? "Loja" : "Institucional")
                : "Não contratado",
            ),
            button(l ? "Gerenciar" : "Ativar", () => manage(e, l)),
          );
        }
        tr.append(cell);
      }
    }
  }
  const nav = document.querySelector(".tabs-nav"),
    wrapper = document.querySelector(".main-wrapper");
  if (nav && wrapper) {
    const b = el("button", "PetHub E-commerce", {
        class: "tab-btn",
        "data-tab": "ecommerce",
      }),
      section = el("section", null, {
        class: "tab-content",
        id: "tab-ecommerce",
      }),
      root = el("main", null, { class: "ecp-root" });
    section.append(root);
    wrapper.append(section);
    nav.append(b);
    b.onclick = async () => {
      document
        .querySelectorAll(".tab-btn,.tab-content")
        .forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      section.classList.add("active");
      await overview(root);
    };
    nav.addEventListener("click", (e) => {
      if (e.target.closest(".tab-btn") !== b) {
        b.classList.remove("active");
        section.classList.remove("active");
      }
    });
    async function overview(root) {
      overviewRender = () => drawOverview(root);
      await refresh();
    }
    function drawOverview(root) {
      root.replaceChildren(el("h2", "Gestão PetHub E-commerce"));
      if (indicadores) {
        const k = card(root, "Indicadores da plataforma");
        table(
          k,
          ["Indicador", "Resultado"],
          [
            ["Lojas cadastradas", indicadores.total],
            ["Publicadas", indicadores.publicadas],
            ["Em configuração", indicadores.configurando],
            ["Suspensas", indicadores.suspensas],
            ["Pedidos reais", indicadores.pedidos],
            ["Receita de pedidos pagos", dinheiro(indicadores.volume)],
            [
              "Receita separada de assinaturas",
              "Não disponível na estrutura financeira atual",
            ],
          ],
        );
      }
      const c = card(root, "Lojas da plataforma");
      table(
        c,
        ["Empresa", "Estado", "Modelo", "Endereço", "Ação"],
        empresas.map((e) => {
          const l = lojas.find((x) => x.empresa_id === e.id);
          return [
            e.nome,
            l?.estado || "Não contratado",
            l?.modelo || "—",
            l ? "/loja/" + l.slug : "—",
            button(l ? "Gerenciar" : "Ativar", () => manage(e, l)),
          ];
        }),
      );
      const previous = button("Página anterior", () => {
          offset = Math.max(0, offset - 100);
          return overview(root);
        }),
        next = button("Próxima página", () => {
          offset += 100;
          return overview(root);
        });
      previous.disabled = offset === 0;
      next.disabled = empresas.length < 100;
      actions(
        c,
        previous,
        next,
        button("Atualizar", () => overview(root)),
      );
    }
  }
  for (const id of ["dashTableBody", "empresasTableBody"]) {
    const body = document.getElementById(id);
    if (body)
      new MutationObserver(() => {
        if (!busy) paint();
      }).observe(body, { childList: true });
  }
  paint();
  try {
    await refresh();
  } catch (e) {
    for (const c of document.querySelectorAll(".ecp-admin-cell"))
      c.textContent = "E-commerce indisponível. " + e.message;
    aviso("E-commerce indisponível: " + e.message);
  }
  window.PetHubEcomAdmin = { refresh, manage };
})();
