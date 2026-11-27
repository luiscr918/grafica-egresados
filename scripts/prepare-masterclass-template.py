"""Deriva una plantilla sin participantes conservando las partes y estilos originales."""
from pathlib import Path
import re
import zipfile

ROOT = Path(__file__).resolve().parents[1]
source = ROOT / 'Datos_vehiculo.xlsx'
target = ROOT / 'public/masterclass/datos-template.xlsx'
target.parent.mkdir(parents=True, exist_ok=True)
with zipfile.ZipFile(source) as original, zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED) as output:
    sheet = original.read('xl/worksheets/sheet1.xml').decode('utf-8')
    rows = re.findall(r'<row\b[^>]*>.*?</row>', sheet)
    # Dos filas de estilo: organizadora y resto. Ningún dato histórico.
    empty_rows = [re.sub(r'(<c\b[^>]*?) t="s"', r'\1', row) for row in rows[1:3]]
    empty_rows = [re.sub(r'<v>.*?</v>', '', row) for row in empty_rows]
    sheet = re.sub(r'<sheetData>.*?</sheetData>', lambda _: '<sheetData>' + rows[0] + ''.join(empty_rows) + '</sheetData>', sheet)
    sheet = re.sub(r'<hyperlinks>.*?</hyperlinks>', '', sheet)
    sheet = sheet.replace('ref="A1:M10"', 'ref="A1:M3"')
    strings = original.read('xl/sharedStrings.xml').decode('utf-8')
    entries = re.findall(r'<si>.*?</si>', strings)
    strings = re.sub(r'<sst\b[^>]*>.*?</sst>', lambda _: '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="13" uniqueCount="13">' + ''.join(entries[:13]) + '</sst>', strings)
    for entry in original.infolist():
        data = original.read(entry.filename)
        if entry.filename == 'xl/worksheets/sheet1.xml':
            data = sheet.encode('utf-8')
        elif entry.filename == 'xl/sharedStrings.xml':
            data = strings.encode('utf-8')
        elif entry.filename == 'xl/worksheets/_rels/sheet1.xml.rels':
            data = re.sub(r'<Relationship\b[^>]*Type="[^"]*/hyperlink"[^>]*/>', '', data.decode('utf-8')).encode('utf-8')
        output.writestr(entry, data)
print(f'Plantilla preparada: {target}')
