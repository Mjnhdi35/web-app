import { parse, z } from '@web-app/validation';

// Defaults for development only; a production server must be told where the API is.
const development = { API_URL: 'http://127.0.0.1:3000' };

const schema = z.object({
  API_URL: z.url({ protocol: /^https?$/ }),
  CONTENT_ENDPOINT: z.string().regex(/^[a-z][a-z0-9_-]{0,62}$/),
});

export function siteConfig() {
  const given = {
    API_URL: process.env['API_URL'],
    CONTENT_ENDPOINT: process.env['CONTENT_ENDPOINT'],
  };
  const defaults = {
    CONTENT_ENDPOINT: 'posts',
    ...(process.env.NODE_ENV === 'production' ? {} : development),
  };
  const { API_URL, CONTENT_ENDPOINT } = parse(
    schema,
    { ...defaults, ...Object.fromEntries(Object.entries(given).filter(([, value]) => value)) },
    () => new Error('set API_URL to an http or https address, and CONTENT_ENDPOINT to a name'),
  );
  return { apiUrl: API_URL, endpoint: CONTENT_ENDPOINT };
}
