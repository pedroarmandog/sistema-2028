'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {fixture}=require('../multiempresa/fixture.cjs');
async function setup(t){
 const f=await fixture(t,{somenteModelos:true}),express=require('express'),jwt=require('jsonwebtoken');
 const app=express(),controller=f.load('backend/controllers/clienteController.js'),auth=f.load('backend/middleware/authUser.js');
 app.get('/api/clientes',auth.authUser,controller.getAllClientes);
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const base='http://127.0.0.1:'+server.address().port;
 async function get(emp=1,q=''){
  const token=emp?jwt.sign({id:emp,empresaId:emp},f.secret,{expiresIn:'1h'}):null;
  const r=await fetch(base+'/api/clientes'+q,{headers:token?{Authorization:'Bearer '+token}:{}});
  return {status:r.status,body:await r.json(),headers:r.headers};
 }
 return {...f,get};
}
test('GET /api/clientes inclui pets reais sem alterar contagem/paginação e mantém empresa isolada',async t=>{
 const f=await setup(t),{Pet,Cliente}=f.ERP;
 const c=await Cliente.create({nome:'Tutor importado',telefone:'31987654321',empresa_id:1});
 await Pet.bulkCreate([{nome:'Zeca',cliente_id:c.id,empresa_id:1},{nome:'Bobby',cliente_id:c.id,empresa_id:1},{nome:'Não pertence à empresa',cliente_id:c.id,empresa_id:2}]);
 const r=await f.get(1,'?limit=1&offset=0');assert.equal(r.status,200);assert.equal(r.body.clientes.length,1);assert.equal(r.body.clientes[0].id,c.id);
 assert.deepEqual(r.body.clientes[0].pets.map(p=>p.nome),['Bobby','Zeca']);assert.equal(r.body.paginacao.total,2);assert.equal(r.body.paginacao.paginas,2);assert.equal(r.body.pagination.returned,1);
 assert.match(r.headers.get('cache-control'),/no-store/);
 const next=await f.get(1,'?limit=1&offset=1');assert.equal(next.body.clientes[0].id,1);assert.equal(next.body.clientes[0].pets[0].nome,'Pet exclusivo 1');
 const other=await f.get(2);assert.ok(!other.body.clientes.some(c=>c.nome==='Tutor importado'));assert.ok(!other.body.clientes.flatMap(c=>c.pets).some(p=>p.nome==='Bobby'));
});
test('cliente sem pets retorna lista vazia; busca e página vazia mantêm o contrato',async t=>{
 const f=await setup(t);await f.ERP.Cliente.create({nome:'Tutor sem animal',empresa_id:1});
 const found=await f.get(1,'?search=Tutor%20sem%20animal');assert.equal(found.status,200);assert.equal(found.body.clientes.length,1);assert.deepEqual(found.body.clientes[0].pets,[]);assert.equal(found.body.paginacao.totalGeral,2);
 const empty=await f.get(1,'?offset=100');assert.equal(empty.status,200);assert.deepEqual(empty.body.clientes,[]);assert.equal(empty.body.paginacao.total,2);
 assert.equal((await f.get(null)).status,401);
});
test('pet importado aparece na resposta consumida pela coluna Pets sem nova importação',async t=>{
 const f=await setup(t),B=f.load('backend/services/importacao/modelos.js');await B.preparar();
 const O=f.load('backend/services/importacao/operacoes.js');await O.prepararEstrutura(f.db);
 const I=f.load('backend/services/clienteInteligencia.js');await I.preparar(f.db);
 const P=f.load('backend/services/importacao/pets.js');await P.prepararEstrutura(f.db);
 const C=f.load('backend/services/importacao/clientesPets.js'),pre=await C.analisar({linhas:[['Tutor CSV','31987776666','Luna']]},['nome','telefone','pet_nome'],1,1);
 const processor=O.criarProcessador({db:f.db,log:{info(){},warn(){}}});
 try{
  const job=await processor.iniciar(1,1,pre.token,{},'clientes');for(let i=0;i<3;i++)await processor.executarUma();assert.equal((await processor.obter(1,job.id)).estado,'concluido');
  const r=await f.get(1,'?search=Tutor%20CSV');assert.equal(r.body.clientes.length,1);assert.equal(r.body.clientes[0].pets[0].nome,'Luna');
  const pet=await f.ERP.Pet.findOne({where:{nome:'Luna',empresa_id:1}});assert.equal(pet.cliente_id,r.body.clientes[0].id);
 }finally{await processor.parar();}
});
test('renderizador publicado mostra os nomes recebidos e usa Sem pets somente para lista vazia',async t=>{
 const {JSDOM}=require('jsdom'),fs=require('node:fs'),path=require('node:path');
 const d=new JSDOM('<table><tbody id="clientsTableBody"></tbody></table><div class="pagination-container"></div>',{url:'https://pethub.test/clientes.html',runScripts:'outside-only'}),w=d.window;t.after(()=>w.close());
 w.updatePaginationInfo=()=>{};w.fetch=async()=>({ok:true,json:async()=>({clientes:[{id:1,nome:'Ana',pets:[{id:1,nome:'Bobby'},{id:2,nome:'Luna'}]},{id:2,nome:'João',pets:[]}],paginacao:{offset:0,total:2,totalGeral:2,paginas:1}})});
 w.eval(fs.readFileSync(path.join(__dirname,'../../frontend/clientes-paginacao.js'),'utf8'));await w.PetHubClientesPagina.carregar(true);
 const rows=w.document.querySelectorAll('#clientsTableBody tr');assert.equal(rows[0].children[3].textContent,'Bobby, Luna');assert.equal(rows[1].children[3].textContent,'Sem pets');
});
