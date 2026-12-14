/* Shooting stars: soft streaks of light running round one large globe, each along its own great
   circle, a bright head with a fading tail, so they cross one another at every angle like lines on
   a turning globe. Seven's guide used them from 2003 (behind the seven news and weather labels) to
   2007 (through the SEVEN NEWS box). Sizes are in the area's own pixels from the 854 x 480
   footage, given as w x h, and stretched to the canvas; globe is the sphere's centre and radius.
   startStreaks(canvas, { w, h, globe: [cx, cy, r], rgb: '255,236,224', alpha: .5, width: [1, 1.8],
     every: [900, 2200], life: [1600, 2600], tail: .42 }) */
window.startStreaks = function startStreaks(cv, opt) {
  'use strict';
  const o = Object.assign({ rgb: '255,236,224', alpha: 0.5, width: [1, 1.8], every: [900, 2200], life: [1600, 2600], tail: 0.42 }, opt);
  const ctx = cv.getContext('2d'), W = o.w, H = o.h;
  const [CX, CY, R] = o.globe || [W / 2, H, Math.max(W, H) * 0.6];
  const rnd = ([a, b]) => a + Math.random() * (b - a);
  const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let stars = [], nextAt = 0;
  // A great circle at a random tilt, seen straight on: u lies across the picture, where the circle
  // meets the globe's edge, and v leans out towards the viewer, so the front half is t = 0..pi.
  // Each streak runs over that front half, one way or the other, from one edge of the globe to the
  // other; all at the same angular speed.
  const spawn = t => {
    let n;
    do { n = [rnd([-1, 1]), rnd([-1, 1]), rnd([-1, 1])]; } while (Math.hypot(...n) > 1 || Math.hypot(n[0], n[1]) < 0.05);
    const m = Math.hypot(...n);
    n = n.map(c => c / m);
    const ul = Math.hypot(n[0], n[1]);
    const u = [-n[1] / ul, n[0] / ul, 0];                             // n x z, flat in the picture
    let v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    if (v[2] < 0) v = v.map(c => -c);
    stars.push({ u, v, back: Math.random() < 0.5, tail: Math.min(1, o.tail), born: t, life: rnd(o.life), width: rnd(o.width) });
  };
  const at = (s, k) => {
    const a = Math.PI * (s.back ? 1 - k : k);
    const c = Math.cos(a), d = Math.sin(a);
    return [CX + R * (s.u[0] * c + s.v[0] * d), CY - R * (s.u[1] * c + s.v[1] * d)];
  };
  // The tail is laid down as several overlapping strokes, each ending at the head and each a little
  // shorter, so the light builds smoothly towards the head.
  const LAYERS = 9, STEPS = 24;
  const draw = t => {
    const dpr = window.devicePixelRatio || 1;
    const cw = Math.round(cv.clientWidth * dpr), ch = Math.round(cv.clientHeight * dpr);
    if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
    ctx.setTransform(cv.width / W, 0, 0, cv.height / H, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (t >= nextAt) { spawn(t); nextAt = t + rnd(o.every); }
    stars = stars.filter(s => t - s.born < s.life);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const s of stars) {
      const k = (t - s.born) / s.life;                    // 0..1 over its life
      const head = k * (1 + s.tail);                       // the head runs off the end as the tail follows
      const fade = Math.min(1, k * 6, (1 - k) * 4);        // in quickly, out at the end
      for (let j = LAYERS; j >= 1; j--) {
        const from = Math.max(0, head - s.tail * j / LAYERS), to = Math.min(1, head);
        if (to <= from) continue;
        ctx.strokeStyle = `rgba(${o.rgb},${(o.alpha / LAYERS * 1.6 * fade).toFixed(3)})`;
        ctx.lineWidth = s.width * (0.6 + 1.4 * (1 - j / LAYERS));
        ctx.beginPath();
        for (let i = 0; i <= STEPS; i++) {
          const p = at(s, from + (to - from) * i / STEPS);
          if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]);
        }
        ctx.stroke();
      }
    }
    if (!reduce()) requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
};
