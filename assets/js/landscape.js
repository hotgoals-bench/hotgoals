// The thermal landscape: x elapsed time, y sessions (categorical), z measured temperature, from the released replays.
// Never a die map: the y axis is a list of sessions, labelled as such.
import * as THREE from "three";
import { OrbitControls } from "../vendor/OrbitControls.js";

const COLS = 260;                                   // resampled columns over the longest session (max of 1 s cells)

function rampColor(f, light) {                      // 0 = coolest, 1 = hottest; cyan to gold to vermilion
  const stops = light ? [[0, [15, 111, 128]], [.35, [72, 170, 180]], [.6, [236, 205, 120]], [.82, [200, 119, 12]], [1, [196, 71, 26]]]
                      : [[0, [27, 143, 176]], [.35, [52, 211, 224]], [.6, [244, 228, 168]], [.82, [242, 169, 59]], [1, [255, 122, 61]]];
  for (let i = 1; i < stops.length; i++) if (f <= stops[i][0]) {
    const [a, ca] = stops[i - 1], [b, cb] = stops[i], u = (f - a) / (b - a || 1);
    return ca.map((v, k) => (v + (cb[k] - v) * u) / 255);
  }
  return stops.at(-1)[1].map(v => v / 255);
}

export function landscape(host, sessions, { onPick, light = false, reduced = false } = {}) {
  // sessions: [{id, label, temp: [°C per s or null]}]
  const H = sessions.length, tmax = Math.max(...sessions.map(s => s.temp.length));
  const all = sessions.flatMap(s => s.temp.filter(Number.isFinite)), lo = Math.min(...all), hi = Math.max(...all);
  const grid = sessions.map(s => Array.from({ length: COLS }, (_, c) => {
    const a = Math.floor((c / COLS) * tmax), b = Math.floor(((c + 1) / COLS) * tmax);
    let m = null; for (let i = a; i < Math.max(b, a + 1) && i < s.temp.length; i++) if (Number.isFinite(s.temp[i])) m = m == null ? s.temp[i] : Math.max(m, s.temp[i]);
    return m;                                       // the hottest 1 s cell in the column: peaks are never smoothed away
  }));
  const W = 12, D = Math.max(4, H * .32), Z = 2.6;
  const geo = new THREE.BufferGeometry(), pos = [], col = [], idx = [];
  for (let r = 0; r < H; r++) for (let c = 0; c < COLS; c++) {
    const v = grid[r][c], f = v == null ? 0 : (v - lo) / (hi - lo || 1);
    pos.push((c / (COLS - 1) - .5) * W, v == null ? -0.02 : f * Z, (r / Math.max(1, H - 1) - .5) * D);
    const rgb = v == null ? (light ? [.92, .9, .85] : [.05, .08, .15]) : rampColor(f, light);
    col.push(...rgb);
  }
  for (let r = 0; r < H - 1; r++) for (let c = 0; c < COLS - 1; c++) { const a = r * COLS + c; idx.push(a, a + COLS, a + 1, a + 1, a + COLS, a + COLS + 1); }
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  const scene = new THREE.Scene(), mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  scene.add(mesh);
  const wire = new THREE.LineSegments(new THREE.WireframeGeometry(geo), new THREE.LineBasicMaterial({ color: light ? 0x8a7d63 : 0x9fc4ff, transparent: true, opacity: light ? .08 : .07 }));
  scene.add(wire);
  const floor = new THREE.GridHelper(W * 1.3, 26, light ? 0xc9bfa9 : 0x22365e, light ? 0xddd6c6 : 0x15233f); floor.position.y = -0.03; scene.add(floor);

  const w = host.clientWidth, h = host.clientHeight;
  const cam = new THREE.PerspectiveCamera(38, w / h, .1, 200); cam.position.set(-7.5, 7.2, 10.5);
  const ren = new THREE.WebGLRenderer({ antialias: true, alpha: true }); ren.setPixelRatio(Math.min(2, devicePixelRatio)); ren.setSize(w, h); host.appendChild(ren.domElement);
  const ctl = new OrbitControls(cam, ren.domElement); ctl.enableDamping = true; ctl.target.set(0, .6, 0); ctl.autoRotate = !reduced; ctl.autoRotateSpeed = .35; ctl.enableZoom = false; ctl.enablePan = false; ctl.minPolarAngle = .25; ctl.maxPolarAngle = 1.35;   // the wheel scrolls the page; the view never leaves the landscape
  ctl.maxPolarAngle = Math.PI * .48;

  // axis labels (HTML, so they stay readable)
  const lab = (t, css) => { const d = document.createElement("div"); d.className = "lab"; d.textContent = t; Object.assign(d.style, css); host.appendChild(d); };
  lab(`elapsed time, 0 to ${Math.round(tmax / 60)} min →`, { left: "16px", bottom: "12px" });
  lab(`sessions (${H}), categorical axis`, { right: "16px", bottom: "12px" });
  lab(`height and colour: measured temperature, ${lo.toFixed(0)} to ${hi.toFixed(0)} °C, hottest 1 s cell per column`, { left: "16px", top: "12px" });
  const tip = document.createElement("div"); tip.className = "tip"; host.appendChild(tip);

  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(); let hover = null;
  ren.domElement.addEventListener("pointermove", ev => {
    const r = ren.domElement.getBoundingClientRect(); mouse.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, cam); const hit = ray.intersectObject(mesh)[0];
    if (!hit) { tip.style.display = "none"; hover = null; return; }
    const p = hit.point, c = Math.round((p.x / W + .5) * (COLS - 1)), rr = Math.round((p.z / D + .5) * Math.max(1, H - 1));
    const s = sessions[Math.max(0, Math.min(H - 1, rr))], v = grid[Math.max(0, Math.min(H - 1, rr))][Math.max(0, Math.min(COLS - 1, c))];
    hover = s; tip.style.display = "block"; tip.style.left = ev.clientX - r.left + 14 + "px"; tip.style.top = ev.clientY - r.top + 10 + "px";
    tip.innerHTML = `<b>${s.label}</b><br>${Math.round((c / COLS) * tmax / 60)} min · ${v == null ? "no reading" : v.toFixed(1) + " °C"}<br><small>double click to open the session</small>`;
  });
  ren.domElement.addEventListener("dblclick", () => hover && onPick && onPick(hover));   // a drag to turn the view never opens a page
  ren.domElement.addEventListener("pointerdown", () => { ctl.autoRotate = false; });
  let live = true;
  (function loop() { if (!live || !host.isConnected) { if (live) { live = false; ren.dispose(); } return; } ctl.update(); ren.render(scene, cam); requestAnimationFrame(loop); })();
  new ResizeObserver(() => { const w2 = host.clientWidth, h2 = host.clientHeight; cam.aspect = w2 / h2; cam.updateProjectionMatrix(); ren.setSize(w2, h2); }).observe(host);
  return { stop: () => { live = false; ren.dispose(); } };
}
