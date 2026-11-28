"""Local PDF/XLSX generation; input is a validated report, never direct client data."""
import json, sys, io, os, base64
from xml.sax.saxutils import escape
LABELS = {"es":["Informe de revisión","CONFIDENCIAL","Documento","Fecha UTC","Código de verificación","Palabras analizadas","Similitud textual","Estimación IA","Palabras coincidentes","Palabras señaladas por IA","Indicios semánticos adicionales (palabras)","Fuentes","Coincidencias textuales","Indicios semánticos","Fragmentos IA","Interpretación","La similitud no demuestra plagio. La estimación IA indica palabras en fragmentos señalados, no probabilidad de autoría. Los indicios semánticos requieren revisión humana. La cobertura se limita a fuentes autorizadas consultadas.","Fuente","Documento: fragmento","Fuente: fragmento","Puntuación","Idioma","Señalado","No señalado","Resumen","Métodos","Conclusiones","Revisar las evidencias y el contexto de cada coincidencia antes de tomar decisiones."],"en":["Review report","CONFIDENTIAL","Document","UTC date","Verification code","Words analyzed","Text similarity","AI estimate","Matching words","AI-flagged words","Additional semantic flags (words)","Sources","Text matches","Semantic indicators","AI segments","Interpretation","Similarity does not establish plagiarism. AI estimate counts words in flagged segments, not authorship probability. Semantic indicators require human review. Coverage is limited to authorized sources consulted.","Source","Document excerpt","Source excerpt","Score","Language","Flagged","Not flagged","Summary","Methods","Conclusions","Review the evidence and context of each match before making decisions."],"pt":["Relatório de revisão","CONFIDENCIAL","Documento","Data UTC","Código de verificação","Palavras analisadas","Similaridade textual","Estimativa de IA","Palavras coincidentes","Palavras sinalizadas por IA","Indícios semânticos adicionais (palavras)","Fontes","Correspondências textuais","Indícios semânticos","Fragmentos de IA","Interpretação","Similaridade não comprova plágio. A estimativa de IA conta palavras em fragmentos sinalizados, não a probabilidade de autoria. Indícios semânticos exigem revisão humana. A cobertura limita-se às fontes autorizadas consultadas.","Fonte","Trecho do documento","Trecho da fonte","Pontuação","Idioma","Sinalizado","Não sinalizado","Resumo","Métodos","Conclusões","Revise as evidências e o contexto de cada correspondência antes de tomar decisões."]}

def render(report):
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
    from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
    from reportlab.lib import colors
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment
    from openpyxl.utils import get_column_letter
    l=LABELS[report['language']]
    font=os.environ.get('FAROCHECK_REPORT_FONT','/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf')
    pdfmetrics.registerFont(TTFont('FaroReport',font))
    styles=getSampleStyleSheet()
    for s in styles.byName.values(): s.fontName='FaroReport'
    styles.add(ParagraphStyle(name='SmallFaro',fontName='FaroReport',fontSize=9,leading=13,spaceAfter=5,wordWrap='CJK'))
    story=[]
    def para(s,style='SmallFaro'):
        story.append(Paragraph(escape(str(s)).replace('\n','<br/>'),styles[style]))
    para('FaroCheck | '+l[1],'Title')
    para(l[0],'Heading1')
    rows=[(l[2],report['title']),(l[3],report['issuedAt']),(l[4],report['verificationCode']),(l[5],report['totalWords']),(l[6],str(report['similarityPercent'])+'%'),(l[7],str(report['aiPercent'])+'%'),(l[8],report['matchedWords']),(l[9],report['aiFlaggedWords']),(l[10],report['additionalSemanticWords'])]
    for k,v in rows: para(k+': '+str(v))
    for label,value in [(l[6],report['similarityPercent']),(l[7],report['aiPercent'])]:
        para(label)
        widths=[4.5*value,4.5*(100-value)]
        visible=[(w,c) for w,c in zip(widths,('#245DA8','#E2E8F0')) if w>0]
        t=Table([['']*len(visible)],colWidths=[w for w,_ in visible],rowHeights=[12])
        t.setStyle(TableStyle([('BACKGROUND',(i,0),(i,0),colors.HexColor(c)) for i,(_,c) in enumerate(visible)]))
        story.append(t)
    para(l[15],'Heading2');para(l[16])
    groups=[(l[11],[(s['title'],s['url'] or s['documentId'],str(s['percent'])+'%') for s in report['sources']]),
      (l[12],[(h['documentId'],h['documentExcerpt'],h['sourceExcerpt'],f"{h['startWord']}–{h['endWord']}") for h in report['exactEvidence']]),
      (l[13],[(h['sourceTitle'],h['sourceUrl'] or h['documentId'],h['matchType'],h['documentExcerpt'],h['sourceExcerpt'],str(h['score'])) for h in report['semanticEvidence']]),
      (l[14],[(f"{f['startWord']}–{f['endWord']}",f['language'],l[21] if f['flagged'] else l[22],str(f['score']),f['excerpt']) for f in report['aiFragments']])]
    for heading,items in groups:
        para(heading+' ('+str(len(items))+')','Heading2')
        for item in items:
            for x in item: para(x)
            story.append(Spacer(1,8))
    para(l[24],'Heading2')
    for k,v in report['methods'].items(): para(k+': '+str(v))
    para(l[25],'Heading2');para(l[26])
    pdf=io.BytesIO()
    def footer(canvas,doc):
        canvas.setFont('FaroReport',8);canvas.drawString(40,26,'FaroCheck | '+l[1]+' | '+report['verificationCode']);canvas.drawRightString(doc.pagesize[0]-40,26,str(doc.page))
    SimpleDocTemplate(pdf,rightMargin=40,leftMargin=40,topMargin=40,bottomMargin=44).build(story,onFirstPage=footer,onLaterPages=footer)
    wb=Workbook();ws=wb.active;ws.title=l[23]
    def append(sheet,values):
        sheet.append([None]*len(values))
        r=sheet.max_row
        for i,v in enumerate(values,1):
            c=sheet.cell(r,i)
            if isinstance(v,str):
                if len(v)>32767: raise ValueError('cell length')
                c.value=v;c.data_type='s' # no formula execution for untrusted content
            else: c.value=v
            c.alignment=Alignment(vertical='top',wrap_text=True)
    append(ws,['FaroCheck',l[1]])
    for row in rows: append(ws,row)
    append(ws,[l[15],l[16]])
    append(ws,[l[25],l[26]])
    range_label={'es':'Rango de palabras','en':'Word range','pt':'Intervalo de palavras'}[report['language']]
    reference_label={'es':'Referencia de fuente','en':'Source reference','pt':'Referência da fonte'}[report['language']]
    status_label={'es':'Estado','en':'Status','pt':'Estado'}[report['language']]
    headers=[[l[17],reference_label,l[6]],[l[17],l[18],l[19],range_label],[l[17],reference_label,l[13],l[18],l[19],l[20]],[range_label,l[21],status_label,l[20],l[18]]]
    for (heading,items),header in zip(groups,headers):
        sheet=wb.create_sheet(heading[:31]);append(sheet,header)
        for item in items:append(sheet,item)
    sheet=wb.create_sheet(l[24]);append(sheet,[l[24],l[20]])
    for k,v in report['methods'].items():append(sheet,[k,v])
    for sheet in wb:
        sheet.freeze_panes='A2'
        for c in sheet[1]: c.font=Font(color='FFFFFF',bold=True);c.fill=PatternFill('solid',fgColor='245DA8')
        for i in range(1,sheet.max_column+1):sheet.column_dimensions[get_column_letter(i)].width=42 if i>1 else 32
    xlsx=io.BytesIO();wb.save(xlsx)
    files=[pdf.getvalue(),xlsx.getvalue()]
    if any(len(f)>20*1024*1024 for f in files):raise ValueError('report file limit')
    return files
if __name__=='__main__':
    try:
        raw=sys.stdin.buffer.read(16*1024*1024+1)
        if len(raw)>16*1024*1024:raise ValueError('input limit')
        pdf,xlsx=render(json.loads(raw))
        print(json.dumps({'pdf':base64.b64encode(pdf).decode('ascii'),'xlsx':base64.b64encode(xlsx).decode('ascii')}))
    except Exception:
        print('{"error":"report_generation_failed"}');sys.exit(1)
