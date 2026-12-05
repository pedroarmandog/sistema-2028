(() => {
  "use strict";
  const $ = (s) => document.querySelector(s),
    el = (tag, text, attrs = {}) => {
      const n = document.createElement(tag);
      if (text != null) n.textContent = text;
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
      return n;
    };
  const feedback = (message, error = true) => {
    const n = $("#feedback");
    n.textContent = message;
    n.hidden = !message;
    n.className = error ? "notice error" : "notice";
  };
  const btn = (text, fn, primary = false) => {
    const b = el("button", text, {
      type: "button",
      ...(primary ? { class: "primary" } : {}),
    });
    b.onclick = async () => {
      b.disabled = true;
      try {
        await fn();
      } catch (e) {
        feedback(e.message);
      } finally {
        b.disabled = false;
      }
    };
    return b;
  };
  async function api(path, body, method = body ? "POST" : "GET") {
    const headers = { "X-PetHub-Connect": "1" };
    if (body) headers["Content-Type"] = "application/json";
    if (document.body.dataset.page === "admin") {
      const token = document.cookie
        .split("; ")
        .find((x) => x.startsWith("admin_token="))
        ?.slice(12);
      if (token) headers.Authorization = "Bearer " + decodeURIComponent(token);
    }
    const r = await fetch(path, {
      method,
      headers,
      credentials: "include",
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await r
      .json()
      .catch(() => ({ erro: "Resposta inválida do servidor." }));
    if (!r.ok) {
      const e = Error(data.erro || data.error || "Falha na requisição.");
      e.status = r.status;
      throw e;
    }
    return data;
  }
  function dialog(title) {
    const d = el("dialog"),
      h = el("h2", title);
    d.append(
      btn("Fechar", () => d.close()),
      h,
    );
    d.onclose = () => d.remove();
    document.body.append(d);
    d.showModal();
    return d;
  }
  const labelScope = (s) =>
    ({
      clientes: "Clientes",
      pets: "Pets e vacinas",
      planos: "Planos e pacotes",
      agenda: "Agenda e solicitações",
      estoque: "Produtos e estoque",
      financeiro: "Financeiro",
      vendas: "Vendas",
      caixa: "Caixa",
      orcamentos: "Orçamentos",
      compras: "Compras",
      fornecedores: "Fornecedores",
      marketing: "Marketing",
      fiscal: "Documentos fiscais",
      ecommerce: "E-commerce",
      marketing_segmentar: "Criar segmentações comerciais",
      marketing_criar: "Criar rascunhos de campanhas",
      marketing_executar: "Executar campanhas aprovadas no PetHub",
    })[s] || s;
  function choices(root, scopes, selected) {
    const boxes = [];
    for (const s of scopes) {
      const l = el("label"),
        i = el("input", null, { type: "checkbox", value: s });
      i.checked = selected.includes(s);
      l.append(i, " " + labelScope(s));
      root.append(l);
      boxes.push(i);
    }
    return () => boxes.filter((x) => x.checked).map((x) => x.value);
  }
  const all = [
    "clientes",
    "pets",
    "planos",
    "agenda",
    "estoque",
    "vendas",
    "financeiro",
    "marketing",
    "compras",
    "fornecedores",
    "caixa",
    "orcamentos",
    "fiscal",
    "ecommerce",
  ];
  async function instructions(platform, endpoint) {
    const d = dialog("Conectar ao " + platform);
    d.append(
      el(
        "p",
        "A conexão é iniciada na sua plataforma de IA. Autorize o acesso somente na página HTTPS do PetHub. Não informe sua senha do PetHub no chat.",
      ),
    );
    d.append(el("code", endpoint));
    d.append(
      btn("Copiar endereço MCP", () => navigator.clipboard.writeText(endpoint)),
    );
    const steps =
      platform === "ChatGPT"
        ? [
            "No ChatGPT web, abra Plugins → + → Adicionar servidor MCP personalizado. Em interfaces anteriores, procure Apps nas configurações. A disponibilidade depende do plano e das permissões do workspace.",
            "Informe o endereço acima e escolha OAuth. Confirme o aviso de acesso e siga as regras do workspace. A interface atual documentada não exige ativar o modo de desenvolvedor antes.",
            "Continue para o PetHub, entre na empresa e revise os módulos antes de autorizar.",
          ]
        : [
            "Abra Configurações → Conectores no Claude e adicione um conector personalizado.",
            "Informe o endereço MCP e continue com OAuth; não é necessária uma chave da API Anthropic.",
            "Revise a empresa, o aplicativo e as permissões na página PetHub antes de autorizar.",
          ];
    if (platform === "Outras IAs")
      steps.splice(
        0,
        steps.length,
        "Use um cliente com Streamable HTTP e OAuth Authorization Code com PKCE S256.",
        "O servidor publica metadados OAuth e registro dinâmico de cliente público. Não suporta clientes que exijam apenas stdio ou senha dentro do chat.",
        "Cadastre o endereço MCP e siga a autorização individual.",
      );
    const ol = el("ol");
    for (const text of steps) ol.append(el("li", text));
    d.append(ol);
    const link = el("a", "Documentação oficial", {
      href:
        platform === "ChatGPT"
          ? "https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt"
          : platform === "Claude"
            ? "https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp"
            : "https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization",
      target: "_blank",
      rel: "noopener noreferrer",
    });
    d.append(
      link,
      el(
        "p",
        "Depois da autorização, atualize esta página para acompanhar a conexão. O PetHub não controla quais recursos ou planos sua plataforma externa disponibiliza.",
      ),
    );
  }
  async function gestor() {
    let data;
    try {
      data = await api("/api/connect/status");
    } catch (e) {
      $("#module-status").textContent =
        "Indisponível — confira a mensagem de erro acima.";
      throw e;
    }
    $("#module-status").textContent = data.ativo
      ? data.scopes.length
        ? "Módulo habilitado · permissões individuais"
        : "Nenhum módulo autorizado para seu usuário. Solicite a configuração ao administrador."
      : "Módulo desativado — solicite a ativação ao PetHub";
    if (data.motivo === "COMPANY_SCOPES_EMPTY")
      $("#module-status").textContent =
        "Empresa habilitada, mas sem módulos liberados no Admin.";
    const cards = $("#platforms");
    cards.replaceChildren();
    for (const platform of ["ChatGPT", "Claude", "Outras IAs"]) {
      const c = el("article", null, { class: "card" });
      c.append(
        el("div", platform, { class: "brand" }),
        el(
          "p",
          "Converse com os dados da sua empresa e crie análises e relatórios na sua própria plataforma.",
        ),
      );
      c.append(el("span", "OAuth individual · permissões por usuário", { class: "badge" }));
      const b = btn(
        "Conectar / instruções",
        () => instructions(platform, data.endpoint),
        true,
      );
      b.disabled = !data.ativo || !data.scopes.length;
      const actions = el("div", null, { class: "actions" });
      actions.append(b);
      c.append(actions);
      cards.append(c);
    }
    const list = $("#connections");
    list.replaceChildren();
    if (!data.conexoes.length)
      list.append(
        el(
          "p",
          "Nenhuma autorização cadastrada. Inicie a conexão no ChatGPT, Claude ou outro cliente MCP.",
        ),
      );
    for (const c of data.conexoes) {
      const row = el("div", null, { class: "conn" }),
        info = el("div");
      info.append(
        el("strong", c.plataforma),
        el(
          "p",
          c.revogada
            ? "Revogada"
            : c.ultima
              ? "Última consulta: " + new Date(c.ultima).toLocaleString("pt-BR")
              : "Autorizada — aguardando primeira consulta",
        ),
        el(
          "small",
          `Usuário ${c.usuario_id} · ${new Date(c.createdAt).toLocaleDateString("pt-BR")} · ${c.consultas} consultas`,
        ),
        el(
          "p",
          c.scopes
            .filter((x) => x !== "offline_access")
            .map(labelScope)
            .join(", "),
        ),
        el("small", "ID: " + c.id),
      );
      const actions = el("div", null, { class: "actions" });
      if (!c.revogada) {
        actions.append(
          btn("Testar integração", async () => {
            const r = await api("/api/connect/testar", { conexao_id: c.id });
            const d = dialog("Autorização validada");
            d.append(
              el(
                "p",
                `${r.conjuntos.filter((x) => x.disponivel !== false).length} conjuntos disponíveis. Esta consulta verifica a autorização no PetHub; a conexão na plataforma externa é confirmada por uma consulta feita lá.`,
              ),
            );
          }),
          btn("Permissões", () => {
            const d = dialog("Reduzir permissões");
            d.append(
              el("p", "Para ampliar, faça uma nova autorização na plataforma."),
            );
            const read = choices(
              d,
              c.scopes.filter((x) => x !== "offline_access"),
              c.scopes,
            );
            d.append(
              btn(
                "Salvar",
                async () => {
                  await api(
                    "/api/connect/conexoes/" + c.id,
                    { scopes: read() },
                    "PATCH",
                  );
                  d.close();
                  await gestor();
                },
                true,
              ),
            );
          }),
          btn("Revogar acesso", async () => {
            const d = dialog("Revogar esta autorização?");
            d.append(
              el("p", "Novas consultas desta conexão serão bloqueadas."),
            );
            d.append(
              btn("Confirmar revogação", async () => {
                await api("/api/connect/conexoes/" + c.id + "/revogar", {});
                d.close();
                await gestor();
              }),
            );
          }),
        );
      }
      row.append(info, actions);
      list.append(row);
    }
    const config = $("#permissions");
    config.replaceChildren();
    if (data.usuario)
      config.append(
        el(
          "p",
          `Empresa ${data.empresa} · Usuário ${data.usuario.nome} (ID ${data.usuario.id}) · Grupo: ${data.usuario.grupo || "não informado"}`,
        ),
      );
    if (data.ativo && !data.scopes.length)
      config.append(
        el("h2", "Autorização individual pendente"),
        el(
          "p",
          "No Admin Dashboard → PetHub Connect, localize esta empresa, abra Gerenciar usuários do Connect, selecione este usuário e autorize os módulos. A liberação da empresa e a autorização do usuário são verificadas separadamente.",
        ),
      );
    if (data.administrador && data.ativo) {
      config.append(
        el("h2", "Módulos permitidos pela empresa"),
        el(
          "p",
          "A autorização individual também precisa respeitar as permissões atuais de cada usuário.",
        ),
      );
      const read = choices(config, all, data.config_scopes);
      config.append(
        btn(
          "Salvar módulos",
          async () => {
            await api("/api/connect/config", { scopes: read() }, "PATCH");
            await gestor();
          },
          true,
        ),
      );
    }
  }
  async function consent() {
    const id = new URLSearchParams(location.search).get("pedido");
    if (!id)
      throw Error(
        "Pedido de autorização ausente. Inicie pela plataforma de IA.",
      );
    let data;
    try {
      data = await api("/api/connect/pedido/" + encodeURIComponent(id));
    } catch (e) {
      if (e.status !== 401) throw e;
      $("#login").hidden = false;
      $("#login").onsubmit = async (event) => {
        event.preventDefault();
        const form = event.target,
          button = form.querySelector("button");
        button.disabled = true;
        try {
          const r = await fetch("/api/usuarios/login", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              usuario: form.elements.usuario.value,
              senha: form.elements.senha.value,
              device_id: crypto.randomUUID(),
            }),
          });
          form.elements.senha.value = "";
          const b = await r.json();
          if (!r.ok)
            throw Error(b.erro || b.error || "Não foi possível entrar.");
          $("#login").hidden = true;
          await consent();
        } catch (err) {
          feedback(err.message);
        } finally {
          button.disabled = false;
        }
      };
      return;
    }
    const root = $("#authorization");
    root.replaceChildren();
    root.append(
      el("h2", data.cliente + " solicita acesso"),
      el("p", `Empresa ${data.empresa} · ${data.usuario}`),
      el("p", "Retorno para: " + data.callback),
      el(
        "div",
        "Os dados selecionados poderão ser processados pela plataforma de IA deste aplicativo. Autorize somente se reconhecer o aplicativo e a empresa. Nenhuma alteração ou envio de mensagens será permitido.",
        { class: "notice" },
      ),
    );
    const read = choices(root, data.scopes, []);
    root.append(
      el(
        "p",
        data.renovacao
          ? "Inclui renovação de acesso, por até 30 dias por token de renovação. Você pode revogar em Integrações."
          : "Acesso temporário; a plataforma poderá solicitar uma nova autorização.",
      ),
    );
    const l = el("label"),
      check = el("input", null, { type: "checkbox" });
    l.append(
      check,
      " Reconheço o aplicativo e autorizo o compartilhamento dos módulos selecionados.",
    );
    root.append(l);
    const actions = el("div", null, { class: "actions" });
    actions.append(
      btn(
        data.scopes.some(s=>s.startsWith("marketing_")) ? "Autorizar permissões selecionadas" : "Autorizar leitura",
        async () => {
          if (!check.checked || !read().length)
            throw Error("Selecione módulos e confirme a autorização.");
          const r = await api("/api/connect/autorizar", {
            pedido: id,
            scopes: read(),
            permitir: true,
          });
          location.assign(r.redirect);
        },
        true,
      ),
      btn("Negar", async () => {
        const r = await api("/api/connect/autorizar", {
          pedido: id,
          permitir: false,
        });
        location.assign(r.redirect);
      }),
    );
    root.append(actions);
  }
  async function usuariosEmpresa(c) {
    const d = dialog("Usuários do Connect · " + (c.nome || c.id));
    const content = el("div");
    d.append(
      el(
        "p",
        "Salve primeiro os módulos da empresa. A autorização abaixo vale somente para o usuário nesta empresa, sem alterar seu grupo ou suas permissões do ERP.",
      ),
      content,
    );
    async function load(offset = 0) {
      content.replaceChildren(el("p", "Carregando usuários…"));
      try {
        const data = await api(
          `/api/admin/connect/empresas/${c.id}/usuarios?offset=${offset}`,
        );
        content.replaceChildren();
        if (!data.preparada)
          content.append(
            el(
              "p",
              "Prepare as permissões individuais: node backend/scripts/preparar-connect.js. Depois reabra esta janela.",
              { class: "notice" },
            ),
          );
        if (!data.modulo_ativo)
          content.append(
            el(
              "p",
              "O módulo da empresa está desativado. Nenhuma autorização individual libera acesso enquanto a empresa estiver desativada.",
              { class: "notice" },
            ),
          );
        if (!data.usuarios.length)
          content.append(el("p", "Nenhum usuário encontrado nesta página."));
        for (const u of data.usuarios) {
          const card = el("section", null, {
            class: "card",
            "data-connect-usuario": String(u.id),
          });
          card.append(
            el("h3", `${u.nome} · ID ${u.id}`),
            el("p", "Grupo: " + (u.grupo || "não informado")),
          );
          if (u.perfil_legado && !u.concessao)
            card.append(
              el(
                "p",
                "Cadastro legado sem matriz de módulos. A liberação individual precisa ser aprovada aqui pelo Admin.",
              ),
            );
          if (!u.perfil_valido)
            card.append(
              el(
                "p",
                "Formato das permissões do ERP inválido. Corrija o cadastro antes de autorizar o Connect.",
              ),
            );
          if (!u.ativo) card.append(el("p", "Usuário desativado no ERP."));
          const label = el("label"),
            active = el("input", null, {
              type: "checkbox",
              "data-connect-user-active": "1",
            });
          active.checked = u.concessao
            ? u.concessao.ativo
            : u.escopos_efetivos.length > 0;
          label.append(active, " Autorizar este usuário no Connect");
          card.append(label);
          const read = choices(
            card,
            u.maximos,
            u.concessao?.scopes || u.escopos_efetivos,
          );
          if (!u.maximos.length)
            card.append(
              el(
                "p",
                "Nenhum módulo disponível na interseção das permissões do ERP com os módulos salvos da empresa.",
              ),
            );
          const result = el("p", "", { role: "status", "aria-live": "polite" });
          result.hidden = true;
          const save = btn(
            "Salvar usuário",
            async () => {
              const inputs = [...card.querySelectorAll("input")];
              result.hidden = false;
              result.className = "notice";
              result.textContent = "Salvando autorização…";
              for (const input of inputs) input.disabled = true;
              try {
                const body = { ativo: active.checked, scopes: read() };
                const r = await api(
                  `/api/admin/connect/empresas/${c.id}/usuarios/${u.id}`,
                  body,
                  "PATCH",
                );
                if (
                  !r.ok ||
                  Number(r.usuario?.id) !== Number(u.id) ||
                  Number(r.usuario?.empresa) !== Number(c.id) ||
                  r.usuario.ativo !== body.ativo ||
                  JSON.stringify([...r.usuario.scopes].sort()) !==
                    JSON.stringify([...body.scopes].sort())
                )
                  throw Error(
                    "Não foi possível confirmar a autorização gravada.",
                  );
                result.textContent =
                  body.ativo && r.usuario.escopos_efetivos.length
                    ? "Autorização salva e confirmada. Atualize a Central de Integrações deste usuário."
                    : "Configuração salva e confirmada. Este usuário está sem módulos autorizados.";
              } catch (e) {
                result.className = "notice error";
                result.textContent = e.message;
              } finally {
                for (const input of inputs) input.disabled = false;
              }
            },
            true,
          );
          const blocked = !data.preparada || !u.ativo || !u.perfil_valido;
          save.disabled = blocked;
          for (const input of card.querySelectorAll("input"))
            input.disabled = blocked;
          card.append(save, result);
          content.append(card);
        }
        const nav = el("div", null, { class: "actions" }),
          prev = btn("Usuários anteriores", () =>
            load(Math.max(0, offset - 50)),
          ),
          next = btn("Próximos usuários", () => load(offset + 50));
        prev.disabled = offset === 0;
        next.disabled = !data.mais;
        nav.append(prev, next);
        content.append(nav);
      } catch (e) {
        content.replaceChildren(el("p", e.message, { class: "notice error" }));
      }
    }
    await load();
  }
  let offset = 0;
  async function admin() {
    const data = await api("/api/admin/connect/empresas?offset=" + offset),
      root = $("#companies");
    root.replaceChildren();
    for (const c of data.empresas) {
      const card = el("section", null, {
        class: "card",
        "data-connect-empresa": String(c.id),
      });
      const estado = el("p", c.ativo ? "MCP ativo" : "MCP desativado", {
        class: "badge",
        "data-connect-estado": String(c.id),
      });
      const resultado = el("p", "", {
        role: "status",
        "aria-live": "polite",
        "data-connect-resultado": String(c.id),
      });
      resultado.hidden = true;
      card.append(estado);
      card.append(
        el("h2", c.nome || "Empresa " + c.id),
        el(
          "small",
          `ID ${c.id} · ${c.conexoes} autorizações · ${c.consultas} consultas · ${c.erros} falhas retidas`,
        ),
      );
      const label = el("label"),
        active = el("input", null, { type: "checkbox" });
      active.checked = c.ativo;
      label.append(active, " Habilitar PetHub Connect");
      card.append(label);
      const read = choices(card, all, c.scopes);
      const limit = el("input", null, {
        type: "number",
        min: "1",
        max: "600",
        value: c.limite,
        "aria-label": "Consultas por minuto",
      });
      const salvar = btn(
        "Salvar empresa",
        async () => {
          const original = salvar.textContent;
          const inputs = [...card.querySelectorAll("input")];
          const payload = {
            ativo: active.checked,
            scopes: read(),
            limite: Number(limit.value),
          };
          resultado.hidden = false;
          resultado.className = "notice";
          resultado.setAttribute("role", "status");
          resultado.textContent = "Salvando configuração…";
          salvar.textContent = "Salvando…";
          for (const input of inputs) input.disabled = true;
          try {
            if (
              !Number.isSafeInteger(payload.limite) ||
              payload.limite < 1 ||
              payload.limite > 600
            )
              throw Error(
                "Informe um limite inteiro entre 1 e 600 consultas por minuto.",
              );
            const response = await api(
              "/api/admin/connect/empresas/" + c.id,
              payload,
              "PATCH",
            );
            let persistida = response.empresa;
            // Compatibilidade com backend v1/v2: confirmar por leitura, sem confiar só em {ok:true}.
            if (!persistida) {
              const atual = await api(
                "/api/admin/connect/empresas?offset=" + offset,
              );
              persistida = atual.empresas?.find(
                (row) => Number(row.id) === Number(c.id),
              );
            }
            const scopes = Array.isArray(persistida?.scopes)
              ? persistida.scopes
              : [];
            if (
              !persistida ||
              Boolean(persistida.ativo) !== payload.ativo ||
              Number(persistida.limite) !== payload.limite ||
              JSON.stringify([...new Set(scopes)].sort()) !==
                JSON.stringify([...new Set(payload.scopes)].sort())
            )
              throw Error(
                "Não foi possível confirmar o salvamento. Atualize a lista para conferir o estado gravado.",
              );
            Object.assign(c, persistida);
            estado.textContent = c.ativo ? "MCP ativo" : "MCP desativado";
            resultado.textContent =
              "Configuração salva e confirmada. " +
              (c.ativo
                ? "MCP ativado para esta empresa."
                : "MCP desativado para esta empresa.");
            if (c.ativo && !scopes.length)
              resultado.textContent +=
                " Nenhum módulo foi autorizado; selecione os módulos para liberar consultas.";
          } catch (e) {
            resultado.className = "notice error";
            resultado.setAttribute("role", "alert");
            resultado.textContent =
              e.message ||
              "Não foi possível confirmar o salvamento. Atualize a lista e confira a configuração.";
          } finally {
            salvar.textContent = original;
            for (const input of inputs) input.disabled = false;
          }
        },
        true,
      );
      card.append(
        el("label", "Limite por minuto da empresa"),
        limit,
        salvar,
        resultado,
        btn("Gerenciar usuários do Connect", () => usuariosEmpresa(c)),
      );
      root.append(card);
    }
    $("#previous").disabled = offset === 0;
    $("#next").disabled = !data.mais;
  }
  document.addEventListener("DOMContentLoaded", async () => {
    try {
      const page = document.body.dataset.page;
      if (page === "gestor") {
        await gestor();
        $("#refresh").onclick = async () => {
          const b = $("#refresh");
          b.disabled = true;
          b.textContent = "Atualizando…";
          try {
            await gestor();
            feedback(
              "Permissões e conexões atualizadas. Uma nova conexão precisa ser iniciada na plataforma de IA.",
              false,
            );
          } catch (e) {
            feedback(e.message);
          } finally {
            b.disabled = false;
            b.textContent = "Atualizar conexões";
          }
        };
        $("#history").onclick = async () => {
          try {
            const rows = await api("/api/connect/historico");
            const d = dialog("Histórico de consultas"),
              list = el("div");
            if (!rows.length)
              list.append(el("p", "Nenhuma consulta registrada."));
            for (const row of rows)
              list.append(
                el(
                  "p",
                  `${new Date(row.createdAt).toLocaleString("pt-BR")} · ${row.ferramenta} · ${row.resultado} · ${row.registros} registros`,
                ),
              );
            d.append(list);
          } catch (e) {
            feedback(e.message);
          }
        };
        $("#copy-example").onclick = () =>
          navigator.clipboard.writeText($("#example").textContent);
      } else if (page === "consent") await consent();
      else if (page === "admin") {
        await admin();
        $("#previous").onclick = () => {
          offset = Math.max(0, offset - 50);
          admin().catch((e) => feedback(e.message));
        };
        $("#next").onclick = () => {
          offset += 50;
          admin().catch((e) => feedback(e.message));
        };
      }
    } catch (e) {
      feedback(e.message);
    }
  });
})();
