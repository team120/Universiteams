import { Module } from '@nestjs/common';
import { FacilityModule } from '../../src/facility/facility.module';
import { ResearchDepartmentModule } from '../../src/research-department/department.module';
import { commonImportsArray } from '../utils/common-imports.e2e';

@Module({
  imports: [...commonImportsArray, FacilityModule, ResearchDepartmentModule],
})
export class FacilityE2EModule {}
