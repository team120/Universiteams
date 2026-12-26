import { Module } from '@nestjs/common';
import { FacilityModule } from '../../src/facility/facility.module';
import { commonImportsArray } from '../utils/common-imports.e2e';

@Module({ imports: [...commonImportsArray, FacilityModule] })
export class FacilityE2EModule {}
