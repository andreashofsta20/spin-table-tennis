# 🏓 SPIN – 3D table tennis

Physics-based 3D table tennis in the browser. Real spin (topspin, backspin, sidespin that curves the ball), four bot levels, a tournament ladder, a daily challenge and a leaderboard.

## Play
Move the mouse (or drag a finger) to position the paddle and **sweep through the ball** – faster swing = harder shot, the swing direction decides spin and placement. Click / tap / `Space` to toss when serving. `Esc` pauses.

## Modes
- **Tutorial** (shown automatically the first time), **Quick match** vs 4 bot levels, **Tournament** ladder, **Daily challenge** (same seeded bot for everyone)
- **Online 1v1** – ranked with Elo (needs the lobby server, see [`server/README.md`](server/README.md))
- Serve by simply swiping the paddle; aim assist can be turned down for more score.

## Develop
```bash
npm install
npm run dev     # dev server
npm test        # physics, swing model, match rules and lobby tests
npm run server  # local online lobby (ws://127.0.0.1:8787)
npm run build   # typecheck + production build in dist/
```

## Stack
TypeScript · Vite · three.js · WebAudio · Vitest · GitHub Actions + Pages

See [`docs/PLAN.md`](docs/PLAN.md) for architecture and roadmap.
