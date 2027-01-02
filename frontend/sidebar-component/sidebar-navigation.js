/* Compatibilidade para páginas/extensões antigas; o componente compartilhado é idempotente. */
(function () {
  'use strict';
  const doc = document;
  function script(src) {
    return new Promise((resolve, reject) => {
      const existing = Array.from(doc.scripts).find(s => s.src && new URL(s.src).pathname === src);
      if (existing) { if ((src.includes('menu-config') && window.PetHubMenuConfig) || (src.includes('navigation.js') && window.PetHubNavigation) || (src.includes('feature-flags.js') && window.PetHubFeatures)) return resolve(); existing.addEventListener('load', resolve, { once: true }); existing.addEventListener('error', reject, { once: true }); return; }
      const s = doc.createElement('script'); s.src = src; s.onload = resolve; s.onerror = reject; doc.head.append(s);
    });
  }
  if (window.PetHubNavigation) { window.PetHubNavigation.mount(); return; }
  if (window.__pethubNavLoading) return;
  for (const href of ['/dashboard.css','/sidebar-component/navigation.css']) if (!Array.from(doc.querySelectorAll('link[rel=stylesheet]')).some(l => new URL(l.href).pathname === href)) { const l = doc.createElement('link'); l.rel = 'stylesheet'; l.href = href; doc.head.append(l); }
  window.__pethubNavLoading = script('/sidebar-component/menu-config.js').then(() => script('/components/feature-flags.js')).then(() => script('/sidebar-component/navigation.js')).catch(() => { console.error('Não foi possível carregar a navegação do ERP.'); });
})();
