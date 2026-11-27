import '@fontsource-variable/space-grotesk';
import '@fontsource-variable/jetbrains-mono';
import './styles.css';

import { Audio } from './core/audio';
import { Input } from './core/input';
import { LocalBoard, RemoteBoard, remoteConfigured, sanitizeName, type Board, type Row, type Submission, type SubmitResult } from './core/leaderboard';
import { THEMES, applyRun, levelInfo, loadProfile, saveProfile, titleFor, type Profile } from './core/profile';
import { loadSettings, saveSettings, type QualitySetting } from './core/settings';
import { Renderer, type Quality } from './render/renderer';
import { PAL } from './render/fx';
import { View } from './render/view';
import { botChoose, botInput } from './sim/bot';
import { ARENA, Ev, Kind, SIM_VERSION, TPS } from './sim/constants';
import { Recorder, encodeReplay } from './sim/replay';
import { dailySeed, todayUTC } from './sim/rng';
import { Sim } from './sim/sim';
import { OVERLOAD, UPGRADES } from './sim/upgrades';
import { fmt, dayLabel, formatTime } from './ui/format';
import { HEART, ICONS } from './ui/icons';
import { Screens, makeSeg } from './ui/screens';

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
};

type Phase = 'menu' | 'play' | 'choose' | 'paused' | 'dying' | 'over';
type RunMode = 'daily' | 'free';

const STEP_MS = 1000 / TPS;
const KIND_COL = [PAL.drifter, PAL.swarmer, PAL.dasher, PAL.tank, PAL.shooter, PAL.boss];

class App {
  private settings = loadSettings();
  private profile: Profile = loadProfile();
  private audio = new Audio();
  private local = new LocalBoard();
  private remote: Board | null = remoteConfigured ? new RemoteBoard() : null;
  private screens = new Screens();

  private canvas = $<HTMLCanvasElement>('game');
  private stage = $('stage');
  private view = new View(this.canvas, this.stage);
  private renderer = new Renderer(this.canvas, this.view);
  private input = new Input(this.view, this.stage);

  private sim!: Sim;
  private rec: Recorder | null = null;
  private phase: Phase = 'menu';
  private runMode: RunMode = 'daily';
  private runDay = todayUTC();
  private quality: Quality = 'high';

  private acc = 0;
  private last = performance.now();
  private hitStop = 0;
  private attractRestart = 0;
  private frameAvg = 1 / 60;
  private frameCount = 0;
  private slowWindows = 0;
  private overTimer = 0;
  private shootTick = 0;
  private gemChain = 0;
  private gemChainAt = 0;
  private killSfx = 0;

  private result: { sub: Submission; text: string; posted: boolean } | null = null;

  private hud = {
    root: $('hud'),
    hearts: $('hearts'),
    score: $('hud-score'),
    mult: $('hud-mult'),
    time: $('hud-time'),
    level: $('hud-level'),
    xp: $('xpfill'),
    boss: $('bossbar'),
    bossFill: $('bossfill'),
    banner: $('banner'),
    hurt: $('hurt'),
    stick: $('stick'),
    dash: $<HTMLButtonElement>('btn-dash'),
    lastHp: -1,
    lastMax: -1,
    lastScore: -1,
    lastMult: '',
    lastTime: -1,
    lastLevel: -1,
    lastCd: -1,
  };

  start(): void {
    this.applySettings();
    this.bindUi();
    this.applyTheme();
    this.startAttract();
    this.resize();
    new ResizeObserver(() => this.resize()).observe(this.stage);
    addEventListener('orientationchange', () => setTimeout(() => this.resize(), 150));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.phase === 'play') this.pause();
    });
    addEventListener('keydown', (e) => this.onKey(e));
    this.refreshMenu();
    requestAnimationFrame((t) => this.frame(t));
    void this.flushPending();
    document.documentElement.dataset.ready = 'true';
  }

  // ───────── settings / quality / theme ─────────
  private applySettings(): void {
    const s = this.settings;
    this.audio.enabled = s.sound;
    this.audio.volume = s.volume;
    this.audio.musicOn = s.music;
    this.audio.musicVolume = s.musicVolume;
    this.audio.applyVolumes();
    document.documentElement.classList.toggle('reduce-motion', s.reducedMotion);
    this.setQuality(s.quality === 'auto' ? 'high' : s.quality);
    this.renderer.fx.motion = s.reducedMotion ? 0 : 1;
  }

  private setQuality(q: Quality): void {
    this.quality = q;
    this.renderer.quality = q;
    this.renderer.fx.density = q === 'high' ? 1 : q === 'medium' ? 0.6 : 0.3;
    document.documentElement.classList.toggle('low-fx', q === 'low');
    this.resize();
    this.renderer.invalidate();
  }

  private applyTheme(): void {
    const t = THEMES.find((x) => x.id === this.profile.theme) ?? THEMES[0]!;
    this.renderer.theme = t.color;
    this.renderer.invalidate();
    document.documentElement.style.setProperty('--cyan', t.color);
  }

  private resize(): void {
    const cap = this.quality === 'high' ? 2 : this.quality === 'medium' ? 1.5 : 1;
    if (this.view.resize(cap)) this.renderer.invalidate();
  }

  private monitor(dt: number): void {
    if (this.settings.quality !== 'auto' || this.quality === 'low' || dt > 0.25 || this.phase === 'paused') return;
    this.frameAvg += (dt - this.frameAvg) * 0.08;
    if (++this.frameCount % 120 !== 0) return;
    if (this.frameAvg > 1 / 38) {
      if (++this.slowWindows >= 2) {
        this.slowWindows = 0;
        this.setQuality(this.quality === 'high' ? 'medium' : 'low');
      }
    } else this.slowWindows = 0;
  }

  // ───────── run lifecycle ─────────
  private startAttract(): void {
    this.sim = new Sim((Math.random() * 4294967296) >>> 0);
    this.rec = null;
    this.phase = 'menu';
    this.input.enabled = false;
    this.hud.root.hidden = true;
    this.hud.dash.hidden = true;
    this.hud.boss.hidden = true;
    this.renderer.fx.clear();
    this.renderer.resetTrail();
    this.acc = 0;
    this.attractRestart = 0;
    this.audio.intensity = 0.3;
    this.audio.muffle(false);
  }

  private startRun(mode: RunMode): void {
    clearTimeout(this.overTimer);
    this.audio.unlock();
    this.audio.startMusic();
    this.runMode = mode;
    this.runDay = todayUTC();
    const seed = mode === 'daily' ? dailySeed(this.runDay) : crypto.getRandomValues(new Uint32Array(1))[0]!;
    this.sim = new Sim(seed);
    if (import.meta.env.DEV && location.search.includes('power')) {
      for (const [id, lv] of [['twin', 2], ['orbit', 3], ['nova', 2], ['arc', 2], ['pierce', 2], ['rapid', 2]] as const) this.sim.debugGrant(id, lv);
    }
    this.rec = new Recorder();
    this.phase = 'play';
    this.result = null;
    this.input.reset();
    this.input.enabled = true;
    this.renderer.fx.clear();
    this.renderer.resetTrail();
    this.hud.root.hidden = false;
    this.hud.boss.hidden = true;
    this.hud.lastHp = this.hud.lastMax = this.hud.lastScore = this.hud.lastTime = this.hud.lastLevel = this.hud.lastCd = -1;
    this.hud.lastMult = '';
    this.hud.hurt.classList.remove('on');
    this.screens.show(null);
    this.audio.muffle(false);
    this.acc = 0;
    this.hitStop = 0;
    this.last = performance.now();
    const coarse = matchMedia('(pointer: coarse)').matches;
    this.hud.dash.hidden = !coarse;
    this.resize();
    this.banner(mode === 'daily' ? `Daily · ${dayLabel(this.runDay)}` : 'Free run', '#fff');
  }

  private pause(): void {
    if (this.phase !== 'play') return;
    this.phase = 'paused';
    this.input.reset();
    this.screens.show('pause');
    this.audio.muffle(true);
  }

  private resume(): void {
    if (this.phase !== 'paused') return;
    this.phase = 'play';
    this.screens.show(null);
    this.audio.muffle(false);
    this.last = performance.now();
    this.acc = 0;
  }

  private toMenu(): void {
    clearTimeout(this.overTimer);
    this.startAttract();
    this.screens.show('menu');
    this.refreshMenu();
  }

  private onKey(e: KeyboardEvent): void {
    if (e.repeat) return;
    const typing = e.target instanceof HTMLInputElement && e.target.type === 'text';
    if (this.phase === 'choose') {
      const n = Number(e.key);
      if (n >= 1 && n <= 3) this.pick(n - 1);
      return;
    }
    if (e.code === 'Escape' || (e.code === 'KeyP' && !typing)) {
      const cur = this.screens.current;
      if (this.phase === 'play') this.pause();
      else if (this.phase === 'paused') this.resume();
      else if (this.phase === 'menu' && cur && cur !== 'menu') this.screens.show('menu');
      else if (this.phase === 'over') this.toMenu();
    }
    if (e.code === 'Enter' && !typing && this.phase === 'menu' && this.screens.current === 'menu') this.startRun('daily');
  }

  // ───────── frame loop ─────────
  private frame(now: number): void {
    requestAnimationFrame((t) => this.frame(t));
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.monitor(dt);

    const sim = this.sim;
    const live = this.phase === 'play' || this.phase === 'menu';
    if (live) {
      if (this.hitStop > 0) this.hitStop -= dt * 1000;
      else {
        this.acc += dt * 1000;
        let n = 0;
        while (this.acc >= STEP_MS && n < 6 && sim.state === 'play') {
          this.stepOnce();
          this.acc -= STEP_MS;
          n++;
        }
        if (n === 6) this.acc = 0;
      }
    }

    if (this.phase === 'menu') {
      if (sim.state === 'choose') sim.choose(botChoose(sim));
      if (sim.state === 'dead' && !this.attractRestart) this.attractRestart = now + 1800;
      if (this.attractRestart && now > this.attractRestart) this.startAttract();
    } else if (this.phase === 'play') {
      if (sim.state === 'choose') {
        if (import.meta.env.DEV && location.search.includes('auto')) {
          const c = botChoose(sim);
          this.rec!.choose(sim.tick, c);
          sim.choose(c);
        } else this.openLevelUp();
      } else if (sim.state === 'dead') this.onDeath();
    }

    this.handleEvents();
    if (this.phase !== 'paused' && this.phase !== 'choose') this.renderer.fx.update(dt);
    if (this.renderer.flash > 0) this.renderer.flash = Math.max(0, this.renderer.flash - dt * 4);

    const alpha = sim.state === 'play' && live ? Math.min(1, this.acc / STEP_MS) : 1;
    this.renderer.draw(sim, alpha, now);
    if (!this.hud.root.hidden) this.updateHud();
    this.updateStick();

    if (this.phase === 'play' || this.phase === 'menu') {
      const target = Math.min(1, 0.14 + sim.time / 400 + sim.enemies.length / 170);
      this.audio.intensity += (target - this.audio.intensity) * 0.02;
    }
  }

  private stepOnce(): void {
    const sim = this.sim;
    const p = sim.player;
    if (this.phase === 'menu') {
      sim.step(botInput(sim));
      return;
    }
    const f = import.meta.env.DEV && location.search.includes('auto') ? botInput(sim) : this.input.poll(p.x, p.y);
    this.rec!.input(sim.tick, f);
    sim.step(f);
  }

  // ───────── events → fx / audio ─────────
  private handleEvents(): void {
    const sim = this.sim;
    const evs = sim.evs;
    if (evs.length === 0) return;
    const quiet = this.phase === 'menu';
    const fx = this.renderer.fx;
    let hits = 0;
    let arcs = 0;
    const now = performance.now();
    for (let i = 0; i < evs.length; i += 5) {
      const t = evs[i]!;
      const x = evs[i + 1]!;
      const y = evs[i + 2]!;
      const a = evs[i + 3]!;
      const b = evs[i + 4]!;
      const pan = (x / ARENA) * 1.6 - 0.8;
      switch (t) {
        case Ev.Shoot:
          if (!quiet && ++this.shootTick % 2 === 0) this.audio.play('shoot', 0, pan * 0.5);
          break;
        case Ev.Hit:
          fx.burst(x, y, 3, 150, KIND_COL[a]!, 0.3);
          if (!quiet && hits++ < 2) this.audio.play('hit', 0, pan);
          break;
        case Ev.Blade:
          fx.burst(x, y, 3, 140, PAL.theme, 0.25);
          break;
        case Ev.Kill: {
          const big = a === Kind.Tank || a === Kind.Boss;
          fx.burst(x, y, big ? 34 : a === Kind.Swarmer ? 6 : 14, big ? 420 : 260, KIND_COL[a]!, big ? 0.8 : 0.5);
          if (a !== Kind.Swarmer) fx.ring(x, y, big ? 110 : 52, KIND_COL[a]!, big ? 2.5 : 4);
          if (big) fx.addShake(0.35);
          if (!quiet && this.killSfx++ < 3) this.audio.play('kill', sim.combo, pan);
          if (big && !quiet) this.hitStop = Math.max(this.hitStop, 45);
          break;
        }
        case Ev.Hurt:
          fx.addShake(0.9);
          fx.burst(x, y, 26, 360, PAL.white, 0.6);
          fx.ring(x, y, 140, PAL.ebullet, 3);
          if (!quiet) {
            this.audio.play('hurt');
            this.hud.hurt.classList.remove('on');
            void this.hud.hurt.offsetWidth;
            this.hud.hurt.classList.add('on');
            this.vibrate(70);
            this.hitStop = Math.max(this.hitStop, 70);
          }
          break;
        case Ev.Gem:
          if (!quiet) {
            this.gemChain = now - this.gemChainAt < 350 ? this.gemChain + 1 : 0;
            this.gemChainAt = now;
            this.audio.play('gem', this.gemChain, pan);
          }
          break;
        case Ev.LevelUp:
          if (!quiet) {
            this.audio.play('levelup');
            this.vibrate(25);
          }
          fx.ring(sim.player.x, sim.player.y, 320, PAL.gem, 2.2);
          break;
        case Ev.Choose:
          if (!quiet) this.audio.play('choose');
          break;
        case Ev.Dash:
          fx.ring(x, y, 70, PAL.theme, 5);
          fx.burst(x, y, 10, 200, PAL.theme, 0.35);
          if (!quiet) this.audio.play('dash');
          break;
        case Ev.Nova:
          fx.ring(x, y, a, PAL.theme, 2.4);
          fx.ring(x, y, a * 0.7, PAL.white, 3);
          fx.addShake(0.3);
          if (!quiet) this.audio.play('nova');
          break;
        case Ev.Arc:
          fx.bolt(x, y, a, b);
          if (!quiet && arcs++ < 1) this.audio.play('arc', 0, pan);
          break;
        case Ev.BossWarn:
          if (!quiet) {
            this.banner('⚠ Hive Core incoming', '#ff2e63');
            this.audio.play('bossWarn');
          }
          break;
        case Ev.BossSpawn:
          fx.ring(x, y, 400, PAL.boss, 1.6);
          fx.addShake(0.7);
          break;
        case Ev.BossDead:
          fx.burst(x, y, 90, 700, PAL.boss, 1.1);
          fx.ring(x, y, 520, PAL.white, 1.4);
          fx.addShake(1);
          if (!quiet) {
            this.audio.play('bossDead');
            this.banner('Core destroyed', '#ffd166');
            this.hitStop = Math.max(this.hitStop, 160);
          }
          break;
        case Ev.Death:
          fx.burst(x, y, 120, 650, PAL.theme, 1.2);
          fx.ring(x, y, 420, PAL.theme, 1.6);
          fx.addShake(1);
          break;
        case Ev.Heal:
        case Ev.Heart:
          fx.ring(x, y, 80, PAL.heart, 3);
          if (!quiet) this.audio.play('heal');
          break;
        case Ev.Minute:
          if (!quiet) {
            this.banner(`${a} min survived`, '#fff');
            this.audio.play('minute');
          }
          break;
      }
    }
    this.killSfx = 0;
    evs.length = 0;
  }

  private vibrate(ms: number): void {
    if (this.settings.haptics) navigator.vibrate?.(ms);
  }

  private banner(text: string, color: string): void {
    this.hud.banner.innerHTML = '';
    const span = document.createElement('span');
    span.textContent = text;
    span.style.color = color;
    this.hud.banner.appendChild(span);
  }

  // ───────── HUD ─────────
  private updateHud(): void {
    const sim = this.sim;
    const h = this.hud;
    const p = sim.player;
    if (p.hp !== h.lastHp || p.maxHp !== h.lastMax) {
      const lost = p.hp < h.lastHp;
      h.hearts.textContent = '';
      for (let i = 0; i < p.maxHp; i++) {
        const w = document.createElement('span');
        w.innerHTML = HEART;
        const svg = w.firstElementChild as SVGElement;
        if (i >= p.hp) svg.classList.add('off');
        if (lost && i === p.hp) svg.classList.add('pop');
        h.hearts.appendChild(svg);
      }
      h.lastHp = p.hp;
      h.lastMax = p.maxHp;
    }
    if (sim.score !== h.lastScore) {
      h.lastScore = sim.score;
      h.score.textContent = fmt.format(sim.score);
    }
    const m = `×${sim.multiplier.toFixed(1)}`;
    if (m !== h.lastMult) {
      h.lastMult = m;
      h.mult.textContent = m;
      h.mult.classList.toggle('hot', sim.combo >= 10);
      h.mult.classList.remove('bump');
      void h.mult.offsetWidth;
      h.mult.classList.add('bump');
    }
    const sec = Math.floor(sim.time);
    if (sec !== h.lastTime) {
      h.lastTime = sec;
      h.time.textContent = formatTime(sec);
    }
    if (sim.level !== h.lastLevel) {
      h.lastLevel = sim.level;
      h.level.textContent = `LV ${sim.level}`;
    }
    h.xp.style.transform = `scaleX(${Math.min(1, sim.xp / sim.xpNeed).toFixed(3)})`;

    if (this.renderer.bossBar >= 0) {
      h.boss.hidden = false;
      h.bossFill.style.transform = `scaleX(${Math.max(0, this.renderer.bossBar).toFixed(3)})`;
    } else if (!h.boss.hidden) h.boss.hidden = true;

    if (!h.dash.hidden) {
      const cd = p.dashCd === 0 ? 1 : 1 - p.dashCd / sim.dashCdMax;
      const q = Math.round(cd * 50);
      if (q !== h.lastCd) {
        h.lastCd = q;
        h.dash.style.setProperty('--cd', String(q / 50));
        h.dash.style.opacity = cd >= 1 ? '1' : '0.7';
      }
    }
  }

  private updateStick(): void {
    const s = this.input.stick;
    const el = this.hud.stick;
    if (s.active && this.phase === 'play') {
      el.hidden = false;
      el.style.left = `${s.ox}px`;
      el.style.top = `${s.oy}px`;
      let dx = s.x - s.ox;
      let dy = s.y - s.oy;
      const l = Math.sqrt(dx * dx + dy * dy);
      if (l > 44) {
        dx = (dx / l) * 44;
        dy = (dy / l) * 44;
      }
      (el.firstElementChild as HTMLElement).style.transform = `translate(${dx}px, ${dy}px)`;
    } else if (!el.hidden) el.hidden = true;
  }

  // ───────── level up ─────────
  private openLevelUp(): void {
    this.phase = 'choose';
    this.input.reset();
    this.audio.muffle(true);
    const sim = this.sim;
    const root = $('up-cards');
    root.textContent = '';
    $('up-kicker').textContent = `Level ${sim.level}`;
    sim.offers.forEach((id, i) => {
      const def = id < 0 ? OVERLOAD : UPGRADES[id]!;
      const lv = id < 0 ? 0 : sim.ups[id]!;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'card';
      const icon = document.createElement('div');
      icon.className = 'icon';
      icon.innerHTML = ICONS[def.icon] ?? '';
      const h = document.createElement('h3');
      h.textContent = def.name;
      const p = document.createElement('p');
      p.textContent = def.desc(lv + 1);
      const key = document.createElement('span');
      key.className = 'key';
      key.textContent = String(i + 1);
      card.append(key, icon, h, p);
      if (id >= 0) {
        const pips = document.createElement('div');
        pips.className = 'pips';
        for (let n = 0; n < def.max; n++) {
          const pip = document.createElement('i');
          if (n < lv) pip.className = 'on';
          else if (n === lv) pip.className = 'next';
          pips.appendChild(pip);
        }
        card.appendChild(pips);
      }
      card.addEventListener('click', (e) => {
        e.stopPropagation();
        this.pick(i);
      });
      root.appendChild(card);
    });
    this.screens.show('levelup');
  }

  private pick(i: number): void {
    if (this.phase !== 'choose') return;
    const sim = this.sim;
    this.rec!.choose(sim.tick, i);
    if (!sim.choose(i)) return;
    if (sim.state === 'choose') {
      this.openLevelUp();
      return;
    }
    this.phase = 'play';
    this.screens.show(null);
    this.audio.muffle(false);
    this.last = performance.now();
    this.acc = 0;
  }

  // ───────── death / results ─────────
  private onDeath(): void {
    this.phase = 'dying';
    this.input.enabled = false;
    this.input.reset();
    this.hud.boss.hidden = true;
    this.audio.play('death');
    this.audio.muffle(true);
    this.vibrate(200);
    this.overTimer = window.setTimeout(() => this.showOver(), 1700);
  }

  private showOver(): void {
    const sim = this.sim;
    const s = sim.summary();
    const seconds = s.ticks / TPS;
    const replay = encodeReplay({ version: SIM_VERSION, seed: sim.seed, mode: this.runMode === 'daily' ? 1 : 0, ticks: s.ticks, score: s.score }, this.rec!.events);
    const gain = applyRun(this.profile, { mode: this.runMode, day: this.runDay, score: s.score, seconds, kills: s.kills, bosses: s.bosses });
    const prevBest = this.runMode === 'daily' ? this.profile.dailyBest[this.runDay] ?? 0 : this.profile.bestScore;
    saveProfile(this.profile);

    $('over-kicker').textContent = this.runMode === 'daily' ? `Daily challenge · ${dayLabel(this.runDay)}` : 'Free run';
    this.countUp($('over-score'), s.score);
    $('over-best').textContent = gain.newBest ? '★ New personal best' : prevBest > s.score ? `Best ${fmt.format(prevBest)}` : '';
    const stats: [string, string][] = [
      ['Time', formatTime(seconds)], ['Kills', fmt.format(s.kills)], ['Level', String(s.level)], ['Best combo', `×${s.bestCombo}`], ['Cores', String(s.bosses)],
    ];
    const dl = $('over-stats');
    dl.textContent = '';
    for (const [k, v] of stats) {
      const wrap = document.createElement('div');
      const dt = document.createElement('dt');
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.textContent = v;
      wrap.append(dt, dd);
      dl.appendChild(wrap);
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
    un.textContent = gain.unlocked.length ? `🔓 Unlocked colour: ${gain.unlocked.map((t) => t.name).join(', ')}` : '';

    this.result = {
      sub: { name: this.profile.name, replay, mode: this.runMode, day: this.runDay, score: s.score, ticks: s.ticks, level: s.level, kills: s.kills },
      text: `SURGE ⚡ ${this.runMode === 'daily' ? `Daily ${this.runDay}` : 'Free run'}\n${fmt.format(s.score)} pts · ${formatTime(seconds)} · Lv ${s.level} · ×${s.bestCombo} combo`,
      posted: false,
    };
    const input = $<HTMLInputElement>('name-input');
    input.value = this.profile.name;
    const btn = $<HTMLButtonElement>('btn-save');
    btn.disabled = false;
    btn.textContent = 'Post score';
    $('over-rank').textContent = '';
    this.phase = 'over';
    this.screens.show('over');
    this.refreshMenu();
    if (this.profile.name && s.score > 0) void this.post();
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
    const rankEl = $('over-rank');
    const localRes = await this.local.submit(r.sub);
    let msg = localRes.rank ? `Device rank #${localRes.rank} of ${localRes.total}` : 'Saved on this device';
    if (this.remote) {
      let res: SubmitResult;
      try {
        res = await this.remote.submit(r.sub);
      } catch {
        res = { ok: false, error: 'offline' };
      }
      if (res.ok) msg = `🌍 Global rank #${res.rank} of ${res.total}` + (r.sub.mode === 'daily' ? ' today' : '');
      else if (res.error === 'offline' || /Failed|network/i.test(res.error ?? '')) {
        this.queuePending(r.sub);
        msg += ' · offline, will retry later';
      } else msg += ` · not accepted (${res.error})`;
    }
    rankEl.textContent = msg;
    btn.textContent = 'Posted ✓';
    this.audio.play('choose');
  }

  private queuePending(s: Submission): void {
    try {
      const q = JSON.parse(localStorage.getItem('surge:pending') ?? '[]') as Submission[];
      q.push(s);
      localStorage.setItem('surge:pending', JSON.stringify(q.slice(-5)));
    } catch {
      /* ignore */
    }
  }

  private async flushPending(): Promise<void> {
    if (!this.remote) return;
    try {
      const q = JSON.parse(localStorage.getItem('surge:pending') ?? '[]') as Submission[];
      if (!q.length) return;
      const left: Submission[] = [];
      for (const s of q) {
        try {
          const res = await this.remote.submit(s);
          if (!res.ok && /Failed|network|offline/i.test(res.error ?? '')) left.push(s);
        } catch {
          left.push(s);
        }
      }
      localStorage.setItem('surge:pending', JSON.stringify(left));
    } catch {
      /* ignore */
    }
  }

  // ───────── menu & panels ─────────
  private refreshMenu(): void {
    const day = todayUTC();
    $('daily-date').textContent = dayLabel(day);
    const best = this.profile.dailyBest[day];
    const streak = this.profile.streak && this.profile.lastDailyDay ? this.profile.streak : 0;
    const parts: string[] = [];
    if (best) parts.push(`Today's best ${fmt.format(best)}`);
    else parts.push('Same seed for everyone');
    if (streak > 0) parts.push(`🔥 ${streak}-day streak`);
    $('daily-sub').textContent = parts.join(' · ');
    $('menu-level').textContent = String(levelInfo(this.profile.xp).level);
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
      if (!this.remote) note.textContent = 'Showing scores from this device. The global board is not connected yet.';
      else if (this.lbSource === 'global') note.textContent = 'Every global score is verified by re-simulating the run.';
    } catch {
      note.textContent = 'Could not reach the global leaderboard.';
    }
    list.textContent = '';
    if (!rows.length) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = this.lbScope === 'daily' ? 'No runs yet today. Be the first.' : 'No runs yet.';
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
      small.textContent = `Lv ${r.level} · ${formatTime(r.ticks / TPS)} · ${fmt.format(r.kills)} kills${this.lbScope === 'all' ? ` · ${r.mode === 'daily' ? dayLabel(r.day) : 'free'}` : ''}`;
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
      ['Runs', fmt.format(p.runs)], ['Best score', fmt.format(p.bestScore)], ['Best time', formatTime(p.bestTime)],
      ['Kills', fmt.format(p.kills)], ['Cores', String(p.bosses)], ['Streak', `${p.streak}d`],
    ];
    const dl = $('prof-stats');
    dl.textContent = '';
    for (const [k, v] of stats) {
      const wrap = document.createElement('div');
      const dt = document.createElement('dt');
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.textContent = v;
      wrap.append(dt, dd);
      dl.appendChild(wrap);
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
          this.screens.show(target);
          break;
        }
        case 'play-daily':
          this.startRun('daily');
          break;
        case 'play-free':
          this.startRun('free');
          break;
        case 'resume':
          this.resume();
          break;
        case 'restart':
          this.startRun(this.runMode);
          break;
        case 'quit':
          this.toMenu();
          break;
      }
    });

    $('btn-pause').addEventListener('click', () => this.pause());
    const dash = this.hud.dash;
    dash.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      this.input.queueDash();
    });

    makeSeg<string>(
      $('lb-scope'),
      [
        { value: 'daily', label: 'Today' },
        { value: 'all', label: 'All time' },
      ],
      this.lbScope,
      (v) => {
        this.lbScope = v as 'daily' | 'all';
        void this.renderLeaderboard();
      },
    );
    const src = $('lb-source');
    if (this.remote) {
      makeSeg<string>(
        src,
        [
          { value: 'global', label: 'Global' },
          { value: 'device', label: 'This device' },
        ],
        this.lbSource,
        (v) => {
          this.lbSource = v as 'global' | 'device';
          void this.renderLeaderboard();
        },
      );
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
        /* user cancelled */
      }
    });

    // settings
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
      this.renderer.fx.motion = v ? 0 : 1;
    });
    makeSeg<QualitySetting>(
      $('seg-quality'),
      [
        { value: 'auto', label: 'Auto' },
        { value: 'high', label: 'High' },
        { value: 'low', label: 'Low' },
      ],
      s.quality,
      (v) => {
        s.quality = v;
        this.setQuality(v === 'auto' ? 'high' : v);
        this.frameAvg = 1 / 60;
        persist();
      },
    );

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
        for (const k of Object.keys(localStorage)) if (k.startsWith('surge:')) localStorage.removeItem(k);
      } catch {
        /* ignore */
      }
      location.reload();
    });
  }
}

new App().start();

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', () => void navigator.serviceWorker.register('./sw.js').catch(() => undefined));
}
