import { createServer, type IncomingMessage, type Server } from 'node:http';

import { WebSocketServer, type WebSocket } from 'ws';

/** The port dev grids connect to, unless `GRID_MCP_PORT` says otherwise. */
export const BRIDGE_PORT = 7457;

/** What a dev grid says about itself when it connects. */
export interface LiveGrid {
  gridId: string;
  title: string;
  /** The page the grid is on. */
  href: string;
  columns: { id: string; name: string; type?: string }[];
  rowCount: number;
  /** The layout it shows now, unsaved changes included. */
  layout: unknown;
  layoutName?: string;
}

/** Messages a grid sends: who it is, its layout as it changes, and answers to requests. */
type FromGrid = ({ type: 'hello' } & LiveGrid) | { type: 'layout'; layout: unknown; layoutName?: string; rowCount?: number } | { type: 'result'; id: number; result: unknown };

/** Requests the bridge sends a grid. */
export type ToGrid = { type: 'ops'; ops: unknown[]; from: string } | { type: 'check'; expression: string } | { type: 'context'; sample: number };

const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/**
 * Pages allowed to connect: any localhost page by default, or the origins in `GRID_MCP_ORIGINS`
 * (comma-separated, `*` for any port: `http://localhost:*`). A request with no origin (another
 * process on this machine) is allowed; any other page is refused.
 */
export function originAllowed(origin: string | undefined, allow: readonly string[] = []): boolean {
  if (!origin) return true;
  if (!allow.length) return LOCAL.test(origin);
  return allow.some((a) => (a.endsWith(':*') ? origin.startsWith(a.slice(0, -1)) && /^\d+$/.test(origin.slice(a.length - 1)) : origin === a));
}

/**
 * The bridge between the MCP server and dev grids: a WebSocket server on localhost only. Each grid
 * says hello with its id, columns and layout; tools send it operations (shown there as a draft with
 * Apply and Reject), expressions to check, and asks for sample rows. `GET /status` lists the grids,
 * for the VS Code extension's status bar.
 */
export class Bridge {
  private grids = new Map<WebSocket, LiveGrid>();
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  private next = 0;
  private http: Server | null = null;
  private wss: WebSocketServer | null = null;
  /** Why the bridge isn't listening, when it isn't. */
  error: string | null = null;

  constructor(private readonly options: { port?: number; origins?: readonly string[]; timeoutMs?: number } = {}) {}

  get port() {
    const a = this.http?.address();
    return typeof a === 'object' && a ? a.port : (this.options.port ?? BRIDGE_PORT);
  }

  /** Starts listening on 127.0.0.1; resolves false (and sets `error`) when the port is taken. */
  start(): Promise<boolean> {
    const http = createServer((req, res) => {
      if (!originAllowed(req.headers.origin, this.options.origins)) return void res.writeHead(403).end();
      if (req.method === 'GET' && req.url === '/status') {
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ grids: this.list().map(({ gridId, title, href }) => ({ gridId, title, href })) }));
      } else res.writeHead(404).end();
    });
    return new Promise((done) => {
      http.once('error', (e: NodeJS.ErrnoException) => {
        this.error = e.code === 'EADDRINUSE' ? `Port ${this.port} is in use, probably by another Grid Studio server: dev grids connect to that one.` : e.message;
        done(false);
      });
      http.listen(this.options.port ?? BRIDGE_PORT, '127.0.0.1', () => {
        // Made once the port is ours: before, it would re-raise the server's "port in use".
        const wss = new WebSocketServer({ server: http, verifyClient: ({ req }: { req: IncomingMessage }) => originAllowed(req.headers.origin, this.options.origins) });
        wss.on('connection', (ws) => this.connected(ws));
        wss.on('error', () => {});
        this.http = http;
        this.wss = wss;
        done(true);
      });
    });
  }

  async stop() {
    for (const ws of this.grids.keys()) ws.terminate();
    this.wss?.close();
    this.http?.closeAllConnections();
    await new Promise((r) => (this.http ? this.http.close(r) : r(undefined)));
    this.http = null;
  }

  /** The dev grids connected now. */
  list(): LiveGrid[] {
    return [...this.grids.values()];
  }

  /**
   * Sends a request to one grid and waits for its answer: the grid with that id (the only grid when
   * there is one), on that page when several pages have it. It never guesses: a grid open in two
   * pages, or in two tabs of one page, is refused with where it is.
   */
  request(target: { gridId?: string; page?: string }, message: ToGrid): Promise<unknown> {
    const { gridId, page } = target;
    if (!this.http) return Promise.reject(new Error(this.error ?? 'The bridge is not running.'));
    const matches = [...this.grids].filter(([, g]) => (!gridId || g.gridId === gridId) && (!page || g.href === page || g.href.startsWith(page)));
    const where = (list: [WebSocket, LiveGrid][]) => list.map(([, g]) => `${g.gridId} on ${g.href}`).join(', ');
    if (!matches.length) {
      const asked = [gridId, page && `on ${page}`].filter(Boolean).join(' ');
      return Promise.reject(
        new Error(
          asked ? `No dev grid ${asked} is connected. Connected: ${where([...this.grids]) || 'none'}.` : 'No dev grid is connected. Open the app in development; its grids connect on their own.',
        ),
      );
    }
    if (matches.length > 1) {
      const ids = new Set(matches.map(([, g]) => g.gridId));
      const pages = new Set(matches.map(([, g]) => g.href));
      const why =
        ids.size > 1
          ? 'Several grids are connected: say which (gridId)'
          : pages.size > 1
            ? `${gridId ?? [...ids][0]} is open on several pages: say which (page)`
            : `${[...ids][0]} is open in ${matches.length} tabs of ${[...pages][0]}: close the others`;
      return Promise.reject(new Error(`${why}. Connected: ${where(matches)}.`));
    }
    const [[ws]] = matches as [[WebSocket, LiveGrid]];
    const id = ++this.next;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => (this.pending.delete(id), reject(new Error('The grid did not answer in time.'))), this.options.timeoutMs ?? 10_000);
      this.pending.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify({ ...message, id }));
    });
  }

  private connected(ws: WebSocket) {
    ws.on('message', (data) => {
      let msg: FromGrid;
      try {
        msg = JSON.parse(String(data));
      } catch {
        return;
      }
      if (msg.type === 'hello') {
        const { type: _t, ...grid } = msg;
        this.grids.set(ws, grid);
      } else if (msg.type === 'layout') {
        const grid = this.grids.get(ws);
        if (grid) this.grids.set(ws, { ...grid, layout: msg.layout, ...(msg.layoutName && { layoutName: msg.layoutName }), ...(msg.rowCount !== undefined && { rowCount: msg.rowCount }) });
      } else if (msg.type === 'result') {
        const p = this.pending.get(msg.id);
        if (!p) return;
        clearTimeout(p.timer);
        this.pending.delete(msg.id);
        p.resolve(msg.result);
      }
    });
    ws.on('close', () => this.grids.delete(ws));
    ws.on('error', () => this.grids.delete(ws));
  }
}
