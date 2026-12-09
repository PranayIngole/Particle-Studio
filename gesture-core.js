/* Geometry and state shared by hand input, the playground and Air Drawing. */
(() => {
  'use strict';
  const clamp = (v, min = 0, max = 1) => Math.max(min, Math.min(max, v));
  const distance = (a, b, aspect = 1) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);
  const labels = { idle: 'Ready', scatter: 'Open palm · scatter', assemble: 'Fist · reassemble',
    follow: 'Follow hand', pinch: 'Pinch · attract', release: 'Pinch released', explode: 'Hands apart · explode',
    compress: 'Hands together · compress', heart: 'Heart', trail: 'Index finger · draw' };

  function extended(hand, root, aspect) {
    const m = hand[root], p = hand[root + 1], tip = hand[root + 3];
    const ax = (p.x - m.x) * aspect, ay = p.y - m.y;
    const bx = (tip.x - p.x) * aspect, by = tip.y - p.y;
    return ax * bx + ay * by > .45 * Math.hypot(ax, ay) * Math.hypot(bx, by)
      && distance(tip, hand[0], aspect) > distance(p, hand[0], aspect) * 1.06;
  }

  class Recognizer {
    constructor() { this.reset(); }
    reset() {
      this.active = this.candidate = 'idle';
      this.frames = 0;
      this.span = null;
      this.twoAction = '';
      this.point = null;
      this.lastTime = null;
      this.releasedAt = -Infinity;
    }
    update({ landmarks = [], confidence = [], time = 0, aspect = 1 } = {}) {
      if (this.lastTime !== null && (time < this.lastTime || time - this.lastTime > 2000)) this.reset();
      this.lastTime = time;
      aspect = Number.isFinite(aspect) ? clamp(aspect, .25, 4) : 1;
      const valid = landmarks.filter((hand, i) => (confidence[i] ?? 1) >= .6 && hand?.length === 21
        && hand.every(p => p && Number.isFinite(p.x) && Number.isFinite(p.y))
        && distance(hand[0], hand[9], aspect) > .015);
      if (!valid.length) {
        this.reset();
        return { mode: 'idle', x: .5, y: .5 };
      }
      const h = valid[0], size = distance(h[0], h[9], aspect);
      let p = h[9], mode = 'follow';
      if (valid.length >= 2) {
        const k = valid[1];
        p = { x: (h[9].x + k[9].x) / 2, y: (h[9].y + k[9].y) / 2 };
        const span = distance(h[9], k[9], aspect);
        const scale = (size + distance(k[0], k[9], aspect)) / 2;
        const threshold = Math.max(.06, scale * .52);
        if (this.span === null) this.span = span;
        const delta = span - this.span;
        if (Math.abs(delta) > threshold) {
          this.twoAction = delta > 0 ? 'explode' : 'compress';
          this.span = span;
        }
        if (this.twoAction === 'explode') this.span = Math.max(this.span, span);
        if (this.twoAction === 'compress') this.span = Math.min(this.span, span);
        const indexGap = distance(h[8], k[8], aspect);
        const thumbGap = distance(h[4], k[4], aspect);
        const height = (h[4].y + k[4].y - h[8].y - k[8].y) / 2;
        const heart = indexGap < scale * .64 && thumbGap < scale * .65 && height > scale * .32 && span > scale * 1.1;
        mode = heart ? 'heart' : this.twoAction || 'follow';
      } else {
        this.span = null;
        this.twoAction = '';
        const fingers = [5, 9, 13, 17].map(i => extended(h, i, aspect));
        const open = fingers.filter(Boolean).length;
        const pinch = distance(h[4], h[8], aspect) / size;
        if (pinch < (this.active === 'pinch' ? .39 : .26) && distance(h[8], h[0], aspect) > size * .95) {
          mode = 'pinch'; p = h[8];
        } else if (open === 4) mode = 'scatter';
        else if (!open) mode = 'assemble';
        else if (fingers[0] && open === 1) { mode = 'trail'; p = h[8]; }
      }
      if (mode !== this.candidate) {
        this.candidate = mode; this.since = time; this.frames = 1;
      } else this.frames++;
      if (this.frames >= 2 && time - this.since >= 75) {
        if (this.active === 'pinch' && mode !== 'pinch') this.releasedAt = time;
        this.active = mode;
      }
      const x = clamp(1 - p.x), y = clamp(p.y);
      if (!this.point) this.point = { x, y };
      else { this.point.x += (x - this.point.x) * .70; this.point.y += (y - this.point.y) * .70; }
      return { mode: this.active !== 'pinch' && time - this.releasedAt < 240 ? 'release' : this.active, ...this.point };
    }
  }

  const MAX_STROKES = 160, MAX_POINTS = 12000;
  const colorOK = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
  class Ink {
    constructor() { this.clear(); }
    clear() { this.strokes = []; this.current = null; this.count = 0; this.revision = (this.revision || 0) + 1; }
    end() { this.current = null; }
    undo() {
      this.end();
      const stroke = this.strokes.pop();
      if (stroke) { this.count -= stroke.points.length; this.revision++; }
    }
    truncate(seconds) {
      this.end();
      const cutoff = Math.round(seconds * 1000);
      while (this.strokes.length) {
        const points = this.strokes[this.strokes.length - 1].points;
        while (points.length && points[points.length - 1][2] > cutoff) {
          points.pop();
          this.count--;
        }
        if (points.length) break;
        this.strokes.pop();
      }
      this.revision++;
    }
    add(x, y, color, width, time) {
      if (!Number.isFinite(x) || !Number.isFinite(y) || this.count >= MAX_POINTS) return false;
      x = Math.round(clamp(x) * 4095); y = Math.round(clamp(y) * 4095);
      if (!this.current) {
        if (this.strokes.length >= MAX_STROKES) return false;
        this.current = { color: colorOK(color) ? color : '#c7a5ff', width: clamp(Number(width) || 4, 1, 16), points: [] };
        this.strokes.push(this.current);
      }
      const points = this.current.points;
      const prev = points[points.length - 1];
      if (prev && Math.abs(prev[0] - x) + Math.abs(prev[1] - y) < 5) return false;
      const previousTime = prev?.[2] ?? this.strokes.at(-2)?.points.at(-1)?.[2] ?? 0;
      points.push([x, y, Math.max(previousTime, Math.round(clamp(time || 0, 0, 86400) * 1000))]);
      this.count++; this.revision++;
      return true;
    }
    restore(raw) {
      this.clear();
      if (!Array.isArray(raw)) return;
      for (const stroke of raw.slice(0, MAX_STROKES)) {
        if (!stroke || !colorOK(stroke.color) || !Array.isArray(stroke.points) || !Number.isFinite(stroke.width)) continue;
        for (const p of stroke.points.slice(0, MAX_POINTS - this.count)) {
          if (Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)) {
            this.add(p[0] / 4095, p[1] / 4095, stroke.color, stroke.width, clamp(p[2], 0, 86400000) / 1000);
          }
        }
        this.end();
      }
    }
  }

  function resample(points) {
    if (points.length < 3) return null;
    const lengths = [0];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < points.length; i++) {
      const [x, y] = points[i];
      minX = Math.min(x, minX); maxX = Math.max(x, maxX);
      minY = Math.min(y, minY); maxY = Math.max(y, maxY);
      if (i) lengths.push(lengths[i-1] + Math.hypot(x - points[i-1][0], y - points[i-1][1]));
    }
    const w = maxX - minX, h = maxY - minY;
    if (Math.min(w,h) < Math.max(w,h) * .33 || !w || !h) return null;
    const out = [], perimeter = lengths[lengths.length-1];
    let j = 1;
    for (let i = 0; i < 48; i++) {
      const target = perimeter * i / 48;
      while (j < points.length - 1 && lengths[j] < target) j++;
      const a = points[j-1], b = points[j];
      const u = (target - lengths[j-1]) / (lengths[j] - lengths[j-1] || 1);
      out.push([(a[0] + (b[0] - a[0]) * u - minX) / w, (a[1] + (b[1] - a[1]) * u - minY) / h]);
    }
    return { out, perimeter };
  }
  function template(name) {
    const n = name === 'Star' ? 10 : 72;
    return resample(Array.from({length:n+1}, (_, i) => {
      const a = 2 * Math.PI * i / n;
      if (name === 'Heart') return [16 * Math.sin(a) ** 3, -13 * Math.cos(a) + 5 * Math.cos(2*a) + 2 * Math.cos(3*a) + Math.cos(4*a)];
      const r = name === 'Star' && i % 2 ? .42 : 1;
      return [r*Math.sin(a), -r*Math.cos(a)];
    })).out;
  }
  const shapes = Object.fromEntries(['Circle','Heart','Star'].map(name => [name,template(name)]));
  function recognizeShape(points) {
    if (points.length < 10) return '';
    const sampled = resample(points);
    if (!sampled) return '';
    const a = points[0], b = points[points.length - 1];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) > sampled.perimeter * .07) return '';
    let best = .010, label = '';
    for (const [name, ref] of Object.entries(shapes)) {
      for (const dir of [-1, 1]) for (let shift = 0; shift < 48; shift++) {
        let sum = 0;
        for (let i = 0; i < 48; i++) {
          const q = ref[(shift + dir * i + 48) % 48], s = sampled.out[i];
          sum += (q[0]-s[0]) ** 2 + (q[1]-s[1]) ** 2;
        }
        if (sum / 48 < best) { best = sum / 48; label = name; }
      }
    }
    return label;
  }
  const api = { Recognizer, Ink, recognizeShape, clamp, colorOK, labels };
  if (typeof window !== 'undefined') window.PointformGestureCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
