import '@fontsource-variable/space-grotesk';
import '@fontsource-variable/jetbrains-mono';
import './styles.css';

import { Audio } from './core/audio';
import { Input } from './core/input';
import { LocalLeaderboard, computeScore, makeEntry, type Entry } from './core/leaderboard';
import { loadSettings, saveSettings, type QualitySetting } from './core/settings';
import { DIFFICULTIES, DIFFICULTY_ORDER, STEP, type Difficulty, type Mode } from './game/constants';
import { Game, type MatchResult } from './game/game';
import { Renderer, type Quality } from './game/renderer';
import { View } from './game/view';
import { fmt, formatDate, formatTime } from './ui/format';
import { Screens, makeSeg } from './ui/screens';

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
};

class App {
  private settings = loadSettings();
  private audio = new Audio();
  private board = new LocalLeaderboard();
  private screens = new Screens();

  private canvas = $<HTMLCanvasElement>('game');
  private stage = $('stage');
  private view = new View(this.canvas, this.stage);
  private renderer = new Renderer(this.canvas, this.view);
  private input = new Input(this.view, this.canvas);

  private game!: Game;
  private lastConfig: { mode: Mode; difficulty: Difficulty } = { mode: 'bot', difficulty: 'normal' };
  private quality: Quality = 'high';
  private overTimer = 0;
  private lastEntryId = '';
  private pendingResult: MatchResult | null = null;
  private savedThisMatch = false;

  private acc = 0;
  private last = performance.now();
  private frameAvg = 1 / 60;
  private frameCount = 0;
  private slowWindows = 0;

  private hud = {
    root: $('hud'),
    score: [$('hud-score-0'), $('hud-score-1')] as const,
    name: [$('hud-name-0'), $('hud-name-1')] as const,
    rally: $('hud-rally'),
    speed: $('speed-fill'),
    countdown: $('countdown'),
    lastSpeed: -1,
  };

  start(): void {
    this.applySettings();
    this.bindUi();
    this.startDemo();
    this.resize();
    new ResizeObserver(() => this.resize()).observe(this.stage);
    addEventListener('orientationchange', () => setTimeout(() => this.resize(), 120));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.autoPause();
    });
    addEventListener('keydown', (e) => this.onKey(e));
    requestAnimationFrame((t) => this.frame(t));
    void this.refreshMenu();
    document.documentElement.dataset.ready = 'true';
  }

  // ───────── settings / quality ─────────
  private applySettings(): void {
    const s = this.settings;
    this.audio.enabled = s.sound;
    this.audio.volume = s.volume;
    document.documentElement.classList.toggle('reduce-motion', s.reducedMotion);
    this.setQuality(s.quality === 'auto' ? 'high' : s.quality);
  }

  private setQuality(q: Quality): void {
    this.quality = q;
    this.renderer.quality = q;
    document.documentElement.classList.toggle('low-fx', q === 'low');
    this.resize();
    this.renderer.invalidate();
    this.applyEffectsTuning();
  }

  private applyEffectsTuning(): void {
    if (!this.game) return;
    this.game.effects.density = this.quality === 'high' ? 1 : this.quality === 'medium' ? 0.6 : 0.3;
    this.game.effects.motion = this.settings.reducedMotion ? 0 : 1;
  }

  private resize(): void {
    const cap = this.quality === 'high' ? 2 : this.quality === 'medium' ? 1.5 : 1;
    if (this.view.resize(cap)) this.renderer.invalidate();
  }

  private monitorPerformance(dt: number): void {
    if (this.settings.quality !== 'auto' || this.quality === 'low' || dt > 0.25) return;
    this.frameAvg += (dt - this.frameAvg) * 0.08;
    if (++this.frameCount % 90 !== 0) return;
    if (this.frameAvg > 1 / 38) {
      if (++this.slowWindows >= 2) {
        this.slowWindows = 0;
        this.setQuality(this.quality === 'high' ? 'medium' : 'low');
      }
    } else this.slowWindows = 0;
  }

  // ───────── game lifecycle ─────────
  private buildGame(mode: Mode, difficulty: Difficulty): Game {
    const g = new Game({ mode, difficulty, pointsToWin: this.settings.pointsToWin }, (side) => this.input.command(side));
    this.game = g;
    this.applyEffectsTuning();
    this.input.mode = mode;
    this.input.reset();
    this.acc = 0;
    if (mode !== 'demo') this.wireEvents(g);
    return g;
  }

  private startDemo(): void {
    clearTimeout(this.overTimer);
    this.buildGame('demo', 'normal');
    this.hud.root.hidden = true;
    this.hud.countdown.textContent = '';
  }

  private startMatch(mode: 'bot' | 'local', difficulty: Difficulty): void {
    clearTimeout(this.overTimer);
    this.audio.unlock();
    this.lastConfig = { mode, difficulty };
    this.buildGame(mode, difficulty);
    this.hud.name[0].textContent = mode === 'local' ? 'P1' : this.settings.name || 'YOU';
    this.hud.name[1].textContent = mode === 'local' ? 'P2' : DIFFICULTIES[difficulty].label;
    this.hud.score[0].textContent = this.hud.score[1].textContent = '0';
    this.hud.rally.textContent = '0';
    this.hud.countdown.textContent = '';
    this.hud.root.hidden = false;
    this.screens.show(null);
    this.resize();
  }

  private wireEvents(g: Game): void {
    const vib = (ms: number) => {
      if (this.settings.haptics) navigator.vibrate?.(ms);
    };
    g.events.hit = (side, ratio, x) => {
      this.audio.play('hit', ratio, (x / 1600) * 1.2 - 0.6);
      vib(8);
      void side;
    };
    g.events.wall = (x, ratio) => this.audio.play('wall', ratio, (x / 1600) * 1.2 - 0.6);
    g.events.rally = (n, ratio) => {
      this.hud.rally.textContent = String(n);
      this.hud.lastSpeed = -1;
      void ratio;
    };
    g.events.score = (side, scores) => {
      const el = this.hud.score[side];
      el.textContent = String(scores[side]);
      el.classList.remove('bump');
      void el.offsetWidth;
      el.classList.add('bump');
      this.hud.rally.textContent = '0';
      this.audio.play('score');
      vib(30);
    };
    g.events.countdown = (n) => {
      this.hud.countdown.innerHTML = `<span>${n}</span>`;
      this.audio.play('tick');
    };
    g.events.go = () => {
      this.hud.countdown.innerHTML = '<span class="go">GO</span>';
      this.audio.play('go');
    };
    g.events.over = (result) => {
      const humanWon = result.mode === 'local' || result.winner === 0;
      this.audio.play(humanWon ? 'win' : 'lose');
      vib(80);
      this.overTimer = window.setTimeout(() => this.showOver(result), 1200);
    };
  }

  private autoPause(): void {
    if (this.game.config.mode === 'demo' || this.screens.current !== null) return;
    if (this.game.state === 'over') return;
    this.pause();
  }

  private pause(): void {
    this.game.pause();
    this.screens.show('pause');
  }

  private resume(): void {
    this.screens.show(null);
    this.game.resume();
    this.input.reset();
    this.last = performance.now();
  }

  private toMenu(): void {
    this.screens.show('menu');
    this.startDemo();
    void this.refreshMenu();
  }

  private onKey(e: KeyboardEvent): void {
    if (e.repeat) return;
    const typing = e.target instanceof HTMLInputElement && e.target.type === 'text';
    const cur = this.screens.current;
    if (e.code === 'Escape' || (e.code === 'KeyP' && !typing)) {
      if (cur === null && this.game.config.mode !== 'demo' && this.game.state !== 'over') this.pause();
      else if (cur === 'pause') this.resume();
      else if (cur && cur !== 'menu' && cur !== 'over') this.screens.show('menu');
      else if (cur === 'over') this.toMenu();
    }
  }

  // ───────── frame loop ─────────
  private frame(now: number): void {
    requestAnimationFrame((t) => this.frame(t));
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.monitorPerformance(dt);

    const g = this.game;
    this.acc += dt;
    let steps = 0;
    while (this.acc >= STEP && steps < 14) {
      g.update(STEP);
      this.acc -= STEP;
      steps++;
    }
    if (steps === 14) this.acc = 0;

    const alpha = g.state === 'paused' || g.state === 'over' ? 1 : this.acc / STEP;
    this.renderer.draw(g, alpha, now);

    if (!this.hud.root.hidden) {
      const q = Math.round(g.speedRatio * 100);
      if (q !== this.hud.lastSpeed) {
        this.hud.lastSpeed = q;
        this.hud.speed.style.transform = `scaleX(${q / 100})`;
      }
    }
  }

  // ───────── game over ─────────
  private async showOver(result: MatchResult): Promise<void> {
    this.pendingResult = result;
    this.savedThisMatch = false;
    const ranked = result.mode === 'bot';
    const humanWon = !ranked || result.winner === 0;
    const title = $('over-title');
    $('over-kicker').textContent = ranked ? `Ranked · ${DIFFICULTIES[result.difficulty].label}` : 'Local match';
    title.classList.toggle('lose', !humanWon);
    title.textContent = ranked ? (humanWon ? 'Victory' : 'Defeat') : result.winner === 0 ? 'Player 1 wins' : 'Player 2 wins';
    $('over-final').innerHTML = `<b>${result.scores[0]}</b> – <b>${result.scores[1]}</b> · ${formatTime(result.seconds)}`;

    const wrap = $('over-ranked');
    wrap.hidden = !ranked;
    if (ranked) {
      const b = computeScore(result);
      const rows: [string, string][] = [
        ['Points scored', `+${b.points}`],
        ['Victory bonus', b.win ? `+${b.win}` : '–'],
        ['Winning margin', b.margin ? `+${b.margin}` : '–'],
        [`Longest rally (${result.maxRally})`, `+${Math.min(result.maxRally, 40) * 15}`],
        ['Speed bonus', b.speed ? `+${b.speed}` : '–'],
        [`Difficulty ×${b.multiplier}`, ''],
      ];
      const dl = $('over-breakdown');
      dl.textContent = '';
      for (const [k, v] of rows) {
        const dt = document.createElement('dt');
        dt.textContent = k;
        const dd = document.createElement('dd');
        dd.textContent = v;
        dl.append(dt, dd);
      }
      this.countUp($('over-points'), b.total);
      const input = $<HTMLInputElement>('name-input');
      input.value = this.settings.name;
      $<HTMLButtonElement>('btn-save').disabled = false;
      $('btn-save').textContent = 'Save score';
      $('over-rank').textContent = '';
    }
    this.screens.show('over');
  }

  private countUp(el: HTMLElement, target: number): void {
    const t0 = performance.now();
    const dur = this.settings.reducedMotion ? 1 : 1100;
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / dur);
      el.textContent = fmt.format(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  private async saveScore(): Promise<void> {
    const r = this.pendingResult;
    if (!r || this.savedThisMatch) return;
    this.savedThisMatch = true;
    const name = $<HTMLInputElement>('name-input').value;
    const entry = makeEntry(name, r);
    this.settings.name = entry.name === 'PLAYER' && !name.trim() ? '' : entry.name;
    saveSettings(this.settings);
    await this.board.submit(entry);
    this.lastEntryId = entry.id;
    const all = await this.board.list();
    const overall = all.findIndex((e) => e.id === entry.id) + 1;
    const inDiff = all.filter((e) => e.difficulty === entry.difficulty);
    const rank = inDiff.findIndex((e) => e.id === entry.id) + 1;
    $('over-rank').textContent = `Saved! Rank #${rank} on ${DIFFICULTIES[entry.difficulty].label} · #${overall} overall`;
    $<HTMLButtonElement>('btn-save').disabled = true;
    $('btn-save').textContent = 'Saved ✓';
    this.audio.play('click');
  }

  // ───────── menu / views ─────────
  private async refreshMenu(): Promise<void> {
    const all = await this.board.list();
    const el = $('menu-best');
    el.textContent = '';
    if (all[0]) {
      el.append('Personal best ');
      const b = document.createElement('b');
      b.textContent = `${fmt.format(all[0].score)} pts`;
      el.append(b, ` · ${all[0].name}`);
    } else el.textContent = 'Win a ranked match to get on the board.';
    await this.renderDifficultyCards(all);
  }

  private async renderDifficultyCards(all: Entry[]): Promise<void> {
    const root = $('difficulty-cards');
    root.textContent = '';
    DIFFICULTY_ORDER.forEach((d, i) => {
      const cfg = DIFFICULTIES[d];
      const best = all.find((e) => e.difficulty === d);
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'card';
      card.dataset.d = d;
      const h = document.createElement('h3');
      h.textContent = cfg.label;
      const p = document.createElement('p');
      p.textContent = cfg.blurb;
      const pips = document.createElement('div');
      pips.className = 'pips';
      for (let n = 0; n < 4; n++) {
        const pip = document.createElement('i');
        if (n <= i) pip.className = 'on';
        pips.appendChild(pip);
      }
      const meta = document.createElement('div');
      meta.className = 'meta';
      const mult = document.createElement('span');
      mult.className = 'mult';
      mult.textContent = `×${cfg.multiplier}`;
      const bestEl = document.createElement('span');
      bestEl.className = 'best';
      bestEl.textContent = best ? `★ ${fmt.format(best.score)}` : '';
      meta.append(mult, bestEl);
      card.append(h, p, pips, meta);
      card.addEventListener('click', () => this.startMatch('bot', d));
      root.appendChild(card);
    });
  }

  private lbFilter: Difficulty | 'all' = 'all';

  private async renderLeaderboard(): Promise<void> {
    const list = $('lb-list');
    const all = await this.board.list();
    const rows = (this.lbFilter === 'all' ? all : all.filter((e) => e.difficulty === this.lbFilter)).slice(0, 50);
    list.textContent = '';
    if (!rows.length) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = 'No scores yet. Beat a bot to claim the first spot.';
      list.appendChild(li);
      return;
    }
    rows.forEach((e, i) => {
      const li = document.createElement('li');
      if (e.id === this.lastEntryId) li.className = 'me';
      const rank = document.createElement('span');
      rank.className = 'rank-n';
      rank.textContent = String(i + 1);
      const who = document.createElement('div');
      who.className = 'who';
      const name = document.createElement('b');
      name.textContent = e.name;
      const small = document.createElement('small');
      small.textContent = `${DIFFICULTIES[e.difficulty].label} · ${e.won ? 'W' : 'L'} ${e.playerPoints}–${e.botPoints} · ${formatTime(e.seconds)} · ${formatDate(e.date)}`;
      who.append(name, small);
      const pts = document.createElement('span');
      pts.className = 'pts';
      pts.textContent = fmt.format(e.score);
      li.append(rank, who, pts);
      list.appendChild(li);
    });
  }

  // ───────── DOM wiring ─────────
  private bindUi(): void {
    document.addEventListener('click', (ev) => {
      const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-action], .btn, .back, .card, .icon-btn');
      if (!el) return;
      this.audio.unlock();
      this.audio.play('click');
      const action = el.dataset.action;
      switch (action) {
        case 'goto': {
          const target = el.dataset.target!;
          if (target === 'leaderboard') void this.renderLeaderboard();
          if (target === 'difficulty') void this.refreshMenu();
          this.screens.show(target);
          break;
        }
        case 'start-local':
          this.startMatch('local', 'normal');
          break;
        case 'resume':
          this.resume();
          break;
        case 'restart':
          this.startMatch(this.lastConfig.mode as 'bot' | 'local', this.lastConfig.difficulty);
          break;
        case 'quit':
          this.toMenu();
          break;
      }
    });

    $('btn-pause').addEventListener('click', () => this.pause());

    // points to win
    const pointsSeg = makeSeg($('seg-points'), [3, 5, 7, 11].map((v) => ({ value: v, label: String(v) })), this.settings.pointsToWin, (v) => {
      this.settings.pointsToWin = v;
      saveSettings(this.settings);
    });
    void pointsSeg;

    // leaderboard filter
    makeSeg<string>(
      $('lb-filter'),
      [{ value: 'all', label: 'All' }, ...DIFFICULTY_ORDER.map((d) => ({ value: d as string, label: DIFFICULTIES[d].label }))],
      'all',
      (v) => {
        this.lbFilter = v as Difficulty | 'all';
        void this.renderLeaderboard();
      },
    );

    // settings
    const sound = $<HTMLInputElement>('set-sound');
    const volume = $<HTMLInputElement>('set-volume');
    const haptics = $<HTMLInputElement>('set-haptics');
    const motion = $<HTMLInputElement>('set-motion');
    sound.checked = this.settings.sound;
    volume.value = String(Math.round(this.settings.volume * 100));
    haptics.checked = this.settings.haptics;
    motion.checked = this.settings.reducedMotion;
    const persist = () => saveSettings(this.settings);
    sound.addEventListener('change', () => {
      this.settings.sound = this.audio.enabled = sound.checked;
      persist();
    });
    volume.addEventListener('input', () => {
      this.settings.volume = this.audio.volume = Number(volume.value) / 100;
      persist();
    });
    volume.addEventListener('change', () => this.audio.play('hit', 0.3));
    haptics.addEventListener('change', () => {
      this.settings.haptics = haptics.checked;
      persist();
    });
    motion.addEventListener('change', () => {
      this.settings.reducedMotion = motion.checked;
      document.documentElement.classList.toggle('reduce-motion', motion.checked);
      this.applyEffectsTuning();
      persist();
    });
    makeSeg<QualitySetting>(
      $('seg-quality'),
      [
        { value: 'auto', label: 'Auto' },
        { value: 'high', label: 'High' },
        { value: 'low', label: 'Low' },
      ],
      this.settings.quality,
      (v) => {
        this.settings.quality = v;
        this.setQuality(v === 'auto' ? 'high' : v);
        this.frameAvg = 1 / 60;
        persist();
      },
    );

    const fsBtn = $('btn-fullscreen');
    if (!document.documentElement.requestFullscreen) fsBtn.hidden = true;
    fsBtn.addEventListener('click', () => {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => undefined);
    });

    const reset = $('btn-reset-lb');
    let armTimer = 0;
    reset.addEventListener('click', async () => {
      if (!reset.classList.contains('armed')) {
        reset.classList.add('armed');
        reset.textContent = 'Tap again to confirm';
        armTimer = window.setTimeout(() => {
          reset.classList.remove('armed');
          reset.textContent = 'Reset leaderboard';
        }, 3000);
        return;
      }
      clearTimeout(armTimer);
      reset.classList.remove('armed');
      reset.textContent = 'Leaderboard cleared';
      await this.board.clear();
      void this.refreshMenu();
    });

    $('save-form').addEventListener('submit', (e) => {
      e.preventDefault();
      void this.saveScore();
    });
  }
}

new App().start();

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', () => void navigator.serviceWorker.register('./sw.js').catch(() => undefined));
}
