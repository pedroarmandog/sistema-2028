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
  async function planoForm(p) {
    const d = modal(p ? "Editar plano" : "Novo plano"),
      b = {
        nome: p?.nome || "",
        descricao: p?.descricao || "",
        valor: p?.valor ?? "",
        validade: p?.validade || 30,
        renovavel: p?.renovavel !== false,
        ativo: p?.ativo !== false,
        instrucoes: p?.dados?.instrucoes || "",
        frequencia: p?.dados?.frequencia || "semanal",
        itens: structuredClone(p?.dados?.itens || []),
      };
    d.append(
      grid(
        campo("Nome do plano", b.nome, (v) => (b.nome = v)),
        campo("Valor final (R$)", b.valor, (v) => (b.valor = v), {
          tipo: "text",
        }),
        campo("Validade em dias", b.validade, (v) => (b.validade = v), {
          tipo: "number",
          min: 1,
        }),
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
      grid(
        campo("Disponível para contratação", b.ativo, (v) => (b.ativo = v), {
          tipo: "checkbox",
        }),
        campo("Permitir renovação", b.renovavel, (v) => (b.renovavel = v), {
          tipo: "checkbox",
        }),
      ),
    );
    const itens = card(
      "Serviços inclusos",
      "Selecione os serviços já cadastrados em Itens.",
    );
    d.append(itens);
    function resumoNormal() {
      const n = itens.querySelector("[data-pp-normal]");
      if (n)
        n.textContent =
          "Valor normal dos serviços: " +
          dinheiro(
            b.itens.reduce(
              (a, x) => a + Number(x.preco || 0) * Number(x.quantidade || 0),
              0,
            ),
          );
    }
    function render() {
      itens.replaceChildren(E("h2", "Serviços inclusos"));
      for (const it of b.itens) {
        itens.append(
          grid(
            busca(
              "Pesquisar serviço",
              "servicos",
              (p) => {
                it.servicoId = p?.id || "";
                it.nome = p?.nome || "";
                it.preco = p?.preco || 0;
                resumoNormal();
              },
              () => "",
              it.nome,
            ),
            campo(
              "Quantidade",
              it.quantidade,
              (v) => {
                it.quantidade = v;
                resumoNormal();
              },
              {
                tipo: "number",
                min: 1,
              },
            ),
            campo(
              "Duração (minutos)",
              it.duracao || 60,
              (v) => (it.duracao = v),
              { tipo: "number", min: 5 },
            ),
            botao(
              "Remover",
              () => {
                b.itens = b.itens.filter((x) => x !== it);
                render();
              },
              "danger",
            ),
          ),
        );
      }
      itens.append(
        botao("Adicionar serviço", () => {
          b.itens.push({ servicoId: "", nome: "", quantidade: 1, duracao: 60 });
          render();
        }),
      );
      itens.append(
        E(
          "p",
          "Valor normal dos serviços: " +
            dinheiro(
              b.itens.reduce(
                (n, x) => n + Number(x.preco || 0) * Number(x.quantidade || 0),
                0,
              ),
            ),
          { class: "pp-muted", "data-pp-normal": "1" },
        ),
      );
    }
    render();
    d.append(
      botao(
        "Salvar plano",
        async () => {
          await api("planos" + (p ? "/" + p.id : ""), {
            method: p ? "PUT" : "POST",
            body: b,
          });
          d.close();
          await atualizar();
        },
        "primary",
      ),
    );
  }
  function frequencias() {
    return [
      ["nenhuma", "Sem recorrência"],
      ["semanal", "Semanal"],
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
          hora: "10:00",
          quantidade: 4,
          servicoId: "",
          intervalo: 7,
          dias: [],
          datas: [],
        },
      };
    const avisoPrevia = E("div", null, { class: "pp-schedule" });
    let preview = false;
    function plano() {
      return planos.find((p) => p.id === b.planoId);
    }
    function detalhesPlano() {
      const p = plano();
      if (!p) return;
      b.valor = p.valor;
      const dt = new Date(b.inicio + "T12:00:00Z");
      dt.setUTCDate(dt.getUTCDate() + p.validade - 1);
      b.fim = dt.toISOString().slice(0, 10);
      b.recorrencia.servicoId = p.dados.itens[0]?.servicoId || "";
      b.recorrencia.quantidade = p.dados.itens[0]?.quantidade || 1;
    }
    if (anterior) {
      const proximo = new Date(anterior.fim + "T12:00:00Z");
      proximo.setUTCDate(proximo.getUTCDate() + 1);
      b.inicio = proximo.toISOString().slice(0, 10);
    }
    detalhesPlano();
    const form = E("div");
    d.append(form);
    function render() {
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
                preview = false;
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
                preview = false;
                b.petId = "";
                petBox.replaceChildren(
                  busca(
                    "Pesquisar pet deste cliente",
                    "pets",
                    (p) => {
                      b.petId = p?.id || "";
                      b.petNome = p?.nome || "";
                      preview = false;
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
            (v) => (b.encerrarAnterior = v),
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
              preview = false;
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
              preview = false;
              render();
            },
            { tipo: "date" },
          ),
          campo(
            "Vencimento",
            b.fim,
            (v) => {
              b.fim = v;
              preview = false;
            },
            { tipo: "date" },
          ),
          campo("Valor contratado (R$)", b.valor, (v) => (b.valor = v)),
        ),
        grid(
          campo(
            "Forma de pagamento",
            b.formaPagamento,
            (v) => (b.formaPagamento = v),
          ),
          campo("Pagamento confirmado", b.pago, (v) => (b.pago = v), {
            tipo: "checkbox",
          }),
          campo("Parcelas", b.parcelas, (v) => (b.parcelas = v), {
            tipo: "number",
            min: 1,
          }),
        ),
        campo(
          "Frequência de agendamento",
          b.recorrencia.tipo,
          (v) => {
            b.recorrencia.tipo = v;
            preview = false;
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
                preview = false;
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
                preview = false;
              },
              { tipo: "time" },
            ),
            campo(
              "Ocorrências",
              b.recorrencia.quantidade,
              (v) => {
                b.recorrencia.quantidade = v;
                preview = false;
              },
              { tipo: "number", min: 1 },
            ),
            busca("Profissional (opcional)", "profissionais", (p) => {
              b.recorrencia.profissionalId = p?.id || null;
              preview = false;
            }),
          ),
        );
        if (b.recorrencia.tipo === "dias")
          form.append(
            campo(
              "Intervalo em dias",
              b.recorrencia.intervalo,
              (v) => {
                b.recorrencia.intervalo = v;
                preview = false;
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
                  preview = false;
                },
                { tipo: "checkbox" },
              ),
            );
          form.append(dias);
        }
        if (b.recorrencia.tipo === "personalizada")
          form.append(
            campo(
              "Datas (AAAA-MM-DD, uma por linha)",
              b.recorrencia.datas.join("\n"),
              (v) => {
                b.recorrencia.datas = v
                  .split(/[\n,]/)
                  .map((x) => x.trim())
                  .filter(Boolean);
                preview = false;
              },
              { tipo: "textarea" },
            ),
          );
      }
      form.append(
        campo("Observações", b.observacoes || "", (v) => (b.observacoes = v), {
          tipo: "textarea",
        }),
        botao("Conferir datas e disponibilidade", async () => {
          const r = await api("previa", { method: "POST", body: b });
          preview = true;
          avisoPrevia.textContent = r.datas.length
            ? r.datas.map((x) => data(x.data) + " às " + x.hora).join(" · ")
            : "Contratação sem agendamentos automáticos.";
        }),
        avisoPrevia,
        botao(
          anterior ? "Confirmar renovação" : "Confirmar contratação",
          async () => {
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
  async function conteudo(dest) {
    const query = new URLSearchParams(
      Object.entries(filtros).filter(([, v]) => v),
    ).toString();
    if (aba === "Visão geral") {
      const r = await api("visao-geral?" + query),
        g = grid();
      for (const [k, label] of Object.entries(nomes)) {
        const c = card(label);
        c.classList.add("pp-metric");
        c.append(
          E(
            "strong",
            ["recebidoMes", "previstoRenovacoes"].includes(k)
              ? dinheiro(r[k])
              : r[k] + (k === "taxaRenovacao" ? "%" : ""),
          ),
        );
        g.append(c);
      }
      dest.append(
        g,
        E(
          "p",
          "Valores recebidos e previsões são apresentados separadamente. Renovar não confirma pagamento.",
          { class: "pp-muted" },
        ),
      );
    }
    if (aba === "Meus planos") {
      dest.append(
        botao("Novo plano", () => planoForm(), "primary"),
        tabela(
          ["Plano", "Serviços", "Preço", "Validade", "Situação", "Ação"],
          planos.map((p) => [
            p.nome,
            p.dados.itens.map((x) => x.quantidade + " × " + x.nome).join(", "),
            dinheiro(p.valor),
            p.validade + " dias",
            p.ativo ? "Ativo" : "Inativo",
            botao("Editar", () => planoForm(p)),
          ]),
        ),
      );
    }
    if (["Planos contratados", "Renovações"].includes(aba)) {
      const rows = await api("contratos?" + query);
      dest.append(
        botao("Nova contratação", () => contratoForm(), "primary"),
        tabela(
          [
            "Cliente / pet",
            "Plano",
            "Validade",
            "Financeiro",
            "Situação",
            "Ação",
          ],
          rows
            .filter(
              (c) =>
                aba !== "Renovações" ||
                [
                  "proximo_vencimento",
                  "vencido",
                  "esgotado",
                  "renovado",
                ].includes(c.situacao),
            )
            .map((c) => [
              c.dados.cliente + " / " + c.dados.pet,
              c.dados.nome,
              data(c.inicio) + " — " + data(c.fim),
              dinheiro(c.pago) + " / " + dinheiro(c.valor),
              c.situacao.replaceAll("_", " "),
              botao("Gerenciar", () => detalhe(c)),
            ]),
        ),
      );
    }
    if (aba === "Histórico de consumo") {
      const [rows, relatorios] = await Promise.all([
        api("consumos?" + query + "&offset=" + consumoOffset),
        api("relatorios?" + query + "&offset=" + relatorioOffset),
      ]);
      dest.append(
        E("h2", "Consumos"),
        tabela(
          [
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
        box = card(
          "Personalização por empresa",
          "Os lembretes utilizam o horário de Brasília e a conexão de WhatsApp já existente.",
        );
      box.append(
        grid(
          campo("Módulo ativo", cfg.ativo, (v) => (b.ativo = v), {
            tipo: "checkbox",
          }),
          campo(
            "Enviar relatório automaticamente",
            b.autoRelatorio,
            (v) => (b.autoRelatorio = v),
            { tipo: "checkbox" },
          ),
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
          campo("Horário de envio", b.hora, (v) => (b.hora = v), {
            tipo: "time",
          }),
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
        E(
          "p",
          "Variáveis: {cliente}, {pet}, {plano}, {valor}, {vencimento}, {contratados}, {consumidos}, {restantes}, {empresa}.",
          { class: "pp-muted" },
        ),
        campo(
          "Agradecimento do relatório",
          b.agradecimento,
          (v) => (b.agradecimento = v),
          { tipo: "textarea" },
        ),
        campo(
          "Checklist de check-in (um item por linha)",
          b.checkin.join("\n"),
          (v) => (b.checkin = v.split("\n").filter(Boolean)),
          { tipo: "textarea" },
        ),
        campo(
          "Checklist de check-out (um item por linha)",
          b.checkout.join("\n"),
          (v) => (b.checkout = v.split("\n").filter(Boolean)),
          { tipo: "textarea" },
        ),
      );
      const regras = E("div", null, { class: "pp-checks" });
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
                ? [...b.lembretes, v]
                : b.lembretes.filter((x) => x !== v)),
            { tipo: "checkbox" },
          ),
        );
      box.append(
        E("h3", "Lembrete de renovação de plano"),
        regras,
        E(
          "p",
          "Cancelamentos não devolvem automaticamente pagamentos. O estorno de consumo exige autorização e justificativa; faltas e cancelamentos não consomem serviços.",
          { class: "pp-muted" },
        ),
        botao(
          "Salvar configurações",
          async () => {
            await api("config", { method: "PUT", body: b });
            aviso("Configurações salvas.");
            await atualizar();
          },
          "primary",
        ),
      );
      dest.append(box);
    }
  }
  async function atualizar() {
    const n = ++seq;
    root.replaceChildren(
      E("p", "Carregando Planos e Pacotes…", { role: "status" }),
    );
    try {
      cfg = await api("config");
      if (n !== seq) return;
      root.replaceChildren(
        E("h1", "Planos e Pacotes"),
        E("p", "Cuidados recorrentes, consumo e histórico em um só lugar.", {
          class: "pp-muted",
        }),
      );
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
      if (!cfg.ativo) aba = "Configurações";
      const tabs = E("nav", null, {
        class: "pp-tabs",
        "aria-label": "Planos e Pacotes",
      });
      for (const s of [
        "Visão geral",
        "Meus planos",
        "Planos contratados",
        "Renovações",
        "Histórico de consumo",
        "Configurações",
      ])
        tabs.append(
          botao(
            s,
            () => {
              aba = s;
              return atualizar();
            },
            aba === s ? "ativo" : "",
          ),
        );
      root.append(tabs);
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
        const fs = card("Filtros");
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
              (p) => (filtros.clienteId = p?.id || ""),
            ),
            busca("Pet", "pets", (p) => (filtros.petId = p?.id || "")),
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
      const content = card();
      root.append(content);
      await conteudo(content);
    } catch (e) {
      root.replaceChildren(
        card("Não foi possível carregar", e.message),
        botao("Tentar novamente", atualizar),
      );
    }
  }
  window.PacotesGestor = { detalhe };
  await atualizar();
})();
