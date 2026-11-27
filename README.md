# 🏓 SPIN – 3D table tennis

Physics-based 3D table tennis in the browser. Real spin (topspin, backspin, sidespin that curves the ball), four bot levels, a tournament ladder, a daily challenge and a leaderboard.

## Play
Move the mouse (or drag a finger) to position the paddle and **sweep through the ball** – faster swing = harder shot, the swing direction decides spin and placement. Click / tap / `Space` to toss when serving. `Esc` pauses.

## Develop
```bash
npm install
npm run dev     # dev server
npm test        # physics, swing model and match-rule tests
npm run build   # typecheck + production build in dist/
```

## Stack
TypeScript · Vite · three.js · WebAudio · Vitest · GitHub Actions + Pages

See [`docs/PLAN.md`](docs/PLAN.md) for architecture and roadmap.
