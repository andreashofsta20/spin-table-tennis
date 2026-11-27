# ⚡ VOLT PONG

Et konkurransepreget neon-Pong som kjører i nettleseren – mot bot, mot en venn, og opp på leaderboardet.

**Spill:** se GitHub Pages-lenken i repoets «About»-felt.

## Funksjoner
- 🤖 Rangerte kamper mot bot – 4 vanskelighetsgrader (Rookie → Volt)
- 👥 2 spillere på samme enhet (tastatur eller touch)
- 🏆 Leaderboard med poengformel, filter per vanskelighetsgrad
- 📱 Responsivt: desktop, nettbrett og mobil (portrett roterer banen)
- 🔊 Syntetisert lyd (WebAudio), vibrasjon, fullskjerm, installerbar PWA
- ⚙️ Auto-kvalitet som senker effekter hvis FPS faller

## Kontroller
| | Spiller 1 | Spiller 2 |
|---|---|---|
| Tastatur | `W` / `S` (i botmodus også `↑` / `↓`) | `↑` / `↓` |
| Mus / touch | Dra / beveg | Dra på egen banehalvdel |
| Pause | `Esc` / `P` | |

## Utvikling
```bash
npm install
npm run dev        # utviklingsserver
npm test           # enhetstester (Vitest)
npm run build      # typecheck + produksjonsbygg til dist/
```

Se `docs/PLAN.md` for arkitektur og `docs/DESIGN.md` for designsystemet.

## Teknologi
TypeScript · Vite · Canvas 2D · WebAudio · Vitest · GitHub Actions + Pages
