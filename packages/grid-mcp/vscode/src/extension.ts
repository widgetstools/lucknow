/**
 * Grid Studio for VS Code: gives Copilot (agent mode) the Grid Studio MCP server for the workspace,
 * checks seed.json and .gridlayout.json files as you type (from `contributes.jsonValidation`), and
 * shows the dev grids connected to the bridge in the status bar, with "Open in grid".
 */
import * as vscode from 'vscode';

interface LiveGrid {
  gridId: string;
  title: string;
  href: string;
}

const POLL_MS = 5_000;

export function activate(context: vscode.ExtensionContext) {
  const config = () => vscode.workspace.getConfiguration('gridStudio');
  const port = () => config().get<number>('port', 7457);
  const changed = new vscode.EventEmitter<void>();

  // The bundled server, run with VS Code's own Node.js: one per window, on the first folder.
  context.subscriptions.push(
    changed,
    vscode.workspace.onDidChangeWorkspaceFolders(() => changed.fire()),
    vscode.workspace.onDidChangeConfiguration((e) => e.affectsConfiguration('gridStudio') && changed.fire()),
    vscode.lm.registerMcpServerDefinitionProvider('grid-studio', {
      onDidChangeMcpServerDefinitions: changed.event,
      provideMcpServerDefinitions: () => {
        const folder = vscode.workspace.workspaceFolders?.[0];
        if (!folder) return [];
        const server = vscode.Uri.joinPath(context.extensionUri, 'dist', 'server.mjs').fsPath;
        const env: Record<string, string> = { ELECTRON_RUN_AS_NODE: '1', GRID_MCP_PORT: String(port()) };
        const origins = config().get<string>('origins', '');
        if (origins) env.GRID_MCP_ORIGINS = origins;
        const def = new vscode.McpStdioServerDefinition('Grid Studio', process.execPath, [server, '--root', folder.uri.fsPath], env, context.extension.packageJSON.version);
        def.cwd = folder.uri;
        return [def];
      },
    }),
  );

  // The dev grids connected now, from the bridge's /status (nothing shows while there are none).
  let grids: LiveGrid[] = [];
  const item = vscode.window.createStatusBarItem('gridStudio.grids', vscode.StatusBarAlignment.Left, 50);
  item.name = 'Grid Studio';
  item.command = 'gridStudio.openInGrid';
  const poll = async () => {
    try {
      const res = await fetch(`http://127.0.0.1:${port()}/status`, { signal: AbortSignal.timeout(2_000) });
      grids = res.ok ? ((await res.json()) as { grids: LiveGrid[] }).grids : [];
    } catch {
      grids = [];
    }
    if (!grids.length) return item.hide();
    item.text = `$(table) ${grids.length === 1 ? grids[0]!.title : `${grids.length} grids`}`;
    item.tooltip = `Dev grids Copilot can change:\n${grids.map((g) => `${g.title} (${g.gridId})`).join('\n')}`;
    item.show();
  };
  const timer = setInterval(poll, POLL_MS);
  void poll();
  context.subscriptions.push(item, { dispose: () => clearInterval(timer) });

  context.subscriptions.push(
    vscode.commands.registerCommand('gridStudio.openInGrid', async () => {
      await poll();
      if (!grids.length) return void vscode.window.showInformationMessage('No dev grid is connected. Start the app in development; its grids connect on their own.');
      const pick =
        grids.length === 1
          ? grids[0]
          : (
              await vscode.window.showQuickPick(
                grids.map((g) => ({ label: g.title, description: g.gridId, detail: g.href, grid: g })),
                { placeHolder: 'Open which grid?' },
              )
            )?.grid;
      if (pick) await vscode.env.openExternal(vscode.Uri.parse(pick.href));
    }),
  );
}

export function deactivate() {}
