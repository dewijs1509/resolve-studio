// Shared path helpers. Desktop builds override the writable data directory and resolve native files outside app.asar.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');

/** Writable data folder: RESOLVE_STUDIO_DATA_DIR (desktop app userData) or ./data for the web/server install. */
export const DATA_DIR = process.env.RESOLVE_STUDIO_DATA_DIR ? path.resolve(process.env.RESOLVE_STUDIO_DATA_DIR) : path.join(ROOT_DIR, 'data');

/** Native binaries and font files cannot be loaded from inside an Electron app.asar; point to the unpacked copy. */
export function unpackPath(p) {
  return String(p).replace(/([\\/])app\.asar(?=[\\/]|$)/, '$1app.asar.unpacked');
}
