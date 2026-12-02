import { Award, BarChart3, BriefcaseBusiness, Building2, ClipboardList, GraduationCap, Landmark, Mail } from 'lucide-react'
import { lazy } from 'react'

export const areas = [
  {
    id: 'general',
    nombre: 'General',
    descripcion: 'Registro, seguimiento y preparación de informes institucionales.',
    icono: ClipboardList,
    herramientas: [
      {
        id: 'informe-actividades',
        nombre: 'Bitácora e informe mensual de actividades',
        descripcion: 'Registra actividades semanales, importa Trello y genera informes consolidados en Word.',
        icono: ClipboardList,
        componente: lazy(() => import('../tools/general/informe-actividades/InformeActividades.jsx')),
      },
      {
        id: 'preparador-correos',
        nombre: 'Preparador de correos con adjuntos',
        descripcion: 'Importa correos desde Excel, asigna certificados PDF y prepara borradores en Outlook para revisar y firmar.',
        icono: Mail,
        componente: lazy(() => import('../tools/general/preparador-correos/PreparadorCorreos.jsx')),
      },
      {
        id: 'informe-clases',
        nombre: 'Informe de clases y hoja financiera',
        descripcion: 'Guarda informes de clases en Firebase y genera Excel y PDF institucionales con tiempos reales y evidencias enlazadas.',
        icono: ClipboardList,
        componente: lazy(() => import('../tools/general/informe-clases/InformeClases.jsx')),
      },
    ],
  },
  {
    id: 'usegbe',
    nombre: 'USEGBE',
    descripcion: 'Seguimiento a egresados, bienestar y oportunidades laborales.',
    icono: GraduationCap,
    herramientas: [
      {
        id: 'graficos-egresados',
        nombre: 'Gráficos de seguimiento a egresados',
        descripcion: 'Carga respuestas Excel y genera gráficos institucionales por pregunta y carrera.',
        icono: BarChart3,
        componente: lazy(() => import('../tools/usegbe/graficos-egresados/GraficosEgresados.jsx')),
      },
      {
        id: 'graficos-graduados',
        nombre: 'Gráficos de encuestas a graduados',
        descripcion: 'Consolida las respuestas de todas las carreras y genera gráficos y análisis para el informe de graduados.',
        icono: BarChart3,
        componente: lazy(() => import('../tools/usegbe/graficos-graduados/GraficosGraduados.jsx')),
      },
      {
        id: 'solicitud-marketing-bolsa-empleo',
        nombre: 'Solicitud de marketing – Bolsa de empleo',
        descripcion: 'Convierte el correo de una vacante en un requerimiento editable y un documento Word.',
        icono: BriefcaseBusiness,
        componente: lazy(() => import('../tools/usegbe/solicitud-marketing/SolicitudMarketing.jsx')),
      },
      {
        id: 'masterclass',
        nombre: 'Masterclass · Excel para certificados',
        descripcion: 'Cruza Forms y Teams, revisa quién aplica y prepara el Excel exacto para software, con respaldo opcional de toda la evaluación.',
        icono: Award,
        componente: lazy(() => import('../tools/usegbe/masterclass/Masterclass.jsx')),
      },
    ],
  },
  {
    id: 'uri',
    nombre: 'URI',
    descripcion: 'Herramientas para relaciones institucionales y vinculación.',
    icono: Building2,
    herramientas: [
      {
        id: 'generador-certificados',
        nombre: 'Certificados de clases magistrales',
        descripcion: 'Cruza Forms y Teams, revisa la asistencia y genera certificados e informes de los eventos con convenios.',
        icono: Award,
        componente: lazy(() => import('../tools/uri/generador-certificados/GeneradorCertificados.jsx')),
      },
    ],
  },
  {
    id: 'ufc',
    nombre: 'UFC',
    descripcion: 'Herramientas para formación continua y gestión académica.',
    icono: Landmark,
    herramientas: [],
  },
]

export function findArea(id) {
  return areas.find((area) => area.id === id)
}

export function findTool(areaId, toolId) {
  return findArea(areaId)?.herramientas.find((tool) => tool.id === toolId)
}
