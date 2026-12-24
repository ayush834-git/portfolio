# Timber & Code — 3D Forest Cabin Scroll Portfolio

An Awwwards-style 3D scroll-driven portfolio built with **Vite**, **TypeScript**, **Three.js**, custom **GLSL shaders**, **GSAP ScrollTrigger**, and **Lenis** smooth scroll.

Scrolling glides a camera along a continuous 3D spline around a procedural Pacific Northwest cedar cabin—switching axes (`Z-AXIS` → `X-AXIS` → `ORBIT 90°` → `Y-AXIS` → `Z-AXIS`), moving parallax elements through frame, and morphing lighting continuously from **Dawn Mist (5600K) → Golden Hour (3000K) → Blue Hour (7500K) → Night Lantern (8500K / 2200K)**.

## Quick Start

```bash
npm install
npm run dev      # local dev server (http://localhost:5173)
npm test         # Vitest unit tests
npm run build    # TypeScript check + production bundle in dist/
npm run preview  # Serve production build locally
```

Tip: append `?debug=1` to the URL for a live scroll-progress scrubber panel while tuning camera framing or lighting.

## Personalizing Your Portfolio (1 File)

Edit **`src/config/portfolio.ts`** to replace:
- `owner` (name, wordmark, monogram, school, location, availability, email, social links)
- `hero`, `about`, `capabilities`, `process`, and `contact` copy
- `projects[]` (4 CS case-study entries with Problem, System Architecture, Optimization code snippet, Trade-offs, Metrics, and links)

## Upgrading to Option 3 (Hybrid / Custom Assets)

The engine ships with clean upgrade seams ready out of the box:
1. **Swap the procedural cabin for a Blender `.glb`:** Drop a Draco/Meshopt-compressed cabin into `public/models/cabin.glb` and set `sceneOptions.cabinModelUrl = './models/cabin.glb'` inside `src/config/portfolio.ts`. `GLTFLoader` is lazy-loaded in its own chunk only when configured.
2. **Swap project art plates:** Replace images under `public/assets/plates/` and update each project's `plateImage` path.
3. **Free CC0 asset sources:** Poly Haven (`polyhaven.com`), ambientCG (`ambientcg.com`), Quaternius Stylized Nature MegaKit, and Kenney Nature Kit.

## Architecture

- `src/config/portfolio.ts` — Single editable data file for your entire portfolio.
- `src/config/chapters.ts` — Contiguous 5-act scroll ranges, axis codes, and opacity envelopes.
- `src/scene/mood.ts` — Kelvin-calibrated keyframe evaluator (`uTimeOfDay: 0 → 1`) + adaptive UI ink tokens.
- `src/scene/cameraMath.ts` — Centripetal `CatmullRomCurve3` rail, responsive FOV/pull-back, Steadicam roll, axis telemetry.
- `src/scene/textures.ts` — Deterministic seeded procedural PBR canvas maps (cedar planks, shingles, cobblestone, bark, moss, alpha-cutout pine spray & sword ferns).
- `src/scene/world/terrain.ts` — Shared deterministic ground height, curving trail, 3 aerial-perspective ridge rings.
- `src/scene/world/cabin.ts` — Timber cabin, king-post gable truss, exposed rafters, slightly ajar door + light wedge, hanging lantern, Adirondack chair & mug, firewood rack, and **Interior Mapping** parallax window shader.
- `src/scene/world/forest.ts` — Instanced drooping Douglas-firs & sword ferns with vertex-shader wind sway, boulders, stepping stones, and camera/sightline clearance.
- `src/scene/world/atmosphere.ts` — Custom GLSL sky dome (Rayleigh/Mie glow, FBM clouds, stars), additive god rays, drifting ground mist sheets, curling chimney smoke, pollen motes, and pulsing fireflies.
- `src/ui/` — Preloader curtain, adaptive glass-pill HUD & diamond chapter rail, scroll-synced editorial overlays, and accessible `ProjectDrawer` (`Escape` closes, restores focus, locks Lenis scroll).
