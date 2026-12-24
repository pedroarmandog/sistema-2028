#!/usr/bin/env python3
"""Confere e instala apenas os arquivos do manifesto. Não publica nem migra banco."""
import argparse, datetime, hashlib, json, shutil
from pathlib import Path

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest() if path.is_file() else None

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('projeto',type=Path)
    parser.add_argument('--aplicar',action='store_true')
    args=parser.parse_args()
    pacote=Path(__file__).resolve().parent
    projeto=args.projeto.resolve()
    if not (projeto/'package.json').is_file():
        raise SystemExit('Informe a raiz do projeto PetHub, onde está package.json.')
    manifest=json.loads((pacote/'MANIFESTO-v48.json').read_text(encoding='utf-8'))
    pendentes=[]
    for item in manifest['arquivos']:
        rel=Path(item['caminho'])
        if rel.is_absolute() or '..' in rel.parts:
            raise SystemExit('Manifesto com caminho inválido.')
        source=pacote/rel
        if digest(source)!=item['sha256']:
            raise SystemExit('Arquivo do pacote divergente: '+str(rel))
        target=projeto/rel
        if not target.resolve().is_relative_to(projeto):
            raise SystemExit('Caminho de destino fora do projeto: '+str(rel))
        if target.exists() and not target.is_file():
            raise SystemExit('Destino não é um arquivo: '+str(rel))
        if target.is_symlink():
            raise SystemExit('Arquivo de destino é um link simbólico: '+str(rel))
        atual=digest(target)
        if atual==item['sha256']:
            continue
        if atual!=item.get('base_sha256'):
            raise SystemExit('Destino foi alterado; nenhuma escrita realizada: '+str(rel)+'. Faça a integração pelo patch preservando seu código atual.')
        pendentes.append((rel,source,target))
    print(str(len(pendentes))+' arquivos prontos para instalação. Banco e serviços não serão acessados.')
    if not args.aplicar:
        print('Conferência concluída. Use --aplicar para copiar com backup.')
        return
    if not pendentes:
        return
    stamp=datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    backup=projeto/'.pethub-sales-ai-backups'/stamp
    backup.mkdir(parents=True)
    journal=[]
    for rel,source,target in pendentes:
        existed=target.exists()
        if existed:
            b=backup/rel
            b.parent.mkdir(parents=True,exist_ok=True)
            shutil.copy2(target,b)
        journal.append({'caminho':str(rel),'existia':existed})
        target.parent.mkdir(parents=True,exist_ok=True)
        temp=target.with_name(target.name+'.sales-ai-v48.tmp')
        shutil.copyfile(source,temp)
        temp.replace(target)
    (backup/'operacao.json').write_text(json.dumps(journal,indent=2),encoding='utf-8')
    print('Código instalado. Backup: '+str(backup))
    print('Configure SALES_AI_* e publique pelo seu fluxo habitual. Nenhuma campanha foi ativada.')
if __name__=='__main__':
    main()
