#!/usr/bin/env python3
"""Conferência somente de leitura: não copia arquivos e não acessa banco."""
from pathlib import Path
import argparse, hashlib, json, sys
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--projeto',default='.',help='Raiz do projeto PetHub')
parser.add_argument('--antes',action='store_true',help='Conferir arquivos de base antes da aplicação')
args=parser.parse_args()
root=Path(args.projeto).resolve()
manifest=json.loads(Path(__file__).with_name('manifesto.json').read_text(encoding='utf8'))
errors=[]
for entry in manifest['arquivos']:
 p=root/entry['arquivo'];exists=p.is_file();data=p.read_bytes() if exists else b''
 if args.antes:
  expected=entry['antes_git_blob']
  valid=(not exists) if expected is None else exists and hashlib.sha1(b'blob '+str(len(data)).encode()+b'\0'+data).hexdigest()==expected
 else:
  valid=exists and hashlib.sha256(data).hexdigest()==entry['depois_sha256']
 print(('OK ' if valid else 'DIVERGE ')+entry['arquivo'])
 if not valid:errors.append(entry['arquivo'])
print(f'{len(manifest["arquivos"])-len(errors)}/{len(manifest["arquivos"])} arquivos conferidos. Nenhum arquivo foi alterado.')
sys.exit(1 if errors else 0)
