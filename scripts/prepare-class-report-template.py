"""Conserva diseño y logo del original, sin datos personales ni evidencias históricas."""
from pathlib import Path
import re
import zipfile
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
source = ROOT / 'borrar despusito/hoja_septiembre.xlsx'
target = ROOT / 'public/informe-clases/plantilla.xlsx'
target.parent.mkdir(parents=True, exist_ok=True)
ns = {'s': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
with zipfile.ZipFile(source) as original:
    logo = original.read('xl/media/image1.jpeg')
    strings = [''.join(e.itertext()) for e in ET.fromstring(original.read('xl/sharedStrings.xml')).findall('s:si', ns)]
    sheet = original.read('xl/worksheets/sheet1.xml').decode('utf-8')
    def clear_cell(match):
        cell = match.group(0)
        address = re.search(r'r="([A-Z]+)(\d+)"', cell)
        col, row = address[1], int(address[2])
        keep = (row <= 20 and not (col == 'C' and 14 <= row <= 18)) or (row in (37, 42, 47, 52) and col == 'B') or (row >= 57 and col == 'A')
        style = re.search(r'\bs="(\d+)"', cell)
        opening = f'<c r="{col}{row}"' + (f' s="{style[1]}"' if style else '')
        value = re.search(r'<v>(.*?)</v>', cell)
        if keep and value:
            text = strings[int(value[1])] if 't="s"' in cell else value[1]
            text = text.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')
            return opening + f' t="inlineStr"><is><t>{text}</t></is></c>'
        return opening + '/>'
    sheet = re.sub(r'<c\b[^>]*?(?:/>|>.*?</c>)', clear_cell, sheet)
    sheet = re.sub(r'<hyperlinks>.*?</hyperlinks>', '', sheet)
    with zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED) as output:
        for entry in original.infolist():
            data = original.read(entry.filename)
            if entry.filename == 'xl/worksheets/sheet1.xml':
                data = sheet.encode()
            elif entry.filename == 'xl/sharedStrings.xml':
                data = b'<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="0" uniqueCount="0"/>'
            elif entry.filename == 'xl/worksheets/_rels/sheet1.xml.rels':
                data = re.sub(r'<Relationship\b[^>]*Type="[^"]*/hyperlink"[^>]*/>', '', data.decode()).encode()
            elif entry.filename == 'xl/workbook.xml':
                data = re.sub(r'<mc:AlternateContent>.*?</mc:AlternateContent>', '', data.decode()).encode()
            if entry.filename.startswith('docProps/'):
                continue
            output.writestr(entry, data)
        # Evitar referencias a propiedades retiradas.
    with zipfile.ZipFile(target) as prepared:
        parts = {name: prepared.read(name) for name in prepared.namelist()}
    for name in ('[Content_Types].xml', '_rels/.rels'):
        parts[name] = re.sub(rb'<(?:Override|Relationship)\b[^>]*(?:docProps/|extended-properties|core-properties)[^>]*/>', b'', parts[name])
    with zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED) as output:
        for name, data in parts.items():
            output.writestr(name, data)
    (target.parent / 'logo.jpeg').write_bytes(logo)
print(f'Plantilla y logo preparados: {target.parent}')
