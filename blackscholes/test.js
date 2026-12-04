// node blackscholes/test.js  -  checks the closed form and that the Monte Carlo agrees with it
const P = require("./src/pricing.js");
let failed = 0;
const ok = (name, cond, info = "") => { console.log(`${cond ? "ok  " : "FAIL"} ${name} ${info}`); if (!cond) failed++; };

ok("normal cdf", Math.abs(P.cdf(1) - 0.8413447460685429) < 1e-12 && Math.abs(P.cdf(-2.5) - 0.006209665325776) < 1e-12);

const base = { S: 100, K: 100, r: 0.05, sigma: 0.2, T: 1 };
const call = P.bs({ ...base, type: "call" }), put = P.bs({ ...base, type: "put" });
ok("textbook call 10.4506", Math.abs(call.price - 10.4506) < 1e-4, call.price.toFixed(6));
ok("textbook put 5.5735", Math.abs(put.price - 5.5735) < 1e-4, put.price.toFixed(6));
ok("put-call parity", Math.abs(call.price - put.price - (base.S - base.K * Math.exp(-base.r * base.T))) < 1e-12);
ok("delta call - put = 1", Math.abs(call.delta - put.delta - 1) < 1e-12);

const cases = [
  ["ATM call", { ...base, type: "call" }],
  ["ATM put", { ...base, type: "put" }],
  ["deep OTM call", { ...base, K: 140, type: "call" }],
  ["high vol put", { ...base, K: 110, sigma: 0.6, T: 2, type: "put" }],
];
for (const [name, p] of cases) {
  const exact = P.bs(p);
  for (const o of [{ anti: false, cv: false }, { anti: true, cv: false }, { anti: true, cv: true }]) {
    const e = new P.Estimator(p, o, 12345);
    e.step(o.anti ? 200000 : 400000);
    const r = e.result(), z = (r.est - exact.price) / r.se, zd = (r.delta - exact.delta) / r.deltaSe;
    ok(`${name} ${JSON.stringify(o)}`, Math.abs(z) < 4 && Math.abs(zd) < 4,
      `mc ${r.est.toFixed(4)} bs ${exact.price.toFixed(4)} z=${z.toFixed(2)} | delta z=${zd.toFixed(2)}`);
  }
}

// the 95% interval should cover the closed form about 95% of the time
for (const o of [{ anti: false, cv: false }, { anti: true, cv: true }]) {
  const p = { ...base, type: "call" }, exact = P.bs(p).price;
  let hit = 0;
  const runs = 300;
  for (let s = 1; s <= runs; s++) {
    const e = new P.Estimator(p, o, s * 7919); e.step(2000);
    const r = e.result(); if (exact >= r.ci[0] && exact <= r.ci[1]) hit++;
  }
  ok(`coverage ${JSON.stringify(o)}`, hit / runs > 0.92 && hit / runs < 0.98, `${(100 * hit / runs).toFixed(1)}%`);
}

// control variate should cut the variance of an at-the-money call
const pv = { ...base, type: "call" };
const a = new P.Estimator(pv, { anti: false, cv: true }, 99); a.step(100000);
const ra = a.result();
ok("control variate lowers SE", ra.se < ra.sePlain * 0.7, `${ra.se.toFixed(4)} vs ${ra.sePlain.toFixed(4)}`);

// histogram counts integrate to ~1 against the lognormal density
const h = new P.Estimator(pv, { anti: false, cv: false }, 5); h.step(200000);
const [lo, hi] = h.range, w = (hi - lo) / h.bins;
let l1 = 0; for (let i = 0; i < h.bins; i++) l1 += Math.abs(h.counts[i] / (h.paths * w) - P.lognormalPdf(lo + (i + 0.5) * w, pv)) * w;
ok("histogram matches lognormal density", l1 < 0.03, `L1 distance ${l1.toFixed(4)}`);

process.exit(failed ? 1 : 0);
