import { personName } from '../../../domain/normalizers';
import { NamedUnit } from '../../../domain/scraped-project';

// What UTN's sources share: the university, its regional faculties and its research programmes,
// which are stored as the facilities and research departments of the scraped projects

export const utn: NamedUnit = {
  name: 'Universidad Tecnológica Nacional',
  abbreviation: 'UTN',
  web: 'https://utn.edu.ar',
};

// The names of the same faculty change between rows
const facultyNames: Record<string, string> = {
  concepción: 'Concepción del Uruguay',
  pacheco: 'General Pacheco',
  'del neuquén': 'Neuquén',
};

const facultyAbbreviations: Record<string, string> = {
  Avellaneda: 'FRA',
  'Bahía Blanca': 'FRBB',
  'Buenos Aires': 'FRBA',
  Chubut: 'FRCH',
  'Concepción del Uruguay': 'FRCU',
  Concordia: 'FRCON',
  Córdoba: 'FRC',
  Delta: 'FRD',
  'General Pacheco': 'FRGP',
  Haedo: 'FRH',
  'La Plata': 'FRLP',
  'La Rioja': 'FRLR',
  'Mar del Plata': 'FRMDP',
  Mendoza: 'FRM',
  Neuquén: 'FRN',
  Paraná: 'FRP',
  Rafaela: 'FRRA',
  Reconquista: 'FRRQ',
  Resistencia: 'FRRE',
  Rosario: 'FRRo',
  'San Francisco': 'FRSFCO',
  'San Nicolás': 'FRSN',
  'San Rafael': 'FRSR',
  'Santa Cruz': 'FRSC',
  'Santa Fe': 'FRSF',
  'Tierra del Fuego': 'FRTDF',
  'Trenque Lauquen': 'FRTL',
  Tucumán: 'FRT',
  'Venado Tuerto': 'FRVT',
  'Villa María': 'FRVM',
};

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter((word) => /^\p{Lu}/u.test(word))
    .map((word) => word[0])
    .join('');

// "SAN NICOLÁS" -> Regional San Nicolás (FRSN), named like the faculties already stored
export const utnFaculty = (published: string): NamedUnit => {
  const name =
    facultyNames[published.trim().toLowerCase()] ??
    personName(published).replace(
      /^(la|del) /,
      (word) => word[0].toUpperCase() + word.slice(1),
    );
  return {
    name: `Regional ${name}`,
    abbreviation: facultyAbbreviations[name] ?? `FR${initials(name)}`,
  };
};

// UTN's research programmes. Their names change between rows, and UTN's codes since 2025 are
// faculty + programme + type + number (SN MA EC 882)
const programmes: [RegExp, string, string][] = [
  [/^Análisis de Señales/i, 'Análisis de Señales, Modelado y Simulación', 'AS'],
  [/^Aplicaciones Mecánicas/i, 'Aplicaciones Mecánicas y Mecatrónica', 'AM'],
  [/^Electrónica/i, 'Electrónica, Computación y Comunicaciones', 'CC'],
  [/^Energ[ií]a/i, 'Energía', 'EN'],
  [
    /^Estructuras? y Construcciones/i,
    'Estructuras y Construcciones Civiles',
    'EC',
  ],
  [/^Igualdad de Género/i, 'Igualdad de Género y Diversidad', 'GD'],
  [/^(Ing\.|Ingeniería) Clínica/i, 'Ingeniería Clínica y Bioingeniería', 'IC'],
  [
    /^Ingeniería de Procesos/i,
    'Ingeniería de Procesos, Biotecnología y Tecnología de Alimentos',
    'PA',
  ],
  [/^Materiales/i, 'Materiales', 'MA'],
  [
    /^Medio Ambiente/i,
    'Medio Ambiente, Contingencias y Desarrollo Sustentable',
    'MS',
  ],
  [/^Sistemas de Información/i, 'Sistemas de Información e Informática', 'SI'],
  [
    /^Tecnolog[ií]a de las Organizaciones/i,
    'Tecnología de las Organizaciones',
    'TO',
  ],
  [
    /^Tecnología Educativa/i,
    'Tecnología Educativa y Enseñanza de la Ingeniería',
    'TE',
  ],
  [/^Transporte/i, 'Transporte y Vías de Comunicación', 'TV'],
];

export const utnProgramme = (published: string): NamedUnit => {
  const known = programmes.find(([pattern]) => pattern.test(published.trim()));
  if (!known) throw new Error(`Unknown research area: "${published}"`);
  return { name: known[1], abbreviation: known[2] };
};

// The programme of a project that only its faculty lists, when its code tells it
export const utnProgrammeOfCode = (code: string): NamedUnit | undefined => {
  const abbreviation = /^SN([A-Z]{2})/.exec(code)?.[1];
  const known = programmes.find(([, , abbr]) => abbr === abbreviation);
  return known && { name: known[1], abbreviation: known[2] };
};
