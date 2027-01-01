// Which folder of the core may import which (design 0017): only those on lower layers.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

/** From the lowest layer up. Folders on one layer do not know each other. */
export const coreLayers: readonly (readonly string[])[] = [
  ['model'],
  ['database'],
  ['metadata'],
  ['access'],
  ['records'],
  ['identity', 'endpoints', 'schema-change'],
  ['kernel'],
];

const imported = /(?:\bfrom|\bimport)\s*\(?\s*'(\.[^']+)'/g;

/** One line for each import that breaks the order, and for each file outside every layer. */
export function brokenLayers(root: string, layers: readonly (readonly string[])[]): string[] {
  const layerOf = (file: string) => {
    const [folder, ...rest] = relative(root, file).split(/[/\\]/);
    return {
      folder,
      layer: rest.length === 0 ? -1 : layers.findIndex((names) => names.includes(folder ?? '')),
    };
  };
  const broken: string[] = [];
  for (const entry of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    // The entry at the root hands out what the folders offer.
    if (!entry.endsWith('.ts') || entry === 'index.ts') continue;
    const file = join(root, entry);
    const name = entry.replaceAll('\\', '/');
    const own = layerOf(file);
    if (own.layer === -1) {
      broken.push(`${name} is on no layer`);
      continue;
    }
    for (const [, path = ''] of readFileSync(file, 'utf8').matchAll(imported)) {
      const target = layerOf(join(dirname(file), path));
      if (target.folder !== own.folder && (target.layer === -1 || target.layer >= own.layer)) {
        broken.push(`${name} imports ${path}`);
      }
    }
  }
  return broken.sort();
}
