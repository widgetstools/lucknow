# @widgetstools/grid-mcp

Grid Studio's MCP server, for development. It lets Claude Code, Copilot (VS Code agent mode) and
other MCP clients change AG Grid layouts. They can edit the layouts kept in a workspace's
`seed.json` and `*.gridlayout.json` files, or the grids of an app running in development. Every
change goes through Grid Studio's typed operations: column formats, rules, calculated columns,
alerts, saved filters, grid options and theme. Conditions and values are expressions
(`[Notional] >= 1000000 AND [Side] = "SELL"`), never code.

## Claude Code

```bash
claude mcp add grid-studio -- npx @widgetstools/grid-mcp
```

From this repo, before it is published: `claude mcp add grid-studio -- node packages/grid-mcp/dist/cli.js`
(after `npm run build -w @widgetstools/grid-mcp`).

## VS Code

The `grid-studio` extension (`vscode/`) carries the server and registers it with VS Code, so Copilot
in agent mode has its tools in any workspace with a `seed.json`. It also:

- checks `seed.json`, `*.seed.json` and `*.gridlayout.json` as you type, against the JSON Schema of
  the files (a misspelled rule target is underlined, with the values it can be);
- shows the dev grids connected now in the status bar ("Orders"); clicking it, or **Grid Studio:
  Open in grid**, opens the page the grid is on.

Settings: `gridStudio.port` (7457) and `gridStudio.origins` (pages allowed to connect).

```bash
npm run build:vscode -w @widgetstools/grid-mcp     # vscode/dist: extension, bundled server, schemas
npm run package:vscode -w @widgetstools/grid-mcp   # grid-studio.vsix (needs vsce: npm i -g @vscode/vsce)
```

## Tools

| Tool | |
|---|---|
| `list_grids` | The grids in the workspace's seed and layout files, with their layouts and any problems in the file, and the dev grids connected now (with the page each is on). |
| `get_layout` | A layout as JSON from a file, or with `live: true` what a dev grid shows now. |
| `get_schema` | JSON Schema of the operations (all, or one), a layout, or `seed.json`. |
| `apply_ops` | Edits one layout in a file. A dry run unless `dryRun: false`: it returns each operation in words, the changes and any problems, and writes nothing. Only that layout's text changes; a seed's `seedVersion` goes up by one, so users' unsaved edits of the old layout give way. `name` makes a new layout. |
| `apply_live_ops` | Sends operations to a dev grid. They show there as a draft with Reject and Apply. |
| `check_expression` | Checks an expression. On a dev grid it also counts the rows it holds for; otherwise it checks against the columns given, or the syntax only. |
| `search_options`, `describe_option` | Every current AG Grid option: kind, values, default, and whether the grid reads it only at creation. |
| `get_grid_context` | A dev grid's columns, row count, layout and sample rows. |

The server reads and writes files only under its root (`--root`, default the current folder).

## The bridge to dev grids

A grid gets the bridge with its `bridge` prop, behind `import.meta.env.DEV` (see the datagrid
README). It connects to a WebSocket on `127.0.0.1:7457` that the server opens:

- Only `127.0.0.1`, and only pages from localhost by default. `GRID_MCP_ORIGINS` gives others
  (`http://app.test:*`); any other page is refused.
- When the port is taken (another Grid Studio server), the file tools still work and `list_grids`
  says why there are no live grids.
- A tool never guesses which grid it changes. If a grid id is open on two pages it asks for `page`;
  if it is open in two tabs of one page it asks to close the others.
- `GET /status` lists the connected grids, for the VS Code status bar.

```text
grid-mcp [--root <folder>] [--port <n>] [--no-bridge]
grid-mcp schema [seed|layouts|ops]
```

## Develop

```bash
npm test             # files, tools and the bridge (with a fake grid), and the editor schemas
npm run typecheck    # the server, its tests and the extension
```
