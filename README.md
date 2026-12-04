# Welcome to Brownian

This repository is a personal collection of simulation experiments — from physics to pattern formation — written in **Python** and **Julia**. It's a space where I implement and visualize any simulation idea that sparks my curiosity.

###  What's Inside
-  **Turing Patterns** – reaction-diffusion systems and pattern emergence (Postponed)
-  **Wave Simulations** – 1D/2D wave equations in motion (work in progress)
-  **Kolmogorov Flow Simulation** – currently in progress
-  **Plinko** – casino-style plinko (matter.js) with a Science mode that
  overlays the empirical slot histogram on the theoretical binomial
  distribution. Open `plinko/index.html` in a browser — no build step.
  Adjustable rows (8–16), risk profile, auto-bet, trails, heatmap, and
  a 10k-sample stress test.

-  **Black–Scholes vs Monte Carlo** – a European option priced by the closed form and by simulated
  GBM paths, with a WebGL view of the paths, the terminal distribution and the 1/√N convergence of the
  error, plus antithetic and control-variate variance reduction. Open `blackscholes/index.html`;
  `node blackscholes/test.js` checks the numbers against the formula.

- More to come: fluid dynamics, cellular automata, particle systems...

###  Tools & Languages
- **Python** – NumPy, Matplotlib, SciPy
- **Julia** – Makie.jl, DifferentialEquations.jl, FFTW.jl

###  Notes
This is a constantly evolving project — not all simulations are polished, but each one reflects something I wanted to understand by building it.

---

Feel free to suggest cool systems to simulate!
