// Bundles the extension (CommonJS, for VS Code) and the MCP server (one ES module with its
// dependencies), so the .vsix needs no node_modules. ES module builds first: jsonc-parser's UMD one
// requires its files at run time.
import { fileURLToPath } from 'node:url';

const src = (p) => fileURLToPath(new URL(`../../grid-config/src/${p}`, import.meta.url));
const resolve = { mainFields: ['module', 'main'], alias: { '@widgetstools/grid-config/options': src('options/index.ts'), '@widgetstools/grid-config': src('index.ts') } };

export default [
  { input: 'src/extension.ts', platform: 'node', external: ['vscode'], output: { file: 'dist/extension.cjs', format: 'cjs' } },
  { input: '../src/cli.ts', platform: 'node', resolve, output: { file: 'dist/server.mjs', format: 'esm' } },
];
