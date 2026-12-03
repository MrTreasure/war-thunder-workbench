/** Preview publication rebuilds public UI only, not retired collection inputs. */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildWeakpointShell } from '../docs/tank-weakpoints-preview/build-shell.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
await buildWeakpointShell(root, resolve(root, 'artifacts/vehicle-weakpoints-20261102/build'));
