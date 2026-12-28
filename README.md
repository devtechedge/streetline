# STREETLINE: OVERDRIVE

A pure client-side 3D arcade street racing game set across **Bayshore**, built with **React 19, TypeScript (`strict: true`), Tailwind CSS v4, Three.js (WebGL2), Zod, and Lucide React**. Zero backend, zero external binary assets, and zero runtime API calls — every mesh, wet asphalt texture, wrap decal, cel-shaded particle tag, and synthesized exhaust note is generated procedurally in the browser.

## All 7 Playable Modes

1. **Street Race (Circuit & Sprint)** — AI rivals, glowing checkpoint arches, optional rival side-bet wagers, and Heat payouts.
2. **Takeover** — Timed Harbor Docks stunt arena chaining drifts, smashables, and big-air jumps.
3. **Drag Race** — Quarter-mile and half-mile lanes with RPM green-zone launch, manual upshifts (`F` / `Q`), and engine overheat risk.
4. **Drift Pro** — Hillside touge course with clipping zones, drift angle multipliers, and an AI pace rival for tandem bonuses.
5. **Linkups** — 3-round free-roam chaos (Smashables → Big Air → Drift/Speed Target) as police Heat climbs toward 5.
6. **Hot Pursuit (Racer or Cop Interceptor)** — Switchable role with cooldown-based Pursuit Tech (`1` Spike Strip, `2` EMP Lock-On, `3` ESF Shield granting Spike Strip immunity).
7. **Lockdown Extraction** — Shrinking EMP blackout dome sweeping across Bayshore with 5 Lockup vaults holding Hot Rides (3 free for the **Apex-R1000 Superbike**, which also resists EMP zone damage), rival AI crews, and a live Extraction Truck whose departure triggers a lethal EMP blast.

## Controls

- **Drive**: `W / A / S / D` or Arrow keys (or Gamepad triggers + left stick, or on-screen touch buttons on mobile)
- **Handbrake / Drift**: `Space`
- **Standard Nitrous**: `Shift`
- **3-Tier Burst Nitrous**: `E`
- **Drag Upshift**: `F` or `Q`
- **Pursuit Tech**: `1` Spike Strip · `2` EMP Lock-On · `3` ESF Shield
- **Camera**: `C` · **Map / Modes**: `M` · **Reset Vehicle**: `R` · **Pause**: `Esc` / `P`

## Architecture

- `src/core/`: Pure TypeScript simulation (zero DOM, React, or Three.js imports) — physics, dual nitrous, deterministic Bayshore world, AI & Heat 1–5 police FSM, pursuit tech, economy, customization, and all 7 mode state machines.
- `src/engine/`: Three.js WebGL2 renderer (`RoomEnvironment` PBR reflections, dynamic Day/Sunset/Night/Blackout lighting, software-WebGL guard), procedural city/vehicle/bike/truck meshes, pooled cel-shaded VFX tags, and Web Audio API procedural sound engine.
- `src/storage.ts`: Versioned `localStorage` persistence with Zod validation and corruption recovery.
- `src/ui/`: Street-art neo-brutalist HUD (canvas minimap, tach/gear/speed, dual nitrous/burst bars), interactive 7-tab Garage, Bayshore Map Overlay, Pause, Result Modal, and Error Boundary.

## Deploying to GitHub Pages (`devtechedge`)

1. Push this repository to `github.com/devtechedge/<repo-name>`.
2. In repository **Settings → Pages**, set **Source** to **GitHub Actions**.
3. The included `.github/workflows/pages.yml` automatically runs `npm ci`, `npx tsc --noEmit`, `npx vite build` (`base: './'`), validates that no root-absolute `/assets/` leaks exist in `dist/index.html`, and deploys `dist/` to `https://devtechedge.github.io/<repo-name>/`.
4. All player state stays in `localStorage`, and shareable builds use URL hash fragments (`#build=SL1:...`) so static subpath refreshes never 404.
