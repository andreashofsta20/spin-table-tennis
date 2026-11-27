import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { MatchEvent, MatchView } from '../sim/match';
import { BALL_R, TABLE, TIME_SCALE, type Paddle } from '../sim/physics';
import { Particles } from './particles';

export type Quality = 'high' | 'medium' | 'low';

const VIS_R = 0.03; // visual ball radius (physics uses BALL_R)

function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void, srgb = true): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, 1, 0.05, 60);
  readonly particles = new Particles();
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  quality: Quality = 'high';

  private ball!: THREE.Mesh;
  private ballGlow!: THREE.Sprite;
  private ballShadow!: THREE.Mesh;
  private playerPaddle!: THREE.Group;
  private oppPaddle!: THREE.Group;
  private avatar!: THREE.Group;
  private arm!: THREE.Mesh;
  private head!: THREE.Mesh;
  private spot!: THREE.SpotLight;
  private score!: THREE.Mesh;
  private scoreTex!: THREE.CanvasTexture;
  private rings: { mesh: THREE.Mesh; age: number; max: number; flat: boolean }[] = [];
  private ringCursor = 0;
  private theme = new THREE.Color('#22e5ff');
  private shake = 0;
  private fovKick = 0;
  private kick: [number, number] = [0, 0];
  private spinAxis = new THREE.Vector3(1, 0, 0);
  private camBase = new THREE.Vector3(0, 1.6, 3.7);
  private look = new THREE.Vector3(0, 0.78, -0.3);
  private lastScore = '';
  private c1 = new THREE.Color('#22e5ff');
  private c2 = new THREE.Color('#ff3d9a');
  private cw = new THREE.Color('#ffffff');
  private cTrail = new THREE.Color();
  reducedMotion = false;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.background = new THREE.Color('#05060d');
    this.scene.fog = new THREE.FogExp2('#05060d', 0.045);
    this.buildRoom();
    this.buildTable();
    this.buildBall();
    this.buildPaddles();
    this.buildAvatar();
    this.scene.add(this.particles.points);
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(
        new THREE.RingGeometry(0.9, 1, 40),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      );
      m.visible = false;
      this.scene.add(m);
      this.rings.push({ mesh: m, age: 1, max: 0.3, flat: false });
    }
  }

  // ───────── construction ─────────
  private buildRoom(): void {
    const s = this.scene;
    s.add(new THREE.HemisphereLight(0x8f9fee, 0x1a2036, 1.3));
    this.spot = new THREE.SpotLight(0xfff4e6, 70, 14, 0.62, 0.6, 1.8);
    this.spot.position.set(0, 4.4, 0.4);
    this.spot.target.position.set(0, 0.7, 0);
    this.spot.castShadow = true;
    this.spot.shadow.mapSize.set(2048, 2048);
    this.spot.shadow.bias = -0.0004;
    this.spot.shadow.radius = 4;
    s.add(this.spot, this.spot.target);
    const cy = new THREE.PointLight(0x22e5ff, 9, 10, 2);
    cy.position.set(-3.2, 1.4, -1.5);
    const mg = new THREE.PointLight(0xff3d9a, 9, 10, 2);
    mg.position.set(3.2, 1.4, -1.5);
    s.add(cy, mg);

    const floorTex = canvasTex(512, 512, (c, w, h) => {
      c.fillStyle = '#0a0c18';
      c.fillRect(0, 0, w, h);
      c.strokeStyle = 'rgba(120,140,255,0.18)';
      c.lineWidth = 2;
      for (let i = 0; i <= 8; i++) {
        c.beginPath();
        c.moveTo((i * w) / 8, 0);
        c.lineTo((i * w) / 8, h);
        c.moveTo(0, (i * h) / 8);
        c.lineTo(w, (i * h) / 8);
        c.stroke();
      }
    });
    floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
    floorTex.repeat.set(10, 10);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.28, metalness: 0.4 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    s.add(floor);

    // back wall with neon frame + scoreboard
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(24, 9), new THREE.MeshStandardMaterial({ color: 0x0b0e1e, roughness: 0.9 }));
    wall.position.set(0, 4.5, -8);
    s.add(wall);
    const neon = (w: number, h: number, d: number, color: number, x: number, y: number, z: number, i = 2.2) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: 0x000000, emissive: color, emissiveIntensity: i * 0.75 }));
      m.position.set(x, y, z);
      s.add(m);
      return m;
    };
    neon(14, 0.06, 0.06, 0x22e5ff, 0, 0.1, -7.9);
    neon(14, 0.06, 0.06, 0xff3d9a, 0, 6.2, -7.9);
    neon(0.06, 6.1, 0.06, 0x22e5ff, -7, 3.15, -7.9);
    neon(0.06, 6.1, 0.06, 0xff3d9a, 7, 3.15, -7.9);
    for (const x of [-5.5, -3.2, 3.2, 5.5]) neon(0.12, 2.6, 0.12, x < 0 ? 0x22e5ff : 0xff3d9a, x, 2.4, -7.7, 1.6);
    // overhead light bars
    for (const z of [-1.2, 0, 1.2]) neon(2.6, 0.05, 0.12, 0xffffff, 0, 4.5, z, 1.4);

    this.scoreTex = canvasTex(1024, 256, () => undefined);
    this.score = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.25), new THREE.MeshBasicMaterial({ map: this.scoreTex, toneMapped: false }));
    this.score.position.set(0, 3.6, -7.85);
    s.add(this.score);
    this.drawScore(0, 0, '', '');
  }

  drawScore(a: number, b: number, nameA: string, nameB: string): void {
    const key = `${a}|${b}|${nameA}|${nameB}`;
    if (key === this.lastScore) return;
    this.lastScore = key;
    const c = (this.scoreTex.image as HTMLCanvasElement).getContext('2d')!;
    c.fillStyle = '#05060d';
    c.fillRect(0, 0, 1024, 256);
    c.strokeStyle = 'rgba(255,255,255,0.25)';
    c.lineWidth = 4;
    c.strokeRect(6, 6, 1012, 244);
    c.textAlign = 'center';
    c.font = '700 150px "JetBrains Mono Variable", monospace';
    c.shadowBlur = 30;
    c.shadowColor = '#22e5ff';
    c.fillStyle = '#9ff4ff';
    c.fillText(String(a), 250, 170);
    c.shadowColor = '#ff3d9a';
    c.fillStyle = '#ffb3d6';
    c.fillText(String(b), 774, 170);
    c.shadowBlur = 0;
    c.font = '600 34px "Space Grotesk Variable", sans-serif';
    c.fillStyle = 'rgba(255,255,255,0.7)';
    c.fillText(nameA.toUpperCase(), 250, 222);
    c.fillText(nameB.toUpperCase(), 774, 222);
    c.fillStyle = 'rgba(255,255,255,0.4)';
    c.font = '700 90px sans-serif';
    c.fillText(':', 512, 160);
    this.scoreTex.needsUpdate = true;
  }

  private buildTable(): void {
    const s = this.scene;
    const top = canvasTex(1024, 1840, (c, w, h) => {
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#0e47a8');
      g.addColorStop(0.5, '#0c3f94');
      g.addColorStop(1, '#0e47a8');
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
      c.strokeStyle = '#f2f6ff';
      c.lineWidth = 14;
      c.strokeRect(7, 7, w - 14, h - 14);
      c.lineWidth = 7;
      c.beginPath();
      c.moveTo(w / 2, 0);
      c.lineTo(w / 2, h);
      c.stroke();
      c.strokeStyle = 'rgba(255,255,255,0.05)';
      c.lineWidth = 2;
      for (let i = 0; i < h; i += 18) {
        c.beginPath();
        c.moveTo(0, i);
        c.lineTo(w, i);
        c.stroke();
      }
    });
    const topMat = new THREE.MeshPhysicalMaterial({ map: top, roughness: 0.5, metalness: 0.0, clearcoat: 0.35, clearcoatRoughness: 0.35 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x0a0b12, roughness: 0.6, metalness: 0.4 });
    const slab = new THREE.Mesh(new THREE.BoxGeometry(TABLE.hw * 2, 0.04, TABLE.hl * 2), [dark, dark, topMat, dark, dark, dark]);
    slab.position.set(0, TABLE.y - 0.02, 0);
    slab.castShadow = true;
    slab.receiveShadow = true;
    s.add(slab);
    // frame + legs
    const frame = new THREE.Mesh(new THREE.BoxGeometry(TABLE.hw * 2 - 0.1, 0.05, TABLE.hl * 2 - 0.1), dark);
    frame.position.set(0, TABLE.y - 0.065, 0);
    s.add(frame);
    for (const x of [-1, 1]) {
      for (const z of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, TABLE.y - 0.05, 0.06), dark);
        leg.position.set(x * (TABLE.hw - 0.12), (TABLE.y - 0.05) / 2, z * (TABLE.hl - 0.2));
        leg.castShadow = true;
        s.add(leg);
      }
    }
    // net
    const netTex = canvasTex(256, 64, (c, w, h) => {
      c.clearRect(0, 0, w, h);
      c.strokeStyle = 'rgba(235,240,255,0.85)';
      c.lineWidth = 2;
      for (let x = 0; x <= w; x += 8) {
        c.beginPath();
        c.moveTo(x, 0);
        c.lineTo(x, h);
        c.stroke();
      }
      for (let y = 0; y <= h; y += 8) {
        c.beginPath();
        c.moveTo(0, y);
        c.lineTo(w, y);
        c.stroke();
      }
    });
    const net = new THREE.Mesh(new THREE.PlaneGeometry(TABLE.netHw * 2, 0.1525), new THREE.MeshBasicMaterial({ map: netTex, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    net.position.set(0, TABLE.y + 0.0762, 0);
    s.add(net);
    const tape = new THREE.Mesh(new THREE.BoxGeometry(TABLE.netHw * 2, 0.014, 0.008), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.25 }));
    tape.position.set(0, TABLE.netTop, 0);
    s.add(tape);
    for (const x of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.17, 12), new THREE.MeshStandardMaterial({ color: 0xb8c0d8, metalness: 0.9, roughness: 0.25 }));
      post.position.set(x * (TABLE.netHw + 0.01), TABLE.y + 0.085, 0);
      s.add(post);
    }
  }

  private buildBall(): void {
    const tex = canvasTex(256, 128, (c, w, h) => {
      c.fillStyle = '#ffa42b';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#ffffff';
      c.fillRect(0, h * 0.42, w, h * 0.16);
      c.fillStyle = '#7a3a00';
      c.beginPath();
      c.arc(w * 0.25, h * 0.2, 9, 0, 6.3);
      c.arc(w * 0.75, h * 0.8, 9, 0, 6.3);
      c.fill();
    });
    this.ball = new THREE.Mesh(
      new THREE.SphereGeometry(VIS_R, 28, 20),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35, emissive: 0xff8a00, emissiveIntensity: 0.55, emissiveMap: tex }),
    );
    this.ball.castShadow = true;
    this.scene.add(this.ball);
    const glowTex = canvasTex(64, 64, (c, w, h) => {
      const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(255,200,120,0.9)');
      g.addColorStop(0.4, 'rgba(255,160,60,0.25)');
      g.addColorStop(1, 'rgba(255,140,40,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
    });
    this.ballGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.ballGlow.scale.setScalar(0.11);
    this.scene.add(this.ballGlow);
    const shTex = canvasTex(64, 64, (c, w, h) => {
      const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(0,0,0,0.65)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
    });
    this.ballShadow = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), new THREE.MeshBasicMaterial({ map: shTex, transparent: true, depthWrite: false }));
    this.ballShadow.rotation.x = -Math.PI / 2;
    this.scene.add(this.ballShadow);
  }

  private makePaddle(rubber: number, back: number): THREE.Group {
    const g = new THREE.Group();
    const tex = (hex: string) =>
      canvasTex(128, 128, (c, w, h) => {
        c.fillStyle = hex;
        c.fillRect(0, 0, w, h);
        c.fillStyle = 'rgba(0,0,0,0.18)';
        for (let y = 4; y < h; y += 8) for (let x = (y / 8) % 2 ? 0 : 4; x < w; x += 8) c.fillRect(x, y, 3, 3);
      });
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.095, 40), new THREE.MeshStandardMaterial({ map: tex('#' + rubber.toString(16).padStart(6, '0')), roughness: 0.45, emissive: rubber, emissiveIntensity: 0.12 }));
    face.position.z = 0.0075;
    const rev = new THREE.Mesh(new THREE.CircleGeometry(0.095, 40), new THREE.MeshStandardMaterial({ map: tex('#' + back.toString(16).padStart(6, '0')), roughness: 0.5 }));
    rev.rotation.y = Math.PI;
    rev.position.z = -0.0075;
    const wood = new THREE.Mesh(new THREE.CylinderGeometry(0.093, 0.093, 0.012, 40), new THREE.MeshStandardMaterial({ color: 0xc89a5b, roughness: 0.6 }));
    wood.rotation.x = Math.PI / 2;
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.1, 0.016), new THREE.MeshStandardMaterial({ color: 0xd8ac6e, roughness: 0.55 }));
    handle.position.y = -0.14;
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.03, 0.019), new THREE.MeshStandardMaterial({ color: 0x151515 }));
    grip.position.y = -0.2;
    for (const m of [face, rev, wood, handle, grip]) {
      m.castShadow = true;
      g.add(m);
    }
    return g;
  }

  private buildPaddles(): void {
    this.playerPaddle = this.makePaddle(0xd7263d, 0x8a1c2c);
    this.oppPaddle = this.makePaddle(0x1ea7ff, 0x1a3f66);
    this.scene.add(this.playerPaddle, this.oppPaddle);
  }

  private buildAvatar(): void {
    const g = new THREE.Group();
    const body = new THREE.MeshStandardMaterial({ color: 0x3a4678, roughness: 0.45, metalness: 0.35, emissive: 0x141a3a, emissiveIntensity: 0.8 });
    const glow = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xff3d9a, emissiveIntensity: 2.4 });
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.5, 6, 16), body);
    torso.position.y = 1.15;
    torso.castShadow = true;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.035, 0.2), glow);
    stripe.position.set(0, 1.28, 0.02);
    this.head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 24, 18), body);
    this.head.position.y = 1.72;
    this.head.castShadow = true;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.05), glow);
    visor.position.set(0, 0.01, 0.12);
    this.head.add(visor);
    const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, 0.8, 16), body);
    legs.position.y = 0.4;
    this.arm = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.03, 1, 10), body);
    this.arm.castShadow = true;
    g.add(torso, stripe, this.head, legs);
    g.position.set(0, 0, -2.55);
    this.avatar = g;
    this.scene.add(g, this.arm);
  }

  // ───────── configuration ─────────
  setTheme(hex: string): void {
    this.theme.set(hex);
    this.c1.set(hex);
    const m = (this.playerPaddle.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
    m.emissive.set(hex);
    m.color.set('#ffffff');
    m.emissiveIntensity = 0.5;
    const back = (this.playerPaddle.children[1] as THREE.Mesh).material as THREE.MeshStandardMaterial;
    back.color.set('#ffffff');
    back.emissive.set(hex);
    back.emissiveIntensity = 0.28;
  }

  setOpponentColor(hex: string): void {
    this.c2.set(hex);
    const glow = (this.head.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
    glow.emissive.set(hex);
  }

  setQuality(q: Quality): void {
    this.quality = q;
    const high = q === 'high';
    this.renderer.shadowMap.enabled = q !== 'low';
    this.spot.castShadow = q !== 'low';
    this.spot.shadow.mapSize.set(high ? 2048 : 1024, high ? 2048 : 1024);
    this.spot.shadow.map?.dispose();
    (this.spot.shadow as THREE.SpotLightShadow).map = null;
    this.particles.density = high ? 1 : q === 'medium' ? 0.6 : 0.3;
    this.composer?.dispose();
    this.composer = null;
    this.bloom = null;
    if (high) {
      const size = this.renderer.getSize(new THREE.Vector2());
      const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
      this.composer = new EffectComposer(this.renderer, rt);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.38, 0.5, 0.92);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    }
    this.resize(this.canvas.clientWidth, this.canvas.clientHeight);
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (m) m.needsUpdate = true;
    });
  }

  resize(w: number, h: number): void {
    if (w < 2 || h < 2) return;
    const dprCap = this.quality === 'high' ? 2 : this.quality === 'medium' ? 1.5 : 1;
    const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.composer?.setPixelRatio(dpr);
    this.composer?.setSize(w, h);
    const aspect = w / h;
    this.camera.aspect = aspect;
    const vfov = aspect < 1 ? 62 : 50;
    this.camera.fov = vfov;
    const hfov = 2 * Math.atan(Math.tan((vfov * Math.PI) / 360) * aspect);
    const dist = Math.max(3.7 - 1.0, 1.55 / Math.tan(hfov / 2));
    const camZ = 1.0 + dist;
    this.camBase.set(0, 1.55 + Math.max(0, camZ - 3.7) * 0.22, camZ);
    this.camera.updateProjectionMatrix();
    this.particles.setScale(h * dpr);
  }

  // ───────── per-frame ─────────
  /** Transform a pointer (client coords) into world x/y at depth z. */
  pointerToWorld(clientX: number, clientY: number, z: number): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    const nx = ((clientX - r.left) / r.width) * 2 - 1;
    const ny = -((clientY - r.top) / r.height) * 2 + 1;
    const v = new THREE.Vector3(nx, ny, 0.5).unproject(this.camera);
    const dir = v.sub(this.camera.position).normalize();
    const t = (z - this.camera.position.z) / dir.z;
    return { x: this.camera.position.x + dir.x * t, y: this.camera.position.y + dir.y * t };
  }

  private placePaddle(g: THREE.Group, p: Paddle, kick: number, roll: number): void {
    g.position.set(p.x, p.y, p.z - p.nz * kick * 0.12);
    const n = new THREE.Vector3(p.nx, p.ny, p.nz).normalize();
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    g.rotateZ(roll);
  }

  private ring(x: number, y: number, z: number, color: THREE.Color, max: number, flat: boolean, nx = 0, ny = 0, nz = 1): void {
    const r = this.rings[this.ringCursor++ % this.rings.length]!;
    r.age = 0;
    r.max = max;
    r.flat = flat;
    r.mesh.visible = true;
    r.mesh.position.set(x, y, z);
    (r.mesh.material as THREE.MeshBasicMaterial).color.copy(color);
    if (flat) r.mesh.rotation.set(-Math.PI / 2, 0, 0);
    else r.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(nx, ny, nz).normalize());
  }

  handle(e: MatchEvent, m: MatchView): void {
    switch (e.t) {
      case 'hit': {
        const col = e.side === 0 ? this.c1 : this.c2;
        const power = Math.min(1, e.speed / 14);
        this.particles.burst(e.x, e.y, e.z, 10 + Math.round(power * 22), 1.2 + power * 2.4, col, 0.55, 0.018);
        const p = e.side === 0 ? m.player : m.opp;
        this.ring(e.x, e.y, e.z, col, 0.2 + power * 0.25, false, p.nx, p.ny, p.nz);
        this.kick[e.side] = 1;
        if (e.side === 0) {
          this.shake = Math.min(1, this.shake + 0.15 + power * 0.5);
          this.fovKick = Math.min(1, this.fovKick + power);
        } else this.shake = Math.min(1, this.shake + 0.08 + power * 0.2);
        break;
      }
      case 'bounce':
        this.ring(e.x, TABLE.y + 0.004, e.z, this.cw, 0.18, true);
        this.particles.burst(e.x, TABLE.y + 0.01, e.z, 4, 0.6, this.cw, 0.3, 0.012);
        break;
      case 'net':
        this.particles.burst(m.ball.x, m.ball.y, 0, 12, 1.3, this.cw, 0.5, 0.014);
        this.shake = Math.min(1, this.shake + 0.1);
        break;
      case 'point': {
        const col = e.winner === 0 ? this.c1 : this.c2;
        this.particles.burst(m.ball.x, Math.max(0.8, m.ball.y), m.ball.z, 60, 3.2, col, 1.1, 0.026);
        this.shake = Math.min(1, this.shake + 0.4);
        break;
      }
      case 'over':
        for (let i = 0; i < 6; i++) this.particles.burst((Math.random() - 0.5) * 2, 1.4 + Math.random(), (Math.random() - 0.5) * 2, 30, 2.5, e.winner === 0 ? this.c1 : this.c2, 1.6, 0.03);
        break;
    }
  }

  update(match: MatchView, dt: number, now: number): void {
    const b = match.ball;
    const sdt = dt * TIME_SCALE;
    // ball
    this.ball.position.set(b.x, b.y + (VIS_R - BALL_R), b.z);
    const w = Math.sqrt(b.wx * b.wx + b.wy * b.wy + b.wz * b.wz);
    if (w > 1) {
      this.spinAxis.set(b.wx / w, b.wy / w, b.wz / w);
      this.ball.rotateOnWorldAxis(this.spinAxis, w * sdt);
    }
    this.ballGlow.position.copy(this.ball.position);
    const speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy + b.vz * b.vz);
    this.ballGlow.material.opacity = 0.25 + Math.min(0.45, speed / 22);
    const h = Math.max(0, b.y - TABLE.y);
    const onTable = Math.abs(b.x) < TABLE.hw && Math.abs(b.z) < TABLE.hl;
    this.ballShadow.visible = onTable && b.y > TABLE.y;
    this.ballShadow.position.set(b.x, TABLE.y + 0.003, b.z);
    this.ballShadow.scale.setScalar(1 + h * 1.4);
    (this.ballShadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.1, 0.9 - h * 1.3);

    // trail
    if (match.phase === 'rally' || match.phase === 'toss') {
      const t = Math.min(1, speed / 15);
      this.cTrail.copy(this.cw).lerp(t > 0.6 ? this.c2 : this.c1, Math.min(1, t * 1.3));
      this.particles.emit(b.x, b.y + 0.004, b.z, 0, 0, 0, 0.22 + t * 0.15, 0.02 + t * 0.016, this.cTrail, 0);
    }

    // paddles
    this.kick[0] *= 0.86;
    this.kick[1] *= 0.86;
    this.placePaddle(this.playerPaddle, match.player, this.kick[0], 0.5);
    this.placePaddle(this.oppPaddle, match.opp, this.kick[1], -0.5);
    this.playerPaddle.visible = true;

    // avatar follows the bot's paddle
    const ax = match.opp.x * 0.45;
    this.avatar.position.x += (ax - this.avatar.position.x) * Math.min(1, dt * 8);
    this.avatar.position.y = Math.sin(now * 0.003) * 0.01;
    this.avatar.rotation.y = -(match.opp.x - this.avatar.position.x) * 0.25;
    this.head.lookAt(b.x, b.y + 0.2, b.z + 0.0);
    // arm: shoulder -> paddle grip
    const sx = this.avatar.position.x + 0.22;
    const sy = 1.38;
    const sz = this.avatar.position.z;
    const gx = match.opp.x;
    const gy = match.opp.y - 0.1;
    const gz = match.opp.z;
    const dx = gx - sx;
    const dy = gy - sy;
    const dz = gz - sz;
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    this.arm.position.set((sx + gx) / 2, (sy + gy) / 2, (sz + gz) / 2);
    this.arm.scale.set(1, len, 1);
    this.arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / len, dy / len, dz / len));

    // rings
    for (const r of this.rings) {
      if (r.age >= 1) {
        r.mesh.visible = false;
        continue;
      }
      r.age += dt * 3.4;
      const s = r.max * (1 - (1 - r.age) * (1 - r.age)) + 0.02;
      r.mesh.scale.setScalar(s);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - r.age) * 0.85;
    }

    // camera
    const mot = this.reducedMotion ? 0 : 1;
    this.shake = Math.max(0, this.shake - dt * 3.2);
    this.fovKick = Math.max(0, this.fovKick - dt * 2.5);
    const sh = this.shake * this.shake * 0.05 * mot;
    const focusX = Math.max(-0.5, Math.min(0.5, b.x * 0.25));
    this.camera.position.set(this.camBase.x + focusX * 0.35 + (Math.random() - 0.5) * sh, this.camBase.y + (Math.random() - 0.5) * sh, this.camBase.z);
    this.look.set(focusX * 0.6, 0.78, -0.3);
    this.camera.lookAt(this.look);
    const baseFov = this.camera.aspect < 1 ? 62 : 50;
    const fov = baseFov - this.fovKick * 2.4 * mot;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    this.particles.update(dt);
  }

  render(): void {
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  clearFx(): void {
    this.particles.clear();
    for (const r of this.rings) {
      r.age = 1;
      r.mesh.visible = false;
    }
  }

  get bloomStrength(): number {
    return this.bloom?.strength ?? 0;
  }
}
