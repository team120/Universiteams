# Source inventory: published project lists, and how FRSN students find projects and scholarships

Desk research for [#353](https://github.com/team120/Universiteams/issues/353), part of the product discovery in [#352](https://github.com/team120/Universiteams/issues/352). It picks the sources for the catalog experiment in [Universiteams-front#323](https://github.com/team120/Universiteams-front/issues/323).

Every source was read on **2027-01-01**. Counts were measured by parsing the downloaded page or file unless a row says otherwise. Names and contact details of people to interview are not in this repository.

## Recommendation for the catalog experiment

1. **UTN FRSN's own list** ([Proyectos UTN 2026](https://www.frsn.utn.edu.ar/?page_id=198)): 21 projects, each with a one-page PDF. It is the faculty the discovery starts at, and the only UTN source found that publishes abstracts as text on the faculty's own site: all 19 PDFs that could be read have one, and the other two were refused by the server, so theirs are unverified.
2. **UTN Rectorado's table of approved projects in force** ([PID vigentes homologados](https://utn.edu.ar/es/secretaria-sctyp/programas/proyectos-i-d/principal-vh)): 665 projects across all regional faculties in a single HTML table. It adds the research programme (the "area" field FRSN's list lacks) for FRSN's projects, and enough pages for Search Console to show something in seven weeks. It has no abstracts.

Join the two by project code. The codes are written differently in each (`matcsn8652` and `MATCSN8652` on FRSN's page and PDF, `MATCSN0008652` in the Rectorado table), so normalise them: upper-case, and drop the zero padding before the number.

Constraints that follow from what was found:

- **Abstracts: do not publish them yet.** Neither site states a licence or terms of use; the footer is only "© 2027 UTN". Under the rules in #352 that means facts only (code, title, director, co-director, dates, programme, faculty) until the SCyT or the director gives permission. Ask for it in [#356](https://github.com/team120/Universiteams/issues/356). Until then, link to the FRSN PDF as the source.
- **Never extract `INTEGRANTES FRSN`.** FRSN's PDFs list team members by name. Only director and co-director may be published.
- **No contact or "takes students" field exists in either source.** The closest thing FRSN publishes is the yearly scholarship-areas PDF (see [Calls for students](#calls-for-students)), which is organised by research group, not by project.
- **FRSN's server is slow and refuses bursts.** It needed a browser user agent, and many requests in a quick run were refused. Extract once, politely (one request every few seconds, with retries), and commit the result.
- **The Rectorado table is 14 months old** ("Actualizado al 01/11/2025"). 31 of its projects ended in 2025 and 310 end during 2026, so compute `status` from the end date instead of assuming "in force".

If a second faculty is wanted later, take **UTN FRBA**: it is the only source found that says which projects take students and what they require. It is not recommended now because its abstracts and requirements are links to Google Drive files rather than text, and its main list names every team member.

### Mapping to `data/catalog/projects.json`

| Field in #323 | FRSN page + PDF | Rectorado table |
| --- | --- | --- |
| `code` | `CODIGO` | `Codigo PID` |
| `title` | `DENOMINACION` | `Denominación PID` |
| director | `DIRECTOR` | `Director` |
| co-director | `CODIRECTOR` | not available |
| faculty | constant (San Nicolás) | `Regional` (spelling and casing vary: 33 spellings for about 30 faculties, e.g. "Pacheco" and "General Pacheco") |
| department / area | not available | `Programa` (19 programmes) |
| dates | `INICIO`, `FINALIZACIÓN` | `Fecha Inicio`, `Fecha Fin` (two date formats) |
| abstract | `RESUMEN TÉCNICO` (needs permission) | not available |
| source URL | the project's PDF | the table's URL |

## Published project lists

| Source | Format | Projects | With abstract | Last published | Cadence | Licence or terms |
| --- | --- | --- | --- | --- | --- | --- |
| [UTN FRSN, Proyectos UTN 2026](https://www.frsn.utn.edu.ar/?page_id=198) | Web page plus one PDF per project | 21 | 19 of the 19 PDFs that could be downloaded; the other 2 were refused by the server | PDFs uploaded August 2026 | Appears yearly (the page is titled by year) | None stated |
| [UTN Rectorado, PID vigentes homologados](https://utn.edu.ar/es/secretaria-sctyp/programas/proyectos-i-d/principal-vh) | One HTML table | 665 (21 from San Nicolás) | 0 | 2025-11-01 | Irregular | None stated |
| [UTN FRBA, PID activos 2026](https://frba.utn.edu.ar/wp-content/uploads/2026/02/Listado-de-PID-ACTIVOS-2026.pdf) | PDF, 14 pages | 90 | 0 as text; 89 link to a summary file on Google Drive | 2026-02-13 | Yearly, in February, with the scholarship call | None stated |
| [UTN FRBA, PID offered for student scholarships](https://frba.utn.edu.ar/wp-content/uploads/2026/02/Listado-de-PID-para-ofertar.pdf) | PDF, 9 pages | 92 | 0 as text; links to summary and requirements on Google Drive | 2026-02-06 | Yearly, in February | None stated |
| [UTN FRRo, PID vigentes](https://www.frro.utn.edu.ar/repositorio/secretarias/cyt/files/Listado_PIDs%20Vigentes2026.xlsx%20-%20Proyectos%20vigentes%202025.pdf) | PDF, 1 page (a spreadsheet export) | 26 | 0 | 2026 (file name) | Appears yearly | None stated |
| [UNR FAPyD, proyectos vigentes](https://fapyd.unr.edu.ar/proyectos-de-investigacion-vigentes/) | One HTML table | 37 | 0 | Includes projects starting 2026 | Not stated | CC BY-NC-SA 4.0 (site footer) |
| [UNR FCEIA, Proyectos I+D](https://fceia.unr.edu.ar/es/ciencia-y-tecnolog%C3%ADa/151-proyectos-id.html) | Pages per year linking scanned council resolutions | Not counted | 0 | Latest year seen: 2016 | Stale | None stated |
| [SICyTAR open dataset](https://datasets.datos.mincyt.gob.ar/dataset/proyectos-de-ciencia-tecnologia-e-innovacion) | CSV, one file per year | Not measured | Not measured | Files cover 2008 to 2019; last changed 2021-10-25 | Says yearly; not updated since 2021 | Not found on the pages that could be read |

Fields per source:

| Source | Code | Title | Abstract | Keywords | Director | Dates | Area | Takes students | Contact |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| UTN FRSN | yes | yes | yes (about 120 to 200 words) | no | director and co-director | start and end | no | no | no |
| UTN Rectorado | yes | yes | no | no | director | start and end | programme | no | no |
| UTN FRBA, active | yes | yes | link | no | every member with their role | end | programme, executing unit | no | office email only |
| UTN FRBA, offered | yes | yes | link | no | director and co-director | end | no | yes, with a requirements link | office email only |
| UTN FRRo | yes | yes | no | no | director | start and end | programme, centre or group, project type | no | no |
| UNR FAPyD | yes | yes | no | no | director and co-directors | start and end year | no | no | no |
| SICyTAR | yes (`codigo_identificacion`) | yes | yes (`resumen`) | yes (`palabras_clave`) | no name, only the director's sex | start and end | discipline, in a separate table | no | no |

Notes:

- **FRSN.** The page gives number, title, code and director; the PDF adds co-director, dates, members and the abstract. The research office is the Secretaría de Ciencia y Tecnología ([page](https://www.frsn.utn.edu.ar/?page_id=360)).
- **Rectorado.** The 21 San Nicolás rows match FRSN's 21 only in part: 15 projects are in both. The Rectorado table still has six that ended on 2026-03-31, and lacks six from FRSN's list (the five whose PDFs could be read started on 2026-04-01). One project's end date differs between the two (`MATCSN8652`: 2026 in the Rectorado table, 2027 in FRSN's PDF); prefer FRSN's, which is newer. A per-faculty page for San Nicolás also exists (`.../principal-vh/xfacultad/vh-sn`) with director emails, but it says "Actualizado al 30/08/2022" and returned 404 to a direct request; do not use it.
- **UNR.** No university-wide list was found. Each faculty publishes its own, in its own format; FAPyD's is the cleanest found, FCEIA's (the engineering faculty, closest to FRSN's subjects) is stale.
- **SICyTAR.** The field list comes from the [`proyectos_2018` resource page](https://datasets.datos.mincyt.gob.ar/dataset/proyectos-de-ciencia-tecnologia-e-innovacion/archivo/50f6887a-386a-4e83-bc4c-80dfd002cbde). The CSV files could not be downloaded (both `datos.gob.ar` and the MINCyT portal refused connections or returned 502), so row and abstract counts are not measured, and the licence is unconfirmed. Even if both turn out well, the newest data is from 2019 and the project table carries no faculty or director name, so it does not suit a catalog of projects a student can join now.

## Calls for students

| Call | Who runs it | Requirements | Needs a director or an accredited project | Dates |
| --- | --- | --- | --- | --- |
| Becas EVC-CIN | Consejo Interuniversitario Nacional, through each university's research office | Advanced student (at least 50% of the subjects passed at closing), average of at least 6 including fails; 12 months, 12 hours a week; once only | Both. The work plan must sit inside an accredited and funded project based at the student's university, under a director who is a teacher-researcher there | 2026 call: open 6 July to 12 August, provisional results 1 to 5 October. **2027 dates are not published yet**; the 2026 pattern suggests July to August |
| Becas UTN de investigación (Ordenanza 1180/08), at FRSN | FRSN's Secretaría de Estudiantes | Regular FRSN student, no university or tertiary degree, taking at least 3 subjects; up to two modules | A place in a research group or area that offers one | **2027 dates are not published.** The 2026 areas list was uploaded in March 2026 |
| Becas UTN de investigación, at FRBA (for comparison) | FRBA's research office | UTN.BA student, no degree, 3 subjects attended and 2 finals passed in the last year; modules of up to 6 hours a week, up to 3; April to December | Yes: the application must name a project, centre or group from the offered list | **4 February to 4 March 2027** |
| Becas BINID for recent graduates (Res. CS 1922/06) | Each faculty's research office | Graduated less than three years ago (FRBA's wording) | Yes, a project, centre or group | FRBA: 4 February to 15 March 2027. Not for students; listed because directors recruit through it |
| Company scholarships (YPF, Fundación Roberto Rocca, others) | FRSN's Secretaría de Estudiantes | Set by each company | No | Not published |

Sources: EVC-CIN 2026 [bases](https://evc.cin.edu.ar/files/2026/BASES%20Becas%20de%20Estimulo%20a%20las%20Vocaciones%20Cientificas%202026.pdf), [regulation](https://evc.cin.edu.ar/files/2026/REGLAMENTO%20Becas%20de%20Estimulo%20a%20las%20Vocaciones%20Cientificas%202026.pdf) (articles 6 to 8) and [schedule](https://evc.cin.edu.ar/files/2026/CRONOGRAMA%20BECAS%20EVC%20CIN%202026.pdf); FRSN's [Becas estudiantiles](https://www.frsn.utn.edu.ar/?page_id=318); UTN's [student scholarships page](https://utn.edu.ar/es/secretaria-sctyp/becas/alumnos); FRBA's [Becas de investigación](https://frba.utn.edu.ar/investigacion/becas-de-investigacion/).

Three things matter for the product:

- EVC-CIN requires the student to already have an accredited project and a director. Nothing published helps a student find one.
- FRSN's UTN research scholarships require less: a place in a research group or area that offers one. The areas list below helps with that, by group rather than by project.
- FRSN publishes a yearly [list of areas offering UTN scholarships](https://www.frsn.utn.edu.ar/wp-content/uploads/2026/03/Areas-Becas-UTN-2026-1.pdf) (March 2026): by department, each research group, lab or course with a description, what the student would do, the person responsible, a contact email and requirements. It is the nearest thing FRSN has to "who takes students", and it is a PDF that mixes research with teaching-support and office roles. Bring it to the interviews in #354 and #355: ask whether students know it exists.

### Calendar for 2027

| When | What |
| --- | --- |
| 4 February to 4 March | FRBA research scholarships open (confirmed; FRBA only) |
| February to March (expected) | FRSN's UTN scholarship call and its areas list, by the 2026 pattern. Confirm the date with the Secretaría de Estudiantes (se@frsn.utn.edu.ar) |
| 31 March and 1 April | UTN projects end on 31 March and new ones start on 1 April (every FRSN project whose dates were read runs 1 April to 31 March), so the project list changes then |
| July to August (expected) | EVC-CIN 2027 call, by the 2026 pattern. Watch [evc.cin.edu.ar](https://evc.cin.edu.ar/) |

## Channels: where FRSN students hear faculty news

What could be verified from outside:

- **Faculty website news** ([frsn.utn.edu.ar](https://www.frsn.utn.edu.ar/)): the home page carries dated announcements from each office, including scholarship news from the Secretaría de Estudiantes. Research projects are not announced there; they sit under the research office's pages.
- **Secretaría de Estudiantes**: announcements give an email and a WhatsApp number for enquiries ([example](https://www.frsn.utn.edu.ar/?p=7210)).
- **Institutional email**: students and staff have `@frsn.utn.edu.ar` Microsoft 365 mailboxes (see [Institutional sign-in](#institutional-sign-in)).

Not verifiable by desk research, so ask in #354: the student union's social media accounts and how much they carry research news, WhatsApp groups per course or cohort, notice boards, and teachers mentioning projects in class. No public page was found that links the student union's accounts.

## Other universities' catalogs

| Example | What it is | What to take from it |
| --- | --- | --- |
| [UNMdP Exactas, search for research "adscripciones"](https://exactas.mdp.edu.ar/buscador-de-adscripciones-a-la-investigacion/) | A page of cards, one per open place: tasks, requirements, number of places, duration, tutor and email | The closest to what Universiteams proposes: it lists openings for students, not projects. Worth asking the faculty how much it is used |
| [UTN FRBA, projects offered for student scholarships](https://frba.utn.edu.ar/investigacion/becas-de-investigacion/) | A yearly PDF of projects that take scholarship students, with a requirements link each, tied to the February call | Shows a UTN faculty already publishing "takes students" per project; the format is a PDF with Drive links |
| [UNCuyo, research catalog](https://www.uncuyo.edu.ar/ciencia_tecnica_y_posgrado/catalogo_investigacion/) | A university-wide search of funded projects by academic unit and call | An institutional record of projects, searched like a database; it does not say which projects take students |

No evidence of student use was found for any of them; that needs a conversation with each office.

## Institutional sign-in

- `frsn.utn.edu.ar` is its own Microsoft Entra ID tenant (managed, not federated), separate from the `utn.edu.ar` tenant, and its mail is hosted on Microsoft 365. So "Sign in with Microsoft" is technically possible for FRSN accounts, and the tenant that would have to approve an app is FRSN's, not the Rectorado's.
- **Not tested: whether a user can consent to a third-party app, or whether FRSN's IT must approve it first.** That setting is not visible from outside the tenant. The test needs someone with an FRSN account: sign in to any multi-tenant app that asks only for basic profile permissions and note whether Microsoft shows the normal consent prompt or "Need admin approval".

## Not done here

- **The private list of people to interview** (about 15 students and 10 directors). Directors' names are public in the sources above; students and contact details are not, and the list belongs in the shared private folder, not in this repository.
- The sign-in test, the SICyTAR counts, and the two FRSN PDFs the server refused, as noted above.
