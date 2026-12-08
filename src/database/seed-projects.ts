// Extra seed projects, to exercise search, filters and pagination in local
// environments. Plain data: `Seed.extraProjectsFactory` turns it into entities.
// Keep it deterministic: no random values and no current dates.
import { ProjectType } from '../project/project.entity';

export type SeedUserKey =
  | 'rizzoJuan'
  | 'villaCamila'
  | 'sanchezMarcos'
  | 'fanaroJose'
  | 'beniaSol'
  | 'musoSebastian'
  | 'chiavoniMarcela'
  | 'martinezRosa'
  | 'bernalPablo'
  | 'scaniaNicola'
  | 'albaJuan'
  | 'federEdgardo'
  | 'denarisSilvia'
  | 'obregonMario'
  | 'troiloAlessandro'
  | 'dellepianeJuan'
  | 'lizcovichHernan'
  | 'alcazarPablo'
  | 'inmhofCamila';

export type SeedDepartmentKey =
  | 'utnFrroBasicas'
  | 'utnFrroIsi'
  | 'utnFrroIc'
  | 'utnFrroIq'
  | 'utnFrroElectrica'
  | 'utnFrroIm'
  | 'utnFrroCaimi'
  | 'utnFrroCidta'
  | 'utnFrroOes'
  | 'utnFrroCedite'
  | 'utnFrroGese'
  | 'utnFrroGeneral'
  | 'unrFceiaBasicas'
  | 'unrFceiaElectrica'
  | 'unrFceiaIe'
  | 'unrFceiaIm'
  | 'unrFceiaGeneral';

export type SeedInterestKey =
  | 'backendDev'
  | 'frontendDev'
  | 'mobileDev'
  | 'dataScience'
  | 'itSecurity'
  | 'arduino'
  | 'businessIntelligence'
  | 'cryptoCurrency'
  | 'edTech'
  | 'processEngineering'
  | 'environment'
  | 'sustainableDevelopment'
  | 'foodTech'
  | 'energy'
  | 'orgTech'
  | 'infoSystems'
  | 'biotech'
  | 'contingencies'
  | 'optimization';

export interface SeedExtraProject {
  name: string;
  type: ProjectType;
  creationDate: string;
  endDate?: string;
  departments: SeedDepartmentKey[];
  interests: SeedInterestKey[];
  leader: SeedUserKey;
  // Accepted members, leader included. The others are taken from `memberPool`
  // starting at `offset`, skipping the leader.
  size: number;
  offset: number;
  // Users with a pending enrollment request
  requests?: SeedUserKey[];
  // Users with a pending invitation, sent by the leader
  invitations?: SeedUserKey[];
  // Users that marked the project as favorite
  favoritedBy?: SeedUserKey[];
  description: string | null;
}

// Every user that can be a member, in a fixed order
export const memberPool: SeedUserKey[] = [
  'rizzoJuan',
  'villaCamila',
  'sanchezMarcos',
  'fanaroJose',
  'beniaSol',
  'musoSebastian',
  'chiavoniMarcela',
  'martinezRosa',
  'bernalPablo',
  'scaniaNicola',
  'albaJuan',
  'federEdgardo',
  'denarisSilvia',
  'obregonMario',
  'troiloAlessandro',
  'dellepianeJuan',
  'lizcovichHernan',
  'alcazarPablo',
  'inmhofCamila',
];

const short = (text: string) => `<p>${text}</p>`;

const rich = (text: string, items: string[], linkText: string, url: string) => `
  <p><strong>${text}</strong></p>
  <ul>
    ${items.map((item) => `<li>${item}</li>`).join('\n    ')}
  </ul>
  <p>Más información en <a href="${url}">${linkText}</a>.</p>
`;

const long = (text: string, variant: 0 | 1 | 2) => {
  const closing = [
    'El equipo trabaja con reuniones quincenales, un repositorio compartido y informes de avance cada cuatrimestre. Los resultados se presentan en congresos nacionales y se publican en acceso abierto.',
    'La metodología combina una revisión de la bibliografía, el desarrollo de prototipos y la validación con datos reales aportados por organizaciones de la región. Se buscan estudiantes con ganas de aprender y comprometerse con el proyecto.',
    'Durante el primer año se arma la base teórica y se relevan los antecedentes. Después se construyen los casos de estudio, se comparan alternativas y se documentan las conclusiones para que otros grupos puedan reutilizarlas.',
  ][variant];
  return `<p>${text}</p><p>${closing}</p><p>Los interesados pueden sumarse como colaboradores, becarios o tesistas, y no se requiere experiencia previa en investigación.</p>`;
};

const F = ProjectType.Formal;
const I = ProjectType.Informal;

export const extraProjects: SeedExtraProject[] = [
  {
    name: 'Inteligencia artificial para la detección temprana de enfermedades en imágenes médicas',
    type: F,
    creationDate: '2022-03-01',
    departments: ['utnFrroIsi', 'utnFrroBasicas'],
    interests: ['dataScience', 'optimization'],
    leader: 'rizzoJuan',
    size: 6,
    offset: 3,
    requests: ['villaCamila'],
    favoritedBy: ['rizzoJuan', 'villaCamila'],
    description: long(
      'Proyecto formal que aplica <strong>inteligencia artificial</strong> al análisis de radiografías y tomografías para ayudar a detectar enfermedades de forma temprana. Es un trabajo conjunto con hospitales de la ciudad, pensado para mejorar la <strong>salud</strong> de la población.',
      0,
    ),
  },
  {
    name: 'Inteligencia artificial aplicada al mantenimiento predictivo de motores eléctricos',
    type: F,
    creationDate: '2021-08-10',
    departments: ['utnFrroElectrica', 'utnFrroIsi'],
    interests: ['dataScience', 'energy'],
    leader: 'bernalPablo',
    size: 4,
    offset: 10,
    invitations: ['rizzoJuan'],
    description: short(
      'Modelos de <em>aprendizaje automático</em> que anticipan fallas en motores eléctricos a partir de vibraciones y consumo de energía.',
    ),
  },
  {
    name: 'Inteligencia artificial y educación: tutores virtuales para materias de ciencias básicas',
    type: I,
    creationDate: '2023-04-17',
    departments: ['utnFrroBasicas', 'utnFrroIsi'],
    interests: ['edTech', 'dataScience'],
    leader: 'villaCamila',
    size: 3,
    offset: 6,
    favoritedBy: ['villaCamila'],
    description: rich(
      'Un asistente que responde dudas de álgebra y física',
      [
        'Explicaciones paso a paso',
        'Ejercicios adaptados al nivel de cada estudiante',
        'Registro de dudas frecuentes para los docentes',
      ],
      'la wiki del proyecto',
      'https://example.com/tutores-virtuales',
    ),
  },
  {
    name: 'Reconocimiento de patrones con inteligencia artificial en señales biomédicas',
    type: F,
    creationDate: '2019-05-06',
    endDate: '2022-12-31',
    departments: ['unrFceiaIe', 'unrFceiaBasicas'],
    interests: ['dataScience', 'optimization'],
    leader: 'alcazarPablo',
    size: 2,
    offset: 0,
    description: short(
      'Clasificación de electrocardiogramas y electroencefalogramas para apoyar el diagnóstico en <strong>salud</strong> cardiovascular.',
    ),
  },
  {
    name: 'Chatbot de atención al ingresante con inteligencia artificial',
    type: I,
    creationDate: '2024-02-12',
    departments: ['utnFrroIsi'],
    interests: ['backendDev', 'edTech'],
    leader: 'sanchezMarcos',
    size: 5,
    offset: 1,
    requests: ['rizzoJuan'],
    description: short(
      'Un chatbot que contesta consultas de ingresantes sobre inscripciones, horarios y trámites.',
    ),
  },
  {
    name: 'Inteligencia artificial para la clasificación de residuos en plantas de reciclado',
    type: F,
    creationDate: '2023-09-01',
    departments: ['utnFrroIc', 'utnFrroIsi', 'utnFrroGeneral'],
    interests: ['environment', 'dataScience', 'sustainableDevelopment'],
    leader: 'federEdgardo',
    size: 7,
    offset: 8,
    description: long(
      'Un sistema de visión por computadora separa plásticos, vidrio y cartón en una cinta transportadora usando <strong>inteligencia artificial</strong>. El objetivo es aumentar la tasa de reciclado y reducir el impacto ambiental de los residuos urbanos.',
      1,
    ),
  },
  {
    name: 'Energía solar fotovoltaica en edificios universitarios',
    type: F,
    creationDate: '2020-06-01',
    departments: ['utnFrroOes', 'utnFrroElectrica'],
    interests: ['energy', 'sustainableDevelopment'],
    leader: 'bernalPablo',
    size: 8,
    offset: 0,
    favoritedBy: ['rizzoJuan'],
    description: rich(
      'Estudio de factibilidad para instalar paneles solares en los edificios de la facultad',
      [
        'Relevamiento del consumo de <strong>energía</strong> por edificio',
        'Simulación de la generación según orientación y sombras',
        'Análisis del costo y del retorno de la inversión',
      ],
      'el informe técnico',
      'https://example.com/energia-solar',
    ),
  },
  {
    name: 'Eficiencia energética en procesos de la industria alimentaria',
    type: F,
    creationDate: '2018-03-12',
    endDate: '2021-03-31',
    departments: ['utnFrroCidta', 'utnFrroIq'],
    interests: ['energy', 'foodTech', 'processEngineering'],
    leader: 'chiavoniMarcela',
    size: 3,
    offset: 12,
    description: short(
      'Auditorías de <strong>energía</strong> en frigoríficos y molinos de la región para proponer mejoras de bajo costo.',
    ),
  },
  {
    name: 'Almacenamiento de energía con baterías de segunda vida',
    type: I,
    creationDate: '2022-10-03',
    departments: ['unrFceiaElectrica'],
    interests: ['energy', 'environment'],
    leader: 'alcazarPablo',
    size: 4,
    offset: 5,
    invitations: ['villaCamila'],
    description: short(
      'Se reutilizan baterías de vehículos eléctricos para almacenar energía en viviendas.',
    ),
  },
  {
    name: 'Microrredes eléctricas con energías renovables para zonas rurales',
    type: F,
    creationDate: '2017-04-03',
    endDate: '2020-11-30',
    departments: ['utnFrroElectrica', 'utnFrroOes', 'unrFceiaElectrica'],
    interests: ['energy', 'sustainableDevelopment', 'optimization'],
    leader: 'inmhofCamila',
    size: 5,
    offset: 9,
    description: long(
      'Diseño de microrredes que combinan solares, eólicas y baterías para abastecer de <strong>energía</strong> a escuelas y productores rurales aislados de la red.',
      2,
    ),
  },
  {
    name: 'Aerogeneradores de baja potencia: diseño y ensayo de palas',
    type: F,
    creationDate: '2021-02-15',
    departments: ['utnFrroIm', 'utnFrroGese'],
    interests: ['energy', 'optimization'],
    leader: 'obregonMario',
    size: 3,
    offset: 2,
    description: short(
      'Optimización aerodinámica de palas para vientos moderados, con ensayos en un túnel de viento propio.',
    ),
  },
  {
    name: 'Hidrógeno verde como vector de energía: viabilidad regional',
    type: I,
    creationDate: '2024-06-24',
    departments: ['utnFrroIq', 'utnFrroGese'],
    interests: ['energy', 'processEngineering', 'environment'],
    leader: 'beniaSol',
    size: 2,
    offset: 14,
    requests: ['villaCamila', 'rizzoJuan'],
    description: rich(
      'Un estudio abierto sobre producción y uso de hidrógeno',
      [
        'Costos de electrólisis con energía renovable',
        'Almacenamiento y transporte',
        'Normativa vigente en Argentina',
      ],
      'el documento de trabajo',
      'https://example.com/hidrogeno-verde',
    ),
  },
  {
    name: 'Plataforma de telemedicina para centros de salud barriales',
    type: F,
    creationDate: '2020-09-14',
    departments: ['utnFrroIsi', 'utnFrroGeneral'],
    interests: ['backendDev', 'frontendDev', 'mobileDev'],
    leader: 'sanchezMarcos',
    size: 9,
    offset: 4,
    favoritedBy: ['villaCamila'],
    description: long(
      'Desarrollo de una plataforma de videoconsultas y seguimiento de pacientes para los centros de <strong>salud</strong> de la ciudad. Incluye historia clínica resumida, turnos y recordatorios por mensaje.',
      0,
    ),
  },
  {
    name: 'Aplicación móvil para el seguimiento de la salud mental de estudiantes',
    type: I,
    creationDate: '2023-03-20',
    departments: ['utnFrroIsi'],
    interests: ['mobileDev', 'edTech'],
    leader: 'rizzoJuan',
    size: 3,
    offset: 7,
    description: short(
      'Una aplicación que ofrece cuestionarios breves y recursos de <strong>salud</strong> mental, con derivación a la oficina de bienestar estudiantil.',
    ),
  },
  {
    name: 'Biomateriales para regeneración ósea: ensayos in vitro',
    type: F,
    creationDate: '2016-05-02',
    endDate: '2019-12-31',
    departments: ['unrFceiaBasicas', 'utnFrroIq'],
    interests: ['biotech'],
    leader: 'lizcovichHernan',
    size: 4,
    offset: 3,
    description: short(
      'Se estudian andamios de quitosano y fosfato de calcio para la regeneración de tejido óseo.',
    ),
  },
  {
    name: 'Detección de contaminantes emergentes en agua potable',
    type: F,
    creationDate: '2019-08-19',
    departments: ['utnFrroIq', 'utnFrroCaimi'],
    interests: ['environment', 'contingencies'],
    leader: 'federEdgardo',
    size: 5,
    offset: 11,
    description: long(
      'Monitoreo de fármacos y plaguicidas en las fuentes de agua de la región, con impacto directo en la <strong>salud</strong> pública y en el ambiente.',
      1,
    ),
  },
  {
    name: 'Tratamiento de efluentes industriales con humedales construidos',
    type: I,
    creationDate: '2021-11-08',
    departments: ['utnFrroIc', 'utnFrroIq'],
    interests: ['environment', 'sustainableDevelopment', 'processEngineering'],
    leader: 'troiloAlessandro',
    size: 2,
    offset: 15,
    description: short(
      'Prototipo de humedal para depurar efluentes de pequeñas industrias de la zona.',
    ),
  },
  {
    name: 'Huella de carbono de la universidad: medición y plan de reducción',
    type: I,
    creationDate: '2025-03-10',
    departments: ['utnFrroGeneral', 'unrFceiaGeneral'],
    interests: ['environment', 'sustainableDevelopment', 'dataScience'],
    leader: 'villaCamila',
    size: 6,
    offset: 0,
    requests: ['martinezRosa'],
    favoritedBy: ['rizzoJuan', 'villaCamila'],
    description: rich(
      'Inventario de emisiones de la facultad',
      [
        'Consumo de <strong>energía</strong> y agua',
        'Traslados de estudiantes y docentes',
        'Gestión de residuos',
      ],
      'el tablero de resultados',
      'https://example.com/huella-de-carbono',
    ),
  },
  {
    name: 'Gestión de residuos electrónicos en el ámbito universitario',
    type: F,
    creationDate: '2018-09-03',
    endDate: '2021-09-03',
    departments: ['utnFrroGeneral', 'utnFrroIsi'],
    interests: ['environment', 'orgTech'],
    leader: 'martinezRosa',
    size: 3,
    offset: 1,
    description: short(
      'Circuito de recolección, reparación y reciclado de equipos informáticos en desuso.',
    ),
  },
  {
    name: 'Modelado del escurrimiento urbano y prevención de inundaciones',
    type: F,
    creationDate: '2022-02-07',
    departments: ['utnFrroIc', 'utnFrroCaimi'],
    interests: ['contingencies', 'optimization', 'environment'],
    leader: 'obregonMario',
    size: 6,
    offset: 13,
    description: long(
      'Simulación hidráulica de las cuencas urbanas de Rosario para anticipar anegamientos y diseñar obras de drenaje. Se utilizan datos de lluvias y de sensores de nivel de <strong>agua</strong> instalados en la ciudad.',
      2,
    ),
  },
  {
    name: 'Optimización de rutas de recolección de residuos con algoritmos genéticos',
    type: I,
    creationDate: '2020-04-27',
    departments: ['utnFrroIsi', 'utnFrroCaimi'],
    interests: ['optimization', 'dataScience'],
    leader: 'dellepianeJuan',
    size: 2,
    offset: 6,
    description: short(
      'Se comparan heurísticas para reducir los kilómetros recorridos por los camiones recolectores.',
    ),
  },
  {
    name: 'Ciberseguridad en dispositivos de Internet de las Cosas para hogares',
    type: F,
    creationDate: '2021-05-24',
    departments: ['utnFrroIsi'],
    interests: ['itSecurity', 'arduino'],
    leader: 'villaCamila',
    size: 4,
    offset: 9,
    invitations: ['rizzoJuan'],
    description: short(
      'Análisis de vulnerabilidades en cámaras, enchufes y cerraduras inteligentes de uso doméstico.',
    ),
  },
  {
    name: 'Cifrado liviano para microcontroladores de bajo consumo',
    type: I,
    creationDate: '2019-10-14',
    endDate: '2023-06-30',
    departments: ['utnFrroIsi', 'unrFceiaIe'],
    interests: ['itSecurity', 'arduino', 'energy'],
    leader: 'rizzoJuan',
    size: 2,
    offset: 5,
    favoritedBy: ['rizzoJuan'],
    description: short(
      'Implementaciones de AES y ChaCha20 para AVR y ARM Cortex-M, con medición del consumo de energía.',
    ),
  },
  {
    name: 'Blockchain para la certificación de títulos y analíticos',
    type: I,
    creationDate: '2018-07-02',
    endDate: '2020-07-02',
    departments: ['utnFrroIsi'],
    interests: ['cryptoCurrency', 'backendDev', 'itSecurity'],
    leader: 'sanchezMarcos',
    size: 3,
    offset: 10,
    description: short(
      'Registro inmutable de títulos para que cualquier organización pueda verificarlos en segundos.',
    ),
  },
  {
    name: 'Tablero de inteligencia de negocios para la gestión académica',
    type: F,
    creationDate: '2022-08-29',
    departments: ['utnFrroIsi', 'utnFrroGeneral'],
    interests: ['businessIntelligence', 'dataScience', 'orgTech'],
    leader: 'denarisSilvia',
    size: 5,
    offset: 2,
    favoritedBy: ['villaCamila'],
    description: rich(
      'Indicadores de desempeño académico en tiempo real',
      [
        'Deserción y retención por cohorte',
        'Duración real de las carreras',
        'Tasa de aprobación por materia',
      ],
      'el prototipo del tablero',
      'https://example.com/tablero-academico',
    ),
  },
  {
    name: 'Análisis de datos de deserción estudiantil en carreras de ingeniería',
    type: F,
    creationDate: '2017-03-06',
    endDate: '2020-03-06',
    departments: ['utnFrroBasicas', 'utnFrroIsi'],
    interests: ['edTech', 'dataScience'],
    leader: 'fanaroJose',
    size: 4,
    offset: 12,
    description: long(
      'Identificación de los factores que influyen en el abandono durante el primer año, a partir de datos académicos y encuestas a estudiantes.',
      0,
    ),
  },
  {
    name: 'Realidad aumentada para la enseñanza de circuitos eléctricos',
    type: I,
    creationDate: '2023-07-31',
    departments: ['utnFrroElectrica', 'utnFrroCedite'],
    interests: ['edTech', 'mobileDev', 'frontendDev'],
    leader: 'albaJuan',
    size: 3,
    offset: 4,
    requests: ['rizzoJuan'],
    description: short(
      'Una aplicación móvil superpone el esquema y las corrientes sobre la plaqueta real del laboratorio.',
    ),
  },
  {
    name: 'Laboratorio remoto de física para cursos virtuales',
    type: F,
    creationDate: '2020-05-18',
    departments: ['utnFrroBasicas', 'utnFrroCedite'],
    interests: ['edTech', 'arduino'],
    leader: 'fanaroJose',
    size: 7,
    offset: 7,
    description: long(
      'Experimentos de física que se controlan desde el navegador y transmiten datos y video en vivo, para que los estudiantes los realicen sin ir al laboratorio.',
      1,
    ),
  },
  {
    name: 'Accesibilidad web en los sitios institucionales',
    type: I,
    creationDate: '2024-09-09',
    departments: ['utnFrroIsi', 'utnFrroCedite'],
    interests: ['frontendDev', 'edTech'],
    leader: 'dellepianeJuan',
    size: 3,
    offset: 0,
    description: short(
      'Auditoría de accesibilidad con las pautas WCAG y propuestas de corrección para los portales de la universidad.',
    ),
  },
  {
    name: 'Gamificación en la enseñanza de la programación',
    type: I,
    creationDate: '2021-03-15',
    departments: ['utnFrroIsi'],
    interests: ['edTech', 'frontendDev'],
    leader: 'denarisSilvia',
    size: 1,
    offset: 0,
    description: short(
      'Retos, puntos e insignias para motivar a quienes cursan Algoritmos y estructuras de datos.',
    ),
  },
  {
    name: 'Optimización de la fermentación en la producción de cerveza artesanal',
    type: F,
    creationDate: '2019-06-10',
    departments: ['utnFrroCidta', 'utnFrroIq'],
    interests: ['foodTech', 'biotech', 'optimization'],
    leader: 'martinezRosa',
    size: 4,
    offset: 14,
    description: short(
      'Control de temperatura y levaduras para lograr cervezas más estables y reproducibles.',
    ),
  },
  {
    name: 'Valorización de residuos de la industria del arroz',
    type: F,
    creationDate: '2016-08-22',
    endDate: '2019-08-22',
    departments: ['utnFrroCidta', 'utnFrroCaimi'],
    interests: ['foodTech', 'sustainableDevelopment', 'processEngineering'],
    leader: 'chiavoniMarcela',
    size: 2,
    offset: 8,
    description: short(
      'Aprovechamiento de la cáscara y el salvado del arroz para obtener energía y suplementos alimentarios.',
    ),
  },
  {
    name: 'Alimentos funcionales con probióticos para la tercera edad',
    type: F,
    creationDate: '2022-05-23',
    departments: ['utnFrroCidta', 'unrFceiaBasicas'],
    interests: ['foodTech', 'biotech'],
    leader: 'lizcovichHernan',
    size: 3,
    offset: 15,
    description: long(
      'Desarrollo de yogures y bebidas con probióticos adaptados a las necesidades nutricionales de adultos mayores, con evaluación sensorial y de <strong>salud</strong> intestinal.',
      2,
    ),
  },
  {
    name: 'Trazabilidad de la cadena de valor de la miel',
    type: I,
    creationDate: '2023-01-30',
    departments: ['utnFrroCidta', 'utnFrroIsi'],
    interests: ['foodTech', 'infoSystems', 'cryptoCurrency'],
    leader: 'albaJuan',
    size: 4,
    offset: 1,
    description: short(
      'Registro del recorrido de la miel desde la colmena hasta el frasco con códigos QR.',
    ),
  },
  {
    name: 'Simulación de procesos de destilación con software libre',
    type: I,
    creationDate: '2018-04-16',
    endDate: '2020-04-16',
    departments: ['utnFrroCaimi', 'utnFrroIq'],
    interests: ['processEngineering', 'optimization'],
    leader: 'scaniaNicola',
    size: 2,
    offset: 3,
    description: short(
      'Se compara el software libre con simuladores comerciales en columnas de destilación.',
    ),
  },
  {
    name: 'Biorrefinerías a partir de residuos agroindustriales',
    type: F,
    creationDate: '2021-06-07',
    departments: ['utnFrroCaimi', 'utnFrroCidta', 'utnFrroIq'],
    interests: ['biotech', 'processEngineering', 'sustainableDevelopment'],
    leader: 'scaniaNicola',
    size: 5,
    offset: 6,
    favoritedBy: ['rizzoJuan'],
    description: rich(
      'Procesos para transformar residuos del agro en productos de valor',
      [
        'Biocombustibles de segunda generación',
        'Bioplásticos',
        'Fertilizantes orgánicos',
      ],
      'el resumen del proyecto',
      'https://example.com/biorrefinerias',
    ),
  },
  {
    name: 'Seguridad estructural de puentes: monitoreo con sensores inalámbricos',
    type: F,
    creationDate: '2019-11-11',
    departments: ['utnFrroIc', 'utnFrroElectrica'],
    interests: ['contingencies', 'arduino', 'dataScience'],
    leader: 'obregonMario',
    size: 4,
    offset: 16,
    description: short(
      'Sensores de deformación y vibración envían datos para anticipar problemas estructurales.',
    ),
  },
  {
    name: 'Hormigones sustentables con agregados reciclados',
    type: F,
    creationDate: '2017-09-04',
    endDate: '2021-09-04',
    departments: ['utnFrroIc', 'utnFrroGeneral'],
    interests: ['sustainableDevelopment', 'environment'],
    leader: 'troiloAlessandro',
    size: 3,
    offset: 9,
    description: long(
      'Ensayos de resistencia y durabilidad de hormigones elaborados con residuos de demolición, para reducir el consumo de recursos naturales en la construcción.',
      0,
    ),
  },
  {
    name: 'Robótica móvil para inspección de tuberías',
    type: I,
    creationDate: '2022-12-05',
    departments: ['utnFrroIm', 'utnFrroElectrica'],
    interests: ['arduino', 'optimization'],
    leader: 'musoSebastian',
    size: 5,
    offset: 10,
    description: short(
      'Un robot orugado recorre cañerías industriales con cámara y sensores de espesor.',
    ),
  },
  {
    name: 'Impresión 3D de prótesis de bajo costo',
    type: F,
    creationDate: '2020-10-12',
    departments: ['utnFrroIm', 'utnFrroBasicas'],
    interests: ['biotech', 'arduino'],
    leader: 'musoSebastian',
    size: 6,
    offset: 2,
    requests: ['villaCamila'],
    description: long(
      'Diseño y fabricación de prótesis de mano para niños, con materiales accesibles y diseños abiertos. Un proyecto con fuerte impacto social y de <strong>salud</strong>.',
      1,
    ),
  },
  {
    name: 'Mecanizado de precisión: control de vibraciones en tornos',
    type: F,
    creationDate: '2015-03-02',
    endDate: '2018-03-02',
    departments: ['utnFrroIm'],
    interests: ['optimization'],
    leader: 'obregonMario',
    size: 2,
    offset: 4,
    description: short(
      'Técnicas de amortiguación para mejorar el acabado superficial en piezas torneadas.',
    ),
  },
  {
    name: 'Plataforma de voluntariado universitario',
    type: I,
    creationDate: '2024-04-08',
    departments: ['utnFrroGeneral', 'unrFceiaGeneral'],
    interests: ['frontendDev', 'backendDev', 'orgTech'],
    leader: 'rizzoJuan',
    size: 10,
    offset: 2,
    favoritedBy: ['rizzoJuan', 'villaCamila'],
    description: rich(
      'Un sitio para conectar estudiantes con organizaciones sociales',
      [
        'Publicación de propuestas de voluntariado',
        'Postulaciones y seguimiento',
        'Certificados de horas realizadas',
      ],
      'el repositorio del proyecto',
      'https://example.com/voluntariado',
    ),
  },
  {
    name: 'Transformación digital de pymes de la región',
    type: F,
    creationDate: '2021-09-20',
    departments: ['utnFrroIsi', 'utnFrroGeneral'],
    interests: ['orgTech', 'infoSystems', 'businessIntelligence'],
    leader: 'denarisSilvia',
    size: 7,
    offset: 5,
    description: long(
      'Acompañamiento a pequeñas y medianas empresas en la adopción de herramientas digitales: facturación, inventario y atención de clientes.',
      2,
    ),
  },
  {
    name: 'Sistema de información geográfica para el catastro municipal',
    type: F,
    creationDate: '2018-02-19',
    endDate: '2022-02-19',
    departments: ['utnFrroIc', 'utnFrroIsi'],
    interests: ['infoSystems', 'backendDev'],
    leader: 'dellepianeJuan',
    size: 3,
    offset: 11,
    description: short(
      'Mapas digitales de parcelas y servicios, con consultas abiertas para vecinos.',
    ),
  },
  {
    name: 'Ética y gobernanza de datos en las organizaciones',
    type: I,
    creationDate: '2025-05-12',
    departments: ['utnFrroGeneral'],
    interests: ['orgTech', 'itSecurity', 'dataScience'],
    leader: 'villaCamila',
    size: 2,
    offset: 12,
    invitations: ['sanchezMarcos'],
    description: null,
  },
  {
    name: 'Procesamiento del lenguaje natural para textos jurídicos en español',
    type: F,
    creationDate: '2023-08-07',
    departments: ['utnFrroIsi', 'unrFceiaGeneral'],
    interests: ['dataScience', 'backendDev'],
    leader: 'sanchezMarcos',
    size: 4,
    offset: 8,
    description: short(
      'Resumen y búsqueda semántica de sentencias, con <strong>inteligencia artificial</strong> entrenada en español rioplatense.',
    ),
  },
  {
    name: 'Visión por computadora para el conteo de personas en espacios públicos',
    type: I,
    creationDate: '2019-03-25',
    endDate: '2021-03-25',
    departments: ['unrFceiaIe', 'utnFrroIsi'],
    interests: ['dataScience', 'arduino'],
    leader: 'inmhofCamila',
    size: 2,
    offset: 13,
    description: short(
      'Conteo anónimo de personas con cámaras de bajo costo, para planificar mejor el uso de espacios.',
    ),
  },
  {
    name: 'Internet de las Cosas para el riego eficiente de cultivos',
    type: F,
    creationDate: '2022-09-26',
    departments: ['utnFrroIsi', 'utnFrroIq'],
    interests: ['arduino', 'sustainableDevelopment', 'environment'],
    leader: 'albaJuan',
    size: 8,
    offset: 6,
    requests: ['villaCamila'],
    description: long(
      'Sensores de humedad del suelo y estaciones meteorológicas controlan el riego para ahorrar <strong>agua</strong> y <strong>energía</strong> en cultivos de la región.',
      0,
    ),
  },
  {
    name: 'Domótica con software libre para viviendas sociales',
    type: I,
    creationDate: '2016-11-14',
    endDate: '2019-11-14',
    departments: ['utnFrroElectrica', 'unrFceiaIm'],
    interests: ['arduino', 'energy', 'sustainableDevelopment'],
    leader: 'bernalPablo',
    size: 3,
    offset: 15,
    description: short(
      'Control de luces y calefacción con placas de bajo costo para reducir el consumo de energía.',
    ),
  },
  {
    name: 'Mecánica de fluidos computacional en intercambiadores de calor',
    type: F,
    creationDate: '2024-03-04',
    departments: ['unrFceiaIm', 'unrFceiaBasicas'],
    interests: ['optimization', 'energy'],
    leader: 'obregonMario',
    size: 9,
    offset: 3,
    description: short(
      'Simulaciones numéricas para mejorar la transferencia de calor en equipos industriales.',
    ),
  },
  {
    name: 'Divulgación científica en redes sociales',
    type: I,
    creationDate: '2025-08-18',
    departments: ['utnFrroGeneral', 'unrFceiaGeneral', 'utnFrroBasicas'],
    interests: ['edTech', 'frontendDev'],
    leader: 'inmhofCamila',
    size: 3,
    offset: 14,
    description: rich(
      'Contar la investigación de la universidad a todo público',
      [
        'Videos cortos de divulgación',
        'Hilos explicativos sobre proyectos',
        'Entrevistas a investigadores',
      ],
      'el canal del proyecto',
      'https://example.com/divulgacion',
    ),
  },
];
