type RelationTree = { [relation: string]: true | RelationTree };

export function getRelationsFromRequest(findOptions: {
  relations?: string | readonly string[];
}): RelationTree {
  const { relations } = findOptions;
  const paths = typeof relations === 'string' ? [relations] : (relations ?? []);
  return buildRelationTree(paths.map((path) => path.split('.')));
}

function buildRelationTree(paths: string[][]): RelationTree {
  const children = new Map<string, string[][]>();
  for (const [relation, ...nested] of paths) {
    if (!children.has(relation)) children.set(relation, []);
    if (nested.length) children.get(relation).push(nested);
  }
  return Object.fromEntries<true | RelationTree>(
    Array.from(children, ([relation, nested]) => [
      relation,
      nested.length ? buildRelationTree(nested) : true,
    ]),
  );
}
