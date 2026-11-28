"""Offline Excel export of authorized aggregate snapshot; no direct database or network."""
import json,sys
from openpyxl import Workbook
from openpyxl.styles import Font,PatternFill
from openpyxl.utils import get_column_letter

def export(snapshot,path,lang='es'):
    if lang not in ('es','en','pt') or snapshot['currency']!='USD' or snapshot['days'] not in (7,30,90):
        raise ValueError('invalid export')
    labels={'es':['Resumen','Productos','Flujo diario','Suscripciones','Licencias','Órdenes','Estado fiscal','Vencimientos','Catálogo'],
            'en':['Summary','Products','Daily flow','Subscriptions','Licenses','Orders','Fiscal status','Expiries','Catalog'],
            'pt':['Resumo','Produtos','Fluxo diário','Assinaturas','Licenças','Pedidos','Estado fiscal','Vencimentos','Catálogo']}[lang]
    wb=Workbook();wb.active.title=labels[0]
    def add(ws,values):
        for i,val in enumerate(values,1):
            c=ws.cell(ws._current_row+1 if i==1 else row,i)
            if i==1: row=c.row
            if isinstance(val,str):
                if len(val)>32767: raise ValueError('cell too long')
                c.value=val;c.data_type='s'
            else: c.value=val
    # No formula execution from untrusted customer or offer labels.
    add(wb.active,['FaroCheck Negocios','USD',snapshot['as_of']])
    for key in ('customers','reviews','finance'):
        for k,v in snapshot[key].items():
            add(wb.active,[key,k,v])
    for label,key in zip(labels[1:],('products','series','subscriptions','licenses','orders','billing','expiring','offers')):
        ws=wb.create_sheet(label);items=snapshot[key]
        if items:
            cols=list(items[0].keys());add(ws,cols)
            for r in items:add(ws,[r.get(k) for k in cols])
        else:add(ws,['—'])
    for ws in wb:
        ws.freeze_panes='A2'
        for c in ws[1]:c.font=Font(color='FFFFFF',bold=True);c.fill=PatternFill('solid',fgColor='245DA8')
        for i in range(1,ws.max_column+1):ws.column_dimensions[get_column_letter(i)].width=34
    with open(path,'xb') as f:wb.save(f)

if __name__=='__main__':
    if len(sys.argv)!=3:raise SystemExit('usage: export.py destination.xlsx es|en|pt')
    raw=sys.stdin.buffer.read(2*1024*1024+1)
    if len(raw)>2*1024*1024:raise SystemExit('input too large')
    export(json.loads(raw),sys.argv[1],sys.argv[2])
