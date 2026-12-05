// Fails the build when the dev bridge reaches the library's main bundle: it must stay in
// dist/bridge.js, which apps load only behind import.meta.env.DEV.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dist = new URL('../dist/', import.meta.url).pathname;
// Strings only the bridge's own code has (the grid itself only calls the module it loads).
const MARKS = [/ws:\/\/127\.0\.0\.1:7457/, /type:\s*["']hello["']/];
const bad = readdirSync(dist)
  .filter((f) => f.endsWith('.js') && f !== 'bridge.js')
  .filter((f) => MARKS.some((m) => m.test(readFileSync(join(dist, f), 'utf8'))));
if (bad.length) {
  console.error(`The dev bridge is in ${bad.join(', ')}: it must only be in dist/bridge.js.`);
  process.exit(1);
}
console.log('check-bridge: the dev bridge is only in dist/bridge.js');
