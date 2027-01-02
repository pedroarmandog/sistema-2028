/* Auditoria offline de referências HTML e destinos literais dos eventos JavaScript. */
const fs=require('node:fs'),path=require('node:path'),{JSDOM}=require('../tests/navegacao-runtime/loader.cjs');
const root=path.resolve(__dirname,'..'),front=path.join(root,'frontend');
const walk=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(dir,e.name)):[path.join(dir,e.name)]);
const files=walk(front).map(f=>path.relative(root,f).replace(/\\/g,'/')),set=new Set(files);
const exists=pathname=>set.has('frontend'+decodeURIComponent(pathname));
const broken=[],nav=[],html=files.filter(f=>f.endsWith('.html')),js=files.filter(f=>f.endsWith('.js'));
function reference(page,type,value,label=''){
 if(!value||/^(#|javascript:|mailto:|tel:|blob:|data:)/i.test(value))return;
 try{const u=new URL(value,'https://pethub.test/'+page.slice(9));if(u.origin!=='https://pethub.test'||!/\.(?:html|css|js)$/.test(u.pathname))return;
 if(!exists(u.pathname))broken.push({page,type,value,path:u.pathname,label,classification:u.pathname.startsWith('/api/relatorios/recursos/stimulsoft/')?'rota_backend':'ausente'});
 }catch{}
}
for(const page of html){const source=fs.readFileSync(path.join(root,page),'utf8').replace(/^\uFEFF+/,''),dom=new JSDOM(source,{url:'https://pethub.test/'+page.slice(9)}),d=dom.window.document;
 for(const e of d.querySelectorAll('a[href],script[src],link[rel=stylesheet][href]'))reference(page,e.tagName,e.getAttribute(e.tagName==='SCRIPT'?'src':'href'),e.textContent.trim().slice(0,60));
 dom.window.close();}
const re=/(?:(?:window\.)?location\.(?:href\s*=|(?:assign|replace)\s*\()|window\.open\s*\()\s*(["'`])([^"'`\n]+)\1/g;
for(const page of [...js,...html]){const source=fs.readFileSync(path.join(root,page),'utf8');for(const m of source.matchAll(re)){const prefix=source.slice(Math.max(0,source.lastIndexOf('\n',m.index)),m.index);if(/^\s*\/\//.test(prefix))continue;const value=m[2];if(!value.includes('.html'))continue;nav.push({page,value,line:source.slice(0,m.index).split('\n').length});if(!value.includes('${')||!value.split('?')[0].includes('${'))reference(page,'JS',value.replace(/\$\{[^}]+\}/g,'TEST'));}}
const out=path.join(root,'auditoria72');fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'links-depois.json'),JSON.stringify(broken,null,2));fs.writeFileSync(path.join(out,'destinos-javascript.json'),JSON.stringify(nav,null,2));
const summary={html:html.length,javascript:js.length,destinosJS:nav.length,referenciasAusentes:broken.filter(x=>x.classification==='ausente').length,rotasBackend:broken.filter(x=>x.classification==='rota_backend').length};console.log(JSON.stringify(summary,null,2));console.log(broken.filter(x=>x.classification==='ausente').map(x=>x.page+':'+x.type+' '+x.value+' -> '+x.path).join('\n'));
