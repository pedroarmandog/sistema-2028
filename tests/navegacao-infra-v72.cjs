const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),http=require('node:http'),assert=require('node:assert/strict');
const {JSDOM}=require('./navegacao-runtime/loader.cjs');const root=path.resolve(__dirname,'..'),front=path.join(root,'frontend');
const walk=d=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(d,e.name)):[path.join(d,e.name)]);
const all=walk(front),targets=new Set(),errors=[];let syntaxJS=0,syntaxInline=0;
for(const file of all){const text=fs.readFileSync(file,'utf8').replace(/^\uFEFF+/,'');if(file.endsWith('.js')){try{new vm.Script(text,{filename:file});syntaxJS++;}catch(e){errors.push(e.message+' '+file);}continue;}if(!file.endsWith('.html'))continue;
 const dom=new JSDOM(text,{url:'http://pethub.test/'+path.relative(front,file).replace(/\\/g,'/')}),d=dom.window.document;
 for(const s of d.querySelectorAll('script:not([src])')){if(s.type&&!['text/javascript','application/javascript'].includes(s.type))continue;try{new vm.Script(s.textContent,{filename:file});syntaxInline++;}catch(e){errors.push(e.message+' '+file);}}
 for(const el of d.querySelectorAll('a[href],script[src],link[rel=stylesheet]')){const raw=el.getAttribute(el.tagName==='SCRIPT'?'src':'href');if(!raw||raw.startsWith('#')||raw.startsWith('javascript:'))continue;const u=new URL(raw,dom.window.location.href);if(u.hostname==='pethub.test'&&/\.(html|css|js)$/.test(u.pathname)&&!u.pathname.startsWith('/api/'))targets.add(u.pathname+u.search);}
 targets.add('/'+path.relative(front,file).replace(/\\/g,'/'));dom.window.close();
}
assert.deepEqual(errors,[],'Sintaxe dos assets e scripts inline');
// Carrega o router real com dependências de autenticação e banco substituídas por doubles sem produção.
const routes=[],auth=function authUser(){};let lookup,empresaLookup,missing=false;
const router=new Proxy({}, {get:(_,method)=> (...args)=>{routes.push({method,args});return router;}});
const models={Usuario:{findByPk:async(id,opts)=>{lookup={id,opts};return missing?null:{id,nome:'Usuário teste',usuario:'teste',grupoUsuario:'Usuários',permissoes:['marketing'],senha:'NUNCA-EXPOR',empresas:[1,99]};}},Empresa:{findByPk:async(id,opts)=>{empresaLookup={id,opts};return {nome:'Empresa teste'};}}};
const noop=()=>{};const requireMock=name=>name==='express'?{Router:()=>router}:name==='crypto'?require('node:crypto'):name==='../middleware/authUser'?{authUser:auth}:name==='../models'?models:name.includes('rateLimit')?()=>noop:name==='jsonwebtoken'?{}:new Proxy({}, {get:()=>noop});
const context={require:requireMock,module:{exports:{}},exports:{},console:{error:()=>{}},Buffer,process:{env:{}}};vm.runInNewContext(fs.readFileSync(path.join(root,'backend/routes/usuarioRoutes.js'),'utf8'),context);
const route=routes.find(r=>r.method==='get'&&r.args[0]==='/me');assert.ok(route&&route.args[1]===auth,'/me mantém autenticação');
function response(){return {headers:{},statusCode:200,set(k,v){this.headers[k]=v;return this;},status(c){this.statusCode=c;return this;},json(data){this.data=data;return this;}};}
(async()=>{
 const res=response();await route.args.at(-1)({user:{id:42,empresaId:7,grupoUsuario:'Usuários'},query:{id:99,empresaId:99}},res);
 assert.equal(lookup.id,42);assert.equal(empresaLookup.id,7);assert.equal(res.data.empresaId,7);assert.equal(JSON.stringify(res.data.permissoes),'["marketing"]');assert.ok(!('senha'in res.data)&&!('empresas'in res.data));assert.equal(res.headers['Cache-Control'],'private, no-store');
 missing=true;const notFound=response();await route.args.at(-1)({user:{id:404}},notFound);assert.equal(notFound.statusCode,404);
 const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://local'),f=path.resolve(front,'.'+decodeURIComponent(u.pathname));if(!f.startsWith(front+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404);res.end();return;}res.writeHead(200);fs.createReadStream(f).pipe(res);});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;let checked=0;
 try{for(const target of targets){const r=await fetch(base+target);assert.equal(r.status,200,target);await r.arrayBuffer();checked++;}}finally{await new Promise(r=>server.close(r));}
 console.log(JSON.stringify({result:'PASS',javascriptParsed:syntaxJS,inlineParsed:syntaxInline,httpDestinations:checked,userMe:'Auth guard, scope, permissions DTO, no secrets, no-store and 404 verified with doubles; no real login/DB'},null,2));
})().catch(e=>{console.error(e);process.exitCode=1;});
