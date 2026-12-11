// Background murmuration. Canvas 2D, no libraries.
//
// Meaning (keep it honest): the flock stands for the pool's accepted payments. A payment arrives as one bird with its
// payer's label and waits above the flock while it is screened, then joins (approved) or flies off (declined). A
// withdrawal is one bird leaving, labelled only with the new address. The user's own payment is marked only in their
// browser, because only their recovery note knows which bird it is.
//
// How it moves (cheap, O(n) per frame, no neighbour search):
// - The flock's centre travels a wandering path across a wide stretch of sky. The flock yaws as it turns, so a
//   turn towards the viewer shows it end-on as a thin streak, and it tilts with its climb or dive.
// - Every bird has a fixed place in a packed ball. Shape functions map that place into a ball, a flat sheet that
//   flips edge-on, a ribbon, a crescent, two lobes, and a figure-eight. The flock cycles through them.
// - Each bird reads the shape and path a little in the past (front birds less, back birds more), so every turn and
//   change of shape sweeps through the flock as a wave. Density bands roll along it on top.
// - Birds chase their target with a spring, which smooths everything and lets the cursor scatter them.

export type FlockMode = "idle" | "proving" | "celebrate";

type V3 = [number, number, number];

const INK = "22,21,15"; // ink, same as --text
const MINE = "#1F5E4A"; // starling green: your payment
const AMBER = "#8F620E";
const GREEN = "#2E7D4F";
const RED = "#B23A2E";
const FOCAL = 1100;

const SHAPE_SECONDS = 9; // each shape holds, then blends into the next over the last third
const SHAPES = 6;

interface Member {
  ux: number; uy: number; uz: number; // fixed place in a packed unit ball
  s: number; // 0..1 position along the flock's length (front = 1)
  side: number; // -1 or 1, for the two-lobe shape
  th: number; // fixed angle, for the spiral
  lag: number; // seconds behind the leaders
  jx: number; jy: number; // personal jitter phases
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  flap: number; flapSpeed: number;
  sx: number; sy: number; ss: number; // last screen position and scale
}
type TravellerState = "arriving" | "waiting" | "joining" | "declined" | "departing";
interface Traveller {
  id: number; x: number; y: number; vx: number; vy: number; state: TravellerState; label: string;
  mine: boolean; age: number; flap: number;
}

function seeded(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}
const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

export class Flock {
  private ctx: CanvasRenderingContext2D;
  private W = 0;
  private H = 0;
  private dpr = 1;
  private members: Member[] = [];
  private travellers: Traveller[] = [];
  private target = 900;
  private t = 0;
  private last = 0;
  private raf = 0;
  private mode: FlockMode = "idle";
  private modeAmt = 0;
  private burst = 0;
  private focus = 0.7;
  private focusEase = 0.7;
  private spread = 1;
  private spreadEase = 1;
  private mineIdx = -1;
  private wantMine = false;
  private pointer = { x: -1e4, y: -1e4 };
  private nextId = 1;
  private reduced: boolean;
  private rnd = seeded(7);
  private ro: ResizeObserver;
  // frame cache for the centre path
  private cx = 0;
  private cy = 0;

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D is not available");
    this.ctx = ctx;
    this.reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.resize();
    this.t = 3; // start a few seconds in, so the first frame is already in motion
    this.grow(this.target, true);
    window.addEventListener("pointermove", this.onMove, { passive: true });
    document.addEventListener("pointerleave", this.onLeave);
    document.addEventListener("visibilitychange", this.onVis);
    if (this.reduced) {
      for (let i = 0; i < 120; i++) this.step(1 / 30);
      this.draw();
    } else this.raf = requestAnimationFrame(this.loop);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    window.removeEventListener("pointermove", this.onMove);
    document.removeEventListener("pointerleave", this.onLeave);
    document.removeEventListener("visibilitychange", this.onVis);
  }

  // ---- Public API (pages call these) ----

  /** A payment arrives and waits above the flock while it is screened. Returns an id for approve/decline. */
  arrive(label: string, mine = false, wait = true): number {
    const id = this.nextId++;
    // Come in from the side the flock is on, so travellers never cross the page's text.
    const fromLeft = this.focusEase < 0.5;
    this.travellers.push({
      id, label, mine, age: 0, flap: this.rnd() * 6,
      x: fromLeft ? -30 : this.W + 30, y: this.H * (0.15 + this.rnd() * 0.25), vx: fromLeft ? 160 : -160, vy: 0,
      state: wait ? "arriving" : "joining",
    });
    this.kick();
    return id;
  }
  approve(id: number): void {
    const t = this.travellers.find((b) => b.id === id);
    if (t && t.state !== "declined") { t.state = "joining"; t.age = 0; }
    this.kick();
  }
  decline(id: number): void {
    const t = this.travellers.find((b) => b.id === id);
    if (t) { t.state = "declined"; t.age = 0; t.label = "Declined · refunded to payer"; }
    this.kick();
  }
  /** A withdrawal: one bird leaves the flock. */
  depart(label: string, mine = false): void {
    if (!this.members.length) return;
    const i = mine && this.mineIdx >= 0 ? this.mineIdx : Math.floor(this.rnd() * this.members.length);
    const m = this.members[i];
    this.members.splice(i, 1);
    if (this.mineIdx === i) this.mineIdx = -1;
    else if (this.mineIdx > i) this.mineIdx--;
    this.travellers.push({ id: this.nextId++, label, mine, age: 0, flap: 0, x: m.sx, y: m.sy, vx: 140, vy: -80, state: "departing" });
    this.kick();
  }
  setMode(m: FlockMode): void {
    this.mode = m;
    if (m === "celebrate") this.burst = 1;
    this.kick();
  }
  /** Horizontal home of the flock as a fraction of the width; spread scales its size and how far it roams. */
  setFocus(x: number, spread = 1): void {
    this.focus = x;
    this.spread = spread;
    this.kick();
  }
  setFlockSize(n: number): void {
    this.target = Math.max(200, Math.min(this.W < 700 ? 650 : 1800, Math.round(n)));
    this.grow(this.target, false);
    this.kick();
  }
  setHasMine(v: boolean): void {
    this.wantMine = v;
    if (v && this.mineIdx < 0 && this.members.length) this.mineIdx = this.pickMine();
    if (!v) this.mineIdx = -1;
    this.kick();
  }

  // ---- Internals ----

  private onMove = (e: PointerEvent) => { this.pointer.x = e.clientX; this.pointer.y = e.clientY; };
  private onLeave = () => { this.pointer.x = this.pointer.y = -1e4; };
  private onVis = () => {
    cancelAnimationFrame(this.raf);
    if (!document.hidden && !this.reduced) { this.last = 0; this.raf = requestAnimationFrame(this.loop); }
  };
  /** With reduced motion, settle and redraw once after an event instead of animating. */
  private kick(): void {
    if (!this.reduced) return;
    for (let i = 0; i < 90; i++) this.step(1 / 30);
    this.draw();
  }

  private resize(): void {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.W = Math.max(1, r.width);
    this.H = Math.max(1, r.height);
    this.canvas.width = Math.round(this.W * this.dpr);
    this.canvas.height = Math.round(this.H * this.dpr);
    if (this.reduced) this.draw();
  }

  private get mobile(): boolean {
    return this.W < 760;
  }

  /** Flock radius in px. */
  private get R(): number {
    return Math.min(this.W, this.H) * (this.mobile ? 0.32 : 0.28) * this.spreadEase;
  }

  /** A mid-flock bird, so "yours" is in the crowd, not on its edge. */
  private pickMine(): number {
    let best = 0;
    let bestD = 9;
    for (let k = 0; k < 40; k++) {
      const i = Math.floor(this.rnd() * this.members.length);
      const m = this.members[i];
      const d = Math.abs(m.ux * m.ux + m.uy * m.uy + m.uz * m.uz - 0.2);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  private newMember(): Member {
    let x, y, z, r2;
    do { x = this.rnd() * 2 - 1; y = this.rnd() * 2 - 1; z = this.rnd() * 2 - 1; r2 = x * x + y * y + z * z; } while (r2 > 1 || r2 < 1e-6);
    const f = Math.pow(r2, 0.35); // pack towards the middle: dense core, thin edge
    const ux = x * f, uy = y * f, uz = z * f;
    const s = Math.min(1, Math.max(0, (ux + 1) / 2 + (this.rnd() - 0.5) * 0.08));
    return {
      ux, uy, uz, s, side: this.rnd() < 0.5 ? -1 : 1, th: this.rnd() * Math.PI * 2,
      lag: (1 - s) * 1.25 + this.rnd() * 0.15, jx: this.rnd() * 6.28, jy: this.rnd() * 6.28,
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, flap: this.rnd() * 6.28, flapSpeed: 16 + this.rnd() * 10, sx: 0, sy: 0, ss: 1,
    };
  }

  private grow(n: number, placeNow: boolean): void {
    while (this.members.length > n) {
      const i = this.members.length - 1;
      if (i === this.mineIdx) this.mineIdx = -1;
      this.members.pop();
    }
    while (this.members.length < n) {
      const m = this.newMember();
      if (placeNow) {
        const p = this.target3(m, this.t);
        m.x = p[0]; m.y = p[1]; m.z = p[2];
      } else {
        m.x = this.W * (0.5 + (this.rnd() - 0.5) * 0.6); m.y = -40 - this.rnd() * 120; m.z = 0;
      }
      this.members.push(m);
    }
    if (this.wantMine && this.mineIdx < 0 && this.members.length) this.mineIdx = this.pickMine();
  }

  /** The flock's centre at time T: a slow wandering path around its home. */
  private centre(T: number): [number, number] {
    const ax = this.W * (this.mobile ? 0.12 : 0.17) * this.spreadEase;
    const ay = this.H * (this.mobile ? 0.06 : 0.1) * this.spreadEase;
    const homeY = this.H * (this.mobile ? 0.24 : 0.38);
    return [
      this.W * this.focusEase + ax * (0.62 * Math.sin(T * 0.13) + 0.38 * Math.sin(T * 0.31 + 1.3)),
      homeY + ay * (0.6 * Math.sin(T * 0.17 + 0.5) + 0.4 * Math.sin(T * 0.37 + 2.1)),
    ];
  }

  /** One shape, in flock units: x along the flight direction, y up the screen, z into depth. */
  private shape(k: number, m: Member, T: number): V3 {
    switch (k) {
      case 0: // dense ball
        return [m.ux * 1.05, m.uy * 0.72, m.uz];
      case 1: { // flat sheet that slowly flips edge-on and back
        const a = T * 0.45;
        const y = m.uy * 1.05, z = m.uz * 0.1;
        return [m.ux * 1.6, y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
      }
      case 2: { // long undulating ribbon
        const u = m.s - 0.5;
        return [u * 3.0, m.uy * 0.17 + 0.34 * Math.sin(m.s * 6.5 + T * 1.1), m.uz * 0.25 + 0.3 * Math.cos(m.s * 4.5 + T * 0.7)];
      }
      case 3: { // crescent
        const phi = (m.s - 0.5) * 2.5;
        const rho = 1.2 + m.uy * 0.24;
        return [rho * Math.sin(phi) * 1.15, 0.95 * rho * (1 - Math.cos(phi)) - 0.55, m.uz * 0.4];
      }
      case 4: // two lobes that drift apart and back
        return [m.side * (0.95 + 0.25 * Math.sin(T * 0.5)) + m.ux * 0.6, m.uy * 0.5 + m.side * 0.2 * Math.sin(T * 0.7), m.uz * 0.6];
      default: { // figure-eight
        const phi = m.s * Math.PI * 2 + T * 0.25;
        return [1.5 * Math.sin(phi) + m.ux * 0.14, 0.85 * Math.sin(phi) * Math.cos(phi) + m.uy * 0.14, m.uz * 0.35 + 0.35 * Math.cos(phi)];
      }
    }
  }

  /** Where a member wants to be (screen px, z = depth), reading the flock's path and shape `lag` seconds ago. */
  private target3(m: Member, now: number): V3 {
    const T = now - m.lag;
    // shape: hold, then blend into the next over the last third
    const cyc = T / SHAPE_SECONDS;
    const k = Math.floor(cyc);
    const w = smooth(((cyc - k) - 0.62) / 0.38);
    const a = this.shape(((k % SHAPES) + SHAPES) % SHAPES, m, T);
    let x: number, y: number, z: number;
    if (w > 0) {
      const b = this.shape((((k + 1) % SHAPES) + SHAPES) % SHAPES, m, T);
      x = a[0] + (b[0] - a[0]) * w; y = a[1] + (b[1] - a[1]) * w; z = a[2] + (b[2] - a[2]) * w;
    } else { [x, y, z] = a; }

    // proving: the flock winds into a tight spiral
    if (this.modeAmt > 0.001) {
      const r = Math.sqrt(m.ux * m.ux + m.uy * m.uy + 0.0001);
      const ang = m.th + now * 1.7 + r * 4;
      const kk = this.modeAmt;
      x = x * (1 - kk) + Math.cos(ang) * r * 0.95 * kk;
      y = y * (1 - kk) + Math.sin(ang) * r * 0.42 * kk;
      z = z * (1 - kk) + m.uz * 0.2 * kk;
    }

    // breathing and a density wave rolling from front to back
    const br = 1 + 0.07 * Math.sin(T * 0.7);
    x = x * br + 0.11 * Math.sin(3.3 * x - 2.3 * T);
    y *= br;

    // fly in the direction of travel: yaw with horizontal speed (end-on in a turn), tilt with climb or dive
    const [c0x, c0y] = this.centre(T - 0.06);
    const [c1x, c1y] = this.centre(T + 0.06);
    const dx = (c1x - c0x) / 0.12, dy = (c1y - c0y) / 0.12;
    const yaw = Math.acos(Math.tanh(dx / 45)); // 0 = flying right, PI = flying left, PI/2 = towards you
    const cyw = Math.cos(yaw), syw = Math.sin(yaw);
    const X = x * cyw + z * syw;
    const Z = -x * syw + z * cyw;
    const tilt = Math.max(-0.6, Math.min(0.6, Math.atan2(dy, Math.abs(dx) + 25)));
    const ct = Math.cos(tilt), st = Math.sin(tilt);
    const R = this.R;
    const [cx, cy] = this.centre(T);
    return [cx + (X * ct - y * st) * R, cy + (X * st + y * ct) * R, Z * R];
  }

  private loop = (ms: number) => {
    const dt = this.last ? Math.min(0.05, (ms - this.last) / 1000) : 1 / 60;
    this.last = ms;
    this.step(dt);
    this.draw();
    this.raf = requestAnimationFrame(this.loop);
  };

  private step(dt: number): void {
    this.t += dt;
    const e = 1 - Math.exp(-dt * 1.1);
    this.focusEase += (this.focus - this.focusEase) * e;
    this.spreadEase += (this.spread - this.spreadEase) * e;
    this.modeAmt += ((this.mode === "proving" ? 1 : 0) - this.modeAmt) * (1 - Math.exp(-dt * 2.2));
    this.burst *= Math.exp(-dt * 1.5);
    if (this.mode === "celebrate" && this.burst < 0.02) this.mode = "idle";

    [this.cx, this.cy] = this.centre(this.t);
    const R = this.R;
    const damp = Math.exp(-dt * 3.6);
    const px = this.pointer.x, py = this.pointer.y;
    const fear = (this.mobile ? 90 : 150) ** 2;
    const jit = R * 0.035;
    for (const m of this.members) {
      const p = this.target3(m, this.t);
      let ax = (p[0] + jit * Math.sin(this.t * 1.3 + m.jx) - m.x) * 7;
      let ay = (p[1] + jit * Math.cos(this.t * 1.1 + m.jy) - m.y) * 7;
      const az = (p[2] - m.z) * 7;
      // cursor acts like a falcon: birds near it swerve away hard
      const dx = m.sx - px, dy = m.sy - py, d2 = dx * dx + dy * dy;
      if (d2 < fear) {
        const f = (1 - d2 / fear) * 5200 / Math.sqrt(d2 + 60);
        ax += dx * f * 0.06; ay += dy * f * 0.06;
      }
      if (this.burst > 0.02) { ax += (m.x - this.cx) * this.burst * 7; ay += (m.y - this.cy) * this.burst * 7; }
      m.vx = (m.vx + ax * dt) * damp; m.vy = (m.vy + ay * dt) * damp; m.vz = (m.vz + az * dt) * damp;
      m.x += m.vx * dt; m.y += m.vy * dt; m.z += m.vz * dt;
      m.flap += dt * m.flapSpeed;
    }

    // travellers: payments being screened wait above the flock's home, not its wandering centre
    const homeX = this.W * this.focusEase, homeY = this.H * (this.mobile ? 0.24 : 0.38);
    let seat = 0;
    for (const b of this.travellers) {
      b.age += dt; b.flap += dt * 17;
      let tx: number, ty: number, speed = 170;
      if (b.state === "arriving" || b.state === "waiting") {
        const hx = Math.max(60, Math.min(this.W - 200, homeX + R * 0.2));
        const hy = Math.max(140, homeY - R * 1.7 - seat * 40);
        seat++;
        const ang = b.age * 1.3 + seat;
        tx = hx + Math.cos(ang) * 28; ty = hy + Math.sin(ang) * 12;
        if (b.state === "arriving" && Math.hypot(b.x - hx, b.y - hy) < 60) b.state = "waiting";
        speed = b.state === "waiting" ? 90 : 180;
      } else if (b.state === "joining") {
        tx = this.cx; ty = this.cy; speed = 200;
        if (Math.hypot(b.x - this.cx, b.y - this.cy) < R * 0.5) { this.adopt(b); b.age = -1; }
      } else if (b.state === "declined") {
        tx = this.focusEase < 0.5 ? -400 : this.W + 400; ty = b.y - 30; speed = 180;
      } else {
        tx = this.W + 400; ty = -300; speed = 190;
      }
      const dx = tx - b.x, dy = ty - b.y, d = Math.hypot(dx, dy) + 1e-3;
      const want = Math.min(speed, d * 2.2);
      b.vx += ((dx / d) * want - b.vx) * (1 - Math.exp(-dt * 2.4));
      b.vy += ((dy / d) * want - b.vy) * (1 - Math.exp(-dt * 2.4));
      b.x += b.vx * dt; b.y += b.vy * dt;
    }
    this.travellers = this.travellers.filter(
      (b) => b.age >= 0 && b.x > -260 && b.x < this.W + 260 && b.y > -240 && !(b.state !== "arriving" && b.state !== "waiting" && b.state !== "joining" && b.age > 14),
    );
  }

  /** An approved payment joins the flock as a member. */
  private adopt(b: Traveller): void {
    const m = this.newMember();
    m.x = b.x; m.y = b.y; m.vx = b.vx; m.vy = b.vy; m.flap = b.flap;
    this.members.push(m);
    if (b.mine) { this.mineIdx = this.members.length - 1; this.wantMine = true; }
  }

  private draw(): void {
    const { ctx, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.W, this.H);
    const mobile = this.mobile;
    const base = mobile ? 0.34 : 1; // on phones the flock sits behind text, so keep it faint
    const cx = this.cx, cy = this.cy;

    // members in depth buckets: far = small and faint, near = large and dark
    const B = 7;
    const buckets: Member[][] = Array.from({ length: B }, () => []);
    for (let i = 0; i < this.members.length; i++) {
      const m = this.members[i];
      const s = FOCAL / (FOCAL + m.z);
      m.ss = s;
      m.sx = cx + (m.x - cx) * s;
      m.sy = cy + (m.y - cy) * s;
      if (i === this.mineIdx) continue;
      const k = Math.max(0, Math.min(B - 1, Math.floor((s - 0.82) / 0.055)));
      buckets[k].push(m);
    }
    const size0 = mobile ? 1.5 : 1.9;
    for (let k = 0; k < B; k++) {
      const list = buckets[k];
      if (!list.length) continue;
      ctx.fillStyle = `rgba(${INK},${Math.min(0.96, (0.46 + k * 0.085) * base)})`;
      ctx.beginPath();
      for (const m of list) this.birdPath(m.sx, m.sy, m.vx, m.vy, m.flap, size0 + k * 0.36);
      ctx.fill();
    }

    // the user's own payment, marked only in this browser
    if (this.mineIdx >= 0 && this.members[this.mineIdx]) {
      const m = this.members[this.mineIdx];
      ctx.strokeStyle = "rgba(31,94,74,0.45)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(m.sx, m.sy, 12 + Math.sin(this.t * 3) * 1.6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = MINE;
      ctx.beginPath();
      this.birdPath(m.sx, m.sy, m.vx, m.vy, m.flap, 4.6);
      ctx.fill();
      if (!mobile) this.pill(m.sx + 17, m.sy - 19, "Your payment", MINE);
    }

    // travellers with labels
    for (const b of this.travellers) {
      const color = b.state === "declined" ? RED : b.state === "departing" ? GREEN : b.mine ? MINE : b.state === "joining" ? GREEN : AMBER;
      ctx.fillStyle = color;
      ctx.beginPath();
      this.birdPath(b.x, b.y, b.vx, b.vy, b.flap, 4.6);
      ctx.fill();
      const text = b.state === "waiting" || b.state === "arriving" ? `${b.label} · pending screening` : b.state === "joining" ? `${b.label} · approved` : b.label;
      const onScreen = b.x > -4 && b.x < this.W + 4 && b.y > -4;
      if (onScreen && (!mobile || b.mine)) this.pill(b.x + 14, b.y - 16, text, color);
    }
  }

  /** A small starling seen from below: swept wings that flap, pointing along its velocity. */
  private birdPath(x: number, y: number, vx: number, vy: number, flap: number, size: number): void {
    const { ctx } = this;
    const sp = Math.hypot(vx, vy) + 1e-3;
    const hx = vx / sp, hy = vy / sp; // heading
    const nx = -hy, ny = hx; // wing direction
    const w = Math.sin(flap);
    const span = size * (1.55 + 0.35 * w); // wings shorten as they fold
    const sweep = size * (0.55 + 0.45 * w);
    ctx.moveTo(x + hx * size * 0.8, y + hy * size * 0.8);
    ctx.lineTo(x + nx * span - hx * sweep, y + ny * span - hy * sweep);
    ctx.lineTo(x - hx * size * 0.3, y - hy * size * 0.3);
    ctx.lineTo(x - nx * span - hx * sweep, y - ny * span - hy * sweep);
    ctx.closePath();
  }

  private pill(x: number, y: number, text: string, color: string): void {
    const { ctx } = this;
    ctx.font = '500 12px "Instrument Sans Variable", "Instrument Sans", system-ui, sans-serif';
    const w = ctx.measureText(text).width + 27;
    const X = Math.min(Math.max(8, x), this.W - w - 8);
    ctx.fillStyle = "rgba(251,249,244,0.95)";
    ctx.strokeStyle = "rgba(22,21,15,0.12)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(X, y - 11, w, 22, 11);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(X + 10, y, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#16150F";
    ctx.textBaseline = "middle";
    ctx.fillText(text, X + 17, y + 0.5);
  }
}
