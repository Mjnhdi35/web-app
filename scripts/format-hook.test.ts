import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { editedFile } from './format-hook.ts';

const root = resolve('repo');
const edited = (file_path: unknown) => editedFile({ tool_input: { file_path } }, root);

describe('the file to format after an edit', () => {
  it('is the edited file, relative or absolute', () => {
    expect(edited('src/a.ts')).toBe(resolve(root, 'src/a.ts'));
    expect(edited(resolve(root, 'b.md'))).toBe(resolve(root, 'b.md'));
  });

  it('is nothing outside the repository', () => {
    for (const path of ['../other/a.ts', resolve(root, '..', 'a.ts'), root]) {
      expect(edited(path)).toBeUndefined();
    }
  });

  it('is nothing for input it does not know', () => {
    for (const input of [null, {}, { tool_input: null }, { tool_input: { file_path: 1 } }]) {
      expect(editedFile(input, root)).toBeUndefined();
    }
  });
});
