# STREETLINE: OVERDRIVE - Architecture

## Core Simulation Separation

```
src/core/      Pure TypeScript (zero DOM, React, or Three.js dependencies)
src/engine/    WebGL2 Three.js renderer, procedural meshes, VFX pool, Web Audio synth
src/storage.ts Versioned localStorage persistence with Zod schema validation
src/ui/        React 19 presentation overlays & canvas tactical minimap
```

## Decoupled 60 Hz Simulation Loop

`StreetlineGameEngine` maintains a fixed-timestep accumulator (`FIXED_DT = 1 / 60`, frame `dt` clamped to `<= 0.05s`). High-frequency simulation updates never trigger React reconciliation per frame; HUD snapshots are emitted at ~10 Hz to keep gameplay smooth even under software WebGL.

When software WebGL (`SwiftShader`, `llvmpipe`, `softpipe`) is detected via renderer string, the renderer lowers pixel ratio and disables shadows while pacing loops with `fenceSync` + `afterDraw()` so main-thread UI interaction remains responsive.

## Key Invariants

1. **Zero Dead-End City & Unobstructed Spawn**: Every Bayshore avenue (`>= 24m` wide) loops back into the grid or the 20-segment Elevated Highway Ring. The player spawns on `(0, 42)` facing `-Z` along the central boulevard with zero building overlaps.
2. **Wall-Slide Without Sticking**: `resolveBuildingCollision` computes the minimum penetration normal and pushes the vehicle outward while reflecting only the normal velocity component, keeping tangential sliding fluid.
3. **Zero External Assets**: All textures (`asphalt`, `windowFacade`, `wrapCanvas`, `plateTexture`, `contactShadow`) are synthesized onto offscreen `<canvas>` elements with `SRGBColorSpace` on albedo maps and hardware anisotropy.
4. **Defensive Persistence**: `loadSaveData()` validates stored JSON with Zod and falls back gracefully via `migrateSave()`, guaranteeing starter vehicles and non-negative numeric fields.
5. **Relative Static Subpath Safety**: `vite.config.ts` sets `base: './'`, navigation uses React state + URL hash fragments (`#build=SL1:...`), and the primary deploy is the Vercel Next.js production alias, and an optional static Vite bundle can be built with `npm run build:static`.

## Architecture Decision Records (ADRs)

- **ADR-01 - Pure Core Package**: Keeping `src/core/` free of browser globals allows deterministic `node:test` execution via `tsx --test` across physics, AI, economy, pursuit tech, and all 7 mode state machines in ~1 second.
- **ADR-02 - Dual Nitrous Separation**: Standard nitrous (`Shift`) provides steady refillable speed, while 3-tier Burst Nitrous (`E`) rewards risk-taking (drifting, near-misses, oncoming traffic, drafting, big air, smashables) with immediate impulse and tire-grip surge.
- **ADR-03 - Procedural Exhaust & Music Audio**: Synthesizing engine harmonics, overrun crackle, turbo flutter, tire screech, Doppler sirens, Burst chimes, and driving beats via Web Audio avoids copyright risk and eliminates external audio loading failures.
- **ADR-04 - Zero `backdrop-filter` Over WebGL**: HUD panels use high-contrast `rgba(...)` surfaces rather than CSS blur filters so compositing stays crisp and stalls are avoided on software WebGL and mobile GPUs.
