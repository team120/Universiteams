import { utnFaculty, utnProgramme, utnProgrammeOfCode } from './utn';

describe("UTN's faculties", () => {
  it.each([
    ['GENERAL PACHECO', 'Regional General Pacheco', 'FRGP'],
    ['Pacheco', 'Regional General Pacheco', 'FRGP'],
    ['MAR DEL PLATA', 'Regional Mar del Plata', 'FRMDP'],
    ['LA PLATA', 'Regional La Plata', 'FRLP'],
    ['DEL NEUQUÉN', 'Regional Neuquén', 'FRN'],
    // Named and abbreviated like the faculty the seed stores
    ['Rosario', 'Regional Rosario', 'FRRo'],
    ['NUEVA SEDE', 'Regional Nueva Sede', 'FRNS'],
  ])('should name %s as %s (%s)', (published, name, abbreviation) => {
    expect(utnFaculty(published)).toEqual({ name, abbreviation });
  });
});

describe("UTN's programmes", () => {
  it('should give each programme one name', () => {
    expect(utnProgramme('Energia')).toEqual({
      name: 'Energía',
      abbreviation: 'EN',
    });
    expect(utnProgramme('Ing. Clínica y Bioingeniería').name).toBe(
      'Ingeniería Clínica y Bioingeniería',
    );
  });

  it('should fail on an unknown programme', () => {
    expect(() => utnProgramme('Astrología')).toThrow('Unknown research area');
  });

  it('should read the programme from the codes that have it', () => {
    expect(utnProgrammeOfCode('SNTOEC977')?.name).toBe(
      'Tecnología de las Organizaciones',
    );
    expect(utnProgrammeOfCode('MATCSN8652')).toBeUndefined();
  });
});
