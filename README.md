# STREETLINE: OVERDRIVE

A pure client-side 3D arcade street racing game set across Bayshore with seven playable modes, a 10-car garage, and Heat 1-5 police pursuits, where every mesh, texture, and sound is generated procedurally in the browser.

[![Live Demo](https://img.shields.io/badge/Live%20Demo-Vercel-black?logo=vercel)](https://streetline-overdrive.vercel.app)
[![CI](https://github.com/devtechedge/streetline/actions/workflows/ci.yml/badge.svg)](https://github.com/devtechedge/streetline/actions/workflows/ci.yml)
[![Next.js](https://img.shields.io/badge/Next.js-15-black?logo=next.js)](https://nextjs.org/)
[![Three.js](https://img.shields.io/badge/Three.js-0.188-black?logo=three.js)](https://threejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-blue?logo=typescript)](https://www.typescriptlang.org/)
[![License](https://img.shields.io/badge/License-MIT-green)](LICENSE)

---

## Live Demo

**https://streetline-overdrive.vercel.app**

> **Status:** Fully playable client-side build hosted on Vercel. Progress, garage builds, and settings are stored in your browser's `localStorage` and reset if you clear site data. There is no account system and no backend. A fixed dark street-art HUD palette keeps instruments legible over the WebGL night city; inner panels use hover-reveal overlay scrollbars.

---

## Screenshots

| Title screen | Free roam HUD |
|--------------|---------------|
| ![Title screen](docs/screenshots/01-title.png) | ![Free roam HUD](docs/screenshots/02-free-roam.png) |

| Event map and modes | Driving over sunset asphalt |
|---------------------|-----------------------------|
| ![Event map and modes](docs/screenshots/03-modes-map.png) | ![Driving over sunset asphalt](docs/screenshots/04-driving.png) |

| Garage showroom |
|-----------------|
| ![Garage showroom](docs/screenshots/05-garage.png) |

---

## Features

- **Seven playable modes:** Street Race (circuit and sprint), Takeover stunt arena, Drag Race (quarter- and half-mile), Drift Pro touge, Linkups, Hot Pursuit (racer or cop), and Lockdown Extraction inside a shrinking EMP dome.
- **10 original vehicles:** Coupes, supercars, an interceptor, and the Apex-R1000 superbike, with a 7-tab garage covering engine, tires, body, stance, paint, wrap, exhaust, tags, and shareable build codes.
- **Heat 1-5 police pursuits:** Adaptive police AI plus Pursuit Tech (`1` Spike Strip, `2` EMP Lock-On, `3` ESF Shield) and a Racer/Cop role switch.
- **Dual nitrous and drift physics:** Standard refillable nitrous (`Shift`) plus 3-tier Burst Nitrous (`E`) earned from drifts, near misses, oncoming traffic, and big air.
- **Procedural everything:** Bayshore city geometry, wet asphalt and facade textures, wrap decals, VFX tags, and Web Audio engine, turbo, tire, siren, and music synthesis with zero external asset downloads.
- **Desktop and touch controls:** Keyboard (`WASD` / arrows, `Space` handbrake, `C` camera, `M` map, `R` reset, `Esc` pause), gamepad triggers and stick, and on-screen mobile touch buttons.

---

## Tech Stack

| Layer | Technology |
|-------|------------|
| UI | React 19, Tailwind CSS v4, Lucide React |
| 3D rendering | Three.js 0.188 on WebGL2 (sky-synced procedural PMREM reflections via `createSkyEnvironmentMap`, adaptive DPR, toggleable bloom, day/sunset/night/blackout lighting) |
| Simulation | Pure TypeScript fixed 60 Hz core with zero DOM, React, or Three.js imports |
| Persistence | Browser `localStorage` with Zod schema validation and corruption recovery |
| Build | Next.js 15 App Router (`npm run build`), optional static Vite bundle (`npm run build:static`) |
| Hosting | Vercel |
| CI | GitHub Actions on Node 22: lint, typecheck, unit tests, production build, Playwright smokes |
| License | MIT |

---

## Quick Start

Requires Node 22+.

1. Install exact dependencies from the committed lockfile:
   ```bash
   npm ci
   ```
2. Start the dev server at `http://localhost:3000` (`npm run dev` launches Vite; `npm run dev:next` launches Next.js):
   ```bash
   npm run dev
   ```
3. Run the pure simulation unit tests (physics, economy, nitrous, AI, and all 7 mode state machines):
   ```bash
   npm test
   ```
4. Run the TypeScript strict check and linter:
   ```bash
   npm run typecheck
   npm run lint
   ```
5. Run the Playwright smoke tests against a local production server (install Chromium once first):
   ```bash
   npm run build
   npx playwright install chromium
   npm run test:e2e
   ```

Optional static bundle build (outputs `dist/` with relative asset paths, or Vite dev mode):

```bash
npm run dev:static
npm run build:static
```

Tip: append `?autostart=1` to the URL to boot straight into free roam, and share a tuned car with a build code exported from the Garage Share tab.

---

## Security

See [SECURITY.md](SECURITY.md) for the threat model and browser security headers.

## License

MIT. See [LICENSE](LICENSE).
