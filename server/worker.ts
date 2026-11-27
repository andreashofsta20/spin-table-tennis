/* Cloudflare Worker + Durable Object. Deploy with:  cd server && npx wrangler deploy */
import { Lobby, type Conn, type Store } from './lobby';

/* eslint-disable @typescript-eslint/no-explicit-any */
class DOStore implements Store {
  constructor(private s: any) {}
  async get<T>(k: string) {
    return (await this.s.get(k)) as T | undefined;
  }
  async put(k: string, v: unknown) {
    await this.s.put(k, v);
  }
  async list<T>(prefix: string) {
    const m = (await this.s.list({ prefix })) as Map<string, T>;
    return [...m.entries()];
  }
}

export class LobbyDO {
  private lobby: Lobby;
  private n = 0;
  constructor(state: any) {
    this.lobby = new Lobby(new DOStore(state.storage));
  }
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const cors = { 'Access-Control-Allow-Origin': '*' };
    if (url.pathname === '/ratings') return new Response(JSON.stringify(await this.lobby.top()), { headers: { ...cors, 'Content-Type': 'application/json' } });
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('SPIN lobby ok', { headers: cors });
    const pair = new (globalThis as any).WebSocketPair();
    const [client, server] = Object.values(pair) as any[];
    server.accept();
    const conn: Conn = { id: `c${++this.n}`, send: (m) => { try { server.send(m); } catch { /* closed */ } } };
    server.addEventListener('message', (e: any) => void this.lobby.onMessage(conn, String(e.data)));
    const close = () => this.lobby.onClose(conn);
    server.addEventListener('close', close);
    server.addEventListener('error', close);
    return new Response(null, { status: 101, webSocket: client } as any);
  }
}

export default {
  async fetch(req: Request, env: any): Promise<Response> {
    const id = env.LOBBY.idFromName('main');
    return env.LOBBY.get(id).fetch(req);
  },
};
