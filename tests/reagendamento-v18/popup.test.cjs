const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{JSDOM}=require('jsdom');
const tick=()=>new Promise(r=>setTimeout(r,10));
async function until(fn){for(let n=0;n<100;n++){if(fn())return;await tick();}throw Error('Estado esperado não apareceu');}
test('popup preserva nova data e observação no 409, atualiza versão e exige novo clique',async t=>{
 const dom=new JSDOM('<!doctype html><html><body></body></html>',{url:'https://pethub.test/dashboard.html',runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window,d=w.document;t.after(async()=>{await tick();w.dispatchEvent(new w.Event('pagehide'));await tick();w.close();});
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 Object.defineProperty(d,'currentScript',{get:()=>({src:'https://pethub.test/components/cliente-portal-widget.js'})});
 w.EventSource=class{close(){}};w.MutationObserver=class{observe(){}disconnect(){}};
 w.PortalAudioGlobal={version:'20261115-continuidade3',enableDevice(){},status:()=>({optedIn:true,confirmed:true}),configure(){},setPending(){},stop(){}};
 w.PortalSomConfig={};let version=1,closed=false;const posts=[];
 const p={id:'a',versao:1,estado:'PENDENTE',data:'2020-01-01',hora:'10:00',pet:'Bobby',cliente:'Ana',servico:'Banho',criadoEm:new Date().toISOString()};
 w.PortalERP={api:async(url,o)=>{
  if(url==='/alertas')return {empresaId:1,usuarioId:9,itens:closed?[]:[{...p,versao:version}],som:{}};
  if(url==='/profissionais')return {profissionais:[]};
  posts.push(o.body);if(posts.length===1){version=2;throw Object.assign(Error('A solicitação mudou. Atualize antes de continuar.'),{status:409});}
  closed=true;return {respostaGestorSalva:true,estado:'PROPOSTA'};
 }};
 for(const name of ['cliente-portal-alertas-core.js','cliente-portal-widget.js'])w.eval(fs.readFileSync(path.resolve(__dirname,'../../frontend/components',name),'utf8'));
 await until(()=>d.querySelector('[data-pop=propor]'));d.querySelector('[data-pop=propor]').click();
 await until(()=>d.querySelector('[data-popup-form]'));
 const form=d.querySelector('[data-popup-form]'),dialog=form.closest('dialog');
 assert.equal(form.elements.data.value,'');assert.equal(form.elements.hora.value,'');
 form.elements.data.value='2026-12-10';form.elements.hora.value='11:00';form.elements.motivo.value='Outra data para banho';
 const submit=()=>form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));submit();
 await until(()=>form.querySelector('[role=alert]').textContent.includes('Revise'));
 assert.equal(posts.length,1);assert.equal(dialog.open,true);assert.equal(form.elements.data.value,'2026-12-10');assert.equal(form.elements.motivo.value,'Outra data para banho');assert.equal(dialog.dataset.versao,'2');
 submit();await until(()=>!dialog.open);assert.equal(posts.length,2);assert.equal(posts[1].versao,2);assert.equal(posts[1].data,'2026-12-10');
});
