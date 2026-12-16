import type { EyePhase } from "../lib/eyeState";

/**
 * The Blindspot eye: one eye drawn entirely with birds, on a 2D canvas.
 *
 * It follows the pointer with small jumps, the way real eyes move, blinks at random, and reacts:
 * it looks away while you type, widens over a primary button, squints when the pointer comes close.
 * When your payment is in the pool the eye dissolves into a flock that carries your bird;
 * after a withdrawal it closes.
 *
 * No libraries. Pauses when the tab is hidden or the canvas is off screen.
 * With prefers-reduced-motion the birds sit still and the eye only redraws when its state changes.
 */

export type EyeReaction = "none" | "private" | "cta";
export type EyePaletteName = "hero" | "pool";

interface Palette {
  lid: string;
  brow: string;
  browAlpha: number;
  irisIn: string;
  irisOut: string;
  limbal: string;
  irisTint: string;
  irisTintEdge: string;
  pupil: string;
  pupilEdge: string;
  scleraIn: string;
  scleraOut: string;
  lidShadow: string;
  lidShadowEdge: string;
  highlight: string;
  highlightEdge: string;
  mine: string;
  flock: string;
  /** Eye half-width as a share of the canvas width and height (the smaller wins). */
  aw: number;
  ah: number;
  /** Bird size in px at the reference eye size, and the floor. */
  size: number;
  minSize: number;
  counts: { upper: number; lower: number; brow: number; iris: number; lash: number };
  lidLayers: number;
  irisSize: number;
  /** How far the flock roams, relative to the eye. */
  roam: [number, number];
  /** Canvas area (css px²) at which the full bird counts are used. */
  refArea: number;
}

const PALETTES: Record<EyePaletteName, Palette> = {
  hero: {
    lid: "#ECE7DC", brow: "#ECE7DC", browAlpha: 0.55,
    irisIn: "#5E3A12", irisOut: "#E3B062", limbal: "#22170A",
    irisTint: "rgba(120,80,30,0.45)", irisTintEdge: "rgba(120,80,30,0)",
    pupil: "rgba(3,3,5,1)", pupilEdge: "rgba(3,3,5,0)",
    scleraIn: "rgba(255,248,235,0.13)", scleraOut: "rgba(255,248,235,0.02)",
    lidShadow: "rgba(0,0,0,0.55)", lidShadowEdge: "rgba(0,0,0,0)",
    highlight: "rgba(255,255,255,0.55)", highlightEdge: "rgba(255,255,255,0)",
    mine: "#FFD27A", flock: "#ECE7DC",
    aw: 0.3, ah: 0.62, size: 13, minSize: 5.5,
    counts: { upper: 230, lower: 150, brow: 46, iris: 360, lash: 18 }, lidLayers: 5, irisSize: 0.75,
    roam: [1.6, 1.5], refArea: 1440 * 560,
  },
  pool: {
    lid: "#E6E9EE", brow: "#E6E9EE", browAlpha: 0.5,
    irisIn: "#143448", irisOut: "#8CC2DE", limbal: "#08141D",
    irisTint: "rgba(40,95,130,0.5)", irisTintEdge: "rgba(40,95,130,0)",
    pupil: "rgba(2,4,6,1)", pupilEdge: "rgba(2,4,6,0)",
    scleraIn: "rgba(235,245,255,0.13)", scleraOut: "rgba(235,245,255,0.02)",
    lidShadow: "rgba(0,0,0,0.5)", lidShadowEdge: "rgba(0,0,0,0)",
    highlight: "rgba(255,255,255,0.6)", highlightEdge: "rgba(255,255,255,0)",
    mine: "#5BE3B0", flock: "#E6E9EE",
    aw: 0.42, ah: 0.8, size: 12, minSize: 5,
    counts: { upper: 150, lower: 100, brow: 32, iris: 250, lash: 12 }, lidLayers: 4, irisSize: 0.85,
    roam: [1.2, 1.5], refArea: 440 * 440,
  },
};

type Role = "upper" | "lower" | "brow" | "lash" | "iris" | "mine";
type Rgb = [number, number, number];

interface Bird {
  role: Role;
  col: Rgb;
  colStr: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  al: number;
  rot: number;
  rest: number;
  fp: number;
  sz: number;
  ox: number;
  oy: number;
  sd: number;
  kk: number;
  u: number;
  layer: number;
  ang: number;
  rf: number;
  len: number;
}

interface Geometry {
  w: number;
  h: number;
  cx: number;
  cy: number;
  a: number;
  bb: number;
  k: number;
}

const BIRD = "M-12 1C-8 -4 -4 -4 0 1C4 -4 8 -4 12 1C8 -1.4 4 -1 0 3.4C-4 -1 -8 -1.4 -12 1Z";
const TAU = Math.PI * 2;

function hexToRgb(c: string): Rgb {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const rgb = (c: Rgb) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export interface BirdEyeOptions {
  palette: EyePaletteName;
  phase?: EyePhase;
  /** Vertical centre of the eye as a share of the canvas height. */
  centerY?: number;
}

export class BirdEye {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly pal: Palette;
  private readonly path: Path2D;
  private readonly flockRgb: Rgb;
  private readonly flockStr: string;
  private readonly centerY: number;
  private readonly still: boolean;
  private birds: Bird[] = [];
  private raf = 0;
  private prev = 0;
  private running = false;
  private visible = true;
  private dirty = true;
  private ro: ResizeObserver | null = null;
  private io: IntersectionObserver | null = null;

  private phase: EyePhase;
  private happyUntil = 0;
  private flyAt = 0;
  private reaction: EyeReaction = "none";
  private mineGone = false;
  private ejectAt = 0;
  private pulseAt = -1;
  private pointer = { x: 0, y: 0, at: 0 };
  private E = { ix: 0, iy: 0, gx: 0, gy: 0, nextSac: 0, open: 0.15, lower: 1, brow: 0, pupil: 1, blinkAt: -1, nextBlink: 0, dbl: 0, vis: 1 };

  constructor(private readonly canvas: HTMLCanvasElement, opts: BirdEyeOptions) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2d canvas");
    this.ctx = ctx;
    this.pal = PALETTES[opts.palette];
    this.path = new Path2D(BIRD);
    this.flockRgb = hexToRgb(this.pal.flock);
    this.flockStr = rgb(this.flockRgb);
    this.centerY = opts.centerY ?? 0.5;
    this.phase = opts.phase ?? "watch";
    this.still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (this.phase === "closed" || this.phase === "release") this.mineGone = true;
    if (this.phase === "fly") this.flyAt = performance.now() - 2000;
    if (this.still) this.E.open = 1;

    window.addEventListener("pointermove", this.onPointer, { passive: true });
    document.addEventListener("visibilitychange", this.onVisibility);
    if (typeof ResizeObserver !== "undefined") {
      this.ro = new ResizeObserver(() => this.invalidate());
      this.ro.observe(canvas);
    }
    if (typeof IntersectionObserver !== "undefined") {
      this.io = new IntersectionObserver((entries) => {
        this.visible = entries.some((e) => e.isIntersecting);
        this.syncLoop();
      });
      this.io.observe(canvas);
    }
    this.E.nextBlink = performance.now() + 2500;
    this.syncLoop();
  }

  setPhase(p: EyePhase): void {
    if (p === this.phase) return;
    const now = performance.now();
    const from = this.phase;
    this.phase = p;
    if (p === "fly") {
      if (from === "watch") this.happyUntil = now + 900;
      this.flyAt = now + (from === "watch" ? 900 : 0);
    }
    if (p === "release" || p === "closed") this.mineGone = true;
    if (p === "watch" || p === "fly" || p === "scan" || p === "focus") this.mineGone = false;
    if (p === "watch" && from === "closed") this.E.nextBlink = now + 1500;
    this.invalidate();
  }

  setReaction(r: EyeReaction): void {
    if (r === this.reaction) return;
    this.reaction = r;
    this.invalidate();
  }

  /** Your payment was declined: your bird leaves the flock and goes back to the payer. */
  eject(): void {
    this.ejectAt = performance.now();
    this.mineGone = true;
    this.invalidate();
  }

  /** Something good happened (approved): a quick double blink with raised brows. */
  pulse(): void {
    const now = performance.now();
    this.pulseAt = now;
    this.E.blinkAt = now;
    this.E.dbl = now + 260;
    this.invalidate();
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.running = false;
    window.removeEventListener("pointermove", this.onPointer);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.ro?.disconnect();
    this.io?.disconnect();
  }

  private onPointer = (e: PointerEvent) => {
    this.pointer = { x: e.clientX, y: e.clientY, at: performance.now() };
  };

  private onVisibility = () => this.syncLoop();

  private invalidate(): void {
    this.dirty = true;
    if (this.still) this.syncLoop();
  }

  private syncLoop(): void {
    const should = this.visible && document.visibilityState !== "hidden";
    if (should && !this.running) {
      this.running = true;
      this.prev = performance.now();
      const tick = () => {
        if (!this.running) return;
        this.frame();
        if (this.still && !this.dirty) {
          this.running = false;
          return;
        }
        this.raf = requestAnimationFrame(tick);
      };
      this.raf = requestAnimationFrame(tick);
    } else if (!should && this.running) {
      this.running = false;
      cancelAnimationFrame(this.raf);
    }
  }

  private geometry(): Geometry | null {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h) return null;
    // On narrow canvases the eye takes more of the width.
    const aw = w / h < 1.6 ? Math.max(this.pal.aw, 0.42) : this.pal.aw;
    const a = Math.min(w * aw, h * this.pal.ah);
    return { w, h, cx: w / 2, cy: h * this.centerY, a, bb: a * 0.42, k: a / 400 };
  }

  private initBirds(S: Geometry): void {
    const P = this.pal;
    const R = Math.random;
    const scale = clamp(Math.sqrt((S.w * S.h) / P.refArea), 0.45, 1);
    const n = (v: number) => Math.max(6, Math.round(v * scale));
    const B: Bird[] = [];
    const add = (role: Role, col: Rgb, sz: number, extra: Partial<Bird> = {}) => {
      const t = R() * TAU;
      const r = Math.sqrt(R());
      B.push({
        role, col, colStr: rgb(col), sz,
        x: this.still ? S.cx : R() * S.w, y: this.still ? S.cy : R() * S.h, vx: 0, vy: 0, al: 0, rot: 0, rest: (R() - 0.5) * 0.4, fp: R() * TAU,
        ox: r * Math.cos(t), oy: r * Math.sin(t), sd: R() * 100, kk: 0.7 + R() * 0.6, u: 0, layer: 0, ang: 0, rf: 0, len: 0,
        ...extra,
      });
    };
    const iIn = hexToRgb(P.irisIn), iOut = hexToRgb(P.irisOut), lim = hexToRgb(P.limbal), lid = hexToRgb(P.lid), brow = hexToRgb(P.brow);
    const ni = n(P.counts.iris);
    for (let i = 0; i < ni; i++) {
      const rf = Math.sqrt(R());
      let col = mix(iIn, iOut, Math.pow(rf, 0.8));
      if (rf > 0.86) col = mix(col, lim, (rf - 0.86) / 0.14);
      add("iris", col, P.irisSize + R() * 0.35, { ang: R() * TAU, rf });
    }
    const nu = n(P.counts.upper), nl = n(P.counts.lower), nb = n(P.counts.brow), na = n(P.counts.lash);
    for (let i = 0; i < nu; i++) add("upper", lid, 0.8 + R() * 0.45, { u: -1 + (2 * (i + R() * 0.8)) / nu, layer: R() * P.lidLayers });
    for (let i = 0; i < nl; i++) add("lower", lid, 0.7 + R() * 0.4, { u: -1 + (2 * (i + R() * 0.8)) / nl, layer: R() * P.lidLayers * 0.6 });
    for (let i = 0; i < nb; i++) add("brow", brow, 0.7 + R() * 0.35, { u: -0.75 + (1.5 * (i + R() * 0.8)) / nb, layer: R() * 2 });
    for (let i = 0; i < na; i++) add("lash", lid, 0.8 + R() * 0.3, { u: -0.72 + (1.44 * (i + 0.5)) / na, len: R() });
    add("mine", hexToRgb(P.mine), 1.5, { x: S.w * 0.95, y: -30, ox: 0.04, oy: -0.08, sd: 3, kk: 1, rest: -0.15 });
    this.birds = B;
  }

  private frame(): void {
    const S = this.geometry();
    if (!S) return;
    const canvas = this.canvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(S.w * dpr) || canvas.height !== Math.round(S.h * dpr)) {
      canvas.width = Math.round(S.w * dpr);
      canvas.height = Math.round(S.h * dpr);
      this.dirty = true;
    }
    if (!this.birds.length) this.initBirds(S);

    const now = performance.now();
    const dtf = this.still ? 1 : Math.min((now - this.prev) / 16.7, 3);
    this.prev = now;
    const E = this.E, P = this.pal, R = Math.random;
    const ph = this.phase;
    const happy = now < this.happyUntil;
    const flying = ph === "fly" && !happy;
    const ejected = now - this.ejectAt < 2400;

    // Where the pointer is, relative to the eye.
    const rect = canvas.getBoundingClientRect();
    const dx = this.pointer.x - rect.left - S.cx;
    const dy = this.pointer.y - rect.top - S.cy;
    const dist = Math.hypot(dx, dy);
    const idle = this.still || !this.pointer.at || now - this.pointer.at > 3500;
    const track = (): [number, number] => [(S.a * 0.34 * dx) / (Math.abs(dx) + S.a * 0.7), (S.bb * 0.4 * dy) / (Math.abs(dy) + S.bb * 1.4)];

    // Target expression: the phase first, then reactions to what you are doing.
    let T = { ix: 0, iy: 0, open: 1, lower: 1, brow: 0, pupil: 1 };
    let rate = 0.12;
    if (ph === "closed") {
      T = { ix: 0, iy: S.bb * 0.1, open: 0, lower: 0.38, brow: -0.3, pupil: 1 };
      rate = 0.035;
    } else if (ph === "worried" || ejected) {
      const [ix, iy] = track();
      T = { ix: ix * 0.5, iy: iy * 0.5, open: 1.05, lower: 1, brow: 0.65, pupil: 1.35 };
    } else if (happy) {
      const [ix, iy] = track();
      T = { ix, iy, open: 0.72, lower: 0.55, brow: 0.35, pupil: 0.85 };
    } else if (ph === "scan") {
      T = { ix: Math.sin(now / 260) * S.a * 0.3, iy: Math.sin(now / 700) * S.bb * 0.1, open: 1, lower: 1, brow: 0.2, pupil: 0.9 };
    } else if (ph === "focus") {
      T = { ix: Math.sin(now / 900) * S.a * 0.04, iy: 0, open: 0.5, lower: 0.9, brow: -0.35, pupil: 0.7 };
    } else if (ph === "release") {
      T = { ix: S.a * 0.3, iy: -S.bb * 0.3, open: 1.05, lower: 1, brow: 0.4, pupil: 0.9 };
    } else if (this.reaction === "private") {
      T = { ix: -S.a * 0.32, iy: -S.bb * 0.32, open: 0.5, lower: 1, brow: -0.25, pupil: 1.1 };
    } else if (this.reaction === "cta") {
      const [ix, iy] = track();
      T = { ix, iy, open: 1.15, lower: 1, brow: 0.7, pupil: 0.72 };
    } else if (idle) {
      T = this.still
        ? { ix: 0, iy: 0, open: 1, lower: 1, brow: 0, pupil: 1 }
        : { ix: Math.sin(now / 1500) * S.a * 0.28, iy: Math.cos(now / 2100) * S.bb * 0.22, open: 0.92, lower: 1, brow: 0, pupil: 1.12 };
    } else if (dist < S.a * 0.55) {
      const [ix, iy] = track();
      T = { ix, iy, open: 0.62, lower: 1, brow: -0.15, pupil: 1.25 };
    } else {
      const [ix, iy] = track();
      T = { ix, iy, open: 1, lower: 1, brow: 0, pupil: 1 };
    }
    if (now - this.pulseAt < 900) T.brow = Math.max(T.brow, 0.6);

    // Eyes jump between points rather than gliding.
    if (this.still) {
      E.ix = T.ix; E.iy = T.iy; E.open = T.open; E.lower = T.lower; E.brow = T.brow; E.pupil = T.pupil;
      E.vis = flying ? 0 : 1;
    } else {
      if (Math.hypot(T.ix - E.gx, T.iy - E.gy) > S.a * 0.07 || now > E.nextSac) {
        E.gx = T.ix + (R() - 0.5) * 4 * S.k;
        E.gy = T.iy + (R() - 0.5) * 3 * S.k;
        E.nextSac = now + 300 + R() * 900;
      }
      const fs = Math.min(1, 0.3 * dtf), f = Math.min(1, rate * dtf);
      E.ix += (E.gx - E.ix) * fs;
      E.iy += (E.gy - E.iy) * fs;
      E.open += (T.open - E.open) * f;
      E.lower += (T.lower - E.lower) * f;
      E.brow += (T.brow - E.brow) * Math.min(1, 0.1 * dtf);
      E.pupil += (T.pupil - E.pupil) * Math.min(1, 0.06 * dtf);
      E.vis += ((flying ? 0 : 1) - E.vis) * Math.min(1, 0.05 * dtf);
    }

    let blink = 0;
    if (!this.still) {
      if (ph !== "closed" && !flying && now > E.nextBlink) {
        E.blinkAt = now;
        E.nextBlink = now + 1800 + R() * 4200;
        E.dbl = R() < 0.22 ? now + 300 : 0;
      }
      if (E.dbl && now > E.dbl) {
        E.blinkAt = now;
        E.dbl = 0;
      }
      const bp = (now - E.blinkAt) / 190;
      blink = bp >= 0 && bp <= 1 ? Math.sin(Math.PI * bp) : 0;
    }
    const open = E.open * (1 - blink);
    const breathe = ph === "closed" && !this.still ? Math.sin(now / 900) * 2 * S.k : 0;

    const lid = (u: number) => Math.pow(Math.max(0, 1 - u * u), 0.85);
    const up = (u: number) => S.cy + breathe - S.bb * (open - (1 - open) * 0.38) * lid(u);
    const lo = (u: number) => S.cy + breathe + S.bb * E.lower * lid(u);
    const icx = S.cx + E.ix, icy = S.cy + E.iy;
    const inner = S.bb * 0.33 * E.pupil, outer = S.bb * 0.8;
    const inside = (x: number, y: number) => {
      const u = (x - S.cx) / S.a;
      return Math.abs(u) < 1 && y > up(u) + 2 * S.k && y < lo(u) - 2 * S.k;
    };

    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, S.w, S.h);

    // The eye's body: white, iris tint, pupil, catchlight and the shadow under the upper lid.
    if (E.vis > 0.01 && open > 0.03) {
      const p = new Path2D();
      for (let i = 0; i <= 48; i++) {
        const u = -1 + (2 * i) / 48;
        if (i) p.lineTo(S.cx + u * S.a, up(u));
        else p.moveTo(S.cx + u * S.a, up(u));
      }
      for (let i = 48; i >= 0; i--) {
        const u = -1 + (2 * i) / 48;
        p.lineTo(S.cx + u * S.a, lo(u));
      }
      p.closePath();
      ctx.save();
      ctx.clip(p);
      ctx.globalAlpha = E.vis;
      let g = ctx.createRadialGradient(S.cx, S.cy, 0, S.cx, S.cy, S.a);
      g.addColorStop(0, P.scleraIn);
      g.addColorStop(1, P.scleraOut);
      ctx.fillStyle = g;
      ctx.fillRect(S.cx - S.a, S.cy - S.bb * 1.3, S.a * 2, S.bb * 2.6);
      g = ctx.createRadialGradient(icx, icy, inner, icx, icy, outer * 1.08);
      g.addColorStop(0, P.irisTint);
      g.addColorStop(0.85, P.irisTint);
      g.addColorStop(1, P.irisTintEdge);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(icx, icy, outer * 1.08, 0, TAU);
      ctx.fill();
      g = ctx.createRadialGradient(icx, icy, 0, icx, icy, inner * 1.15);
      g.addColorStop(0, P.pupil);
      g.addColorStop(0.78, P.pupil);
      g.addColorStop(1, P.pupilEdge);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(icx, icy, inner * 1.15, 0, TAU);
      ctx.fill();
      const hx = icx + S.bb * 0.2, hy = icy - S.bb * 0.2;
      g = ctx.createRadialGradient(hx, hy, 0, hx, hy, S.bb * 0.12);
      g.addColorStop(0, P.highlight);
      g.addColorStop(1, P.highlightEdge);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(hx, hy, S.bb * 0.12, 0, TAU);
      ctx.fill();
      const top = up(0);
      g = ctx.createLinearGradient(0, top, 0, top + S.bb * 0.5);
      g.addColorStop(0, P.lidShadow);
      g.addColorStop(1, P.lidShadowEdge);
      ctx.fillStyle = g;
      ctx.fillRect(S.cx - S.a, top - 2, S.a * 2, S.bb * 0.5);
      ctx.restore();
    }

    // The flock's path while the eye is dissolved.
    const ft = flying ? (now - this.flyAt) / 1000 : 0;
    const [rx, ry] = P.roam;
    const Fx = S.cx + S.a * 0.42 * rx * Math.sin(ft * 0.45);
    const Fy = S.cy + S.bb * 0.5 * ry * Math.sin(ft * 0.8 + 1);
    const sx = 1 + 0.35 * Math.sin(ft * 0.6), sy = 0.9 - 0.3 * Math.sin(ft * 0.6 + 0.5), fr = 0.4 * Math.sin(ft * 0.33);
    const cr = Math.cos(fr), sr = Math.sin(fr);
    const K = flying ? 0.018 : 0.06;
    const D = flying ? 0.06 : 0.2;
    const shut = ph === "closed" ? Math.max(0, 1 - E.open * 4) : 0;
    const fly = 1 - E.vis;
    const birdBase = Math.max(P.minSize, P.size * S.k) / 24;

    for (const b of this.birds) {
      let tx: number, ty: number, va = 1;
      if (b.role === "mine" && this.mineGone) {
        const back = this.ejectAt && now - this.ejectAt < 4000;
        tx = back ? -80 : S.w + 80;
        ty = back ? S.h + 80 : -80;
        va = 0;
      } else if (flying) {
        const px = b.ox * S.a * 0.5 * sx * rx + Math.sin(ft * 1.3 + b.sd) * 6 * S.k;
        const py = b.oy * S.bb * 1.3 * sy * ry + Math.cos(ft * 1.1 + b.sd) * 6 * S.k;
        tx = Fx + px * cr - py * sr;
        ty = Fy + px * sr + py * cr;
        va = b.role === "mine" ? 1 : 0.85;
      } else if (b.role === "upper") {
        tx = S.cx + b.u * S.a;
        ty = up(b.u) - b.layer * 3.5 * S.k * (0.35 + 0.65 * lid(b.u));
        b.rest = Math.atan2(up(b.u + 0.02) - up(b.u - 0.02), 0.04 * S.a);
        va = 0.95;
      } else if (b.role === "lower") {
        tx = S.cx + b.u * S.a;
        ty = lo(b.u) + b.layer * 3 * S.k * (0.35 + 0.65 * lid(b.u));
        b.rest = Math.atan2(lo(b.u + 0.02) - lo(b.u - 0.02), 0.04 * S.a);
        va = 0.9;
      } else if (b.role === "brow") {
        tx = S.cx + b.u * S.a * 0.8;
        ty = S.cy + breathe - S.bb * 1.55 - E.brow * S.bb * 0.35 + S.bb * 0.45 * b.u * b.u + b.layer * 3.5 * S.k;
        va = (ph === "closed" ? 0.5 : 1) * P.browAlpha;
      } else if (b.role === "lash") {
        tx = S.cx + b.u * S.a * 0.85;
        ty = lo(b.u * 0.85) + (12 + 10 * b.len) * S.k * shut + 3 * S.k;
        b.rest = b.u * 0.9;
        va = 0.85 * shut;
      } else if (b.role === "iris") {
        const ang = b.ang + (this.still ? 0 : now * 0.00008);
        const rad = inner + b.rf * (outer - inner);
        tx = icx + rad * Math.cos(ang);
        ty = icy + rad * Math.sin(ang);
        b.rest = ang;
        va = inside(tx, ty) ? 0.92 : 0;
      } else {
        tx = icx + S.bb * 0.2;
        ty = icy - S.bb * 0.2;
        va = inside(tx, ty) ? 1 : 0;
      }

      if (this.still) {
        b.x = tx; b.y = ty; b.al = va; b.rot = b.rest; b.vx = 0; b.vy = 0;
      } else {
        const kk = K * b.kk;
        b.vx = (b.vx + (tx - b.x) * kk * dtf) * Math.pow(1 - D, dtf);
        b.vy = (b.vy + (ty - b.y) * kk * dtf) * Math.pow(1 - D, dtf);
        b.x += b.vx * dtf;
        b.y += b.vy * dtf;
        b.al += (va - b.al) * Math.min(1, 0.15 * dtf);
        const bank = clamp(b.vx * 0.06, -0.7, 0.7);
        let d = b.rest + bank - b.rot;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        b.rot += d * Math.min(1, 0.2 * dtf);
      }
      if (b.al < 0.02) continue;

      const sp = Math.hypot(b.vx, b.vy);
      b.fp += (0.04 + Math.min(sp, 8) * 0.07) * dtf;
      const s = birdBase * b.sz;
      const flap = this.still ? 1 : 1 + (sp > 0.6 ? 0.45 : 0.12) * Math.sin(b.fp);
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.rot);
      ctx.scale(s, s * flap);
      ctx.globalAlpha = b.al;
      if (b.role === "mine") {
        ctx.fillStyle = b.colStr;
        ctx.shadowColor = P.mine;
        ctx.shadowBlur = 14;
      } else {
        ctx.fillStyle = fly < 0.02 ? b.colStr : fly > 0.98 ? this.flockStr : rgb(mix(b.col, this.flockRgb, fly));
      }
      ctx.fill(this.path);
      ctx.restore();
    }
    this.dirty = false;
  }
}
