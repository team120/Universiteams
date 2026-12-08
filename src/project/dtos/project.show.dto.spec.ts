import { plainToClass } from 'class-transformer';
import { ProjectInListDto, ProjectSingleDto } from './project.show.dto';

describe('ProjectInListDto', () => {
  it('should add the summary of a loaded description', () => {
    const dto = plainToClass(ProjectInListDto, {
      id: 1,
      description: '<p>Un proyecto</p>',
    });

    expect(dto.summary).toBe('Un proyecto');
    expect(dto).not.toHaveProperty('description');
  });

  it('should give a null summary when the description has no text', () => {
    const dto = plainToClass(ProjectInListDto, { id: 1, description: null });

    expect(dto.summary).toBeNull();
  });

  it('should leave the summary out when the description was not loaded', () => {
    const dto = plainToClass(ProjectInListDto, { id: 1 });

    expect(JSON.parse(JSON.stringify(dto))).not.toHaveProperty('summary');
  });
});

describe('ProjectSingleDto', () => {
  it('should give the description and no summary', () => {
    const dto = plainToClass(ProjectSingleDto, {
      id: 1,
      description: '<p>Un proyecto</p>',
    });

    expect(dto.description).toBe('<p>Un proyecto</p>');
    expect(dto).not.toHaveProperty('summary');
  });
});
