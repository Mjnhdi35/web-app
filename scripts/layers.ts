// Which package may depend on which (design 0017): only on those of lower layers.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** From the lowest layer up. Packages on one layer do not know each other. */
export const packageLayers: readonly (readonly string[])[] = [
  ['structures', 'flow-control', 'gateway', 'notices', 'validation', 'ui'],
  ['model', 'sdk', 'program', 'cache'],
  ['database', 'adapter-redis'],
  ['metadata'],
  // An adapter implements the contract and knows no use case.
  ['access', 'adapter-postgres', 'answers'],
  ['records'],
  ['identity', 'endpoints', 'schema-change', 'jobs'],
  ['kernel'],
];

const scope = '@web-app/';

function dependenciesOf(manifest: string): string[] {
  const content: unknown = JSON.parse(readFileSync(manifest, 'utf8'));
  if (typeof content !== 'object' || content === null || !('dependencies' in content)) return [];
  return Object.keys(content.dependencies ?? {}).flatMap((name) =>
    name.startsWith(scope) ? [name.slice(scope.length)] : [],
  );
}

/**
 * One line for each dependency that breaks the order, and for each package on no layer. An import
 * without a dependency needs no look: pnpm does not resolve it. What only tests use is free.
 */
export function brokenLayers(root: string, layers: readonly (readonly string[])[]): string[] {
  const layerOf = (name: string) => layers.findIndex((names) => names.includes(name));
  return readdirSync(root)
    .filter((name) => existsSync(join(root, name, 'package.json')))
    .flatMap((name) => {
      const own = layerOf(name);
      if (own === -1) return [`${name} is on no layer`];
      return dependenciesOf(join(root, name, 'package.json'))
        .filter((used) => layerOf(used) >= own || used.startsWith('adapter-'))
        .map((used) => `${name} depends on ${used}`);
    })
    .sort();
}
