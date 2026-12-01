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
 source=source.slice(0,source.indexOf('const diagnostico=require('))+'\nmodule.exports={criarServico, resolver:typeof criarResolvedorProtocolo===\'function\'?criarResolvedorProtocolo:null};';
 const module={exports:{}};
 vm.runInNewContext(source,{module,exports:module.exports,require:id=>id==='qrcode'?{}:id==='pino'?()=>({}):require(id),console:{info(){},warn(){}},process:{env:{}},setTimeout,clearTimeout,AbortController,Date,Buffer});
 return module.exports;
}
function fixture(t,{web,repo,paired=false}={}){
 const sockets=[],timers=[],events=[];let revision=100,fetches=0;
 const lib={initAuthCreds:()=>({}),Browsers:{macOS:name=>['Mac OS',name,'test']},DisconnectReason:{loggedOut:401,restartRequired:515,badSession:500,forbidden:403,multideviceMismatch:411,connectionReplaced:440},
 fetchLatestWaWebVersion:async()=>{fetches++;return web?web():{version:[2,3000,++revision],isLatest:true};},
 default(config){const socket={config,ev:new EventEmitter(),end(){this.ended=true;},logout(){this.loggedOut=true;},user:{id:'5531999991111@s.whatsapp.net'},onWhatsApp:async jid=>[{jid,exists:true}],sendMessage:async()=>({key:{id:'test-ack'}})};sockets.push(socket);return socket;}};
 const handles=[];
 const service=load().criarServico({carregar:async()=>lib,resolverEmpresa:async id=>Number(id),gerarQR:async qr=>'data:'+qr,atualizarResumo:async()=>{},registrar:(id,event,data)=>events.push({id,event,data}),pausaEnvio:async()=>{},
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
