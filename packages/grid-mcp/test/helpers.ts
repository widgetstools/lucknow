import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

/** A workspace folder inside the package (removed after), with these files. */
export async function workspace(files: Record<string, unknown>) {
  const root = await mkdtemp(join(here, '.tmp-'));
  for (const [name, value] of Object.entries(files)) {
    await mkdir(dirname(join(root, name)), { recursive: true });
    await writeFile(join(root, name), typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`);
  }
  return { root, done: () => rm(root, { recursive: true, force: true }) };
}

/** The seed the plan's VS Code mockup shows, with the typo it shows ("colum"). */
export const SEED = `{
  "seedVersion": 4,
  "grids": {
    "orders-blotter": {
      "defaultLayout": "desk-default",
      "layouts": [
        { "id": "desk-default", "name": "Desk default", "columns": { "qty": { "format": { "decimals": 0 } } } }
      ]
    }
  }
}
`;
