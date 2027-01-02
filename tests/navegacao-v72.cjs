const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'), vm = require('node:vm');
const { JSDOM, VirtualConsole } = require('./navegacao-runtime/loader.cjs');
const root = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8').replace(/^\uFEFF+/, '');
const pages = JSON.parse(read('auditoria72/paginas-padronizadas.json'));
const config = read('frontend/sidebar-component/menu-config.js'), core = read('frontend/sidebar-component/navigation.js'), flags = read('frontend/components/feature-flags.js');
let assertions = 0;
const ok = (condition, msg) => { assertions++; assert.ok(condition, msg); };
const delay = () => new Promise(r => setTimeout(r, 0));
async function open(page, perms = [], options = {}) {
  const errors = []; const logs = new VirtualConsole(); logs.on('jsdomError', e => { if (!e.message.includes('navigation (except hash changes)')) errors.push(e.message); });
  const dom = new JSDOM(read(page), { url: 'https://pethub.test/' + page.slice(9), runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: logs });
  const w = dom.window; w.matchMedia = q => ({ matches: q.includes('max-width') ? !!options.mobile : !!options.hover });
  w.fetch = async url => ({ ok: !options.fail, json: async () => ({ id: 42, empresaId: options.company || 1, nome: 'Teste', permissoes: perms }) });
  w.eval(config); w.eval(core); w.eval(flags); w.PetHubNavigation.mount();
  w.document.dispatchEvent(new w.Event('DOMContentLoaded')); await delay(); await delay();
  return { dom, w, d: w.document, errors };
}
function visible(el) { return !!el && !el.closest('[data-pethub-nav-hidden],[hidden],[data-pethub-empty-group]') && !el.matches('[data-pethub-feature]') /* tested feature-only below */; }
function visibleLinks(d) { return [...d.querySelectorAll('.sidebar a[href]')].filter(visible).map(a => a.getAttribute('href')).sort(); }
(async () => {
  let signature;
  for (const page of pages) {
    const { w, d, dom, errors } = await open(page);
    ok(d.querySelectorAll('.sidebar').length === 1, page + ' menu único');
    const links = visibleLinks(d);
    if (!signature) signature = links; else assert.deepEqual(links, signature, page + ' catálogo uniforme'); assertions++;
    const ids = [...d.querySelectorAll('.sidebar [id]')].map(e => e.id); ok(new Set(ids).size === ids.length, page + ' sem IDs duplicados');
    ok(visible(d.querySelector('[data-planos-pacotes]')), page + ' planos presentes');
    ok(!visible(d.querySelector('#compBtnRelatorios')), page + ' relatório de compras oculto');
    for (const btn of [...d.querySelectorAll('.sidebar [data-nav-toggle]')].filter(visible)) { const target = d.getElementById(btn.dataset.navToggle); const before = target.classList.contains('open'); btn.click(); ok(target.classList.contains('open') !== before, page + ' toggle ' + target.id); if (target.classList.contains('open')) btn.click(); }
    const at = d.getElementById('atendimentoMenuItem'), panel = d.getElementById('atendimentoSubmenu');
    at.click(); ok(panel.classList.contains('open'), page + ' abrir atendimento');
    at.click(); ok(!panel.classList.contains('open'), page + ' fechar atendimento');
    d.getElementById('itemMenuItem').click(); d.getElementById('leftBtnNovo').click(); ok(d.getElementById('leftSubNovo').classList.contains('open'), page + ' submenu Novo');
    d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); ok(!d.getElementById('itemSubmenu').classList.contains('open'), page + ' Escape');
    const marketing = [...d.querySelectorAll('.sidebar a')].find(a => a.getAttribute('href') === '/marketing.html');
    let legacy = 0; marketing.addEventListener('click', e => { legacy++; e.preventDefault(); });
    const event = new w.MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
    marketing.dispatchEvent(event); ok(!event.defaultPrevented && legacy === 0, page + ' Marketing nativo preserva Ctrl e bloqueia handler relativo');
    ok(errors.length === 0, page + ' erros core: ' + errors.join(','));
    await delay(); dom.window.close();
  }
  const restricted = await open('frontend/configuracoes/portal-cliente.html', ['marketing', 'pet.novo']);
  ok(visibleLinks(restricted.d).includes('/marketing.html'), 'marketing permitido');
  ok(!visibleLinks(restricted.d).includes('/item/meus-itens.html'), 'itens negados');
  ok(!visible(restricted.d.getElementById('comprasMenuItem')), 'grupo sem folhas é oculto');
  const input = restricted.d.querySelector('[data-pethub-menu-search]'); input.value = 'comissão'; input.dispatchEvent(new restricted.w.Event('input', { bubbles: true }));
  ok(!restricted.d.querySelector('[data-pethub-menu-results] a'), 'busca não revela menu sem permissão');
  input.value = 'marketing'; input.dispatchEvent(new restricted.w.Event('input', { bubbles: true }));
  ok(restricted.d.querySelector('[data-pethub-menu-results] a')?.getAttribute('href') === '/marketing.html', 'busca encontra rota absoluta autorizada');
  const quick = [...restricted.d.querySelectorAll('#inicioRapidoMenu a')].filter(visible); ok(quick.length === 1 && quick[0].getAttribute('href') === '/pets/cadastro-pet.html', 'atalhos respeitam permissões');
  let confirmations = 0; restricted.w.isFormModified = () => true; restricted.w.showNavigationConfirmation = fn => { confirmations++; };
  restricted.d.querySelector('.sidebar a[href="/marketing.html"]').click(); ok(confirmations === 1, 'proteção de formulário preservada'); await delay(); restricted.dom.window.close();
  for (const p of [{ marketing: false }, 'inválido', 12]) { const x = await open('frontend/dashboard.html', p); ok(!visibleLinks(x.d).includes('/marketing.html') && !visibleLinks(x.d).includes('/item/meus-itens.html'), 'política inválida ou explicitamente negada não abre menus protegidos'); await delay(); x.dom.window.close(); }
  for (const p of [null, [], {}, '[]']) { const x = await open('frontend/dashboard.html', p); ok(visibleLinks(x.d).includes('/marketing.html'), 'regra legada do backend preservada'); await delay(); x.dom.window.close(); }
  const failure = await open('frontend/dashboard.html', [], { fail: true }); ok(visibleLinks(failure.d).length === 0, 'falha de consulta não libera menu'); ok(!!failure.d.querySelector('[data-nav-retry]'), 'falha oferece nova tentativa');
  failure.w.fetch = async () => ({ ok: true, json: async () => ({ id: 42, empresaId: 2, permissoes: ['marketing'] }) }); await failure.w.PetHubNavigation.reloadContext(); ok(visibleLinks(failure.d).includes('/marketing.html'), 'recuperação de consulta'); await delay(); failure.dom.window.close();
  const dynamic = await open('frontend/dashboard.html');
  const clinic = dynamic.d.querySelector('a[href="/clinica/index.html?secao=central"]'); clinic.hidden = true; await delay(); ok(!visible(clinic), 'empresa pode ocultar clínica');
  let a = dynamic.d.createElement('a'); a.href = '/ecommerce/painel.html'; a.textContent = 'E-commerce'; a.dataset.ecomMenu = '1'; dynamic.d.querySelector('.sidebar-nav').append(a); await delay(); ok(visibleLinks(dynamic.d).includes('/ecommerce/painel.html'), 'integração licenciada pode adicionar menu sem duplicação');
  const count = dynamic.d.querySelectorAll('.sidebar a').length; dynamic.w.eval(core); dynamic.w.PetHubNavigation.mount(); ok(dynamic.d.querySelectorAll('.sidebar a').length === count, 'carregamento repetido é idempotente');
  dynamic.w.eval(read('frontend/components/menu.js')); ok(dynamic.d.querySelectorAll('.sidebar').length === 1, 'proxy legado usa mesma instância');
  dynamic.d.getElementById('atendimentoMenuItem').addEventListener('click', () => { throw new Error('Handler legado executou'); }); dynamic.d.getElementById('atendimentoMenuItem').click(); ok(dynamic.errors.length === 0, 'captura impede duplo controlador');
  let calls = 0; dynamic.w.novoAtendimento = () => calls++; dynamic.d.querySelector('[data-nav-action="appointment"]').click(); ok(calls === 1, 'atalho usa fluxo global de agendamento'); await delay(); dynamic.dom.window.close();
  const mobile = await open('frontend/dashboard.html', [], { mobile: true }); ok(mobile.d.querySelector('.sidebar').classList.contains('collapsed'), 'tela pequena inicia recolhida'); mobile.d.querySelector('.menu-toggle').click(); ok(!mobile.d.querySelector('.sidebar').classList.contains('collapsed'), 'hambúrguer abre'); await delay(); mobile.dom.window.close();
  const hover = await open('frontend/dashboard.html', [], { hover: true });
  hover.d.getElementById('atendimentoMenuItem').dispatchEvent(new hover.w.MouseEvent('mouseover', { bubbles: true })); ok(hover.d.getElementById('atendimentoSubmenu').classList.contains('open'), 'Hover abre o painel no desktop');
  const keyboard = hover.d.getElementById('leftBtnEstoque'); keyboard.dispatchEvent(new hover.w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); ok(hover.d.getElementById('leftSubEstoque').classList.contains('open'), 'Teclado abre submenu'); await delay(); hover.w.close();
  // O HTML e a compilação devem ser idênticos; uma alteração futura não pode ser feita só no bundle.
  const w = new JSDOM('', { runScripts: 'outside-only' }); w.window.eval(config); assert.equal(w.window.PetHubMenuConfig.html, read('frontend/sidebar-component/sidebar.html')); assertions++; w.window.close();
  console.log(JSON.stringify({ result: 'PASS', pages: pages.length, assertions }, null, 2));
})().catch(e => { console.error(e); process.exitCode = 1; });
