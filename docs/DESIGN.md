# Designsystem – VOLT

Designet ligger som tokens i `src/styles.css` (`:root`) og kan speiles 1:1 som Figma Variables.

## Farger
| Token | Verdi | Bruk |
|---|---|---|
| `--bg` | `#07080D` | Bakgrunn |
| `--surface` | `rgba(16,19,36,.72)` | Glass-paneler |
| `--cyan` | `#22E5FF` | Spiller 1 / primær |
| `--magenta` | `#FF3D9A` | Spiller 2 / bot |
| `--violet` | `#7C5CFF` | Aksent, toggles |
| `--gold` | `#FFD166` | Poeng, rekorder |
| `--text` / `--muted` | `#EEF1FF` / `#8A90B2` | Tekst |
Gradient: cyan → violet → magenta (logo, primærknapper, fartsmåler).

## Typografi
- **Space Grotesk** (variabel) – UI og overskrifter
- **JetBrains Mono** (variabel) – tall, score, tastaturtaster

## Form & bevegelse
- Radius: 28 (paneler), 20 (kort), 16 (knapper), 12 (segmenter)
- Easing: `cubic-bezier(.22,1,.36,1)`; paneler stiger inn 0.55 s, score "bumper" ved poeng
- `prefers-reduced-motion` og egen innstilling slår av animasjon og skjermrystelse

## Spillfølelse (juice)
Ball-hale, glød-sprites, partikler ved treff/mål, sjokkbølge-ringer, skjermrystelse, mål-blink, syntetisert lyd med stereo-panorering, vibrasjon på mobil.

## Figma
Anbefalt oppsett: én side «Tokens» (variabler over), én «Components» (Button, Card, Seg, Toggle, Panel) og én «Screens» (Menu, Difficulty, HUD, Pause, Game Over, Leaderboard, Settings) i 1440×900 og 390×844.
