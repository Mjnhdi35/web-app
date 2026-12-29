import { createConfig } from '@web-app/eslint-config';

export default createConfig(import.meta.dirname, { owns: 'zod' });
