import type { RouteConflictPolicy } from '@nestjs/common';

// Nest counts any two routes that can match the same request as a shadow, even with the
// literal one first, as GET /projects/softDeleted is before /projects/:id. So `shadow`
// only warns, and test/routes.e2e-spec.ts fails on any shadow it doesn't list.
export const routeConflictPolicy: RouteConflictPolicy = {
  duplicate: 'error',
  shadow: 'warn',
};
