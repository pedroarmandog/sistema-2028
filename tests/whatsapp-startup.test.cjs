const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
test('falha de outro módulo no callback do servidor não impede iniciar o monitor WhatsApp',()=>{
 const app=fs.readFileSync(path.join(__dirname,'../backend/app.js'),'utf8');
 const begin=app.indexOf('  const server = app.listen(PORT, () => {')+'  const server = app.listen(PORT, () => {'.length;
 const end=app.indexOf('    // Iniciar agendador de mensagens WhatsApp',begin);
 let iniciou=0;
 assert.throws(()=>vm.runInNewContext(app.slice(begin,end),{
  require(name){assert.equal(name,'./services/whatsappService');return{iniciarMonitor(){iniciou++;}};},
  relacionamentoModulo:{iniciar(){}},planosPacotesModulo:{iniciar(){}},console:{log(){},warn(){}},
  process:{env:{JWT_CLIENTE_SECRET:'teste'}},clientePortal:{notificacoes:{iniciar(){throw Error('falha independente no portal');}}},PORT:3000
 }),/falha independente no portal/);
 assert.equal(iniciou,1);
});
