// Heat-haze background (night theme): slow drifting warm fields on a 2D canvas, with rising embers.
// No libraries. Paused when the dawn theme is on, the tab is hidden, or the reader prefers reduced motion.
const cv = document.getElementById('haze');
const ctx = cv.getContext('2d');
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const isDawn = () => document.documentElement.classList.contains('light');
let W = 0, H = 0, dpr = 1;
const fields = [
  { x: .82, y: .18, r: .42, c: [255, 61, 127], a: .20, sx: .00011, sy: .00007 },
  { x: .12, y: .62, r: .38, c: [255, 138, 61], a: .14, sx: .00008, sy: .00012 },
  { x: .55, y: 1.05, r: .50, c: [255, 176, 46], a: .10, sx: .00010, sy: .00005 },
  { x: .30, y: .10, r: .30, c: [180, 77, 255], a: .10, sx: .00006, sy: .00009 },
  { x: .95, y: .80, r: .28, c: [77, 214, 255], a: .07, sx: .00009, sy: .00006 }];
const embers = Array.from({ length: 140 }, () => ({ x: Math.random(), y: Math.random(), v: .00025 + Math.random() * .0006, s: .6 + Math.random() * 1.8, p: Math.random() * 6.28 }));
function resize() { dpr = Math.min(devicePixelRatio || 1, 2); W = cv.width = innerWidth * dpr; H = cv.height = innerHeight * dpr; cv.style.width = innerWidth + 'px'; cv.style.height = innerHeight + 'px'; }
addEventListener('resize', resize); resize();
let t = 0;
function draw() {
  ctx.clearRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'lighter';
  for (const f of fields) {
    const x = (f.x + Math.sin(t * f.sx * 60) * .06) * W, y = (f.y + Math.cos(t * f.sy * 60) * .05) * H, r = f.r * Math.max(W, H) * (1 + .05 * Math.sin(t * .01 + f.x * 9));
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${f.c.join(',')},${f.a})`); g.addColorStop(1, `rgba(${f.c.join(',')},0)`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  for (const e of embers) {
    e.y -= e.v; if (e.y < -.02) { e.y = 1.02; e.x = Math.random(); }
    const x = (e.x + Math.sin(t * .02 + e.p) * .004) * W, y = e.y * H, fade = Math.min(1, (1 - e.y) * 3) * Math.min(1, e.y * 4);
    ctx.fillStyle = `rgba(255,${150 + Math.round(60 * e.y)},70,${.55 * fade})`;
    ctx.beginPath(); ctx.arc(x, y, e.s * dpr, 0, 6.283); ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
}
function frame() {
  if (!document.hidden && !isDawn()) { t += 1; draw(); }
  cv.style.opacity = isDawn() ? '0' : '1';
  if (!reduce) requestAnimationFrame(frame);
}
if (reduce) { draw(); new MutationObserver(() => { cv.style.opacity = isDawn() ? '0' : '1'; }).observe(document.documentElement, { attributes: true }); }
frame();
