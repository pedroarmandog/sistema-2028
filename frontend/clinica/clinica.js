(() => {
  "use strict";
  if (window.PetHubClinica) return;
  const E = (tag, text, attrs = {}) => {
    const n = document.createElement(tag);
    if (text != null) n.textContent = text;
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };
  const hoje = () =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  const data = (v) =>
    v
      ? /^\d{4}-\d{2}-\d{2}$/.test(v)
        ? v.split("-").reverse().join("/")
        : new Date(v).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })
      : "Não informado";
  let base = String(
    window.__API_BASE__ || window.VPS_URL || window.API_URL || "/api",
  ).replace(/\/$/, "");
  if (!/\/api$/.test(base)) base += "/api";
  async function api(path, { method = "GET", body, arquivo = false } = {}) {
    const headers = { "X-PetHub-Clinica": "1" },
      token = window.MobileAuth?.getToken();
    if (token) headers.Authorization = "Bearer " + token;
    const multi = body instanceof FormData;
    if (body && !multi) headers["Content-Type"] = "application/json";
    let r;
    try {
      r = await fetch(base + "/clinica/" + path, {
        method,
        credentials: "include",
        cache: "no-store",
        headers,
        body: body ? (multi ? body : JSON.stringify(body)) : undefined,
        signal: AbortSignal.timeout(45000),
      });
    } catch {
      throw Error(
        "A conexão falhou. Seus dados permanecem na tela; confira o histórico antes de confirmar novamente.",
      );
    }
    if (!r.ok) {
      const error = await r.json().catch(() => ({}));
      throw Object.assign(
        Error(error.erro || "Não foi possível concluir a operação."),
        { status: r.status },
      );
    }
    return arquivo ? await r.blob() : r.json();
  }
  const toast = (text) => {
    document.querySelector(".cl-toast")?.remove();
    const n = E("div", text, { class: "cl-toast", role: "status" });
    document.body.append(n);
    setTimeout(() => n.remove(), 4500);
  };
  const card = (title, text) => {
    const n = E("section", null, { class: "cl-card" });
    if (title) n.append(E("h2", title));
    if (text) n.append(E("p", text, { class: "cl-muted" }));
    return n;
  };
  const grid = (...nodes) => {
    const n = E("div", null, { class: "cl-grid" });
    n.append(...nodes);
    return n;
  };
  const actions = (...nodes) => {
    const n = E("div", null, { class: "cl-actions" });
    n.append(...nodes);
    return n;
  };
  const link = (text, href) => E("a", text, { href, class: "cl-btn" });
  function button(text, fn, primary = false) {
    const b = E("button", text, {
      type: "button",
      class: primary ? "primary" : "",
    });
    b.onclick = async () => {
      b.disabled = true;
      try {
        await fn();
      } catch (e) {
        const owner =
          b.closest(".cl-dialog") ||
          document.querySelector("#clinica-root") ||
          b.parentElement;
        let err = owner.querySelector(".cl-error");
        if (!err) {
          err = E("p", null, { class: "cl-error", role: "alert" });
          owner.append(err);
        }
        err.textContent = e.message;
        err.scrollIntoView?.({ block: "nearest" });
      } finally {
        b.disabled = false;
      }
    };
    return b;
  }
  function field(
    label,
    value,
    onchange,
    { type = "text", options, required = false } = {},
  ) {
    const wrap = E("label", null, { class: "cl-field" });
    wrap.append(E("span", label));
    const input = E(
      options ? "select" : type === "textarea" ? "textarea" : "input",
    );
    if (options) {
      for (const [v, l] of options) input.append(E("option", l, { value: v }));
    } else if (type !== "textarea") input.type = type;
    if (type === "checkbox") input.checked = !!value;
    else input.value = value ?? "";
    if (required) input.required = true;
    input.oninput = input.onchange = () =>
      onchange(type === "checkbox" ? input.checked : input.value);
    wrap.append(input);
    return wrap;
  }
  function dialog(title) {
    const d = E("dialog", null, { class: "cl-dialog" }),
      head = E("header", null, { class: "cl-dialog-head" });
    const titleEl = E("h2", title, { id: "cl-title-" + crypto.randomUUID() });
    d.setAttribute("aria-labelledby", titleEl.id);
    head.append(
      titleEl,
      button("Fechar", () => d.close()),
    );
    d.append(head);
    document.body.append(d);
    d.addEventListener("close", () => d.remove());
    d.showModal();
    return d;
  }
  function table(labels, rows) {
    if (!rows.length)
      return E(
        "p",
        "Nenhum registro encontrado para os filtros selecionados.",
        { class: "cl-empty" },
      );
    const wrap = E("div", null, { class: "cl-table-wrap" }),
      t = E("table"),
      head = E("tr");
    for (const l of labels) head.append(E("th", l, { scope: "col" }));
    const thead = E("thead");
    thead.append(head);
    t.append(thead);
    const body = E("tbody");
    for (const row of rows) {
      const tr = E("tr");
      for (const x of row) {
        const td = E("td");
        if (x instanceof Node) td.append(x);
        else td.textContent = x ?? "Não informado";
        tr.append(td);
      }
      body.append(tr);
    }
    t.append(body);
    wrap.append(t);
    return wrap;
  }
  const labels = {
    consulta: "Consulta",
    vacina: "Vacinação",
    vermifugo: "Vermífugo",
    antiparasitario: "Antiparasitário",
    exame: "Exame",
    retorno: "Retorno",
    evolucao: "Evolução",
    peso: "Peso",
    documento: "Documento",
    retificacao: "Retificação",
    protocolo: "Protocolo",
    rascunho: "Rascunho",
    finalizado: "Finalizado",
    solicitado: "Solicitado",
    aguardando: "Aguardando resultado",
    recebido: "Resultado recebido",
    revisado: "Revisado",
    cancelado: "Cancelado",
    pendente: "Pendente",
    agendado: "Agendado",
    realizado: "Realizado",
    registrado: "Registrado",
    emitido: "Emitido",
  };
  const tag = (state) =>
    E("span", labels[state] || state, {
      class:
        "cl-tag " +
        (["revisado", "finalizado", "realizado"].includes(state)
          ? "success"
          : state === "cancelado"
            ? "danger"
            : "warning"),
    });
  function paginate(target, r, go) {
    if (r.total <= 25) return;
    const p = E("div", null, { class: "cl-pagination" });
    const prev = button("Anterior", () => go(r.pagina - 1)),
      next = button("Próxima", () => go(r.pagina + 1));
    prev.disabled = r.pagina <= 1;
    next.disabled = r.pagina * 25 >= r.total;
    p.append(
      prev,
      E("span", "Página " + r.pagina + " · " + r.total + " registros"),
      next,
    );
    target.append(p);
  }
  function download(blob, name) {
    const u = URL.createObjectURL(blob),
      a = E("a", null, { href: u, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
  }
  async function pdf(path, name = "documento-clinico.pdf") {
    const d = dialog("Documento clínico"),
      loading = E("p", "Preparando documento…", { role: "status" });
    d.append(loading);
    const blob = await api(path, { arquivo: true });
    if (!d.isConnected) return;
    loading.remove();
    const url = URL.createObjectURL(blob);
    d.append(
      actions(
        button("Baixar PDF", () => download(blob, name)),
        button("Abrir para impressão", () =>
          window.open(url, "_blank", "noopener"),
        ),
      ),
      E("iframe", null, {
        src: url,
        title: "Documento clínico em PDF",
        class: "cl-iframe",
      }),
    );
    d.addEventListener("close", () => URL.revokeObjectURL(url), { once: true });
  }
  async function selectPatient(onselect) {
    const d = dialog("Localizar paciente"),
      results = E("div");
    let q = "",
      seq = 0;
    const input = field("Pet, responsável, telefone ou código", "", (v) => {
      q = v;
    });
    const search = async () => {
      const n = ++seq,
        r = await api("pacientes?q=" + encodeURIComponent(q));
      if (n !== seq) return;
      results.replaceChildren(
        table(
          ["Paciente", "Responsável", "Selecionar"],
          r.linhas.map((x) => [
            x.pet.nome,
            x.cliente.nome,
            button("Selecionar", () => {
              d.close();
              return onselect(x);
            }),
          ]),
        ),
      );
    };
    d.append(actions(input, button("Buscar", search)), results);
    await search();
  }
  async function iniciarAtendimento(petId, agendamentoId) {
    if (agendamentoId) {
      const r = await api("atendimentos", {
        method: "POST",
        body: {
          agendamentoId: Number(agendamentoId),
          chave: "agenda:" + agendamentoId,
        },
      });
      return C.editor(r.id);
    }
    if (!petId) return selectPatient((p) => iniciarAtendimento(p.pet.id));
    const p = await api("pacientes/" + petId),
      d = dialog("Novo atendimento · " + p.pet.nome);
    const b = {
      chave: crypto.randomUUID(),
      petId: Number(petId),
      data: hoje(),
      hora: new Intl.DateTimeFormat("en-GB", {
        timeZone: "America/Sao_Paulo",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(new Date()),
    };
    d.append(
      E(
        "p",
        "O atendimento será registrado na agenda oficial. A finalização clínica não gera cobrança.",
        { class: "cl-muted" },
      ),
      grid(
        field("Data", b.data, (v) => (b.data = v), { type: "date" }),
        field("Horário", b.hora, (v) => (b.hora = v), { type: "time" }),
      ),
      button(
        "Iniciar atendimento",
        async () => {
          const r = await api("atendimentos", { method: "POST", body: b });
          d.close();
          await C.editor(r.id);
        },
        true,
      ),
    );
  }
  async function escolherContexto(fn, petId) {
    const pick = async (p) => {
      const history = await api("registros?tipo=consulta&petId=" + p.pet.id),
        d = dialog("Atendimento do paciente · " + p.pet.nome);
      d.append(
        E("p", "Selecione o atendimento ao qual deseja vincular o registro."),
      );
      for (const x of history.linhas)
        d.append(
          button(
            "#" +
              x.indice.agendamento_id +
              " · " +
              data(x.dataEmissao) +
              " · " +
              (labels[x.estado] || x.estado),
            async () => {
              d.close();
              await fn(x.id);
            },
          ),
        );
      d.append(
        button(
          "Registrar novo atendimento clínico",
          async () => {
            const r = await api("atendimentos", {
              method: "POST",
              body: { petId: p.pet.id, chave: crypto.randomUUID() },
            });
            d.close();
            await fn(r.id);
          },
          true,
        ),
      );
    };
    if (petId) {
      const p = await api("pacientes/" + petId);
      return pick(p);
    }
    return selectPatient(pick);
  }
  async function registrosPet(target, petId, tipo, pagina = 1) {
    const r = await api(
      "registros?petId=" + petId + "&tipo=" + tipo + "&pagina=" + pagina,
    );
    target.replaceChildren(
      table(
        ["Data", "Registro", "Situação", "Ações"],
        r.linhas.map((x) => [
          data(x.dataEmissao || x.indice.data),
          x.dados?.nome || labels[x.indice.tipo] || x.indice.tipo,
          tag(x.estado),
          button("Abrir", () => C.verRegistro(x.id)),
        ]),
      ),
    );
    paginate(target, r, (p) => registrosPet(target, petId, tipo, p));
  }
  function fotoPet(p) {
    const box = E("span", p.nome?.[0] || "♧", { class: "cl-pet-avatar" });
    if (p.foto_url) {
      try {
        const url = new URL(p.foto_url, location.origin);
        const apiOrigin = new URL(base, location.origin).origin;
        if (
          [location.origin, apiOrigin].includes(url.origin) &&
          url.pathname.startsWith("/uploads/")
        ) {
          const img = E("img", null, {
            src: url.href,
            alt: "Foto de " + p.nome,
            loading: "lazy",
            width: "64",
            height: "64",
          });
          img.onerror = () => img.remove();
          box.replaceChildren(img);
        }
      } catch {}
    }
    return box;
  }
  async function timeline(target, petId, page = 1, filters = {}) {
    target.replaceChildren(E("p", "Carregando prontuário…"));
    const r = await api(
        "registros?petId=" +
          petId +
          "&pagina=" +
          page +
          "&" +
          new URLSearchParams(filters),
      ),
      box = E("div", null, { class: "cl-timeline" });
    for (const x of r.linhas) {
      const n = E("article");
      n.append(
        actions(E("strong", labels[x.indice.tipo] || x.tipo), tag(x.estado)),
        E(
          "p",
          data(x.dataEmissao) +
            " · " +
            (x.profissional?.nome || "Autoria não registrada"),
        ),
      );
      const summary =
        x.dados?.nome ||
        x.dados?.descricao ||
        x.dados?.motivo ||
        x.dados?.anamnese?.queixa ||
        x.dados?.titulo ||
        "";
      if (summary) n.append(E("p", summary, { class: "cl-content" }));
      n.append(
        button("Ver detalhes", () =>
          x.indice.tipo === "consulta"
            ? C.editor(x.indice.controle_id)
            : C.verRegistro(x.id),
        ),
      );
      box.append(n);
    }
    target.replaceChildren(
      actions(
        button("Novo atendimento", () => iniciarAtendimento(petId), true),
        button("Histórico anterior", () => historicoAnterior(petId)),
        button("Exportar prontuário", () => C.exportarProntuario(petId)),
      ),
      box,
    );
    const controls = actions(
      field("Tipo", filters.tipo || "", (v) => (filters.tipo = v), {
        options: [
          ["", "Todos"],
          ...[
            "consulta",
            "exame",
            "vacina",
            "evolucao",
            "retorno",
            "peso",
            "documento",
            "retificacao",
          ].map((k) => [k, labels[k] || k]),
        ],
      }),
      field("De", filters.inicio || "", (v) => (filters.inicio = v), {
        type: "date",
      }),
      field("Até", filters.fim || "", (v) => (filters.fim = v), {
        type: "date",
      }),
      button("Filtrar", () =>
        timeline(
          target,
          petId,
          1,
          Object.fromEntries(Object.entries(filters).filter(([k, v]) => v)),
        ),
      ),
    );
    target.prepend(controls);
    if (!r.total)
      target.append(
        E(
          "p",
          "Ainda não há registros clínicos nesta central. O histórico anterior permanece disponível.",
          { class: "cl-empty" },
        ),
      );
    paginate(target, r, (p) => timeline(target, petId, p, filters));
  }
  async function historicoAnterior(petId, page = 1) {
    const d = dialog("Histórico clínico e estético anterior"),
      r = await api("pacientes/" + petId + "/anterior?pagina=" + page);
    for (const ag of r.linhas) {
      const n = card(
        "#" + ag.id + " · " + data(ag.dataAgendamento),
        ag.servico,
      );
      for (const entry of ag.prontuario) {
        n.append(
          E("h3", entry.tipo || "Registro"),
          E("p", String(entry.conteudo || "").replace(/<[^>]*>/g, ""), {
            class: "cl-content",
          }),
        );
        if (entry.arquivos?.length)
          n.append(
            link(
              "Abrir anexos no atendimento oficial",
              "/agendamento-detalhes.html?id=" + ag.id,
            ),
          );
      }
      n.append(
        link(
          "Ver atendimento original",
          "/agendamento-detalhes.html?id=" + ag.id,
        ),
      );
      d.append(n);
    }
    paginate(d, r, (p) => {
      d.close();
      return historicoAnterior(petId, p);
    });
  }
  async function patient(petId, target) {
    const p = await api("pacientes/" + petId);
    target.replaceChildren();
    const head = card(p.pet.nome + " · #" + p.pet.id);
    head.prepend(fotoPet(p.pet));
    head.append(
      E(
        "p",
        [p.pet.especie, p.pet.raca, p.cliente.nome].filter(Boolean).join(" · "),
      ),
    );
    const alergia =
      p.alergiasEstado === "desconhecida"
        ? "Informação sobre alergias ainda não fornecida"
        : p.alergiasEstado === "nenhuma"
          ? "Nenhuma alergia conhecida — informação registrada"
          : "Alergia registrada: " +
            (p.perfil.alergias || p.pet.alergias || "Consulte o prontuário");
    head.append(
      E("p", alergia, { class: "cl-note" }),
      actions(
        button("Novo atendimento", () => iniciarAtendimento(petId), true),
        link("Editar cadastro oficial", "/pets/cadastro-pet.html?id=" + petId),
        button("Alertas e resumo clínico", () => C.perfil(petId, p)),
      ),
    );
    target.append(head);
    const details = grid(card("Dados cadastrais"), card("Acompanhamento"));
    details.children[0].append(
      E("p", "Responsável: " + p.cliente.nome),
      E("p", "Nascimento: " + data(p.pet.data_nascimento)),
      E("p", "Espécie: " + (p.pet.especie || "Não informada")),
      E("p", "Raça: " + (p.pet.raca || "Não informada")),
    );
    details.children[1].append(
      E("p", p.perfil.condicoes || "Condições clínicas ainda não registradas"),
      E(
        "p",
        "Medicações registradas: " +
          (p.perfil.medicacoes || "Informação não fornecida"),
      ),
    );
    for (const a of p.proximos)
      details.children[1].append(
        link(
          data(a.dataAgendamento) + " · " + a.servico,
          "/agendamento-detalhes.html?id=" + a.id,
        ),
      );
    target.append(details);
    const plans = card("Planos e contratos ativos");
    if (p.contratos.length) {
      for (const contrato of p.contratos)
        plans.append(
          E(
            "p",
            "Contrato " +
              contrato.id.slice(0, 8) +
              " · " +
              contrato.estado +
              " · até " +
              data(contrato.fim),
          ),
        );
      plans.append(
        link("Gerenciar planos e saldos", "/atendimento/planos-pacotes.html"),
      );
    } else plans.append(E("p", "Nenhum contrato ativo registrado."));
    target.append(plans);
    const weights = await api(
      "registros?petId=" + petId + "&tipo=peso&limite=100",
    );
    const pesoCard = card("Evolução do peso");
    const points = weights.linhas
      .filter((x) => Number(x.dados?.peso) > 0)
      .reverse();
    if (points.length) {
      const values = points.map((x) => Number(x.dados.peso)),
        min = Math.min(...values),
        max = Math.max(...values),
        range = Math.max(max - min, 1);
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 600 150");
      svg.setAttribute("role", "img");
      svg.setAttribute(
        "aria-label",
        "Evolução do peso: " + values.join(", ") + " kg",
      );
      const line = document.createElementNS(svg.namespaceURI, "polyline");
      line.setAttribute(
        "points",
        values
          .map(
            (v, i) =>
              20 +
              (i * 560) / Math.max(values.length - 1, 1) +
              "," +
              (130 - ((v - min) * 110) / range),
          )
          .join(" "),
      );
      line.setAttribute("fill", "none");
      line.setAttribute("stroke", "var(--cl-primary,#e99122)");
      line.setAttribute("stroke-width", "3");
      svg.append(line);
      pesoCard.append(
        svg,
        table(
          ["Data", "Peso (kg)"],
          points.map((x) => [
            data(x.dataEmissao || x.indice.data),
            String(x.dados.peso),
          ]),
        ),
      );
    } else
      pesoCard.append(
        E(
          "p",
          "Nenhuma medição clínica persistida. Os pesos anteriores continuam no perfil original.",
        ),
      );
    target.append(pesoCard);
    const timelineBox = card("Prontuário");
    target.append(timelineBox);
    await timeline(timelineBox, petId);
  }
  const C = {
    E,
    api,
    button,
    field,
    card,
    grid,
    actions,
    dialog,
    table,
    tag,
    labels,
    data,
    hoje,
    paginate,
    download,
    pdf,
    toast,
    selectPatient,
    iniciarAtendimento,
    escolherContexto,
    timeline,
    patient,
    registrosPet,
    fotoPet,
    base,
  };
  window.PetHubClinica = C;
  const root = document.getElementById("clinica-root");
  if (!root) return;
  let view,
    section = new URLSearchParams(location.search).get("secao") || "central",
    page = 1,
    query = "";
  async function nav() {
    root.replaceChildren();
    const n = E("nav", null, {
      class: "cl-nav",
      "aria-label": "Navegação clínica",
    });
    for (const [id, label] of [
      ["central", "Visão geral"],
      ["prontuarios", "Prontuários"],
      ["prevencao", "Vacinas e protocolos"],
      ["exames", "Exames"],
      ["retornos", "Retornos"],
      ["documentos", "Documentos"],
      ["cadastros", "Cadastros"],
      ["config", "Configurações"],
    ])
      n.append(
        E("a", label, {
          href: "/clinica/index.html?secao=" + id,
          class: section === id ? "active" : "",
        }),
      );
    root.append(n);
    view = E("div");
    root.append(view);
    try {
      const cfg = await api("status");
      if (cfg.config?.cor)
        root.style.setProperty("--cl-primary", cfg.config.cor);
      if (!C.editor)
        await new Promise((res, rej) => {
          const script = E("script", null, {
            src: "/clinica/editor.js?v=20261206-clinica21",
          });
          script.onload = res;
          script.onerror = rej;
          document.head.append(script);
        });
      await render();
    } catch (e) {
      view.replaceChildren(E("p", e.message, { class: "cl-error" }));
    }
  }
  function head(title, description, buttons = []) {
    const n = E("header", null, { class: "cl-head" }),
      titles = E("div");
    titles.append(E("h1", title), E("p", description));
    n.append(titles, actions(...buttons));
    view.append(n);
  }
  async function render() {
    view.replaceChildren();
    const args = new URLSearchParams(location.search);
    if (args.get("agendamentoId")) {
      head(
        "Atendimento clínico",
        "Os registros pertencem ao prontuário oficial.",
      );
      return iniciarAtendimento(null, args.get("agendamentoId"));
    }
    if (args.get("petId") && section === "prontuarios")
      return patient(args.get("petId"), view);
    if (section === "central") {
      head(
        "Central Clínica",
        "Acompanhe a rotina veterinária da sua empresa.",
        [button("＋ Novo atendimento", () => iniciarAtendimento(), true)],
      );
      let inicio = args.get("inicio") || hoje(),
        fim = args.get("fim") || hoje(),
        profissional = "";
      const vets = await api("profissionais");
      const box = card(),
        results = E("div");
      box.append(
        actions(
          field("De", inicio, (v) => (inicio = v), { type: "date" }),
          field("Até", fim, (v) => (fim = v), { type: "date" }),
          field("Veterinário", profissional, (v) => (profissional = v), {
            options: [["", "Todos"], ...vets.map((p) => [p.nome, p.nome])],
          }),
          button("Atualizar", load),
        ),
      );
      view.append(box, results);
      async function load() {
        const r = await api(
            "central?inicio=" +
              inicio +
              "&fim=" +
              fim +
              "&profissional=" +
              encodeURIComponent(profissional) +
              (args.get("situacaoAgenda")
                ? "&situacao=" + args.get("situacaoAgenda")
                : ""),
          ),
          stats = E("div", null, { class: "cl-stats" });
        for (const [k, label, dest] of [
          ["consultas", "Consultas do período", "prontuarios"],
          ["aguardando", "Aguardando atendimento", "prontuarios"],
          ["andamento", "Em andamento", "prontuarios"],
          ["finalizados", "Finalizados", "prontuarios"],
          ["vacinasProximas", "Prevenções a vencer", "prevencao"],
          ["vacinasAtrasadas", "Prevenções atrasadas", "prevencao"],
          ["exames", "Exames pendentes", "exames"],
          ["retornos", "Retornos recomendados", "retornos"],
        ]) {
          const b = button("", () => {
            const p = new URLSearchParams({ secao: dest });
            if (k === "vacinasProximas") p.set("vencimento", "proximas");
            if (k === "vacinasAtrasadas") p.set("vencimento", "atrasadas");
            if (
              ["consultas", "aguardando", "andamento", "finalizados"].includes(
                k,
              )
            ) {
              p.set("secao", "central");
              p.set("situacaoAgenda", k);
              p.set("inicio", inicio);
              p.set("fim", fim);
            }
            if (k === "exames") p.set("estado", "pendentes");
            location.href = "/clinica/index.html?" + p;
          });
          b.className = "cl-stat";
          b.append(E("strong", r.indicadores[k]), E("span", label));
          stats.append(b);
        }
        const agenda = card("Atendimentos do período");
        agenda.append(
          table(
            [
              "Horário",
              "Paciente",
              "Atendimento",
              "Profissional",
              "Situação",
              "Ação",
            ],
            r.agenda.map((a) => [
              String(a.horario).slice(0, 5),
              (a.petNome || "#" + a.petId) +
                (a.tutorNome ? " · " + a.tutorNome : ""),
              a.servico,
              a.profissional || "Não informado",
              a.status,
              button("Abrir atendimento", () => iniciarAtendimento(null, a.id)),
            ]),
          ),
        );
        results.replaceChildren(stats, agenda);
      }
      await load();
    } else if (section === "prontuarios") {
      head(
        "Central de prontuários",
        "Localize pacientes e consulte o histórico unificado.",
        [button("Novo atendimento", () => iniciarAtendimento(), true)],
      );
      const controls = card(),
        result = E("div"),
        vets = await api("profissionais"),
        filters = {};
      controls.append(
        actions(
          field("Espécie", "", (v) => (filters.especie = v)),
          field("Raça", "", (v) => (filters.raca = v)),
          field("Veterinário", "", (v) => (filters.profissionalId = v), {
            options: [["", "Todos"], ...vets.map((x) => [x.id, x.nome])],
          }),
          field("De", "", (v) => (filters.inicio = v), { type: "date" }),
          field("Até", "", (v) => (filters.fim = v), { type: "date" }),
          field("Ordem", "asc", (v) => (filters.ordem = v), {
            options: [
              ["asc", "A–Z"],
              ["desc", "Z–A"],
            ],
          }),
        ),
      );
      controls.append(
        actions(
          field(
            "Pet, responsável, telefone ou código",
            query,
            (v) => (query = v),
          ),
          button("Buscar", () => load(1)),
        ),
      );
      view.append(controls, result);
      async function load(page) {
        const r = await api(
          "pacientes?q=" +
            encodeURIComponent(query) +
            "&pagina=" +
            page +
            "&" +
            new URLSearchParams(
              Object.fromEntries(Object.entries(filters).filter(([k, v]) => v)),
            ),
        );
        result.replaceChildren(
          table(
            [
              "Foto",
              "Paciente",
              "Espécie / raça",
              "Responsável",
              "Último registro",
              "Próximo retorno",
              "Alertas",
              "Ações",
            ],
            r.linhas.map((x) => [
              fotoPet(x.pet),
              x.pet.nome + " · #" + x.pet.id,
              [x.pet.especie, x.pet.raca].filter(Boolean).join(" · "),
              x.cliente.nome,
              data(x.ultimoRegistro),
              data(x.proximoRetorno),
              x.alertas?.alergias ||
                x.alertas?.condicoes ||
                (x.alertas?.alergiasEstado === "nenhuma"
                  ? "Nenhuma alergia conhecida"
                  : "Informações ainda não fornecidas"),
              actions(
                button("Abrir prontuário", () => {
                  location.href =
                    "/clinica/index.html?secao=prontuarios&petId=" + x.pet.id;
                }),
                button(
                  "Novo atendimento",
                  () => iniciarAtendimento(x.pet.id),
                  true,
                ),
              ),
            ]),
          ),
        );
        paginate(result, r, load);
      }
      await load(1);
    } else if (["exames", "retornos", "prevencao"].includes(section)) {
      const tipo =
        section === "exames"
          ? "exame"
          : section === "retornos"
            ? "retorno"
            : "vacina";
      head(
        section === "exames"
          ? "Exames"
          : section === "retornos"
            ? "Retornos veterinários"
            : "Vacinas e protocolos",
        "Registros reais vinculados ao paciente e ao atendimento.",
        [
          button(
            section === "exames"
              ? "Solicitar exame"
              : section === "retornos"
                ? "Novo retorno"
                : "Registrar aplicação",
            () => escolherContexto((id) => C.novoRegistro(tipo, id)),
            true,
          ),
        ],
      );
      const result = E("div"),
        filters = card();
      let filterState = args.get("estado") || "",
        filterInicio = args.get("inicio") || "",
        filterFim = args.get("fim") || "",
        due = args.get("vencimento") || "";
      filters.append(
        actions(
          field("Situação", filterState, (v) => (filterState = v), {
            options: [
              ["", "Todas"],
              ...[
                "solicitado",
                "aguardando",
                "recebido",
                "revisado",
                "pendente",
                "agendado",
                "realizado",
                "cancelado",
                "registrado",
                "historico",
              ].map((v) => [v, labels[v] || v]),
            ],
          }),
          field("De", filterInicio, (v) => (filterInicio = v), {
            type: "date",
          }),
          field("Até", filterFim, (v) => (filterFim = v), { type: "date" }),
          button("Filtrar", () => load(1)),
        ),
      );
      view.append(filters, result);
      let selected = tipo;
      if (section === "prevencao")
        view.insertBefore(
          actions(
            ...[
              ["vacina", "Vacinas"],
              ["vermifugo", "Vermífugos"],
              ["antiparasitario", "Antiparasitários"],
              ["protocolo", "Protocolos vinculados"],
            ].map(([k, l]) =>
              button(l, () => {
                selected = k;
                return load(1);
              }),
            ),
            button("Vincular protocolo", () =>
              escolherContexto((id) => C.novoRegistro("protocolo", id)),
            ),
          ),
          result,
        );
      async function load(p) {
        const params = new URLSearchParams({ tipo: selected, pagina: p });
        if (args.get("petId")) params.set("petId", args.get("petId"));
        if (filterState) params.set("estado", filterState);
        if (filterInicio) params.set("inicio", filterInicio);
        if (filterFim) params.set("fim", filterFim);
        if (due) params.set("vencimento", due);
        const r = await api("registros?" + params);
        result.replaceChildren(
          table(
            [
              "Data",
              "Paciente",
              "Registro",
              "Próxima data",
              "Situação",
              "Ações",
            ],
            r.linhas.map((x) => [
              data(x.dataEmissao),
              x.petNome || "#" + x.indice.pet_id,
              x.dados?.nome || x.dados?.motivo || labels[x.indice.tipo],
              data(x.indice.proxima_data),
              tag(x.estado),
              button("Abrir", () => C.verRegistro(x.id)),
            ]),
          ),
        );
        paginate(result, r, load);
      }
      await load(1);
    } else if (section === "documentos") {
      head(
        "Documentos e receituários",
        "Documentos preservados por paciente e profissional.",
        [
          button(
            "Novo documento",
            () => escolherContexto((id) => C.documento(id)),
            true,
          ),
        ],
      );
      const r = await api(
        "documentos?pagina=" +
          page +
          (args.get("petId") ? "&petId=" + args.get("petId") : ""),
      );
      view.append(
        table(
          ["Documento", "Paciente", "Emissão", "Compartilhado", "Ações"],
          r.linhas.map((x) => [
            x.tipo,
            "#" + x.pet_id,
            data(x.createdAt),
            x.compartilhado ? "Sim" : "Não",
            actions(
              button("Visualizar PDF", () =>
                pdf("documentos/" + x.id + "/pdf"),
              ),
              button(
                x.compartilhado
                  ? "Retirar do aplicativo"
                  : "Liberar no aplicativo",
                async () => {
                  await api("documentos/" + x.id + "/compartilhar", {
                    method: "PUT",
                    body: { compartilhado: !x.compartilhado },
                  });
                  await render();
                },
              ),
            ),
          ]),
        ),
      );
      paginate(view, r, (p) => {
        page = p;
        return render();
      });
    } else if (section === "cadastros") {
      head(
        "Cadastros clínicos",
        "Cadastros personalizados da sua empresa. Os catálogos anteriores continuam disponíveis.",
      );
      view.append(
        actions(
          link("Medicamentos do ERP", "/item/clinica/medicamentos.html"),
          link("Vacinas do ERP", "/item/clinica/vacina.html"),
          link("Periodicidades do ERP", "/item/clinica/periodicidade.html"),
        ),
      );
      for (const [tipo, title] of [
        ["medicamento", "Medicamentos personalizados"],
        ["vacina", "Vacinas"],
        ["periodicidade", "Periodicidades"],
        ["protocolo", "Protocolos personalizados"],
        ["modelo", "Modelos de documentos"],
      ]) {
        const box = card(title),
          r = await api("cadastros?tipo=" + tipo);
        box.append(
          button("Novo cadastro", () => C.cadastro(tipo, null, render), true),
          table(
            ["Descrição", "Situação", "Ação"],
            r.linhas.map((x) => [
              x.nome,
              x.ativo ? "Ativo" : "Inativo",
              button("Editar", () => C.cadastro(tipo, x, render)),
            ]),
          ),
        );
        view.append(box);
      }
    } else if (section === "config") {
      head(
        "Configurações clínicas",
        "Configure a identificação profissional e as automações da empresa.",
      );
      await C.configuracoes(view);
    }
  }
  C.atualizar = render;
  document.addEventListener("DOMContentLoaded", () => nav(), { once: true });
  if (document.readyState !== "loading") nav();
})();
