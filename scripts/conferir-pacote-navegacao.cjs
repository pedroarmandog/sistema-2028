/* Somente leitura: não copia, remove nem modifica arquivos do projeto. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const index=process.argv.indexOf('--projeto');
if(index<0||!process.argv[index+1]) { console.error('Uso: node scripts/conferir-pacote-navegacao.cjs --projeto "raiz-do-projeto"'); process.exit(2); }
const project=path.resolve(process.argv[index+1]);
const manifest=JSON.parse(fs.readFileSync(path.join(__dirname,'../MANIFESTO-NAVEGACAO-v72.json'),'utf8'));
const conflicts=[];
for(const item of manifest.arquivos){
 const file=path.resolve(project,item.caminho);
 if(!file.startsWith(project+path.sep)) throw Error('Caminho inválido no manifesto.');
 if(fs.existsSync(file)&&!fs.statSync(file).isFile()) { conflicts.push(item.caminho);continue; }
 const current=fs.existsSync(file)?crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'):null;
 if(current!==item.sha256_original&&current!==item.sha256_novo)conflicts.push(item.caminho);
}
if(conflicts.length){console.error('CONFLITO: integre as alterações antes de substituir estes arquivos:\n'+conflicts.map(p=>' - '+p).join('\n'));process.exit(1);}
console.log('OK: '+manifest.arquivos.length+' arquivos compatíveis com a base ou já atualizados. Nenhum arquivo foi escrito.');
