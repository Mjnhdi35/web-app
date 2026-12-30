// A wrong setting stops the server at start, not at the first request.
import { config } from './lib/config';
import { siteConfig } from './lib/site-config';

export function register() {
  config();
  siteConfig();
}
