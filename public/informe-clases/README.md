# Diseño institucional de informe de clases

- `plantilla.xlsx`: diseño original de la hoja financiera y tres bloques de evidencia, con celdas variables vacías y sin datos personales, vínculos ni propiedades documentales del autor.
- `logo.jpeg`: imagen institucional extraída del mismo archivo, usada en el PDF.

Preparación reproducible desde el original del usuario: `python scripts/prepare-class-report-template.py`. No modifica originales. Los recursos públicos permiten usar la herramienta aunque se retire la carpeta temporal de ejemplos.

El generador modifica solamente celdas, fórmulas, formatos de duración, combinaciones, área de impresión, saltos, enlaces y repeticiones del dibujo según las clases. Conserva el logo, tema y estilos del modelo. La configuración A4 se declara sin enlazar el binario de la impresora original para evitar heredar sus preferencias de papel.
