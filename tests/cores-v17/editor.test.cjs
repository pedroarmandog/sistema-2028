const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const root = path.resolve(__dirname, '../..');
const html = fs.readFileSync(path.join(root, 'frontend/configuracoes/cores.html'), 'utf8');
const paletteScript = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(x => x[1]).find(x => x.includes('const DEFAULT_COLORS'));
const tick = ms => new Promise(r => setTimeout(r, ms));
function setup(fetch, saved) {
  const dom = new JSDOM(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ''), { url: 'https://pethub.test/configuracoes/cores.html', runScripts: 'dangerously' });
  const w = dom.window;
  w.fetch = fetch;
  w.HTMLDialogElement.prototype.showModal = function() { this.open = true; };
  w.HTMLDialogElement.prototype.close = function() { this.open = false; };
  if (saved) w.localStorage.setItem('systemColors', JSON.stringify(saved));
  w.eval(fs.readFileSync(path.join(root, 'frontend/custom-colors.js'), 'utf8'));
  w.eval(paletteScript);
  return { dom, w, d: w.document };
}
const response = (data, ok=true) => ({ ok, status: ok ? 200 : 500, json: async()=>data });
test('amostra abre editor; cancelar preserva cor; aplicar atualiza sem substituir o campo', async () => {
  const writes=[];
  const {dom,w,d}=setup(async (_,options={}) => { if(options.method) writes.push(JSON.parse(options.body)); return response({som:true}); });
  await tick(0);
  const card=d.getElementById('color-card-primary-blue');
  const input=card.querySelector('.color-input');
  card.querySelector('.color-preview').click();
  assert.equal(d.getElementById('colorEditor').open,true);
  w.previewEditorColor('#123456');
  d.getElementById('colorEditor').close();
  assert.equal(input.value.toLowerCase(),'#007bff');
  card.querySelector('.color-picker').click();
  w.previewEditorColor('#123456');
  d.getElementById('colorEditorApply').click();
  assert.equal(d.getElementById('colorEditor').open,false);
  assert.equal(card.querySelector('.color-input'),input);
  assert.equal(input.value,'#123456');
  assert.equal(d.documentElement.style.getPropertyValue('--color-primary'),'#123456');
  assert.match(d.getElementById('custom-colors-override').textContent,/#123456/);
  assert.equal(card.querySelectorAll('.color-value-code')[1].textContent,'rgb(18, 52, 86)');
  await tick(420);
  assert.equal(writes.length,1);
  assert.equal(writes[0].som,true);
  assert.equal(writes[0].systemColors.primary[0].hex,'#123456');
  dom.window.close();
});
test('paleta parcial não remove categorias; metadados salvos não substituem variáveis autorizadas',async()=>{
  const saved={ primary:[{id:'primary-blue',hex:'#112233',var:'--wrong',name:'<img>'}] };
  const {dom,d}=setup(async()=>response({systemColors:saved}),saved);
  await tick(0);
  assert.ok(d.querySelector('#sidebarColors .color-card'));
  assert.equal(d.getElementById('color-card-primary-blue').querySelector('.color-name').textContent,'Azul Principal');
  assert.equal(JSON.parse(dom.window.localStorage.getItem('systemColors')).primary[0].var,'--color-primary');
  dom.window.close();
});
test('resposta tardia não desfaz alteração e HEX inválido não salva',async()=>{
  let resolveLoad; const writes=[];
  const {dom,w,d}=setup((_,o={})=> o.method ? (writes.push(o.body),Promise.resolve(response({}))) : new Promise(r=>resolveLoad=r));
  const input=d.querySelector('#color-card-primary-blue .color-input');
  input.value='INVALID';w.handleColorInput(input,'primary','primary-blue');
  assert.equal(writes.length,0);
  w.updateColor('primary','primary-blue','#abcdef');
  resolveLoad(response({systemColors:{primary:[{id:'primary-blue',hex:'#000000'}]}}));
  await tick(0);
  assert.equal(input.value,'#ABCDEF');
  dom.window.close();
});
test('falha de gravação é informada, sem falsa confirmação',async()=>{
  const {dom,w,d}=setup(async(_,o={})=>response({},!o.method));
  await tick(0);w.updateColor('primary','primary-blue','#123456');await tick(420);
  assert.match(d.getElementById('notificationMessage').textContent,/não foi salva no servidor/);
  dom.window.close();
});
test('gravações são sequenciais e a última escolha prevalece',async()=>{
  let release;const writes=[];
  const {dom,w}=setup(async(_,o={})=>{
    if(o.method){ writes.push(JSON.parse(o.body));if(writes.length===1)await new Promise(r=>release=r); }
    return response({outraPreferencia:'preservada'});
  });
  await tick(0);w.updateColor('primary','primary-blue','#111111');await tick(400);
  w.updateColor('primary','primary-blue','#222222');await tick(400);
  assert.equal(writes.length,1);release();await tick(10);
  assert.equal(writes.length,2);assert.equal(writes[1].systemColors.primary[0].hex,'#222222');
  assert.equal(writes[1].outraPreferencia,'preservada');dom.window.close();
});
test('carregador global não sobrescreve uma edição com resposta antiga',async()=>{
  const dom=new JSDOM('<!doctype html><html><head></head><body></body></html>',{url:'https://pethub.test/configuracoes/cores.html',runScripts:'dangerously'});
  const w=dom.window;let resolveOld;
  w.document.cookie='usuarioLogadoId=1';
  w.fetch=()=>new Promise(r=>resolveOld=r);
  w.eval(fs.readFileSync(path.join(root,'frontend/custom-colors.js'),'utf8'));
  const palette={primary:[{id:'primary-blue',var:'--color-primary',hex:'#123456'}]};
  w.PetHubCores.aplicar(palette);
  resolveOld(response({systemColors:{primary:[{id:'primary-blue',var:'--color-primary',hex:'#000000'}]}}));
  await tick(0);
  assert.equal(w.document.documentElement.style.getPropertyValue('--color-primary'),'#123456');
  assert.match(w.document.getElementById('custom-colors-override').textContent,/#123456/);
  dom.window.close();
});
test('restauração usa a fila de salvamento e mantém outras preferências',async()=>{
  const writes=[];const {dom,w,d}=setup(async(_,o={})=>{if(o.method)writes.push(JSON.parse(o.body));return response({som:true});});
  await tick(0);w.updateColor('primary','primary-blue','#123456');
  w.showConfirmModal();await w.confirmarRestauracao();await tick(420);
  assert.equal(writes.length,1);assert.equal(writes[0].systemColors.primary[0].hex.toLowerCase(),'#007bff');
  assert.equal(writes[0].som,true);assert.equal(d.getElementById('confirmModal').classList.contains('show'),false);
  dom.window.close();
});
