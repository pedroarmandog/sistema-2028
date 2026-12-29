(() => {
  "use strict";
  const base = (window.VPS_URL || location.origin) + "/api/admin/sales-ai",
    main = document.getElementById("sa-main"),
    nav = document.getElementById("sa-nav");
  const tabs = [
    "Visão geral",
    "Conversas",
    "Leads",
    "Funil de vendas",
    "Campanhas",
    "Automação de follow-ups",
    "Biblioteca de mensagens e mídias",
    "Inteligência artificial",
    "Relatórios",
    "Configurações",
    "Conexão WhatsApp",
  ];
  const nomes = [
    "Novo lead",
    "Primeiro contato",
    "Aguardando resposta",
    "Em follow-up",
    "Interessado",
    "Em negociação",
    "Demonstração agendada",
    "Em teste gratuito",
    "Aguardando pagamento",
    "Convertido",
    "Sem interesse",
    "Perdido",
  ];
  let estado,
    tab = 0,
    poll,
    urls = [],
    campaignFeedback = null;
  function E(tag, text, attrs = {}) {
    const n = document.createElement(tag);
    if (text !== null && text !== undefined) n.textContent = text;
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "class") n.className = v;
      else n.setAttribute(k, v);
    }
    return n;
  }
  function toast(text) {
    const n = window.document?.getElementById("sa-status");
    if (!n) return;
    n.textContent = text;
    setTimeout(() => {
      if (n.textContent === text) n.textContent = "";
    }, 7000);
  }
  function B(text, fn, cls = "") {
    const b = E("button", text, { type: "button", class: cls });
    b.onclick = async () => {
      b.disabled = true;
      try {
        await fn();
      } catch (e) {
        toast(e.message);
      } finally {
        b.disabled = false;
      }
    };
    return b;
  }
  async function api(path = "", opts = {}) {
    const match = document.cookie
        .split(";")
        .map((x) => x.trim())
        .find((x) => x.startsWith("admin_token=")),
      token = match ? decodeURIComponent(match.slice(12)) : "";
    const { timeoutMs, ...fetchOptions } = opts;
    const controller = timeoutMs ? new AbortController() : null;
    const timeout = controller
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;
    let r;
    try {
      r = await fetch(base + "/" + path, {
        ...fetchOptions,
        ...(controller ? { signal: controller.signal } : {}),
        credentials: "include",
        headers: {
          Authorization: "Bearer " + token,
          ...(opts.body instanceof FormData
            ? {}
            : { "Content-Type": "application/json" }),
          ...opts.headers,
        },
        body:
          opts.body instanceof FormData
            ? opts.body
            : opts.body === undefined
              ? undefined
              : JSON.stringify(opts.body),
      });
    } catch (error) {
      if (controller?.signal.aborted)
        throw Error(
          "O servidor demorou para responder. Confira a conexão e tente novamente; o estado será consultado abaixo.",
        );
      throw error;
    } finally {
      clearTimeout(timeout);
    }
    if (r.status === 401) {
      location.href = "/painel-admin/admin-login.html";
      throw Error("Faça login no painel administrativo.");
    }
    const v = (r.headers.get("content-type") || "").includes("json")
      ? await r.json()
      : await r.blob();
    if (!r.ok)
      throw Error(v.erro || v.error || "Não foi possível carregar o módulo.");
    return v;
  }
  const req = (path, body, method = "POST") => api(path, { method, body });
  function card(title) {
    const n = E("section", null, { class: "card" });
    if (title) n.append(E("h2", title));
    return n;
  }
  function field(
    label,
    value,
    onchange,
    { type = "text", options, placeholder, required = false } = {},
  ) {
    const l = E("label", null, { class: "field" });
    l.append(E("span", label));
    let el;
    if (options) {
      el = E("select");
      for (const [v, t] of options) el.append(E("option", t, { value: v }));
    } else
      el = E(
        type === "textarea" ? "textarea" : "input",
        null,
        type === "textarea" ? {} : { type },
      );
    el.value = value ?? "";
    if (placeholder) el.placeholder = placeholder;
    if (required) el.required = true;
    el.addEventListener(options ? "change" : "input", () => onchange(el.value));
    l.append(el);
    return l;
  }
  function check(label, value, fn) {
    const l = E("label", null, { class: "check" }),
      i = E("input", null, { type: "checkbox" });
    i.checked = !!value;
    i.onchange = () => fn(i.checked);
    l.append(i, document.createTextNode(label));
    return l;
  }
  function grid(...els) {
    const n = E("div", null, { class: "grid" });
    n.append(...els);
    return n;
  }
  function bar(...els) {
    const n = E("div", null, { class: "toolbar" });
    n.append(...els);
    return n;
  }
  function notice(text) {
    return E("p", text, { class: "notice" });
  }
  function fmt(d) {
    return d
      ? new Date(d).toLocaleString("pt-BR", {
          timeZone: "America/Sao_Paulo",
          dateStyle: "short",
          timeStyle: "short",
        })
      : "—";
  }
  function table(head, rows) {
    const wrap = E("div", null, { class: "table-wrap" }),
      tb = E("table"),
      tr = E("tr");
    for (const h of head) tr.append(E("th", h));
    const thead = E("thead");
    thead.append(tr);
    tb.append(thead);
    const body = E("tbody");
    if (!rows.length) {
      const td = E("td", "Nenhum registro encontrado.", {
          colspan: head.length,
          class: "empty",
        }),
        r = E("tr");
      r.append(td);
      body.append(r);
    }
    for (const row of rows) {
      const r = E("tr");
      for (const v of row) {
        const td = E("td");
        td.append(
          v instanceof Node ? v : document.createTextNode(String(v ?? "—")),
        );
        r.append(td);
      }
      body.append(r);
    }
    tb.append(body);
    wrap.append(tb);
    return wrap;
  }
  function dialog(title) {
    const d = E("dialog", null, { class: "sa-dialog" }),
      h = E("h2", title, { id: "sa-dialog-title-" + Date.now() }),
      header = E("div", null, { class: "dialog-title" });
    d.setAttribute("aria-labelledby", h.id);
    header.append(
      h,
      B("Fechar", () => d.close()),
    );
    d.append(header);
    d.addEventListener("close", () => d.remove());
    document.body.append(d);
    d.showModal();
    return d;
  }
  function form(d, save, content) {
    const f = E("form", null, { class: "sa-form" }),
      err = E("p", null, { class: "notice error", role: "alert", hidden: "" }),
      buttons = E("div", null, { class: "actions" }),
      submit = E("button", "Salvar", { type: "submit", class: "primary" });
    buttons.append(submit);
    f.append(content, err, buttons);
    f.onsubmit = async (e) => {
      e.preventDefault();
      submit.disabled = true;
      err.hidden = true;
      try {
        if (f.querySelector('[data-sa-uploading="1"]'))
          throw Error("Aguarde o envio da imagem terminar antes de salvar.");
        f.dataset.saSaving = "1";
        await save();
      } catch (x) {
        err.hidden = false;
        err.textContent = x.message;
      } finally {
        delete f.dataset.saSaving;
        submit.disabled = !!f.querySelector('[data-sa-uploading="1"]');
      }
    };
    d.append(f);
    return f;
  }
  function days(obj, key = "dias") {
    const wrap = E("div", null, { class: "days" });
    ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].forEach((n, i) =>
      wrap.append(
        check(n, (obj[key] || []).includes(i), (yes) => {
          obj[key] = yes
            ? [...new Set([...(obj[key] || []), i])]
            : (obj[key] || []).filter((x) => x !== i);
        }),
      ),
    );
    return wrap;
  }
  function heading(title, desc) {
    main.append(E("h1", title));
    if (desc) main.append(E("p", desc, { class: "muted" }));
  }
  async function show(index) {
    clearInterval(poll);
    for (const url of urls) URL.revokeObjectURL(url);
    urls = [];
    tab = index;
    nav.querySelectorAll("button").forEach((b, i) => {
      if (i === tab) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
    main.replaceChildren(E("p", "Carregando…"));
    try {
      estado = await api("estado");
      main.replaceChildren();
      await [
        overview,
        conversations,
        leads,
        funnel,
        campaigns,
        automation,
        library,
        ai,
        reports,
        settings,
        connection,
      ][index]();
    } catch (e) {
      main.replaceChildren(
        E("h1", "PetHub Sales AI"),
        notice(e.message),
        B("Tentar novamente", () => show(index)),
      );
    }
  }
  async function overview() {
    heading(
      "Visão geral",
      "Dados reais da operação comercial, separados das empresas clientes.",
    );
    const s = await api("resumo");
    main.append(
      notice(
        s.pausaGeral
          ? "Pausa geral ativa. Nenhuma mensagem será enviada."
          : "Envios ativos conforme consentimento, campanhas e horários configurados.",
      ),
    );
    const metrics = [
      ["Leads", s.totalLeads],
      ["Contatados hoje", s.contatadosHoje],
      ["Follow-ups pendentes", s.followupsProgramados],
      ["Aceitos pelo WhatsApp", s.followupsEnviados],
      ["Aguardando confirmação do WhatsApp", s.aguardandoConfirmacao || 0],
      ["Falhas de envio", s.falhasEnvio || 0],
      ["Responderam", s.responderam],
      ["Taxa de resposta", s.taxaResposta + "%"],
      ["Aguardando humano", s.aguardandoHumano],
      ["Atendidos por IA", s.conversasIA],
      ["Interessados", s.interessados],
      ["Demonstrações", s.demonstracoes],
      ["Em teste", s.testes],
      ["Convertidos", s.convertidos],
      ["Conversão", s.taxaConversao + "%"],
      ["Entregues (confirmação recebida)", s.entregues],
    ];
    main.append(
      grid(
        ...metrics.map(([name, val]) => {
          const c = card();
          c.classList.add("metric");
          c.append(E("small", name), E("strong", val));
          return c;
        }),
      ),
      bar(
        B("Atualizar", () => show(0)),
        B(
          s.pausaGeral ? "Liberar pausa geral" : "Pausar tudo",
          async () => {
            if (!confirm("Confirmar alteração da pausa geral comercial?"))
              return;
            await req(
              "configuracoes",
              { ...estado.config, pausaGeral: !s.pausaGeral },
              "PUT",
            );
            await show(0);
          },
          s.pausaGeral ? "primary" : "danger",
        ),
      ),
      E("h2", "Próximas atividades"),
      table(
        ["Lead", "Data", "Estado"],
        s.proximos.map((x) => [x.leadId, fmt(x.devido), x.estado]),
      ),
    );
  }
  function disponivelParaCampanha(l) {
    return (
      ["autorizado", "pendente"].includes(l.autorizacao) &&
      !l.pessoal &&
      !l.pausado &&
      ![
        "convertido",
        "sem_interesse",
        ...(estado.config.pararPerdidos !== false ? ["perdido"] : []),
      ].includes(l.etapa)
    );
  }
  function disponibilidadeLead(l) {
    if (l.autorizacao === "descadastrado") return "Descadastrado";
    if (l.pessoal) return "Contato pessoal";
    if (l.pausado) return "Pausado";
    return disponivelParaCampanha(l) ? "Disponível" : "Indisponível";
  }
  async function leadEdit(old) {
    const d = dialog(old ? "Editar lead" : "Novo lead"),
      b = {
        nome: "",
        empresa: "",
        telefone: "",
        etapa: "novo",
        autorizacao: "autorizado",
        modo: "manual",
        pausado: false,
        pessoal: false,
        ...old,
      },
      body = E("div");
    body.append(
      notice(
        "Novos leads e contatos importados já ficam disponíveis para campanhas, sem autorização individual. Os disparos começam somente quando você iniciar a campanha. Descadastros e pausas manuais são preservados.",
      ),
    );
    body.append(
      grid(
        ...[
          ["Responsável", "nome"],
          ["Pet shop", "empresa"],
          ["Telefone com DDD", "telefone"],
          ["Cidade", "cidade"],
          ["Estado", "estado"],
          ["Segmento", "segmento"],
          ["Origem", "origem"],
          ["Nível de interesse", "interesse"],
        ].map(([name, key]) => field(name, b[key], (v) => (b[key] = v))),
      ),
      grid(
        field("Etapa", b.etapa, (v) => (b.etapa = v), {
          options: estado.etapas.map((v, i) => [v, nomes[i]]),
        }),
        field("Modo de atendimento", b.modo, (v) => (b.modo = v), {
          options: [
            ["manual", "Manual"],
            ["copiloto", "Copiloto: revisar sugestões"],
            ["automatico", "IA automática"],
          ],
        }),
      ),
      field(
        "Registro de contato (opcional)",
        b.evidencia,
        (v) => (b.evidencia = v),
      ),
      field(
        "Etiquetas, separadas por vírgula",
        Array.isArray(b.etiquetas) ? b.etiquetas.join(", ") : "",
        (v) => (b.etiquetas = v),
      ),
      field("Histórico comercial", b.historico, (v) => (b.historico = v), {
        type: "textarea",
      }),
      field("Observações", b.observacoes, (v) => (b.observacoes = v), {
        type: "textarea",
      }),
      grid(
        field(
          "Último contato (ISO ou data)",
          b.ultimoContato || "",
          (v) => (b.ultimoContato = v),
        ),
        field(
          "Próximo follow-up (anotação)",
          b.proximoFollowup || "",
          (v) => (b.proximoFollowup = v),
        ),
      ),
      bar(
        check(
          "Pausar automações deste lead",
          b.pausado,
          (v) => (b.pausado = v),
        ),
        check(
          "Contato pessoal: excluir de automações",
          b.pessoal,
          (v) => (b.pessoal = v),
        ),
      ),
    );
    const descadastro = check(
      "Não enviar mensagens para este contato (descadastrado)",
      b.autorizacao === "descadastrado",
      (yes) => (b.autorizacao = yes ? "descadastrado" : "autorizado"),
    );
    // Retirar um descadastro existente continua exigindo a ação específica abaixo.
    descadastro.querySelector("input").disabled =
      old?.autorizacao === "descadastrado";
    body.append(descadastro);
    if (old?.autorizacao === "descadastrado")
      body.append(
        B("Registrar nova autorização expressa", async () => {
          const evidencia = prompt(
            "Registre a evidência da nova autorização expressa:",
          );
          if (!evidencia) return;
          await req("leads/" + old.id + "/autorizar-novamente", {
            confirmar: true,
            evidencia,
          });
          d.close();
          await show(tab);
        }),
      );
    form(
      d,
      async () => {
        await req(old ? "leads/" + old.id : "leads", b, old ? "PUT" : "POST");
        d.close();
        await show(tab);
      },
      body,
    );
  }
  async function leads() {
    heading("Leads", "Cadastro e importação não enviam mensagens.");
    const search = E("input", null, {
        type: "search",
        placeholder: "Nome, telefone ou estabelecimento",
        "aria-label": "Buscar leads",
      }),
      results = E("div");
    let offset = 0;
    const load = async () => {
      const data = await api(
        "leads?limite=100&offset=" +
          offset +
          "&busca=" +
          encodeURIComponent(search.value),
      );
      results.replaceChildren(
        table(
          [
            "Responsável / Empresa",
            "Telefone",
            "Etapa",
            "Disponibilidade",
            "Atendimento",
            "Ações",
          ],
          data.rows.map((l) => [
            l.nome + " / " + l.empresa,
            l.telefone,
            nomes[estado.etapas.indexOf(l.etapa)],
            disponibilidadeLead(l),
            l.pausado ? "Pausado" : l.modo,
            bar(
              B("Editar", () => leadEdit(l)),
              B("Assumir", async () => {
                await req("leads/" + l.id + "/assumir", {});
                await load();
              }),
              B(
                "Excluir",
                async () => {
                  if (
                    confirm(
                      "Excluir dados deste lead? O bloqueio de descadastro será preservado.",
                    )
                  ) {
                    await api("leads/" + l.id, { method: "DELETE" });
                    await load();
                  }
                },
                "danger",
              ),
            ),
          ]),
        ),
      );
      results.append(
        bar(
          E(
            "small",
            `${offset + 1}–${Math.min(offset + 100, data.count)} de ${data.count}`,
          ),
          B("Anterior", async () => {
            offset = Math.max(0, offset - 100);
            await load();
          }),
          B("Próxima", async () => {
            if (offset + 100 < data.count) offset += 100;
            await load();
          }),
        ),
      );
    };
    main.append(
      bar(
        search,
        B("Pesquisar", async () => {
          offset = 0;
          await load();
        }),
        B("Novo lead", () => leadEdit(), "primary"),
        B("Importar CSV / XLSX", importWizard),
      ),
      results,
    );
    await load();
  }
  async function importWizard() {
    const d = dialog("Importar leads"),
      area = E("div"),
      file = E("input", null, {
        type: "file",
        accept: ".csv,.xlsx",
        "aria-label": "Planilha de leads",
      });
    d.append(
      notice(
        "Até 500 linhas e 2 MB. Contatos normais já ficam disponíveis para campanhas, sem autorização individual. Escolha as colunas e revise erros e duplicidades. A importação não dispara mensagens.",
      ),
      file,
      area,
    );
    file.onchange = async () => {
      try {
        const fd = new FormData();
        fd.append("arquivo", file.files[0]);
        const data = await api("importacao/arquivo", {
            method: "POST",
            body: fd,
          }),
          mapa = {},
          opts = [[-1, "Não importar"], ...data.colunas.map((v, i) => [i, v])];
        area.replaceChildren();
        const inputs = grid(
            ...data.campos.map((k) => {
              const idx = data.colunas.findIndex(
                (h) => h.toLowerCase() === k.toLowerCase(),
              );
              if (idx >= 0) mapa[k] = idx;
              return field(k, idx, (v) => (mapa[k] = Number(v)), {
                options: opts,
              });
            }),
          ),
          preview = E("div");
        let atualizar = false,
          conferido = false;
        area.append(
          inputs,
          check(
            "Atualizar registros existentes (descadastros serão preservados)",
            false,
            (v) => {
              atualizar = v;
              conferido = false;
            },
          ),
          bar(
            B("Conferir importação", async () => {
              const rows = await req("importacao/previa", {
                linhas: data.linhas,
                mapa,
              });
              preview.replaceChildren(
                table(
                  ["Linha", "Nome", "Telefone", "Situação"],
                  rows.map((r) => [
                    r.linha,
                    r.dados?.nome || "",
                    r.dados?.telefone || "",
                    r.erro ||
                      (r.duplicadoArquivo
                        ? "Duplicado no arquivo"
                        : r.existente
                          ? "Já cadastrado"
                          : "Novo"),
                  ]),
                ),
              );
              conferido = true;
            }),
            B(
              "Confirmar importação",
              async () => {
                if (!conferido)
                  throw Error("Confira a prévia antes de importar.");
                if (
                  !confirm(
                    "Confirmar somente a importação dos registros válidos? Nenhum envio será iniciado.",
                  )
                )
                  return;
                const out = await req("importacao/confirmar", {
                  linhas: data.linhas,
                  mapa,
                  atualizar,
                  confirmar: true,
                });
                toast(
                  out.filter((x) => x.gravado).length + " leads importados.",
                );
                preview.replaceChildren(
                  table(
                    ["Linha", "Resultado"],
                    out.map((r) => [
                      r.linha,
                      r.gravado ? "Salvo" : r.erro || "Ignorado",
                    ]),
                  ),
                );
                conferido = false;
              },
              "primary",
            ),
          ),
          preview,
        );
        inputs.addEventListener("change", () => {
          conferido = false;
        });
      } catch (e) {
        toast(e.message);
      }
    };
  }
  async function funnel() {
    heading(
      "Funil de vendas",
      "Arraste um card ou use o seletor para alterar a etapa. Alterações manuais interrompem a sequência em curso.",
    );
    const { rows } = await api("leads?limite=500"),
      board = E("div", null, { class: "kanban" });
    for (const [i, stage] of estado.etapas.entries()) {
      const col = E("section", null, { class: "column" });
      col.append(E("h2", nomes[i]));
      col.ondragover = (e) => e.preventDefault();
      col.ondrop = async (e) => {
        e.preventDefault();
        const id = e.dataTransfer.getData("text/plain"),
          l = rows.find((x) => x.id === id);
        if (l) {
          try {
            await req("leads/" + id, { etapa: stage }, "PUT");
            await show(3);
          } catch (x) {
            toast(x.message);
          }
        }
      };
      for (const l of rows.filter((x) => x.etapa === stage)) {
        const n = card();
        n.draggable = true;
        n.ondragstart = (e) => e.dataTransfer.setData("text/plain", l.id);
        n.append(
          E("strong", l.nome || l.telefone),
          E("small", l.empresa),
          field(
            "Mover para",
            stage,
            async (v) => {
              try {
                await req("leads/" + l.id, { etapa: v }, "PUT");
                await show(3);
              } catch (e) {
                toast(e.message);
              }
            },
            { options: estado.etapas.map((v, i) => [v, nomes[i]]) },
          ),
          B("Editar", () => leadEdit(l)),
        );
        col.append(n);
      }
      board.append(col);
    }
    main.append(
      board,
      E(
        "small",
        "Exibindo até 500 leads. Use a busca em Leads para os demais.",
      ),
    );
  }
  async function contentEditor(conteudos, media, templates) {
    const wrap = E("div");
    let cleanup = [];
    const dispose = () => {
      for (const fn of cleanup) fn();
      cleanup = [];
    };
    [...document.querySelectorAll("dialog[open]")]
      .at(-1)
      ?.addEventListener("close", dispose, { once: true });
    function render() {
      dispose();
      wrap.replaceChildren();
      conteudos.forEach((c, i) => {
        const n = E("div", null, { class: "content" });
        const file = E("input", null, {
          type: "file",
          accept: "image/jpeg,image/png,image/webp",
          hidden: "",
          "aria-label": "Imagem do computador para o conteúdo " + (i + 1),
          "data-sa-image-file": "",
        });
        const preview = E("div", null, {
          class: "media-preview",
          "data-sa-content-preview": "",
        });
        const feedback = E("p", null, {
          class: "muted",
          role: "status",
          "aria-live": "polite",
          "data-sa-upload-feedback": "",
        });
        let disposed = false,
          previewVersion = 0,
          previewUrl;
        const clearPreview = () => {
          if (previewUrl) {
            URL.revokeObjectURL(previewUrl);
            urls = urls.filter((url) => url !== previewUrl);
            previewUrl = null;
          }
          preview.replaceChildren();
        };
        cleanup.push(() => {
          disposed = true;
          previewVersion++;
          clearPreview();
        });
        const showSelected = async () => {
          const version = ++previewVersion;
          clearPreview();
          if (!c.mediaId) return;
          try {
            const url = await previewMedia(c.mediaId, preview, {
              current: () => !disposed && version === previewVersion,
            });
            if (!disposed && version === previewVersion) previewUrl = url;
          } catch (error) {
            if (disposed || version !== previewVersion) return;
            feedback.className = "notice error";
            feedback.textContent =
              "Anexo selecionado. Não foi possível carregar a prévia: " +
              error.message;
          }
        };
        const libraryField = field(
          "Mídia da biblioteca",
          c.mediaId || "",
          (v) => {
            c.mediaId = v || null;
            feedback.textContent = v
              ? "Mídia da biblioteca selecionada."
              : "Sem anexo.";
            feedback.className = "muted";
            void showSelected();
          },
          { options: [] },
        );
        const librarySelect = libraryField.querySelector("select");
        const updateLibrary = () => {
          librarySelect.replaceChildren(
            E("option", "Sem mídia", { value: "" }),
            ...media.map((m) =>
              E("option", m.nome + " (" + m.tipo + ")", { value: m.id }),
            ),
          );
          if (c.mediaId && !media.some((m) => m.id === c.mediaId))
            librarySelect.append(
              E("option", "Anexo já vinculado", { value: c.mediaId }),
            );
          librarySelect.value = c.mediaId || "";
        };
        updateLibrary();
        librarySelect.addEventListener("focus", updateLibrary);
        const chooseImage = B("Escolher imagem do computador", () => {
          if (!n.closest("form")?.dataset.saSaving) file.click();
        });
        const removeAttachment = B("Remover anexo", () => {
          c.mediaId = null;
          c.voz = false;
          const voice = n.querySelector('input[type="checkbox"]');
          if (voice) voice.checked = false;
          updateLibrary();
          void showSelected();
          feedback.className = "muted";
          feedback.textContent = "Anexo removido deste conteúdo.";
        });
        const updateSubmit = () => {
          const f = n.closest("form");
          const submit = f?.querySelector('button[type="submit"]');
          if (submit)
            submit.disabled =
              f.dataset.saSaving === "1" ||
              !!f.querySelector('[data-sa-uploading="1"]');
        };
        file.onchange = async () => {
          const image = file.files[0];
          if (!image) return;
          const maxMB = Math.min(8, Number(estado.config.maxArquivoMB) || 8);
          let lockedControls = [];
          try {
            if (
              (image.type &&
                !["image/jpeg", "image/png", "image/webp"].includes(
                  image.type,
                )) ||
              (!image.type && !/\.(jpe?g|png|webp)$/i.test(image.name))
            )
              throw Error("Escolha uma imagem JPG, PNG ou WebP.");
            if (!image.size || image.size > maxMB * 1048576)
              throw Error("Escolha uma imagem de até " + maxMB + " MB.");
            n.dataset.saUploading = "1";
            chooseImage.disabled =
              removeAttachment.disabled =
              librarySelect.disabled =
              file.disabled =
                true;
            // Evita reconstruir as etapas e perder o vínculo do arquivo durante o upload.
            lockedControls = [
              ...(n.closest("form")?.querySelectorAll("button,input,select") ||
                []),
            ].filter((control) => !control.disabled);
            for (const control of lockedControls) control.disabled = true;
            updateSubmit();
            feedback.className = "muted";
            feedback.textContent = "Enviando imagem…";
            const data = new FormData();
            data.append("arquivo", image);
            data.append("categoria", "Campanhas");
            const row = await api("midias", { method: "POST", body: data });
            if (!media.some((m) => m.id === row.id)) media.unshift(row);
            if (disposed) return;
            c.mediaId = row.id;
            c.voz = false;
            const voice = n.querySelector('input[type="checkbox"]');
            if (voice) voice.checked = false;
            updateLibrary();
            feedback.className = "muted";
            feedback.textContent =
              "Imagem anexada: " +
              row.nome +
              ". Salve para manter no conteúdo.";
            void showSelected();
          } catch (error) {
            if (!disposed) {
              feedback.className = "notice error";
              feedback.textContent = error.message;
            }
          } finally {
            delete n.dataset.saUploading;
            for (const control of lockedControls) control.disabled = false;
            chooseImage.disabled =
              removeAttachment.disabled =
              librarySelect.disabled =
              file.disabled =
                false;
            file.value = "";
            updateSubmit();
          }
        };
        n.append(
          E("strong", "Conteúdo " + (i + 1)),
          field("Texto ou link", c.texto, (v) => (c.texto = v), {
            type: "textarea",
          }),
          bar(chooseImage, removeAttachment),
          file,
          E(
            "small",
            "JPG, PNG ou WebP. Até " +
              Math.min(8, Number(estado.config.maxArquivoMB) || 8) +
              " MB. A imagem será enviada junto com o texto deste conteúdo.",
          ),
          feedback,
          preview,
          libraryField,
          grid(
            field(
              "Intervalo após este conteúdo (segundos)",
              c.intervaloSegundos || 30,
              (v) => (c.intervaloSegundos = Number(v)),
              { type: "number" },
            ),
            check(
              "Enviar áudio como mensagem de voz (OGG/Opus)",
              c.voz,
              (v) => (c.voz = v),
            ),
          ),
          B(
            "Remover conteúdo",
            () => {
              conteudos.splice(i, 1);
              render();
            },
            "danger",
          ),
        );
        wrap.append(n);
        if (c.mediaId) void showSelected();
      });
      wrap.append(
        bar(
          B("Adicionar conteúdo", () => {
            if (conteudos.length >= 10)
              throw Error("Máximo de 10 conteúdos por etapa.");
            conteudos.push({ texto: "", intervaloSegundos: 30 });
            render();
          }),
          B("Inserir modelo", () => {
            const d = dialog("Escolher modelo");
            for (const t of templates)
              d.append(
                B(t.nome, () => {
                  if (conteudos.length) conteudos.splice(0);
                  conteudos.push(...structuredClone(t.dados.variantes || []));
                  render();
                  d.close();
                }),
              );
          }),
        ),
      );
    }
    render();
    return wrap;
  }
  async function campaignAudience() {
    const rows = new Map();
    let offset = 0,
      count = 0;
    do {
      const page = await api("leads?limite=500&offset=" + offset);
      count = page.count;
      for (const lead of page.rows) rows.set(lead.id, lead);
      if (!page.rows.length) break;
      offset += page.rows.length;
    } while (offset < count && offset < 5000);
    return { rows: [...rows.values()] };
  }
  async function campaignEdit(old) {
    const [leadData, media, templates] = await Promise.all([
        campaignAudience(),
        api("midias"),
        api("modelos"),
      ]),
      d = dialog(old ? "Editar campanha" : "Nova campanha"),
      b = structuredClone(
        old || {
          nome: "",
          descricao: "",
          objetivo: "Reativação de leads",
          dados: {
            publico: [],
            dias: [1, 2, 3, 4, 5],
            inicio: "08:00",
            fim: "18:00",
            limiteDiario: 20,
            maxTentativas: 5,
            intervaloEnvioSegundos: estado.config.intervaloEnvioSegundos ?? 60,
            sequencia: [
              {
                ativo: true,
                aposHoras: 0,
                conteudos: [
                  {
                    texto: "Olá, {{nome}}! Conseguiu avaliar o PetHub?",
                    intervaloSegundos: 30,
                  },
                ],
              },
            ],
          },
        },
      ),
      data = b.dados,
      body = E("div");
    data.intervaloEnvioSegundos ??= estado.config.intervaloEnvioSegundos ?? 60;
    const intervalControl = field(
      "Intervalo entre disparos (segundos)",
      data.intervaloEnvioSegundos,
      (v) => (data.intervaloEnvioSegundos = Number(v)),
      { type: "number", required: true },
    );
    const intervalInput = intervalControl.querySelector("input");
    intervalInput.min = "1";
    intervalInput.max = "86400";
    intervalInput.step = "1";
    intervalInput.setAttribute("data-sa-campaign-interval", "");
    intervalInput.setAttribute("aria-describedby", "sa-campaign-interval-help");
    intervalControl.append(
      E(
        "small",
        "Tempo mínimo entre envios desta campanha. Ex.: 1, 5, 10, 60 ou 120 segundos. Os conteúdos da mesma etapa também respeitam o intervalo próprio.",
        { id: "sa-campaign-interval-help" },
      ),
    );
    const immediateControl = check(
      "Enviar a primeira mensagem ao iniciar, sem espera de 24 horas",
      data.sequencia[0]?.aposHoras === 0,
      (yes) => {
        if (!data.sequencia[0]) return;
        data.sequencia[0].aposHoras = yes ? 0 : 24;
        if (yes) data.sequencia[0].hora = null;
        void renderSteps();
      },
    );
    const immediateInput = immediateControl.querySelector("input");
    body.append(
      grid(
        field("Nome", b.nome, (v) => (b.nome = v)),
        field("Objetivo", b.objetivo, (v) => (b.objetivo = v)),
      ),
      field("Descrição", b.descricao, (v) => (b.descricao = v), {
        type: "textarea",
      }),
      immediateControl,
      notice(
        "A primeira mensagem entra na fila ao iniciar. Os próximos disparos seguem o intervalo desta campanha, respeitando dias, horários e limite diário.",
      ),
      grid(
        field(
          "Início da campanha (ISO, opcional)",
          data.iniciarEm,
          (v) => (data.iniciarEm = v),
        ),
        field(
          "Limite diário de contatos",
          data.limiteDiario,
          (v) => (data.limiteDiario = Number(v)),
          { type: "number" },
        ),
        field(
          "Máximo de tentativas por lead",
          data.maxTentativas,
          (v) => (data.maxTentativas = Number(v)),
          { type: "number" },
        ),
        intervalControl,
        field("Enviar a partir de", data.inicio, (v) => (data.inicio = v), {
          type: "time",
        }),
        field("Enviar até", data.fim, (v) => (data.fim = v), { type: "time" }),
      ),
      days(data),
      E("h3", "Público da campanha"),
    );
    const audience = E("div", null, {
        class: "audience",
        "data-sa-audience": "",
      }),
      audienceCount = E("p", null, {
        class: "muted",
        role: "status",
        "aria-live": "polite",
        "data-sa-audience-count": "",
      }),
      choices = new Map(),
      eligible = disponivelParaCampanha;
    const updateAudience = () => {
      for (const [id, input] of choices)
        input.checked = data.publico.includes(id);
      audienceCount.textContent = `${data.publico.length} leads selecionados · ${leadData.rows.filter(eligible).length} disponíveis para envio.`;
    };
    for (const l of leadData.rows) {
      const label = check(
        `${l.nome || l.telefone} · ${l.empresa} · ${disponibilidadeLead(l)}`,
        data.publico.includes(l.id),
        (yes) => {
          data.publico = yes
            ? [...new Set([...data.publico, l.id])]
            : data.publico.filter((x) => x !== l.id);
          updateAudience();
        },
      );
      const input = label.querySelector("input");
      input.disabled = !eligible(l);
      choices.set(l.id, input);
      audience.append(label);
    }
    updateAudience();
    body.append(
      bar(
        B("Selecionar todos", () => {
          data.publico = leadData.rows.filter(eligible).map((l) => l.id);
          updateAudience();
        }),
        B("Limpar seleção", () => {
          data.publico = [];
          updateAudience();
        }),
      ),
      audienceCount,
      audience,
      notice(
        "Contatos descadastrados, pessoais, pausados ou já encerrados não serão enviados. Salvar deixa a campanha em rascunho. A ativação é separada.",
      ),
      E("h3", "Sequência de follow-ups"),
      E(
        "p",
        "A primeira etapa aceita 0 horas para entrar na fila ao iniciar. Os demais atrasos são contados após o envio da etapa anterior. Uma resposta cancela a sequência.",
        { class: "muted" },
      ),
    );
    const steps = E("div", null, { class: "steps" });
    async function renderSteps() {
      immediateInput.checked = data.sequencia[0]?.aposHoras === 0;
      immediateInput.disabled = !data.sequencia[0];
      steps.replaceChildren();
      for (const [i, st] of data.sequencia.entries()) {
        const n = E("div", null, { class: "step" });
        n.append(
          E("h3", "Follow-up " + (i + 1)),
          bar(
            check("Ativo", st.ativo !== false, (v) => (st.ativo = v)),
            B(
              "Remover etapa",
              () => {
                data.sequencia.splice(i, 1);
                return renderSteps();
              },
              "danger",
            ),
          ),
          grid(
            field(
              i === 0
                ? "Espera antes da primeira mensagem (horas; 0 = imediato)"
                : "Após quantas horas sem resposta?",
              st.aposHoras,
              (v) => {
                st.aposHoras = Number(v);
                if (i === 0) immediateInput.checked = st.aposHoras === 0;
              },
              { type: "number" },
            ),
            field(
              "Horário específico (opcional)",
              st.hora,
              (v) => (st.hora = v),
              { type: "time" },
            ),
          ),
          E(
            "small",
            "Dias específicos desta etapa (vazio usa os dias da campanha)",
          ),
          days(st),
          (() => {
            const box = E("details");
            box.append(
              E(
                "summary",
                "Condição: etapas do funil (nenhuma selecionada = todas)",
              ),
              grid(
                ...estado.etapas.map((v, i) =>
                  check(
                    nomes[i],
                    (st.etapas || []).includes(v),
                    (yes) =>
                      (st.etapas = yes
                        ? [...new Set([...(st.etapas || []), v])]
                        : (st.etapas || []).filter((x) => x !== v)),
                  ),
                ),
              ),
            );
            return box;
          })(),
          await contentEditor(st.conteudos, media, templates),
        );
        steps.append(n);
      }
    }
    await renderSteps();
    body.append(
      steps,
      B("Adicionar etapa", async () => {
        if (data.sequencia.length >= 20) throw Error("Máximo de 20 etapas.");
        data.sequencia.push({
          ativo: true,
          aposHoras: data.sequencia.length === 0 ? 0 : 48,
          conteudos: [{ texto: "", intervaloSegundos: 30 }],
        });
        await renderSteps();
      }),
    );
    form(
      d,
      async () => {
        if (!intervalInput.reportValidity()) return;
        await req(
          old ? "campanhas/" + old.id : "campanhas",
          b,
          old ? "PUT" : "POST",
        );
        d.close();
        await show(4);
      },
      body,
    );
  }
  async function campaigns() {
    heading(
      "Campanhas",
      "Leads cadastrados ou importados já ficam disponíveis. Selecione o público e inicie a campanha; importar ou conectar não dispara mensagens.",
    );
    const rows = await api("campanhas");
    const feedback = E("p", campaignFeedback?.text, {
      class: "notice" + (campaignFeedback?.error ? " error" : ""),
      role: "alert",
      "data-sa-campaign-feedback": "",
    });
    feedback.hidden = !campaignFeedback;
    main.append(
      bar(B("Nova campanha", () => campaignEdit(), "primary")),
      feedback,
      table(
        ["Campanha", "Objetivo", "Estado", "Público", "Ações"],
        rows.map((c) => [
          c.nome,
          c.objetivo,
          c.estado,
          c.dados.publico.length,
          bar(
            B("Editar", () => campaignEdit(c)),
            ...[
              "enviar_agora",
              "iniciar",
              "pausar",
              "retomar",
              "encerrar",
              "duplicar",
            ].map((acao) =>
              B(acao === "enviar_agora" ? "Enviar agora" : acao, async () => {
                if (
                  !confirm(
                    acao === "enviar_agora"
                      ? "Colocar as primeiras mensagens pendentes na fila agora, mantendo dias, horários e limites configurados?"
                      : "Confirmar " + acao + " desta campanha?",
                  )
                )
                  return;
                try {
                  const result = await req("campanhas/" + c.id + "/acao", {
                    acao,
                    confirmar: true,
                  });
                  campaignFeedback = {
                    error: false,
                    text:
                      acao === "enviar_agora"
                        ? result.antecipados +
                          " primeiras mensagens colocadas na fila sem a espera de 24 horas. O envio segue os dias, horários, limites e intervalos configurados."
                        : ["iniciar", "retomar"].includes(acao)
                          ? "Campanha ativa. Os envios seguem os atrasos, dias, horários e limites configurados."
                          : "Ação da campanha concluída: " + acao + ".",
                  };
                  await show(4);
                } catch (error) {
                  campaignFeedback = { error: true, text: error.message };
                  feedback.hidden = false;
                  feedback.className = "notice error";
                  feedback.textContent = error.message;
                }
              }),
            ),
          ),
        ]),
      ),
    );
  }
  async function automation() {
    heading(
      "Automação de follow-ups",
      "As sequências são editadas visualmente dentro das campanhas. Funcionam sem a Groq.",
    );
    main.append(
      bar(
        B("Criar sequência / campanha", () => campaignEdit(), "primary"),
        B("Abrir campanhas", () => show(4)),
      ),
      notice(
        "Envios incertos não são reenviados automaticamente. Confira a conversa no WhatsApp antes de enviar manualmente. Tarefas atrasadas são reagendadas e os disparos respeitam o intervalo configurado em cada campanha.",
      ),
    );
    const rows = await api("tarefas");
    main.append(
      table(
        ["Lead", "Próxima tentativa", "Estado", "Conteúdos enviados", "Ações"],
        rows.map((j) => [
          j.leadId,
          fmt(j.devido),
          j.estado,
          j.cursor,
          B("Cancelar", async () => {
            await req("tarefas/" + j.id + "/cancelar", {});
            await show(5);
          }),
        ]),
      ),
    );
  }
  async function previewMedia(id, container, { current = () => true } = {}) {
    const blob = await api("midias/" + id + "/arquivo");
    if (!current()) return null;
    const url = URL.createObjectURL(blob);
    urls.push(url);
    container.replaceChildren();
    let el;
    if (blob.type.startsWith("image/"))
      el = E("img", null, { src: url, alt: "Prévia da mídia comercial" });
    else if (blob.type.startsWith("audio/"))
      el = E("audio", null, { src: url, controls: "" });
    else if (blob.type.startsWith("video/"))
      el = E("video", null, { src: url, controls: "" });
    else
      el = E("a", "Abrir documento PDF", {
        href: url,
        target: "_blank",
        rel: "noopener",
      });
    container.append(el);
    return url;
  }
  async function mediaUpload() {
    const d = dialog("Adicionar mídia"),
      body = E("div"),
      file = E("input", null, {
        type: "file",
        accept:
          "image/jpeg,image/png,image/webp,audio/mpeg,audio/ogg,audio/mp4,audio/wav,video/mp4,application/pdf",
        "aria-label": "Arquivo de mídia",
      }),
      preview = E("div", null, { class: "media-preview" });
    let categoria = "",
      voz = false,
      converterVoz = false;
    file.onchange = () => {
      preview.replaceChildren();
      if (!file.files[0]) return;
      const url = URL.createObjectURL(file.files[0]);
      urls.push(url);
      const type = file.files[0].type;
      const n = type.startsWith("image/")
        ? E("img", null, { src: url, alt: "Prévia antes de salvar" })
        : type.startsWith("audio/")
          ? E("audio", null, { src: url, controls: "" })
          : type.startsWith("video/")
            ? E("video", null, { src: url, controls: "" })
            : E("p", file.files[0].name);
      preview.append(n);
    };
    body.append(
      notice(
        "Armazenamento privado e permanente. Até 8 MB por arquivo (ou limite menor configurado). Voz requer OGG/Opus; conversão depende de FFmpeg já instalado no servidor.",
      ),
      file,
      preview,
      field("Categoria", categoria, (v) => (categoria = v)),
      check("Usar como mensagem de voz", voz, (v) => (voz = v)),
      check(
        "Converter áudio para OGG/Opus no servidor",
        converterVoz,
        (v) => (converterVoz = v),
      ),
    );
    form(
      d,
      async () => {
        if (!file.files[0]) throw Error("Selecione um arquivo.");
        const fd = new FormData();
        fd.append("arquivo", file.files[0]);
        fd.append("categoria", categoria);
        fd.append("voz", voz);
        fd.append("converterVoz", converterVoz);
        await api("midias", { method: "POST", body: fd });
        d.close();
        await show(6);
      },
      body,
    );
  }
  async function templateEdit(old) {
    const media = await api("midias"),
      d = dialog("Modelo de mensagem"),
      b = structuredClone(
        old || {
          nome: "",
          categoria: "",
          dados: { variantes: [{ texto: "", intervaloSegundos: 30 }] },
        },
      ),
      body = E("div");
    body.append(
      grid(
        field("Nome", b.nome, (v) => (b.nome = v)),
        field("Categoria", b.categoria, (v) => (b.categoria = v)),
      ),
      await contentEditor(b.dados.variantes, media, []),
      notice(
        "Variáveis: {{nome}}, {{empresa}}, {{cidade}}, {{segmento}}, {{data_ultimo_contato}}, {{etapa_funil}}, {{valor_plano}}, {{link_demonstracao}}, {{link_teste_gratuito}}. Cadastre alternativas nas Configurações.",
      ),
    );
    form(
      d,
      async () => {
        await req(
          old ? "modelos/" + old.id : "modelos",
          {
            nome: b.nome,
            categoria: b.categoria,
            dados: { conteudos: b.dados.variantes },
          },
          old ? "PUT" : "POST",
        );
        d.close();
        await show(6);
      },
      body,
    );
  }
  async function library() {
    heading(
      "Biblioteca de mensagens e mídias",
      "Modelos e variações para conteúdos relevantes ao contexto de cada lead.",
    );
    const [templates, media] = await Promise.all([
      api("modelos"),
      api("midias"),
    ]);
    main.append(
      bar(
        B("Novo modelo", () => templateEdit(), "primary"),
        B("Importar mídia", mediaUpload),
      ),
      E("h2", "Modelos"),
      table(
        ["Modelo", "Categoria", "Ações"],
        templates.map((t) => [
          t.nome,
          t.categoria,
          bar(
            B("Editar", () => templateEdit(t)),
            B("Duplicar", async () => {
              await req("modelos", {
                nome: t.nome + " (cópia)",
                categoria: t.categoria,
                dados: { conteudos: t.dados.variantes },
              });
              await show(6);
            }),
            B(
              "Excluir",
              async () => {
                if (confirm("Excluir este modelo?")) {
                  await api("modelos/" + t.id, { method: "DELETE" });
                  await show(6);
                }
              },
              "danger",
            ),
          ),
        ]),
      ),
      E("h2", "Mídias"),
      table(
        ["Nome", "Categoria", "Tipo", "Tamanho", "Ações"],
        media.map((m) => [
          m.nome,
          m.categoria,
          m.tipo,
          (m.tamanho / 1048576).toFixed(2) + " MB",
          bar(
            B("Visualizar", async () => {
              const d = dialog(m.nome),
                area = E("div", null, { class: "media-preview" });
              d.append(area);
              await previewMedia(m.id, area);
            }),
            B(
              "Excluir",
              async () => {
                if (
                  confirm("Excluir permanentemente este arquivo comercial?")
                ) {
                  await api("midias/" + m.id, { method: "DELETE" });
                  await show(6);
                }
              },
              "danger",
            ),
          ),
        ]),
      ),
    );
  }
  async function ai() {
    heading(
      "Inteligência artificial",
      "Groq e Whisper opcionais. As sequências programadas não dependem da IA.",
    );
    const cfg = structuredClone(estado.config),
      a = cfg.ia,
      c = card("Configuração da IA");
    let key = "";
    c.append(
      notice(
        "Use uma conta Groq gratuita, sem faturamento habilitado. O PetHub não consegue consultar nem garantir o plano da sua conta. Limites locais evitam uso excessivo; não existe fallback para outro provedor.",
      ),
      check("Ativar inteligência artificial", a.ativa, (v) => (a.ativa = v)),
      check(
        "Confirmo que a chave pertence à minha conta gratuita, sem cobrança habilitada",
        a.franquiaGratuitaConfirmada,
        (v) => (a.franquiaGratuitaConfirmada = v),
      ),
      field(
        "Chave Groq (armazenada somente no backend)",
        key,
        (v) => (key = v),
        {
          type: "password",
          placeholder: estado.chaveConfigurada
            ? "Chave já cadastrada; deixe vazio para manter"
            : "gsk_…",
        },
      ),
      bar(
        B("Salvar chave", async () => {
          if (!key) throw Error("Digite uma chave.");
          await req("groq/chave", { chave: key }, "PUT");
          key = "";
          toast("Chave protegida no backend.");
        }),
      ),
      grid(
        field(
          "Modelo de chat disponível na conta",
          a.modelo,
          (v) => (a.modelo = v),
        ),
        field(
          "Limite de requisições / dia",
          a.limiteDiario,
          (v) => (a.limiteDiario = Number(v)),
          { type: "number" },
        ),
        field(
          "Limite local de tokens / dia",
          a.limiteTokens,
          (v) => (a.limiteTokens = Number(v)),
          { type: "number" },
        ),
      ),
      field("Modelo Whisper", a.whisper, (v) => (a.whisper = v), {
        options: [
          ["whisper-large-v3-turbo", "Whisper large v3 turbo"],
          ["whisper-large-v3", "Whisper large v3"],
        ],
      }),
      bar(
        check(
          "Transcrever áudios recebidos (consome franquia)",
          a.transcrever,
          (v) => (a.transcrever = v),
        ),
        check(
          "Permitir sugestões da IA alterarem etapas comerciais",
          a.alterarEtapa,
          (v) => (a.alterarEtapa = v),
        ),
      ),
      field("Tom e personalidade", a.tom, (v) => (a.tom = v)),
      field(
        "Base comercial aprovada",
        a.conhecimento,
        (v) => (a.conhecimento = v),
        {
          type: "textarea",
          placeholder:
            "Descrição, funcionalidades disponíveis e indisponíveis, planos, preços, testes, descontos autorizados, pagamentos, objeções e links. Não inclua dados pessoais desnecessários.",
        },
      ),
      bar(
        B(
          "Salvar configuração",
          async () => {
            await req("configuracoes", cfg, "PUT");
            toast("IA configurada.");
          },
          "primary",
        ),
        B("Consultar modelos da conta", async () => {
          const list = await api("groq/modelos"),
            d = dialog("Modelos disponíveis");
          for (const id of list) d.append(E("p", id));
        }),
      ),
      E(
        "small",
        "Sem base de conhecimento ou limite disponível, a conversa fica com atendimento humano. Revise o conteúdo comercial periodicamente.",
      ),
    );
    main.append(c);
    await simulator();
  }
  async function simulator() {
    const campanhas = await api("campanhas");
    const c = card("Simulador sem envios"),
      b = {
        lead: { nome: "Pedro", empresa: "Pet shop de teste" },
        conteudos: [
          { texto: "Olá, {{nome}}! Avaliou o PetHub para a {{empresa}}?" },
        ],
        resposta: "Quais são os planos disponíveis?",
        respostaAposHoras: 48,
        franquiaEsgotada: false,
      },
      out = E("div");
    c.append(
      grid(
        field("Nome fictício", b.lead.nome, (v) => (b.lead.nome = v)),
        field("Empresa fictícia", b.lead.empresa, (v) => (b.lead.empresa = v)),
      ),
      field(
        "Mensagem com variáveis",
        b.conteudos[0].texto,
        (v) => (b.conteudos[0].texto = v),
        { type: "textarea" },
      ),
      field(
        "Testar sequência cadastrada (opcional)",
        "",
        (v) =>
          (b.sequencia = campanhas.find((c) => c.id === v)?.dados.sequencia),
        {
          options: [
            ["", "Mensagem de teste acima"],
            ...campanhas.map((c) => [c.id, c.nome]),
          ],
        },
      ),
      field(
        "Simular resposta após (horas)",
        b.respostaAposHoras,
        (v) => (b.respostaAposHoras = Number(v)),
        { type: "number" },
      ),
      check(
        "Simular franquia Groq esgotada",
        b.franquiaEsgotada,
        (v) => (b.franquiaEsgotada = v),
      ),
      field("Resposta simulada do lead", b.resposta, (v) => (b.resposta = v), {
        type: "textarea",
      }),
      bar(
        B("Simular sequência, interrupção e limite esgotado", async () => {
          const r = await req("simulador", b);
          out.replaceChildren(
            table(
              ["Etapa", "Data simulada", "Estado", "Conteúdo"],
              r.eventos.map((x) => [
                x.etapa,
                fmt(x.data),
                x.estado,
                x.texto || "—",
              ]),
            ),
            notice(
              "Atendimento após a resposta: " +
                r.atendimento +
                ". A disponibilidade da IA não interfere no envio das sequências.",
            ),
          );
        }),
        B("Testar Groq (consome franquia; sem enviar)", async () => {
          if (
            !confirm(
              "Consumir uma requisição Groq com dados fictícios? Não envia WhatsApp.",
            )
          )
            return;
          const r = await req("simulador", {
            ...b,
            testarIA: true,
            confirmarConsumo: true,
          });
          out.replaceChildren(
            E("p", r.resposta.texto),
            E("small", r.resposta.resumo),
          );
        }),
      ),
      out,
    );
    main.append(c);
  }
  async function reports() {
    heading(
      "Relatórios",
      "Aceitas exige confirmação do servidor do WhatsApp; entregue exige confirmação do destinatário. Registros antigos sem confirmação ficam separados e não são reenviados automaticamente.",
    );
    const [s, uso, logs] = await Promise.all([
      api("resumo"),
      api("uso"),
      api("logs"),
    ]);
    main.append(
      E("h2", "Desempenho por campanha"),
      table(
        [
          "Campanha",
          "Estado",
          "Aceitas pelo WhatsApp",
          "Sem confirmação",
          "Falhas",
          "Diagnóstico",
          "Leads que responderam",
        ],
        s.campanhas.map((c) => [
          c.nome,
          c.estado,
          c.enviadas,
          c.aguardandoConfirmacao || 0,
          c.falhas || 0,
          (c.erros || []).join(", ") || "—",
          c.respostas,
        ]),
      ),
      E("h2", "Consumo Groq"),
      table(
        [
          "Dia",
          "Requisições",
          "Tokens",
          "Áudio (segundos)",
          "Modelo / status",
          "Renovação informada pela API",
        ],
        uso.map((u) => [
          u.dia,
          u.requisicoes,
          u.tokens,
          u.audioSegundos,
          (u.dados.modelo || "—") + " / " + (u.dados.ultimoStatus || "—"),
          u.dados.renovacaoAPI || "Não informada",
        ]),
      ),
      E("h2", "Histórico operacional"),
      table(
        ["Data", "Evento", "Referência", "Código"],
        logs.map((l) => [
          fmt(l.createdAt),
          l.evento,
          l.referencia,
          l.dados?.codigo || "—",
        ]),
      ),
    );
  }
  async function settings() {
    heading(
      "Configurações",
      "Limites operacionais não garantem ausência de bloqueios. A hospedagem gratuita pode dormir; não há execução enquanto o servidor estiver desligado.",
    );
    const cfg = structuredClone(estado.config),
      c = card("Regras de envio");
    c.append(
      check(
        "Pausa geral de emergência",
        cfg.pausaGeral,
        (v) => (cfg.pausaGeral = v),
      ),
      grid(
        ...[
          [
            "Contatos proativos avulsos por dia (campanhas usam seu próprio limite)",
            "limiteDiario",
          ],
          [
            "Mensagens avulsas e respostas IA por dia (fora de campanhas)",
            "limiteMensagens",
          ],
          [
            "Intervalo mínimo entre tentativas no contato (horas)",
            "intervaloContatoHoras",
          ],
          [
            "Intervalo padrão para campanhas antigas e envios avulsos (segundos)",
            "intervaloEnvioSegundos",
          ],
          ["Armazenamento comercial (MB, até 100)", "storageMB"],
          ["Tamanho por arquivo (MB, até 8)", "maxArquivoMB"],
          ["Retenção de mensagens e logs (dias)", "retencaoDias"],
        ].map(([name, key]) =>
          field(name, cfg[key], (v) => (cfg[key] = Number(v)), {
            type: "number",
          }),
        ),
      ),
      grid(
        field("Horário inicial", cfg.inicio, (v) => (cfg.inicio = v), {
          type: "time",
        }),
        field("Horário final", cfg.fim, (v) => (cfg.fim = v), { type: "time" }),
      ),
      days(cfg),
      field(
        "Feriados (AAAA-MM-DD, separados por vírgula)",
        cfg.feriados.join(", "),
        (v) =>
          (cfg.feriados = v
            .split(",")
            .map((x) => x.trim())
            .filter(Boolean)),
      ),
      check(
        "Parar definitivamente leads perdidos",
        cfg.pararPerdidos !== false,
        (v) => (cfg.pararPerdidos = v),
      ),
    );
    const vars = card("Variáveis e alternativas");
    for (const [k, name] of [
      ["valor_plano", "Valor do plano"],
      ["link_demonstracao", "Link de demonstração"],
      ["link_teste_gratuito", "Link de teste"],
    ])
      vars.append(field(name, cfg.variaveis[k], (v) => (cfg.variaveis[k] = v)));
    for (const k of [
      "nome",
      "empresa",
      "cidade",
      "segmento",
      "data_ultimo_contato",
      "etapa_funil",
    ])
      vars.append(
        field(
          "Alternativa para {{" + k + "}}",
          cfg.alternativas[k],
          (v) => (cfg.alternativas[k] = v),
        ),
      );
    main.append(
      c,
      vars,
      bar(
        B(
          "Salvar configurações",
          async () => {
            await req("configuracoes", cfg, "PUT");
            toast("Configurações salvas.");
          },
          "primary",
        ),
        B(
          "Limpar mensagens e logs fora da retenção",
          async () => {
            if (
              confirm("Apagar mensagens e logs antigos conforme a retenção?")
            ) {
              await req("limpeza", {});
              toast("Retenção aplicada.");
            }
          },
          "danger",
        ),
      ),
    );
  }
  async function connection() {
    heading(
      "Conexão WhatsApp",
      "Sessão comercial própria. Conectar ou desconectar aqui não altera as sessões das empresas clientes.",
    );
    const c = card("WhatsApp comercial"),
      status = E("div", null, { role: "status", "aria-live": "polite" }),
      feedback = E("div", null, {
        "data-sa-connection-feedback": "",
        hidden: "",
      }),
      qr = E("img", null, {
        class: "qr",
        alt: "QR Code exclusivo do WhatsApp comercial",
        hidden: "",
      }),
      connect = E("button", "Conectar / gerar QR", {
        type: "button",
        class: "primary",
        "data-sa-connect": "",
      });
    let active = true,
      localBusy = false,
      seq = 0,
      lastApplied = 0,
      lastState;
    const phases = {
      adquirindo_sessao: "Preparando a sessão comercial…",
      carregando_baileys: "Carregando a conexão WhatsApp…",
      autenticacao: "Lendo a autenticação comercial…",
      consultando_protocolo: "Consultando o protocolo do WhatsApp…",
      aguardando_qr: "Aguardando o QR Code do WhatsApp…",
      qr_disponivel:
        "QR pronto. Escaneie pelo WhatsApp em Aparelhos conectados.",
      reconectando: "Reconectando o WhatsApp comercial…",
      conectado: "WhatsApp comercial conectado.",
      desconectado: "WhatsApp comercial desconectado.",
    };
    function informar(text, error = false) {
      feedback.hidden = false;
      feedback.className = "notice" + (error ? " error" : "");
      feedback.setAttribute("role", error ? "alert" : "status");
      feedback.textContent = text;
    }
    function render(v) {
      if (!active || !c.isConnected) return;
      lastState = v;
      const waiting = ["conectando", "aguardando_reconexao"].includes(v.status);
      connect.disabled = waiting || localBusy;
      connect.textContent = waiting
        ? "Conectando…"
        : v.status === "conectado"
          ? "Atualizar estado da conexão"
          : "Conectar / gerar QR";
      status.setAttribute("aria-busy", waiting ? "true" : "false");
      status.replaceChildren(
        E("p", "Status: " + v.status),
        E("p", phases[v.etapa] || ""),
        E("p", "Número: " + (v.numero || "não conectado")),
      );
      qr.hidden = !v.qr;
      if (v.qr && qr.getAttribute("src") !== v.qr) qr.src = v.qr;
      else if (!v.qr) qr.removeAttribute("src");
      if (v.erro)
        informar(
          v.erro.mensagem + (v.erro.codigo ? " Código: " + v.erro.codigo : ""),
          true,
        );
      else if (v.qr) informar(phases.qr_disponivel);
      else if (v.status === "conectado") informar(phases.conectado);
      else if (waiting)
        informar(phases[v.etapa] || "Iniciando a conexão comercial…");
    }
    async function refresh() {
      if (!active || !c.isConnected) {
        active = false;
        return;
      }
      const id = ++seq;
      const v = await api("whatsapp", { timeoutMs: 12000 });
      if (id < lastApplied || !active) return;
      lastApplied = id;
      if (localBusy && v.status === "desconectado") return;
      render(v);
    }
    connect.onclick = async () => {
      if (localBusy) return;
      if (lastState?.status === "conectado") {
        await refresh().catch((e) => informar(e.message, true));
        return;
      }
      localBusy = true;
      connect.disabled = true;
      connect.textContent = "Conectando…";
      informar(
        "Iniciando a conexão comercial. O QR aparecerá abaixo assim que o WhatsApp responder.",
      );
      try {
        const id = ++seq;
        const v = await api("whatsapp/conectar", {
          method: "POST",
          body: { confirmar: true },
          timeoutMs: 15000,
        });
        lastApplied = Math.max(lastApplied, id);
        localBusy = false;
        render(v);
        await refresh();
      } catch (e) {
        informar(e.message, true);
      } finally {
        localBusy = false;
        if (
          active &&
          !["conectando", "aguardando_reconexao"].includes(lastState?.status)
        ) {
          connect.disabled = false;
          connect.textContent = "Conectar / gerar QR";
        }
      }
    };
    function confirmarAcao(apagar) {
      return new Promise((resolve) => {
        const d = dialog(
            apagar
              ? "Esquecer autenticação comercial?"
              : "Desconectar WhatsApp comercial?",
          ),
          actions = E("div", null, { class: "actions" });
        d.setAttribute("data-sa-connection-confirm", "");
        d.append(
          E(
            "p",
            apagar
              ? "Somente a autenticação do Sales AI será removida. Será necessário escanear outro QR Code."
              : "A sessão do Sales AI será desconectada e suas credenciais serão preservadas.",
          ),
        );
        let result = false;
        actions.append(
          B("Cancelar", () => d.close()),
          B(
            apagar ? "Esquecer autenticação" : "Desconectar",
            () => {
              result = true;
              d.close();
            },
            "danger",
          ),
        );
        d.append(actions);
        d.addEventListener("close", () => resolve(result), { once: true });
      });
    }
    const disconnect = B("Desconectar sem apagar autenticação", async () => {
        if (!(await confirmarAcao(false))) return;
        informar("Desconectando o WhatsApp comercial…");
        try {
          render(
            await api("whatsapp/desconectar", {
              method: "POST",
              body: { confirmar: true },
              timeoutMs: 15000,
            }),
          );
          informar("WhatsApp comercial desconectado. Credenciais preservadas.");
        } catch (e) {
          informar(e.message, true);
        }
      }),
      forget = B("Esquecer autenticação", async () => {
        if (!(await confirmarAcao(true))) return;
        informar("Removendo a autenticação comercial…");
        try {
          render(
            await api("whatsapp/esquecer", {
              method: "POST",
              body: { confirmar: true },
              timeoutMs: 15000,
            }),
          );
          informar(
            "Autenticação comercial removida. Clique em Conectar / gerar QR para iniciar outra sessão.",
          );
        } catch (e) {
          informar(e.message, true);
        }
      });
    c.append(
      status,
      feedback,
      qr,
      bar(
        connect,
        disconnect,
        forget,
        B("Atualizar status", () =>
          refresh().catch((e) => informar(e.message, true)),
        ),
      ),
      notice(
        "Use um número comercial diferente dos números conectados pelas empresas. O histórico sincronizado pode ser parcial. Conectar não ativa campanhas ou envia mensagens.",
      ),
    );
    main.append(c);
    await refresh().catch((e) => informar(e.message, true));
    let refreshing = false;
    poll = setInterval(() => {
      if (!active || !c.isConnected || refreshing) return;
      refreshing = true;
      void refresh()
        .catch((e) => informar(e.message, true))
        .finally(() => {
          refreshing = false;
        });
    }, 3000);
  }
  async function conversations() {
    heading(
      "Conversas",
      "As conversas disponibilizadas pelo WhatsApp aparecem aqui. Selecione as negociações comerciais para criar leads; a planilha é uma alternativa.",
    );
    const [leaddata, media, templates] = await Promise.all([
      api("leads?limite=500"),
      api("midias"),
      api("modelos"),
    ]);
    const layout = E("div", null, { class: "chat" }),
      list = E("div", null, {
        class: "chat-list",
        "data-sa-conversations": "",
      }),
      detail = card(),
      syncInfo = E("div", null, {
        class: "notice",
        role: "status",
        "aria-live": "polite",
        "data-sa-history-status": "",
      }),
      search = E("input", null, {
        type: "search",
        placeholder: "Nome ou telefone",
        "aria-label": "Buscar conversas",
      }),
      chosen = new Set(),
      left = E("div"),
      paging = E("div", null, { class: "toolbar" });
    let cs = [],
      count = 0,
      offset = 0,
      busy = false,
      importing = false,
      viewGen = 0,
      selectedId = null,
      messagesRefresh = null,
      searchTimer;
    const leadsById = new Map(leaddata.rows.map((l) => [l.id, l]));
    const title = (c) => c.nome || c.telefone || "Conversa sem nome";
    const selectionCount = E("p", null, {
      class: "muted",
      role: "status",
      "aria-live": "polite",
      "data-sa-selection-count": "",
    });
    const updateSelectionCount = () => {
      selectionCount.textContent =
        chosen.size + " de 100 conversas selecionadas nesta página.";
    };
    const importButton = B("Importar selecionadas para Leads", async () => {
      draw();
      if (!chosen.size)
        throw Error(
          "Selecione pelo menos uma conversa com telefone identificado.",
        );
      const ids = [...chosen];
      importing = true;
      draw();
      try {
        const imported = await req("conversas/importar", { ids });
        chosen.clear();
        toast(
          imported.length +
            " leads criados e liberados para campanhas. Selecione o público e inicie a campanha quando desejar.",
        );
        await refresh();
      } finally {
        importing = false;
        draw();
      }
    });
    const selectionTools = bar(
      B("Atualizar lista", () => refresh()),
      B("Selecionar página", () => {
        for (const c of cs)
          if (c.telefoneDisponivel && !c.leadId) chosen.add(c.id);
        draw();
      }),
      B("Limpar seleção", () => {
        chosen.clear();
        draw();
      }),
    );
    left.append(
      search,
      selectionTools,
      importButton,
      selectionCount,
      list,
      paging,
    );
    detail.append(
      notice(
        "Selecione uma conversa para visualizar o histórico disponível. As conversas importadas viram leads liberados para campanhas, sem aprovação individual. Importar não inicia campanhas.",
      ),
    );
    main.append(syncInfo);
    layout.append(left, detail);
    main.append(layout);
    function draw() {
      // A seleção é da página atual, inclusive quando o histórico muda a ordem.
      const eligible = new Set(
        cs.filter((c) => c.telefoneDisponivel && !c.leadId).map((c) => c.id),
      );
      for (const id of chosen) if (!eligible.has(id)) chosen.delete(id);
      list.replaceChildren();
      if (!cs.length)
        list.append(
          E(
            "p",
            search.value
              ? "Nenhuma conversa corresponde à pesquisa."
              : "Nenhuma conversa recebida ainda. Confira o estado da sincronização acima.",
            { class: "empty" },
          ),
        );
      for (const c of cs) {
        const box = E("div"),
          label = check("Selecionar " + title(c), chosen.has(c.id), (v) => {
            if (v) chosen.add(c.id);
            else chosen.delete(c.id);
            updateSelectionCount();
          });
        if (!c.telefoneDisponivel || c.leadId) {
          label.querySelector("input").disabled = true;
        }
        box.append(
          label,
          B(title(c) + " · " + (c.ultimoAutor || "sem mensagens"), () =>
            open(c),
          ),
          E(
            "small",
            c.leadId
              ? "Já adicionado aos leads"
              : c.telefoneDisponivel
                ? c.telefone
                : "Telefone ainda não informado pelo WhatsApp",
          ),
        );
        list.append(box);
      }
      paging.replaceChildren(
        E(
          "small",
          count
            ? offset + 1 + "–" + Math.min(offset + 100, count) + " de " + count
            : "0 conversas",
        ),
      );
      const prev = B("Anterior", async () => {
          offset = Math.max(0, offset - 100);
          chosen.clear();
          await refresh();
        }),
        next = B("Próxima", async () => {
          offset += 100;
          chosen.clear();
          await refresh();
        });
      prev.disabled = offset === 0;
      next.disabled = offset + 100 >= count;
      paging.append(prev, next);
      updateSelectionCount();
      for (const control of [
        search,
        ...selectionTools.querySelectorAll("button"),
      ])
        control.disabled = importing;
      if (importing)
        for (const control of left.querySelectorAll("input,button"))
          control.disabled = true;
    }
    async function refresh() {
      if (busy || !layout.isConnected) return;
      busy = true;
      try {
        const [page, st] = await Promise.all([
          api(
            "conversas?paginado=1&limite=100&offset=" +
              offset +
              "&busca=" +
              encodeURIComponent(search.value),
          ),
          api("sincronizacao"),
        ]);
        if (!layout.isConnected) return;
        cs = page.rows;
        count = page.count;
        draw();
        syncInfo.className = "notice" + (st.erro ? " error" : "");
        const phase = {
          aguardando: "Aguardando histórico",
          aguardando_historico:
            "Aguardando o WhatsApp disponibilizar histórico",
          recebendo: "Recebendo histórico",
          lote_recebido: "Lote recebido",
          disponivel: "Conversas disponíveis",
          pausado: "Sincronização pausada",
          erro: "Falha de sincronização",
        };
        syncInfo.replaceChildren(
          E(
            "strong",
            (st.conversasRegistradas || 0) + " conversas registradas",
          ),
          E(
            "p",
            st.erro ||
              (phase[st.estado] || "Aguardando dados da conexão") +
                (Number.isFinite(st.progresso)
                  ? " · " + st.progresso + "% do lote"
                  : "") +
                ". " +
                (st.semTelefone
                  ? st.semTelefone + " aguardando telefone. "
                  : "") +
                "Conexão: " +
                st.conexao +
                ".",
          ),
          E(
            "small",
            "O WhatsApp pode fornecer somente parte do histórico. Atualizar a lista não obriga o telefone a reenviar conversas antigas.",
          ),
        );
        if (messagesRefresh) await messagesRefresh();
      } finally {
        busy = false;
      }
    }
    search.oninput = () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        offset = 0;
        chosen.clear();
        void refresh().catch((e) => toast(e.message));
      }, 350);
    };
    await refresh();
    poll = setInterval(
      () => void refresh().catch((e) => toast(e.message)),
      10000,
    );
    async function open(c) {
      const current = ++viewGen;
      selectedId = c.id;
      let lead = leadsById.get(c.leadId);
      if (c.leadId && !lead) {
        lead = await api("leads/" + c.leadId);
        leadsById.set(c.leadId, lead);
      }
      if (current !== viewGen || !layout.isConnected) return;
      const messages = E("div", null, { class: "messages" });
      messagesRefresh = null;
      detail.replaceChildren(
        E("h2", c.nome || c.jid.split("@")[0]),
        E(
          "p",
          "Última interação: " +
            fmt(c.ultimaMensagem) +
            " · " +
            (c.ultimoAutor || "—"),
        ),
      );
      if (!lead && !c.telefoneDisponivel) {
        detail.append(
          notice(
            "O WhatsApp ainda não disponibilizou o telefone desta conversa. Ela está salva, mas a importação para campanhas fica bloqueada até o número ser identificado.",
          ),
        );
      } else if (!lead) {
        detail.append(
          notice(
            "Importe esta conversa para criar um lead já liberado para campanhas. Importar não inicia envios.",
          ),
          B("Importar conversa", async () => {
            await req("conversas/importar", { ids: [c.id] });
            await show(1);
          }),
        );
      } else {
        detail.append(
          E(
            "p",
            `${lead.empresa} · ${lead.etapa} · ${lead.modo}${lead.humano ? " · aguardando humano" : ""}`,
          ),
          E("small", "Próximo follow-up: " + fmt(lead.proximoFollowup)),
          bar(
            B("Editar lead", () => leadEdit(lead)),
            B("Assumir manualmente", async () => {
              await req("leads/" + lead.id + "/assumir", {});
              toast("IA e sequências interrompidas para este lead.");
            }),
          ),
        );
      }
      detail.append(messages);
      let ids = null;
      async function load() {
        const rows = await api("conversas/" + c.id + "/mensagens"),
          newIds = rows.map((r) => r.id + ":" + r.estado).join("|");
        if (current !== viewGen || !messages.isConnected) return;
        if (ids === newIds) return;
        ids = newIds;
        messages.replaceChildren();
        if (!rows.length)
          messages.append(
            E("p", "Nenhuma mensagem recebida nesta conversa até agora.", {
              class: "empty",
            }),
          );
        for (const m of rows) {
          const bubble = E("div", null, { class: "bubble " + m.direcao });
          bubble.append(
            E(
              "small",
              m.direcao +
                " · " +
                fmt(m.createdAt) +
                " · " +
                ({
                  aguardando_confirmacao: "Aguardando confirmação do WhatsApp",
                  sem_confirmacao_antigo: "Registro antigo sem confirmação",
                  enviado: "Aceita pelo WhatsApp",
                  entregue: "Entregue",
                  lido: "Lida",
                  falhou: "Falha no envio",
                  incerto: "Resultado incerto — conferir WhatsApp",
                }[m.estado] || m.estado) +
                (m.erroEnvio ? " · " + m.erroEnvio : ""),
            ),
            E("p", m.texto),
          );
          if (m.mediaId)
            bubble.append(
              B("Abrir mídia", async () => {
                const area = E("div", null, { class: "media-preview" });
                bubble.append(area);
                await previewMedia(m.mediaId, area);
              }),
            );
          if (m.direcao === "sugestao" && lead)
            bubble.append(
              B("Revisar e enviar sugestão", async () => {
                const texto = prompt(
                  "Revise a mensagem antes de enviar:",
                  m.texto,
                );
                if (!texto) return;
                await req("leads/" + lead.id + "/enviar", {
                  confirmar: true,
                  conteudos: [{ texto, intervaloSegundos: 30 }],
                });
                toast("Envio incluído na fila comercial.");
              }),
            );
          messages.append(bubble);
        }
        messages.scrollTop = messages.scrollHeight;
      }
      await load();
      if (current !== viewGen || !layout.isConnected) return;
      messagesRefresh = load;
      if (lead) {
        const contents = [{ texto: "", intervaloSegundos: 30 }],
          editor = await contentEditor(contents, media, templates);
        detail.append(
          editor,
          B(
            "Enviar manualmente",
            async () => {
              if (
                !confirm(
                  "Enviar estes conteúdos ao contato " + lead.telefone + "?",
                )
              )
                return;
              await req("leads/" + lead.id + "/enviar", {
                confirmar: true,
                conteudos: contents,
              });
              toast(
                "Conteúdos incluídos na fila. Limites e janela de envio serão respeitados.",
              );
            },
            "primary",
          ),
        );
      }
    }
  }
  for (const [i, title] of tabs.entries()) nav.append(B(title, () => show(i)));
  window.addEventListener("pagehide", () => {
    clearInterval(poll);
    for (const u of urls) URL.revokeObjectURL(u);
  });
  void show(0);
})();
