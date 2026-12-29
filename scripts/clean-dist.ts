// A file left from an older build can still be imported, and would hide a broken import.
import { rmSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
