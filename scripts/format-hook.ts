import { isAbsolute, relative, resolve } from 'node:path';

/** The file an edit tool has just written, when it is inside `root`. */
export function editedFile(input: unknown, root: string): string | undefined {
  if (typeof input !== 'object' || input === null || !('tool_input' in input)) return undefined;
  const tool = input.tool_input;
  if (typeof tool !== 'object' || tool === null || !('file_path' in tool)) return undefined;
  if (typeof tool.file_path !== 'string') return undefined;
  const path = resolve(root, tool.file_path);
  const inside = relative(root, path);
  const outside = inside === '' || inside.startsWith('..') || isAbsolute(inside);
  return outside ? undefined : path;
}
