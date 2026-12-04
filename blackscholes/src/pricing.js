/* Black-Scholes closed form and a Monte Carlo pricer for European options under GBM.
   Plain script (no modules) so index.html works from file://; also require()-able from node. */
(function (root) {
  "use strict";
  const SQ2PI = Math.sqrt(2 * Math.PI);
  const pdf = (x) => Math.exp(-0.5 * x * x) / SQ2PI;

  // standard normal CDF, double-precision rational approximation (Hart / West 2005)
  function cdf(x) {
    const a = Math.abs(x);
    let c;
    if (a > 37) c = 0;
    else {
      const e = Math.exp(-a * a / 2);
      if (a < 7.07106781186547) {
        let b = 3.52624965998911e-2 * a + 0.700383064443688;
        b = b * a + 6.37396220353165; b = b * a + 33.912866078383;
        b = b * a + 112.079291497871; b = b * a + 221.213596169931; b = b * a + 220.206867912376;
        let d = 8.83883476483184e-2 * a + 1.75566716318264;
        d = d * a + 16.064177579207; d = d * a + 86.7807322029461; d = d * a + 296.564248779674;
        d = d * a + 637.333633378831; d = d * a + 793.826512519948; d = d * a + 440.413735824752;
        c = e * b / d;
      } else {
        let b = a + 0.65; b = a + 4 / b; b = a + 3 / b; b = a + 2 / b; b = a + 1 / b;
        c = e / b / 2.506628274631;
      }
    }
    return x > 0 ? 1 - c : c;
  }

  // p = { S, K, r, sigma, T, type: "call" | "put" }
  function bs(p) {
    const { S, K, r, sigma: s, T } = p;
    const sq = s * Math.sqrt(T), df = Math.exp(-r * T), call = p.type === "call";
    const d1 = (Math.log(S / K) + (r + 0.5 * s * s) * T) / sq, d2 = d1 - sq;
    return {
      d1, d2,
      price: call ? S * cdf(d1) - K * df * cdf(d2) : K * df * cdf(-d2) - S * cdf(-d1),
      delta: call ? cdf(d1) : cdf(d1) - 1,
      gamma: pdf(d1) / (S * sq),
      vega: S * pdf(d1) * Math.sqrt(T),                      // per 1.00 of volatility
      theta: -S * pdf(d1) * s / (2 * Math.sqrt(T)) + (call ? -r * K * df * cdf(d2) : r * K * df * cdf(-d2)), // per year
      rho: call ? K * T * df * cdf(d2) : -K * T * df * cdf(-d2),
    };
  }

  // risk-neutral law of S_T is lognormal
  function lognormal(p) {
    return { m: Math.log(p.S) + (p.r - 0.5 * p.sigma * p.sigma) * p.T, v: p.sigma * Math.sqrt(p.T) };
  }
  function lognormalPdf(x, p) {
    const { m, v } = lognormal(p);
    return x <= 0 ? 0 : Math.exp(-0.5 * ((Math.log(x) - m) / v) ** 2) / (x * v * SQ2PI);
  }
  function terminalRange(p, z) {
    const { m, v } = lognormal(p);
    return [Math.exp(m - z * v), Math.exp(m + z * v)];
  }

  // seeded uniform (mulberry32) and Gaussian (Marsaglia polar) streams
  function uniform(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function gauss(seed) {
    const u = uniform(seed);
    let spare = 0, has = false;
    return () => {
      if (has) { has = false; return spare; }
      let x, y, s;
      do { x = 2 * u() - 1; y = 2 * u() - 1; s = x * x + y * y; } while (s >= 1 || s === 0);
      const f = Math.sqrt(-2 * Math.log(s) / s);
      spare = y * f; has = true;
      return x * f;
    };
  }

  /* Monte Carlo estimator. S_T is sampled exactly (GBM has a closed-form transition), so there is no
     discretisation bias; the only error is sampling noise, which falls as 1/sqrt(N).
       anti: antithetic pairs (Z, -Z); each pair counts as one sample for the standard error
       cv:   control variate X = e^{-rT} S_T, whose expectation is exactly S0
     Delta is the pathwise estimator e^{-rT} 1{ITM} S_T / S0. */
  class Estimator {
    constructor(p, o, seed, bins) {
      this.p = p; this.o = o;
      this.z = gauss(seed);
      const { m, v } = lognormal(p);
      this.mu = m; this.vol = v; this.disc = Math.exp(-p.r * p.T);
      this.call = p.type === "call";
      this.range = terminalRange(p, 3.0);
      this.bins = bins || 64;
      this.counts = new Float64Array(this.bins);
      this.n = 0; this.paths = 0;
      this.sY = 0; this.sYY = 0; this.sX = 0; this.sXX = 0; this.sXY = 0; this.sD = 0; this.sDD = 0;
      this.history = []; this.mark = 10;
    }
    sample(s) { // returns [discounted payoff, control, pathwise delta]; also bins s
      const { K, S } = this.p, d = this.disc;
      const itm = this.call ? s > K : s < K;
      const [lo, hi] = this.range;
      if (s >= lo && s < hi) this.counts[((s - lo) / (hi - lo) * this.bins) | 0]++;
      this._y = itm ? d * (this.call ? s - K : K - s) : 0;
      this._x = d * s;
      this._d = itm ? (this.call ? 1 : -1) * d * s / S : 0;
    }
    step(count) {
      const anti = this.o.anti;
      for (let i = 0; i < count; i++) {
        const z = this.z();
        this.sample(Math.exp(this.mu + this.vol * z));
        let y = this._y, x = this._x, dl = this._d;
        if (anti) {
          this.sample(Math.exp(this.mu - this.vol * z));
          y = (y + this._y) / 2; x = (x + this._x) / 2; dl = (dl + this._d) / 2;
        }
        this.sY += y; this.sYY += y * y; this.sX += x; this.sXX += x * x; this.sXY += x * y;
        this.sD += dl; this.sDD += dl * dl;
        this.n++;
      }
      this.paths = this.n * (anti ? 2 : 1);
      if (this.paths >= this.mark) {
        const r = this.result();
        if (r) this.history.push({ n: this.paths, est: r.est, se: r.se });
        this.mark = Math.ceil(this.mark * 1.1) + 1;
      }
    }
    result() {
      const n = this.n;
      if (n < 2) return null;
      const yb = this.sY / n, xb = this.sX / n;
      const syy = this.sYY - n * yb * yb, sxx = this.sXX - n * xb * xb, sxy = this.sXY - n * xb * yb;
      const vPlain = syy / (n - 1);
      let est = yb, v = vPlain, b = 0;
      if (this.o.cv && sxx > 0) {
        b = sxy / sxx;
        est = yb - b * (xb - this.p.S);
        v = (syy - sxy * sxy / sxx) / (n - 1);
      }
      const se = Math.sqrt(Math.max(v, 0) / n);
      const db = this.sD / n, dv = (this.sDD - n * db * db) / (n - 1);
      return {
        n: this.paths, est, se, b, sePlain: Math.sqrt(vPlain / n),
        ci: [est - 1.96 * se, est + 1.96 * se],
        delta: db, deltaSe: Math.sqrt(Math.max(dv, 0) / n),
      };
    }
  }

  /* A fan of display paths as line segments, 3 floats per vertex: time, price, ends-in-the-money (0/1). */
  function fan(p, M, steps, seed) {
    const z = gauss(seed), dt = p.T / steps;
    const drift = (p.r - 0.5 * p.sigma * p.sigma) * dt, vol = p.sigma * Math.sqrt(dt);
    const out = new Float32Array(M * steps * 6), lv = new Float64Array(steps + 1);
    let o = 0;
    for (let m = 0; m < M; m++) {
      lv[0] = Math.log(p.S);
      for (let k = 1; k <= steps; k++) lv[k] = lv[k - 1] + drift + vol * z();
      const end = Math.exp(lv[steps]), itm = (p.type === "call" ? end > p.K : end < p.K) ? 1 : 0;
      for (let k = 0; k < steps; k++) {
        out[o++] = k * dt; out[o++] = Math.exp(lv[k]); out[o++] = itm;
        out[o++] = (k + 1) * dt; out[o++] = Math.exp(lv[k + 1]); out[o++] = itm;
      }
    }
    return { data: out, vertices: M * steps * 2 };
  }

  const api = { cdf, pdf, bs, lognormalPdf, terminalRange, uniform, gauss, Estimator, fan };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Pricing = api;
})(typeof window !== "undefined" ? window : globalThis);
