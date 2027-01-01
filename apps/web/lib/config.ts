import { parse, z } from '@web-app/validation';

// Defaults for development only; a production server must be told where it is.
const development = {
  API_URL: 'http://127.0.0.1:3000',
  ADMIN_URL: 'http://localhost:3001',
};

const url = z.url({ protocol: /^https?$/ });
const schema = z.object({ API_URL: url, ADMIN_URL: url });

export function config() {
  const given = { API_URL: process.env['API_URL'], ADMIN_URL: process.env['ADMIN_URL'] };
  const defaults = process.env.NODE_ENV === 'production' ? {} : development;
  const { API_URL, ADMIN_URL } = parse(
    schema,
    { ...defaults, ...Object.fromEntries(Object.entries(given).filter(([, value]) => value)) },
    () => new Error('set API_URL and ADMIN_URL to http or https addresses'),
  );
  return {
    apiUrl: API_URL,
    adminOrigin: new URL(ADMIN_URL).origin,
    // Without a proxy the header says whatever the visitor wrote in it.
    behindProxy: process.env['BEHIND_PROXY'] === 'true',
  };
}
