import { Overrides } from './scraped-project';

// Corrections and removals that every run applies again, so they outlive a new read of the
// sources. Add a code to `remove` when its director asks for the project to be taken down
export const overrides: Overrides = {
  remove: [],
  correct: {
    SNASEC826: {
      title:
        'Ampliación de capacidad del sistema de adquisición de señales de vibraciones multicanal',
    },
    SNMAEC882: {
      title:
        'Análisis del comportamiento mecánico de un acero inoxidable AISI 316L sensibilizado microestructuralmente',
    },
    AMECSR9819: {
      title:
        'Desarrollo y fabricación de un entrenador de marcha para rehabilitación de personas con discapacidad motriz por medio de inducción de movimientos utilizando un exoesqueleto automatizado y cinta caminadora',
    },
    TETEMLP8791: {
      title:
        'Sistema de adquisición de datos PP-V02: análisis de su utilidad en el proceso de enseñanza y aprendizaje en asignaturas de Ciencias Básicas',
    },
  },
};
