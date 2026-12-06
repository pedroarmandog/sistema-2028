(() => {
  "use strict";
  const C = window.PetHubClinica;
  if (!C || C.editor) return;
  const {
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
    data,
    toast,
    escolherContexto,
  } = C;
  function valuesFields(target, fields, object) {
    for (const [key, label, type = "text"] of fields)
      target.append(
        field(label, object[key] ?? "", (v) => (object[key] = v), { type }),
      );
  }
  const formFields = {
    anamnese: [
      ["queixa", "Queixa principal"],
      ["relato", "Relato do responsável", "textarea"],
      ["evolucao", "Início e evolução dos sintomas", "textarea"],
      ["historico", "Histórico de saúde e cirurgias", "textarea"],
      ["alimentacao", "Alimentação"],
      ["agua", "Consumo de água"],
      ["apetite", "Apetite"],
      ["urinaFezes", "Urina e fezes"],
      ["medicamentos", "Medicamentos em uso"],
      ["alergias", "Alergias informadas"],
      ["observacoes", "Observações adicionais", "textarea"],
    ],
    exameFisico: [
      ["peso", "Peso (kg)", "number"],
      ["temperatura", "Temperatura (°C)", "number"],
      ["frequenciaCardiaca", "Frequência cardíaca"],
      ["frequenciaRespiratoria", "Frequência respiratória"],
      ["escoreCorporal", "Escore corporal"],
      ["hidratacao", "Hidratação"],
      ["mucosas", "Mucosas"],
      ["tpc", "Tempo de preenchimento capilar"],
      ["cardiaca", "Avaliação cardíaca", "textarea"],
      ["geral", "Avaliação geral", "textarea"],
    ],
    diagnostico: [
      ["suspeita", "Suspeita clínica", "textarea"],
      ["confirmado", "Diagnóstico confirmado", "textarea"],
      ["diferenciais", "Diagnósticos diferenciais", "textarea"],
      ["associadas", "Condições associadas"],
      ["observacoes", "Observações", "textarea"],
    ],
    conduta: [
      [
        "procedimentos",
        "Procedimentos realizados, medicação utilizada e cirurgias",
        "textarea",
      ],
      ["terapeutico", "Plano terapêutico", "textarea"],
      ["orientacoes", "Orientações ao responsável", "textarea"],
      ["acompanhamento", "Acompanhamento e encaminhamentos", "textarea"],
      ["recomendacoes", "Recomendações", "textarea"],
    ],
  };
  C.editor = async (id) => {
    const r = await api("atendimentos/" + id),
      d = dialog("Atendimento clínico · #" + r.agendamentoId),
      content = E("div", null, { class: "cl-editor" }),
      left = E("div"),
      aside = E("aside", null, { class: "cl-sidebar-patient" }),
      nav = E("nav", null, {
        class: "cl-editor-nav",
        "aria-label": "Etapas do prontuário",
      }),
      pane = E("section", null, { class: "cl-editor-pane" }),
      footer = E("footer", null, { class: "cl-dialog-footer" }),
      saved = E("span", "", { class: "cl-muted", role: "status" });
    let draft = structuredClone(r.registro?.dados || {}),
      version = r.versao,
      dirty = false,
      writing = false,
      timer,
      current = "anamnese",
      closed = false;
    const change = () => {
      dirty = true;
      saved.textContent = "Alterações não salvas";
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!writing && dirty && r.estado !== "finalizado")
          void save(false).catch((e) => (saved.textContent = e.message));
      }, 10000);
    };
    const before = (e) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", before);
    d.addEventListener("close", () => {
      closed = true;
      clearTimeout(timer);
      window.removeEventListener("beforeunload", before);
    });
    d.addEventListener("cancel", (e) => {
      if (dirty && !confirm("Há alterações não salvas. Fechar mesmo assim?"))
        e.preventDefault();
    });
    const oldClose = d.querySelector(".cl-dialog-head button");
    oldClose.onclick = () => {
      if (!dirty || confirm("Há alterações não salvas. Fechar mesmo assim?"))
        d.close();
    };
    d.style.width = "min(1360px,calc(100% - 24px))";
    const summary = card(
      r.pet.nome + " · " + (r.pet.especie || ""),
      r.cliente.nome,
    );
    summary.append(
      tag(r.estado),
      E("p", "Agenda oficial: " + r.agendamentoStatus),
      C.E("a", "Ver detalhes administrativos", {
        href: "/agendamento-detalhes.html?id=" + r.agendamentoId,
        class: "cl-inline-link",
      }),
    );
    d.append(summary);
    async function save(finalizar) {
      if (writing) return;
      if (r.estado === "finalizado")
        throw Error(
          "O registro original foi finalizado. Utilize evolução ou retificação.",
        );
      writing = true;
      saved.textContent = "Salvando…";
      const snapshot = structuredClone(draft);
      try {
        const result = await api("atendimentos/" + id, {
          method: "PUT",
          body: { versao: version, dados: snapshot, finalizar },
        });
        version = result.versao;
        if (JSON.stringify(snapshot) === JSON.stringify(draft)) dirty = false;
        saved.textContent =
          "Salvo em " + new Date().toLocaleTimeString("pt-BR");
        if (finalizar) {
          r.estado = "finalizado";
          toast(
            "Atendimento clínico finalizado. O checkout financeiro não foi alterado.",
          );
          d.close();
          await C.editor(id);
        }
      } finally {
        writing = false;
      }
    }
    function render(key) {
      current = key;
      nav
        .querySelectorAll("button")
        .forEach((b) =>
          b.classList.toggle("active", b.dataset.section === key),
        );
      pane.replaceChildren();
      if (formFields[key]) {
        draft[key] ||= {};
        const fields = grid();
        valuesFields(fields, formFields[key], draft[key]);
        fields.addEventListener("input", change);
        fields.addEventListener("change", change);
        if (r.estado === "finalizado" || r.estado === "historico")
          fields
            .querySelectorAll("input,textarea,select")
            .forEach((x) => (x.disabled = true));
        pane.append(fields);
        const extra = button("Adicionar campo personalizado", () => {
          const label = prompt("Nome do campo:");
          if (!label) return;
          draft[key].personalizados ||= [];
          const item = { campo: label, valor: "" };
          draft[key].personalizados.push(item);
          pane.append(
            field(label, "", (v) => {
              item.valor = v;
              change();
            }),
          );
          change();
        });
        if (r.estado !== "finalizado" && r.estado !== "historico")
          pane.append(extra);
        for (const item of draft[key].personalizados || [])
          pane.append(
            field(item.campo, item.valor, (v) => {
              item.valor = v;
              change();
            }),
          );
        if (["finalizado", "historico"].includes(r.estado))
          pane
            .querySelectorAll("input,textarea,select")
            .forEach((n) => (n.disabled = true));
        if (
          !["finalizado", "historico"].includes(r.estado) &&
          key === "anamnese"
        )
          pane.prepend(
            button("Usar modelo de anamnese", async () => {
              const models = await api(
                "cadastros?tipo=modelo&ativo=true&limite=100",
              );
              const modal = dialog("Modelos de anamnese");
              for (const m of models.linhas.filter(
                (x) => x.dados.tipo === "anamnese",
              ))
                modal.append(
                  button(m.nome, () => {
                    draft.anamnese.relato =
                      (draft.anamnese.relato
                        ? draft.anamnese.relato + "\n"
                        : "") + (m.dados.texto || "");
                    change();
                    render(key);
                    modal.close();
                  }),
                );
              if (!modal.querySelector("button:not(.cl-dialog-head button)"))
                modal.append(
                  E(
                    "p",
                    "Cadastre um modelo com tipo anamnese para usar aqui.",
                  ),
                );
            }),
          );
      } else {
        const kind = {
          exames: "exame",
          vacinacao: "vacina",
          evolucao: "evolucao",
          retorno: "retorno",
          anexos: "evolucao",
        }[key];
        if (key === "prescricoes")
          pane.append(
            button("Nova prescrição", () => C.documento(id, "receita"), true),
          );
        else
          pane.append(
            button(
              key === "anexos" ? "Novo registro para anexos" : "Novo registro",
              () => C.novoRegistro(kind, id),
              true,
            ),
          );
        pane.append(
          button("Ver linha do tempo completa", () => {
            const box = dialog("Prontuário de " + r.pet.nome),
              target = card();
            box.append(target);
            return C.timeline(target, r.pet.id);
          }),
        );
      }
    }
    for (const [key, label] of [
      ["anamnese", "Anamnese"],
      ["exameFisico", "Exame físico"],
      ["diagnostico", "Diagnóstico"],
      ["conduta", "Conduta"],
      ["prescricoes", "Prescrições"],
      ["exames", "Exames"],
      ["vacinacao", "Vacinação"],
      ["evolucao", "Evolução"],
      ["anexos", "Anexos"],
      ["retorno", "Retorno"],
    ]) {
      const b = button(label, () => render(key));
      b.dataset.section = key;
      nav.append(b);
    }
    left.append(nav, pane);
    const p = await api("pacientes/" + r.pet.id),
      alerts = card("Resumo do paciente");
    alerts.append(
      E("p", "Responsável: " + p.cliente.nome),
      E(
        "p",
        "Alergias: " +
          (p.alergiasEstado === "desconhecida"
            ? "Informação não fornecida"
            : p.alergiasEstado === "nenhuma"
              ? "Nenhuma conhecida"
              : p.perfil.alergias || p.pet.alergias || "Registradas"),
      ),
      E(
        "p",
        "Condições: " + (p.perfil.condicoes || "Informação não fornecida"),
      ),
      E(
        "p",
        "Medicações em uso: " +
          (p.perfil.medicacoes || "Informação não fornecida"),
      ),
    );
    aside.append(alerts);
    const hist = card("Registros recentes");
    for (const x of p.registros.linhas.slice(0, 5))
      hist.append(
        E(
          "p",
          (C.labels[x.indice.tipo] || x.indice.tipo) +
            " · " +
            data(x.dataEmissao),
        ),
      );
    hist.append(
      button("Ver prontuário completo", () => {
        const m = dialog("Prontuário"),
          box = E("div");
        m.append(box);
        return C.timeline(box, r.pet.id);
      }),
    );
    aside.append(hist);
    content.append(left, aside);
    d.append(content);
    footer.append(
      saved,
      button("Emitir documento", () => C.documento(id)),
      button("Adicionar item ao atendimento", () => C.itens(id)),
      button("Agendar retorno", () => C.novoRegistro("retorno", id)),
    );
    if (r.estado !== "finalizado" && r.estado !== "historico")
      footer.append(
        button("Salvar rascunho", () => save(false)),
        button(
          "Finalizar atendimento",
          async () => {
            if (
              confirm(
                "Finalizar este registro clínico? Correções posteriores serão rastreáveis.",
              )
            )
              await save(true);
          },
          true,
        ),
      );
    else
      footer.append(
        button("Registrar retificação", () =>
          C.novoRegistro("retificacao", id, { registroId: id }),
        ),
      );
    d.append(footer);
    render("anamnese");
    if (r.estado === "historico") {
      pane.replaceChildren(
        E(
          "p",
          "Registro anterior preservado. Consulte o histórico original ou registre uma retificação.",
          { class: "cl-note" },
        ),
        C.E("a", "Abrir registro original", {
          href: "/agendamento-detalhes.html?id=" + r.agendamentoId,
          class: "cl-inline-link",
        }),
      );
    }
  };
  const registroFields = {
    exame: [
      ["nome", "Exame solicitado"],
      ["laboratorio", "Laboratório"],
      ["indicacao", "Indicação clínica", "textarea"],
      ["prioridade", "Prioridade"],
      ["previsao", "Previsão do resultado", "date"],
      ["observacoes", "Observações", "textarea"],
    ],
    retorno: [
      ["motivo", "Motivo do retorno"],
      ["dataRecomendada", "Data recomendada", "date"],
      ["observacoes", "Observações", "textarea"],
    ],
    vacina: [
      ["nome", "Vacina"],
      ["fabricante", "Fabricante"],
      ["lote", "Lote"],
      ["validade", "Validade do lote", "date"],
      ["dataAplicacao", "Data de aplicação", "date"],
      ["horaAplicacao", "Horário da aplicação", "time"],
      ["proximaData", "Próxima aplicação", "date"],
      ["observacoes", "Observações", "textarea"],
      ["reacoes", "Reações registradas", "textarea"],
    ],
    evolucao: [
      ["descricao", "Descrição da evolução ou anexos", "textarea"],
      ["resposta", "Resposta ao tratamento", "textarea"],
      ["alteracoes", "Alterações clínicas", "textarea"],
      ["conduta", "Próximas condutas", "textarea"],
    ],
    retificacao: [
      ["registroId", "Identificação do registro original"],
      ["justificativa", "Justificativa da retificação", "textarea"],
      ["descricao", "Complementação ou correção", "textarea"],
    ],
    peso: [["peso", "Peso (kg)", "number"]],
  };
  C.novoRegistro = async (tipo, controleId, initial = {}) => {
    const d = dialog("Novo registro · " + (C.labels[tipo] || tipo)),
      dados = { ...initial },
      body = { chave: crypto.randomUUID(), controleId, tipo, dados },
      fields = grid();
    const key = ["vermifugo", "antiparasitario"].includes(tipo)
      ? "vacina"
      : tipo;
    if (["vacina", "vermifugo", "antiparasitario"].includes(tipo))
      dados.dataAplicacao ||= C.hoje();
    valuesFields(fields, registroFields[key] || [], dados);
    if (["vacina", "vermifugo", "antiparasitario"].includes(tipo)) {
      dados.dataAplicacao ||= C.hoje();
      const catalog = await api("catalogo");
      fields.append(
        field(
          "Produto utilizado (opcional)",
          "",
          (v) => (dados.produtoId = v),
          {
            options: [
              ["", "Sem vínculo de estoque"],
              ...catalog.linhas.map((x) => [x.id, x.nome]),
            ],
          },
        ),
        field(
          "Registrar baixa real de estoque",
          false,
          (v) => (dados.baixarEstoque = v),
          { type: "checkbox" },
        ),
        field("Quantidade utilizada", 1, (v) => (dados.quantidade = v), {
          type: "number",
        }),
        field(
          "Disponibilizar aplicação ao responsável no PetHub Cliente",
          false,
          (v) => (dados.compartilhado = v),
          { type: "checkbox" },
        ),
      );
    }
    if (tipo === "retorno")
      fields.append(
        field(
          "Compartilhar recomendação no PetHub Cliente",
          false,
          (v) => (dados.compartilhado = v),
          { type: "checkbox" },
        ),
      );
    if (tipo === "protocolo") {
      const prot = await api("cadastros?tipo=protocolo");
      dados.protocoloId = prot.linhas[0]?.id;
      const dates = E("div");
      const etapas = () => {
        dates.replaceChildren();
        dados.datas = [];
        for (const etapa of prot.linhas.find((x) => x.id === dados.protocoloId)
          ?.dados.etapas || []) {
          const row = { nome: etapa.nome, data: "" };
          dados.datas.push(row);
          dates.append(
            field(
              etapa.nome + " · data definida pelo profissional",
              "",
              (v) => (row.data = v),
              { type: "date" },
            ),
          );
        }
      };
      fields.append(
        field(
          "Protocolo",
          dados.protocoloId,
          (v) => {
            dados.protocoloId = v;
            etapas();
          },
          { options: prot.linhas.map((x) => [x.id, x.nome]) },
        ),
        dates,
      );
      etapas();
    }
    d.append(
      fields,
      button(
        "Salvar registro",
        async () => {
          const r = await api("registros", { method: "POST", body });
          d.close();
          toast("Registro salvo no prontuário.");
          if (dados.compartilhado === true)
            await api("registros/" + r.id + "/compartilhar", {
              method: "PUT",
              body: { versao: r.versao, compartilhado: true },
            });
          await C.verRegistro(r.id);
        },
        true,
      ),
    );
  };
  C.verRegistro = async (id) => {
    const r = await api("registros/" + id),
      d = dialog((C.labels[r.tipo] || r.tipo) + " · " + data(r.dataEmissao));
    d.append(tag(r.estado));
    if (r.profissional)
      d.append(
        E(
          "p",
          r.profissional.nome +
            (r.profissional.crmv
              ? " · CRMV-" + r.profissional.uf + " " + r.profissional.crmv
              : " · Identificação histórica"),
        ),
      );
    if (r.conteudo)
      d.append(
        E("p", String(r.conteudo).replace(/<[^>]*>/g, ""), {
          class: "cl-content",
        }),
      );
    for (const [k, v] of Object.entries(r.dados || {})) {
      if (
        v == null ||
        v === "" ||
        [
          "estoqueMovimentado",
          "agendamentoRetornoId",
          "compartilhado",
        ].includes(k)
      )
        continue;
      if (typeof v === "object") continue;
      d.append(
        E(
          "p",
          (registroFields[r.tipo] || registroFields.vacina).find(
            (x) => x[0] === k,
          )?.[1] || k,
        ),
        E("p", String(v), { class: "cl-content" }),
      );
    }
    if (r.tipo === "protocolo")
      for (const [i, etapa] of (r.dados.datas || []).entries()) {
        const box = card(etapa.nome);
        box.append(
          E("p", "Data prevista: " + data(etapa.data)),
          tag(etapa.aplicacaoId ? "Aplicado" : "Pendente"),
        );
        if (!etapa.aplicacaoId && r.estado !== "cancelado")
          box.append(
            button("Registrar aplicação", () =>
              C.novoRegistro("vacina", r.controleId, {
                nome: etapa.nome,
                protocoloRegistroId: r.id,
                etapaNumero: i,
              }),
            ),
          );
        d.append(box);
      }
    if (r.origem?.startsWith("legado"))
      d.append(
        C.E("a", "Abrir registro e anexos originais", {
          href: "/agendamento-detalhes.html?id=" + r.agendamentoId,
          class: "cl-inline-link",
        }),
      );
    for (const f of r.origem?.startsWith("legado") ? [] : r.arquivos || []) {
      d.append(
        button("Baixar " + f.nome, async () =>
          C.download(
            await api("registros/" + id + "/anexos/" + f.id, { arquivo: true }),
            f.nome,
          ),
        ),
      );
    }
    if (r.tipo === "exame" && !["revisado", "cancelado"].includes(r.estado)) {
      const upload = field("Anexar resultado (PDF ou imagem)", "", () => {}, {
        type: "file",
      });
      const input = upload.querySelector("input");
      input.accept = "application/pdf,image/png,image/jpeg,image/webp";
      input.onchange = async () => {
        if (!input.files[0]) return;
        const form = new FormData();
        form.append("arquivo", input.files[0]);
        try {
          await api("registros/" + id + "/anexos", {
            method: "POST",
            body: form,
          });
          d.close();
          await C.verRegistro(id);
        } catch (e) {
          d.append(E("p", e.message, { class: "cl-error" }));
        }
      };
      d.append(upload);
      const result = {
        avaliacao: r.dados?.avaliacao || "",
        resultadoTexto: r.dados?.resultadoTexto || "",
      };
      d.append(
        field(
          "Resultado em texto",
          result.resultadoTexto,
          (v) => (result.resultadoTexto = v),
          { type: "textarea" },
        ),
        field(
          "Avaliação do médico-veterinário",
          result.avaliacao,
          (v) => (result.avaliacao = v),
          { type: "textarea" },
        ),
        button("Salvar resultado recebido", async () => {
          await api("registros/" + id, {
            method: "PUT",
            body: {
              versao: r.versao,
              estado: "recebido",
              dados: { resultadoTexto: result.resultadoTexto },
            },
          });
          d.close();
          await C.verRegistro(id);
        }),
        button(
          "Marcar como revisado",
          async () => {
            await api("registros/" + id, {
              method: "PUT",
              body: { versao: r.versao, estado: "revisado", dados: result },
            });
            d.close();
            await C.verRegistro(id);
          },
          true,
        ),
      );
    }
    if (r.tipo === "retorno" && r.estado !== "cancelado")
      d.append(
        button("Agendar na agenda oficial", () => C.agendarRetorno(id, r)),
      );
    if (r.tipo === "exame")
      d.append(
        button("Emitir solicitação / resultado em PDF", () =>
          C.documento(
            r.controleId,
            r.estado === "revisado" ? "relatorio" : "solicitacao_exame",
            id,
          ),
        ),
      );
    if (["vacina", "vermifugo", "antiparasitario", "retorno"].includes(r.tipo))
      d.append(
        button(
          r.dados?.compartilhado
            ? "Retirar do PetHub Cliente"
            : "Disponibilizar no PetHub Cliente",
          async () => {
            await api("registros/" + id + "/compartilhar", {
              method: "PUT",
              body: {
                compartilhado: !r.dados?.compartilhado,
                versao: r.versao,
              },
            });
            d.close();
            await C.verRegistro(id);
          },
        ),
      );
    if (
      ["vacina", "vermifugo", "antiparasitario"].includes(r.tipo) &&
      r.estado !== "cancelado"
    )
      d.append(
        button("Estornar aplicação", async () => {
          const justificativa = prompt(
            "Justifique o estorno (inclui devolução do estoque quando houve baixa):",
          );
          if (!justificativa) return;
          await api("registros/" + id + "/estornar", {
            method: "POST",
            body: { versao: r.versao, justificativa },
          });
          d.close();
          toast("Aplicação estornada e histórico preservado.");
        }),
      );
  };
  C.agendarRetorno = async (id, r) => {
    const d = dialog("Agendar retorno"),
      b = {
        versao: r.versao,
        data: r.dados?.dataRecomendada || C.hoje(),
        hora: "09:00",
      },
      catalog = await api("catalogo?tipo=servico"),
      profs = await api("profissionais");
    b.servicoId = catalog.linhas[0]?.id;
    d.append(
      grid(
        field("Data", b.data, (v) => (b.data = v), { type: "date" }),
        field("Horário", b.hora, (v) => (b.hora = v), { type: "time" }),
        field("Serviço", b.servicoId, (v) => (b.servicoId = v), {
          options: catalog.linhas.map((x) => [x.id, x.nome]),
        }),
        field("Profissional", "", (v) => (b.profissionalId = v), {
          options: [
            ["", "Sem preferência"],
            ...profs.map((x) => [x.id, x.nome]),
          ],
        }),
      ),
      button(
        "Confirmar agendamento",
        async () => {
          const ag = await api("registros/" + id + "/agendar", {
            method: "POST",
            body: b,
          });
          d.close();
          toast("Retorno vinculado ao agendamento #" + ag.id);
        },
        true,
      ),
    );
  };
  C.itens = async (controleId) => {
    const d = dialog("Adicionar produto ou serviço"),
      result = E("div");
    let q = "";
    const search = async (page = 1) => {
      const r = await api(
        "catalogo?q=" + encodeURIComponent(q) + "&pagina=" + page,
      );
      result.replaceChildren(
        table(
          ["Item", "Tipo", "Preço", "Adicionar"],
          r.linhas.map((p) => [
            p.nome,
            p.tipo,
            Number(p.preco || 0).toLocaleString("pt-BR", {
              style: "currency",
              currency: "BRL",
            }),
            button("Selecionar", () => {
              const f = dialog(p.nome),
                body = {
                  chave: crypto.randomUUID(),
                  produtoId: p.id,
                  quantidade: 1,
                };
              f.append(
                field("Quantidade", 1, (v) => (body.quantidade = v), {
                  type: "number",
                }),
                button(
                  "Adicionar à comanda",
                  async () => {
                    await api("atendimentos/" + controleId + "/itens", {
                      method: "POST",
                      body,
                    });
                    f.close();
                    d.close();
                    toast(
                      "Item incluído no atendimento. Confira os valores antes do checkout.",
                    );
                  },
                  true,
                ),
              );
            }),
          ]),
        ),
      );
      C.paginate(result, { ...r, pagina: page }, search);
    };
    d.append(
      E(
        "p",
        "Adicione os itens efetivamente utilizados ou vendidos. Para cobrar uma aplicação cujo insumo já foi baixado, selecione o serviço correspondente.",
      ),
      actions(
        field("Buscar produto ou serviço", "", (v) => (q = v)),
        button("Buscar", () => search(1)),
      ),
      result,
    );
    await search();
  };
  C.documento = async (controleId, tipo = "receita", registroId) => {
    const d = dialog("Emitir documento clínico"),
      body = {
        chave: crypto.randomUUID(),
        controleId,
        tipo,
        registroId,
        conteudo: "",
        itens: [],
        confirmacaoResponsabilidade: false,
      },
      kinds = [
        ["receita", "Receituário comum"],
        ["solicitacao_exame", "Solicitação de exames"],
        ["carteira_vacinacao", "Carteira de vacinação"],
        ["atestado_vacinacao", "Atestado de vacinação"],
        ["atestado_saude", "Atestado de saúde"],
        ["relatorio", "Relatório clínico"],
        ["termo_consentimento", "Termo de consentimento"],
        ["termo_responsabilidade", "Termo de responsabilidade"],
        ["encaminhamento", "Encaminhamento"],
      ],
      items = E("div");
    const add = (initial) => {
      const it = {
        nome: "",
        dose: "",
        unidade: "",
        via: "",
        frequencia: "",
        duracao: "",
        quantidade: "",
        classificacao: "comum",
        classificacaoConferida: false,
        ...initial,
      };
      body.itens.push(it);
      const box = card(it.nome || "Medicamento da prescrição"),
        g = grid();
      valuesFields(
        g,
        [
          ["nome", "Medicamento"],
          ["principioAtivo", "Princípio ativo"],
          ["apresentacao", "Apresentação"],
          ["concentracao", "Concentração"],
          ["dose", "Dose definida pelo veterinário"],
          ["unidade", "Unidade"],
          ["via", "Via de administração"],
          ["frequencia", "Frequência"],
          ["duracao", "Duração"],
          ["quantidade", "Quantidade"],
          ["orientacoes", "Orientações", "textarea"],
        ],
        it,
      );
      box.append(
        g,
        field(
          "Conferi a classificação e este medicamento não exige receituário de controle especial",
          false,
          (v) => (it.classificacaoConferida = v),
          { type: "checkbox" },
        ),
        button("Remover medicamento", () => {
          body.itens = body.itens.filter((x) => x !== it);
          box.remove();
        }),
      );
      items.append(box);
    };
    const picker = async () => {
      const m = dialog("Buscar medicamento"),
        result = E("div");
      let q = "";
      async function search() {
        const r = await api("catalogo?q=" + encodeURIComponent(q));
        result.replaceChildren(
          table(
            ["Nome", "Origem", "Selecionar"],
            [
              ...r.linhas.map((x) => [
                x.nome,
                "Produto da empresa",
                button("Selecionar", () => {
                  add({
                    nome: x.nome,
                    produtoId: x.id,
                    principioAtivo: x.principioAtivo || "",
                    apresentacao: x.apresentacao || "",
                    classificacao: ["Sim", "sim", "true", "1"].includes(
                      String(x.controlado),
                    )
                      ? "especial"
                      : "comum",
                  });
                  m.close();
                }),
              ]),
              ...(r.personalizados || []).map((x) => [
                x.nome,
                "Cadastro clínico da empresa",
                button("Selecionar", () => {
                  add({
                    nome: x.nome,
                    ...x.dados,
                    classificacao: x.dados.controlado ? "especial" : "comum",
                  });
                  m.close();
                }),
              ]),
              ...r.referencias.map((x) => [
                x.nome,
                "Referência somente leitura",
                button("Selecionar", () => {
                  add({
                    nome: x.nome,
                    classificacao:
                      x.controleInformativo === "Sim" ? "especial" : "comum",
                  });
                  m.close();
                }),
              ]),
            ],
          ),
        );
      }
      m.append(
        actions(
          field("Nome ou princípio ativo", "", (v) => (q = v)),
          button("Buscar", search),
        ),
        result,
      );
      await search();
    };
    const medicationActions = actions(
      button("Buscar medicamento no catálogo", picker),
      button("Adicionar medicamento manualmente", () => add()),
    );
    medicationActions.hidden = tipo !== "receita";
    items.hidden = tipo !== "receita";
    if (registroId)
      d.append(
        field(
          "Disponibilizar também os anexos originais deste exame quando o documento for liberado",
          false,
          (v) => (body.liberarAnexos = v),
          { type: "checkbox" },
        ),
      );
    const choice = field(
      "Tipo de documento",
      tipo,
      (v) => {
        body.tipo = v;
        items.hidden = v !== "receita";
        medicationActions.hidden = v !== "receita";
      },
      { options: kinds },
    );
    d.append(
      E(
        "p",
        "Revise os dados e assine o documento. Receituários de controle especial exigem o procedimento específico; não são emitidos como receita comum.",
        { class: "cl-note" },
      ),
      choice,
      medicationActions,
      items,
      field(
        "Texto e orientações para o responsável",
        "",
        (v) => (body.conteudo = v),
        { type: "textarea" },
      ),
      field(
        "Sou o médico-veterinário responsável e revisei o conteúdo para conferência e assinatura",
        false,
        (v) => (body.confirmacaoResponsabilidade = v),
        { type: "checkbox" },
      ),
      button(
        "Gerar e preservar PDF",
        async () => {
          const doc = await api("documentos", { method: "POST", body });
          toast(
            "Documento arquivado. A liberação ao responsável é opcional e separada.",
          );
          await C.pdf("documentos/" + doc.id + "/pdf");
        },
        true,
      ),
    );
  };
  C.cadastro = async (tipo, row, refresh = () => {}) => {
    const d = dialog((row ? "Editar " : "Novo ") + (C.labels[tipo] || tipo)),
      b = {
        tipo,
        nome: row?.nome || "",
        dados: structuredClone(row?.dados || {}),
        ativo: row?.ativo ?? true,
        versao: row?.versao,
      };
    d.append(field("Descrição", b.nome, (v) => (b.nome = v)));
    const fields = {
      medicamento: [
        ["principioAtivo", "Princípio ativo"],
        ["apresentacao", "Apresentação"],
        ["concentracao", "Concentração"],
        ["categoria", "Categoria terapêutica"],
        ["observacoes", "Observações", "textarea"],
      ],
      vacina: [
        ["fabricante", "Fabricante"],
        ["observacoes", "Observações", "textarea"],
      ],
      periodicidade: [["intervalo", "Intervalo", "number"]],
      modelo: [
        ["tipo", "Tipo de documento"],
        ["texto", "Texto do modelo", "textarea"],
      ],
      protocolo: [
        ["especie", "Espécie"],
        ["descricao", "Descrição", "textarea"],
      ],
    };
    const gridBox = grid();
    valuesFields(gridBox, fields[tipo] || [], b.dados);
    if (tipo === "periodicidade")
      gridBox.append(
        field(
          "Unidade",
          b.dados.unidade || "dias",
          (v) => (b.dados.unidade = v),
          {
            options: [
              ["dias", "Dias"],
              ["meses", "Meses"],
              ["anos", "Anos"],
            ],
          },
        ),
      );
    if (tipo === "periodicidade") b.dados.unidade ||= "dias";
    if (tipo === "medicamento")
      gridBox.append(
        field(
          "Sujeito a controle especial",
          b.dados.controlado === true,
          (v) => (b.dados.controlado = v),
          { type: "checkbox" },
        ),
        field(
          "Código do produto do estoque (opcional)",
          b.dados.produtoId || "",
          (v) => (b.dados.produtoId = v),
        ),
      );
    if (tipo === "protocolo") {
      const etapas = E("div");
      b.dados.etapas ||= [];
      const add = () => {
        const x = { nome: "", intervalo: 0 };
        b.dados.etapas.push(x);
        etapas.append(
          grid(
            field("Aplicação prevista", "", (v) => (x.nome = v)),
            field(
              "Intervalo em dias definido pelo veterinário",
              0,
              (v) => (x.intervalo = Number(v)),
              { type: "number" },
            ),
          ),
        );
      };
      gridBox.append(etapas, button("Adicionar etapa", add));
      for (const x of [...b.dados.etapas])
        etapas.append(
          grid(
            field("Aplicação prevista", x.nome, (v) => (x.nome = v)),
            field(
              "Intervalo em dias",
              x.intervalo,
              (v) => (x.intervalo = Number(v)),
              { type: "number" },
            ),
          ),
        );
    }
    d.append(
      gridBox,
      field("Ativo", b.ativo, (v) => (b.ativo = v), { type: "checkbox" }),
      button(
        "Salvar cadastro",
        async () => {
          await api("cadastros" + (row ? "/" + row.id : ""), {
            method: row ? "PUT" : "POST",
            body: b,
          });
          d.close();
          await refresh();
        },
        true,
      ),
    );
  };
  C.perfil = async (petId, p) => {
    const d = dialog("Alertas e resumo clínico"),
      b = {
        tipo: "perfil",
        chave: String(petId),
        nome: "Perfil clínico · " + p.pet.nome,
        dados: { ...p.perfil, alergiasEstado: p.alergiasEstado },
        ativo: true,
      };
    const existing = await api("cadastros?tipo=perfil&chave=" + petId);
    const row = existing.linhas.find((x) => x.chave === String(petId));
    if (row) b.versao = row.versao;
    d.append(
      field(
        "Situação de alergias",
        b.dados.alergiasEstado,
        (v) => (b.dados.alergiasEstado = v),
        {
          options: [
            ["desconhecida", "Informação não fornecida"],
            ["nenhuma", "Nenhuma alergia conhecida — confirmado"],
            ["registrada", "Alergia registrada"],
          ],
        },
      ),
    );
    for (const [k, label] of [
      ["alergias", "Alergias registradas"],
      ["condicoes", "Condições crônicas e restrições"],
      ["medicacoes", "Medicamentos em uso"],
      ["observacoes", "Observações clínicas importantes"],
    ])
      d.append(
        field(label, b.dados[k] || "", (v) => (b.dados[k] = v), {
          type: "textarea",
        }),
      );
    d.append(
      button(
        "Salvar informações clínicas",
        async () => {
          await api("cadastros" + (row ? "/" + row.id : ""), {
            method: row ? "PUT" : "POST",
            body: b,
          });
          d.close();
          toast("Resumo clínico registrado.");
        },
        true,
      ),
    );
  };
  C.configuracoes = async (target) => {
    const status = await api("status"),
      h = await api("habilitacoes"),
      b = {
        versao: status.configVersao,
        menuVisivel: status.config.menuVisivel !== false,
        automacoes: status.config.automacoes === true,
        profissionais: [],
      },
      box = card("Empresa e acesso profissional");
    box.append(
      field(
        "Exibir módulo Clínica no menu",
        b.menuVisivel,
        (v) => (b.menuVisivel = v),
        { type: "checkbox" },
      ),
      field(
        "Habilitar processamento de automações clínicas",
        b.automacoes,
        (v) => (b.automacoes = v),
        { type: "checkbox" },
      ),
      E(
        "p",
        "As mensagens também precisam estar ativadas individualmente. Novas automações começam desativadas.",
        { class: "cl-muted" },
      ),
    );
    for (const u of h.usuarios) {
      const old = h.vinculos.find((x) => x.usuario_id === u.id),
        row = {
          usuarioId: u.id,
          profissionalId: old?.profissional_id || "",
          uf: old?.uf || "",
          ativo: old?.ativo ?? false,
        };
      b.profissionais.push(row);
      box.append(
        grid(
          E("strong", u.nome),
          field(
            "Profissional vinculado",
            row.profissionalId,
            (v) => (row.profissionalId = v),
            {
              options: [
                ["", "Sem habilitação clínica"],
                ...h.profissionais.map((x) => [
                  x.id,
                  x.nome + (x.crmv ? " · CRMV " + x.crmv : " · Sem CRMV"),
                ]),
              ],
            },
          ),
          field("UF do CRMV", row.uf, (v) => (row.uf = v.toUpperCase())),
          field(
            "Habilitado como médico-veterinário",
            row.ativo,
            (v) => (row.ativo = v),
            { type: "checkbox" },
          ),
        ),
      );
    }
    box.append(
      button(
        "Salvar configuração",
        async () => {
          const payload = {
            ...b,
            profissionais: b.profissionais.map((x) => ({
              ...x,
              ativo: !!x.profissionalId && x.ativo,
            })),
          };
          const r = await api("config", { method: "PUT", body: payload });
          b.versao = r.versao;
          toast("Configuração salva.");
        },
        true,
      ),
      C.E("a", "Abrir cadastro oficial de profissionais", {
        href: "/configuracoes/profissional.html",
        class: "cl-inline-link",
      }),
    );
    const accessBox = card("Permissões da equipe");
    const accesses = await api("cadastros?tipo=acesso&limite=100");
    for (const user of h.usuarios) {
      let old = accesses.linhas.find((x) => x.chave === String(user.id));
      const perms = new Set(old?.dados?.permissoes || []),
        row = card(user.nome);
      for (const [key, label] of [
        ["ler", "Consultar prontuários"],
        ["agenda", "Abrir atendimento e agendar retorno"],
        ["exames", "Receber resultados de exames"],
        ["documentos", "Consultar e baixar documentos"],
        ["cadastros", "Gerenciar cadastros auxiliares"],
        ["itens", "Adicionar itens ao atendimento"],
      ])
        row.append(
          field(
            label,
            perms.has(key),
            (v) => (v ? perms.add(key) : perms.delete(key)),
            { type: "checkbox" },
          ),
        );
      row.append(
        button("Salvar permissões", async () => {
          const r = await api("cadastros" + (old ? "/" + old.id : ""), {
            method: old ? "PUT" : "POST",
            body: {
              tipo: "acesso",
              chave: String(user.id),
              nome: user.nome,
              dados: { permissoes: [...perms] },
              ativo: true,
              ...(old ? { versao: old.versao } : {}),
            },
          });
          if (old) Object.assign(old, r);
          else {
            accesses.linhas.push(r);
            old = r;
            toast(
              "Permissões salvas. Atualize esta tela antes de alterar novamente.",
            );
          }
          toast("Permissões da empresa salvas.");
        }),
      );
      accessBox.append(row);
    }
    target.append(accessBox);
    target.append(box);
    const automation = await api("automacoes");
    for (const padrao of automation.padroes) {
      const model = automation.modelos.find((x) => x.tipo === padrao.tipo),
        cf = model?.configuracaoEnvio || padrao.configuracaoEnvio,
        b = {
          conteudo: model?.conteudo || padrao.conteudo,
          ativo: model?.ativo || false,
          hora: cf.hora || "09:00",
          dias: cf.dias || [0],
        };
      const n = card(padrao.titulo);
      let dias = b.dias.join(",");
      n.append(
        field("Ativa", b.ativo, (v) => (b.ativo = v), { type: "checkbox" }),
        field("Mensagem", b.conteudo, (v) => (b.conteudo = v), {
          type: "textarea",
        }),
        grid(
          field(
            "Dias de antecedência ou acompanhamento",
            dias,
            (v) => (dias = v),
          ),
          field("Horário", b.hora, (v) => (b.hora = v), { type: "time" }),
        ),
        button("Salvar automação", async () => {
          b.dias = dias.split(",").map((x) => Number(x.trim()));
          await api("automacoes/" + padrao.tipo, { method: "PUT", body: b });
          toast("Modelo salvo.");
        }),
        button("Restaurar padrão", () => {
          b.conteudo = padrao.conteudo;
          n.querySelector("textarea").value = b.conteudo;
        }),
      );
      target.append(n);
    }
  };
  C.exportarProntuario = (petId) =>
    C.pdf(
      "pacientes/" + petId + "/prontuario/pdf",
      "prontuario-" + petId + ".pdf",
    );
})();
