# Black–Scholes vs Monte Carlo

A European option priced two ways, side by side: the Black–Scholes closed form, and a Monte Carlo
estimate (the discounted average payoff over simulated geometric Brownian motion paths).

Open `index.html` in a browser (no build step, no dependencies). The rendering is plain WebGL 1.

## What you see

- **Paths**: a fan of simulated price paths. They are positioned on the GPU from (time, price), so
  rescaling never rebuilds the buffer. Paths that finish in the money are green; the gold line is the strike.
- **Terminal price**: a histogram of simulated S<sub>T</sub> against the exact lognormal density.
- **Error vs paths**: |MC − BS| against the number of paths on log–log axes, under the 95% confidence
  half-width. Both fall as 1/√N, which is the whole point of Monte Carlo.
- **Readouts**: closed-form price, MC price with standard error and 95% interval, the error in standard
  errors, and path count.

## Method

- S<sub>T</sub> = S<sub>0</sub> exp((r − σ²/2)T + σ√T Z), sampled exactly, so there is no time-stepping bias;
  all of the error is sampling noise. Payoff is discounted by e<sup>−rT</sup>.
- **Antithetic pairs** average Z and −Z; each pair counts as one sample in the standard error.
- **Control variate**: X = e<sup>−rT</sup>S<sub>T</sub> has expectation exactly S<sub>0</sub>, so the estimate is
  corrected by −b(X̄ − S<sub>0</sub>) with b the sample regression coefficient. The readout shows how much it lowers the SE.
- Seeded RNG (mulberry32 uniforms, Marsaglia polar normals), so a run is reproducible from the seed field.

## Tests

```
node blackscholes/test.js
```

Checks the normal CDF to 1e-12, textbook prices (call 10.4506, put 5.5735 at S=K=100, r=5%, σ=20%, T=1),
put–call parity, that every MC mode lands within 4 standard errors of the closed form on four option
setups (with the pathwise delta checked against the exact delta), that the 95% interval covers the true price
~95% of the time over 300 seeded runs, that the control variate lowers the SE, and that the histogram
matches the lognormal density.
