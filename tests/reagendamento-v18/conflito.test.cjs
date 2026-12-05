const {test}=require('node:test');
const assert=require('node:assert/strict');
const {criar}=require('../../frontend/components/cliente-portal-alertas-core');
const {fixture}=require('../helpers/cliente-portal-fixture');
const crypto=require('node:crypto');
const snapshot=items=>({empresaId:1,usuarioId:9,itens:items});
const pedido={id:'a',versao:1,estado:'PENDENTE'};
test('409 atualiza versão sem repetir automaticamente a contraproposta',async()=>{
 let version=1;const posts=[];
 const core=criar({api:async(path,o)=>{if(path==='/alertas')return snapshot([{...pedido,versao:version}]);posts.push(o.body);if(posts.length===1){version=2;throw Object.assign(Error('A solicitação mudou.'),{status:409});}return {respostaGestorSalva:true};}});
 await core.sync();await assert.rejects(core.agir('a','propor',{data:'2026-12-08',hora:'10:00',versao:1}),e=>e.status===409);
 assert.equal(posts.length,1);assert.equal(core.estado().itens[0].versao,2);assert.equal(core.estado().busy.length,0);
 await core.agir('a','propor',{data:'2026-12-08',hora:'10:00',versao:2});assert.equal(posts[1].versao,2);
});
test('versão do formulário não é substituída silenciosamente por polling; conflito ocupado preserva alerta',async()=>{
 let version=1;let sent;
 const core=criar({api:async(path,o)=>{if(path==='/alertas')return snapshot([{...pedido,versao:version}]);sent=o.body;throw Object.assign(Error('Horário ocupado'),{status:409});}});
 await core.sync();version=2;await core.sync();
 await assert.rejects(core.agir('a','propor',{versao:1,data:'2026-12-08',hora:'10:00'}));
 assert.equal(sent.versao,1);assert.equal(core.estado().itens.length,1);assert.equal(core.estado().erro,'Horário ocupado');
});
test('pedido resolvido em outro acesso desaparece no 409; não existe reenvio automático',async()=>{
 let closed=false;let posts=0;
 const core=criar({api:async(path)=>{if(path==='/alertas')return snapshot(closed?[]:[pedido]);posts++;closed=true;throw Object.assign(Error('Solicitação encerrada'),{status:409});}});
 await core.sync();await assert.rejects(core.agir('a','propor',{}));assert.equal(core.estado().itens.length,0);assert.equal(posts,1);
});
test('falha de rede ao atualizar conflito mantém fila e não repete POST',async()=>{
 let initial=true;
 const core=criar({api:async(path)=>{if(path==='/alertas'){if(initial){initial=false;return snapshot([pedido]);}throw Error('Sem rede');}throw Object.assign(Error('Versão alterada'),{status:409});}});
 await core.sync();await assert.rejects(core.agir('a','propor'),e=>e.message==='Versão alterada');assert.equal(core.estado().itens.length,1);
});
test('solicitação expirada aceita proposta futura; agenda somente após aceite do tutor',async t=>{
 const f=await fixture(t),a=await f.ativar();
 const p=await f.p.pedidos.criar(a.tutor,{petId:1,servicoId:'banho',data:'2026-11-18',hora:'10:00',idempotencia:crypto.randomUUID()});
 f.setNow('2026-11-19T10:00:00Z');await f.p.notificacoes.expirar();
 const atual=(await f.p.alertas.snapshot(1,9)).itens.find(x=>x.id===p.id);
 assert.equal(atual.estado,'EXPIRADA');
 await assert.rejects(f.p.pedidos.agir({empresaId:1,autorId:9},p.id,{acao:'propor',versao:1,data:'2026-11-20',hora:'11:00'}),e=>e.status===409);
 const proposta=await f.p.pedidos.agir({empresaId:1,autorId:9},p.id,{acao:'propor',versao:atual.versao,data:'2026-11-20',hora:'11:00'});
 assert.equal(proposta.estado,'PROPOSTA');assert.equal(await f.ERP.Agendamento.count(),0);
 await f.p.pedidos.agir({...a.tutor,tutor:true},p.id,{acao:'aceitar_proposta',versao:proposta.versao,propostaId:proposta.proposta.id});
 assert.equal(await f.ERP.Agendamento.count(),1);
});
test('contraproposta da equipe permite fora do expediente público e pets diferentes simultâneos',async t=>{
 const f=await fixture(t),a=await f.ativar(),cfg=await f.p.config(1);
 await cfg.update({regras:{...f.regras,servicos:[{...f.regras.servicos[0],profissional:null}]}});
 const p=await f.p.pedidos.criar(a.tutor,{petId:1,servicoId:'banho',data:'2026-11-18',hora:'10:00',idempotencia:crypto.randomUUID()});
 const V=require('../../backend/services/clientePortal/validacao');
 await f.ERP.Agendamento.create({empresa_id:1,petId:3,dataAgendamento:V.instante('2026-11-22','20:00'),horario:'20:00',servico:'Banho',servicos:[],profissional:''});
 await assert.rejects(f.p.agenda.validar(cfg,{petId:1,servicoId:'banho',data:'2026-11-22',hora:'20:00'}),e=>e.status===409);
 const r=await f.p.pedidos.agir({empresaId:1,autorId:9},p.id,{acao:'propor',versao:1,data:'2026-11-22',hora:'20:00'});
 assert.equal(r.proposta.origem,'gestor');assert.equal(await f.ERP.Agendamento.count(),1);
 await f.p.pedidos.agir({...a.tutor,tutor:true},p.id,{acao:'aceitar_proposta',versao:r.versao,propostaId:r.proposta.id});
 assert.equal(await f.ERP.Agendamento.count(),2);
});
test('equipe continua impedida de propor data passada, bloqueios explícitos e duplicação do mesmo pet',async t=>{
 const f=await fixture(t),a=await f.ativar(),cfg=await f.p.config(1),V=require('../../backend/services/clientePortal/validacao');
 const p=await f.p.pedidos.criar(a.tutor,{petId:1,servicoId:'banho',data:'2026-11-18',hora:'10:00',idempotencia:crypto.randomUUID()});
 const agir=(data,hora)=>f.p.pedidos.agir({empresaId:1,autorId:9},p.id,{acao:'propor',versao:1,data,hora});
 await assert.rejects(agir('2026-11-15','10:00'),e=>e.status===409);
 await cfg.update({regras:{...f.regras,bloqueios:[{data:'2026-11-18',inicio:'10:00',fim:'12:00',profissional:null}]}});
 await assert.rejects(agir('2026-11-18','10:00'),e=>e.status===409&&/bloqueio/.test(e.message));
 await cfg.update({regras:f.regras});
 await f.ERP.Agendamento.create({empresa_id:1,petId:1,dataAgendamento:V.instante('2026-11-18','10:00'),horario:'10:00',servicos:[]});
 await assert.rejects(agir('2026-11-18','10:00'),e=>e.status===409&&/Pet ou profissional/.test(e.message));
 await assert.rejects(f.p.pedidos.agir({...a.tutor,tutor:true},p.id,{acao:'propor',versao:1,data:'2026-11-22',hora:'20:00'}),e=>e.status===403);
 assert.equal((await f.p.m.Solic.findByPk(p.id)).estado,'PENDENTE');
});
