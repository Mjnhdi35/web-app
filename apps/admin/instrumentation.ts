// A wrong setting stops the server at start, not at the first request.
import { config } from './lib/config';

export function register() {
  config();
}
