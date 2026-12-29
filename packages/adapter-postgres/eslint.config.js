import { createConfig } from '@web-app/eslint-config';

// The one package that may talk to the database.
export default createConfig(import.meta.dirname, { owns: 'database' });
