// Genera documentos de comprobación a partir de los tres originales, sin modificarlos.
import { readFile, writeFile, stat } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { importClassExcel, generateClassExcel } from '../src/tools/general/informe-clases/lib/excel.js'
import { generateClassPdf } from '../src/tools/general/informe-clases/lib/pdf.js'
import { durationText, newClass, totalMinutes } from '../src/tools/general/informe-clases/lib/model.js'

const out = process.argv[2]
if (!out || !(await stat(out)).isDirectory()) throw new Error('Indica un directorio de salida existente.')
const template = await readFile('public/informe-clases/plantilla.xlsx')
const logo = await readFile('public/informe-clases/logo.jpeg')
for (const month of ['agosto', 'septiembre', 'noviembre', '17-clases']) {
  const { report } = await importClassExcel(await readFile(`borrar despusito/hoja_${month === '17-clases' ? 'noviembre' : month}.xlsx`))
  if (month === '17-clases') report.classes = Array.from({ length: 17 }, (_, i) => ({ ...report.classes[i % 3], id: newClass().id }))
  await writeFile(join(out, `clases-${month}.xlsx`), await generateClassExcel(template, report))
  await writeFile(join(out, `clases-${month}.pdf`), generateClassPdf(report, logo))
  console.log(month, report.classes.length, durationText(totalMinutes(report)), resolve(out))
}
