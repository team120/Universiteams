// Words that keep their capitals when an all-caps title is turned into sentence case. Words with
// a digit (316L, CO2) keep them without being listed here
const properWordList = `
  Alto Valle de Río Negro | América | Antártida | Argentina | Bahía Blanca
  Bariloche | Berisso | Buenos Aires | Bs As | Bs.As. | C.A.B.A. | Chaco-Pampeana | Chaco | Chubut
  Concordia | Cono Sur | Córdoba | Cuyana | delta de Escobar | Ensenada | Entre Ríos | Entre Rios
  Formosa | Gran La Plata | Gran. Bs.As. | General Obligado | Golfo Nuevo | Gualeguaychu
  La Plata | La Rioja | dpto Capital | Malargue | Mendoza | Morón | Los Nihuiles | El Palmar
  Parque Nacional | Parque Industrial | Patagonia | Punta Alta | Rafaela | República Argentina
  río Colorado | río Diamante | río Paraná | río Uruguay | Rosario | San Francisco | San Nicolás
  San Rafael | Santa Cruz | Santa Fe | Santo Domingo | Sarandí | Stoneville | Sudamérica
  Tierra del Fuego | Tucuman | Tucumán | UTN Avellaneda | Venado Tuerto | Villa Luro
  Virch | Valdés | Valdes | Facultad Regional

  Armstrong | Barkhausen | Bayés | Braille | Brown | Charpy-V | Earley | Montecarlo | Monte Carlo
  Otto | Portland | Reynolds | Saint Venant | Sor Maria Ludovica | Oliva S.A.

  Android | Arduino | Kingtech | Octave | Python | PocketQube | Telegram | Verilog | WhatsApp

  Cannabis sativa | Chenopodium quinoa Willd | Chordariaceae | Eucalyptus | Eudesme | Ipomoea
  Mangífera indica | Myriogloea | Oncorhynchus | Pleoticus | Populus | Saccharomyces | Triticum
  Undaria | sativa L | aestivum L

  Cu, Fe y Ni | Fe, Ti y Al | aceros al Si | Sn-Pb | pH

  AAPP | ADC | AGI | AHSS | AISI | AMBA | AutoML | CAB | CAPNEE | CBD | CLT | CMOS | COK | DEVS | DFT
  DIMIASA | DPDS | EIM | EUCCVM | EVM | FDM | FPGA | FRBA | FRC | F.R.C. | FRLaR | FRP | FRSF
  FRSN | FRT | GBA | GEIS | GNC | GNU | GPSoC | HDO | HHO | H-Q | HRF | HVDC | IA | ICE Agro | IEC
  IHR | II | II-VI | III | ILLAPA | INDEEV | iOS | IoMT | IoT | IRAM | IRAM-ISO | ISI | KMC | LED
  LiDAR | LoRa | LoRaWAN | LUDGEPI | MCF | NAG-E | NEA | del NE de | NFU | NoSQL | PACVD | PD-H | C-H
  PII | PITAM | PTA | PyMEs | RANS | RAP | RCM | RCP | RF | RIISIC | RISCV | ROS | RSU | SAR | SBA
  SDN | SDR | SIG | SLAM | SMRS | SRI | TACC | TIC | UTN | U.T.N. | UV | VRFB | WAAM | WECS | power-to-X
`;

export const properWords = properWordList
  .split(/[|\n]/)
  .map((word) => word.trim())
  .filter(Boolean);
