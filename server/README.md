# SPIN online server

Pairs players, relays match messages between the two clients and keeps Elo ratings. The match itself is simulated by the *host* client; the guest sends paddle input and receives snapshots (mirrored 180° so both players stand at the near end).

## Run locally
```bash
npm run server            # ws://127.0.0.1:8787/ws, ratings at http://127.0.0.1:8787/ratings
npm run dev               # in a second terminal – the client connects automatically on localhost
```
Test with two browser windows (use different browsers/profiles, or `?pid=a1b2c3d4&name=Alice` in dev).

## Deploy (Cloudflare Workers, free plan)
1. Create a free account at cloudflare.com
2. `cd server && npx wrangler login && npx wrangler deploy`
3. Copy the printed URL (`https://spin-lobby.<you>.workers.dev`) and set a GitHub repository **variable** `VITE_WS_URL` to `wss://spin-lobby.<you>.workers.dev/ws`
4. Re-run the "CI & Deploy" workflow – the live game now has online play.

## Protocol
client → server: `join {id,name}`, `leave`, `relay {d}`, `result {winner,forfeit}` (winner 0 = I won)
server → client: `queued`, `matched {role,opp,rating}`, `relay {d}`, `peer-left`, `rating {rating,delta}`
host → guest (relay): snapshot `{t:'s',b,p,o,ph,sc,sv,rl,br,w,tm,ev}` ~30 Hz; guest → host: `{k:'i',x,y,sv}` ~30 Hz
