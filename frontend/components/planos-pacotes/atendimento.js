(() => {
  "use strict";
  const U = window.PacotesUI,
    { E, api, botao, campo, modal, card, grid, barras, aviso, chave } = U;
  async function pdf(id) {
    let base = String(window.__API_BASE__ || window.VPS_URL || "/api").replace(
      /\/$/,
      "",
    );
    if (!/\/api$/.test(base)) base += "/api";
    const d = modal("Relatório de Atendimento"),
      url =
        base + "/planos-pacotes/relatorios/" + encodeURIComponent(id) + "/pdf";
    const a = E("a", "Baixar PDF", {
      href: url,
      download: "relatorio-atendimento.pdf",
      target: "_blank",
      rel: "noopener",
      class: "pp-btn",
    });
    d.append(
      a,
      E("iframe", null, { src: url, title: "Relatório de atendimento em PDF" }),
    );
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
    d.append(
      box,
      grid(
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
      ),
      campo("Observações", b.observacoes || "", (v) => (b.observacoes = v), {
        tipo: "textarea",
      }),
      campo("Ocorrências", b.ocorrencias || "", (v) => (b.ocorrencias = v), {
        tipo: "textarea",
      }),
    );
  }
  function fotos(d, b) {
    b.fotos = b.fotos || [];
    const label = E("label", "Fotos opcionais (até 4)", { class: "pp-field" }),
      inp = E("input", null, {
        type: "file",
        accept: "image/jpeg,image/png,image/webp",
        multiple: "",
      }),
      status = E("p", "", { role: "status" });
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
    const d = modal("Atendimento · " + (r.contrato?.dados.pet || "#" + id));
    if (r.contrato) {
      d.append(
        E("span", "Cliente de plano", { class: "pp-badge" }),
        E("h3", r.contrato.dados.nome),
        E("p", "Validade até " + U.data(r.contrato.fim)),
        barras(r.contrato.dados.itens),
      );
    } else if (r.compativeis.length) {
      const vinc = card(
          "Plano disponível para este pet",
          "Vincule somente os serviços deste agendamento que serão cobertos pelo saldo.",
        ),
        b = { contratoId: r.compativeis[0].id, itens: [] },
        itens = E("div");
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
        botao("Enviar relatório pelo WhatsApp", async () => {
          if (!confirm("Confirmar envio do relatório ao tutor?")) return;
          await api("relatorios/" + r.atendimento.id + "/enviar", {
            method: "POST",
            body: { chave: chave() },
          });
          aviso("Relatório registrado na fila de preparação.");
        }),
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
      formulario(section, r.checkin, b);
      section.append(
        U.busca(
          "Profissional responsável (opcional)",
          "profissionais",
          (p) => (b.profissionalId = p?.id || null),
        ),
      );
      section.append(
        grid(
          campo("Informações do tutor", "", (v) => (b.observacoesTutor = v), {
            tipo: "textarea",
          }),
          campo("Cuidados especiais", "", (v) => (b.cuidados = v), {
            tipo: "textarea",
          }),
          campo("Pertences", "", (v) => (b.pertences = v), {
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
      d.append(section);
    }
    if (r.agendamento.status === "checkin") {
      try {
        const resp=await fetch('/api/relacionamento/status',{credentials:'include'});
        const cfg=resp.ok?await resp.json():null;
        if(cfg?.ativo&&cfg.capacidades?.automacoes&&cfg.permissoes?.includes('executar'))d.append(botao('Registrar início do atendimento',async()=>{
          const res=await fetch('/api/relacionamento/atendimentos/'+encodeURIComponent(id)+'/iniciar',{method:'POST',credentials:'include',headers:{'X-PetHub-Relacionamento':'1'}});
          const msg=await res.json();if(!res.ok)throw Error(msg.erro||'Não foi possível registrar o início.');aviso('Início registrado. Notificação: '+msg.estado);
        }));
      } catch(e) { console.warn('[Relacionamento] Início opcional indisponível.'); }
    }
    const out = card(
        "Finalizar atendimento / Check-out",
        "Confirme os serviços executados. Somente os selecionados serão descontados do pacote.",
      ),
      b = { executados: [] };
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
      out.append(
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
      ),
    );
    out.append(
      campo(
        "Recomendações de cuidados estéticos",
        "",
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
    out.append(
      preview,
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
        },
        "primary",
      ),
    );
    d.append(out);
  }
  window.PacotesAtendimento = { abrir, pdf };
})();
