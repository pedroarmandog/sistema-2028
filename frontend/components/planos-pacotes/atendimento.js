(() => {
  "use strict";
  const U = window.PacotesUI,
    { E, api, botao, campo, modal, card, grid, barras, aviso, chave } = U;
  function baseRelatorio(id, formato) {
    let base = String(window.__API_BASE__ || window.VPS_URL || "/api").replace(
      /\/$/,
      "",
    );
    if (!/\/api$/.test(base)) base += "/api";
    return (
      base +
      "/planos-pacotes/relatorios/" +
      encodeURIComponent(id) +
      "/" +
      formato
    );
  }
  async function arquivoRelatorio(id, formato) {
    const headers = {},
      token = window.MobileAuth?.getToken();
    if (token) headers.Authorization = "Bearer " + token;
    const r = await fetch(baseRelatorio(id, formato), {
      credentials: "include",
      cache: "no-store",
      headers,
      signal: AbortSignal.timeout(45000),
    });
    if (!r.ok) {
      const erro = await r.json().catch(() => ({}));
      throw Error(erro.erro || "Não foi possível abrir o relatório.");
    }
    return formato === "html" ? await r.text() : await r.blob();
  }
  function baixar(bytes, nome, tipo) {
    const url = URL.createObjectURL(
      bytes instanceof Blob ? bytes : new Blob([bytes], { type: tipo }),
    );
    const a = E("a", null, { href: url, download: nome });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function enviarRelatorio(id) {
    if (!confirm("Confirmar envio do relatório ao tutor?")) return;
    await api("relatorios/" + id + "/enviar", {
      method: "POST",
      body: { chave: chave() },
    });
    aviso("Relatório registrado na fila de preparação.");
  }
  // Nome preservado para chamadas existentes; a visualização padrão passa a ser HTML.
  async function pdf(id) {
    const d = modal("Relatório de Atendimento");
    d.classList.add("pp-report-modal");
    const loading = E("p", "Preparando relatório…", { role: "status" });
    d.append(loading);
    try {
      const html = await arquivoRelatorio(id, "html");
      if (!d.isConnected) return;
      loading.remove();
      const toolbar = E("div", null, { class: "pp-report-toolbar" });
      toolbar.append(
        botao("Baixar HTML", () =>
          baixar(html, "relatorio-atendimento.html", "text/html;charset=utf-8"),
        ),
        botao(
          "Exportar PDF",
          async () =>
            baixar(
              await arquivoRelatorio(id, "pdf"),
              "relatorio-atendimento.pdf",
              "application/pdf",
            ),
          "primary",
        ),
        botao("Enviar pelo WhatsApp", () => enviarRelatorio(id)),
      );
      const frame = E("iframe", null, {
        title: "Relatório de atendimento",
        sandbox: "",
      });
      frame.srcdoc = html;
      d.append(toolbar, frame);
    } catch (e) {
      loading.textContent = e.message;
      loading.setAttribute("role", "alert");
    }
  }
  function formulario(d, checklist, b) {
    const box = E("div", null, { class: "pp-checks" });
    b.checklist = b.checklist || [];
    for (const label of checklist || [])
      box.append(
        campo(
          label,
          b.checklist.includes(label),
          (on) => {
            b.checklist = on
              ? [...b.checklist, label]
              : b.checklist.filter((x) => x !== label);
          },
          { tipo: "checkbox" },
        ),
      );
    const avaliacao = grid(
      campo("Pelagem", b.pelagem || "", (v) => (b.pelagem = v)),
      campo("Nós / pelos embolados", b.nos || "", (v) => (b.nos = v)),
      campo(
        "Pulgas / carrapatos aparentes",
        b.parasitas || "",
        (v) => (b.parasitas = v),
      ),
      campo(
        "Comportamento",
        b.comportamento || "",
        (v) => (b.comportamento = v),
      ),
    );
    avaliacao.classList.add("pp-care-evaluation");
    const notas = grid(
      campo("Observações", b.observacoes || "", (v) => (b.observacoes = v), {
        tipo: "textarea",
      }),
      campo("Ocorrências", b.ocorrencias || "", (v) => (b.ocorrencias = v), {
        tipo: "textarea",
      }),
    );
    notas.classList.add("pp-care-notes");
    d.append(box, avaliacao, notas);
  }
  function fotos(d, b) {
    b.fotos = b.fotos || [];
    const label = E("label", "Fotos do atendimento (até 4)", {
        class: "pp-field pp-care-photos",
      }),
      inp = E("input", null, {
        type: "file",
        accept: "image/jpeg,image/png,image/webp",
        multiple: "",
      }),
      status = E(
        "p",
        b.fotos.length ? b.fotos.length + " fotos já registradas." : "",
        { role: "status" },
      );
    let pendente = false;
    inp.onchange = async () => {
      if (inp.files.length > 4) {
        aviso("Selecione até quatro fotos.", true);
        return;
      }
      pendente = true;
      status.textContent = "Salvando fotos…";
      try {
        const refs = [];
        for (const file of inp.files) {
          if (file.size > 8 * 1024 * 1024)
            throw Error("Cada imagem deve ter até 8 MB.");
          const imagem = await new Promise((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve(r.result);
            r.onerror = reject;
            r.readAsDataURL(file);
          });
          const f = await api("fotos", { method: "POST", body: { imagem } });
          refs.push(f.url);
        }
        b.fotos = refs;
        status.textContent = refs.length + " fotos salvas.";
      } catch (e) {
        status.textContent = e.message;
        aviso(e.message, true);
      } finally {
        pendente = false;
      }
    };
    label.append(inp, status);
    d.append(label);
    return () => {
      if (pendente) throw Error("Aguarde o envio das fotos.");
    };
  }
  async function abrir(id) {
    const r = await api("agendamentos/" + id);
    if (!r.liberado) throw Error("Módulo não liberado para esta empresa.");
    const d = modal("Atendimento · #" + id);
    d.classList.add("pp-care-modal");
    const status = E(
      "span",
      r.atendimento?.estado === "concluido"
        ? "Atendimento concluído"
        : r.atendimento?.chegada
          ? "Check-in realizado"
          : "Aguardando check-in",
      { class: "pp-badge pp-care-status" },
    );
    d.querySelector(".pp-modal-head").insertBefore(
      status,
      d.querySelector(".pp-modal-head .pp-btn"),
    );
    if (r.contrato) {
      const plan = card(
        r.contrato.dados.nome,
        "Validade até " + U.data(r.contrato.fim),
      );
      plan.classList.add("pp-care-plan");
      plan.append(
        E("span", "Cliente de plano", { class: "pp-badge" }),
        barras(r.contrato.dados.itens),
      );
      d.append(plan);
    } else if (r.compativeis.length) {
      const vinc = card(
          "Plano disponível para este pet",
          "Vincule somente os serviços deste agendamento que serão cobertos pelo saldo.",
        ),
        b = { contratoId: r.compativeis[0].id, itens: [] },
        itens = E("div", null, { class: "pp-care-link-items" });
      vinc.classList.add("pp-care-link");
      function lista() {
        b.itens = [];
        itens.replaceChildren();
        const c = r.compativeis.find((x) => x.id === b.contratoId);
        for (const it of c.dados.itens) {
          const ag = (r.agendamento.servicos || []).find(
            (x) =>
              String(x.id || x.produtoId || x.produto?.id) === it.servicoId,
          );
          if (!ag) continue;
          itens.append(
            campo(
              it.nome + " · " + (it.quantidade - it.consumida) + " disponíveis",
              false,
              (on) => {
                b.itens = on
                  ? [
                      ...b.itens,
                      {
                        servicoId: it.servicoId,
                        quantidade: Number(ag.quantidade || 1),
                      },
                    ]
                  : b.itens.filter((x) => x.servicoId !== it.servicoId);
              },
              { tipo: "checkbox" },
            ),
          );
        }
      }
      vinc.append(
        campo(
          "Plano contratado",
          b.contratoId,
          (v) => {
            b.contratoId = v;
            lista();
          },
          { opcoes: r.compativeis.map((c) => [c.id, c.dados.nome]) },
        ),
        itens,
        botao("Vincular plano", async () => {
          await api("agendamentos/" + id + "/vincular", {
            method: "POST",
            body: b,
          });
          d.close();
          await abrir(id);
        }),
      );
      lista();
      d.append(vinc);
    }
    if (r.atendimento?.estado === "concluido") {
      d.append(
        E(
          "p",
          "Atendimento finalizado em " +
            new Date(r.atendimento.saida).toLocaleString("pt-BR", {
              timeZone: "America/Sao_Paulo",
            }),
        ),
        botao("Visualizar / baixar relatório", () => pdf(r.atendimento.id)),
        botao("Enviar relatório pelo WhatsApp", () =>
          enviarRelatorio(r.atendimento.id),
        ),
      );
      return;
    }
    if (
      ["cancelado", "concluido"].includes(r.agendamento.status) ||
      r.atendimento?.estado === "estornado"
    ) {
      d.append(E("p", "Atendimento encerrado. O histórico é preservado."));
      return;
    }
    if (r.atendimento?.estado !== "concluido") {
      const section = card(
          "Realizar check-in",
          "Preencha apenas o que foi observado. O check-in não consome serviços.",
        ),
        b = structuredClone(r.atendimento?.checkin || {});
      section.classList.add("pp-care-checkin");
      formulario(section, r.checkin, b);
      section.append(
        U.busca(
          "Profissional responsável (opcional)",
          "profissionais",
          (p) => (b.profissionalId = p?.id || null),
          () => "",
          r.agendamento.profissional || "",
        ),
      );
      section.append(
        grid(
          campo(
            "Informações do tutor",
            b.observacoesTutor || "",
            (v) => (b.observacoesTutor = v),
            {
              tipo: "textarea",
            },
          ),
          campo(
            "Cuidados especiais",
            b.cuidados || "",
            (v) => (b.cuidados = v),
            {
              tipo: "textarea",
            },
          ),
          campo("Pertences", b.pertences || "", (v) => (b.pertences = v), {
            tipo: "textarea",
          }),
        ),
      );
      const verificar = fotos(section, b);
      section.append(
        botao(
          "Confirmar chegada",
          async () => {
            verificar();
            await api("agendamentos/" + id + "/checkin", {
              method: "POST",
              body: b,
            });
            d.close();
            await abrir(id);
          },
          "primary",
        ),
      );
      if (r.atendimento?.chegada) {
        const details = E("details", null, {
          class: "pp-care-arrival-details",
        });
        details.append(
          E("summary", "Check-in realizado · consultar ou complementar"),
          section,
        );
        d.append(details);
      } else d.append(section);
    }
    if (r.agendamento.status === "checkin") {
      try {
        const resp = await fetch("/api/relacionamento/status", {
          credentials: "include",
        });
        const cfg = resp.ok ? await resp.json() : null;
        if (
          cfg?.ativo &&
          cfg.capacidades?.automacoes &&
          cfg.permissoes?.includes("executar")
        )
          d.append(
            botao("Registrar início do atendimento", async () => {
              const res = await fetch(
                "/api/relacionamento/atendimentos/" +
                  encodeURIComponent(id) +
                  "/iniciar",
                {
                  method: "POST",
                  credentials: "include",
                  headers: { "X-PetHub-Relacionamento": "1" },
                },
              );
              const msg = await res.json();
              if (!res.ok)
                throw Error(msg.erro || "Não foi possível registrar o início.");
              aviso("Início registrado. Notificação: " + msg.estado);
            }),
          );
      } catch (e) {
        console.warn("[Relacionamento] Início opcional indisponível.");
      }
    }
    const out = card(
        "Finalizar atendimento / Check-out",
        "Confirme os serviços executados. Somente os selecionados serão descontados do pacote.",
      ),
      b = { ...structuredClone(r.atendimento?.checkout || {}), executados: [] };
    out.classList.add("pp-care-checkout");
    const executadosBox = E("div", null, { class: "pp-care-executados" });
    out.append(executadosBox);
    for (const it of r.agendamento.servicos || []) {
      const key = String(
        it.id ||
          it.produtoId ||
          it.produto?.id ||
          it.nome ||
          it.produto?.nome ||
          "",
      );
      if (!key) continue;
      const x = { servicoId: key, quantidade: Number(it.quantidade || 1) };
      b.executados.push(x);
      executadosBox.append(
        campo(
          (it.nome || it.produto?.nome || key) +
            " · " +
            x.quantidade +
            (it.meta?.pacoteContrato ? " (coberto pelo pacote)" : ""),
          true,
          (on) => {
            b.executados = on
              ? [...b.executados.filter((y) => y.servicoId !== key), x]
              : b.executados.filter((y) => y.servicoId !== key);
          },
          { tipo: "checkbox" },
        ),
      );
    }
    formulario(out, r.checkout, b);
    out.append(
      U.busca(
        "Profissional responsável (opcional)",
        "profissionais",
        (p) => (b.profissionalId = p?.id || null),
        () => "",
        r.agendamento.profissional || "",
      ),
    );
    out.append(
      campo(
        "Recomendações de cuidados estéticos",
        b.recomendacoes || "",
        (v) => (b.recomendacoes = v),
        { tipo: "textarea" },
      ),
    );
    const verificar = fotos(out, b);
    const preview = E("div", null, { class: "pp-muted" });
    function atualizarSaldo() {
      if (!r.contrato) return;
      preview.replaceChildren();
      for (const x of b.executados) {
        const it = r.contrato.dados.itens.find(
          (i) => i.servicoId === x.servicoId,
        );
        if (it)
          preview.append(
            E(
              "p",
              it.nome +
                ": " +
                (it.quantidade - it.consumida) +
                " → " +
                (it.quantidade - it.consumida - x.quantidade) +
                " disponíveis após finalizar.",
            ),
          );
      }
    }
    out.addEventListener("change", atualizarSaldo);
    atualizarSaldo();
    out.append(preview);
    const footer = E("div", null, { class: "pp-modal-footer pp-care-footer" });
    footer.append(
      E(
        "p",
        "Os serviços selecionados serão descontados do pacote, quando aplicável.",
        { class: "pp-muted" },
      ),
      botao("Cancelar", () => d.close()),
      botao(
        "Confirmar finalização",
        async () => {
          verificar();
          if (!b.executados.length)
            throw Error("Selecione os serviços realizados.");
          if (
            !confirm(
              "Finalizar atendimento e confirmar a baixa dos serviços selecionados?",
            )
          )
            return;
          await api("agendamentos/" + id + "/checkout", {
            method: "POST",
            body: b,
          });
          d.close();
          await abrir(id);
          aviso("Atendimento finalizado. O relatório está disponível.");
          window.agendamentosManager?.loadAgendamentos?.();
          window.dispatchEvent(new Event("pethub:atendimento-atualizado"));
        },
        "primary",
      ),
    );
    d.append(out, footer);
    for (const section of d.querySelectorAll(
      ".pp-care-checkin,.pp-care-checkout",
    )) {
      const prof = [...section.children].find((n) =>
        n.querySelector('input[type="search"]'),
      );
      const photos = section.querySelector(".pp-care-photos");
      if (prof && photos) {
        const marker = E("span");
        photos.before(marker);
        const group = grid(prof, photos);
        group.classList.add("pp-care-upload-grid");
        marker.replaceWith(group);
      }
    }
  }
  window.PacotesAtendimento = { abrir, pdf };
})();
