const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');const{JSDOM,VirtualConsole}=require('./navegacao-runtime/loader.cjs');const root=path.resolve(__dirname,'..');const read=f=>fs.readFileSync(path.join(root,'frontend',f),'utf8').replace(/^\uFEFF+/,'');const wait=()=>new Promise(r=>setTimeout(r,0));let checks=0;const check=(v,msg)=>{checks++;assert.ok(v,msg);};
async function open(page){const errors=[];const logs=new VirtualConsole();logs.on('jsdomError',e=>{if(!e.message.includes('navigation (except hash changes)'))errors.push(e.message);});const dom=new JSDOM(read(page),{url:'https://pethub.test/'+page,runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:logs});const w=dom.window;w.matchMedia=()=>({matches:false});w.scrollTo=()=>{};w.fetch=async url=>({ok:true,status:200,json:async()=>url.includes('usuarios/me')?{id:1,empresaId:1,permissoes:[],nome:'Teste'}:url.includes('/clinica/menu')?{oculto:false}:url.includes('/pethub-ia/acesso')?{liberado:true}:url.includes('/sessao-ativa')?{ativa:true}:url.includes('/produtos')?[]:{}});w.eval(read('sidebar-component/menu-config.js'));w.eval(read('sidebar-component/navigation.js'));w.eval(read('components/feature-flags.js'));w.PetHubNavigation.mount();w.document.dispatchEvent(new w.Event('DOMContentLoaded'));await wait();await wait();return{w,d:w.document,dom,errors};}
(async()=>{
 const x=await open('configuracoes/portal-cliente.html');const{w,d}=x;
 // Scripts reais que antes disputavam o controle e/ou reinseriam estruturas de menu.
 w.eval(read('dashboard.js'));w.eval(read('components/cliente-portal-config-shell.js'));w.eval(read('clinica/integracoes.js'));w.eval(read('components/pethub-ia/loader.js'));w.eval(read('integracoes/menu.js'));
 w.document.dispatchEvent(new w.Event('DOMContentLoaded'));await wait();await wait();
 check(d.querySelectorAll('#integracoesMenuItem').length===1,'Integrações não duplica');
 check(d.querySelectorAll('[data-pethub-ia-menu]').length===1,'IA contratada aparece também no shell interno');
 check(d.querySelectorAll('[data-clinica-link]').length===8,'Clínica preserva seções e querystrings');
 const a=d.getElementById('atendimentoMenuItem'),panel=d.getElementById('atendimentoSubmenu');a.click();check(panel.classList.contains('open'),'Controladores legados não cancelam clique');
 d.getElementById('itemMenuItem').click();check(!panel.classList.contains('open'),'Apenas um grupo aberto');
 check(d.querySelectorAll('[data-planos-pacotes]').length===1,'Planos não duplica');
 const input=d.querySelector('[data-pethub-menu-search]');input.value='marketing';input.dispatchEvent(new w.Event('input',{bubbles:true}));check(d.querySelector('[data-nav-result]')?.getAttribute('href')==='/marketing.html','Busca não disputa com shell do portal');
 const comp=d.getElementById('compBtnRelatorios');check(comp.hasAttribute('data-pethub-nav-hidden'),'Relatórios ocultos por padrão');
 // Ativar/desativar flag no mesmo documento tem que atualizar a política compartilhada.
 w.PetHubFeatures.set('relatorioDemonstrativoCaixa',true);await wait();check(!d.querySelector('[data-pethub-feature="relatorioDemonstrativoCaixa"]').hasAttribute('data-pethub-nav-hidden'),'Mudança de flag atualiza a navegação');
 w.PetHubFeatures.set('relatorioDemonstrativoCaixa',false);await wait();check(d.querySelector('[data-pethub-feature="relatorioDemonstrativoCaixa"]').hasAttribute('data-pethub-nav-hidden'),'Desativação da flag reaplica ocultação');
 w.PetHubNavigation.setCompanyPlan('ecommerce');await wait();check(d.querySelector('.sidebar a[href="/marketing.html"]').hasAttribute('data-pethub-nav-hidden'),'Plano só e-commerce não oferece ERP');check(!d.querySelector('[data-pethub-ia-menu]').hasAttribute('data-pethub-nav-hidden'),'IA licenciada continua acessível nesse plano');
 check(!d.querySelector('[data-pethub-menu-results] a'),'Busca atualiza após mudar plano');
 check(x.errors.length===0,'Sem exceções nos controladores reais: '+x.errors.join(';'));await wait();w.close();
 const y=await open('item/meus-itens.html');y.w.eval(read('dashboard.js'));y.w.eval(read('item/meus-itens.js'));y.d.dispatchEvent(new y.w.Event('DOMContentLoaded'));await wait();await wait();
 y.d.getElementById('comprasMenuItem').click();check(y.d.getElementById('comprasSubmenu').classList.contains('open'),'Compras em Meus Itens');check(y.d.getElementById('compBtnRelatorios').hasAttribute('data-pethub-nav-hidden'),'Não reintroduz relatório');check(!y.d.querySelector('[data-planos-pacotes]').hasAttribute('data-pethub-nav-hidden'),'Planos em Meus Itens');check(y.errors.length===0,'Sem exceções de coexistência com Meus Itens: '+y.errors.join(';'));await wait();y.w.close();
 console.log(JSON.stringify({result:'PASS',checks,realScripts:['dashboard.js','item/meus-itens.js','cliente-portal-config-shell.js','clinica/integracoes.js','pethub-ia/loader.js','integracoes/menu.js'],api:'mocked, no production data'},null,2));
})().catch(e=>{console.error(e);process.exit(1);});
