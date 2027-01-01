import { MigrationInterface, QueryRunner } from 'typeorm';

// What a project is searched by, besides the columns of the FullTextSearch migration
const scrapedFields = ['p."externalCode"', 'p.director', 'p."coDirector"'];

// The search views of the FullTextSearch migration, with more columns of the project.
// Names carry their schema: see that migration
const searchViews = (projectFields: string[], listedOnly: boolean) => {
  const document = (config: string, withId: boolean) => {
    const vector = (text: string) =>
      `to_tsvector(${config}, public.unaccent(coalesce(${text}, '')))`;
    return `
    SELECT
      ${withId ? 'p.id,' : ''}
      ${[
        'p.name',
        'p.type',
        ...projectFields,
        `string_agg(rd.name, ' ')`,
        `string_agg(rd.abbreviation, ' ')`,
        `string_agg(f.name, ' ')`,
        `string_agg(f.abbreviation, ' ')`,
        `string_agg(inst.name, ' ')`,
        `string_agg(inst.abbreviation, ' ')`,
        `string_agg(usr."firstName" || ' ' || usr."lastName", ' ')`,
        `string_agg(inter.name, ' ')`,
      ]
        .map(vector)
        .join(' ||\n      ')} as document_with_weights
    FROM public.project p
    INNER JOIN public.project_research_department prd
      ON p.id = prd."projectId"
    INNER JOIN public.research_department rd
      ON prd."researchDepartmentId" = rd.id
    INNER JOIN public.facility f
      ON rd."facilityId" = f.id
    INNER JOIN public.institution inst
      ON f."institutionId" = inst.id
    LEFT JOIN public.project_interest pi
      ON p.id = pi."projectId"
    LEFT JOIN public.interest inter
      ON pi."interestId" = inter.id
    LEFT JOIN public.enrollment enr
      ON p.id = enr."projectId"
    LEFT JOIN public."user" usr
      ON enr."userId" = usr.id
    ${listedOnly ? 'WHERE p."logicalDeleteDate" IS NULL' : ''}
    GROUP BY
      p.id`;
  };

  return `
    DROP MATERIALIZED VIEW IF EXISTS project_search_index;
    DROP MATERIALIZED VIEW IF EXISTS unique_words;

    CREATE MATERIALIZED VIEW project_search_index AS
    ${document('p.language::regconfig', true)};

    CREATE INDEX document_with_weights_idx
    ON project_search_index
    USING GIN(document_with_weights);

    CREATE UNIQUE INDEX project_search_idx
    ON project_search_index(id);

    CREATE MATERIALIZED VIEW unique_words AS
    SELECT word FROM ts_stat($$
      ${document('public.to_simple_searchconfig(p.language)', false)}
    $$);

    CREATE INDEX word_idx
    ON unique_words
    USING GIN(word gin_trgm_ops);
  `;
};

// A scraped project is also found by its code, its director and its co-director.
// Deleted projects are left out: the search never lists them, and ingestion deletes
// the projects its sources stop listing, whose words would still be suggested.
// The search views are built again; no data is changed
export class ProjectSearchScrapedFields1590967789753 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(searchViews(scrapedFields, true));
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(searchViews([], false));
  }
}
