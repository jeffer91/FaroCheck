"""Local bounded document extraction. Run in an isolated, network-disabled Linux worker."""
import io
import json
import re
import sys
import zipfile
from pathlib import PurePosixPath

MAX_BYTES = 20 * 1024 * 1024
MAX_EXPANDED = 64 * 1024 * 1024
MAX_TEXT = 250000
MAX_PAGES = 300

class InvalidDocument(Exception):
    pass

def bounded(text):
    if not isinstance(text, str) or not text.strip() or len(text) > MAX_TEXT:
        raise InvalidDocument("empty or oversized text")
    return text

def extract_txt(data):
    try:
        if data.startswith((b'\xff\xfe', b'\xfe\xff')):
            text = data.decode('utf-16', errors='strict')
        else:
            text = data.decode('utf-8-sig', errors='strict')
    except UnicodeError:
        raise InvalidDocument("unsupported text encoding")
    if re.search(r'[\x00-\x08\x0b\x0e-\x1f\x7f]', text):
        raise InvalidDocument("binary text")
    return bounded(text)

def extract_pdf(data):
    from pypdf import PdfReader
    if not data.startswith(b'%PDF-'):
        raise InvalidDocument("invalid PDF signature")
    reader = PdfReader(io.BytesIO(data), strict=True)
    if reader.is_encrypted:
        raise InvalidDocument("encrypted PDF")
    count = len(reader.pages)
    if not 1 <= count <= MAX_PAGES:
        raise InvalidDocument("page limit")
    parts = []
    total = 0
    for page in reader.pages:
        text = page.extract_text() or ""
        if not text.strip():
            # Cannot distinguish intentionally blank from scanned or inaccessible text reliably.
            raise InvalidDocument("page without extractable text; OCR or inspection required")
        total += len(text) + 2
        if total > MAX_TEXT:
            raise InvalidDocument("text limit")
        parts.append(text)
    return bounded("\n\n".join(parts)), count

def extract_docx(data):
    from defusedxml import ElementTree as ET
    if not data.startswith(b'PK\x03\x04'):
        raise InvalidDocument("invalid ZIP signature")
    ns = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        infos = z.infolist()
        if len(infos) > 2000 or sum(x.file_size for x in infos) > MAX_EXPANDED:
            raise InvalidDocument("archive limit")
        names = set()
        for x in infos:
            name = x.filename
            p = PurePosixPath(name)
            if name in names or p.is_absolute() or '..' in p.parts or '\\' in name or x.flag_bits & 1:
                raise InvalidDocument("unsafe archive")
            if x.file_size > MAX_EXPANDED or (x.file_size > 1048576 and x.file_size > max(1,x.compress_size)*200):
                raise InvalidDocument("archive expansion limit")
            names.add(name)
            if name.lower().endswith('vbaproject.bin') or name.startswith('word/embeddings/'):
                raise InvalidDocument("active or embedded content")
        if not {'[Content_Types].xml','word/document.xml'} <= names:
            raise InvalidDocument("not DOCX")
        content_types = ET.fromstring(z.read('[Content_Types].xml'))
        if not any(x.attrib.get('PartName') == '/word/document.xml' and x.attrib.get('ContentType') == 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml' for x in content_types):
            raise InvalidDocument("not standard DOCX")
        selected = ['word/document.xml'] + sorted(n for n in names if re.fullmatch(r'word/(?:header\d+|footer\d+|footnotes|endnotes)\.xml', n))
        parts = []
        size = 0
        for name in selected:
            root = ET.fromstring(z.read(name))
            if any(el.tag in {ns+'altChunk', ns+'ins', ns+'del', ns+'moveFrom', ns+'moveTo'} for el in root.iter()):
                raise InvalidDocument("unsupported alternate content or tracked changes")
            piece = []
            for el in root.iter():
                if el.tag == ns+'p':
                    piece.append('\n')
                elif el.tag == ns+'t':
                    piece.append(el.text or '')
                elif el.tag == ns+'tab':
                    piece.append('\t')
                elif el.tag in {ns+'br', ns+'cr'}:
                    piece.append('\n')
            section = ''.join(piece).strip()
            if name == 'word/document.xml' and not section:
                raise InvalidDocument("no main document text")
            size += len(section)+2
            if size > MAX_TEXT:
                raise InvalidDocument("text limit")
            if section:
                parts.append(section)
        return bounded('\n\n'.join(parts))

def extract(data, kind):
    if not 0 < len(data) <= MAX_BYTES:
        raise InvalidDocument("file size")
    pages = None
    if kind == 'txt':
        text = extract_txt(data)
    elif kind == 'pdf':
        text, pages = extract_pdf(data)
    elif kind == 'docx':
        text = extract_docx(data)
    else:
        raise InvalidDocument("unsupported format")
    # complete refers only to the supported text-extraction pass, not visual/OCR completeness.
    return {'text': text, 'pages': pages, 'method': 'local-'+kind+'-v1', 'complete': True}

def main():
    try:
        import resource
        resource.setrlimit(resource.RLIMIT_AS, (512*1024*1024,512*1024*1024))
        resource.setrlimit(resource.RLIMIT_CPU, (15,15))
        if len(sys.argv) != 2:
            raise InvalidDocument("arguments")
        data = sys.stdin.buffer.read(MAX_BYTES+1)
        result = extract(data, sys.argv[1])
        print(json.dumps(result, ensure_ascii=False))
    except ImportError:
        print('{"error":"dependency_unavailable"}')
        return 2
    except Exception:
        # Never emit file text, parser traceback, path, or password in diagnostic output.
        print('{"error":"invalid_input"}')
        return 1
    return 0

if __name__ == '__main__':
    sys.exit(main())
