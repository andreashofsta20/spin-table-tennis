import '@fontsource-variable/space-grotesk';
import '@fontsource-variable/jetbrains-mono';
import './styles.css';

import { Audio } from './core/audio';
import { Input } from './core/input';
import { LocalBoard, RemoteBoard, remoteConfigured, sanitizeName, type Board, type Row, type Submission, type SubmitResult } from './core/leaderboard';
import { THEMES, applyMatch, levelInfo, loadProfile, matchScore, saveProfile, titleFor, type Profile } from './core/profile';
import { loadSettings, saveSettings, type QualitySetting } from './core/settings';
import { World, type Quality } from './render/world';
import { LEVELS } from './sim/bot';
import { Match, type MatchEvent } from './sim/match';
import { mulberry32, dailySeed, todayUTC } from './sim/rng';
import { fmt, dayLabel, formatTime } from './ui/format';
import { Screens, makeSeg } from './ui/screens';

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
};

type Mode = 'quick' | 'tournament' | 'daily';
type Phase = 'menu' | 'play' | 'paused' | 'over';

const OPP_COLOR = ['#3dffa0', '#5fa8ff', '#b57bff', '#ff3d9a'];
const OPP_BLURB = ['Slow feet, soft shots. Perfect to learn spin.', 'Solid returns. Starts to attack.', 'Fast, uses angles and heavy spin.', 'Relentless pace and placement.'];
const ASSIST = [0, 0.3, 0.6, 0.9];
const ASSIST_MULT = [1.25, 1.1, 1, 0.85];
const ASSIST_LABEL = ['Off', 'Low', 'Medium', 'High'];

class App {
  private settings = loadSettings();
  private profile: Profile = loadProfile();
  private audio = new Audio();
  private local = new LocalBoard();
  private remote: Board | null = remoteConfigured ? new RemoteBoard() : null;
  private screens = new Screens();

  private canvas = $<HTMLCanvasElement>('scene');
  private stage = $('stage');
  private world = new World(this.canvas);
  private input = new Input(this.world, this.stage);

  private match!: Match;
  private phase: Phase = 'menu';
  private mode: Mode = 'quick';
  private level = 1;
  private day = todayUTC();
  private quality: Quality = 'high';

  private last = performance.now();
  private frameAvg = 1 / 60;
  private frameCount = 0;
  private slowWindows = 0;
  private overTimer = 0;
  private first = true;
  private result: { sub: Submission; text: string; posted: boolean; won: boolean } | null = null;
  private lastScore = [-1, -1];

  private hud = {
    root: $('hud'),
    s0: $('hud-score-0'),
    s1: $('hud-score-1'),
    n0: $('hud-name-0'),
    n1: $('hud-name-1'),
    rally: $('hud-rally'),
    dot: $('serve-dot'),
    msg: $('msg'),
    shot: $('shot'),
    hint: $('hint'),
  };

  start(): void {
    this.applySettings();
    this.bindUi();
    this.applyTheme();
    this.startAttract();
    this.resize();
    addEventListener('resize', () => this.resize());
    addEventListener('orientationchange', () => setTimeout(() => this.resize(), 150));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.phase === 'play') this.pause();
    });
    addEventListener('keydown', (e) => this.onKey(e));
    this.refreshMenu();
    requestAnimationFrame((t) => this.frame(t));
    document.documentElement.dataset.ready = 'true';
  }

  // ───────── settings ─────────
  private applySettings(): void {
    const s = this.settings;
    this.audio.enabled = s.sound;
    this.audio.volume = s.volume;
    this.audio.musicOn = s.music;
    this.audio.musicVolume = s.musicVolume;
    this.audio.applyVolumes();
    document.documentElement.classList.toggle('reduce-motion', s.reducedMotion);
    this.world.reducedMotion = s.reducedMotion;
    this.setQuality(s.quality === 'auto' ? 'high' : s.quality);
  }

  private setQuality(q: Quality): void {
    this.quality = q;
    document.documentElement.classList.toggle('low-fx', q === 'low');
    this.world.setQuality(q);
  }

  private applyTheme(): void {
    const t = THEMES.find((x) => x.id === this.profile.theme) ?? THEMES[0]!;
    this.world.setTheme(t.color);
    document.documentElement.style.setProperty('--cyan', t.color);
  }

  private resize(): void {
    this.world.resize(innerWidth, innerHeight);
  }

  private monitor(dt: number): void {
    if (this.settings.quality !== 'auto' || this.quality === 'low' || dt > 0.25 || this.phase === 'paused') return;
    this.frameAvg += (dt - this.frameAvg) * 0.06;
    if (++this.frameCount % 150 !== 0) return;
    if (this.frameAvg > 1 / 40) {
      if (++this.slowWindows >= 2) {
        this.slowWindows = 0;
        this.setQuality(this.quality === 'high' ? 'medium' : 'low');
      }
    } else this.slowWindows = 0;
  }

  // ───────── match lifecycle ─────────
  private startAttract(): void {
    clearTimeout(this.overTimer);
    this.match = new Match({ pointsToWin: 11, level: LEVELS[2]!, assist: 0, firstServer: 1, autoPlayer: true });
    this.phase = 'menu';
    this.input.enabled = false;
    this.stage.classList.remove('playing');
    this.hud.root.hidden = true;
    this.hud.hint.hidden = true;
    this.world.clearFx();
    this.world.setOpponentColor('#ff3d9a');
    this.world.drawScore(0, 0, '', '');
    this.audio.intensity = 0.3;
    this.audio.muffle(false);
  }

  private startMatch(mode: Mode, level: number): void {
    clearTimeout(this.overTimer);
    this.audio.unlock();
    this.audio.startMusic();
    this.mode = mode;
    this.level = mode === 'daily' ? 2 : level;
    this.day = todayUTC();
    const rand = mode === 'daily' ? mulberry32(dailySeed(this.day)) : Math.random;
    const first = mode === 'daily' ? 0 : ((Math.random() < 0.5 ? 0 : 1) as 0 | 1);
    this.match = new Match({ pointsToWin: 11, level: LEVELS[this.level]!, assist: ASSIST[this.settings.assist]!, firstServer: first as 0 | 1, rand });
    this.phase = 'play';
    this.result = null;
    this.input.enabled = true;
    this.input.clear();
    this.stage.classList.add('playing');
    this.screens.show(null);
    this.audio.muffle(false);
    this.hud.root.hidden = false;
    this.hud.n0.textContent = this.profile.name || 'YOU';
    this.hud.n1.textContent = LEVELS[this.level]!.name;
    this.lastScore = [-1, -1];
    this.world.clearFx();
    this.world.setOpponentColor(OPP_COLOR[this.level]!);
    this.world.drawScore(0, 0, this.profile.name || 'You', LEVELS[this.level]!.name);
    this.last = performance.now();
    this.updateHud();
    this.say(mode === 'daily' ? `Daily · ${dayLabel(this.day)}` : LEVELS[this.level]!.name, '#fff');
  }

  private pause(): void {
    if (this.phase !== 'play') return;
    this.phase = 'paused';
    this.stage.classList.remove('playing');
    this.screens.show('pause');
    this.audio.muffle(true);
  }

  private resume(): void {
    if (this.phase !== 'paused') return;
    this.phase = 'play';
    this.stage.classList.add('playing');
    this.screens.show(null);
    this.audio.muffle(false);
    this.last = performance.now();
  }

  private toMenu(): void {
    this.startAttract();
    this.screens.show('menu');
    this.refreshMenu();
  }

  private onKey(e: KeyboardEvent): void {
    if (e.repeat) return;
    const typing = e.target instanceof HTMLInputElement && e.target.type === 'text';
    if (e.code === 'Escape' || (e.code === 'KeyP' && !typing)) {
      const cur = this.screens.current;
      if (this.phase === 'play') this.pause();
      else if (this.phase === 'paused') this.resume();
      else if (this.phase === 'menu' && cur && cur !== 'menu') this.screens.show('menu');
      else if (this.phase === 'over') this.toMenu();
    }
  }

  // ───────── frame ─────────
  private frame(now: number): void {
    requestAnimationFrame((t) => this.frame(t));
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.monitor(dt);
    const m = this.match;

    if (this.phase === 'play' || this.phase === 'menu') {
      if (this.phase === 'play') this.input.update(dt, m.player.z);
      m.update(dt, { x: this.input.x, y: this.input.y, serve: this.phase === 'play' && this.input.consumeServe() });
      this.dispatch(m);
      if (this.phase === 'menu' && m.phase === 'over') this.startAttract();
      const target = Math.min(1, 0.2 + m.rally / 18);
      this.audio.intensity += (target - this.audio.intensity) * 0.03;
    }
    if (this.phase !== 'paused') this.world.update(m, dt, now);
    else this.world.update(m, 0.0001, now);
    this.world.render();
    if (this.phase === 'play') this.updateHud();

    if (this.first) {
      this.first = false;
      $('loading').classList.add('done');
      setTimeout(() => $('loading').remove(), 600);
    }
  }

  private dispatch(m: Match): void {
    if (m.events.length === 0) return;
    const quiet = this.phase === 'menu';
    for (const e of m.events) {
      this.world.handle(e, m);
      if (!quiet) this.onEvent(e, m);
    }
    m.events.length = 0;
  }

  private spinLabel(m: Match): string {
    const b = m.ball;
    const dir = b.vz < 0 ? 1 : -1; // topspin when w.x has the sign of -dir
    const top = -b.wx * dir;
    const side = Math.abs(b.wy);
    if (side > 90 && side > Math.abs(b.wx) * 0.8) return 'SIDESPIN';
    if (top > 70) return 'TOPSPIN';
    if (top < -70) return 'BACKSPIN';
    return 'FLAT';
  }

  private onEvent(e: MatchEvent, m: Match): void {
    const pan = (x: number) => Math.max(-1, Math.min(1, x / 1.2));
    switch (e.t) {
      case 'hit': {
        const power = Math.min(1, e.speed / 15);
        this.audio.play(e.speed > 12.5 ? 'smash' : 'hit', power, pan(e.x));
        if (e.side === 0) {
          this.vibrate(12 + power * 20);
          const label = this.spinLabel(m);
          const kmh = Math.round(e.speed * 3.6);
          this.popShot(`${e.speed > 12.5 ? 'SMASH · ' : ''}${kmh} km/h · ${label}`);
        }
        this.hud.hint.hidden = true;
        break;
      }
      case 'bounce':
        this.audio.play('bounce', Math.min(1, e.speed / 8), pan(e.x));
        break;
      case 'net':
        this.audio.play('net');
        break;
      case 'toss':
        this.audio.play('toss');
        this.hud.hint.hidden = true;
        break;
      case 'serve':
        this.audio.play('serve');
        this.hud.dot.style.background = e.server === 0 ? 'var(--cyan)' : 'var(--magenta)';
        this.hud.dot.style.boxShadow = `0 0 12px ${e.server === 0 ? 'var(--cyan)' : 'var(--magenta)'}`;
        this.hud.dot.style.marginLeft = e.server === 0 ? '-24px' : '24px';
        if (e.server === 0 && m.totalPoints < 3) {
          this.hud.hint.textContent = 'Click / tap to toss the ball, then hit it as it falls';
          this.hud.hint.hidden = false;
        } else if (e.server === 0) this.say('Your serve', '#9ff4ff');
        break;
      case 'let':
        this.say('Let – serve again', '#ffd166');
        break;
      case 'point': {
        const mine = e.winner === 0;
        this.audio.play(mine ? 'point' : 'lose');
        this.audio.play('cheer');
        this.vibrate(mine ? 30 : 60);
        this.say(mine ? 'Point!' : e.reason === 'Winner' ? 'Their point' : e.reason, mine ? '#9ff4ff' : '#ff9ac6');
        this.hud.hint.hidden = true;
        break;
      }
      case 'over':
        this.audio.play(e.winner === 0 ? 'win' : 'lose');
        this.overTimer = window.setTimeout(() => this.showOver(), 1400);
        break;
    }
  }

  private vibrate(ms: number): void {
    if (this.settings.haptics && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(ms);
  }

  private say(text: string, color: string): void {
    const h = this.hud.msg;
    h.textContent = '';
    const s = document.createElement('span');
    s.textContent = text;
    s.style.color = color;
    h.appendChild(s);
  }

  private popShot(text: string): void {
    const el = this.hud.shot;
    el.textContent = text;
    el.classList.remove('pop');
    void el.offsetWidth;
    el.classList.add('pop');
  }

  private updateHud(): void {
    const m = this.match;
    const h = this.hud;
    if (m.score[0] !== this.lastScore[0]) {
      h.s0.textContent = String(m.score[0]);
      h.s0.classList.remove('bump');
      void h.s0.offsetWidth;
      h.s0.classList.add('bump');
    }
    if (m.score[1] !== this.lastScore[1]) {
      h.s1.textContent = String(m.score[1]);
      h.s1.classList.remove('bump');
      void h.s1.offsetWidth;
      h.s1.classList.add('bump');
    }
    if (m.score[0] !== this.lastScore[0] || m.score[1] !== this.lastScore[1]) {
      this.lastScore = [m.score[0], m.score[1]];
      this.world.drawScore(m.score[0], m.score[1], this.profile.name || 'You', LEVELS[this.level]!.name);
    }
    h.rally.textContent = `RALLY ${m.rally}`;
  }

  // ───────── results ─────────
  private showOver(): void {
    if (this.phase !== 'play') return;
    const m = this.match;
    const won = m.winner === 0;
    const [pf, pa] = m.score;
    const mult = ASSIST_MULT[this.settings.assist]!;
    const score = Math.round(matchScore(won, pf, pa, m.bestRally, this.level) * mult);
    const gain = applyMatch(this.profile, { mode: this.mode, day: this.day, score, won, pointsFor: pf, pointsAgainst: pa, rally: m.bestRally, opponentLevel: this.level });

    let next = 'Rematch';
    let kicker = this.mode === 'daily' ? `Daily challenge · ${dayLabel(this.day)}` : this.mode === 'tournament' ? `Tournament · ${LEVELS[this.level]!.name}` : `Quick match · ${LEVELS[this.level]!.name}`;
    let title = won ? 'Victory' : 'Defeat';
    if (this.mode === 'tournament') {
      if (won) {
        this.profile.tournamentStage = Math.max(this.profile.tournamentStage, this.level + 1);
        if (this.profile.tournamentStage >= LEVELS.length) {
          this.profile.tournamentStage = 0;
          this.profile.tournamentsWon++;
          title = 'Champion!';
          kicker = 'Tournament complete';
          next = 'New tournament';
        } else next = `Next: ${LEVELS[this.profile.tournamentStage]!.name}`;
      } else {
        this.profile.tournamentStage = 0;
        next = 'Restart ladder';
      }
    }
    saveProfile(this.profile);

    const prevBest = this.mode === 'daily' ? this.profile.dailyBest[this.day] ?? 0 : this.profile.bestScore;
    $('over-kicker').textContent = kicker;
    const t = $('over-title');
    t.textContent = title;
    t.classList.toggle('lose', !won);
    $('over-final').innerHTML = `<b>${pf}</b> – <b>${pa}</b>`;
    this.countUp($('over-score'), score);
    $('over-best').textContent = gain.newBest ? '★ New personal best' : prevBest > score ? `Best ${fmt.format(prevBest)}` : '';
    const stats: [string, string][] = [
      ['Longest rally', String(m.bestRally)], ['Time', formatTime(m.time / 0.7)], ['Assist', ASSIST_LABEL[this.settings.assist]!], ['Multiplier', `×${(({ 0: 1, 1: 1.4, 2: 2, 3: 3 }) as Record<number, number>)[this.level]! * mult}`.replace(/(\.\d)\d+/, '$1')],
    ];
    const dl = $('over-stats');
    dl.textContent = '';
    for (const [k, v] of stats) {
      const w = document.createElement('div');
      const a = document.createElement('dt');
      a.textContent = k;
      const b = document.createElement('dd');
      b.textContent = v;
      w.append(a, b);
      dl.appendChild(w);
    }
    const li = levelInfo(this.profile.xp);
    $('xp-level').textContent = `LV ${li.level} · ${titleFor(li.level)}`;
    $('xp-gained').textContent = `+${gain.gained} XP`;
    const fill = $('xp-fill');
    fill.style.transition = 'none';
    fill.style.transform = 'scaleX(0)';
    void fill.offsetWidth;
    fill.style.transition = '';
    requestAnimationFrame(() => (fill.style.transform = `scaleX(${li.into / li.need})`));
    const un = $('xp-unlock');
    un.hidden = gain.unlocked.length === 0;
    un.textContent = gain.unlocked.length ? `🔓 New paddle colour: ${gain.unlocked.map((x) => x.name).join(', ')}` : '';
    $('btn-next').textContent = next;

    this.result = {
      sub: { name: this.profile.name, score, level: this.level, won, pf, pa, rally: m.bestRally, mode: this.mode, day: this.day, seconds: Math.round(m.time / 0.7) },
      text: `SPIN 🏓 ${this.mode === 'daily' ? `Daily ${this.day}` : LEVELS[this.level]!.name}\n${won ? 'Won' : 'Lost'} ${pf}–${pa} · ${fmt.format(score)} pts · best rally ${m.bestRally}`,
      posted: false,
      won,
    };
    $<HTMLInputElement>('name-input').value = this.profile.name;
    const btn = $<HTMLButtonElement>('btn-save');
    btn.disabled = false;
    btn.textContent = 'Post score';
    $('over-rank').textContent = '';
    this.phase = 'over';
    this.input.enabled = false;
    this.stage.classList.remove('playing');
    this.hud.root.hidden = true;
    this.screens.show('over');
    this.refreshMenu();
    if (this.profile.name) void this.post();
  }

  private countUp(el: HTMLElement, target: number): void {
    const t0 = performance.now();
    const dur = this.settings.reducedMotion ? 1 : 1200;
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / dur);
      el.textContent = fmt.format(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  private async post(): Promise<void> {
    const r = this.result;
    if (!r || r.posted) return;
    r.posted = true;
    const name = sanitizeName($<HTMLInputElement>('name-input').value || this.profile.name);
    this.profile.name = name;
    saveProfile(this.profile);
    r.sub.name = name;
    const btn = $<HTMLButtonElement>('btn-save');
    btn.disabled = true;
    btn.textContent = 'Posting…';
    const localRes = await this.local.submit(r.sub);
    let msg = localRes.rank ? `Device rank #${localRes.rank} of ${localRes.total}` : 'Saved on this device';
    if (this.remote) {
      let res: SubmitResult;
      try {
        res = await this.remote.submit(r.sub);
      } catch {
        res = { ok: false, error: 'offline' };
      }
      if (res.ok) msg = `🌍 Global rank #${res.rank} of ${res.total}${r.sub.mode === 'daily' ? ' today' : ''}`;
      else msg += ` · online post failed (${res.error})`;
    }
    $('over-rank').textContent = msg;
    btn.textContent = 'Posted ✓';
    this.audio.play('point');
  }

  // ───────── menus ─────────
  private async refreshMenu(): Promise<void> {
    const day = todayUTC();
    $('daily-date').textContent = dayLabel(day);
    const best = this.profile.dailyBest[day];
    const parts: string[] = [best ? `Today's best ${fmt.format(best)}` : 'Same opponent for everyone'];
    if (this.profile.streak > 0) parts.push(`🔥 ${this.profile.streak}-day streak`);
    $('daily-sub').textContent = parts.join(' · ');
    $('menu-level').textContent = String(levelInfo(this.profile.xp).level);
    const all = await this.local.top({ scope: 'all', day }, 200);
    this.renderCards($('quick-cards'), all, false);
    this.renderCards($('tour-cards'), all, true);
    const p = this.profile;
    $('tour-note').textContent = p.tournamentsWon ? `🏆 Tournaments won: ${p.tournamentsWon}` : '';
  }

  private renderCards(root: HTMLElement, rows: Row[], tour: boolean): void {
    root.textContent = '';
    const stage = this.profile.tournamentStage;
    LEVELS.forEach((lv, i) => {
      const best = rows.find((r) => r.level === i);
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'card';
      card.dataset.l = String(i);
      const locked = tour && i > stage;
      card.disabled = locked;
      const h = document.createElement('h3');
      h.textContent = lv.name;
      const p = document.createElement('p');
      p.textContent = OPP_BLURB[i]!;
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
      mult.textContent = `×${[1, 1.4, 2, 3][i]}`;
      const b = document.createElement('span');
      b.className = 'best';
      b.textContent = best ? `★ ${fmt.format(best.score)}` : '';
      meta.append(mult, b);
      card.append(h, p, pips, meta);
      if (tour) {
        const st = document.createElement('span');
        st.className = 'state';
        st.textContent = i < stage ? '✓ Beaten' : i === stage ? 'Next' : '🔒';
        card.appendChild(st);
      }
      card.addEventListener('click', () => this.startMatch(tour ? 'tournament' : 'quick', i));
      root.appendChild(card);
    });
  }

  private lbScope: 'daily' | 'all' = 'daily';
  private lbSource: 'global' | 'device' = remoteConfigured ? 'global' : 'device';

  private async renderLeaderboard(): Promise<void> {
    const list = $('lb-list');
    const note = $('lb-note');
    const q = { scope: this.lbScope, day: todayUTC() };
    list.textContent = '';
    const loading = document.createElement('li');
    loading.className = 'empty';
    loading.textContent = 'Loading…';
    list.appendChild(loading);
    let rows: Row[] = [];
    note.textContent = '';
    try {
      const board: Board = this.lbSource === 'global' && this.remote ? this.remote : this.local;
      rows = await board.top(q, 50);
      note.textContent = !this.remote ? 'Showing scores from this device. The global board is not connected yet.' : '';
    } catch {
      note.textContent = 'Could not reach the global leaderboard.';
    }
    list.textContent = '';
    if (!rows.length) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = this.lbScope === 'daily' ? 'No scores yet today. Be the first.' : 'No scores yet.';
      list.appendChild(li);
      return;
    }
    rows.forEach((r, i) => {
      const li = document.createElement('li');
      if (r.name === this.profile.name) li.className = 'me';
      const rank = document.createElement('span');
      rank.className = 'rank-n';
      rank.textContent = String(i + 1);
      const who = document.createElement('div');
      who.className = 'who';
      const name = document.createElement('b');
      name.textContent = r.name;
      const small = document.createElement('small');
      small.textContent = `${LEVELS[r.level]?.name ?? ''} · ${r.won ? 'W' : 'L'} ${r.pf}–${r.pa} · rally ${r.rally}${this.lbScope === 'all' ? ` · ${r.mode === 'daily' ? dayLabel(r.day) : r.mode}` : ''}`;
      who.append(name, small);
      const pts = document.createElement('span');
      pts.className = 'pts';
      pts.textContent = fmt.format(r.score);
      li.append(rank, who, pts);
      list.appendChild(li);
    });
  }

  private renderProfile(): void {
    const p = this.profile;
    const li = levelInfo(p.xp);
    $('prof-badge').textContent = String(li.level);
    $('t-prof').textContent = p.name || 'Player';
    $('prof-title').textContent = titleFor(li.level);
    $('prof-fill').style.transform = `scaleX(${li.into / li.need})`;
    $('prof-xp').textContent = `${li.into} / ${li.need} XP to level ${li.level + 1}`;
    $<HTMLInputElement>('prof-name').value = p.name;
    const stats: [string, string][] = [
      ['Matches', String(p.matches)], ['Wins', String(p.wins)], ['Best score', fmt.format(p.bestScore)],
      ['Best rally', String(p.bestRally)], ['Trophies', String(p.tournamentsWon)], ['Streak', `${p.streak}d`],
    ];
    const dl = $('prof-stats');
    dl.textContent = '';
    for (const [k, v] of stats) {
      const w = document.createElement('div');
      const a = document.createElement('dt');
      a.textContent = k;
      const b = document.createElement('dd');
      b.textContent = v;
      w.append(a, b);
      dl.appendChild(w);
    }
    const sw = $('swatches');
    sw.textContent = '';
    for (const t of THEMES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'swatch';
      b.style.setProperty('--c', t.color);
      b.disabled = li.level < t.level;
      b.setAttribute('aria-pressed', String(p.theme === t.id));
      const dot = document.createElement('i');
      const label = document.createElement('span');
      label.textContent = li.level < t.level ? `Lv ${t.level}` : t.name;
      b.append(dot, label);
      b.addEventListener('click', () => {
        p.theme = t.id;
        saveProfile(p);
        this.applyTheme();
        this.renderProfile();
      });
      sw.appendChild(b);
    }
  }

  // ───────── DOM wiring ─────────
  private bindUi(): void {
    document.addEventListener('click', (ev) => {
      const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-action], .btn, .back, .icon-btn');
      if (!el) return;
      this.audio.unlock();
      this.audio.startMusic();
      this.audio.play('click');
      switch (el.dataset.action) {
        case 'goto': {
          const target = el.dataset.target!;
          if (target === 'leaderboard') void this.renderLeaderboard();
          if (target === 'profile') this.renderProfile();
          if (target === 'quick' || target === 'tournament') void this.refreshMenu();
          this.screens.show(target);
          break;
        }
        case 'play-daily':
          this.startMatch('daily', 2);
          break;
        case 'resume':
          this.resume();
          break;
        case 'restart':
          this.startMatch(this.mode, this.level);
          break;
        case 'next': {
          if (this.mode === 'tournament') this.startMatch('tournament', Math.min(this.profile.tournamentStage, LEVELS.length - 1));
          else this.startMatch(this.mode, this.level);
          break;
        }
        case 'quit':
          this.toMenu();
          break;
      }
    });

    $('btn-pause').addEventListener('click', () => this.pause());
    makeSeg<string>($('lb-scope'), [{ value: 'daily', label: 'Today' }, { value: 'all', label: 'All time' }], this.lbScope, (v) => {
      this.lbScope = v as 'daily' | 'all';
      void this.renderLeaderboard();
    });
    const src = $('lb-source');
    if (this.remote) {
      makeSeg<string>(src, [{ value: 'global', label: 'Global' }, { value: 'device', label: 'This device' }], this.lbSource, (v) => {
        this.lbSource = v as 'global' | 'device';
        void this.renderLeaderboard();
      });
    } else src.hidden = true;

    $('prof-name').addEventListener('change', (e) => {
      const v = (e.target as HTMLInputElement).value.trim();
      this.profile.name = v ? sanitizeName(v) : '';
      saveProfile(this.profile);
      this.renderProfile();
    });
    $('save-form').addEventListener('submit', (e) => {
      e.preventDefault();
      void this.post();
    });
    $('btn-share').addEventListener('click', async () => {
      if (!this.result) return;
      const text = `${this.result.text}\n${location.href.split('#')[0]}`;
      try {
        if (navigator.share) await navigator.share({ text });
        else {
          await navigator.clipboard.writeText(text);
          $('btn-share').textContent = 'Copied ✓';
          setTimeout(() => ($('btn-share').textContent = 'Share'), 1600);
        }
      } catch {
        /* cancelled */
      }
    });

    const s = this.settings;
    const persist = () => saveSettings(s);
    const bindCheck = (id: string, get: () => boolean, set: (v: boolean) => void) => {
      const el = $<HTMLInputElement>(id);
      el.checked = get();
      el.addEventListener('change', () => {
        set(el.checked);
        persist();
        this.audio.applyVolumes();
      });
    };
    const bindRange = (id: string, get: () => number, set: (v: number) => void) => {
      const el = $<HTMLInputElement>(id);
      el.value = String(Math.round(get() * 100));
      el.addEventListener('input', () => {
        set(Number(el.value) / 100);
        persist();
        this.audio.applyVolumes();
      });
    };
    bindCheck('set-sound', () => s.sound, (v) => (s.sound = this.audio.enabled = v));
    bindRange('set-volume', () => s.volume, (v) => (s.volume = this.audio.volume = v));
    bindCheck('set-music', () => s.music, (v) => (s.music = this.audio.musicOn = v));
    bindRange('set-music-volume', () => s.musicVolume, (v) => (s.musicVolume = this.audio.musicVolume = v));
    bindCheck('set-haptics', () => s.haptics, (v) => (s.haptics = v));
    bindCheck('set-motion', () => s.reducedMotion, (v) => {
      s.reducedMotion = v;
      document.documentElement.classList.toggle('reduce-motion', v);
      this.world.reducedMotion = v;
    });
    makeSeg<number>($('seg-assist'), ASSIST_LABEL.map((label, value) => ({ value, label })), s.assist, (v) => {
      s.assist = v as 0 | 1 | 2 | 3;
      persist();
    });
    makeSeg<QualitySetting>($('seg-quality'), [{ value: 'auto', label: 'Auto' }, { value: 'high', label: 'High' }, { value: 'low', label: 'Low' }], s.quality, (v) => {
      s.quality = v;
      this.setQuality(v === 'auto' ? 'high' : v);
      this.frameAvg = 1 / 60;
      persist();
    });
    const fs = $('btn-fullscreen');
    if (!document.documentElement.requestFullscreen) fs.hidden = true;
    fs.addEventListener('click', () => {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => undefined);
    });
    const reset = $('btn-reset');
    let armed = 0;
    reset.addEventListener('click', () => {
      if (!reset.classList.contains('armed')) {
        reset.classList.add('armed');
        reset.textContent = 'Tap again to confirm';
        armed = window.setTimeout(() => {
          reset.classList.remove('armed');
          reset.textContent = 'Reset device data';
        }, 3000);
        return;
      }
      clearTimeout(armed);
      try {
        for (const k of Object.keys(localStorage)) if (k.startsWith('spin:')) localStorage.removeItem(k);
      } catch {
        /* ignore */
      }
      location.reload();
    });
  }
}

const app = new App();
app.start();
if (import.meta.env.DEV) (window as unknown as { __app: App }).__app = app;

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', () => void navigator.serviceWorker.register('./sw.js').catch(() => undefined));
}
