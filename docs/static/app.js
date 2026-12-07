'use strict';
const $ = (s, el = document) => el.querySelector(s);
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
};
const getJSON = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(u); return r.json(); });
const loadImage = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error(src)); i.src = src; });
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);
const COL = { blue: [31, 119, 180], red: [214, 39, 40], navy: [35, 57, 91], ink: '#1b1b1b', ink2: '#4d4d4d', ink3: '#8a8a8a', line: '#e4e4e1', gray: [190, 198, 206] };
const CAT = [[31, 119, 180], [255, 127, 14], [44, 160, 44], [148, 103, 189], [140, 86, 75], [227, 119, 194], [127, 127, 127], [188, 189, 34], [23, 190, 207], [174, 199, 232], [255, 187, 120], [152, 223, 138]];
const rgbs = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const MONO = '11px "IBM Plex Mono", monospace';

function fitCanvas(cv) {
  const r = cv.getBoundingClientRect();
  const d = window.devicePixelRatio || 1;
  const W = Math.max(10, r.width), H = Math.max(10, r.height);
  if (cv.width !== Math.round(W * d) || cv.height !== Math.round(H * d)) { cv.width = Math.round(W * d); cv.height = Math.round(H * d); }
  const ctx = cv.getContext('2d');
  ctx.setTransform(d, 0, 0, d, 0, 0);
  return { ctx, W, H };
}

class Player {
  constructor(el, stages, onFrame) {
    this.n = stages.length; this.t = 0; this.clock = 0; this.playing = true; this.onFrame = onFrame; this.visible = true;
    this.btn = h('button', { class: 'play', type: 'button', 'aria-label': 'pause' }, '❙❙');
    this.range = h('input', { type: 'range', min: '0', max: String(this.n - 1), step: '0.001', value: '0', 'aria-label': 'stage' });
    this.ticks = h('div', { class: 'ticks' }, stages.map((s, k) => h('button', { type: 'button', onclick: () => this.jump(k) }, s)));
    this.label = h('div', { class: 'stage' });
    el.innerHTML = '';
    el.append(this.btn, h('div', { class: 'track' }, this.range, this.ticks), this.label);
    this.btn.addEventListener('click', () => this.toggle());
    this.range.addEventListener('input', () => { this.pause(); this.t = +this.range.value; this.clock = this.t * Player.STAGE; });
    new IntersectionObserver((e) => { this.visible = e[0].isIntersecting; }).observe(el.parentElement);
    let last = performance.now();
    const loop = (now) => {
      const dt = Math.min(.1, (now - last) / 1000); last = now;
      if (this.visible) {
        if (this.playing) {
          this.clock += dt;
          const total = Player.STAGE * (this.n - 1) + Player.END;
          if (this.clock > total) this.clock = 0;
          const k = Math.floor(this.clock / Player.STAGE), c = this.clock - k * Player.STAGE;
          this.t = k >= this.n - 1 ? this.n - 1 : k + smooth(clamp((c - Player.DWELL) / (Player.STAGE - Player.DWELL)));
          this.range.value = String(this.t);
        }
        this.onFrame(this.t, now / 1000);
        const k = Math.round(this.t);
        this.ticks.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', i === k));
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
  setLabel(s) { this.label.textContent = s; }
  pause() { this.playing = false; this.btn.textContent = '▶'; this.btn.setAttribute('aria-label', 'play'); }
  play() { this.playing = true; this.btn.textContent = '❙❙'; this.btn.setAttribute('aria-label', 'pause'); this.clock = Math.round(this.t) * Player.STAGE; }
  toggle() { if (this.playing) this.pause(); else this.play(); }
  jump(k) { this.pause(); this.t = k; this.clock = k * Player.STAGE; this.range.value = String(k); }
  restart() { this.t = 0; this.clock = 0; this.range.value = '0'; }
}
Player.STAGE = 3.6; Player.DWELL = 1.6; Player.END = 2.5;
const ORANGE = [255, 127, 14], CYAN = [0, 170, 230], MAGENTA = [232, 40, 200], LIGHT = [205, 205, 205];
const AXC = [[214, 39, 40], [44, 160, 44], [31, 119, 180]];
const VIEW0 = { yaw: -.62, pitch: .4, zoom: 1 };
const CUBE = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]];
const EDGES = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
const f3 = (v, d = 3) => Number(v).toFixed(d);
const RGBSpace = {
  makeProj(W, H) {
    const { yaw, pitch, zoom } = this.view, cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const S = .46 * Math.min(W, H) * zoom, ox = W / 2, oy = H / 2 + .03 * H;
    const P = (r, g, b) => {
      const x = r - .5, y = g - .5, z = b - .5, x1 = x * cy - y * sy, y1 = x * sy + y * cy;
      return [ox + x1 * S, oy - (z * cp + y1 * sp) * S];
    };
    P.depth = (r, g, b) => { const x = r - .5, y = g - .5, z = b - .5; return (x * sy + y * cy) * cp - z * sp; };
    return P;
  },
  imageMap(W, H) {
    const d = this.d, sc = Math.min(W / d.w, H / d.h), ox = (W - d.w * sc) / 2, oy = (H - d.h * sc) / 2;
    return { sc, ox, oy, map: (x, y) => [ox + (x + .5) * sc, oy + (y + .5) * sc] };
  },
  drawAxes(ctx, P) {
    ctx.font = MONO; ctx.lineCap = 'round';
    for (let ax = 0; ax < 3; ax++) {
      const c0 = [.5, .5, .5], c1 = [.5, .5, .5]; c0[ax] = 0; c1[ax] = 1;
      const v = P.depth(...c0) > P.depth(...c1) ? 0 : 1, o = [0, 1, 2].filter((i) => i !== ax);
      const pt = (u, w) => { const p = [0, 0, 0]; p[ax] = v; p[o[0]] = u; p[o[1]] = w; return P(...p); };
      ctx.fillStyle = '#f5f6f8'; ctx.beginPath(); [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([u, w], i) => { const q = pt(u, w); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#e3e5e9'; ctx.lineWidth = 1;
      for (const g of [.25, .5, .75]) {
        let a = pt(g, 0), b = pt(g, 1); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
        a = pt(0, g); b = pt(1, g); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      }
    }
    ctx.strokeStyle = '#d9dce1'; ctx.lineWidth = 1;
    for (const [i, j] of EDGES) { const a = P(...CUBE[i]), b = P(...CUBE[j]); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
    const out = [[0, -1, -1], [-1, 0, -1], [-1, -1, 0]].map((v) => v.map((x) => x / Math.SQRT2));
    ['R', 'G', 'B'].forEach((name, ax) => {
      const at = (v, s = 0) => { const p = [0, 0, 0]; p[ax] = v; return P(...p.map((x, i) => x + s * out[ax][i])); };
      const a = at(0), b = at(1);
      ctx.strokeStyle = rgbs(AXC[ax]); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      ctx.fillStyle = COL.ink3; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const v of [0, .25, .5, .75, 1]) {
        const p0 = at(v), p1 = at(v, .035), pl = at(v, .1);
        ctx.strokeStyle = rgbs(AXC[ax]); ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.stroke();
        if (v > 0 || ax === 0) ctx.fillText(v === 0 ? '0' : String(v), pl[0], pl[1]);
      }
      const lab = at(.5, .22);
      ctx.font = '600 13px "IBM Plex Sans", sans-serif'; ctx.fillStyle = rgbs(AXC[ax]); ctx.fillText(name, lab[0], lab[1]); ctx.font = MONO;
      ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
    });
  }
};

const C12_STAGES = ['image', 'after 1-1', 'pixels', 'RGB space', 'colours', 'neighbourhood', 'clusters', 'sonar', 'not sonar', 'result'];

class Step12Figure {
  constructor() {
    this.cImg = $('#c-img'); this.cSpace = $('#c-space'); this.cFly = $('#c-fly');
    this.view = { ...VIEW0 }; this.d = null; this.lastStage = -1;
    this.player = new Player($('#c-player'), C12_STAGES.slice(1).map((_, i) => String(i + 1)), (t) => this.frame(t + 1));
    let drag = null;
    this.cSpace.addEventListener('pointerdown', (e) => { drag = [e.clientX, e.clientY]; this.cSpace.setPointerCapture(e.pointerId); this.cSpace.classList.add('dragging'); });
    this.cSpace.addEventListener('pointermove', (e) => {
      if (!drag) return;
      this.view.yaw -= (e.clientX - drag[0]) * .009;
      this.view.pitch = clamp(this.view.pitch + (e.clientY - drag[1]) * .009, -Math.PI / 2 + .02, Math.PI / 2 - .02);
      drag = [e.clientX, e.clientY];
    });
    const end = () => { drag = null; this.cSpace.classList.remove('dragging'); };
    this.cSpace.addEventListener('pointerup', end); this.cSpace.addEventListener('pointercancel', end);
    this.cSpace.addEventListener('dblclick', () => { this.view = { ...VIEW0 }; });
  }

  async load(id) {
    const base = `data/step12/${id}`, tok = (this.tok = (this.tok || 0) + 1);
    const [d, img, m11, m12] = await Promise.all([getJSON(`${base}/step12.json`), loadImage(`${base}/original.jpg`), loadImage(`${base}/m11.png`), loadImage(`${base}/m12.png`)]);
    if (tok !== this.tok) return;
    this.d = d; this.img = img;
    const tint = (im, c, a) => Step11Figure.prototype.paint.call(null, im, (v) => (v > 127 ? [...c, a] : [0, 0, 0, 0]));
    this.ov11 = tint(m11, MAGENTA, 200); this.veil11 = tint(m11, [235, 235, 235], 215); this.ov12 = tint(m12, MAGENTA, 200);
    const c = d.col, n = c.px.length;
    this.n = n; this.crgb = Float32Array.from(c.rgb, (v) => v / 255);
    const lw = c.px.map((v) => Math.log10(v + 1)), lmax = Math.max(...lw, 1);
    this.csize = Float32Array.from(lw, (v) => 1.2 + 4.2 * v / lmax);
    const ex = d.example.rgb, r2 = (d.eps) ** 2;
    this.isNb = Uint8Array.from({ length: n }, (_, i) => ((c.rgb[3 * i] - ex[0]) ** 2 + (c.rgb[3 * i + 1] - ex[1]) ** 2 + (c.rgb[3 * i + 2] - ex[2]) ** 2 <= r2 ? 1 : 0));
    this.prgb = Float32Array.from(d.px.rgb, (v) => v / 255); this.np = d.px.x.length;
    this.delay = Float32Array.from({ length: this.np }, (_, i) => ((i * .6180339) % 1) * .45);
    this.lastStage = -1;
    this.player.restart(); this.player.play();
  }

  frame(t) {
    if (!this.d) return;
    const s = Math.round(t);
    if (s !== this.lastStage) { this.lastStage = s; this.stageText(s); }
    const k = Math.min(Math.floor(t), C12_STAGES.length - 2), f = t - k;
    const flying = k === 2 && f > 0 && f < 1;
    const im = this.drawImage(t, k, f);
    const P = this.drawSpace(t, flying);
    this.drawFly(flying ? f : 0, im, P);
  }

  drawImage(t, k, f) {
    const { ctx, W, H } = fitCanvas(this.cImg), d = this.d;
    ctx.clearRect(0, 0, W, H);
    const im = this.imageMap(W, H), { sc, ox, oy, map } = im, w = d.w * sc, hh = d.h * sc;
    ctx.drawImage(this.img, ox, oy, w, hh);
    const boxes = (a) => { ctx.globalAlpha = a; ctx.strokeStyle = 'rgb(255,200,0)'; ctx.lineWidth = 1.5; for (const [x0, y0, x1, y1] of d.boxes) ctx.strokeRect(ox + x0 * sc, oy + y0 * sc, (x1 - x0) * sc, (y1 - y0) * sc); };
    const dots = (a, col) => { const r = Math.max(1.3, sc * 1.1); for (let i = 0; i < this.np; i++) { const p = map(d.px.x[i], d.px.y[i]); ctx.globalAlpha = a; ctx.fillStyle = col(i); ctx.fillRect(p[0] - r / 2, p[1] - r / 2, r, r); } };
    const layer = (s, a) => {
      if (a <= .01) return;
      if (s === 0) boxes(a);
      if (s >= 1 && s <= 7) { ctx.globalAlpha = a; ctx.drawImage(this.veil11, ox, oy, w, hh); }
      if (s === 1) { ctx.globalAlpha = a * .8; ctx.drawImage(this.ov11, ox, oy, w, hh); }
      if (s === 2) dots(a, () => rgbs(COL.blue));
      if (s === 7) dots(a, (i) => (d.px.son[i] ? rgbs(ORANGE) : rgbs(MAGENTA)));
      if (s === 8) { ctx.globalAlpha = a; ctx.drawImage(this.veil11, ox, oy, w, hh); ctx.drawImage(this.ov12, ox, oy, w, hh); }
      if (s === 9) { ctx.globalAlpha = a; ctx.drawImage(this.ov11, ox, oy, w, hh); ctx.drawImage(this.ov12, ox, oy, w, hh); boxes(a); }
      ctx.globalAlpha = 1;
    };
    layer(k, 1 - smooth(f)); layer(k + 1, smooth(f));
    return im;
  }

  drawSpace(t, flying) {
    const { ctx, W, H } = fitCanvas(this.cSpace), d = this.d;
    ctx.clearRect(0, 0, W, H);
    const P = this.makeProj(W, H), w = (s) => clamp(1 - Math.abs(t - s));
    this.drawAxes(ctx, P);
    const pa = w(3) * (flying ? 0 : 1);
    if (pa > .01) {
      for (let i = 0; i < this.np; i++) { const q = P(this.prgb[3 * i], this.prgb[3 * i + 1], this.prgb[3 * i + 2]); ctx.globalAlpha = pa * .8; ctx.fillStyle = `rgb(${d.px.rgb[3 * i]},${d.px.rgb[3 * i + 1]},${d.px.rgb[3 * i + 2]})`; ctx.fillRect(q[0] - 1, q[1] - 1, 2, 2); }
    }
    const ca = clamp(t - 3);
    if (ca > .01) {
      const c = d.col, nbA = w(5);
      const colOf = (i) => {
        const own = [c.rgb[3 * i], c.rgb[3 * i + 1], c.rgb[3 * i + 2]];
        const lab = c.lab[i], clus = lab >= 0 ? CAT[lab % CAT.length] : LIGHT;
        const sonar = c.son[i] ? ORANGE : (lab >= 0 ? COL.blue : LIGHT);
        const fin = c.son[i] ? own : MAGENTA;
        const steps = [[4, own, .85], [5, own, this.isNb[i] ? .95 : .12], [6, clus, lab >= 0 ? .9 : .45], [7, sonar, c.son[i] ? .85 : .6], [8, fin, c.son[i] ? .18 : .9], [9, fin, c.son[i] ? .18 : .9]];
        let A = steps[0], B = steps[0];
        for (let j = 0; j < steps.length; j++) { if (t >= steps[j][0]) A = steps[j]; if (t >= steps[j][0] && j + 1 < steps.length) B = steps[j + 1]; }
        const u = clamp(t - A[0]);
        return [lerp(A[1][0], B[1][0], u), lerp(A[1][1], B[1][1], u), lerp(A[1][2], B[1][2], u), lerp(A[2], B[2], u)];
      };
      const order = Array.from({ length: this.n }, (_, i) => i);
      for (const i of order) {
        const cc = colOf(i), q = P(this.crgb[3 * i], this.crgb[3 * i + 1], this.crgb[3 * i + 2]), r = this.csize[i];
        ctx.globalAlpha = ca * cc[3]; ctx.fillStyle = rgbs(cc); ctx.beginPath(); ctx.arc(q[0], q[1], r / 2 + .3, 0, 2 * Math.PI); ctx.fill();
      }
      if (nbA > .01) this.drawBall(ctx, P, nbA);
    }
    ctx.globalAlpha = 1;
    const leg = [];
    if (t > 5.5 && t < 6.5) leg.push([rgbs(CAT[0]), `${d.clusters.length} clusters`], [rgbs(LIGHT), `noise (${d.n_noise_colours.toLocaleString()} colours)`]);
    if (t > 6.5 && t < 8) leg.push([rgbs(ORANGE), 'sonar clusters'], [rgbs(COL.blue), 'other clusters'], [rgbs(LIGHT), 'noise']);
    if (t > 7.5) leg.push([rgbs(MAGENTA), 'colour not used by the sonar']);
    if (t > 3.5 && t < 5.5) leg.push([rgbs([150, 150, 150]), 'dot size ~ log(pixels of that colour)']);
    if (leg.length) legend(ctx, W - 8, 8, leg);
    return P;
  }

  drawBall(ctx, P, a) {
    const d = this.d, c = d.example.rgb.map((v) => v / 255), r = d.eps / 255;
    ctx.globalAlpha = a; ctx.strokeStyle = rgbs(COL.navy); ctx.lineWidth = 1.4;
    for (const ax of [0, 1, 2]) {
      const o = [0, 1, 2].filter((i) => i !== ax);
      ctx.beginPath();
      for (let j = 0; j <= 40; j++) { const th = j / 40 * 2 * Math.PI, p = c.slice(); p[o[0]] += r * Math.cos(th); p[o[1]] += r * Math.sin(th); const q = P(...p); j ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }
      ctx.stroke();
    }
    const q = P(...c); ctx.fillStyle = `rgb(${d.example.rgb.join(',')})`; ctx.beginPath(); ctx.arc(q[0], q[1], 5, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
    const lines = [`colour (${d.example.rgb.join(', ')}): ${d.example.own_px.toLocaleString()} px`, `within ε = ${d.eps}: ${d.example.n_nb.toLocaleString()} colours, ${d.example.nb_px.toLocaleString()} px`,
      `core if ≥ ${d.min_px.toLocaleString()} px (${pct(d.minf, 1)} of ${d.n_left.toLocaleString()})`];
    ctx.font = MONO; ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fillRect(6, 6, 300, 18 * lines.length + 8);
    ctx.fillStyle = COL.ink; lines.forEach((s, i) => ctx.fillText(s, 12, 22 + 18 * i));
    ctx.globalAlpha = 1;
  }

  drawFly(f, im, P) {
    const fc = fitCanvas(this.cFly), ctx = fc.ctx;
    ctx.clearRect(0, 0, fc.W, fc.H);
    if (f <= 0) return;
    const o = this.cFly.getBoundingClientRect(), li = this.cImg.getBoundingClientRect(), rs = this.cSpace.getBoundingClientRect();
    const lx = li.left - o.left, ly = li.top - o.top, rx = rs.left - o.left, ry = rs.top - o.top, d = this.d;
    for (let i = 0; i < this.np; i++) {
      const u = smooth(clamp((f - this.delay[i]) / .55));
      const a = im.map(d.px.x[i], d.px.y[i]), b = P(this.prgb[3 * i], this.prgb[3 * i + 1], this.prgb[3 * i + 2]);
      const x = lerp(lx + a[0], rx + b[0], u), y = lerp(ly + a[1], ry + b[1], u) - Math.sin(Math.PI * u) * 60;
      ctx.fillStyle = `rgb(${lerp(COL.blue[0], d.px.rgb[3 * i], u) | 0},${lerp(COL.blue[1], d.px.rgb[3 * i + 1], u) | 0},${lerp(COL.blue[2], d.px.rgb[3 * i + 2], u) | 0})`;
      ctx.fillRect(x - 1, y - 1, 2, 2);
    }
  }

  stageText(s) {
    const d = this.d, son = d.clusters.filter((c) => c.sonar), nclu = d.clusters.length;
    const pctS = (v, dd = 1) => `${(100 * v).toFixed(dd)} %`;
    const T = [
      ['RGB space', `Input image, ${d.w} × ${d.h} px, labelled boxes in yellow.`],
      ['RGB space', `Pixels flagged by step 1-1 (${pctS(d.stats.m11)}) are veiled. Step 1-2 uses the remaining ${d.n_left.toLocaleString()} pixels.`],
      ['RGB space', `${this.np.toLocaleString()} sample pixels (blue), only to show where the colours come from.`],
      ['RGB space · pixels', 'Each pixel moves to its colour (R, G, B in 0–255). One colour map paints the sonar, so its pixels form one connected trail from black upward.'],
      ['RGB space · distinct colours', `${d.n_colours.toLocaleString()} distinct colours, each weighted by its pixel count (dot size, ${d.col.px.length.toLocaleString()} shown).`],
      ['RGB space · neighbourhood', `DBSCAN: a colour is a core colour if the colours within ε = ${d.eps} hold ≥ ${pctS(d.minf)} of the remaining pixels (${d.min_px.toLocaleString()} px). On ${d.clean.n_cal} clean calibration images this flags ${pctS(d.clean.flagged, 0)} of the pixels.`],
      ['RGB space · clusters', `${nclu} cluster${nclu === 1 ? '' : 's'} and ${d.n_noise_colours.toLocaleString()} noise colours (gray, ${d.noise_px.toLocaleString()} px). Anti-aliased rims have few pixels per colour, so they cannot bridge an overlay to the sonar.`],
      ['RGB space · the sonar', `Sonar = the largest cluster ∪ the cluster of the darkest colour (${d.black.rgb.join(', ')}): ${son.length} cluster${son.length === 1 ? '' : 's'}, ${pctS(d.stats.son_share)} of the remaining pixels (orange).`],
      ['RGB space · not the sonar', `Colours outside the sonar clusters are contamination. Pieces < 32 px are dropped, the rest widened by 2 px: ${pctS(d.stats.m12)} of the image (magenta).`],
      ['RGB space · result', `Mask = texture ∪ colour: ${pctS(d.stats.final)} of the image. Box check: if ≥ 20 % of the box pixels are flagged, the colour flags inside the boxes are dropped. Here ${pctS(d.stats.box_share)}: ${d.stats.box_reset ? 'applied' : 'not applied'}.`],
    ][s];
    $('#c-t1').textContent = T[0]; $('#c-text').textContent = T[1];
    $('#c-c0').textContent = d.title;
    this.player.setLabel(`step 1-2.${s} / ${C12_STAGES.length - 1}: ${C12_STAGES[s]}`);
  }
}
Object.assign(Step12Figure.prototype, RGBSpace);

async function initStep12() {
  const idx = await getJSON('data/step12/index.json');
  const fig = new Step12Figure();
  picker($('#c-pick'), idx.images.map((it) => ({ ...it, src: `data/step12/${it.thumb}` })), (it) => fig.load(it.id));
  $('#c-pick button')?.click();
}

const T_STAGES = ['image', 'features', 'clean sonar', 'normal model', 'this image', 'score', 'threshold', 'mask'];
const T_MODE = ['grid', 'grid', 'plane', 'plane', 'plane', 'plane', 'hist', 'plane'];
const RAMP = [[13, 8, 48], [84, 15, 109], [170, 40, 99], [236, 100, 40], [252, 219, 130]];
const SCORE_DOMAIN = [-5, 30];
function ramp(t) {
  t = clamp(t) * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(t)), f = t - i;
  return [0, 1, 2].map((k) => lerp(RAMP[i][k], RAMP[i + 1][k], f));
}
const b64i8 = (s) => { const b = atob(s), a = new Int8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = (b.charCodeAt(i) << 24) >> 24; return a; };
const dequant = (a, q) => { let r = 12345; return Float32Array.from(a, (v) => { r = (r * 16807) % 2147483647; return (v + r / 2147483647 - .5) / q; }); };
const pct = (v, d = 1) => `${(100 * v).toFixed(d)} %`;
function legend(ctx, xr, y, rows) {
  ctx.font = MONO;
  const w = Math.max(...rows.map((r) => ctx.measureText(r[1]).width)) + 30;
  ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fillRect(xr - w, y, w, 8 + 15 * rows.length);
  rows.forEach(([c, s], i) => { ctx.fillStyle = c; ctx.fillRect(xr - w + 8, y + 8 + 15 * i, 9, 9); ctx.fillStyle = COL.ink2; ctx.fillText(s, xr - w + 22, y + 16 + 15 * i); });
}

class Step11Figure {
  constructor(M) {
    this.M = M; this.nf = M.feats.length;
    this.clean = dequant(b64i8(M.clean), M.q);
    this.cImg = $('#t-img'); this.cSpace = $('#t-space'); this.cFly = $('#t-fly');
    this.ax = M.axes.slice(); this.dens = null; this.d = null; this.lastStage = -1;
    const sx = $('#t-ax'), sy = $('#t-ay');
    [sx, sy].forEach((sel, j) => {
      M.labels.forEach((l, i) => sel.append(h('option', { value: String(i) }, l)));
      sel.value = String(this.ax[j]);
      sel.addEventListener('change', () => { this.ax[j] = +sel.value; this.dens = null; });
    });
    this.player = new Player($('#t-player'), T_STAGES.map((_, i) => String(i + 1)), (t) => this.frame(t));
  }

  async load(id) {
    const base = `data/step11/${id}`, tok = (this.tok = (this.tok || 0) + 1);
    const [d, img, score, above, mask, ...feats] = await Promise.all([getJSON(`${base}/step11.json`), loadImage(`${base}/original.jpg`),
      loadImage(`${base}/score.png`), loadImage(`${base}/above.png`), loadImage(`${base}/mask.png`),
      ...this.M.feats.map((_, j) => loadImage(`${base}/feat/f${String(j).padStart(2, '0')}.png`))]);
    if (tok !== this.tok) return;
    this.d = d; this.img = img; this.feats = feats;
    const [lo, hi] = this.M.score_range;
    this.heat = this.paint(score, (v) => { const e = lo + v / 255 * (hi - lo); return [...ramp((e - SCORE_DOMAIN[0]) / (SCORE_DOMAIN[1] - SCORE_DOMAIN[0])), 225]; });
    this.aboveOv = this.paint(above, (v) => (v > 127 ? [...MAGENTA, 200] : [0, 0, 0, 0]));
    this.maskOv = this.paint(mask, (v) => (v > 127 ? [...MAGENTA, 200] : [0, 0, 0, 0]));
    const n = d.px.x.length;
    this.z = dequant(b64i8(d.px.z), this.M.q); this.n = n;
    this.colOwn = []; this.colScore = []; this.colMask = [];
    for (let i = 0; i < n; i++) {
      this.colOwn.push([...COL.blue, .45]);
      this.colScore.push([...ramp((d.px.e[i] - SCORE_DOMAIN[0]) / (SCORE_DOMAIN[1] - SCORE_DOMAIN[0])), .7]);
      this.colMask.push(d.px.mask[i] ? [...MAGENTA, .85] : [...COL.blue, .2]);
    }
    this.delay = Float32Array.from({ length: n }, (_, i) => ((i * .6180339) % 1) * .45);
    this.lastStage = -1;
    this.player.restart(); this.player.play();
  }

  paint(im, f) {
    const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
    const x = c.getContext('2d'); x.drawImage(im, 0, 0);
    const p = x.getImageData(0, 0, c.width, c.height);
    const lut = Array.from({ length: 256 }, (_, v) => f(v));
    for (let i = 0; i < p.data.length; i += 4) p.data.set(lut[p.data[i]], i);
    x.putImageData(p, 0, 0);
    return c;
  }

  frame(t) {
    if (!this.d) return;
    const s = Math.round(t);
    if (s !== this.lastStage) { this.lastStage = s; this.stageText(s); }
    const k = Math.min(Math.floor(t), T_STAGES.length - 2), f = t - k;
    const flying = k === 3 && f > 0 && f < 1;
    const im = this.drawImage(t, k, f);
    const P = this.drawRight(t, flying);
    this.drawFly(flying ? f : 0, im, P);
  }

  imageMap(W, H) {
    const d = this.d, sc = Math.min(W / d.w, H / d.h), ox = (W - d.w * sc) / 2, oy = (H - d.h * sc) / 2;
    return { sc, ox, oy, map: (x, y) => [ox + (x + .5) * sc, oy + (y + .5) * sc] };
  }

  drawImage(t, k, f) {
    const { ctx, W, H } = fitCanvas(this.cImg), d = this.d;
    ctx.clearRect(0, 0, W, H);
    const im = this.imageMap(W, H), { sc, ox, oy, map } = im, w = d.w * sc, hh = d.h * sc;
    ctx.drawImage(this.img, ox, oy, w, hh);
    const boxes = (a) => { ctx.globalAlpha = a; ctx.strokeStyle = rgbs(CYAN); ctx.lineWidth = 1.5; for (const [x0, y0, x1, y1] of d.boxes) ctx.strokeRect(ox + x0 * sc, oy + y0 * sc, (x1 - x0) * sc, (y1 - y0) * sc); };
    const layer = (s, a) => {
      if (a <= .01) return;
      if (s === 0) boxes(a);
      if (s === 4) {
        ctx.globalAlpha = a * .5; ctx.fillStyle = '#fff'; ctx.fillRect(ox, oy, w, hh);
        const r = Math.max(1.3, sc * 1.1); ctx.globalAlpha = a; ctx.fillStyle = rgbs(COL.blue);
        for (let i = 0; i < this.n; i++) { const p = map(d.px.x[i], d.px.y[i]); ctx.fillRect(p[0] - r / 2, p[1] - r / 2, r, r); }
      }
      if (s === 5) { ctx.globalAlpha = a; ctx.drawImage(this.heat, ox, oy, w, hh); }
      if (s === 6) { ctx.globalAlpha = a; ctx.drawImage(this.aboveOv, ox, oy, w, hh); }
      if (s === 7) { ctx.globalAlpha = a; ctx.drawImage(this.maskOv, ox, oy, w, hh); boxes(a); }
      ctx.globalAlpha = 1;
    };
    layer(k, 1 - smooth(f)); layer(k + 1, smooth(f));
    if (t > 4 && t < 6) this.drawRampKey(ctx, W, H, clamp(1 - Math.abs(t - 5)));
    return im;
  }

  drawRampKey(ctx, W, H, a) {
    const x0 = W - 170, y0 = H - 34, x1 = W - 14;
    ctx.globalAlpha = a * .92; ctx.fillStyle = '#fff'; ctx.fillRect(x0 - 8, y0 - 16, x1 - x0 + 16, 44);
    ctx.globalAlpha = a;
    for (let i = 0; i <= 60; i++) { ctx.fillStyle = rgbs(ramp(i / 60)); ctx.fillRect(x0 + (x1 - x0) * i / 60, y0, (x1 - x0) / 60 + 1, 9); }
    ctx.font = MONO; ctx.fillStyle = COL.ink2; ctx.fillText('score', x0, y0 - 4);
    ctx.fillStyle = COL.ink3; ctx.fillText(String(SCORE_DOMAIN[0]), x0, y0 + 22); ctx.textAlign = 'right'; ctx.fillText(`${SCORE_DOMAIN[1]}+`, x1, y0 + 22); ctx.textAlign = 'start';
    ctx.globalAlpha = 1;
  }

  drawRight(t, flying) {
    const { ctx, W, H } = fitCanvas(this.cSpace);
    ctx.clearRect(0, 0, W, H);
    const wt = { grid: 0, plane: 0, hist: 0 };
    T_MODE.forEach((m, s) => { wt[m] += clamp(1 - Math.abs(t - s)); });
    const P = this.planeMap(W, H);
    if (wt.grid > .01) this.drawGrid(ctx, W, H, wt.grid, t);
    if (wt.plane > .01) this.drawPlane(ctx, P, W, H, wt.plane, t, flying);
    if (wt.hist > .01) this.drawHist(ctx, W, H, wt.hist, t);
    return P;
  }

  drawGrid(ctx, W, H, A, t) {
    const n = this.nf, cols = 4, rows = Math.ceil(n / cols), gap = 8, lab = 14;
    const cw = (W - gap * (cols + 1)) / cols, ch = (H - gap * (rows + 1)) / rows;
    const fa = .2 + .8 * clamp(t);
    ctx.font = '10px "IBM Plex Mono", monospace';
    for (let j = 0; j < n; j++) {
      const c = j % cols, r = Math.floor(j / cols), x = gap + c * (cw + gap), y = gap + r * (ch + gap);
      const im = this.feats[j], sc = Math.min(cw / im.width, (ch - lab) / im.height), iw = im.width * sc, ih = im.height * sc;
      ctx.globalAlpha = A * fa; ctx.drawImage(im, x + (cw - iw) / 2, y + (ch - lab - ih) / 2, iw, ih);
      ctx.globalAlpha = A; ctx.fillStyle = COL.ink2; ctx.textAlign = 'center'; ctx.fillText(this.M.labels[j], x + cw / 2, y + ch - 3); ctx.textAlign = 'start';
    }
    const c = n % cols, r = Math.floor(n / cols), x = gap + c * (cw + gap), y = gap + r * (ch + gap);
    ctx.globalAlpha = A; ctx.fillStyle = COL.ink3;
    ['dark = low', 'light = high', 'scale: clean pixels'].forEach((s, i) => ctx.fillText(s, x + 6, y + 18 + 14 * i));
    ctx.globalAlpha = 1;
  }

  planeMap(W, H) {
    const M = this.M, [a, b] = this.ax, m = { l: 52, r: 14, t: 14, b: 42 };
    const lo = [M.lo[a], M.lo[b]], hi = [M.hi[a], M.hi[b]];
    const X = (v) => m.l + (W - m.l - m.r) * clamp((v - lo[0]) / (hi[0] - lo[0])), Y = (v) => H - m.b - (H - m.t - m.b) * clamp((v - lo[1]) / (hi[1] - lo[1]));
    return { X, Y, lo, hi, m, W, H, pt: (i) => [X(this.z[i * this.nf + a]), Y(this.z[i * this.nf + b])] };
  }

  density() {
    if (this.dens && this.dens.key === this.ax.join()) return this.dens;
    const M = this.M, [a, b] = this.ax, G = 64, c = new Float32Array(G * G), n = M.n_sample;
    for (let i = 0; i < n; i++) {
      const u = (this.clean[i * this.nf + a] - M.lo[a]) / (M.hi[a] - M.lo[a]), v = (this.clean[i * this.nf + b] - M.lo[b]) / (M.hi[b] - M.lo[b]);
      if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
      c[Math.floor(v * G) * G + Math.floor(u * G)]++;
    }
    let mx = 0; for (const v of c) mx = Math.max(mx, v);
    this.dens = { key: this.ax.join(), G, c: c.map((v) => Math.log1p(v) / Math.log1p(mx)) };
    return this.dens;
  }

  drawPlane(ctx, P, W, H, A, t, flying) {
    const M = this.M, [a, b] = this.ax, { X, Y, lo, hi, m } = P;
    ctx.globalAlpha = A; ctx.strokeStyle = COL.line; ctx.lineWidth = 1; ctx.font = MONO;
    ctx.beginPath(); ctx.moveTo(m.l, m.t); ctx.lineTo(m.l, H - m.b); ctx.lineTo(W - m.r, H - m.b); ctx.stroke();
    ctx.fillStyle = COL.ink3; ctx.textAlign = 'center';
    for (let v = Math.ceil(lo[0]); v <= hi[0]; v++) { ctx.fillText(String(v), X(v), H - m.b + 14); }
    ctx.textAlign = 'right';
    for (let v = Math.ceil(lo[1]); v <= hi[1]; v++) { ctx.fillText(String(v), m.l - 6, Y(v) + 4); }
    ctx.textAlign = 'center'; ctx.fillStyle = COL.ink2;
    ctx.fillText(`${M.labels[a]} (standardised)`, (m.l + W - m.r) / 2, H - 8);
    ctx.save(); ctx.translate(14, (m.t + H - m.b) / 2); ctx.rotate(-Math.PI / 2); ctx.fillText(`${M.labels[b]} (standardised)`, 0, 0); ctx.restore();
    ctx.textAlign = 'start';
    const D = this.density(), cw = (W - m.l - m.r) / D.G, chh = (H - m.t - m.b) / D.G;
    for (let r = 0; r < D.G; r++) for (let c = 0; c < D.G; c++) {
      const v = D.c[r * D.G + c]; if (v <= 0) continue;
      ctx.globalAlpha = A * (.08 + .72 * v); ctx.fillStyle = '#7d8590';
      ctx.fillRect(m.l + c * cw, H - m.b - (r + 1) * chh, cw + .5, chh + .5);
    }
    const ea = clamp(t - 2) * (t > 6.5 ? .45 : 1);
    if (ea > 0) {
      ctx.lineWidth = 1.2;
      M.w.forEach((wk, k) => {
        const mx = M.mu[k][a], my = M.mu[k][b], sxx = M.cov[k][a][a], syy = M.cov[k][b][b], sxy = M.cov[k][a][b];
        const tr = (sxx + syy) / 2, dd = Math.sqrt(Math.max(0, ((sxx - syy) / 2) ** 2 + sxy * sxy)), l1 = tr + dd, l2 = Math.max(0, tr - dd);
        const th = .5 * Math.atan2(2 * sxy, sxx - syy);
        ctx.globalAlpha = A * ea * Math.min(1, .25 + 6 * wk); ctx.strokeStyle = rgbs(ORANGE);
        ctx.beginPath();
        for (let j = 0; j <= 48; j++) {
          const u = j / 48 * 2 * Math.PI, ex = 2 * Math.sqrt(l1) * Math.cos(u), ey = 2 * Math.sqrt(l2) * Math.sin(u);
          const x = X(mx + ex * Math.cos(th) - ey * Math.sin(th)), y = Y(my + ex * Math.sin(th) + ey * Math.cos(th));
          j ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        ctx.stroke();
      });
    }
    if (t > 3.999 && !flying) {
      const pa = clamp(t - 3), u5 = clamp(t - 4), r = W < 300 ? 1.6 : 2.1;
      for (let i = 0; i < this.n; i++) {
        const c = t > 6.5 ? this.colMask[i] : [0, 1, 2, 3].map((j) => lerp(this.colOwn[i][j], this.colScore[i][j], u5));
        const p = P.pt(i);
        ctx.globalAlpha = A * pa * c[3]; ctx.fillStyle = rgbs(c);
        ctx.fillRect(p[0] - r / 2, p[1] - r / 2, r, r);
      }
    }
    ctx.globalAlpha = A; ctx.font = MONO;
    const leg = [['#7d8590', 'clean sonar pixels (density)']];
    if (ea > 0) leg.push([rgbs(ORANGE), `GMM components (${M.K}), 2σ`]);
    if (t > 3.5 && t < 5.5) leg.push([rgbs(t < 4.5 ? COL.blue : ramp(.6)), t < 4.5 ? 'this image' : 'this image, coloured by score']);
    if (t > 6.5) leg.push([rgbs(MAGENTA), 'flagged by this step']);
    legend(ctx, W - m.r, m.t + 2, leg);
    ctx.globalAlpha = 1;
  }

  drawHist(ctx, W, H, A, t) {
    const M = this.M, d = this.d, e = M.hist_edges, nb = e.length - 1, m = { l: 46, r: 14, t: 22, b: 42 };
    const x0 = e[0], x1 = 40;
    const X = (v) => m.l + (W - m.l - m.r) * clamp((v - x0) / (x1 - x0)), ymax = Math.max(...M.cal_hist, ...d.hist) * 1.1;
    const Y = (v) => H - m.b - (H - m.t - m.b) * v / ymax;
    ctx.globalAlpha = A; ctx.strokeStyle = COL.line; ctx.lineWidth = 1; ctx.font = MONO;
    ctx.beginPath(); ctx.moveTo(m.l, m.t); ctx.lineTo(m.l, H - m.b); ctx.lineTo(W - m.r, H - m.b); ctx.stroke();
    ctx.fillStyle = COL.ink3; ctx.textAlign = 'center';
    for (let v = Math.ceil(x0 / 10) * 10; v <= x1; v += 10) ctx.fillText(String(v), X(v), H - m.b + 14);
    ctx.fillStyle = COL.ink2; ctx.fillText('score  −log p(x)', (m.l + W - m.r) / 2, H - 8); ctx.textAlign = 'start';
    const T = M.T, ta = clamp(t - 5);
    ctx.fillStyle = 'rgba(125,133,144,.35)';
    for (let i = 0; i < nb; i++) { const v = M.cal_hist[i]; if (v > 0) ctx.fillRect(X(e[i]), Y(v), X(e[i + 1]) - X(e[i]), H - m.b - Y(v)); }
    for (let i = 0; i < nb; i++) {
      const v = d.hist[i]; if (v <= 0) continue;
      ctx.fillStyle = ta > 0 && e[i] >= T ? rgbs(MAGENTA, .4 + .4 * ta) : rgbs(COL.blue, .55);
      ctx.fillRect(X(e[i]), Y(v), Math.max(1, X(e[i + 1]) - X(e[i]) - .5), H - m.b - Y(v));
    }
    ctx.globalAlpha = A * ta; ctx.strokeStyle = rgbs(MAGENTA); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(X(T), m.t); ctx.lineTo(X(T), H - m.b); ctx.stroke();
    ctx.fillStyle = rgbs(MAGENTA); ctx.fillText(`T = ${f3(T, 2)}`, X(T) + 4, m.t + 26);
    ctx.globalAlpha = A; ctx.fillStyle = COL.ink3;
    ctx.fillText(`≤ ${x0}`, m.l + 2, H - m.b - 4); ctx.textAlign = 'right'; ctx.fillText(`≥ ${x1}`, W - m.r - 2, H - m.b - 4); ctx.textAlign = 'start';
    const leg = [['rgba(125,133,144,.6)', `clean calibration images (${M.n_cal})`], [rgbs(COL.blue, .7), 'this image'],
      [rgbs(MAGENTA), `above T: here ${pct(d.stats.above)}, clean ${pct(M.cal_above)}`],
      ['rgba(0,0,0,0)', `(clean: ${pct(M.budget, 0)} after pieces ≥ 32 px + 2 px widening)`]];
    legend(ctx, W - m.r, m.t + 2, leg);
    ctx.globalAlpha = 1;
  }

  drawFly(f, im, P) {
    const fc = fitCanvas(this.cFly), ctx = fc.ctx;
    ctx.clearRect(0, 0, fc.W, fc.H);
    if (f <= 0) return;
    const o = this.cFly.getBoundingClientRect(), li = this.cImg.getBoundingClientRect(), rs = this.cSpace.getBoundingClientRect();
    const lx = li.left - o.left, ly = li.top - o.top, rx = rs.left - o.left, ry = rs.top - o.top, d = this.d;
    for (let i = 0; i < this.n; i++) {
      const u = smooth(clamp((f - this.delay[i]) / .55));
      const a = im.map(d.px.x[i], d.px.y[i]), b = P.pt(i);
      const x = lerp(lx + a[0], rx + b[0], u), y = lerp(ly + a[1], ry + b[1], u) - Math.sin(Math.PI * u) * 60;
      ctx.fillStyle = rgbs(COL.blue, .7);
      ctx.fillRect(x - 1, y - 1, 2, 2);
    }
  }

  stageText(s) {
    const M = this.M, d = this.d;
    const T = [
      ['Image', 'Texture features', `Input image, ${d.w} × ${d.h} px, labelled boxes in cyan.`],
      ['Image', `Texture features · ${this.nf} maps`, `x ∈ ℝ^${this.nf} per pixel: local std (3, 7, 15 px), flatness (3, 7, 15 px), gradient coherence (2 scales), long horizontal / vertical edges, top-hat, Hessian line response, distance to the border, 7 px mean brightness. Right: the ${this.nf} maps, standardised on clean pixels.`],
      ['Image', `Clean sonar · two of the ${this.nf} features`, `${(M.n_clean_px / 1e6).toFixed(2)} M pixels from ${M.n_clean_img.toLocaleString()} clean images of 7 public sonar datasets (2,000 px per image). Gray = density of clean pixels in the two chosen features.`],
      ['Image', 'Normal model · Gaussian mixture', `p(x) = Σₖ πₖ 𝒩(x | μₖ, Σₖ), K = ${M.K}, full covariance, fitted by EM on ${(M.n_fit / 1e6).toFixed(0)} M clean pixels. Ellipses: 2σ of each component, opacity ∝ πₖ.`],
      ['Image · sampled pixels', 'This image in the feature space', `${this.n.toLocaleString()} pixels of this image, placed by their features. Sonar falls inside the clean cloud; fills, lines and text fall outside it.`],
      ['Image · score', 'Score of each pixel', `s(x) = −log p(x), averaged over 3 × 3 px. Low = a texture clean sonar often shows, high = one it rarely shows.`],
      ['Image · above T', 'Threshold', `s(x) > T = ${f3(M.T, 2)}: ${pct(d.stats.above)} of this image. T flags ${pct(M.budget, 0)} of the pixels of ${M.n_cal} clean calibration images after clean-up. Gray: calibration scores; blue: this image.`],
      ['Image · texture anomalies', 'This image in the feature space', `Clean-up: drop pieces < 32 px, widen by 2 px, ignore the boxes. Texture mask: ${pct(d.stats.mask)} of the image (magenta).`],
    ][s];
    $('#t-t0').textContent = T[0]; $('#t-t1').textContent = T[1]; $('#t-text').textContent = T[2];
    $('#t-c0').textContent = d.note ? `${d.title}. ${d.note}` : d.title;
    this.player.setLabel(`step 1-1.${s + 1} / ${T_STAGES.length}: ${T_STAGES[s]}`);
  }
}

async function initStep11() {
  const [M, idx] = await Promise.all([getJSON('data/step11/model.json'), getJSON('data/step11/index.json')]);
  const fig = new Step11Figure(M);
  picker($('#t-pick'), idx.images.map((it) => ({ ...it, src: `data/step11/${it.thumb}` })), (it) => fig.load(it.id));
  $('#t-pick button')?.click();
}

const mkCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const paintI = (im, f) => Step11Figure.prototype.paint.call(null, im, f);
const pixelsOf = (im) => { const c = mkCanvas(im.width, im.height), x = c.getContext('2d'); x.drawImage(im, 0, 0); return x.getImageData(0, 0, c.width, c.height).data; };
const YELLOW = [255, 200, 0], TARGET = [240, 196, 30];
function checkerCanvas(w, h, s = 8) {
  const c = mkCanvas(w, h), x = c.getContext('2d');
  for (let yy = 0; yy < h; yy += s) for (let xx = 0; xx < w; xx += s) { x.fillStyle = ((xx / s + yy / s) & 1) ? '#d9d9d9' : '#f3f3f3'; x.fillRect(xx, yy, s, s); }
  return c;
}
function cropChecker(w, h, crop) { const c = checkerCanvas(w, h), [y0, y1, x0, x1] = crop; c.getContext('2d').clearRect(x0, y0, x1 - x0, y1 - y0); return c; }
function viewOf(cv, rect) {
  const { ctx, W, H } = fitCanvas(cv), [vx, vy, vw, vh] = rect, sc = Math.min(W / vw, H / vh), ox = (W - vw * sc) / 2, oy = (H - vh * sc) / 2;
  ctx.clearRect(0, 0, W, H);
  const put = (c, a = 1, at = [0, 0]) => {
    if (a <= .01) return;
    ctx.globalAlpha = a; ctx.drawImage(c, ox + (at[0] - vx) * sc, oy + (at[1] - vy) * sc, c.width * sc, c.height * sc); ctx.globalAlpha = 1;
  };
  const map = (x, y) => [ox + (x - vx) * sc, oy + (y - vy) * sc];
  const rectS = (r, col, a = 1, lw = 1.5, dash = []) => {
    if (a <= .01) return;
    const p = map(r[0], r[1]); ctx.globalAlpha = a; ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.setLineDash(dash);
    ctx.strokeRect(p[0], p[1], r[2] * sc, r[3] * sc); ctx.setLineDash([]); ctx.globalAlpha = 1;
  };
  ctx.save(); ctx.beginPath(); ctx.rect(ox, oy, vw * sc, vh * sc); ctx.clip();
  return { ctx, W, H, sc, ox, oy, put, map, rectS, done: () => ctx.restore() };
}
const boxRects = (boxes) => boxes.map(([x0, y0, x1, y1]) => [x0, y0, x1 - x0, y1 - y0]);

class GTView {
  constructor(G) {
    this.G = G; this.mode = 'det'; this.cur = null;
    const m = G.mean;
    $('#g-sum').append(
      h('div', {}, h('b', {}, m.recall.toFixed(3)), h('span', {}, 'recall')),
      h('div', {}, h('b', {}, m.false_alarm.toFixed(3)), h('span', {}, 'false alarm')),
      h('div', {}, h('b', {}, m.box_sonar_flagged.toFixed(3)), h('span', {}, 'sonar in boxes flagged')));
    const tb = $('#g-tab tbody');
    G.images.forEach((g) => {
      const tr = h('tr', { tabindex: '0', 'data-n': g.name }, h('td', {}, g.name), h('td', {}, g.recall.toFixed(2)), h('td', {}, g.false_alarm.toFixed(3)));
      const go = () => this.load(g.name);
      tr.addEventListener('click', go); tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
      tb.append(tr);
    });
    tb.append(h('tr', { class: 'mean' }, h('td', {}, `mean of ${G.n}`), h('td', {}, m.recall.toFixed(3)), h('td', {}, m.false_alarm.toFixed(3))));
    $('#g-mode').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      $('#g-mode').querySelectorAll('button').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
      this.mode = b.dataset.m; this.draw();
    }));
    window.addEventListener('resize', () => this.draw());
  }

  async load(name) {
    const g = this.G.images.find((x) => x.name === name), base = `data/gt/${name}`, tok = (this.tok = (this.tok || 0) + 1);
    const [org, gt, mask, res] = await Promise.all(['original.jpg', 'gt.png', 'mask.png', 'restored.jpg'].map((f) => loadImage(`${base}/${f}`)));
    if (tok !== this.tok) return;
    const gp = pixelsOf(gt), mp = pixelsOf(mask), n = g.w * g.h;
    const mk = (f) => { const c = mkCanvas(g.w, g.h), x = c.getContext('2d'), im = x.createImageData(g.w, g.h); for (let i = 0; i < n; i++) { const v = f(mp[4 * i] > 127, gp[4 * i] > 127); if (v) im.data.set(v, 4 * i); } x.putImageData(im, 0, 0); return c; };
    this.cur = { g, org, res, det: mk((m) => (m ? [...MAGENTA, 195] : null)), gtOv: mk((m, t) => (t ? [...MAGENTA, 195] : null)),
      cmp: mk((m, t) => (m && t ? [...MAGENTA, 200] : t ? [...ORANGE, 220] : m ? [...COL.blue, 210] : null)), crop: cropChecker(g.w, g.h, g.crop) };
    document.querySelectorAll('#g-tab tbody tr').forEach((tr) => tr.classList.toggle('on', tr.dataset.n === name));
    this.draw();
  }

  draw() {
    const c = this.cur; if (!c) return;
    const g = c.g, R = [0, 0, g.w, g.h];
    let v = viewOf($('#g-org'), R); v.put(c.org); v.done();
    v = viewOf($('#g-det'), R); v.put(c.org);
    v.put(this.mode === 'det' ? c.det : this.mode === 'gt' ? c.gtOv : c.cmp);
    boxRects(g.boxes).forEach((r) => v.rectS(r, rgbs(YELLOW)));
    if (this.mode === 'cmp') legend(v.ctx, v.W - 6, 6, [[rgbs(MAGENTA), 'caught'], [rgbs(ORANGE), 'missed'], [rgbs(COL.blue), 'false alarm']]);
    v.done();
    v = viewOf($('#g-res'), R); v.put(c.res); v.put(c.crop); v.done();
    $('#g-t1').textContent = { det: 'Detection', gt: 'Ground truth (by hand)', cmp: 'Detection vs ground truth' }[this.mode];
    const pc = (x) => `${(100 * x).toFixed(1)} %`;
    $('#g-cap').textContent = `${g.name} · ${g.dataset} · recall ${g.recall.toFixed(3)} · false alarm ${g.false_alarm.toFixed(3)}`
      + (g.box_sonar_flagged != null ? ` · sonar in boxes flagged ${g.box_sonar_flagged.toFixed(3)}` : '')
      + ` · cropped ${pc(g.cropped)} · filled ${pc(g.filled)}` + (g.box_reset ? ' · box check on' : '');
  }
}

async function initGT() {
  const G = await getJSON('data/gt/index.json');
  const v = new GTView(G);
  await v.load(G.images[0].name);
}

const R_STAGES = ['detected', 'crop', 'sources', 'normal model', 'fill', 'critic', 're-fill', 'result'];

class Step2Figure {
  constructor() {
    this.cImg = $('#r-img'); this.cZoom = $('#r-zoom'); this.d = null; this.lastStage = -1;
    this.player = new Player($('#r-player'), R_STAGES.map((_, i) => String(i + 1)), (t) => this.frame(t));
  }

  async load(id) {
    const base = `data/step2/${id}`, tok = (this.tok = (this.tok || 0) + 1);
    const names = ['original.jpg', 'mask.png', 'src.png', 'pscore.png', 'order1.png', 'order2.png', 'again.png', 'fill1.png', 'restored.png'];
    const [d, ...ims] = await Promise.all([getJSON(`${base}/step2.json`), ...names.map((n) => loadImage(`${base}/${n}`))]);
    if (tok !== this.tok) return;
    const [orig, mask, src, psc, o1, o2, again, fill1, rest] = ims;
    const { w, h } = d, [y0, y1, x0, x1] = d.crop;
    this.d = d; this.orig = orig; this.fill1 = fill1; this.rest = rest;
    this.maskOv = paintI(mask, (v) => (v > 127 ? [...MAGENTA, 190] : [0, 0, 0, 0]));
    this.againOv = paintI(again, (v) => (v > 127 ? [...MAGENTA, 235] : [0, 0, 0, 0]));
    const sp = pixelsOf(src), mp = pixelsOf(mask), pp = pixelsOf(psc);
    const srcC = mkCanvas(w, h), heat = mkCanvas(w, h), sd = srcC.getContext('2d').createImageData(w, h), hd = heat.getContext('2d').createImageData(w, h);
    for (let i = 0, p = 0; i < w * h; i++, p += 4) {
      const y = Math.floor(i / w), x = i % w;
      if (y < y0 || y >= y1 || x < x0 || x >= x1) continue;
      if (mp[p] > 127) { sd.data.set([...MAGENTA, 200], p); hd.data.set([...MAGENTA, 200], p); } else if (sp[p] > 127) { sd.data.set([...COL.blue, 80], p); hd.data.set([...ramp(pp[p] / 100 / 1.2), 225], p); } else { sd.data.set([238, 238, 238, 220], p); hd.data.set([238, 238, 238, 220], p); }
    }
    srcC.getContext('2d').putImageData(sd, 0, 0); heat.getContext('2d').putImageData(hd, 0, 0);
    this.srcOv = srcC; this.heatOv = heat; this.cropOv = cropChecker(w, h, d.crop);
    const op = pixelsOf(orig), f1 = pixelsOf(fill1), rp = pixelsOf(rest);
    this.live1 = this.makeLive(w, h, op, f1, pixelsOf(o1));
    this.live2 = d.kept2 ? this.makeLive(w, h, f1, rp, pixelsOf(o2)) : null;
    this.lastStage = -1;
    this.player.restart(); this.player.play();
  }

  makeLive(w, h, from, to, ord) {
    const c = mkCanvas(w, h), x = c.getContext('2d'), img = x.createImageData(w, h), base = new Uint8ClampedArray(from), idx = [];
    for (let i = 0, p = 0; i < w * h; i++, p += 4) if (ord[p] > 0) { idx.push(i); for (let k = 0; k < 3; k++) base[p + k] = .25 * from[p + k] + .75 * MAGENTA[k]; }
    idx.sort((a, b) => ord[4 * a] - ord[4 * b]);
    img.data.set(base); x.putImageData(img, 0, 0);
    return { c, x, img, base, to, ord, idx, k: 0 };
  }

  setLive(L, prog) {
    if (!L) return;
    const r = prog * 255; let lo = 0, hi = L.idx.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (L.ord[4 * L.idx[m]] <= r) lo = m + 1; else hi = m; }
    if (lo === L.k) return;
    const D = L.img.data, src = lo > L.k ? L.to : L.base, [a, b] = lo > L.k ? [L.k, lo] : [lo, L.k];
    for (let j = a; j < b; j++) { const p = 4 * L.idx[j]; D[p] = src[p]; D[p + 1] = src[p + 1]; D[p + 2] = src[p + 2]; }
    L.k = lo; L.x.putImageData(L.img, 0, 0);
  }

  frame(t) {
    if (!this.d) return;
    const s = Math.round(t);
    if (s !== this.lastStage) { this.lastStage = s; this.stageText(s); }
    const k = Math.min(Math.floor(t), R_STAGES.length - 2), f = t - k, d = this.d;
    this.setLive(this.live1, k < 3 ? 0 : k === 3 ? f : 1);
    this.setLive(this.live2, k < 5 ? 0 : k === 5 ? f : 1);
    const [zx, zy, Z] = d.zoom;
    this.draw(this.cImg, [0, 0, d.w, d.h], k, f, false);
    this.draw(this.cZoom, [zx, zy, Z, Z], k, f, true);
  }

  draw(cv, rect, k, f, zoom) {
    const d = this.d, v = viewOf(cv, rect);
    v.ctx.imageSmoothingEnabled = !zoom;
    const layer = (s, a) => {
      if (a <= .01) return;
      const base = [this.orig, this.orig, this.orig, this.orig, this.live1.c, this.fill1, this.live2 ? this.live2.c : this.fill1, this.rest][s];
      v.put(base, a);
      if (s <= 1) v.put(this.maskOv, a);
      if (s === 2) v.put(this.srcOv, a);
      if (s === 3) v.put(this.heatOv, a);
      if (s === 5) v.put(this.againOv, a);
      if (s >= 1) v.put(this.cropOv, a);
    };
    if (k === 3) { layer(4, 1); v.put(this.heatOv, clamp(1 - 4 * f) * .9); v.put(this.cropOv); }
    else if (k === 5) { layer(6, 1); v.put(this.againOv, 1 - f); v.put(this.cropOv); }
    else { layer(k, 1); layer(k + 1, f); }
    const at = k + f;
    const wb = clamp(1 - Math.abs(at - 0)) + clamp(at - 6);
    boxRects(d.boxes).forEach((r) => v.rectS(r, rgbs(YELLOW), wb));
    const [y0, y1, x0, x1] = d.crop;
    v.rectS([x0, y0, x1 - x0, y1 - y0], rgbs(COL.navy), clamp(1 - Math.abs(at - 1)), 2);
    if (!zoom) v.rectS([d.zoom[0], d.zoom[1], d.zoom[2], d.zoom[2]], rgbs(COL.navy), .9, 1.4, [5, 4]);
    const prog = k === 3 ? f : k === 4 ? 1 : -1;
    if (prog > 0 && !(k === 4 && f > .5)) {
      const r = prog * 255, fade = k === 4 ? 1 - 2 * f : 1, half = d.patch / 2, ctx = v.ctx;
      for (const [tx, ty, sx, sy, q] of d.copies) {
        if (q > r || q < r - 45) continue;
        const a = fade * (1 - (r - q) / 45), A = v.map(sx, sy), B = v.map(tx, ty);
        ctx.globalAlpha = a; ctx.strokeStyle = rgbs(COL.navy); ctx.lineWidth = zoom ? 1.6 : 1;
        ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.stroke();
        ctx.strokeRect(A[0] - half * v.sc, A[1] - half * v.sc, d.patch * v.sc, d.patch * v.sc);
        ctx.strokeStyle = rgbs(MAGENTA); ctx.strokeRect(B[0] - half * v.sc, B[1] - half * v.sc, d.patch * v.sc, d.patch * v.sc);
      }
      ctx.globalAlpha = 1;
    }
    v.done();
    if (!zoom && at > 1.5 && at < 3.5) legend(v.ctx, v.W - 6, 6, at < 2.5
      ? [[rgbs(COL.blue, .5), 'patches may come from here'], ['rgb(205,205,205)', 'excluded (boxes, texture anomalies)'], [rgbs(MAGENTA), 'holes']]
      : [[rgbs(ramp(.15)), 'typical clean sonar'], [rgbs(ramp(.85)), 'close to the threshold'], [rgbs(MAGENTA), 'holes']]);
  }

  stageText(s) {
    const d = this.d, st = d.stats, pc = (x, k = 1) => `${(100 * x).toFixed(k)} %`, cs = d.critic_scores;
    const T = [
      ['Close-up', `Mask of step 1 (magenta): ${pc(st.flagged)} of the image. Only these pixels change.`],
      ['Close-up · crop', `Border strips that are ≥ 50 % mask are cut away (checkerboard, ${pc(st.cropped)}), never through a box. Holes left: ${pc(st.filled)} of the crop.`],
      ['Close-up · sources', `${d.patch} × ${d.patch} source patches from this image only, free of holes, boxes and texture anomalies (blue, ${pc(st.source)} of the crop). ${d.n_cand.toLocaleString()} candidates are drawn.`],
      ['Close-up · normal model', `Cost of candidate q: C(q) = SSD(q) + ${d.range_pen}·Δx² + λ (s̄_q / T)², λ = 10⁻³, s̄_q = mean texture score of q (dark = typical, light = close to T = ${f3(d.T, 2)}).`],
      ['Close-up · fill', `Fill from the edge inward, the most-known window first; each step copies the cheapest candidate (${d.n_iter.toLocaleString()} steps). Lines: target windows (magenta) ← source patches (navy).`],
      ['Close-up · critic', st.again > 0
        ? `Critic: step 1 runs again on the result. Filled pixels still flagged (≥ 32 px, widened by 2 px): ${pc(st.again)} of the fill (magenta).`
        : 'Critic: step 1 runs again on the result. No filled pixel is flagged.'],
      ['Close-up · re-fill', d.kept2
        ? `Those pixels are filled again from a new draw; the version with the lower mean score over the fill is kept: ${cs[0].toFixed(2)} → ${cs[1].toFixed(2)}.`
        : (cs ? `The re-fill scores higher (${cs[0].toFixed(2)} vs ${cs[1].toFixed(2)}): the first fill is kept.` : 'Nothing to re-fill.')],
      ['Close-up · result', `Restored image, ${d.crop[3] - d.crop[2]} × ${d.crop[1] - d.crop[0]} px. Boxes (yellow) unchanged${st.box_reset ? ' (box check applied)' : ''}.`],
    ][s];
    $('#r-t1').textContent = T[0]; $('#r-text').textContent = T[1];
    $('#r-c0').textContent = d.title; $('#r-c1').textContent = `close-up ${d.zoom[2]} × ${d.zoom[2]} px (dashed box)`;
    this.player.setLabel(`step 2.${s + 1} / ${R_STAGES.length}: ${R_STAGES[s]}`);
  }
}

async function initStep2() {
  const idx = await getJSON('data/step2/index.json');
  const fig = new Step2Figure();
  picker($('#r-pick'), idx.images.map((it) => ({ ...it, src: `data/step2/${it.thumb}` })), (it) => fig.load(it.id));
  $('#r-pick button')?.click();
}

const S_STAGES = ['cleaned', 'echo', 'seabed', 'seabed model', 'likelihood', 'not seabed', 'target + shadow', 'matte'];

class Step3Figure {
  constructor() {
    this.cImg = $('#s-img'); this.cSpace = $('#s-space'); this.d = null; this.lastStage = -1;
    this.player = new Player($('#s-player'), S_STAGES.map((_, i) => String(i + 1)), (t) => this.frame(t));
  }

  async load(id) {
    const b2 = `data/step2/${id}`, base = `data/step3/${id}`, tok = (this.tok = (this.tok || 0) + 1);
    const names = ['chip.jpg', 'echo.png', 'll.png', 'anom.png', 'hi.png', 'sh.png', 'ring.png', 'alpha.png'];
    const [d, rest, ...ims] = await Promise.all([getJSON(`${base}/step3.json`), loadImage(`${b2}/restored.png`), ...names.map((n) => loadImage(`${base}/${n}`))]);
    if (tok !== this.tok) return;
    const [chip, echo, ll, anom, hi, sh, ring, alpha] = ims;
    this.d = d; this.rest = rest; this.chip = chip; this.echo = echo; this.cropOv = cropChecker(d.w, d.h, d.crop);
    this.llOv = paintI(ll, (v) => [...ramp(1 - v / 255), 255]);
    this.anomOv = paintI(anom, (v) => (v > 127 ? [...MAGENTA, 200] : [0, 0, 0, 0]));
    this.ringOv = paintI(ring, (v) => (v > 127 ? [...COL.blue, 70] : [0, 0, 0, 0]));
    const hp = pixelsOf(hi), sp = pixelsOf(sh), [, , cw, ch] = d.chip;
    const seg = mkCanvas(cw, ch), sd = seg.getContext('2d').createImageData(cw, ch);
    for (let i = 0, p = 0; i < cw * ch; i++, p += 4) { if (hp[p] > 127) sd.data.set([...TARGET, 225], p); else if (sp[p] > 127) sd.data.set([...COL.blue, 215], p); }
    seg.getContext('2d').putImageData(sd, 0, 0); this.segOv = seg;
    const cut = mkCanvas(cw, ch), cx = cut.getContext('2d'), cp = pixelsOf(chip), ap = pixelsOf(alpha), cd = cx.createImageData(cw, ch);
    for (let p = 0; p < cw * ch * 4; p += 4) { cd.data[p] = cp[p]; cd.data[p + 1] = cp[p + 1]; cd.data[p + 2] = cp[p + 2]; cd.data[p + 3] = ap[p]; }
    cx.putImageData(cd, 0, 0);
    this.matte = checkerCanvas(cw, ch, 6); this.matte.getContext('2d').drawImage(cut, 0, 0);
    this.lastStage = -1;
    this.player.restart(); this.player.play();
  }

  frame(t) {
    if (!this.d) return;
    const s = Math.round(t);
    if (s !== this.lastStage) { this.lastStage = s; this.stageText(s); }
    const k = Math.min(Math.floor(t), S_STAGES.length - 2), f = t - k;
    this.drawLeft(t, k, f);
    this.drawRight(t);
  }

  drawLeft(t, k, f) {
    const d = this.d, [cx, cy, cw, ch] = d.chip, R0 = [0, 0, d.w, d.h], R1 = [cx - 4, cy - 4, cw + 8, ch + 8];
    const u = clamp(t), R = R0.map((v, i) => lerp(v, R1[i], u));
    const v = viewOf(this.cImg, R), at = [cx, cy];
    const layer = (s, a) => {
      if (a <= .01) return;
      if (s === 0) { v.put(this.rest, a); v.put(this.cropOv, a); return; }
      if (s === 7) { v.put(this.matte, a, at); return; }
      v.put(s === 4 ? this.llOv : this.echo, a, at);
      if (s === 2 || s === 3) v.put(this.ringOv, a, at);
      if (s === 5) v.put(this.anomOv, a, at);
      if (s === 6) v.put(this.segOv, a, at);
    };
    if (k === 0) { layer(0, 1); layer(1, smooth(clamp((f - .6) / .4))); } else { layer(k, 1); layer(k + 1, f); }
    const b = d.box;
    v.rectS([cx + b[0], cy + b[1], b[2] - b[0], b[3] - b[1]], t < .5 ? rgbs(YELLOW) : rgbs(COL.navy), 1 - clamp((t - 6.5) * 2), 1.6, t < .5 ? [] : [5, 4]);
    v.rectS(d.chip, rgbs(COL.navy), clamp(1 - t * 2), 1.4, [5, 4]);
    v.done();
    if (t > 1.5 && t < 2.5) legend(v.ctx, v.W - 6, 6, [[rgbs(COL.blue, .6), 'seabed ring (outside the box)'], [rgbs(COL.navy), 'labelled box']]);
    if (t > 3.5 && t < 4.5) legend(v.ctx, v.W - 6, 6, [[rgbs(ramp(.2)), 'likely seabed'], [rgbs(ramp(.9)), 'unlikely']]);
    if (t > 5.5 && t < 7) legend(v.ctx, v.W - 6, 6, [[rgbs(TARGET), 'target (brighter than the seabed)'], [rgbs(COL.blue), 'shadow (darker)']]);
  }

  drawRight(t) {
    const { ctx, W, H } = fitCanvas(this.cSpace), d = this.d, m = { l: 50, r: 12, t: 12, b: 42 };
    ctx.clearRect(0, 0, W, H);
    const [x0, x1] = d.xr, [y0, y1] = d.yr;
    const X = (x) => m.l + (W - m.l - m.r) * clamp((x - x0) / (x1 - x0)), Y = (y) => H - m.b - (H - m.t - m.b) * clamp((y - y0) / (y1 - y0));
    const A = clamp(t - 1);
    ctx.globalAlpha = .25 + .75 * A; ctx.strokeStyle = COL.line; ctx.lineWidth = 1; ctx.font = MONO;
    ctx.beginPath(); ctx.moveTo(m.l, m.t); ctx.lineTo(m.l, H - m.b); ctx.lineTo(W - m.r, H - m.b); ctx.stroke();
    ctx.fillStyle = COL.ink2; ctx.textAlign = 'center';
    ctx.fillText('echo strength (smoothed)', (m.l + W - m.r) / 2, H - 10);
    ctx.save(); ctx.translate(14, (m.t + H - m.b) / 2); ctx.rotate(-Math.PI / 2); ctx.fillText('variability 5 × 5', 0, 0); ctx.restore();
    ctx.fillStyle = COL.ink3;
    for (let q = 0; q <= 4; q++) { const vx = x0 + (x1 - x0) * q / 4; ctx.fillText(vx.toFixed(2), X(vx), H - m.b + 14); }
    ctx.textAlign = 'right';
    for (let q = 0; q <= 4; q++) { const vy = y0 + (y1 - y0) * q / 4; ctx.fillText(vy.toFixed(2), m.l - 5, Y(vy) + 4); }
    ctx.textAlign = 'start'; ctx.globalAlpha = 1;
    if (A <= .01) { ctx.fillStyle = COL.ink3; ctx.textAlign = 'center'; ctx.fillText('each pixel of the chip: echo strength and its variability', W / 2, H / 2); ctx.textAlign = 'start'; return; }
    const g = d.grid, G = g.n, rA = clamp(t - 4) * (t > 6.5 ? .5 : 1);
    if (rA > .01) {
      const cw = (X(x1) - X(x0)) / (G - 1), chh = (Y(y0) - Y(y1)) / (G - 1);
      ctx.fillStyle = rgbs(MAGENTA, .12 * rA);
      for (let r = 0; r < G; r++) for (let c = 0; c < G; c++) if (g.ll[r * G + c] < d.thr) ctx.fillRect(X(x0 + (x1 - x0) * c / (G - 1)) - cw / 2, Y(y0 + (y1 - y0) * r / (G - 1)) - chh / 2, cw + .5, chh + .5);
    }
    const p = d.px, n = p.x.length, [lo, hiR] = d.ll_range;
    for (let i = 0; i < n; i++) {
      let c, a;
      if (t < 3.5) { if (!p.ring[i]) { c = LIGHT; a = .35; } else { c = COL.blue; a = .5; } }
      else if (t < 4.5) { c = ramp(clamp((hiR - p.ll[i]) / (hiR - lo))); a = .7; }
      else if (t < 5.5) { c = p.anom[i] ? MAGENTA : LIGHT; a = p.anom[i] ? .8 : .4; }
      else { c = p.cls[i] === 1 ? TARGET : p.cls[i] === 2 ? COL.blue : LIGHT; a = p.cls[i] ? .8 : .35; }
      ctx.globalAlpha = A * a; ctx.fillStyle = rgbs(c); ctx.fillRect(X(p.f1[i]) - 1, Y(p.f2[i]) - 1, 2.2, 2.2);
    }
    const eA = clamp(t - 2) * (t > 4.5 ? .5 : 1);
    if (eA > .01) {
      ctx.lineWidth = 1.8;
      d.gmm.mu.forEach((mu, kk) => {
        const S = d.gmm.cov[kk], sxx = S[0][0], syy = S[1][1], sxy = S[0][1];
        const tr = (sxx + syy) / 2, dd = Math.sqrt(Math.max(0, ((sxx - syy) / 2) ** 2 + sxy * sxy)), l1 = tr + dd, l2 = Math.max(0, tr - dd), th = .5 * Math.atan2(2 * sxy, sxx - syy);
        ctx.globalAlpha = eA; ctx.strokeStyle = rgbs(ORANGE); ctx.beginPath();
        for (let j = 0; j <= 48; j++) { const uu = j / 48 * 2 * Math.PI, ex = 2 * Math.sqrt(l1) * Math.cos(uu), ey = 2 * Math.sqrt(l2) * Math.sin(uu); const px = X(mu[0] + ex * Math.cos(th) - ey * Math.sin(th)), py = Y(mu[1] + ex * Math.sin(th) + ey * Math.cos(th)); j ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
        ctx.stroke();
      });
    }
    ctx.globalAlpha = 1;
    const leg = [];
    if (t < 3.5) leg.push([rgbs(COL.blue), 'seabed ring pixels'], [rgbs(LIGHT), 'box pixels']);
    if (t > 2.5 && t < 4.5) leg.push([rgbs(ORANGE), 'seabed GMM, 2 components (2σ)']);
    if (t > 3.5 && t < 4.5) leg.push([rgbs(ramp(.9)), 'unlikely under the seabed model']);
    if (t > 4.5 && t < 5.5) leg.push([rgbs(MAGENTA, .5), 'not seabed (below the 2nd percentile)']);
    if (t > 5.5) leg.push([rgbs(TARGET), 'target'], [rgbs(COL.blue), 'shadow']);
    if (leg.length) legend(ctx, W - m.r, m.t + 2, leg);
  }

  stageText(s) {
    const d = this.d, st = d.stats;
    const T = [
      ['Image', 'Seabed feature space', `Restored image with its boxes (yellow). Chip = the largest box + 30 % margin (dashed), ${d.chip[2]} × ${d.chip[3]} px.`],
      ['Chip · echo strength', 'Seabed feature space', 'Echo strength a ∈ [0, 1]: the position of each pixel\'s colour on the image\'s colour curve (dark = no echo).'],
      ['Chip · seabed', 'Seabed feature space', `Ring outside the box = this target's seabed (blue, ${st.ring_px.toLocaleString()} px). Features: smoothed echo (Gaussian σ = 1) and 5 × 5 local std.`],
      ['Chip · seabed', 'Seabed model · Gaussian mixture', 'GMM with 2 full-covariance components, fitted on the ring only (orange, 2σ): one model per box.'],
      ['Chip · likelihood', 'Log-likelihood under the seabed model', 'log p(x) of every chip pixel under the seabed model: dark = seabed-like, light = not.'],
      ['Chip · not seabed', 'Threshold', `Not seabed: log p(x) < 2nd percentile of the ring pixels: ${(100 * st.anom).toFixed(1)} % of the chip (magenta).`],
      ['Chip · target + shadow', 'Target + shadow', `Keep pieces touching the box, close 5 × 5, fill holes. Brighter than the seabed median = target (${st.hi_px.toLocaleString()} px), darker = shadow (${st.sh_px.toLocaleString()} px). Very dark pixels (< 0.45 × median) next to it extend the shadow (≤ 2 × the mask area).`],
      ['Chip · matte', 'Target + shadow', `Matte α = mask blurred with σ = 2 px. Gate: cover ≥ 12 % of the box (${(100 * st.cover).toFixed(0)} %), leak ≤ 35 % (${(100 * st.leak).toFixed(0)} %), largest piece ≥ 50 % (${(100 * st.lcc).toFixed(0)} %) → ${st.gate ? 'used for synthesis' : 'not used'}.`],
    ][s];
    $('#s-t0').textContent = T[0]; $('#s-t1').textContent = T[1]; $('#s-text').textContent = T[2];
    $('#s-c0').textContent = d.title; $('#s-c1').textContent = '';
    this.player.setLabel(`step 3.${s + 1} / ${S_STAGES.length}: ${S_STAGES[s]}`);
  }
}

async function initStep3() {
  const idx = await getJSON('data/step3/index.json');
  const fig = new Step3Figure();
  picker($('#s-pick'), idx.images.map((it) => ({ ...it, src: `data/step3/${it.thumb}` })), (it) => fig.load(it.id));
  $('#s-pick button')?.click();
}

class SynthView {
  constructor() {
    this.mode = 'ours'; this.cur = null;
    $('#y-mode').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      $('#y-mode').querySelectorAll('button').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
      this.mode = b.dataset.m; this.draw();
    }));
    window.addEventListener('resize', () => this.draw());
  }

  async load(id) {
    const base = `data/synth2/${id}`, tok = (this.tok = (this.tok || 0) + 1);
    const d = await getJSON(`${base}/synth.json`);
    const ims = await Promise.all(d.items.map((it) => Promise.all(['bg', 'raw', 'ours'].map((n) => loadImage(`${base}/${n}_${it.k}.jpg`)))));
    const matte = await loadImage(`${base}/matte.png`);
    if (tok !== this.tok) return;
    const cols = $('#y-cols'); cols.innerHTML = '';
    this.cv = d.items.map(() => { const a = h('canvas', { class: 'cv' }), b = h('canvas', { class: 'cv zoom' }); cols.append(h('div', { class: 'col' }, a, b)); return [a, b]; });
    this.cur = { d, ims, matte };
    this.draw();
  }

  draw() {
    const c = this.cur; if (!c) return;
    const d = c.d, k = { bg: 0, raw: 1, ours: 2 }[this.mode], S = d.tile;
    d.items.forEach((it, i) => {
      const im = c.ims[i][k], b = it.ours || it.raw, [x0, y0, x1, y1] = b, side = Math.max(x1 - x0, y1 - y0) * 2.6;
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, zx = clamp(cx - side / 2, 0, S - side), zy = clamp(cy - side / 2, 0, S - side);
      let v = viewOf(this.cv[i][0], [0, 0, S, S]); v.put(im); v.rectS([zx, zy, side, side], rgbs(COL.navy), .9, 1.4, [5, 4]); v.done();
      v = viewOf(this.cv[i][1], [zx, zy, side, side]); v.put(im); v.done();
    });
    const m = $('#y-matte'), { ctx, W, H } = fitCanvas(m), sc = Math.min(W / c.matte.width, H / c.matte.height);
    ctx.clearRect(0, 0, W, H); ctx.drawImage(checkerCanvas(W, H, 6), 0, 0, W, H);
    ctx.drawImage(c.matte, (W - c.matte.width * sc) / 2, (H - c.matte.height * sc) / 2, c.matte.width * sc, c.matte.height * sc);
    $('#y-cap').textContent = `${d.title} · target ${Math.round(d.size_px)} px, scale × U(0.75, 1.25), ${d.items.length} empty AI4Shipwrecks tiles (${S} × ${S} px) · `
      + { bg: 'background only', raw: 'whole box pasted as is', ours: 'target + shadow matte (top right)' }[this.mode];
  }
}

async function initSynth() {
  const idx = await getJSON('data/synth2/index.json');
  const v = new SynthView();
  picker($('#y-pick'), idx.images.map((it) => ({ ...it, src: `data/synth2/${it.thumb}` })), (it) => v.load(it.id));
  $('#y-pick button')?.click();
}

function picker(el, items, onPick, { multi = false } = {}) {
  el.innerHTML = '';
  items.forEach((it) => {
    const b = h('button', { type: 'button', 'aria-label': it.title, ...(multi ? { 'aria-pressed': 'false' } : { role: 'option', 'aria-selected': 'false' }) },
      h('img', { src: it.src, alt: '', loading: 'lazy' }), h('span', {}, it.title));
    b.addEventListener('click', () => {
      if (multi) { b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') === 'true' ? 'false' : 'true'); onPick(); return; }
      el.querySelectorAll('button').forEach((x) => x.setAttribute('aria-selected', 'false'));
      b.setAttribute('aria-selected', 'true');
      onPick(it);
    });
    el.append(b);
  });
}

async function wordmark() {
  const cv = $('#wordmark');
  const W = 380, H = 64, d = window.devicePixelRatio || 1;
  cv.width = W * d; cv.height = H * d;
  await document.fonts.ready;
  const txt = document.createElement('canvas'); txt.width = W; txt.height = H;
  const tx = txt.getContext('2d');
  tx.font = '700 54px "IBM Plex Sans", sans-serif'; tx.textAlign = 'center'; tx.textBaseline = 'middle'; tx.fillText('Cleaning SSS', W / 2, H / 2 + 2);
  const mask = tx.getImageData(0, 0, W, H).data;
  const inside = (x, y) => mask[(Math.floor(y) * W + Math.floor(x)) * 4 + 3] > 128;
  const pts = [];
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let k = 0; k < 40000 && pts.length < 900; k++) { const x = rnd() * W, y = rnd() * H; if (inside(x, y)) pts.push([x, y]); }
  const contaminated = pts.map(([x]) => x > W * .52 && x < W * .7 && rnd() < .8);
  for (let k = 0; k < 200 && !window.d3; k++) await new Promise((r) => setTimeout(r, 50));
  const ctx = cv.getContext('2d');
  const draw = (p) => {
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (window.d3) {
      const vor = d3.Delaunay.from(pts).voronoi([0, 0, W, H]);
      ctx.strokeStyle = 'rgba(31,119,180,.45)'; ctx.lineWidth = .5; ctx.beginPath(); vor.render(ctx); ctx.stroke();
    }
    pts.forEach(([x, y], i) => {
      const c = contaminated[i] ? [lerp(214, 31, p), lerp(39, 119, p), lerp(40, 180, p)] : COL.blue;
      ctx.fillStyle = rgbs(c); ctx.beginPath(); ctx.arc(x, y, 1.1, 0, 2 * Math.PI); ctx.fill();
    });
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(txt, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = 'rgba(31,119,180,.9)'; ctx.lineWidth = .8;
    tx.lineWidth = 1;
    ctx.font = '700 54px "IBM Plex Sans", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.strokeText('Cleaning SSS', W / 2, H / 2 + 2);
  };
  const t0 = performance.now();
  const anim = (now) => { const p = clamp((now - t0 - 900) / 1800); draw(smooth(p)); if (p < 1) requestAnimationFrame(anim); };
  requestAnimationFrame(anim);
}

window.addEventListener('DOMContentLoaded', () => {
  wordmark();
  initStep11().catch((e) => { $('#t-text').textContent = `Could not load ${e.message}.`; });
  initStep12().catch((e) => { $('#c-text').textContent = `Could not load ${e.message}.`; });
  initGT().catch((e) => { $('#g-cap').textContent = `Could not load ${e.message}.`; });
  initStep2().catch((e) => { $('#r-text').textContent = `Could not load ${e.message}.`; });
  initStep3().catch((e) => { $('#s-text').textContent = `Could not load ${e.message}.`; });
  initSynth().catch((e) => { $('#y-cap').textContent = `Could not load ${e.message}.`; });
  const links = [...document.querySelectorAll('.tabs a[href^="#"]')];
  const group = { step12: 'method', step2: 'method', step3: 'method', synth: 'method' };
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    if (e.isIntersecting) links.forEach((a) => a.classList.toggle('on', a.getAttribute('href') === `#${group[e.target.id] || e.target.id}`));
  }), { rootMargin: '-40% 0px -55% 0px' });
  document.querySelectorAll('main > section[id]').forEach((sec) => io.observe(sec));
  if (window.renderMathInElement) {
    renderMathInElement(document.body, { delimiters: [{ left: '$$', right: '$$', display: true }, { left: '\\(', right: '\\)', display: false }], throwOnError: false });
  }
});
