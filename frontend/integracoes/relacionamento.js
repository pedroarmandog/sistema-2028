(() => {
  "use strict";
  const root = document.querySelector("#relacionamento"),
    admin = document.body.dataset.relAdmin === "1",
    base = admin ? "/api/admin/relacionamento" : "/api/relacionamento";
  const el = (tag, text, attrs = {}) => {
      const n = document.createElement(tag);
      if (text != null) n.textContent = text;
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
      return n;
    },
    box = (title) => {
      const n = el("section", null, { class: "panel" });
      n.append(el("h2", title));
      return n;
    };
  const feedback = (m, err = false) => {
    const n = document.querySelector("#rel-feedback");
    n.textContent = m;
    n.className = err ? "notice error" : "notice";
    n.hidden = false;
  };
  async function api(path, b, method = b ? "POST" : "GET") {
    const h = { "X-PetHub-Relacionamento": "1" };
    if (b) h["Content-Type"] = "application/json";
    if (admin) {
      const t = document.cookie
        .split("; ")
        .find((x) => x.startsWith("admin_token="))
        ?.slice(12);
      if (t) h.Authorization = "Bearer " + decodeURIComponent(t);
    }
    const r = await fetch(base + path, {
      credentials: "include",
      method,
      headers: h,
      body: b ? JSON.stringify(b) : undefined,
    });
    const data = await r.json().catch(() => ({ erro: "Resposta inválida." }));
    if (!r.ok) throw Error(data.erro || data.error || "Operação indisponível.");
    return data;
  }
  const btn = (text, fn) => {
    const b = el("button", text, { type: "button" });
    b.onclick = async () => {
      b.disabled = true;
      try {
        await fn();
      } catch (e) {
        feedback(e.message, true);
      } finally {
        b.disabled = false;
      }
    };
    return b;
  };
  function campo(root, label, value = "", type = "text") {
    const l = el("label", label),
      i = el(
        type === "textarea" ? "textarea" : "input",
        null,
        type === "textarea" ? {} : { type },
      );
    if (type === "checkbox") i.checked = !!value;
    else i.value = value ?? "";
    l.append(i);
    root.append(l);
    return i;
  }
  function select(root, label, opts, value) {
    const l = el("label", label),
      n = el("select");
    for (const [v, t] of opts) n.append(el("option", t, { value: v }));
    if (value !== undefined) n.value = value;
    l.append(n);
    root.append(l);
    return n;
  }
  function table(root, heads, rows) {
    const wrap = el("div", null, { class: "rel-table" }),
      t = el("table"),
      tr = el("tr");
    for (const h of heads) tr.append(el("th", h));
    t.append(tr);
    for (const row of rows) {
      const r = el("tr");
      for (const c of row) {
        const td = el("td");
        td.append(c instanceof Node ? c : el("span", String(c ?? "")));
        r.append(td);
      }
      t.append(r);
    }
    wrap.append(t);
    root.append(wrap);
  }
  let status,
    segmento = null,
    excluidos = new Set();
  const labels = {
    produto: "Produto (ID ou nome)",
    marca: "Marca",
    categoria: "Categoria",
    nunca_comprou_produto: "Nunca comprou produto (ID ou nome)",
    deixou_produto: "Interrompeu compra (ID ou nome)",
    compras: "Quantidade de compras",
    quantidade: "Quantidade de itens",
    frequencia_dias: "Intervalo médio de compras (dias)",
    gasto: "Valor gasto",
    ticket: "Ticket médio",
    dias_sem_compra: "Dias sem compra",
    servico: "Serviço realizado",
    frequencia_servico: "Quantidade de atendimentos",
    banhos_avulsos: "Banhos avulsos",
    dias_sem_atendimento: "Dias sem atendimento",
    pacote_ativo: "Pacote ativo",
    pacote_vencido: "Pacote vencido",
    nao_renovou: "Não renovou pacote",
    dias_vencer_pacote: "Dias para vencer pacote",
    grupo: "Grupo do cliente",
    especie: "Espécie",
    raca: "Raça",
    porte: "Porte",
    aniversario_cliente_mes: "Aniversário tutor (mês)",
    aniversario_pet_mes: "Aniversário pet (mês)",
    ativo: "Cliente ativo",
  };
  async function segmentacoes() {
    root.replaceChildren();
    const panel = box("Segmentação de clientes"),
      form = el("div"),
      nome = campo(form, "Nome da segmentação", "Novo público"),
      inicio = campo(form, "Início do período", "", "date"),
      fim = campo(form, "Fim do período", "", "date"),
      modo = select(form, "Combinar filtros", [
        ["E", "Todas as condições (E)"],
        ["OU", "Qualquer condição (OU)"],
      ]);
    const rules = el("div"),
      regras = [];
    function add() {
      const r = el("div", null, { class: "rel-regra" }),
        c = select(
          r,
          "Filtro",
          status.filtros.map((x) => [x, labels[x] || x]),
        ),
        o = select(r, "Operador", [
          ["igual", "Igual"],
          ["contem", "Contém"],
          ["minimo", "No mínimo"],
          ["maximo", "No máximo"],
        ]),
        v = campo(r, "Valor", ""),
        dias = campo(r, "Dias sem comprar (apenas interrupção)", 60, "number");
      r.append(
        btn("Remover", () => {
          r.remove();
          regras.splice(regras.indexOf(row), 1);
        }),
      );
      const row = { c, o, v, dias };
      regras.push(row);
      rules.append(r);
    }
    add();
    form.append(rules, btn("Adicionar filtro", add));
    const out = el("div");
    panel.append(
      form,
      btn("Encontrar e salvar público", async () => {
        const filtros = {
          modo: modo.value,
          regras: regras.map((r) => ({
            campo: r.c.value,
            operador: r.o.value,
            valor: [
              "ativo",
              "pacote_ativo",
              "pacote_vencido",
              "nao_renovou",
            ].includes(r.c.value)
              ? r.v.value === "true" || r.v.value.toLowerCase() === "sim"
              : r.v.value,
            ...(r.c.value === "deixou_produto"
              ? { dias: Number(r.dias.value) }
              : {}),
          })),
          ...(inicio.value ? { inicio: inicio.value } : {}),
          ...(fim.value ? { fim: fim.value } : {}),
        };
        segmento = await api("/segmentacoes", { nome: nome.value, filtros });
        excluidos = new Set();
        renderResults(out, segmento);
      }),
      out,
    );
    root.append(panel);
    const saved = box("Segmentações salvas");
    const rows = await api("/segmentacoes");
    for (const r of rows)
      saved.append(
        btn(r.nome, async () => {
          segmento = await api("/segmentacoes/" + r.id + "/atualizar", {});
          excluidos = new Set();
          renderResults(out, segmento);
        }),
      );
    root.append(saved);
  }
  function renderResults(out, r) {
    out.replaceChildren();
    out.append(
      el(
        "p",
        `${r.quantidade} clientes encontrados; ${r.elegiveis} elegíveis. ID: ${r.id}`,
      ),
      el("p", r.avisos.join(" ")),
    );
    let pagina = 0;
    const list = el("div");
    const show = () => {
      list.replaceChildren();
      table(
        list,
        [
          "Selecionar",
          "Cliente",
          "Inclusão",
          "Última compra",
          "Produtos / marcas",
          "Quantidade",
          "Valor",
          "Elegibilidade",
        ],
        r.registros.slice(pagina * 100, pagina * 100 + 100).map((x) => {
          const check = el("input", null, { type: "checkbox" });
          check.checked = !excluidos.has(x.cliente_id);
          check.onchange = () =>
            check.checked
              ? excluidos.delete(x.cliente_id)
              : excluidos.add(x.cliente_id);
          return [
            check,
            x.nome,
            x.criterios.map((k) => labels[k] || k).join(", "),
            x.ultima_compra || "Sem compra",
            x.produtos.join(", ") + " / " + x.marcas.join(", "),
            x.quantidade,
            Number(x.valor_gasto).toFixed(2),
            x.elegivel ? "Elegível" : x.motivo_elegibilidade,
          ];
        }),
      );
    };
    out.append(
      list,
      btn("Anterior", () => {
        pagina = Math.max(0, pagina - 1);
        show();
      }),
      btn("Próximos", () => {
        if ((pagina + 1) * 100 < r.quantidade) pagina++;
        show();
      }),
      btn("Atualizar público", async () => {
        segmento = await api("/segmentacoes/" + r.id + "/atualizar", {});
        excluidos = new Set();
        renderResults(out, segmento);
      }),
      btn("Exportar CSV", async () => {
        const resp = await fetch(base + "/segmentacoes/" + r.id + "/exportar", {
          credentials: "include",
        });
        if (!resp.ok) throw Error("Exportação não autorizada.");
        const a = el("a", null, {
          download: "segmentacao.csv",
          href: URL.createObjectURL(await resp.blob()),
        });
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      }),
      btn("Criar campanha com público selecionado", () => novaCampanha(r)),
    );
    show();
  }
  function novaCampanha(seg) {
    root.replaceChildren();
    const p = box("Preparar campanha"),
      nome = campo(p, "Nome da campanha", "Campanha comercial"),
      texto = campo(
        p,
        "Mensagem (variáveis: {nome_cliente}, {nome_tutor}, {nome_empresa})",
        "",
        "textarea",
      ),
      data = campo(p, "Agendar envio (opcional)", "", "datetime-local"),
      arquivo = campo(p, "Imagem (PNG, JPEG ou WebP, até 8 MB)", "", "file");
    arquivo.accept = "image/png,image/jpeg,image/webp";
    const chave = crypto.randomUUID();
    p.append(
      btn("Salvar rascunho", async () => {
        let imagem;
        if (arquivo.files[0]) {
          if (arquivo.files[0].size > 8e6) throw Error("Máximo de 8 MB.");
          const base64 = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(arquivo.files[0]);
          });
          imagem = (await api("/imagem", { base64 })).url;
        }
        const r = await api("/campanhas", {
          chave,
          segmentacao_id: seg.id,
          nome: nome.value,
          texto: texto.value,
          ...(imagem ? { imagem } : {}),
          ...(data.value
            ? { data_agendada: new Date(data.value).toISOString() }
            : {}),
        });
        if (excluidos.size)
          await api(
            "/campanhas/" + r.id,
            { excluidos: [...excluidos] },
            "PATCH",
          );
        await campanha(r.id);
      }),
    );
    root.append(p);
  }
  async function campanhas() {
    root.replaceChildren();
    const p = box("Campanhas preparadas");
    for (const c of await api("/campanhas"))
      p.append(
        btn(
          `Campanha #${c.campanha_id} · ${c.estado} · versão ${c.versao}`,
          () => campanha(c.id),
        ),
      );
    root.append(p);
  }
  async function campanha(id) {
    const c = await api("/campanhas/" + id);
    root.replaceChildren();
    const p = box(c.nome),
      nome = campo(p, "Nome", c.nome),
      texto = campo(p, "Mensagem", c.texto, "textarea");
    p.append(
      el(
        "p",
        `Estado: ${c.estado}. Versão ${c.versao}. ${c.elegiveis} elegíveis. ${c.aprovada ? "Aprovada." : "Aprovação pendente."}`,
      ),
    );
    p.append(
      el(
        "p",
        `Origem: ${c.origem} · WhatsApp: ${c.status_whatsapp}. ${(c.impedimentos || []).join(" ")}`,
      ),
    );
    for (const v of c.previas || []) p.append(el("pre", v.mensagem));
    if (c.imagem && c.imagem.startsWith("/uploads/"))
      p.append(
        el("img", null, {
          src: c.imagem,
          alt: "Imagem da campanha",
          class: "rel-imagem",
        }),
      );
    p.append(el("p", c.aviso));
    table(p, ["Estado de envio", "Quantidade"], Object.entries(c.contagem));
    table(
      p,
      ["Cliente", "Elegibilidade", "Ação"],
      c.publico.map((x) => [
        x.nome,
        x.elegivel ? "Elegível" : x.motivo,
        btn("Remover destinatário", async () => {
          const atuais = c.publico
            .filter((y) => y.cliente_id !== x.cliente_id)
            .map((y) => y.cliente_id);
          const todos = c.publico.map((y) => y.cliente_id);
          await api(
            "/campanhas/" + id,
            {
              excluidos: [
                ...new Set([
                  ...(c.excluidos || []),
                  ...todos.filter((i) => !atuais.includes(i)),
                ]),
              ],
            },
            "PATCH",
          );
          await campanha(id);
        }),
      ]),
    );
    p.append(
      btn("Salvar alterações e invalidar aprovação", async () => {
        await api(
          "/campanhas/" + id,
          { nome: nome.value, texto: texto.value },
          "PATCH",
        );
        await campanha(id);
      }),
    );
    const confirmar = campo(
      p,
      "Revisei a mensagem, imagem, público e agendamento e autorizo esta versão.",
      false,
      "checkbox",
    );
    p.append(
      btn("Aprovar esta versão", async () => {
        if (!confirmar.checked)
          throw Error("Confirme a revisão antes de aprovar.");
        await api("/campanhas/" + id + "/aprovar", {
          confirmar: true,
          hash: c.hash,
          versao: c.versao,
        });
        await campanha(id);
      }),
      btn("Executar campanha aprovada", async () => {
        await api("/campanhas/" + id + "/executar", {});
        await campanha(id);
      }),
      btn("Cancelar pendências", async () => {
        await api("/campanhas/" + id + "/cancelar", {});
        await campanha(id);
      }),
      btn("Atualizar situação", () => campanha(id)),
    );
    table(
      p,
      ["Envio", "Estado real", "Erro"],
      c.envios.map((e) => [e.id, e.status, e.erro || ""]),
    );
    root.append(p);
  }
  async function automacoes() {
    root.replaceChildren();
    const data = await api("/automacoes"),
      p = box("Mensagens automáticas de atendimento e pacotes");
    p.append(
      el(
        "p",
        "Pet pronto para retirada continua na automação já existente em Marketing. Os novos eventos iniciam desativados. Lembretes de renovação antigos têm prioridade para evitar duplicidade.",
      ),
      el(
        "p",
        "Variáveis: " + data.variaveis.map((v) => "{" + v + "}").join(", "),
      ),
    );
    for (const m of data.modelos.filter(
      (m) => m.tipo !== "atendimento_finalizado",
    )) {
      const c = box(m.titulo),
        ativo = campo(c, "Ativar automação", m.ativo, "checkbox"),
        texto = campo(c, "Mensagem", m.conteudo, "textarea"),
        cfg =
          typeof m.configuracaoEnvio === "string"
            ? JSON.parse(m.configuracaoEnvio)
            : m.configuracaoEnvio || {},
        atraso = campo(
          c,
          "Atraso após evento (minutos)",
          cfg.atrasoMinutos || 0,
          "number",
        ),
        dias = campo(
          c,
          "Dias antes da renovação",
          cfg.diasAntes ?? 3,
          "number",
        ),
        hora = campo(c, "Horário do lembrete", cfg.hora || "09:00", "time"),
        limiar = campo(
          c,
          "Avisar quando restarem até (serviços)",
          cfg.limiar || 1,
          "number",
        );
      const imediato = ["pet_chegou", "atendimento_iniciado"].includes(m.tipo);
      if (imediato) {
        atraso.value = 0;
        atraso.disabled = true;
        c.append(
          el(
            "p",
            m.tipo === "pet_chegou"
              ? "Ao realizar o check-in"
              : "Ao iniciar o atendimento",
          ),
        );
      }
      dias.closest("label").hidden = m.tipo !== "renovacao_pacote_proxima";
      hora.closest("label").hidden = m.tipo !== "renovacao_pacote_proxima";
      limiar.closest("label").hidden = m.tipo !== "pacote_proximo_acabar";
      c.append(
        btn("Salvar automação", async () => {
          await api(
            "/automacoes/" + m.id,
            {
              ativo: ativo.checked,
              conteudo: texto.value,
              configuracaoEnvio: {
                atrasoMinutos: Number(atraso.value),
                diasAntes: Number(dias.value),
                hora: hora.value,
                limiar: Number(limiar.value),
              },
            },
            "PATCH",
          );
          feedback("Automação salva.");
        }),
        btn("Restaurar mensagem padrão", () => {
          texto.value = data.padroes.find((x) => x.tipo === m.tipo).conteudo;
        }),
        btn("Prévia de exemplo", () => {
          const vars = {
            nome_tutor: "Mariana",
            nome_cliente: "Mariana",
            nome_pet: "Thor",
            nome_empresa: "Seu PetShop",
            nome_plano: "Pacote mensal",
            resumo_servicos: "Banho: 2 de 4; restam 2",
            historico_banhos: "Datas reais aparecerão aqui",
            proximos_banhos: "Próximas datas confirmadas aparecerão aqui",
            proximo_agendamento: "Ainda não agendado",
          };
          feedback(
            "EXEMPLO: " +
              texto.value.replace(/\{([a-z_]+)\}/g, (a, k) => vars[k] ?? a),
          );
        }),
      );
      p.append(c);
    }
    root.append(p);
  }
  async function extrato() {
    root.replaceChildren();
    const p = box("Extrato do pacote"),
      id = campo(
        p,
        "ID do contrato",
        new URLSearchParams(location.search).get("contrato") || "",
      ),
      out = el("div");
    p.append(
      btn("Consultar extrato real", async () => {
        const x = await api("/extratos/" + encodeURIComponent(id.value));
        out.replaceChildren(el("pre", x.mensagem));
        table(
          out,
          ["Serviço", "Contratados", "Utilizados", "Restantes"],
          x.servicos.map((i) => [i.nome, i.total, i.utilizados, i.restantes]),
        );
        out.append(
          btn("Solicitar envio do extrato", async () => {
            const e = await api(
              "/extratos/" + encodeURIComponent(id.value) + "/enviar",
              {},
            );
            feedback("Solicitação: " + e.estado);
          }),
        );
      }),
      out,
    );
    root.append(p);
  }
  async function historico() {
    root.replaceChildren();
    const p = box("Histórico das automações");
    table(
      p,
      ["Evento", "Referência", "Estado real", "Erro / bloqueio"],
      (await api("/historico")).map((x) => [
        x.tipo,
        x.referencia,
        x.estado,
        x.erro || "",
      ]),
    );
    root.append(p);
  }
  async function empresas(offset = 0) {
    root.replaceChildren();
    const data = await api("/empresas?offset=" + offset);
    for (const e of data.empresas) {
      const p = box(e.nome + " · ID " + e.id),
        c = e.config,
        ativo = campo(
          p,
          "Habilitar relacionamento inteligente",
          c.ativo,
          "checkbox",
        ),
        flags = {};
      for (const [k, label] of [
        ["automacoes", "Automações de pacotes e atendimento"],
        ["segmentacao", "Segmentação de clientes"],
        ["campanhas", "Campanhas com aprovação"],
        ["mcp", "Ações novas via MCP"],
      ])
        flags[k] = campo(p, label, c[k], "checkbox");
      const grants = {};
      for (const u of e.usuarios) {
        const card = box(u.nome + " · usuário " + u.id);
        grants[u.id] = {};
        for (const a of [
          "consultar",
          "segmentar",
          "criar",
          "aprovar",
          "executar",
          "exportar",
        ])
          grants[u.id][a] = campo(
            card,
            a,
            (c.permissoes?.[u.id] || []).includes(a),
            "checkbox",
          );
        p.append(card);
      }
      p.append(
        btn("Salvar empresa", async () => {
          const body = { ativo: ativo.checked, permissoes: {} };
          for (const [k, input] of Object.entries(flags))
            body[k] = input.checked;
          for (const [id, inputs] of Object.entries(grants))
            body.permissoes[id] = Object.keys(inputs).filter(
              (a) => inputs[a].checked,
            );
          await api("/empresas/" + e.id, body, "PATCH");
          feedback(
            "Configuração salva. Novas ações MCP exigem reconectar e consentir novamente.",
          );
        }),
      );
      root.append(p);
    }
    root.append(btn("Anteriores", () => empresas(Math.max(0, offset - 100))));
    if (data.mais)
      root.append(btn("Próximas empresas", () => empresas(offset + 100)));
  }
  (async () => {
    if (admin) {
      await empresas();
      return;
    }
    status = await api("/status");
    if (!status.ativo)
      throw Error(
        "Módulo desativado. Solicite a liberação no Admin → Automações e Marketing.",
      );
    const nav = document.querySelector("#rel-nav");
    for (const [label, fn] of [
      ["Segmentação", segmentacoes],
      ["Campanhas", campanhas],
      ["Mensagens automáticas", automacoes],
      ["Extrato de pacote", extrato],
      ["Histórico", historico],
    ])
      nav.append(btn(label, fn));
    await (new URLSearchParams(location.search).has("contrato")
      ? extrato()
      : segmentacoes());
  })().catch((e) => feedback(e.message, true));
})();
