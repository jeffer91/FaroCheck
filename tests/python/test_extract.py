import importlib.util
import io
import unittest
import zipfile
from pathlib import Path

spec = importlib.util.spec_from_file_location('extractor', Path(__file__).resolve().parents[2] / 'modules/core/extraction/extract.py')
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

def docx(text):
    out=io.BytesIO()
    with zipfile.ZipFile(out,'w') as z:
        z.writestr('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
        z.writestr('word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>'+text+'</w:t></w:r></w:p></w:body></w:document>')
    return out.getvalue()

class ExtractionTests(unittest.TestCase):
    def test_txt(self):
        self.assertEqual(mod.extract('Educación'.encode(),'txt')['text'],'Educación')
    def test_binary(self):
        with self.assertRaises(mod.InvalidDocument):
            mod.extract(b'\0x','txt')
    def test_docx(self):
        self.assertEqual(mod.extract(docx('Texto académico'),'docx')['text'],'Texto académico')
    def test_fake_zip(self):
        b=io.BytesIO()
        with zipfile.ZipFile(b,'w') as z:z.writestr('random.txt','x')
        with self.assertRaises(mod.InvalidDocument):
            mod.extract(b.getvalue(),'docx')
    def test_pdf_real_text(self):
        # Minimal one-page PDF with a real text content stream.
        from pypdf import PdfWriter
        from pypdf.generic import DictionaryObject, NameObject, DecodedStreamObject
        w=PdfWriter()
        p=w.add_blank_page(width=612,height=792)
        font=DictionaryObject({NameObject('/Type'):NameObject('/Font'),NameObject('/Subtype'):NameObject('/Type1'),NameObject('/BaseFont'):NameObject('/Helvetica')})
        p[NameObject('/Resources')]=DictionaryObject({NameObject('/Font'):DictionaryObject({NameObject('/F1'):w._add_object(font)})})
        s=DecodedStreamObject();s.set_data(b'BT /F1 12 Tf 72 720 Td (FaroCheck document) Tj ET')
        p[NameObject('/Contents')]=w._add_object(s)
        b=io.BytesIO();w.write(b)
        self.assertIn('FaroCheck document',mod.extract(b.getvalue(),'pdf')['text'])
    def test_pdf_blank(self):
        from pypdf import PdfWriter
        w=PdfWriter();w.add_blank_page(width=100,height=100)
        b=io.BytesIO();w.write(b)
        with self.assertRaises(mod.InvalidDocument):
            mod.extract(b.getvalue(),'pdf')
    def test_encrypted(self):
        from pypdf import PdfWriter
        w=PdfWriter();w.add_blank_page(width=100,height=100);w.encrypt('secret')
        b=io.BytesIO();w.write(b)
        with self.assertRaises(mod.InvalidDocument):
            mod.extract(b.getvalue(),'pdf')
