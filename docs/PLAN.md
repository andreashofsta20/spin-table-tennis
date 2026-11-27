# SPIN – 3D table tennis

## Vision
A competitive, physics-driven 3D table-tennis game that runs in any modern browser (desktop + mobile).

## Pillars
| Pillar | Implementation |
|---|---|
| Real ball physics | `src/sim/physics.ts` – gravity, drag, Magnus (spin curves the ball), friction-based bounces on table and paddle, net |
| Skill-based swing | `src/sim/swing.ts` – paddle speed/direction → power, angle and spin; tunable aim-assist (Off…High) |
| Opponents | `src/sim/bot.ts` – 4 levels (Rookie → Elite): reaction time, noise, pressure, shot-solver that picks spin & placement |
| Rules | `src/sim/match.ts` – serve/toss, let, faults, first to 11 win-by-2, serve rotation |
| Look | `src/render/world.ts` – three.js, bloom, shadows, neon arena, robot opponent, GPU particles, spin-visible ball |
| Hook | Tournament ladder, daily challenge (seeded bot), XP / levels / paddle colours, global leaderboard |
| Performance | Fixed 480 Hz physics step, quality tiers (auto-downgrade), DPR caps, no external assets |

## Structure
```
src/sim      pure TypeScript game logic (no DOM) – shared with tests and the future server
src/render   three.js scene, particles
src/core     audio (WebAudio synth + generative music), input, profile, leaderboard, settings
src/ui       DOM helpers
tests        Vitest: physics, swing model, match rules
```

## Roadmap
1. ✅ Core game, bots, tournament, daily, local leaderboard, audio, PWA
2. Global leaderboard (Supabase table + edge function, see `supabase/`)
3. ✅ Online 1v1 ranked: host-simulated match + WebSocket relay (`server/`), Elo, mirrored guest view
3b. Server-side validation / spectate / rematch, rating-based matchmaking
4. Replays / slow-motion highlights, more arenas and paddles
