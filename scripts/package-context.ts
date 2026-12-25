// Which packages a text names, so the hook can ask for their CLAUDE.md to be loaded.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Package {
  dir: string;
  name: string;
}

export function findPackages(root: string): Package[] {
  return ['apps', 'packages'].flatMap((parent) => {
    if (!existsSync(join(root, parent))) return [];
    return readdirSync(join(root, parent)).flatMap((folder) => {
      const dir = `${parent}/${folder}`;
      if (!existsSync(join(root, dir, 'CLAUDE.md'))) return [];
      const manifest: unknown = JSON.parse(readFileSync(join(root, dir, 'package.json'), 'utf8'));
      const name =
        typeof manifest === 'object' && manifest !== null && 'name' in manifest
          ? String(manifest.name)
          : dir;
      return [{ dir, name }];
    });
  });
}

const pasted = /<pasted_content\b[\s\S]*?<\/pasted_content[^>]*>/g;

function aliases({ dir, name }: Package): string[] {
  const folder = dir.slice(dir.indexOf('/') + 1);
  // People say "adapter" for the only adapter.
  const short = folder.startsWith('adapter-') ? ['adapter'] : [];
  return [dir, name, folder, ...short];
}

export function mentioned(text: string, packages: readonly Package[]): Package[] {
  const searched = text.replace(pasted, ' ').replaceAll('\\', '/');
  return packages.filter((entry) =>
    // A dot and a letter after the word make it a file name.
    aliases(entry).some((alias) =>
      new RegExp(`(?<![\\w-])${alias}(?![\\w-]|\\.\\w)`).test(searched),
    ),
  );
}
