# VOLT PONG – prosjektplan

## Mål
Et profesjonelt, konkurransepreget Pong-spill som kjører i alle moderne nettlesere (desktop, nettbrett, mobil).

## Krav → løsning
| Krav | Løsning |
|---|---|
| Fungerer i nettleser | Vite + TypeScript, ren Canvas 2D, ingen runtime-avhengigheter |
| Konkurransepreget | Rangerte kamper mot bot (4 nivåer), poengformel, leaderboard |
| Mot bot | `src/game/ai.ts` – prediksjon med refleksjon mot vegger, reaksjonstid og feilmargin per nivå |
| Leaderboard | `src/core/leaderboard.ts` – `LeaderboardProvider`-grensesnitt, lokal implementasjon (localStorage) |
| Ytelse | Fast fysikk-steg 120 Hz + interpolert rendering, forhåndsrendret bakgrunn/sprites, partikkel-pool (typed arrays), auto-kvalitet, DPR-cap |
| Alle enheter | Tastatur, mus, touch (flerberøring i 2P), portrett-modus roterer banen, safe-area, PWA/offline |
| Profft design | Eget designsystem (`docs/DESIGN.md`), glass-UI, neon-palett, selvhostede fonter |
| GitHub | Repo + CI (typecheck, tester, build) + automatisk deploy til GitHub Pages |

## Arkitektur
```
src/
  main.ts            App: livssyklus, UI-kobling, spill-løkke
  core/              audio (WebAudio-synth), input, settings, leaderboard
  game/              constants, game (fysikk/regler), ai, effects, renderer, view
  ui/                skjermer, segmenterte kontroller, formattering
  styles.css         design tokens + komponenter
tests/               Vitest: AI-prediksjon, poeng, simulering
```

## Spillmekanikk
- Bane 1600×900 logiske enheter, skaleres til skjerm. I portrett roteres banen 90°.
- Ballfart 780 px/s, +42 px/s per retur, maks 2000. Treffpunkt på racket styrer vinkel (maks 56°), racketens fart gir spinn.
- Først til 7 (rangert). 2 spillere: 3/5/7/11.
- Score = (poeng·100 + seier 500 + margin·120 + rally·15 + fartsbonus) × vanskelighetsmultiplikator (1 / 1.5 / 2.2 / 3.5).

## Veikart
1. ✅ Kjernespill, bot, 2P, lokal leaderboard, lyd, PWA
2. Global leaderboard (Supabase/Firebase) via `LeaderboardProvider`
3. Online 1v1 (WebSocket / WebRTC)
4. Power-ups, skins, daglige utfordringer
