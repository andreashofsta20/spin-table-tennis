/** Local dev server:  npx tsx server/node.ts  (default port 8787). Production uses server/worker.ts on Cloudflare. */
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { Lobby, MemoryStore, type Conn } from './lobby';

const lobby = new Lobby(new MemoryStore());
const http = createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.url?.startsWith('/ratings')) {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(await lobby.top()));
    return;
  }
  res.end('SPIN lobby ok');
});
const wss = new WebSocketServer({ server: http, path: '/ws' });
let n = 0;
wss.on('connection', (ws) => {
  const conn: Conn = { id: `c${++n}`, send: (m) => ws.readyState === 1 && ws.send(m) };
  ws.on('message', (d) => void lobby.onMessage(conn, d.toString()));
  ws.on('close', () => lobby.onClose(conn));
});
const port = Number(process.env.PORT ?? 8787);
http.listen(port, () => console.log(`SPIN lobby on :${port}`));
