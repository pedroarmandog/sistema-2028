/* Navegação comum do ERP. Sem consultas de indicadores, escrita de dados ou alteração da sessão. */
(function () {
  'use strict';
  if (window.PetHubNavigation) return;
  const doc = document;
  let companyPlan = null;
  let sidebar, context = null, contextState = 'loading', contextRequest, observer, queued = false, hoverTimer;
  const children = el => Array.from(el?.children || []);
  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const samePath = href => { const u = new URL(href, location.href); return u.pathname === location.pathname && (!u.search || u.search === location.search); };
  function permissions(value) {
    if (typeof value === 'string') { try { value = JSON.parse(value); } catch (_) { return { legacy: false, keys: [] }; } }
    if (value == null) return { legacy: true, keys: [] };
    if (Array.isArray(value)) return { legacy: value.length === 0, keys: value.filter(x => typeof x === 'string') };
    if (typeof value === 'object') return { legacy: Object.keys(value).length === 0, keys: Object.keys(value).filter(k => value[k] === true) };
    return { legacy: false, keys: [] };
  }
  function can(keys) {
    if (contextState !== 'ready') return false;
    const p = permissions(context.permissoes);
    return p.legacy || !keys.length || keys.some(k => p.keys.includes(k));
  }
  function feature(el) {
    const key = window.PetHubFeatures?.identificar(el) || el.dataset.pethubFeature;
    return !key || window.PetHubFeatures?.habilitado(key) === true;
  }
  function available(el, ignoreGroups = false) {
    for (let n = el; n && n !== sidebar; n = n.parentElement) {
      if (n.hidden || (n.hasAttribute('data-pethub-nav-hidden') && (!ignoreGroups || n === el)) || n.hasAttribute('data-pethub-empty-group') || !feature(n)) return false;
      if (n.style?.getPropertyValue('display') === 'none' && !n.matches('[data-nav-panel]')) return false;
    }
    return true;
  }
  function setHidden(el, value) {
    if (value !== el.hasAttribute('data-pethub-nav-hidden')) el.toggleAttribute('data-pethub-nav-hidden', value);
  }
  function planAllows(link) {
    if (companyPlan !== 'ecommerce') return true;
    const pathname = new URL(link.href, location.href).pathname;
    return pathname === '/ecommerce/painel.html' || pathname === '/configuracoes/pethub-ia.html';
  }
  function reconcile() {
    if (!sidebar) return;
    window.PetHubFeatures?.aplicar(sidebar);
    for (const a of sidebar.querySelectorAll('a[href]:not([data-nav-toggle])')) {
      const keys = (a.dataset.pethubPermissions || '').split(/\s+/).filter(Boolean);
      setHidden(a, !can(keys) || !feature(a) || !planAllows(a));
      const current = samePath(a.href);
      a.classList.toggle('active', current);
      if (current) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
    // De dentro para fora: não exibir grupos vazios após permissão, flag ou configuração da empresa.
    for (const panel of Array.from(sidebar.querySelectorAll('[data-nav-panel]')).reverse()) {
      const visible = Array.from(panel.querySelectorAll('a[href]:not([data-nav-toggle])')).some(a => available(a, true));
      const btn = sidebar.querySelector('[data-nav-toggle="' + panel.id + '"]');
      if (btn) { setHidden(btn, !visible); if (panel.dataset.navPanel === 'root') btn.classList.toggle('active', !!panel.querySelector('a[aria-current="page"]')); }
      setHidden(panel, !visible);
      if (panel.dataset.navPanel === 'root') setHidden(panel.parentElement, !visible);
    }
    setupQuick();
    for (const calendar of doc.querySelectorAll('.header .btn-calendar')) setHidden(calendar, (!can(['atendimento.agenda']) || companyPlan === 'ecommerce'));
    for (const link of doc.querySelectorAll('.user-profile-dropdown a[href]')) {
      const source = Array.from(sidebar.querySelectorAll('a[href]')).find(a => a.getAttribute('href') === link.getAttribute('href'));
      if (source) setHidden(link, !available(source));
    }
    const input = doc.querySelector('[data-pethub-menu-search]');
    if (input?.value) search(input);
    status();
  }
  function schedule() { if (queued) return; queued = true; queueMicrotask(() => { queued = false; reconcile(); }); }
  async function loadContext() {
    if (contextRequest) return contextRequest;
    contextState = 'loading'; schedule();
    contextRequest = (async () => {
      const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 15000);
      try {
        let base = String(window.__API_BASE__ || window.API_URL || window.VPS_URL || '/api').replace(/\/$/, '');
        if (!/\/api$/.test(base)) base += '/api';
        const response = await fetch(base + '/usuarios/me', { credentials: 'include', cache: 'no-store', signal: controller.signal });
        if (!response.ok) throw new Error('Não foi possível consultar as permissões.');
        const user = await response.json();
        if (!Number.isSafeInteger(Number(user.id)) || Number(user.id) <= 0 || !Object.prototype.hasOwnProperty.call(user, 'permissoes')) throw new Error('Contexto de navegação indisponível.');
        context = user; contextState = 'ready';
      } catch (_) { context = null; contextState = 'error'; }
      finally { clearTimeout(timeout); contextRequest = null; reconcile(); doc.dispatchEvent(new CustomEvent('pethub:navigation-context', { detail: { state: contextState } })); }
    })();
    return contextRequest;
  }
  function status() {
    let el = sidebar.querySelector('[data-nav-status]');
    if (!el) { el = doc.createElement('div'); el.dataset.navStatus = ''; el.setAttribute('role', 'status'); sidebar.prepend(el); }
    const text = contextState === 'loading' ? 'Carregando menu…' : contextState === 'error' ? 'Não foi possível carregar o menu.' : '';
    if (el.dataset.state === contextState) return;
    el.dataset.state = contextState; el.replaceChildren(); el.hidden = !text;
    if (text) el.append(doc.createTextNode(text));
    if (contextState === 'error') { const b = doc.createElement('button'); b.type = 'button'; b.dataset.navRetry = ''; b.textContent = 'Tentar novamente'; el.append(b); }
  }
  function closeAll(except) {
    clearTimeout(hoverTimer);
    for (const panel of sidebar?.querySelectorAll('[data-nav-panel="root"]') || []) {
      if (panel === except) continue;
      panel.classList.remove('open'); panel.parentElement.classList.remove('open');
      sidebar.querySelector('[data-nav-toggle="' + panel.id + '"]')?.setAttribute('aria-expanded', 'false');
    }
  }
  function toggle(btn, force) {
    const panel = doc.getElementById(btn.dataset.navToggle);
    if (!panel || !available(btn)) return;
    const open = force ?? !panel.classList.contains('open');
    if (panel.dataset.navPanel === 'root') { closeAll(panel); panel.parentElement.classList.toggle('open', open); }
    panel.classList.toggle('open', open); btn.setAttribute('aria-expanded', String(open));
    const caret = btn.querySelector('[id*="Caret"]'); if (caret) caret.textContent = open ? '▲' : '▼';
    position();
  }
  function position() { if (sidebar) doc.documentElement.style.setProperty('--pethub-nav-edge', Math.max(0, sidebar.getBoundingClientRect().right) + 'px'); }
  function collapse(value) {
    sidebar?.classList.toggle('collapsed', value);
    doc.querySelector('.main-content')?.classList.toggle('sidebar-collapsed', value);
    doc.body.classList.toggle('pc-sidebar-collapsed', value);
    doc.querySelector('.menu-toggle')?.setAttribute('aria-expanded', String(!value));
    closeAll(); position();
  }
  function guard(action) {
    if (typeof window.isFormModified === 'function' && window.isFormModified() && typeof window.showNavigationConfirmation === 'function') window.showNavigationConfirmation(action);
    else action();
  }
  function quickClose() { const b = doc.getElementById('inicioRapidoBtn'); b?.closest('.dropdown')?.classList.remove('open'); b?.setAttribute('aria-expanded', 'false'); }
  const quickActions = [
    ['/agendamentos-novo.html', 'Novo Atendimento', 'fa-calendar-plus', 'atendimento.agenda', 'appointment'],
    ['/pets/cadastro-pet.html', 'Novo Pet', 'fa-dog', 'pet.novo'],
    ['/novo-cliente.html', 'Novo Cliente', 'fa-user-plus', 'cliente.novo'],
    ['/atendimento/nova-venda.html', 'Nova Venda', 'fa-shopping-bag', 'atendimento.vendas'],
    ['/financeiro/contas-a-receber/contas-a-pagar/pagamento-fornecedor.html', 'Nova Conta a Pagar', 'fa-credit-card', 'financeiro.pagar']
  ];
  function setupQuick() {
    const menu = doc.getElementById('inicioRapidoMenu'); if (!menu) return;
    if (!menu.hasAttribute('data-pethub-quick')) {
      menu.dataset.pethubQuick = ''; menu.replaceChildren();
      for (const [href, label, icon, perm, action] of quickActions) {
        const a = doc.createElement('a'); a.className = 'dropdown-item'; a.href = href; a.dataset.pethubPermissions = perm;
        if (action) a.dataset.navAction = action;
        const i = doc.createElement('i'); i.className = 'fas ' + icon; a.append(i, doc.createTextNode(' ' + label)); menu.append(a);
      }
    }
    let count = 0;
    for (const a of menu.querySelectorAll('a')) { const ok = can([a.dataset.pethubPermissions]) && companyPlan !== 'ecommerce'; setHidden(a, !ok); if (ok) count++; }
    const btn = doc.getElementById('inicioRapidoBtn'); if (btn) btn.disabled = !count;
  }
  function setupSearch() {
    for (const input of doc.querySelectorAll('input[placeholder]')) {
      if (!norm(input.placeholder).includes('pesquisar por menu') && input.id !== 'pc-menu-search') continue;
      input.dataset.pethubMenuSearch = ''; input.setAttribute('autocomplete', 'off'); input.setAttribute('aria-expanded', 'false');
      input.setAttribute('aria-label', 'Pesquisar menus disponíveis');
      let list = input.parentElement.querySelector('[data-pethub-menu-results],#pc-menu-results');
      if (!list) { list = doc.createElement('div'); input.parentElement.append(list); }
      list.dataset.pethubMenuResults = ''; list.classList.add('pethub-menu-results'); list.id = 'pethub-menu-results'; list.hidden = true;
      input.setAttribute('aria-controls', list.id);
    }
  }
  function search(input) {
    const list = doc.querySelector('[data-pethub-menu-results]'); if (!list) return;
    const fragment = doc.createDocumentFragment(); const q = norm(input.value); const seen = new Set();
    if (q) for (const a of sidebar?.querySelectorAll('a[href]:not([data-nav-toggle])') || []) {
      const href = a.getAttribute('href'), label = a.textContent.replace(/\s+/g, ' ').trim();
      if (!available(a) || !href.startsWith('/') || seen.has(href) || !norm(label).includes(q)) continue;
      seen.add(href); const result = doc.createElement('a'); result.href = href; result.textContent = label; result.dataset.navResult = ''; fragment.append(result); if (seen.size >= 12) break;
    }
    if (q && !seen.size) { const empty = doc.createElement('p'); empty.textContent = contextState === 'error' ? 'Menu indisponível. Tente novamente.' : 'Nenhum menu encontrado.'; fragment.append(empty); }
    const signature = q + '|' + Array.from(fragment.children).map(e => e.outerHTML).join('');
    if (list.dataset.signature !== signature) { list.dataset.signature = signature; list.replaceChildren(fragment); }
    list.hidden = !q; input.setAttribute('aria-expanded', String(!!q));
  }
  function hideSearch() { doc.querySelector('[data-pethub-menu-results]')?.setAttribute('hidden', ''); doc.querySelector('[data-pethub-menu-search]')?.setAttribute('aria-expanded', 'false'); }
  function consume(e) { e.preventDefault(); e.stopImmediatePropagation(); }
  // Captura somente controles de navegação. Evita eventos duplicados nos módulos legados.
  doc.addEventListener('click', e => {
    const target = e.target.closest?.('a,button,[data-nav-toggle],.menu-toggle');
    if (target?.matches('.header .btn-calendar') && !can(['atendimento.agenda'])) { consume(e); return; }
    if (target?.matches('[data-nav-retry]')) { consume(e); void loadContext(); return; }
    if (target?.matches('.menu-toggle') && sidebar) { consume(e); collapse(!sidebar.classList.contains('collapsed')); return; }
    if (target?.closest('#inicioRapidoBtn')) { consume(e); const b = doc.getElementById('inicioRapidoBtn'); const open = !b.closest('.dropdown').classList.contains('open'); quickClose(); b.closest('.dropdown').classList.toggle('open', open); b.setAttribute('aria-expanded', String(open)); return; }
    if (sidebar?.contains(e.target)) {
      const button = e.target.closest('[data-nav-toggle]');
      if (button) { consume(e); toggle(button); return; }
    }
    const ownedLink = target?.matches('a[href]') && (sidebar?.contains(target) || target.closest('#inicioRapidoMenu,[data-pethub-menu-results]'));
    if (ownedLink) {
      if (!available(target)) { consume(e); return; }
      const href = target.getAttribute('href');
      if (!href || href === '#') { consume(e); return; }
      // Preservar a navegação nativa (Ctrl/Cmd, clique intermediário, target e download).
      e.stopImmediatePropagation();
      if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && !target.target && !target.hasAttribute('download')) {
        if (target.dataset.navAction === 'appointment' && typeof (window.PetHubAtendimentoNavegacao?.novo || window.novoAtendimento) === 'function') { e.preventDefault(); guard(() => (window.PetHubAtendimentoNavegacao?.novo || window.novoAtendimento)()); }
        else if (window.isFormModified?.() && typeof window.showNavigationConfirmation === 'function') { e.preventDefault(); guard(() => location.assign(href)); }
      }
      quickClose(); closeAll(); hideSearch(); return;
    }
    if (!e.target.closest?.('.dropdown')) quickClose();
    if (!e.target.closest?.('.search-box,[data-pethub-menu-results]')) hideSearch();
    if (!sidebar?.contains(e.target)) closeAll();
  }, true);
  doc.addEventListener('input', e => { if (e.target.matches('[data-pethub-menu-search]')) { e.stopImmediatePropagation(); search(e.target); } }, true);
  doc.addEventListener('keydown', e => {
    if (e.key === 'Escape') { closeAll(); quickClose(); hideSearch(); return; }
    const btn = e.target.closest?.('[data-nav-toggle]');
    if (btn && ['Enter', ' '].includes(e.key)) { consume(e); toggle(btn); return; }
    if (e.target.matches('[data-pethub-menu-search]') && ['Enter', 'ArrowDown'].includes(e.key)) {
      const first = doc.querySelector('[data-pethub-menu-results] a'); if (first) { consume(e); if (e.key === 'Enter') first.click(); else first.focus(); }
    }
  }, true);
  for (const name of ['mouseenter', 'mouseleave']) doc.addEventListener(name, e => { if (sidebar?.contains(e.target)) e.stopImmediatePropagation(); }, true);
  doc.addEventListener('mouseover', e => {
    if (!sidebar?.contains(e.target)) return;
    e.stopImmediatePropagation(); clearTimeout(hoverTimer);
    if (window.matchMedia?.('(hover: hover)').matches) { const btn = e.target.closest('[data-nav-toggle]'); if (btn && doc.getElementById(btn.dataset.navToggle)?.dataset.navPanel === 'root') toggle(btn, true); }
  }, true);
  doc.addEventListener('mouseout', e => { if (sidebar?.contains(e.target)) { e.stopImmediatePropagation(); if (!sidebar.contains(e.relatedTarget)) hoverTimer = setTimeout(() => closeAll(), 200); } }, true);
  function ensureScript(src) { if (Array.from(doc.scripts).some(s => s.src && new URL(s.src).pathname === src)) return Promise.resolve(); return new Promise(resolve => { const s = doc.createElement('script'); s.src = src; s.onload = resolve; s.onerror = resolve; doc.head.append(s); }); }
  function ready() {
    mount(); if (!sidebar) return;
    setupSearch(); setupQuick();
    if (!doc.querySelector('.menu-toggle')) {
      const button = doc.createElement('button'); button.type = 'button'; button.className = 'menu-toggle pethub-legacy-nav-toggle';
      button.setAttribute('aria-label', 'Abrir ou fechar menu principal'); button.innerHTML = '<i class="fas fa-bars" aria-hidden="true"></i>'; doc.body.append(button);
    }
    if (window.matchMedia?.('(max-width: 700px)').matches) collapse(true);
    // Somente serviços compartilhados; dashboard.js permanece exclusivo da página que o solicita.
    if (!window.PetHubFeatures) void ensureScript('/components/feature-flags.js').then(schedule);
    void ensureScript('/config/help-center-config.js').then(() => ensureScript('/components/global-help-center.js'));
    void ensureScript('/components/pethub-ia/loader.js');
    void ensureScript('/ecommerce/integracao.js');
    if (!doc.querySelector('script[src*="novo-atendimento-global.js"]')) void ensureScript('/novo-atendimento-global.js');
    void loadContext();
  }
  function mount() {
    const host = doc.querySelector('[data-pethub-sidebar-host],.sidebar'); if (!host || !window.PetHubMenuConfig) return;
    if (host.dataset.pethubNavigation === '72') { sidebar = host; return; }
    const t = doc.createElement('template'); t.innerHTML = window.PetHubMenuConfig.html; const next = t.content.querySelector('.sidebar');
    host.replaceWith(next); sidebar = next;
    for (const b of sidebar.querySelectorAll('[data-nav-toggle]')) { b.setAttribute('role', 'button'); b.setAttribute('tabindex', '0'); b.setAttribute('aria-controls', b.dataset.navToggle); b.setAttribute('aria-expanded', 'false'); }
    sidebar.setAttribute('aria-label', 'Menu principal');
    if (!observer) { observer = new MutationObserver(schedule); observer.observe(sidebar, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'style'] }); }
    reconcile(); position(); doc.dispatchEvent(new Event('pethub:sidebar-ready'));
  }
  window.PetHubNavigation = Object.freeze({ mount, refresh: schedule, reloadContext: loadContext, setCompanyPlan(plan) { companyPlan = plan; schedule(); }, version: '20270102-nav72' });
  window.addEventListener('resize', position);
  window.addEventListener('pagehide', () => { observer?.disconnect(); clearTimeout(hoverTimer); }, { once: true });
  doc.addEventListener('pethub:empresa-alterada', () => { context = null; companyPlan = null; void loadContext(); });
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', ready, { once: true }); else ready();
})();
