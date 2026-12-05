# PrimePlotter

An interactive web explorer for iterated differences between prime numbers — computing differences of differences row by row all the way down to a single **Apex** number.

Built with TypeScript, HTML5 Canvas 2D, and Vite.

## Features

- **Absolute Differences (`|b − a|`) — Gilbreath's Triangle**: Explore Gilbreath's Conjecture from $p_1 = 2$ (where every row is conjectured to begin with `1`, reducing down to a final Apex of `1`) up to 1,000 primes (~500,500 cells), or shift the starting prime to see when the apex breaks free from `1`.
- **Signed Forward Differences (`b − a`)**: Exact arbitrary-precision `BigInt` computation with diverging log-scale coloring and Pascal binomial expansions.
- **Lineage Cones & Perturbation Sandbox**: Click any cell to highlight its parent formula, ancestor primes, and descendant path down to the Apex. Click or double-click any Row 0 prime to modify it and watch the ripple propagate.
- **Cascade Animation & Live Analytics**: Step or animate row-by-row down to 1 number, explore the interactive **Apex Sweep $A(N)$** chart, track zero density and max magnitude decay across rows, and export CSV rows or PNG snapshots.

## Keyboard Shortcuts

| Action | Key |
| --- | --- |
| Animate / Pause cascade | `Space` |
| Step selected cell | `←` `↑` `↓` `→` |
| Fit full pyramid | `F` |
| Focus final Apex number | `A` |
| Zoom in / out | `+` / `−` |
| Clear cell selection | `Esc` |

## Run Locally

```bash
npm install
npm run dev
```

## Tests & Production Build

```bash
npm test
npm run build
npm run preview
```

## GitHub Pages Deployment

This repository includes [`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml), which runs unit tests, builds `./dist`, and publishes the app to **GitHub Pages** whenever changes are pushed to `main`.

To enable hosting after pushing to GitHub:
1. Open your repository **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.
3. Your live app URL will appear at `https://<your-username>.github.io/<repo-name>/`.
