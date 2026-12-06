'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {EventEmitter}=require('node:events');
const tick=()=>new Promise(r=>setImmediate(r));
async function until(fn){for(let i=0;i<100;i++){if(fn())return;await tick();}throw Error('Estado ausente');}
function load(){
 const filename=process.env.WHATSAPP_SOURCE||path.join(__dirname,'../backend/services/whatsappService.js');
 let source=fs.readFileSync(filename,'utf8');
 source=source.slice(0,source.indexOf('const diagnostico=require('))+'\nmodule.exports={criarServico, resolver:typeof criarResolvedorProtocolo===\'function\'?criarResolvedorProtocolo:null, extrair:typeof extrairVersaoWeb===\'function\'?extrairVersaoWeb:null};';
 const module={exports:{}};
 vm.runInNewContext(source,{module,exports:module.exports,require:id=>id==='qrcode'?{}:id==='pino'?()=>({}):require(id),console:{info(){},warn(){}},process:{env:{}},setTimeout,clearTimeout,AbortController,Date,Buffer});
 return module.exports;
}
function fixture(t,{web,repo,paired=false,publicFetch}={}){
 const sockets=[],timers=[],events=[];let revision=100,fetches=0;
 const lib={initAuthCreds:()=>({}),Browsers:{macOS:name=>['Mac OS',name,'test']},DisconnectReason:{loggedOut:401,restartRequired:515,badSession:500,forbidden:403,multideviceMismatch:411,connectionReplaced:440},
 fetchLatestWaWebVersion:async()=>{fetches++;return web?web():{version:[2,3000,++revision],isLatest:true};},
 default(config){const socket={config,ev:new EventEmitter(),end(){this.ended=true;},logout(){this.loggedOut=true;},user:{id:'5531999991111@s.whatsapp.net'},onWhatsApp:async jid=>[{jid,exists:true}],sendMessage:async()=>({key:{id:'test-ack'}})};sockets.push(socket);return socket;}};
 const handles=[];
 const service=load().criarServico({...(publicFetch?{buscarVersaoPublica:publicFetch}:{}),carregar:async()=>lib,resolverEmpresa:async id=>Number(id),gerarQR:async qr=>'data:'+qr,atualizarResumo:async()=>{},registrar:(id,event,data)=>events.push({id,event,data}),pausaEnvio:async()=>{},
 ...(repo?{repositorio:()=>({adquirir:async()=>{const h={auth:{creds:paired?{registered:true,me:{id:'5531@s.whatsapp.net'}}:{},keys:{}},pareada:paired,pauses:0,removes:0,vencida:()=>false,flush:async()=>{},salvar:async()=>{},renovar:async()=>{},liberar:async()=>{},pausar:async()=>{h.pauses++;},remover:async()=>{h.removes++;}};handles.push(h);return h;}})}:{}),
 agendar:(fn,ms)=>{const timer={fn,ms};timers.push(timer);return timer;},cancelar:timer=>{if(timer)timer.cancelled=true;}});
 t.after(()=>service.suspender());
 return {service,sockets,timers,events,handles,lib,fetches:()=>fetches,close:(socket,code)=>socket.ev.emit('connection.update',{connection:'close',lastDisconnect:{error:{output:{statusCode:code}}}})};
}
test('new pairing explicitly uses resolved Web version and a Web browser',async t=>{
 const f=fixture(t);await f.service.inicializarCliente(1);
 assert.deepEqual([...f.sockets[0].config.version],[2,3000,101]);assert.equal(f.sockets[0].config.browser[1],'Chrome');
 f.sockets[0].ev.emit('connection.update',{qr:'new-qr'});await until(()=>f.service.obterStatus(1).status==='aguardando_qr');assert.equal(f.service.obterStatus(1).qrBase64,'data:new-qr');
});
test('405 refreshes protocol once using the SAME stored authentication and then connects',async t=>{
 const f=fixture(t,{repo:true,paired:true});await f.service.inicializarCliente(1);const auth=f.sockets[0].config.auth;
 f.close(f.sockets[0],405);await until(()=>f.timers.length===1);await f.timers[0].fn();
 assert.equal(f.fetches(),2);assert.equal(f.sockets[1].config.auth,auth);assert.equal(f.handles[0].removes,0);
 f.sockets[1].ev.emit('connection.update',{connection:'open'});await until(()=>f.service.isConectado(1));
 assert.equal((await f.service.enviarMensagem(1,'31999991111','teste isolado')).sucesso,true);
});
for (const paired of [false,true]) test('repeated 405 pauses WITHOUT deleting auth or misreporting QR expiry; paired='+paired,async t=>{
 const f=fixture(t,{repo:true,paired});await f.service.inicializarCliente(1);f.close(f.sockets[0],405);await until(()=>f.timers.length===1);await f.timers[0].fn();f.close(f.sockets[1],405);
 await until(()=>f.service.obterStatus(1).requerAcao===true);
 assert.match(f.service.obterStatus(1).mensagem,/405/);assert.doesNotMatch(f.service.obterStatus(1).mensagem,/QR expirado/);
 assert.equal(f.handles[0].pauses,1);assert.equal(f.handles[0].removes,0);assert.equal(f.timers.length,1);
});
test('protocol metadata cache is shared; credentials, QR and sockets remain isolated',async t=>{
 const f=fixture(t);await Promise.all([f.service.inicializarCliente(1),f.service.inicializarCliente(2),f.service.inicializarCliente(3)]);
 assert.equal(f.fetches(),1);assert.equal(f.sockets.length,3);assert.notEqual(f.sockets[0].config.auth,f.sockets[1].config.auth);
 f.sockets[0].ev.emit('connection.update',{qr:'only-company-1'});await until(()=>f.service.obterStatus(1).qrBase64);
 assert.equal(f.service.obterStatus(2).qrBase64,null);assert.equal(f.service.obterStatus(3).qrBase64,null);
});
test('manual disconnect during version lookup cannot recreate a socket',async t=>{
 let finish;const f=fixture(t,{web:()=>new Promise(r=>{finish=r;})});const starting=f.service.inicializarCliente(1);const rejected=assert.rejects(starting,/encerrada/);
 await until(()=>!!finish);await f.service.desconectar(1);finish({version:[2,3000,100],isLatest:true});await rejected;assert.equal(f.sockets.length,0);
});
test('515 normal pairing restart retains authentication and rejects old socket events',async t=>{
 const f=fixture(t);await f.service.inicializarCliente(1);const old=f.sockets[0],auth=old.config.auth;
 old.ev.emit('creds.update',{registered:true});f.close(old,515);await until(()=>f.timers.length===1);assert.equal(f.timers[0].ms,0);await f.timers[0].fn();assert.equal(f.sockets[1].config.auth,auth);
 old.ev.emit('connection.update',{qr:'stale'});f.sockets[1].ev.emit('connection.update',{connection:'open'});await until(()=>f.service.isConectado(1));assert.equal(f.service.obterStatus(1).qrBase64,null);
});
test('duplicate connect calls create a single socket',async t=>{const f=fixture(t);await Promise.all([f.service.inicializarCliente(1),f.service.inicializarCliente(1)]);assert.equal(f.sockets.length,1);});
test('version fallback rejects helper error/default results, accepting confirmed Baileys revision',async()=>{
 const resolve=load().resolver();let fallback=0;
 const p=await resolve({fetchLatestWaWebVersion:async()=>({version:[2,3000,99],isLatest:false,error:Error('offline')}),fetchLatestBaileysVersion:async()=>{fallback++;return{version:[2,3000,100],isLatest:true};}});
 assert.deepEqual([...p.version],[2,3000,100]);assert.equal(p.fonte,'baileys');assert.equal(fallback,1);
});
test('version lookup timeout is bounded and does not block opening forever',async()=>{
 const resolve=load().resolver({prazoMs:5});const p=await resolve({fetchLatestWaWebVersion:()=>new Promise(()=>{}),fetchLatestBaileysVersion:async()=>({version:[2,3000,100],isLatest:true})});assert.equal(p.fonte,'baileys');
});
test('invalid or unavailable revisions use library default without inventing a version',async()=>{
 const resolve=load().resolver();assert.equal(await resolve({fetchLatestWaWebVersion:async()=>({version:[2,3000,'bad'],isLatest:true})}),null);
});
test('cached valid revision survives temporary lookup failures; forced refresh has cooldown',async()=>{
 let now=0,calls=0;const resolve=load().resolver({agora:()=>now});const lib={fetchLatestWaWebVersion:async()=>{calls++;if(calls>1)throw Error('offline');return{version:[2,3000,100],isLatest:true};}};
 const first=await resolve(lib);now=7*60*60*1000;assert.equal(await resolve(lib),first);assert.equal(await resolve(lib,true),first);const count=calls;await resolve(lib,true);assert.equal(calls,count);
});

const respostaPublica=(text,{ok=true,status=200}={})=>({ok,status,headers:{get:()=>null},text:async()=>text});
test('consulta pública tem prioridade mesmo quando o helper antigo informa isLatest=true',async t=>{
 const requests=[];const f=fixture(t,{web:()=>({version:[2,3000,1111111111],isLatest:true}),publicFetch:async(url,opts)=>{requests.push({url,opts});return respostaPublica('{"client_revision":2222222222}');}});
 await f.service.inicializarCliente(1);
 assert.deepEqual([...f.sockets[0].config.version],[2,3000,2222222222]);assert.equal(f.fetches(),0);assert.equal(requests.length,1);assert.equal(requests[0].url,'https://web.whatsapp.com/sw.js');assert.equal(requests[0].opts.headers['sec-fetch-site'],'none');assert.equal(requests[0].opts.redirect,'error');assert.ok(requests[0].opts.signal);assert.equal(requests[0].opts.headers.authorization,undefined);
});
test('revisão ausente no sw.js usa página oficial com cabeçalhos completos',async()=>{
 const calls=[],resolve=load().resolver({fetchImpl:async(url,opts)=>{calls.push({url,opts});return respostaPublica(url.endsWith('sw.js')?'captcha':'<script>{"client_revision":2222222222}</script>');}});
 const p=await resolve({});assert.equal(p.fonte,'whatsapp-html');assert.equal(calls.length,2);assert.equal(calls[1].url,'https://web.whatsapp.com/');assert.equal(calls[1].opts.headers['sec-fetch-mode'],'navigate');assert.equal(calls[1].opts.headers['sec-fetch-user'],'?1');assert.ok(calls[1].opts.headers['accept-language']);
});
test('parser aceita revisão pública escapada e não inventa versão em resposta inválida',()=>{
 const parse=load().extrair;assert.ok(parse);assert.deepEqual([...parse('{"client_revision":2222222222}')],[2,3000,2222222222]);assert.deepEqual([...parse(String.raw`{\"client_revision\":2222222222}`)],[2,3000,2222222222]);for(const text of ['<title>Access denied</title>','{"revision":2222222222}','{"client_revision":-22}','{"client_revision":12345678901234567}'])assert.equal(parse(text),null);assert.equal(parse('x'.repeat(4*1024*1024+1)),null);
});
test('versão já recusada é excluída de todos os helpers, inclusive isLatest=true',async()=>{
 const resolve=load().resolver({fetchImpl:null}),lib={fetchLatestWaWebVersion:async()=>({version:[2,3000,1111111111],isLatest:true}),fetchLatestBaileysVersion:async()=>({version:[2,3000,1111111111],isLatest:true})};
 await resolve(lib);assert.equal(await resolve(lib,true,new Set(['2.3000.1111111111'])),null);
});
test('405 na restauração automática consulta nova revisão e reutiliza o vínculo salvo',async t=>{
 let calls=0;const f=fixture(t,{repo:true,paired:true,publicFetch:async()=>respostaPublica('{"client_revision":'+(++calls===1?'1111111111':'2222222222')+'}')});
 await f.service.inicializarCliente(1,false);const auth=f.sockets[0].config.auth;f.close(f.sockets[0],405);await until(()=>f.timers.length===1);await f.timers[0].fn();assert.equal(f.sockets.length,2);assert.equal(f.sockets[1].config.auth,auth);assert.deepEqual([...f.sockets[1].config.version],[2,3000,2222222222]);assert.equal(f.handles[0].removes,0);f.sockets[1].ev.emit('connection.update',{connection:'open'});await until(()=>f.service.isConectado(1));assert.ok(f.events.some(e=>e.event==='restauracao_solicitada'));
});
test('405 sem revisão alternativa pausa com vínculo preservado e não reabre versão recusada',async t=>{
 const f=fixture(t,{repo:true,paired:true,web:()=>({version:[2,3000,1111111111],isLatest:true}),publicFetch:async()=>respostaPublica('{"client_revision":1111111111}')});
 f.lib.fetchLatestBaileysVersion=async()=>({version:[2,3000,1111111111],isLatest:true});await f.service.inicializarCliente(1);f.close(f.sockets[0],405);await until(()=>f.timers.length===1);await f.timers[0].fn();await until(()=>f.service.obterStatus(1).requerAcao===true);assert.equal(f.sockets.length,1);assert.equal(f.handles[0].removes,0);assert.equal(f.handles[0].pauses,1);assert.match(f.service.obterStatus(1).mensagem,/revisão diferente/);
});
test('cache da consulta pública vence em quinze minutos, antes de novo ciclo de conexão',async()=>{
 let now=0,calls=0;const resolve=load().resolver({agora:()=>now,fetchImpl:async()=>respostaPublica('{"client_revision":'+(2222222222+calls++)+'}')});const a=await resolve({});now=14*60000;assert.equal(await resolve({}),a);assert.equal(calls,1);now=16*60000;const b=await resolve({});assert.notEqual(b.version[2],a.version[2]);assert.equal(calls,2);
});
test('timeout da consulta pública e do corpo é limitado, aborta requests e usa fallback disponível',async()=>{
 const signals=[],resolve=load().resolver({prazoMs:5,fetchImpl:async(url,opts)=>{signals.push(opts.signal);return {ok:true,headers:{get:()=>null},text:()=>new Promise(()=>{})};}});const p=await resolve({fetchLatestWaWebVersion:async()=>({version:[2,3000,2222222222],isLatest:true})});assert.equal(p.fonte,'whatsapp-web');assert.equal(signals.length,2);assert.ok(signals.every(x=>x.aborted));
});
test('desconexão manual enquanto consulta versão pública impede socket e novo QR tardio',async t=>{
 let finish;const f=fixture(t,{publicFetch:()=>new Promise(r=>finish=r)});const starting=f.service.inicializarCliente(1);const rejection=assert.rejects(starting,/encerrada/);await until(()=>!!finish);await f.service.desconectar(1);finish(respostaPublica('{"client_revision":2222222222}'));await rejection;assert.equal(f.sockets.length,0);
});

test('revisão padrão exportada pela biblioteca também é reconhecida quando recusada',async t=>{
 let call=0;const f=fixture(t,{repo:true,paired:true,web:()=>++call===1?{isLatest:false,error:Error('offline')}:{version:[2,3000,1111111111],isLatest:true}});f.lib.DEFAULT_CONNECTION_CONFIG={version:[2,3000,1111111111]};
 await f.service.inicializarCliente(1);assert.equal(f.sockets[0].config.version,undefined);f.close(f.sockets[0],405);await until(()=>f.timers.length===1);await f.timers[0].fn();assert.equal(f.sockets.length,1);assert.equal(f.handles[0].removes,0);assert.equal(f.service.obterStatus(1).requerAcao,true);
});
