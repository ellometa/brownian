(function () {
  "use strict";
  const P = window.Pricing, { Panel, niceTicks } = window.Gfx;
  const $ = (id) => document.getElementById(id);
  const CAP = 2e7;                       // stop after this many paths
  const COL = {
    itm: [0.49, 1, 0.7, 0.32], otm: [0.9, 0.35, 0.56, 0.2],
    grid: [1, 1, 1, 0.06], gold: [1, 0.82, 0.4, 1], cyan: [0.35, 0.84, 1, 1],
    bar: [0.49, 1, 0.7, 0.55], barOut: [0.55, 0.6, 0.7, 0.35], dim: [1, 1, 1, 0.3],
  };

  const st = { type: "call", S: 100, K: 100, r: 0.05, sigma: 0.2, T: 1, anti: true, cv: false, seed: 7, paths: 300, running: true };
  const FMT = { S: (v) => v.toFixed(0), K: (v) => v.toFixed(0), r: (v) => (v * 100).toFixed(2) + "%", sigma: (v) => (v * 100).toFixed(0) + "%", T: (v) => v.toFixed(2), paths: (v) => v.toFixed(0) };

  let pPaths, pHist, pConv;
  try {
    pPaths = new Panel($("pPaths"), { l: 54, r: 14, t: 8, b: 26 });
    pHist = new Panel($("pHist"), { l: 14, r: 14, t: 8, b: 26 });
    pConv = new Panel($("pConv"), { l: 62, r: 14, t: 8, b: 26 });
  } catch (e) { $("msg").textContent = "This page needs WebGL: " + e.message; return; }

  let est, bs, fan, reveal = 0, drawAll = true, restartQueued = false, lastTs = 0;

  function restart() {
    restartQueued = false;
    bs = P.bs(st);
    est = new P.Estimator(st, { anti: st.anti, cv: st.cv }, st.seed, 64);
    fan = P.fan(st, st.paths, 96, st.seed + 1);
    pPaths.setPaths(fan.data);
    reveal = 0; drawAll = true;
    st.running = true; $("run").textContent = "Pause";
    $("bsPrice").textContent = "$" + bs.price.toFixed(4);
  }
  const queueRestart = () => { if (!restartQueued) { restartQueued = true; requestAnimationFrame(restart); } };

  // ── controls ──
  document.querySelectorAll("input[data-k]").forEach((el) => {
    const k = el.dataset.k, out = document.querySelector(`[data-o="${k}"]`);
    const sync = () => { st[k] = parseFloat(el.value); out.textContent = FMT[k](st[k]); };
    el.addEventListener("input", () => { sync(); queueRestart(); });
    sync();
  });
  const setSlider = (k, v) => { const el = document.querySelector(`input[data-k="${k}"]`); el.value = v; st[k] = v; document.querySelector(`[data-o="${k}"]`).textContent = FMT[k](v); };
  document.querySelectorAll(".seg button").forEach((b) => b.addEventListener("click", () => {
    st.type = b.dataset.type;
    document.querySelectorAll(".seg button").forEach((x) => x.classList.toggle("on", x === b));
    queueRestart();
  }));
  $("anti").addEventListener("change", (e) => { st.anti = e.target.checked; queueRestart(); });
  $("cv").addEventListener("change", (e) => { st.cv = e.target.checked; queueRestart(); });
  $("seed").addEventListener("change", (e) => { st.seed = Math.max(1, parseInt(e.target.value, 10) || 1); queueRestart(); });
  $("run").addEventListener("click", () => { st.running = !st.running; $("run").textContent = st.running ? "Pause" : "Resume"; });
  $("restart").addEventListener("click", queueRestart);
  $("replay").addEventListener("click", () => { reveal = 0; drawAll = true; });
  const PRESETS = {
    atm: { type: "call", S: 100, K: 100, r: 0.05, sigma: 0.2, T: 1 },
    otm: { type: "call", S: 100, K: 150, r: 0.05, sigma: 0.2, T: 1 },
    vol: { type: "put", S: 100, K: 110, r: 0.05, sigma: 0.6, T: 2 },
  };
  document.querySelectorAll("[data-p]").forEach((b) => b.addEventListener("click", () => {
    const p = PRESETS[b.dataset.p];
    st.type = p.type;
    document.querySelectorAll(".seg button").forEach((x) => x.classList.toggle("on", x.dataset.type === p.type));
    ["S", "K", "r", "sigma", "T"].forEach((k) => setSlider(k, p[k]));
    queueRestart();
  }));

  // ── drawing ──
  const money = (v) => "$" + (v >= 100 ? v.toFixed(0) : v >= 1 ? v.toFixed(1) : v.toPrecision(2));

  function drawPathsPanel() {
    const p = pPaths, [lo, hi] = P.terminalRange(st, 2.4);
    const y0 = Math.min(lo, st.S, st.K) * 0.95, y1 = Math.max(hi, st.S, st.K) * 1.05;
    p.begin({ x0: 0, x1: st.T, y0, y1 });
    niceTicks(y0, y1, 5).forEach((v) => {
      p.quad(0, p.Y(v) - 0.5, p.vw, p.Y(v) + 0.5, COL.grid);
      p.text(money(v), p.m.l - 8, p.sy(v) + 4, { align: "right" });
    });
    niceTicks(0, st.T, 6).forEach((v) => {
      p.quad(p.X(v) - 0.5, 0, p.X(v) + 0.5, p.vh, COL.grid);
      p.text(v.toFixed(v < 1 ? 2 : 1), p.sx(v), p.cssH - 8, { align: "center" });
    });
    p.flush();
    p.drawPaths(fan.vertices, st.T, y0, y1, reveal, COL.itm, COL.otm);
    p.dashed(0, p.Y(st.K), p.vw, p.Y(st.K), 1.5 * p.dpr, COL.gold);
    p.flush();
    p.text("K = " + st.K, p.m.l + 6, p.sy(st.K) - 6, { color: "#ffd166" });
  }

  function drawHistPanel() {
    const p = pHist, [lo, hi] = est.range, n = est.bins, w = (hi - lo) / n, total = Math.max(est.paths, 1);
    let top = 0;
    const dens = new Float64Array(n);
    for (let i = 0; i < n; i++) { dens[i] = est.counts[i] / (total * w); top = Math.max(top, dens[i], P.lognormalPdf(lo + (i + 0.5) * w, st)); }
    p.begin({ x0: lo, x1: hi, y0: 0, y1: top * 1.12 || 1 });
    niceTicks(lo, hi, 6).forEach((v) => {
      p.quad(p.X(v) - 0.5, 0, p.X(v) + 0.5, p.vh, COL.grid);
      p.text(money(v), p.sx(v), p.cssH - 8, { align: "center" });
    });
    const gap = Math.max(1, p.dpr * 0.5);
    for (let i = 0; i < n; i++) {
      const c = lo + (i + 0.5) * w, itm = st.type === "call" ? c > st.K : c < st.K;
      p.quad(p.X(lo + i * w) + gap, 0, p.X(lo + (i + 1) * w) - gap, p.Y(dens[i]), itm ? COL.bar : COL.barOut);
    }
    const curve = [];
    for (let i = 0; i <= 160; i++) { const x = lo + (hi - lo) * i / 160; curve.push([p.X(x), p.Y(P.lognormalPdf(x, st))]); }
    p.ribbon(curve, 2 * p.dpr, COL.gold);
    p.dashed(p.X(st.K), 0, p.X(st.K), p.vh, 1.5 * p.dpr, COL.dim);
    p.flush();
    p.text("exact lognormal", p.cssW - p.m.r - 4, p.m.t + 12, { align: "right", color: "#ffd166" });
    p.text("in the money", p.cssW - p.m.r - 4, p.m.t + 26, { align: "right", color: "#7dffb2" });
  }

  function drawConvPanel(r) {
    const p = pConv, price = bs.price, hist = est.history;
    const xMax = Math.max(Math.log10(Math.max(est.paths, 10)) * 1.02, 2), yLo = Math.log10(price) - 5, yHi = Math.log10(price) + 0.4;
    p.begin({ x0: 1, x1: xMax, y0: yLo, y1: yHi });
    for (let k = Math.ceil(yLo); k <= yHi; k++) {
      p.quad(0, p.Y(k) - 0.5, p.vw, p.Y(k) + 0.5, COL.grid);
      p.text("$" + +(10 ** k).toPrecision(1), p.m.l - 8, p.sy(k) + 4, { align: "right" });
    }
    for (let k = 1; k <= xMax; k++) {
      p.quad(p.X(k) - 0.5, 0, p.X(k) + 0.5, p.vh, COL.grid);
      p.text(10 ** k >= 1000 ? (10 ** k) / 1000 + "k" : String(10 ** k), p.sx(k), p.cssH - 8, { align: "center" });
    }
    const err = [], ci = [];
    const clampY = (v) => p.Y(Math.max(Math.log10(Math.max(v, 1e-12)), yLo - 1));
    hist.forEach((h) => {
      err.push([p.X(Math.log10(h.n)), clampY(Math.abs(h.est - price))]);
      ci.push([p.X(Math.log10(h.n)), clampY(1.96 * h.se)]);
    });
    if (hist.length > 1) {
      // reference: 1/sqrt(N) through the first confidence point
      const a = hist[0], c0 = 1.96 * a.se, x0 = Math.log10(a.n);
      p.dashed(p.X(x0), clampY(c0), p.X(xMax), clampY(c0 * Math.pow(10, -0.5 * (xMax - x0))), 1.2 * p.dpr, COL.dim);
      p.ribbon(ci, 2 * p.dpr, COL.gold);
      p.ribbon(err, 1.5 * p.dpr, COL.cyan);
    }
    p.flush();
    p.text("95% confidence half-width", p.cssW - p.m.r - 4, p.m.t + 12, { align: "right", color: "#ffd166" });
    p.text("actual error", p.cssW - p.m.r - 4, p.m.t + 26, { align: "right", color: "#5ad7ff" });
  }

  const fmtN = (n) => (n >= 1e6 ? (n / 1e6).toFixed(2) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "k" : String(n));
  function readouts(r) {
    $("mcN").textContent = fmtN(est.paths);
    if (!r) return;
    const e = r.est - bs.price, z = e / r.se;
    $("mcPrice").textContent = "$" + r.est.toFixed(4);
    $("mcCi").textContent = `± ${r.se.toFixed(4)} (SE) · 95% CI ${r.ci[0].toFixed(3)} to ${r.ci[1].toFixed(3)}`;
    $("mcErr").textContent = (e >= 0 ? "+" : "−") + Math.abs(e).toFixed(4);
    $("mcErrSub").textContent = `${Math.abs(z).toFixed(2)} standard errors · ${(100 * Math.abs(e) / bs.price).toFixed(3)}% of price`;
    $("mcVr").innerHTML = st.cv ? `control variate: SE ${(r.sePlain / r.se).toFixed(1)}× lower` : "&nbsp;";
  }

  function frame(ts) {
    const dt = Math.min((ts - lastTs) / 1000 || 0, 0.1); lastTs = ts;
    if (est && st.running) {
      if (est.paths >= CAP) { st.running = false; $("run").textContent = "Done"; }
      else est.step(Math.max(50, Math.floor(est.paths * 0.04)));
      drawAll = true;
    }
    if (est && reveal < 1) { reveal = Math.min(1, reveal + dt / 1.6); drawAll = true; }
    if (est && (drawAll || pPaths.dirty || pHist.dirty || pConv.dirty)) {
      const r = est.result();
      drawPathsPanel(); drawHistPanel(); drawConvPanel(r); readouts(r);
      pPaths.dirty = pHist.dirty = pConv.dirty = drawAll = false;
    }
    requestAnimationFrame(frame);
  }
  restart();
  requestAnimationFrame(frame);
})();
