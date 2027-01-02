// Copiado de frontend/dashboard.js - funcionalidades do menu e header

console.log("🚀 menu.js carregado (snippet do dashboard)");

function detectarIDsDuplicados() {
  const idsParaVerificar = [
    "clienteMenuItem",
    "clienteSubmenu",
    "itemMenuItem",
    "itemSubmenu",
    "petMenuItem",
    "petSubmenu",
    "atendimentoMenuItem",
    "atendimentoSubmenu",
    "financeiroMenuItem",
    "financeiroSubmenu",
    "configuracaoMenuItem",
    "configuracaoSubmenu",
    "painelMenuItem",
    "painelSubmenu",
    "comprasMenuItem",
    "comprasSubmenu",
  ];

  let problemas = [];
  idsParaVerificar.forEach((id) => {
    const elementos = document.querySelectorAll(`#${id}`);
    if (elementos.length > 1) {
      problemas.push(`ID '${id}' duplicado ${elementos.length} vezes`);
      console.warn(`⚠️  ID DUPLICADO: ${id} (${elementos.length} elementos)`);
    }
  });

  if (problemas.length > 0) {
    console.error("🚨 PROBLEMAS DE IDs DUPLICADOS DETECTADOS:");
    problemas.forEach((p) => console.error(`   - ${p}`));
    return false;
  }

  console.log("✅ Verificação de IDs: Nenhum duplicado encontrado");
  return true;
}

function configurarDropdownInicioRapido() {
  if (window.PetHubNavigation) return; // O componente comum é o único controlador do menu.

  if (window.dropdownConfigurado) return;
  const dropdownBtn = document.getElementById("inicioRapidoBtn");
  const dropdown = document.querySelector(".dropdown");
  if (dropdownBtn && dropdown) {
    dropdownBtn.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      const wasOpen = dropdown.classList.contains("open");
      dropdown.classList.toggle("open");
    });

    document.addEventListener("click", function (e) {
      if (!dropdown.contains(e.target)) {
        if (dropdown.classList.contains("open"))
          dropdown.classList.remove("open");
      }
    });

    window.dropdownConfigurado = true;
  }
}

function salvarEstadoSubmenu(submenuId, isOpen) {
  try {
    const estadoSubmenus = JSON.parse(
      localStorage.getItem("estadoSubmenus") || "{}",
    );
    estadoSubmenus[submenuId] = isOpen;
    localStorage.setItem("estadoSubmenus", JSON.stringify(estadoSubmenus));
  } catch (error) {
    console.error(error);
  }
}

function obterEstadoSubmenu(submenuId) {
  try {
    return (
      JSON.parse(localStorage.getItem("estadoSubmenus") || "{}")[submenuId] ||
      false
    );
  } catch (e) {
    return false;
  }
}

function configurarPersistenciaSubmenu(menuItemId, submenuId, submenuName) {
  if (window.PetHubNavigation) return; // A navegação comum preserva estado e destino.

  const menuItems = document.querySelectorAll(`#${menuItemId}`);
  const submenus = document.querySelectorAll(`#${submenuId}`);
  if (menuItems.length > 1) {
    for (let i = 1; i < menuItems.length; i++) {
      const duplicateElement = menuItems[i].closest(".nav-item-with-submenu");
      if (duplicateElement) duplicateElement.remove();
    }
  }
  if (submenus.length > 1) {
    for (let i = 1; i < submenus.length; i++) submenus[i].remove();
  }

  const menuItem = document.getElementById(menuItemId);
  const submenu = document.getElementById(submenuId);
  const menuContainer = menuItem?.parentElement;
  if (menuItem && submenu && menuContainer) {
    if (menuItem.getAttribute("data-listener-added")) return;
    menuItem.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (e.target.closest(".submenu-item")) return;
      fecharOutrosSubmenus(submenuName);
      const isNowOpen = !menuContainer.classList.contains("open");
      menuContainer.classList.toggle("open");
      submenu.classList.toggle("open");
      salvarEstadoSubmenu(submenuName, isNowOpen);
    });

    const submenuItems = submenu.querySelectorAll(".submenu-item[href]");
    submenuItems.forEach((item) =>
      item.addEventListener("click", function (e) {
        e.stopPropagation();
        setTimeout(() => {
          menuContainer.classList.remove("open");
          submenu.classList.remove("open");
          salvarEstadoSubmenu(submenuName, false);
        }, 150);
      }),
    );
    const submenuItemsSemHref = submenu.querySelectorAll(
      ".submenu-item:not([href])",
    );
    submenuItemsSemHref.forEach((item) =>
      item.addEventListener("click", function (e) {
        e.stopPropagation();
        menuContainer.classList.remove("open");
        submenu.classList.remove("open");
        salvarEstadoSubmenu(submenuName, false);
      }),
    );

    menuItem.setAttribute("data-listener-added", "true");
  }
}

function fecharOutrosSubmenus(submenuAtual) {
  const todosSubmenus = [
    { container: "clienteMenuItem", submenu: "clienteSubmenu", id: "cliente" },
    { container: "itemMenuItem", submenu: "itemSubmenu", id: "item" },
    { container: "petMenuItem", submenu: "petSubmenu", id: "pet" },
    {
      container: "atendimentoMenuItem",
      submenu: "atendimentoSubmenu",
      id: "atendimento",
    },
    {
      container: "financeiroMenuItem",
      submenu: "financeiroSubmenu",
      id: "financeiro",
    },
    {
      container: "configuracaoMenuItem",
      submenu: "configuracaoSubmenu",
      id: "configuracao",
    },
    { container: "painelMenuItem", submenu: "painelSubmenu", id: "painel" },
    { container: "comprasMenuItem", submenu: "comprasSubmenu", id: "compras" },
  ];
  todosSubmenus.forEach(({ container, submenu, id }) => {
    if (id !== submenuAtual) {
      const containerElement =
        document.getElementById(container)?.parentElement;
      const submenuElement = document.getElementById(submenu);
      if (containerElement && submenuElement) {
        if (containerElement.classList.contains("open")) {
          containerElement.classList.remove("open");
          submenuElement.classList.remove("open");
          salvarEstadoSubmenu(id, false);
        }
      }
    }
  });
}

function limparEstadoSubmenus() {
  if (window.PetHubNavigation) return; // O componente comum é o único controlador do menu.

  try {
    localStorage.removeItem("estadoSubmenus");
  } catch (e) {}
}

function destacarSecaoAtiva() {
  if (window.PetHubNavigation) return; // A navegação comum preserva estado e destino.

  const paginaAtual = window.location.pathname.split("/").pop() || "index.html";
  const mapeamentoPaginas = {
    "clientes.html": "clienteMenuItem",
    "novo-cliente.html": "clienteMenuItem",
    "grupos-clientes.html": "clienteMenuItem",
    "meus-clientes.html": "clienteMenuItem",
    "meus-itens.html": "itemMenuItem",
    "novo-item.html": "itemMenuItem",
    "agrupamento.html": "itemMenuItem",
    "marca.html": "itemMenuItem",
    "unidade.html": "itemMenuItem",
    "descontos-item.html": "itemMenuItem",
    "comissao.html": "itemMenuItem",
    "etiquetas.html": "itemMenuItem",
    "tributacao.html": "itemMenuItem",
    "estoque.html": "itemMenuItem",
    "clinica.html": "itemMenuItem",
    "manutencao-produtos.html": "itemMenuItem",
    "controle-validade.html": "itemMenuItem",
    "agendamentos-novo.html": "atendimentoMenuItem",
    "agendamentos.html": "atendimentoMenuItem",
    "minha-agenda.html": "atendimentoMenuItem",
    "meus-pets.html": "petMenuItem",
    "novo-pet.html": "petMenuItem",
    "dashboard.html": "dashboard",
  };
  const itemParaDestacar = mapeamentoPaginas[paginaAtual];
  if (itemParaDestacar && itemParaDestacar !== "dashboard") {
    const menuItem = document.getElementById(itemParaDestacar);
    if (menuItem) {
      document
        .querySelectorAll(".nav-item")
        .forEach((item) => item.classList.remove("active"));
      menuItem.classList.add("active");
    }
  }
}

// Inicialização
document.addEventListener("DOMContentLoaded", function () {
  detectarIDsDuplicados();
  limparEstadoSubmenus();

  const menuToggle = document.querySelector(".menu-toggle");
  const sidebar = document.querySelector(".sidebar");
  const mainContent = document.querySelector(".main-content");
  if (menuToggle && sidebar && mainContent) {
    if (!menuToggle.hasAttribute("data-toggle-configured")) {
      menuToggle.setAttribute("data-toggle-configured", "true");
      menuToggle.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        sidebar.classList.toggle("collapsed");
        mainContent.classList.toggle("sidebar-collapsed");
      });
    }
  }

  document.addEventListener("click", function (e) {
    if (window.innerWidth <= 768) {
      if (
        sidebar &&
        mainContent &&
        !sidebar.contains(e.target) &&
        !menuToggle.contains(e.target)
      ) {
        sidebar.classList.add("collapsed");
        mainContent.classList.add("sidebar-collapsed");
      }
    }
  });

  configurarDropdownInicioRapido();
  configurarPersistenciaSubmenu("clienteMenuItem", "clienteSubmenu", "cliente");
  configurarPersistenciaSubmenu("itemMenuItem", "itemSubmenu", "item");
  configurarPersistenciaSubmenu("painelMenuItem", "painelSubmenu", "painel");
  configurarPersistenciaSubmenu("petMenuItem", "petSubmenu", "pet");
  configurarPersistenciaSubmenu(
    "atendimentoMenuItem",
    "atendimentoSubmenu",
    "atendimento",
  );
  configurarPersistenciaSubmenu(
    "financeiroMenuItem",
    "financeiroSubmenu",
    "financeiro",
  );
  configurarPersistenciaSubmenu(
    "configuracaoMenuItem",
    "configuracaoSubmenu",
    "configuracao",
  );
  configurarPersistenciaSubmenu("comprasMenuItem", "comprasSubmenu", "compras");
  destacarSecaoAtiva();
});

// Funções de navegação rápida (shims)
function novoAtendimento() {
  window.location.href = "/agendamentos-novo.html";
  closeDropdown();
}
function novoPet() {
  window.location.href = "/pets/cadastro-pet.html";
  closeDropdown();
}
function novoCliente() {
  window.location.href = "/clientes.html";
  closeDropdown();
}
function novoContrato() {
  window.location.href = "/atendimento/novo-contrato.html";
  closeDropdown();
}
function novaVenda() {
  window.location.href = "/atendimento/nova-venda.html";
  closeDropdown();
}
function novaContaPagar() {
  window.location.href = "/financeiro/contas-a-receber/contas-a-pagar/pagamento-fornecedor.html";
  closeDropdown();
}
function closeDropdown() {
  const dropdown = document.querySelector(".dropdown");
  if (dropdown) dropdown.classList.remove("open");
}

// Configurar submenu lateral para Caixa
function configurarSubmenuLateralCaixa() {
  console.log("🔍 Iniciando configuração do submenu lateral Caixa...");

  const caixaSubmenuItem = document.getElementById("caixaSubmenuItem");
  const caixaLateralSubmenu = document.getElementById("caixaLateralSubmenu");
  const submenuItemWithLateral = document.querySelector(
    ".submenu-item-with-lateral",
  );

  console.log("🔍 Elementos encontrados:");
  console.log("- caixaSubmenuItem:", caixaSubmenuItem);
  console.log("- caixaLateralSubmenu:", caixaLateralSubmenu);
  console.log("- submenuItemWithLateral:", submenuItemWithLateral);

  if (caixaSubmenuItem && caixaLateralSubmenu && submenuItemWithLateral) {
    console.log("✅ Configurando submenu lateral do Caixa...");

    let isSubmenuVisible = false;

    // Função para mostrar submenu
    const showSubmenu = () => {
      console.log("📤 Mostrando submenu lateral");
      caixaLateralSubmenu.style.opacity = "1";
      caixaLateralSubmenu.style.visibility = "visible";
      caixaLateralSubmenu.style.transform = "translateX(0)";
      isSubmenuVisible = true;
    };

    // Função para esconder submenu
    const hideSubmenu = () => {
      console.log("📥 Escondendo submenu lateral");
      caixaLateralSubmenu.style.opacity = "0";
      caixaLateralSubmenu.style.visibility = "hidden";
      caixaLateralSubmenu.style.transform = "translateX(-10px)";
      isSubmenuVisible = false;
    };

    // Configurar hover no container principal
    submenuItemWithLateral.addEventListener("mouseenter", function () {
      console.log("🎯 Mouse entrou no container do Caixa");
      showSubmenu();
    });

    submenuItemWithLateral.addEventListener("mouseleave", function () {
      console.log("🎯 Mouse saiu do container do Caixa");
      setTimeout(hideSubmenu, 100);
    });

    // Configurar hover no submenu lateral
    caixaLateralSubmenu.addEventListener("mouseenter", function () {
      console.log("🎯 Mouse entrou no submenu lateral");
      showSubmenu();
    });

    caixaLateralSubmenu.addEventListener("mouseleave", function () {
      console.log("🎯 Mouse saiu do submenu lateral");
      hideSubmenu();
    });

    // Adicionar event listeners para os itens do submenu lateral
    const lateralItems = caixaLateralSubmenu.querySelectorAll(
      ".lateral-submenu-item",
    );
    console.log(
      `🔍 Encontrados ${lateralItems.length} itens no submenu lateral`,
    );

    lateralItems.forEach((item, index) => {
      item.addEventListener("click", function (e) {
        e.preventDefault();
        const texto = this.textContent.trim();
        console.log(`🚀 Clique em: ${texto}`);

        // Aqui você pode adicionar navegação específica para cada item
        switch (texto) {
          case "Abertura/Fechamento":
            alert("Navegando para Abertura/Fechamento de Caixa");
            // window.location.href = '/caixa/abertura-fechamento.html';
            break;
          case "Suprimento/Sangria":
            alert("Navegando para Suprimento/Sangria");
            // window.location.href = '/caixa/suprimento-sangria.html';
            break;
          case "Rel. Demonstrativo de caixa":
            alert("Navegando para Relatório Demonstrativo de Caixa");
            // window.location.href = '/caixa/relatorio-demonstrativo.html';
            break;
        }

        hideSubmenu();
      });

      console.log(
        `✅ Configurado evento click para item ${index + 1}: ${item.textContent.trim()}`,
      );
    });

    console.log("✅ Submenu lateral do Caixa configurado com sucesso!");
  } else {
    console.error("❌ Elementos do submenu lateral Caixa não encontrados");
    console.log(
      "- Verifique se os IDs caixaSubmenuItem e caixaLateralSubmenu existem no HTML",
    );
    console.log(
      "- Verifique se a classe .submenu-item-with-lateral existe no HTML",
    );
  }
}

// Adicionar configuração do submenu lateral ao DOMContentLoaded
document.addEventListener("DOMContentLoaded", function () {
  // Aguardar um pouco para garantir que outros elementos carregaram
  setTimeout(() => {
    configurarSubmenuLateralCaixa();
  }, 200);
});

// ========================================
// FUNCIONALIDADES DA PÁGINA CENTRO DE RESULTADO
// ========================================

document.addEventListener("DOMContentLoaded", function () {
  inicializarPaginaCentroResultado();
});

// Transformar select em dropdown customizado (estilo do sistema)
function transformSelectToCustomDropdown(selectId) {
  try {
    var sel = document.getElementById(selectId);
    if (!sel) return;
    // criar wrapper
    var wrapper = document.createElement("div");
    wrapper.className = "custom-dropdown";
    // toggle
    var toggle = document.createElement("div");
    toggle.className = "custom-dropdown-toggle";
    var input = document.createElement("input");
    input.className = "custom-dropdown-toggle-input";
    input.type = "text";
    input.readOnly = true;
    input.value = sel.options[sel.selectedIndex]
      ? sel.options[sel.selectedIndex].text
      : "";
    toggle.appendChild(input);
    wrapper.appendChild(toggle);

    // menu - MONTAR NO BODY para evitar clipping do modal
    var menu = document.createElement("div");
    menu.className = "custom-dropdown-menu";
    var items = document.createElement("div");
    items.className = "custom-dropdown-items";
    Array.from(sel.options).forEach(function (o, idx) {
      var item = document.createElement("div");
      item.className = "custom-dropdown-item";
      item.tabIndex = 0;
      item.textContent = o.text;
      item.dataset.value = o.value;
      item.dataset.index = idx;
      item.addEventListener("click", function (e) {
        // set original select
        sel.value = this.dataset.value;
        // update display
        input.value = this.textContent;
        // close
        menu.classList.remove("open");
        wrapper.classList.remove("open");
        // trigger change event on select
        var ev = new Event("change", { bubbles: true });
        sel.dispatchEvent(ev);
      });
      items.appendChild(item);
    });
    menu.appendChild(items);

    // ANEXAR MENU AO BODY
    document.body.appendChild(menu);

    // replace select in DOM (keep select but hide it)
    sel.style.display = "none";
    sel.parentNode.insertBefore(wrapper, sel);

    // Função para posicionar o menu
    function positionMenu() {
      var rect = toggle.getBoundingClientRect();
      menu.style.position = "fixed";
      menu.style.minWidth = rect.width + "px";
      menu.style.left = rect.left + "px";
      menu.style.top = rect.bottom + 4 + "px";
    }

    // Função para fechar todos os menus
    function closeAllCustomMenus() {
      document
        .querySelectorAll(".custom-dropdown-menu.open")
        .forEach(function (m) {
          m.classList.remove("open");
        });
      document.querySelectorAll(".custom-dropdown.open").forEach(function (w) {
        w.classList.remove("open");
      });
    }

    // toggle open/close
    toggle.addEventListener("click", function (e) {
      e.stopPropagation();
      var isOpen = menu.classList.contains("open");
      closeAllCustomMenus();
      if (!isOpen) {
        positionMenu();
        menu.classList.add("open");
        wrapper.classList.add("open");
      }
    });

    // close on outside
    document.addEventListener("click", function (e) {
      if (!wrapper.contains(e.target) && !menu.contains(e.target)) {
        menu.classList.remove("open");
        wrapper.classList.remove("open");
      }
    });

    // Reposicionar ao rolar ou redimensionar
    window.addEventListener("resize", function () {
      if (menu.classList.contains("open")) positionMenu();
    });
    window.addEventListener(
      "scroll",
      function () {
        if (menu.classList.contains("open")) positionMenu();
      },
      true,
    );
  } catch (e) {
    console.error("transformSelectToCustomDropdown error", e);
  }
}

let centrosEmpresa = [],
  centrosPagina = 1,
  centroEdicao = null;
async function centrosRequest(path = "", method = "GET", body) {
  let base = (window.__API_BASE__ || "/api").replace(/\/$/, "");
  if (!/\/api$/.test(base)) base += "/api";
  const resp = await fetch(base + "/centros" + path, {
    method,
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await resp.json();
  if (!resp.ok)
    throw Error(data.error || "Não foi possível carregar os centros");
  return data;
}
function notificarCentro(msg) {
  if (typeof showNotification === "function") showNotification(msg);
  else alert(msg);
}
async function carregarCentrosBackend() {
  try {
    centrosEmpresa = await centrosRequest("?todos=1");
    renderizarCentros();
  } catch (e) {
    centrosEmpresa = [];
    renderizarCentros(e.message);
  }
}
function renderizarCentros(erro) {
  const tbody = document.querySelector(".centro-resultado-table tbody");
  if (!tbody) return;
  tbody.replaceChildren();
  const q = (
      document.getElementById("searchCentroResultado")?.value || ""
    ).toLocaleLowerCase("pt-BR"),
    rows = centrosEmpresa.filter((c) =>
      c.descricao.toLocaleLowerCase("pt-BR").includes(q),
    ),
    limit = Number(document.querySelector(".items-per-page")?.value) || 50,
    max = Math.max(1, Math.ceil(rows.length / limit));
  centrosPagina = Math.max(1, Math.min(centrosPagina, max));
  for (const c of rows.slice(
    (centrosPagina - 1) * limit,
    centrosPagina * limit,
  )) {
    const tr = document.createElement("tr");
    for (const text of [
      c.descricao + (c.ativo === false ? " (Inativo)" : ""),
      c.unidade || "",
    ]) {
      const td = document.createElement("td");
      td.textContent = text;
      tr.append(td);
    }
    for (const [icone, acao] of [
      ["edit", () => handleEditCentro(c.slug)],
      ["delete", () => handleDeleteCentro(c.slug)],
    ]) {
      const td = document.createElement("td"),
        btn = document.createElement("button");
      btn.className = "btn-action btn-" + icone;
      btn.title = icone === "edit" ? "Editar" : "Desativar";
      btn.innerHTML =
        '<i class="fas fa-' + (icone === "edit" ? "edit" : "trash") + '"></i>';
      btn.onclick = acao;
      td.append(btn);
      tr.append(td);
    }
    tbody.append(tr);
  }
  if (!tbody.children.length) {
    const tr = document.createElement("tr"),
      td = document.createElement("td");
    td.colSpan = 4;
    td.textContent = erro || "Nenhum centro encontrado";
    tr.append(td);
    tbody.append(tr);
  }
  const info = document.querySelector(".page-info");
  if (info)
    info.textContent = rows.length
      ? (centrosPagina - 1) * limit +
        1 +
        " - " +
        Math.min(centrosPagina * limit, rows.length) +
        " de " +
        rows.length
      : "0 - 0 de 0";
  const btns = document.querySelectorAll(".btn-page");
  btns.forEach((b, i) => {
    b.disabled = i === 0 ? centrosPagina === 1 : centrosPagina === max;
    b.onclick = () => {
      centrosPagina += i === 0 ? -1 : 1;
      renderizarCentros();
    };
  });
}
function abrirModalCentro() {
  centroEdicao = null;
  document.getElementById("inputDescricao").value = "";
  document.getElementById("inputUnidadeNegocio").value = "";
  document.getElementById("modalAdicionarCentro").style.display = "flex";
}
function fecharModalCentro() {
  document.getElementById("modalAdicionarCentro").style.display = "none";
}
function handleEditCentro(slug) {
  const c = centrosEmpresa.find((c) => c.slug === slug);
  if (!c) return;
  abrirModalCentro();
  centroEdicao = c;
  document.getElementById("inputDescricao").value = c.descricao;
  const sel = document.getElementById("inputUnidadeNegocio");
  if (c.unidade && ![...sel.options].some((o) => o.value === c.unidade))
    sel.add(new Option(c.unidade, c.unidade));
  sel.value = c.unidade || "";
}
async function salvarCentro() {
  const btn = document.querySelector("#modalAdicionarCentro .btn-salvar");
  btn.disabled = true;
  try {
    await centrosRequest(
      centroEdicao ? "/" + encodeURIComponent(centroEdicao.slug) : "",
      centroEdicao ? "PUT" : "POST",
      {
        descricao: document.getElementById("inputDescricao").value,
        unidade: document.getElementById("inputUnidadeNegocio").value,
        ...(centroEdicao?.ativo === false ? { ativo: true } : {}),
      },
    );
    fecharModalCentro();
    await carregarCentrosBackend();
    notificarCentro("Centro salvo.");
  } catch (e) {
    notificarCentro(e.message);
  } finally {
    btn.disabled = false;
  }
}
async function handleDeleteCentro(slug) {
  if (
    !confirm("Desativar este centro? Os vínculos existentes serão preservados.")
  )
    return;
  try {
    await centrosRequest("/" + encodeURIComponent(slug), "DELETE");
    await carregarCentrosBackend();
  } catch (e) {
    notificarCentro(e.message);
  }
}
function inicializarPaginaCentroResultado() {
  document
    .querySelector(".btn-adicionar-centro")
    ?.addEventListener("click", abrirModalCentro);
  document.querySelector(".btn-pesquisar")?.addEventListener("click", () => {
    centrosPagina = 1;
    renderizarCentros();
  });
  document
    .getElementById("searchCentroResultado")
    ?.addEventListener("input", () => {
      centrosPagina = 1;
      renderizarCentros();
    });
  document.querySelector(".items-per-page")?.addEventListener("change", () => {
    centrosPagina = 1;
    renderizarCentros();
  });
  window.addEventListener("focus", carregarCentrosBackend);
  carregarCentrosBackend();
}
