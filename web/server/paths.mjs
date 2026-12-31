import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));
export const WEB_ROOT = path.resolve(SERVER_DIR, '..');
export const REPO_ROOT = path.resolve(WEB_ROOT, '..');
export const MESHES_DIR = process.env.BOTS_MESHES_DIR
  ? path.resolve(process.env.BOTS_MESHES_DIR)
  : path.resolve(REPO_ROOT, 'assets/meshes');
export const GAME_DATA_DIR = process.env.BOTS_GAME_DATA_DIR
  ? path.resolve(process.env.BOTS_GAME_DATA_DIR)
  : path.resolve(REPO_ROOT, 'assets/game-data');
