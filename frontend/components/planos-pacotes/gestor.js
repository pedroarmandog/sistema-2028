(async () => {
  "use strict";
  const U = window.PacotesUI,
    {
      E,
      api,
      botao,
      campo,
      modal,
      card,
      grid,
      busca,
      tabela,
      dinheiro,
      data,
      barras,
      aviso,
      chave,
    } = U,
    root = document.getElementById("pp-root");
  if (!root) return;
  root.classList.add("pp");
  let consumoOffset = 0,
    relatorioOffset = 0;
  let aba = "Visão geral",
    planos = [],
    cfg,
    filtros = Object.fromEntries(new URLSearchParams(location.search)),
    seq = 0;
  async function planoForm(p, aposSalvar) {
    const d = modal(p ? "Editar plano" : "Novo plano"),
      b = {
        nome: p?.nome || "",
        descricao: p?.descricao || "",
        valor: p?.valor ?? "",
        validade: p?.validade || 30,
        cicloCobranca: p?.dados?.cicloCobranca || p?.validade || 30,
        renovavel: p?.renovavel !== false,
        ativo: p?.ativo !== false,
        instrucoes: p?.dados?.instrucoes || "",
        frequencia: p?.dados?.frequencia || "semanal",
        itens: structuredClone(p?.dados?.itens || []),
      };
    d.classList.add("pp-plan-editor");
    const info = card(
        "Informações do plano",
        "Defina os cuidados e a proposta do seu pacote.",
      ),
      servicos = card(
        "Serviços inclusos",
        "Defina a quantidade total por ciclo: um plano com quatro banhos deve incluir 4 unidades do serviço de banho. A frequência não aumenta esse saldo.",
      ),
      disponibilidade = card("Disponibilidade"),
      resumo = card("Resumo financeiro"),
      footer = E("div", null, { class: "pp-modal-footer" });
    const numero = (v) =>
      Number(
        String(v || 0)
          .replace(/\.(?=\d{3}(?:\D|$))/g, "")
          .replace(",", "."),
      ) || 0;
    function totais() {
      const normal = b.itens.reduce(
          (n, i) => n + Number(i.preco || 0) * Number(i.quantidade || 0),
          0,
        ),
        final = numero(b.valor),
        economia = Math.max(0, normal - final),
        qtd = b.itens.reduce((n, i) => n + Number(i.quantidade || 0), 0);
      resumo.replaceChildren(E("h2", "Resumo financeiro"));
      const g = grid();
      for (const [l, v] of [
        ["Valor normal dos serviços", dinheiro(normal)],
        ["Valor final do plano", dinheiro(final)],
        ["Economia", dinheiro(economia)],
        [
          "Desconto",
          normal > 0 && economia > 0
            ? ((economia / normal) * 100).toLocaleString("pt-BR", {
                maximumFractionDigits: 1,
              }) + "%"
            : "—",
        ],
        ["Serviços inclusos", qtd],
      ]) {
        const n = E("div", null, { class: "pp-summary-item" });
        n.append(E("span", l), E("strong", v));
        g.append(n);
      }
      resumo.append(g);
      for (const row of servicos.querySelectorAll("[data-service-index]")) {
        const i = b.itens[Number(row.dataset.serviceIndex)];
        row.querySelector("[data-unit]").textContent = dinheiro(i.preco);
        row.querySelector("[data-subtotal]").textContent = dinheiro(
          numero(i.preco) * numero(i.quantidade),
        );
      }
    }
    info.append(
      grid(
        campo("Nome do plano", b.nome, (v) => (b.nome = v)),
        campo("Valor final (R$)", b.valor, (v) => {
          b.valor = v;
          totais();
        }),
        campo("Validade em dias", b.validade, (v) => (b.validade = v), {
          tipo: "number",
          min: 1,
        }),
        campo(
          "Ciclo de cobrança em dias",
          b.cicloCobranca,
          (v) => (b.cicloCobranca = v),
          { tipo: "number", min: 1 },
        ),
        campo("Frequência padrão", b.frequencia, (v) => (b.frequencia = v), {
          opcoes: frequencias(),
        }),
      ),
      campo("Descrição", b.descricao, (v) => (b.descricao = v), {
        tipo: "textarea",
      }),
      campo(
        "Instruções e observações",
        b.instrucoes,
        (v) => (b.instrucoes = v),
        { tipo: "textarea" },
      ),
    );
    function render() {
      servicos.replaceChildren(E("h2", "Serviços inclusos"));
      b.itens.forEach((it, index) => {
        const row = E("div", null, {
          class: "pp-service-row",
          "data-service-index": index,
        });
        const money = (label, attr) => {
          const n = E("div", null, { class: "pp-field" });
          n.append(E("span", label), E("strong", "", { [attr]: "" }));
          return n;
        };
        const remove = U.acao(
          "Remover",
          () => {
            b.itens.splice(index, 1);
            render();
          },
          "trash",
          "danger pp-icon-only",
        );
        remove.setAttribute(
          "aria-label",
          "Remover serviço " + (it.nome || index + 1),
        );
        remove.title = "Remover serviço";
        row.append(
          busca(
            "Pesquisar serviço",
            "servicos",
            (p) => {
              it.servicoId = p?.id || "";
              it.nome = p?.nome || "";
              it.preco = p?.preco || 0;
              totais();
            },
            () => "",
            it.nome,
          ),
          campo(
            "Quantidade",
            it.quantidade,
            (v) => {
              it.quantidade = v;
              totais();
            },
            { tipo: "number", min: 1 },
          ),
          campo(
            "Duração (minutos)",
            it.duracao || 60,
            (v) => (it.duracao = v),
            { tipo: "number", min: 5 },
          ),
          money("Valor individual", "data-unit"),
          money("Subtotal", "data-subtotal"),
          remove,
        );
        servicos.append(row);
      });
      if (!b.itens.length)
        servicos.append(
          E("p", "Adicione o primeiro serviço para compor o plano.", {
            class: "pp-muted",
          }),
        );
      servicos.append(
        U.acao(
          "Adicionar serviço",
          () => {
            b.itens.push({
              servicoId: "",
              nome: "",
              quantidade: 1,
              duracao: 60,
            });
            render();
          },
          "plus",
        ),
      );
      totais();
    }
    disponibilidade.append(
      grid(
        campo("Disponível para contratação", b.ativo, (v) => (b.ativo = v), {
          tipo: "checkbox",
        }),
        campo("Permitir renovação", b.renovavel, (v) => (b.renovavel = v), {
          tipo: "checkbox",
        }),
      ),
    );
    footer.append(
      botao("Cancelar", () => d.close()),
      U.acao(
        "Salvar plano",
        async () => {
          if (!b.nome.trim()) throw Error("Informe o nome do plano.");
          if (!b.itens.length || b.itens.some((i) => !i.servicoId))
            throw Error("Selecione os serviços na lista de pesquisa.");
          await api("planos" + (p ? "/" + p.id : ""), {
            method: p ? "PUT" : "POST",
            body: b,
          });
          d.close();
          aviso("Plano salvo com sucesso.");
          await atualizar();
          if (aposSalvar) await aposSalvar();
        },
        "save",
        "primary",
      ),
    );
    d.append(info, servicos, disponibilidade, resumo, footer);
    render();
  }
  function frequencias() {
    return [
      ["nenhuma", "Sem recorrência"],
      ["semanal", "Semanal"],
      ["diario", "Diário (todos os dias)"],
      ["quinzenal", "Quinzenal"],
      ["mensal", "Mensal"],
      ["dias", "A cada N dias"],
      ["semana", "Dias da semana"],
      ["personalizada", "Datas personalizadas"],
    ];
  }
  async function contratoForm(anterior) {
    const d = modal(anterior ? "Renovar plano" : "Nova contratação"),
      b = {
        chave: chave(),
        planoId: anterior?.plano_id || planos.find((p) => p.ativo)?.id || "",
        clienteId: anterior?.cliente_id || "",
        petId: anterior?.pet_id || "",
        inicio: new Intl.DateTimeFormat("en-CA", {
          timeZone: "America/Sao_Paulo",
        }).format(new Date()),
        fim: "",
        valor: "",
        formaPagamento: "",
        pago: false,
        parcelas: 1,
        recorrencia: {
          tipo: "nenhuma",
          automatico: true,
          hora: "10:00",
          quantidade: 4,
          servicoId: "",
          intervalo: 7,
          dias: [],
          datas: [],
        },
      };
    const avisoPrevia = E("div", null, { class: "pp-schedule" });
    let preview = false,
      baseRecorrencia = b.inicio,
      revisao = 0;
    let recalcularAgenda = () => {};
    function invalidar(limparAjustes = true) {
      revisao++;
      preview = false;
      delete b.previaHash;
      if (limparAjustes) delete b.recorrencia.ajustes;
      avisoPrevia.replaceChildren();
      recalcularAgenda();
    }
    const diasSemana = [
      "Domingo",
      "Segunda-feira",
      "Terça-feira",
      "Quarta-feira",
      "Quinta-feira",
      "Sexta-feira",
      "Sábado",
    ];
    const weekday = () =>
      new Date((b.recorrencia.inicio || b.inicio) + "T12:00:00Z").getUTCDay();
    function plano() {
      return planos.find((p) => p.id === b.planoId);
    }
    function detalhesPlano() {
      const p = plano();
      if (!p) return;
      b.valor = p.valor;
      const dt = new Date(b.inicio + "T12:00:00Z");
      if (!Number.isFinite(dt.getTime())) return;
      dt.setUTCDate(dt.getUTCDate() + p.validade - 1);
      b.fim = dt.toISOString().slice(0, 10);
      b.recorrencia.inicio = b.inicio;
      baseRecorrencia = b.inicio;
      b.recorrencia.servicoId = p.dados.itens[0]?.servicoId || "";
      b.recorrencia.quantidade = p.dados.itens[0]?.quantidade || 1;
    }
    if (anterior) {
      const proximo = new Date(anterior.fim + "T12:00:00Z");
      proximo.setUTCDate(proximo.getUTCDate() + 1);
      b.inicio = proximo.toISOString().slice(0, 10);
    }
    detalhesPlano();
    if (anterior) {
      const preferencias = anterior.dados.recorrencia || {};
      const tipo = preferencias.tipo || anterior.dados.frequencia || "nenhuma";
      if (frequencias().some(([id]) => id === tipo)) {
        b.recorrencia = {
          ...b.recorrencia,
          ...structuredClone(preferencias),
          tipo,
          automatico: true,
          inicio: b.inicio,
          datas: [],
          ajustes: undefined,
        };
        if (
          !plano()?.dados.itens.some(
            (x) => x.servicoId === b.recorrencia.servicoId,
          )
        )
          b.recorrencia.servicoId = plano()?.dados.itens[0]?.servicoId || "";
      }
    }
    d.classList.add("pp-contract-editor");
    const form = E("div", null, { class: "pp-contract-layout" });
    d.append(form);
    function render() {
      recalcularAgenda = () => {};
      form.replaceChildren();
      if (anterior)
        form.append(
          E(
            "p",
            anterior.dados.cliente +
              " · " +
              anterior.dados.pet +
              " — o histórico do ciclo anterior será preservado.",
          ),
        );
      else {
        const petBox = E("div");
        if (b.clienteId)
          petBox.append(
            busca(
              "Pesquisar pet deste cliente",
              "pets",
              (p) => {
                b.petId = p?.id || "";
                b.petNome = p?.nome || "";
                invalidar();
              },
              () =>
                b.clienteId ? "&clienteId=" + b.clienteId : "&clienteId=-1",
              b.petNome || "",
            ),
          );
        form.append(
          grid(
            busca(
              "Pesquisar cliente",
              "clientes",
              (c) => {
                b.clienteId = c?.id || "";
                b.clienteNome = c?.nome || "";
                invalidar();
                b.petId = "";
                b.petNome = "";
                petBox.replaceChildren(
                  busca(
                    "Pesquisar pet deste cliente",
                    "pets",
                    (p) => {
                      b.petId = p?.id || "";
                      b.petNome = p?.nome || "";
                      invalidar();
                    },
                    () =>
                      b.clienteId
                        ? "&clienteId=" + b.clienteId
                        : "&clienteId=-1",
                  ),
                );
              },
              () => "",
              b.clienteNome || "",
            ),
            petBox,
          ),
        );
      }
      if (anterior)
        form.append(
          campo(
            "Encerrar antecipadamente o ciclo anterior",
            b.encerrarAnterior === true,
            (v) => {
              b.encerrarAnterior = v;
              invalidar(false);
            },
            { tipo: "checkbox" },
          ),
        );
      form.append(
        grid(
          campo(
            "Plano",
            b.planoId,
            (v) => {
              b.planoId = v;
              detalhesPlano();
              invalidar();
              render();
            },
            {
              opcoes: planos.filter((p) => p.ativo).map((p) => [p.id, p.nome]),
            },
          ),
          campo(
            "Início",
            b.inicio,
            (v) => {
              b.inicio = v;
              detalhesPlano();
              invalidar();
              render();
            },
            { tipo: "date" },
          ),
          campo(
            "Vencimento",
            b.fim,
            (v) => {
              b.fim = v;
              invalidar();
              render();
            },
            { tipo: "date" },
          ),
          campo("Valor contratado (R$)", b.valor, (v) => {
            b.valor = v;
            invalidar(false);
          }),
        ),
        grid(
          campo("Forma de pagamento", b.formaPagamento, (v) => {
            b.formaPagamento = v;
            invalidar(false);
          }),
          campo(
            "Pagamento confirmado",
            b.pago,
            (v) => {
              b.pago = v;
              invalidar(false);
            },
            {
              tipo: "checkbox",
            },
          ),
          campo(
            "Parcelas",
            b.parcelas,
            (v) => {
              b.parcelas = v;
              invalidar(false);
            },
            {
              tipo: "number",
              min: 1,
            },
          ),
        ),
        campo(
          "Frequência de agendamento",
          b.recorrencia.tipo,
          (v) => {
            b.recorrencia.tipo = v;
            invalidar();
            render();
          },
          { opcoes: frequencias() },
        ),
      );
      if (b.recorrencia.tipo !== "nenhuma") {
        form.append(
          grid(
            campo(
              "Serviço recorrente",
              b.recorrencia.servicoId,
              (v) => {
                b.recorrencia.servicoId = v;
                invalidar();
              },
              {
                opcoes: (plano()?.dados.itens || []).map((x) => [
                  x.servicoId,
                  x.nome,
                ]),
              },
            ),
            campo(
              "Horário",
              b.recorrencia.hora,
              (v) => {
                b.recorrencia.hora = v;
                invalidar();
              },
              { tipo: "time" },
            ),
            campo(
              "Ocorrências",
              b.recorrencia.quantidade,
              (v) => {
                b.recorrencia.quantidade = v;
                invalidar();
              },
              { tipo: "number", min: 1 },
            ),
            busca(
              "Profissional (opcional)",
              "profissionais",
              (p) => {
                b.recorrencia.profissionalId = p?.id || null;
                b.recorrencia.profissionalNome = p?.nome || "";
                invalidar();
              },
              () => "",
              b.recorrencia.profissionalNome || "",
            ),
          ),
        );
        if (b.recorrencia.tipo === "dias")
          form.append(
            campo(
              "Intervalo em dias",
              b.recorrencia.intervalo,
              (v) => {
                b.recorrencia.intervalo = v;
                invalidar();
              },
              { tipo: "number", min: 1 },
            ),
          );
        if (b.recorrencia.tipo === "semana") {
          const dias = E("div", null, { class: "pp-checks" });
          for (const [n, l] of [
            "Domingo",
            "Segunda",
            "Terça",
            "Quarta",
            "Quinta",
            "Sexta",
            "Sábado",
          ].entries())
            dias.append(
              campo(
                l,
                b.recorrencia.dias.includes(n),
                (v) => {
                  b.recorrencia.dias = v
                    ? [...b.recorrencia.dias, n]
                    : b.recorrencia.dias.filter((x) => x !== n);
                  invalidar();
                },
                { tipo: "checkbox" },
              ),
            );
          form.append(dias);
        }
        const r = b.recorrencia,
          custom = r.tipo === "personalizada";
        const agendaBox = card(
          custom
            ? "Escolha as datas no calendário"
            : "Dias e datas dos atendimentos",
          custom
            ? "Clique nas datas desejadas. Cada data utiliza um serviço do saldo contratado."
            : "Escolha a primeira data possível e a regra. Confira a prévia para validar todas as datas e a disponibilidade.",
        );
        const rules = grid();
        let calendar;
        const primeira = campo(
          "Primeira data possível",
          r.inicio || b.inicio,
          (v) => {
            r.inicio = v;
            baseRecorrencia = v;
            if (v && ["semanal", "quinzenal"].includes(r.tipo)) {
              r.diaSemana = weekday();
              const select = rules.querySelector("select");
              if (select) select.value = r.diaSemana;
            }
            invalidar();
          },
          { tipo: "date" },
        );
        const dateInput = primeira.querySelector("input");
        dateInput.min = b.inicio;
        dateInput.max = b.fim;
        if (!custom) rules.append(primeira);
        if (["semanal", "quinzenal"].includes(r.tipo)) {
          if (r.diaSemana == null) r.diaSemana = weekday();
          rules.append(
            campo(
              "Dia da semana",
              r.diaSemana,
              (v) => {
                r.diaSemana = Number(v);
                const dt = new Date(
                  (baseRecorrencia || b.inicio) + "T12:00:00Z",
                );
                dt.setUTCDate(
                  dt.getUTCDate() + ((r.diaSemana - dt.getUTCDay() + 7) % 7),
                );
                r.inicio = dt.toISOString().slice(0, 10);
                dateInput.value = r.inicio;

                invalidar();
              },
              { opcoes: diasSemana.map((name, i) => [i, name]) },
            ),
          );
        }
        if (r.tipo === "mensal") {
          r.modoMensal ||= "dia";
          rules.append(
            campo(
              "Repetir mensalmente por",
              r.modoMensal,
              (v) => {
                r.modoMensal = v;
                if (v === "semana") {
                  r.diaSemana ??= weekday();
                  r.ordemSemana ??= 1;
                } else r.diaMes ??= Number((r.inicio || b.inicio).slice(8));
                invalidar();
                render();
              },
              {
                opcoes: [
                  ["dia", "Dia do mês"],
                  ["semana", "Semana e dia da semana"],
                ],
              },
            ),
          );
          if (r.modoMensal === "dia") {
            r.diaMes ??= Number((r.inicio || b.inicio).slice(8));
            rules.append(
              campo(
                "Dia do mês",
                r.diaMes,
                (v) => {
                  r.diaMes = Number(v);
                  invalidar();
                },
                { tipo: "number", min: 1 },
              ),
            );
            agendaBox.append(
              E(
                "p",
                "Se o mês não tiver o dia escolhido (por exemplo, dia 31), será usado o último dia desse mês.",
                { class: "pp-muted" },
              ),
            );
          } else {
            r.diaSemana ??= weekday();
            r.ordemSemana ??= 1;
            rules.append(
              campo(
                "Semana do mês",
                r.ordemSemana,
                (v) => {
                  r.ordemSemana = Number(v);
                  invalidar();
                },
                {
                  opcoes: [
                    [1, "Primeira"],
                    [2, "Segunda"],
                    [3, "Terceira"],
                    [4, "Quarta"],
                    [-1, "Última"],
                  ],
                },
              ),
              campo(
                "Dia da semana no mês",
                r.diaSemana,
                (v) => {
                  r.diaSemana = Number(v);
                  invalidar();
                },
                { opcoes: diasSemana.map((name, i) => [i, name]) },
              ),
            );
          }
        }
        if (r.tipo === "diario")
          agendaBox.append(
            E(
              "p",
              "Um atendimento por dia, incluindo sábados e domingos, no horário informado, até completar as ocorrências. A prévia verifica conflitos e saldo.",
              { class: "pp-muted" },
            ),
          );
        calendar = U.calendario({
          inicio: b.inicio,
          fim: b.fim,
          selecionadas: custom ? r.datas : [],
          multiplo: custom,
          onchange: (dates) => {
            if (custom) {
              r.datas = dates;
              r.quantidade = dates.length;
              const q = [...form.querySelectorAll("label")]
                .find(
                  (l) => l.querySelector("span")?.textContent === "Ocorrências",
                )
                ?.querySelector("input");
              if (q) q.value = dates.length;
            } else {
              r.inicio = dates[0];
              baseRecorrencia = dates[0];
              dateInput.value = r.inicio;
              if (["semanal", "quinzenal"].includes(r.tipo)) {
                r.diaSemana = weekday();
                const select = rules.querySelector("select");
                if (select) select.value = r.diaSemana;
              }
            }
            invalidar();
          },
        });
        if (custom) {
          const q = [...form.querySelectorAll("label")]
            .find((l) => l.querySelector("span")?.textContent === "Ocorrências")
            ?.querySelector("input");
          if (q) {
            q.readOnly = true;
            q.title = "Calculado pelas datas selecionadas no calendário";
          }
          r.quantidade = r.datas.length;
          if (q) q.value = r.quantidade;
        }
        agendaBox.classList.add("pp-contract-agenda");
        const previstos = E("div", null, {
            class: "pp-occurrences",
            "aria-live": "polite",
          }),
          resumoContrato = E("div", null, { class: "pp-contract-summary" });
        recalcularAgenda = () => {
          previstos.replaceChildren();
          resumoContrato.replaceChildren();
          const item = plano()?.dados.itens.find(
              (x) => x.servicoId === r.servicoId,
            ),
            saldo = Number(item?.quantidade || 0);
          let datas = [];
          try {
            if (!window.PacotesRecorrencia)
              throw Error("Recarregue a página para atualizar o calendário.");
            datas = window.PacotesRecorrencia.recorrencia(r, b.inicio, b.fim, {
              saldo,
            });
            r.quantidade = datas.length;
          } catch (e) {
            r.quantidade = 0;
            // Preserve os campos para corrigir uma data inválida sem apagar os demais ajustes.
            if (r.ajustes?.length) {
              try {
                datas = window.PacotesRecorrencia.recorrencia(
                  { ...r, ajustes: undefined },
                  b.inicio,
                  b.fim,
                  { saldo },
                ).map((dt) => {
                  const ajuste = r.ajustes.find((x) => x.origem === dt.data);
                  return ajuste ? { ...dt, ...ajuste } : dt;
                });
                r.quantidade = datas.length;
              } catch {}
            }
            previstos.append(E("p", e.message, { class: "pp-warning" }));
          }
          const q = [...form.querySelectorAll("label")]
            .find((l) => l.querySelector("span")?.textContent === "Ocorrências")
            ?.querySelector("input");
          if (q) {
            q.value = r.quantidade;
            q.readOnly = true;
            q.title = "Calculado pela frequência, validade e saldo contratado";
          }
          calendar.atualizarSelecao(datas.map((x) => x.data));
          previstos.append(E("h3", "Atendimentos previstos · " + datas.length));
          for (const dt of datas) {
            const row = E("div", null, { class: "pp-occurrence" }),
              origem = dt.origem || dt.data;
            const ajustar = (chave, valor) => {
              const ajuste = {
                origem,
                data: dt.data,
                hora: dt.hora,
                [chave]: valor,
              };
              r.ajustes = [
                ...(r.ajustes || []).filter((x) => x.origem !== origem),
                ajuste,
              ];
              invalidar(false);
            };
            row.append(
              campo("Data do atendimento", dt.data, (v) => ajustar("data", v), {
                tipo: "date",
              }),
              campo(
                "Horário do atendimento",
                dt.hora,
                (v) => ajustar("hora", v),
                { tipo: "time" },
              ),
            );
            row.querySelector('input[type="date"]').min = b.inicio;
            row.querySelector('input[type="date"]').max = b.fim;
            const diaSemana = new Date(
              dt.data + "T12:00:00Z",
            ).toLocaleDateString("pt-BR", { weekday: "long", timeZone: "UTC" });
            row.append(
              E(
                "small",
                diaSemana +
                  " · " +
                  (item?.nome || "Serviço") +
                  (r.profissionalNome ? " · " + r.profissionalNome : ""),
              ),
              E("small", "Disponibilidade ainda não conferida", {
                class: "pp-occurrence-status",
              }),
            );
            row.dataset.origem = origem;
            previstos.append(row);
          }
          const total = (plano()?.dados.itens || []).reduce(
            (n, x) => n + Number(x.quantidade),
            0,
          );
          const ciclo = Number(
            plano()?.dados.cicloCobranca || plano()?.validade || 30,
          );
          const cobranca = new Date(b.inicio + "T12:00:00Z");
          cobranca.setUTCDate(cobranca.getUTCDate() + ciclo);
          resumoContrato.append(
            E("h3", plano()?.nome || "Resumo da contratação"),
          );
          for (const [nome, valor] of [
            ["Serviços contratados", total],
            [item?.nome || "Serviço recorrente", saldo],
            ["Agendamentos previstos", datas.length],
            [
              "Serviços deste tipo sem agendar",
              Math.max(0, saldo - datas.length),
            ],
            ["Valor contratado", dinheiro(b.valor)],
            ["Validade", data(b.inicio) + " a " + data(b.fim)],
            [
              "Frequência",
              frequencias().find((x) => x[0] === r.tipo)?.[1] || r.tipo,
            ],
            ["Horário padrão", r.hora],
            [
              "Próxima renovação",
              plano()?.renovavel && b.fim
                ? data(
                    new Date(
                      new Date(b.fim + "T12:00:00Z").getTime() + 86400000,
                    )
                      .toISOString()
                      .slice(0, 10),
                  )
                : "Não prevista",
            ],
            ["Ciclo de cobrança", ciclo + " dias"],
            [
              "Referência da próxima cobrança",
              Number.isFinite(cobranca.getTime())
                ? data(cobranca.toISOString().slice(0, 10))
                : "—",
            ],
          ]) {
            const line = E("div");
            line.append(E("span", nome), E("strong", valor));
            resumoContrato.append(line);
          }
          if (saldo === 1)
            resumoContrato.append(
              E(
                "p",
                "Este plano inclui apenas 1 unidade deste serviço. Para quatro banhos, revise a quantidade nos serviços do plano antes de contratar. Contratos existentes não serão alterados.",
                { class: "pp-warning" },
              ),
            );
          if (!custom && datas.length === saldo) {
            try {
              const possiveis = window.PacotesRecorrencia.recorrencia(
                { ...r, ajustes: undefined },
                b.inicio,
                b.fim,
                { saldo: 1000 },
              ).length;
              if (possiveis > saldo)
                resumoContrato.append(
                  E(
                    "p",
                    "Existem outras datas possíveis na validade, mas os agendamentos foram limitados ao saldo contratado. Revise os serviços do plano se desejar mais atendimentos.",
                    { class: "pp-warning" },
                  ),
                );
            } catch {}
          }
          if (saldo > datas.length)
            resumoContrato.append(
              E(
                "p",
                "Há saldo sem agendamento nesta regra/validade. Ele permanece no contrato; não foram inventadas datas fora da validade. Máximo de 100 agendamentos por contratação.",
                { class: "pp-warning" },
              ),
            );
          resumoContrato.append(
            botao("Revisar quantidade do plano", () =>
              planoForm(plano(), () => {
                invalidar();
                render();
              }),
            ),
          );
          resumoContrato.append(
            E(
              "small",
              "Agendar não consome serviços. A cobrança é uma referência do ciclo; não há cobrança automática adicional. Confira a disponibilidade antes de confirmar.",
            ),
          );
        };
        agendaBox.append(
          rules,
          calendar,
          previstos,
          resumoContrato,
          E(
            "p",
            "As ocorrências devem caber na validade do contrato e no saldo do serviço. O horário informado é aplicado às datas escolhidas.",
            { class: "pp-muted" },
          ),
        );
        form.append(agendaBox);
      }
      form.append(
        campo(
          "Observações",
          b.observacoes || "",
          (v) => {
            b.observacoes = v;
            invalidar(false);
          },
          {
            tipo: "textarea",
          },
        ),
        botao("Conferir datas e disponibilidade", async () => {
          if (!b.clienteId || !b.petId)
            throw Error(
              "Selecione o cliente e o pet nos resultados da pesquisa antes de conferir as datas.",
            );
          if (
            b.recorrencia.tipo === "personalizada" &&
            !b.recorrencia.datas.length
          )
            throw Error("Selecione pelo menos uma data no calendário.");
          const atual = revisao;
          const r = await api("previa", { method: "POST", body: b });
          if (atual !== revisao || !d.isConnected) return;
          preview = r.podeConfirmar ?? r.disponivel !== false;
          b.previaHash = r.previaHash;
          avisoPrevia.textContent = r.datas.length
            ? r.datas.map((x) => data(x.data) + " às " + x.hora).join(" · ")
            : "Contratação sem agendamentos automáticos.";
          for (const slot of r.disponibilidade || []) {
            const linha = [...form.querySelectorAll(".pp-occurrence")].find(
              (x) => x.dataset.origem === (slot.origem || slot.data),
            );
            const status = linha?.querySelector(".pp-occurrence-status");
            if (status) {
              status.textContent = slot.disponivel ? "Disponível" : slot.motivo;
              status.classList.toggle("pp-warning", !slot.disponivel);
              status.classList.toggle("pp-slot-ok", slot.disponivel);
            }
            const avisoSlot = E(
              "p",
              data(slot.data) +
                " às " +
                slot.hora +
                " — " +
                (slot.disponivel ? "Disponível" : slot.motivo),
              { class: slot.disponivel ? "pp-slot-ok" : "pp-warning" },
            );
            avisoPrevia.append(avisoSlot);
          }
          if (preview && (r.disponibilidade || []).some((slot) => !slot.disponivel))
            avisoPrevia.append(
              E("strong", "Aviso: já existem agendamentos nas datas e horários indicados. Você pode confirmar a contratação mesmo assim.", { class: "pp-warning" }),
            );
          if (!preview)
            avisoPrevia.append(
              E(
                "strong",
                "Revise os dias, horários ou bloqueios informados e confira novamente.",
              ),
            );
        }),
        avisoPrevia,
        botao(
          anterior ? "Confirmar renovação" : "Confirmar contratação",
          async () => {
            if (!b.clienteId || !b.petId)
              throw Error(
                "Selecione o cliente e o pet nos resultados da pesquisa.",
              );
            if (!b.formaPagamento.trim())
              throw Error("Informe a forma de pagamento.");
            if (b.recorrencia.tipo !== "nenhuma" && !preview)
              throw Error("Confira a prévia das datas antes de confirmar.");
            await api(
              anterior ? "contratos/" + anterior.id + "/renovar" : "contratos",
              { method: "POST", body: b },
            );
            d.close();
            await atualizar();
          },
          "primary",
        ),
      );
      const main = E("div", null, { class: "pp-contract-main" }),
        side = E("aside", null, { class: "pp-contract-side" }),
        footer = E("div", null, {
          class: "pp-modal-footer pp-contract-footer",
        });
      const children = [...form.children];
      let secao;
      function novaSecao(titulo) {
        secao = E("section", null, { class: "pp-contract-section" });
        secao.append(E("h3", titulo));
        main.append(secao);
      }
      for (const child of children) {
        if (child.classList.contains("pp-contract-agenda")) side.append(child);
        else if (child === avisoPrevia) side.append(child);
        else if (child.tagName === "BUTTON") footer.append(child);
        else {
          const labels = [...child.querySelectorAll(".pp-field > span")].map(
            (x) => x.textContent,
          );
          if (
            child.querySelector('[aria-label="Pesquisar cliente"]') ||
            (!secao && anterior)
          )
            novaSecao("Cliente e pet");
          else if (labels.includes("Plano")) novaSecao("Informações do plano");
          else if (labels.includes("Forma de pagamento"))
            novaSecao("Pagamento");
          else if (
            child.matches(".pp-field") &&
            child.firstChild?.textContent === "Frequência de agendamento"
          )
            novaSecao("Agendamento recorrente");
          if (!secao) novaSecao("Contratação");
          secao.append(child);
        }
      }
      if (!side.querySelector(".pp-contract-agenda")) {
        const resumo = card(
            "Resumo da contratação",
            "Sem agendamentos automáticos. O saldo poderá ser utilizado dentro da validade.",
          ),
          detalhes = E("div", null, { class: "pp-contract-summary" });
        resumo.append(detalhes);
        side.prepend(resumo);
        recalcularAgenda = () => {
          detalhes.replaceChildren(E("h3", plano()?.nome || "Plano"));
          for (const [nome, valor] of [
            ["Valor contratado", dinheiro(b.valor)],
            ["Validade", data(b.inicio) + " a " + data(b.fim)],
            [
              "Ciclo de cobrança",
              (plano()?.dados.cicloCobranca || plano()?.validade) + " dias",
            ],
            ...(plano()?.dados.itens || []).map((x) => [
              x.nome,
              x.quantidade + " serviços",
            ]),
            ["Agendamentos previstos", 0],
          ]) {
            const linha = E("div");
            linha.append(E("span", nome), E("strong", valor));
            detalhes.append(linha);
          }
        };
      }
      form.replaceChildren(main, side, footer);
      recalcularAgenda();
    }
    render();
  }
  async function detalhe(c) {
    const r = await api("contratos/" + c.id),
      d = modal(r.dados.nome);
    d.append(
      E("p", r.dados.cliente + " · " + r.dados.pet),
      E("span", r.situacao.replaceAll("_", " "), { class: "pp-badge" }),
      E("p", "Validade: " + data(r.inicio) + " a " + data(r.fim)),
      barras(r.dados.itens),
      E("a", "Extrato atualizado, envio e histórico", {
        href:
          "/integracoes/relacionamento.html?contrato=" +
          encodeURIComponent(c.id),
      }),
    );
    const fin = card(
      "Financeiro",
      "Recebido: " +
        dinheiro(r.financeiro.pago) +
        " · Pendente: " +
        dinheiro(r.financeiro.pendente),
    );
    for (const rec of r.recebiveis) {
      const row = E("div", null, { class: "pp-actions" });
      row.append(
        E(
          "p",
          "Parcela " +
            rec.parcelaNumero +
            " · " +
            data(rec.dataVencimento) +
            " · " +
            dinheiro(rec.valor) +
            " · " +
            rec.status,
        ),
      );
      if (Number(rec.valor) > Number(rec.valorPago))
        row.append(
          botao("Registrar pagamento", async () => {
            const f = modal("Confirmar recebimento"),
              b = {
                chave: chave(),
                receberId: rec.id,
                valor: (Number(rec.valor) - Number(rec.valorPago)).toFixed(2),
                formaPagamento: rec.formaPagamento || "",
              };
            f.append(
              campo("Valor recebido", b.valor, (v) => (b.valor = v)),
              campo(
                "Forma de pagamento",
                b.formaPagamento,
                (v) => (b.formaPagamento = v),
              ),
              botao(
                "Confirmar recebimento",
                async () => {
                  await api("contratos/" + r.id + "/receber", {
                    method: "POST",
                    body: b,
                  });
                  f.close();
                  d.close();
                  await detalhe(r);
                },
                "primary",
              ),
            );
          }),
        );
      fin.append(row);
    }
    d.append(fin);
    const acoes = E("div", null, { class: "pp-actions" });
    if (r.estado === "ativo") {
      if (r.dados.renovavel)
        acoes.append(
          botao("Renovar plano", () => {
            d.close();
            return contratoForm(r);
          }),
        );
      acoes.append(
        botao(
          "Cancelar contrato",
          async () => {
            if (
              !confirm(
                "Cancelar o contrato e os agendamentos ainda não finalizados? Os recebimentos serão preservados para conciliação.",
              )
            )
              return;
            await api("contratos/" + r.id + "/cancelar", {
              method: "POST",
              body: {},
            });
            d.close();
            await atualizar();
          },
          "danger",
        ),
      );
    }
    d.append(
      acoes,
      E("h3", "Histórico de consumo"),
      tabela(
        [
          "Serviço",
          "Quantidade",
          "Data",
          "Profissional",
          "Usuário",
          "Situação",
          "Ação",
        ],
        r.consumos.map((x) => [
          r.dados.itens.find((i) => i.servicoId === x.servico_id)?.nome,
          x.quantidade,
          new Date(x.createdAt).toLocaleString("pt-BR", {
            timeZone: "America/Sao_Paulo",
          }),
          x.profissional || "—",
          x.usuario_id || "Sistema",
          x.estornado ? "Estornado" : "Confirmado",
          x.estornado
            ? "—"
            : botao("Estornar", async () => {
                const f = modal("Estorno autorizado"),
                  b = { justificativa: "" };
                f.append(
                  campo(
                    "Justificativa obrigatória",
                    b.justificativa,
                    (v) => (b.justificativa = v),
                    { tipo: "textarea" },
                  ),
                  botao(
                    "Confirmar estorno",
                    async () => {
                      await api("consumos/" + x.id + "/estornar", {
                        method: "POST",
                        body: b,
                      });
                      f.close();
                      d.close();
                      await detalhe(r);
                    },
                    "danger",
                  ),
                );
              }),
        ]),
      ),
    );
    if (r.agendamentos.length) {
      d.append(E("h3", "Atendimentos vinculados"));
      for (const a of r.agendamentos) {
        const row = E("div", null, { class: "pp-actions" }),
          link = E("a", "Abrir agendamento #" + a.agendamento_id, {
            href: "/agendamento-detalhes.html?id=" + a.agendamento_id,
            class: "pp-btn",
          });
        row.append(
          link,
          botao("Check-in / Check-out", () =>
            window.PacotesAtendimento.abrir(a.agendamento_id),
          ),
        );
        d.append(row);
      }
    }
  }
  const nomes = {
    ativos: "Planos ativos",
    vendidosMes: "Vendidos no mês",
    recebidoMes: "Recebido no mês",
    previstoRenovacoes: "Renovações previstas (7 dias)",
    proximos: "Próximos do vencimento",
    aguardando: "Aguardando pagamento",
    vencidos: "Vencidos",
    consumidos: "Serviços consumidos",
    disponiveis: "Serviços disponíveis",
    taxaRenovacao: "Taxa de renovação",
  };
  let modoPlanos = "cards",
    mesesGrafico = 6,
    graficoInicio = "",
    graficoFim = "";
  const statusTone = (s) =>
    ["vencido", "cancelado"].includes(s)
      ? "danger"
      : ["proximo_vencimento", "aguardando_pagamento", "esgotado"].includes(s)
        ? "warning"
        : s === "renovado"
          ? "brand"
          : "success";
  const tituloStatus = (s) =>
    String(s || "")
      .replaceAll("_", " ")
      .replace(/^./, (c) => c.toUpperCase());
  const go = (s) => {
    aba = s;
    return atualizar();
  };
  function cabecalho(titulo, texto, action) {
    const n = E("div", null, { class: "pp-section-head" }),
      t = E("div");
    t.append(E("h2", titulo));
    if (texto) t.append(E("p", texto, { class: "pp-muted" }));
    n.append(t);
    if (action) n.append(action);
    return n;
  }
  function consumo(c) {
    const n = E("div", null, { class: "pp-usage" }),
      items = c.dados.itens || [],
      usado = items.reduce((a, x) => a + Number(x.consumida || 0), 0),
      total = items.reduce((a, x) => a + Number(x.quantidade || 0), 0);
    n.append(
      E(
        "small",
        usado +
          " utilizados · " +
          Math.max(0, total - usado) +
          " restantes · " +
          (total ? Math.round((usado / total) * 100) : 0) +
          "%",
      ),
      E("progress", null, {
        max: Math.max(total, 1),
        value: usado,
        "aria-label": "Serviços consumidos de " + c.dados.pet,
      }),
    );
    n.title = items
      .map(
        (x) =>
          x.nome +
          ": " +
          Number(x.consumida || 0) +
          " de " +
          x.quantidade +
          " utilizados",
      )
      .join(" · ");
    return n;
  }
  async function visao(dest, query) {
    const [r, a] = await Promise.all([
        api("visao-geral?" + query),
        api("analise?" + query),
      ]),
      keys = Object.keys(nomes),
      icons = [
        "layers",
        "cart",
        "dollar",
        "refresh",
        "calendar",
        "card",
        "warning",
        "check",
        "layers",
        "target",
      ],
      tones = [
        "brand",
        "orange",
        "success",
        "orange",
        "brand",
        "orange",
        "danger",
        "brand",
        "brand",
        "orange",
      ];
    const main = E("div", null, { class: "pp-main-stats" }),
      secondary = E("div", null, { class: "pp-secondary-stats" });
    keys.forEach((k, i) => {
      const val = ["recebidoMes", "previstoRenovacoes"].includes(k)
        ? dinheiro(r[k])
        : r[k] + (k === "taxaRenovacao" ? "%" : "");
      (i < 4 ? main : secondary).append(
        U.metrica(nomes[k], val, icons[i], tones[i], a.comparacoes[k]),
      );
    });
    dest.append(main, secondary);
    const panels = E("div", null, { class: "pp-dashboard-panels" }),
      chart = card(),
      renew = card(),
      controls = E("div", null, { class: "pp-segmented" }),
      chartBody = E("div");
    async function reload() {
      chartBody.replaceChildren(U.skeleton());
      try {
        const params = new URLSearchParams(query);
        if (mesesGrafico === "custom") {
          params.set("graficoInicio", graficoInicio);
          params.set("graficoFim", graficoFim);
        } else params.set("meses", mesesGrafico);
        const a = await api("analise?" + params);
        chartBody.replaceChildren(U.grafico(a.serie));
      } catch (e) {
        chartBody.replaceChildren(
          E("p", e.message, { class: "pp-error", role: "alert" }),
        );
      }
    }
    const custom = E("div", null, { class: "pp-chart-dates" });
    custom.hidden = mesesGrafico !== "custom";
    for (const [value, label] of [
      [6, "Últimos 6 meses"],
      [12, "Últimos 12 meses"],
      ["custom", "Personalizado"],
    ]) {
      const b = botao(label, async () => {
        mesesGrafico = value;
        for (const x of controls.children)
          x.classList.toggle("selected", x === b);
        custom.hidden = value !== "custom";
        if (value !== "custom") await reload();
      });
      b.classList.toggle("selected", mesesGrafico === value);
      controls.append(b);
    }
    custom.append(
      campo("Início do gráfico", graficoInicio, (v) => (graficoInicio = v), {
        tipo: "date",
      }),
      campo("Fim do gráfico", graficoFim, (v) => (graficoFim = v), {
        tipo: "date",
      }),
      botao("Atualizar gráfico", reload),
    );
    chart.append(
      cabecalho("Evolução dos planos", "Contratações por mês", controls),
      custom,
      chartBody,
    );
    chartBody.append(U.grafico(a.serie));
    renew.append(
      cabecalho(
        "Próximas renovações",
        null,
        U.acao("Ver todas", () => go("Renovações"), "arrow", "pp-link"),
      ),
    );
    if (a.renovacoes.length)
      renew.append(
        tabela(
          ["Pet / tutor", "Plano", "Renovação", "Valor", "Prazo"],
          a.renovacoes.map((c) => [
            U.identidade(c.dados.pet, c.dados.cliente, c.foto),
            U.badge(c.dados.nome, "brand"),
            data(c.fim),
            dinheiro(c.valor),
            U.badge(
              c.dias === 0 ? "Hoje" : "Em " + c.dias + " dias",
              c.dias <= 7 ? "warning" : "brand",
            ),
          ]),
        ),
      );
    else
      renew.append(
        U.vazio(
          "Nenhuma renovação prevista",
          "As próximas renovações aparecerão aqui.",
        ),
      );
    panels.append(chart, renew);
    dest.append(
      panels,
      E(
        "p",
        "Recebimentos e previsões são apresentados separadamente. Renovar não confirma pagamento.",
        { class: "pp-muted pp-footnote" },
      ),
    );
    if (mesesGrafico !== 6) await reload();
  }
  function meusPlanos(dest) {
    const toggle = E("div", null, { class: "pp-segmented" });
    for (const [v, i, l] of [
      ["cards", "grid", "Cards"],
      ["table", "list", "Tabela"],
    ])
      toggle.append(
        U.acao(
          l,
          () => {
            modoPlanos = v;
            dest.replaceChildren();
            meusPlanos(dest);
          },
          i,
          v === modoPlanos ? "selected" : "",
        ),
      );
    dest.append(
      cabecalho("Meus planos", planos.length + " planos cadastrados", toggle),
    );
    if (!planos.length) {
      dest.append(
        U.vazio(
          "Seu primeiro plano começa aqui",
          "Reúna serviços em um pacote e acompanhe cada atendimento.",
          U.acao(
            "Cadastrar primeiro plano",
            () => planoForm(),
            "plus",
            "primary",
          ),
        ),
      );
      return;
    }
    if (modoPlanos === "table") {
      const box = card();
      box.append(
        tabela(
          ["Plano", "Serviços", "Preço", "Validade", "Situação", "Ação"],
          planos.map((p) => [
            p.nome,
            p.dados.itens.map((x) => x.quantidade + " × " + x.nome).join(", "),
            dinheiro(p.valor),
            p.validade + " dias",
            U.badge(
              p.ativo ? "Ativo" : "Inativo",
              p.ativo ? "success" : "neutral",
            ),
            U.acao("Editar", () => planoForm(p), "edit"),
          ]),
        ),
      );
      dest.append(box);
      return;
    }
    const cards = E("div", null, { class: "pp-plan-grid" });
    for (const p of planos) {
      const n = card(),
        top = E("div", null, { class: "pp-section-head" }),
        symbol = E("span", null, { class: "pp-plan-symbol" });
      symbol.append(U.icone("layers"));
      top.append(
        symbol,
        U.badge(
          p.ativo ? "Disponível" : "Inativo",
          p.ativo ? "success" : "neutral",
        ),
      );
      n.append(
        top,
        E("h2", p.nome),
        E("p", p.descricao || "Cuidados recorrentes para o pet.", {
          class: "pp-muted pp-plan-description",
        }),
        E("strong", dinheiro(p.valor), { class: "pp-plan-price" }),
        E(
          "p",
          p.validade +
            " dias · " +
            (frequencias().find((x) => x[0] === p.dados.frequencia)?.[1] ||
              "Sem recorrência"),
          { class: "pp-muted" },
        ),
      );
      const list = E("ul", null, { class: "pp-services" });
      for (const it of p.dados.itens) {
        const li = E("li");
        li.append(U.icone("check"), E("span", it.quantidade + " × " + it.nome));
        list.append(li);
      }
      n.append(list);
      const normal = p.dados.itens.reduce(
          (s, i) => s + Number(i.preco) * Number(i.quantidade),
          0,
        ),
        economia = normal - Number(p.valor),
        q = p.dados.itens.reduce((s, i) => s + Number(i.quantidade), 0);
      n.append(E("p", q + " serviços inclusos", { class: "pp-muted" }));
      if (economia > 0)
        n.append(U.badge("Economia de " + dinheiro(economia), "success"));
      n.append(
        U.acao("Editar plano", () => planoForm(p), "edit", "pp-plan-edit"),
      );
      cards.append(n);
    }
    dest.append(cards);
  }
  async function contratosView(dest, query) {
    const [rows, a] = await Promise.all([
        api("contratos?" + query),
        api("analise?" + query),
      ]),
      renewal = aba === "Renovações";
    if (renewal) {
      const g = E("div", null, { class: "pp-main-stats" });
      const hoje = a.hoje;
      g.append(
        U.metrica(
          "Próximos do vencimento",
          rows.filter(
            (c) =>
              c.estado === "ativo" &&
              c.fim >= hoje &&
              c.fim <=
                new Date(Date.parse(hoje) + 7 * 86400000)
                  .toISOString()
                  .slice(0, 10),
          ).length,
          "calendar",
          "orange",
        ),
        U.metrica(
          "Vencidos",
          rows.filter((c) => c.situacao === "vencido").length,
          "warning",
          "danger",
        ),
        U.metrica(
          "Renovações concluídas",
          rows.filter((c) => c.estado === "renovado").length,
          "check",
          "success",
        ),
        U.metrica(
          "Previsão nos próximos 7 dias",
          dinheiro(
            rows
              .filter(
                (c) =>
                  c.estado === "ativo" &&
                  c.dados.renovavel &&
                  c.fim >= hoje &&
                  c.fim <=
                    new Date(Date.parse(hoje) + 7 * 86400000)
                      .toISOString()
                      .slice(0, 10),
              )
              .reduce((s, c) => s + Number(c.valor), 0),
          ),
          "dollar",
          "brand",
        ),
      );
      dest.append(g);
    }
    const box = card();
    box.append(
      cabecalho(
        renewal ? "Acompanhamento das renovações" : "Planos contratados",
        renewal
          ? "Acompanhe vencimentos, pagamentos pendentes e ciclos renovados."
          : rows.length + " contratos no período",
        U.acao("Nova contratação", () => contratoForm(), "plus", "primary"),
      ),
    );
    const eligible = rows.filter(
      (c) => !renewal || c.dados.renovavel || c.estado === "renovado",
    );
    box.append(
      tabela(
        [
          "Pet / tutor",
          "Plano",
          "Contratação / vencimento",
          "Pagamento",
          "Situação",
          "Consumo",
          "Ação",
        ],
        eligible.map((c) => {
          const dates = E("div", null, { class: "pp-cell-stack" });
          dates.append(
            E("span", data(c.inicio)),
            E("small", "Vence " + data(c.fim)),
          );
          const pay = E("div", null, { class: "pp-cell-stack" });
          pay.append(
            U.badge(
              Number(c.pago) >= Number(c.valor)
                ? "Pago"
                : Number(c.pago) > 0
                  ? "Parcial"
                  : "Pendente",
              Number(c.pago) >= Number(c.valor) ? "success" : "warning",
            ),
            E("small", dinheiro(c.pago) + " / " + dinheiro(c.valor)),
          );
          return [
            U.identidade(
              c.dados.pet,
              c.dados.cliente,
              a.identidades[c.pet_id]?.foto,
            ),
            c.dados.nome,
            dates,
            pay,
            U.badge(tituloStatus(c.situacao), statusTone(c.situacao)),
            consumo(c),
            botao("Gerenciar", () => detalhe(c)),
          ];
        }),
      ),
    );
    dest.append(box);
  }
  async function conteudo(dest) {
    const query = new URLSearchParams(
      Object.entries(filtros).filter(([, v]) => v),
    ).toString();
    if (aba === "Visão geral") await visao(dest, query);
    if (aba === "Meus planos") meusPlanos(dest);
    if (["Planos contratados", "Renovações"].includes(aba))
      await contratosView(dest, query);
    if (aba === "Histórico de consumo") {
      const [rows, relatorios] = await Promise.all([
        api("consumos?" + query + "&offset=" + consumoOffset),
        api("relatorios?" + query + "&offset=" + relatorioOffset),
      ]);
      dest.append(
        E("h2", "Consumos"),
        tabela(
          [
            "Pet / tutor",
            "Plano",
            "Data",
            "Agendamento",
            "Serviço",
            "Quantidade",
            "Saldo após baixa",
            "Profissional",
            "Usuário",
            "Situação",
          ],
          rows.map((x) => [
            U.identidade(x.petNome, x.clienteNome),
            x.planoNome || "—",
            new Date(x.createdAt).toLocaleString("pt-BR", {
              timeZone: "America/Sao_Paulo",
            }),
            x.agendamento_id,
            x.servicoNome || x.servico_id,
            x.quantidade,
            x.saldo_apos,
            x.profissional || "—",
            x.usuario_id || "Sistema",
            x.estornado ? "Estornado" : "Confirmado",
          ]),
        ),
        grid(
          botao("Consumos anteriores", () => {
            consumoOffset = Math.max(0, consumoOffset - 500);
            return atualizar();
          }),
          botao("Próximos consumos", () => {
            if (rows.length === 500) {
              consumoOffset += 500;
              return atualizar();
            }
          }),
        ),
        E("h2", "Relatórios de atendimento"),
        tabela(
          ["Data", "Pet", "Tutor", "Ações"],
          relatorios.map((x) => {
            const a = E("div", null, { class: "pp-actions" });
            a.append(
              botao("Visualizar PDF", () =>
                window.PacotesAtendimento.pdf(x.id),
              ),
              botao("Enviar WhatsApp", async () => {
                if (
                  !confirm("Enviar este relatório ao tutor pela conexão atual?")
                )
                  return;
                await api("relatorios/" + x.id + "/enviar", {
                  method: "POST",
                  body: { chave: chave() },
                });
                aviso("Relatório solicitado. Acompanhe o status nos envios.");
              }),
            );
            return [
              data(x.relatorio.data),
              x.relatorio.pet,
              x.relatorio.tutor,
              a,
            ];
          }),
        ),
      );
      dest.append(
        grid(
          botao("Relatórios anteriores", () => {
            relatorioOffset = Math.max(0, relatorioOffset - 100);
            return atualizar();
          }),
          botao("Próximos relatórios", () => {
            if (relatorios.length === 100) {
              relatorioOffset += 100;
              return atualizar();
            }
          }),
        ),
      );
      const envios = await api("envios");
      dest.append(
        E("h2", "Envios e tentativas"),
        tabela(
          ["Tipo", "Agendado", "Estado", "Tentativas", "Detalhes"],
          envios.map((x) => [
            x.tipo,
            new Date(x.data).toLocaleString("pt-BR", {
              timeZone: "America/Sao_Paulo",
            }),
            x.estado,
            x.tentativas,
            x.erro || "—",
          ]),
        ),
      );
    }
    if (aba === "Configurações") {
      const b = structuredClone(cfg.dados),
        g = E("div", null, { class: "pp-settings-grid" });
      const section = (title, text, icon, ...fields) => {
        const n = card();
        n.append(cabecalho(title, text));
        n.querySelector("h2").prepend(U.icone(icon));
        n.append(...fields);
        g.append(n);
        return n;
      };
      section(
        "Configurações gerais",
        "Controle a disponibilidade para a equipe.",
        "settings",
        campo("Módulo ativo", cfg.ativo, (v) => (b.ativo = v), {
          tipo: "checkbox",
        }),
      );
      section(
        "Capacidade e duração dos atendimentos",
        "Parâmetros usados na validação de disponibilidade da agenda.",
        "clock",
        grid(
          campo(
            "Capacidade simultânea",
            b.capacidade,
            (v) => (b.capacidade = v),
            { tipo: "number", min: 1 },
          ),
          campo("Duração padrão (minutos)", b.duracao, (v) => (b.duracao = v), {
            tipo: "number",
            min: 5,
          }),
        ),
      );
      section(
        "Automação e notificações",
        "Os envios usam o horário de Brasília e a conexão atual.",
        "refresh",
        campo(
          "Enviar relatório automaticamente",
          b.autoRelatorio,
          (v) => (b.autoRelatorio = v),
          { tipo: "checkbox" },
        ),
        campo("Horário de envio", b.hora, (v) => (b.hora = v), {
          tipo: "time",
        }),
      );
      section(
        "Personalização dos relatórios",
        "Aplique a identidade da empresa aos relatórios de atendimento.",
        "file",
        campo("Incluir fotos no PDF", b.fotos, (v) => (b.fotos = v), {
          tipo: "checkbox",
        }),
        campo(
          "Cor de destaque do relatório",
          b.corRelatorio ||
            getComputedStyle(document.documentElement)
              .getPropertyValue("--color-primary")
              .trim() ||
            "#ffaa33",
          (v) => (b.corRelatorio = v),
          { tipo: "color" },
        ),
        campo(
          "Agradecimento do relatório",
          b.agradecimento,
          (v) => (b.agradecimento = v),
          { tipo: "textarea" },
        ),
      );
      const messages = section(
          "Mensagens de WhatsApp",
          "Personalize o texto sem alterar a conexão do WhatsApp.",
          "message",
          campo(
            "Mensagem do relatório",
            b.mensagemRelatorio,
            (v) => (b.mensagemRelatorio = v),
            { tipo: "textarea" },
          ),
          campo(
            "Mensagem da renovação",
            b.mensagemRenovacao,
            (v) => (b.mensagemRenovacao = v),
            { tipo: "textarea" },
          ),
        ),
        vars = E("div", null, { class: "pp-variables" });
      for (const name of [
        "cliente",
        "pet",
        "plano",
        "valor",
        "vencimento",
        "contratados",
        "consumidos",
        "restantes",
        "empresa",
      ])
        vars.append(U.badge("{" + name + "}", "brand"));
      messages.append(
        E("p", "Variáveis disponíveis", { class: "pp-muted" }),
        vars,
      );
      const renew = section(
          "Configurações de renovação",
          "Lembrete de renovação de plano: escolha os momentos de envio.",
          "calendar",
        ),
        regras = E("div", null, { class: "pp-checks" });
      for (const [v, l] of [
        ["7", "7 dias antes"],
        ["5", "5 dias antes"],
        ["3", "3 dias antes"],
        ["2", "2 dias antes"],
        ["1", "1 dia antes"],
        ["0", "No vencimento"],
        ["-1", "1 dia após"],
        ["-3", "3 dias após"],
        ["-7", "7 dias após"],
        ["saldo", "Quando restar 1 serviço"],
        ["esgotado", "Quando esgotar"],
      ])
        regras.append(
          campo(
            l,
            b.lembretes.includes(v),
            (on) =>
              (b.lembretes = on
                ? [...new Set([...b.lembretes, v])]
                : b.lembretes.filter((x) => x !== v)),
            { tipo: "checkbox" },
          ),
        );
      renew.append(regras);
      section(
        "Checklist de check-in",
        "Registre as condições de chegada, um item por linha.",
        "check",
        campo(
          "Checklist de check-in (um item por linha)",
          b.checkin.join("\n"),
          (v) => (b.checkin = v.split("\n").filter(Boolean)),
          { tipo: "textarea" },
        ),
      );
      section(
        "Checklist de check-out",
        "Registre os cuidados realizados, um item por linha.",
        "check",
        campo(
          "Checklist de check-out (um item por linha)",
          b.checkout.join("\n"),
          (v) => (b.checkout = v.split("\n").filter(Boolean)),
          { tipo: "textarea" },
        ),
      );
      dest.append(g);
      const footer = E("div", null, { class: "pp-savebar" });
      footer.append(
        E(
          "p",
          "Cancelamentos não devolvem pagamentos automaticamente. Estornos exigem autorização e justificativa.",
          { class: "pp-muted" },
        ),
        U.acao(
          "Salvar configurações",
          async () => {
            await api("config", { method: "PUT", body: b });
            aviso("Configurações salvas.");
            await atualizar();
          },
          "save",
          "primary",
        ),
      );
      dest.append(footer);
    }
  }
  async function atualizar() {
    const n = ++seq;
    root.replaceChildren(U.skeleton());
    try {
      cfg = await api("config");
      if (n !== seq) return;
      root.replaceChildren();
      if (!cfg.liberado) {
        root.append(
          card(
            "Módulo não liberado",
            "Solicite a ativação no painel de administrador.",
          ),
        );
        return;
      }
      planos = await api("planos");
      if (n !== seq) return;
      if (!cfg.ativo) aba = "Configurações";
      const tabs = E("nav", null, {
        class: "pp-tabs",
        "aria-label": "Planos e Pacotes",
      });
      const labels = [
          "Visão geral",
          "Meus planos",
          "Planos contratados",
          "Renovações",
          "Histórico de consumo",
          "Configurações",
        ],
        icons = ["chart", "layers", "file", "refresh", "bars", "settings"];
      labels.forEach((s, i) => {
        const b = U.acao(s, () => go(s), icons[i], aba === s ? "ativo" : "");
        b.setAttribute("aria-current", aba === s ? "page" : "false");
        tabs.append(b);
      });
      const toolbar = E("div", null, { class: "pp-page-toolbar" });
      toolbar.append(tabs);
      if (cfg.liberado && cfg.ativo)
        toolbar.append(
          U.acao("Novo plano", () => planoForm(), "plus", "primary"),
        );
      root.append(toolbar);
      if (!cfg.ativo && aba !== "Configurações") {
        root.append(
          card(
            "Funcionalidade pausada",
            "Ative o módulo em Configurações para retomar a operação.",
          ),
        );
        return;
      }
      if (aba !== "Configurações" && aba !== "Meus planos") {
        const fs = card();
        fs.classList.add("pp-filters");
        fs.append(
          grid(
            campo(
              "Início do período",
              filtros.inicio,
              (v) => (filtros.inicio = v),
              { tipo: "date" },
            ),
            campo("Fim do período", filtros.fim, (v) => (filtros.fim = v), {
              tipo: "date",
            }),
            busca(
              "Cliente",
              "clientes",
              (p) => {
                filtros.clienteId = p?.id || "";
                filtros.clienteNome = p?.nome || "";
              },
              () => "",
              filtros.clienteNome || "",
            ),
            busca(
              "Pet",
              "pets",
              (p) => {
                filtros.petId = p?.id || "";
                filtros.petNome = p?.nome || "";
              },
              () =>
                filtros.clienteId
                  ? "&clienteId=" + encodeURIComponent(filtros.clienteId)
                  : "",
              filtros.petNome || "",
            ),
            campo(
              "Tipo de plano",
              filtros.planoId || "",
              (v) => (filtros.planoId = v),
              { opcoes: [["", "Todos"], ...planos.map((p) => [p.id, p.nome])] },
            ),
            campo(
              "Situação",
              filtros.situacao || "",
              (v) => (filtros.situacao = v),
              {
                opcoes: [
                  ["", "Todas"],
                  ...[
                    "ativo",
                    "proximo_vencimento",
                    "aguardando_pagamento",
                    "vencido",
                    "esgotado",
                    "renovado",
                    "cancelado",
                  ].map((x) => [x, x.replaceAll("_", " ")]),
                ],
              },
            ),
          ),
          botao("Aplicar filtros", () => {
            consumoOffset = 0;
            relatorioOffset = 0;
            return atualizar();
          }),
          botao("Limpar", () => {
            filtros = {};
            consumoOffset = 0;
            relatorioOffset = 0;
            return atualizar();
          }),
        );
        root.append(fs);
      }
      if (n !== seq) return;
      const content = E("div", null, { class: "pp-content" });
      root.append(content);
      await conteudo(content);
    } catch (e) {
      if (n !== seq) return;
      root.replaceChildren(
        card("Não foi possível carregar", e.message),
        botao("Tentar novamente", atualizar),
      );
    }
  }
  window.PacotesGestor = { detalhe };
  await atualizar();
})();
