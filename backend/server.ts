// ЛВ-113: API аудита баз 1С. Принимает снимки от агента АгентАудита1С (ЛВ-112) и отдаёт их фронтенду.
// Запуск: node server.ts (Node 22.18+ сам убирает типы TypeScript).
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { BaseSummary, Snapshot } from './types.ts';

const PORT = Number(process.env.PORT ?? 8090);
const HOST = process.env.HOST ?? '127.0.0.1';
const DATA = process.env.DATA_DIR ?? join(import.meta.dirname, 'data');
const SCHEMA = 'lavki-audit/1';
const MAX_BODY = 50 * 1024 * 1024;
const CODE = /^[\p{L}\p{N}_-][\p{L}\p{N}._-]{0,99}$/u; // the base code becomes a folder name
const JSON_TYPE = 'application/json; charset=utf-8';

createServer(async (req, res) => {
  try {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    const base = path.match(/^\/api\/bases\/([^/]+)$/);
    if (req.method === 'POST' && path === '/api/audit/snapshots') await receive(req, res);
    else if (req.method === 'GET' && path === '/api/bases') send(res, 200, JSON.stringify(await listBases()), JSON_TYPE);
    else if (req.method === 'GET' && base) await sendLatest(res, decodeURIComponent(base[1]));
    else send(res, 404, 'not found');
  } catch (e) {
    console.error(e);
    send(res, 500, 'internal error');
  }
}).listen(PORT, HOST, () => console.log(`audit api: http://${HOST}:${PORT}  data: ${DATA}`));

function send(res: ServerResponse, status: number, body: string | Buffer, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type }).end(body);
}

// POST /api/audit/snapshots: every snapshot is kept as its own file, the newest one is the current state.
async function receive(req: IncomingMessage, res: ServerResponse) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) return send(res, 413, 'too large');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  let snapshot;
  try {
    snapshot = JSON.parse(text);
  } catch {
    return send(res, 400, 'invalid JSON');
  }
  const problem = check(snapshot);
  if (problem) return send(res, 400, problem);

  const code: string = snapshot.base.code;
  const isNew = (await snapshotFiles(code)).length === 0;
  const dir = join(DATA, code);
  const file = join(dir, new Date().toISOString().replaceAll(':', '-') + '.json');
  await mkdir(dir, { recursive: true });
  await writeFile(file + '.tmp', text);
  await rename(file + '.tmp', file);
  const from = req.headers['x-forwarded-for'] ?? req.socket.remoteAddress; // behind nginx: the client's address
  console.log(`${new Date().toISOString()} ${isNew ? 'new base' : 'update'} ${code} from ${from}`);
  send(res, isNew ? 201 : 200, JSON.stringify({ status: isNew ? 'created' : 'updated', code }), JSON_TYPE);
}

function check(s: any): string | undefined {
  if (s?.schema !== SCHEMA) return `schema: expected "${SCHEMA}"`;
  if (typeof s.base?.code !== 'string' || !CODE.test(s.base.code)) return 'base.code: 1-100 letters, digits, "." "_" "-"';
  const i = s.indicators ?? {};
  const arrays = { organizations: s.organizations, errors: s.errors, documentsByMonth: i.documentsByMonth, manualOperations: i.manualOperations, costAccounts: i.costAccounts, regulatedReports: i.regulatedReports };
  for (const [name, value] of Object.entries(arrays)) if (!Array.isArray(value)) return `${name}: expected an array`;
}

// Snapshot file names of a base, oldest first. The name is the receive time.
async function snapshotFiles(code: string): Promise<string[]> {
  if (!CODE.test(code)) return [];
  const names = await readdir(join(DATA, code)).catch((): string[] => []);
  return names.filter((n) => n.endsWith('.json')).sort();
}

async function listBases(): Promise<BaseSummary[]> {
  const list: BaseSummary[] = [];
  for (const code of await readdir(DATA).catch((): string[] => [])) {
    const last = (await snapshotFiles(code)).at(-1);
    if (!last) continue;
    const s: Snapshot = JSON.parse(await readFile(join(DATA, code, last), 'utf8'));
    const sum = <T,>(rows: T[], f: (r: T) => number) => rows.reduce((a, r) => a + f(r), 0);
    list.push({
      code,
      receivedAt: last.slice(0, -'.json'.length).replace(/T(\d\d)-(\d\d)-/, 'T$1:$2:'),
      organizations: s.organizations.filter((o) => !o.deleted).map(({ name, inn }) => ({ name, inn })),
      documents: sum(s.indicators.documentsByMonth, (r) => r.total),
      unposted: sum(s.indicators.documentsByMonth, (r) => r.unposted),
      manualOperations: sum(s.indicators.manualOperations, (r) => r.count),
      costAccounts: s.indicators.costAccounts.length,
      regulatedReports: sum(s.indicators.regulatedReports, (r) => r.count),
      errors: s.errors.length,
    });
  }
  return list.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
}

async function sendLatest(res: ServerResponse, code: string) {
  const last = (await snapshotFiles(code)).at(-1);
  if (!last) return send(res, 404, 'base not found');
  send(res, 200, await readFile(join(DATA, code, last)), JSON_TYPE);
}
