# HANDOFF: SPEC V5 Execution Progress & Continuation Guide

Generated: 2026-12-10
Repository: `C:\Users\Foliv\OneDrive\Documents\GitHub\Pattern`
Branch: `main`
Last Clean Commit (`SPEC V5 Bagian 1` Complete): `c78957b` (`feat(v5-knockout): add semantic role ui and auto-neatness tools`) — Bagian 2 committed right after (`feat(v5-domain): add 1d/2d dual-domain workspace and 2d symmetry guides`)
Primary Specification: `SPEC_V5_DUAL_DOMAIN_AND_KNOCKOUT.md`
Live Backlog Tracker: `BACKLOG_V5.md`

---

## 1. Current Verified State & Environment Health

**Bagian 1 (`1.1 – 1.4`)** and **Bagian 2 (`Dual-Domain Workspace & 2D Canvas`)** are complete and committed:
- `npx tsc --noEmit` -> **exit code 0**
- `npm test` (`vitest run`) -> **exit code 0 (`23 passed (23)` test files, `90 passed (90)` tests)**
- `npm run build` -> **exit code 0**
- Shell note on Windows PowerShell 5.1: do **not** use `&&` or `||`; chain commands with `; if ($LASTEXITCODE -eq 0) { ... }`. Note also `tsconfig.json` includes `"typeRoots": ["./node_modules/@types"]` so Windows sandboxes do not walk up into user-profile directories.

### Strict Execution Rules & Ban List
1. **Zero Confirmation / Zero Choice Prompts:** Autonomous execution from top to bottom of `BACKLOG_V5.md`.
2. **Ban List (0 occurrences allowed in `src/`):**
   - No `@ts-ignore`, `@ts-expect-error`, or `as any`
   - No `<input type="range">` or raw `<input type="number">` — always use `<FillSlider>` and `<ScrubInput>` (`src/ui/primitives/`) integrated with `beginHistoryScrub` / `commitHistoryScrub` / `cancelHistoryScrub`
   - No `bg-slate-*`, neon gradients, or `backdrop-blur` on docked panels — always use semantic CSS tokens from `src/ui/tokens.css`
3. **Backward Compatibility:** Every new `DocumentState`, `SceneNode`, or `PBRConfig` field must have a safe default/fallback in `migrateDocumentState(raw)` (`src/engine/document/persistence.ts`).

---

## 2. Work Already Completed (`Bagian 1` & `Bagian 2`)

7. **Bagian 1.4 (`src/store/useAppStore.ts`, `src/ui/LayerPanel.tsx`, `src/ui/ContextInspector.tsx`, `src/engine/geometry/spatialIndex.ts`):** *(Committed `c78957b`)*
   - Clickable Semantic Role badges (`Fond` `#2DD4BF` / `Motif` `#E4E4E7` / `Hole` `#F87171`), `Compositing & Neatness` inspector section (`Auto-Knockout`, `Gap`, `Punch Fond`, `Eyelet Ring`), and Auto-Neatness tools (`Align L/C/R/T/M/B`, `Distribute H/V`, `Snap to Tile Center`, `Bake Knockout`).
8. **Bagian 2 (`src/engine/document/schema.ts`, `persistence.ts`, `useAppStore.ts`, `CanvasMiniBar.tsx`, `LaceShuiDrawer.tsx`, `AppShell.tsx`, `toroidal.ts`, `spatialIndex.ts`, `viewport2d.ts`):** *(Committed `feat(v5-domain): ...`)*
   - `DocumentState.patternDomain: 'trim-1d' | 'pattern-2d'`, `resolvePatternDomain`, `setPatternDomain`, dual `<SegmentedControl>` switchers, auto-fit camera on domain/tile resize, `wall-p4m` 4-axis kaleidoscope guides, `wall-halfdrop` brick-offset ghost borders & toroidal hit-testing, and 2D 4-corner `Offset 50%` Cyan crosshairs.

*(Details of earlier Bagian 1.1–1.3 retained below:)*

1. **`src/engine/document/schema.ts`**
   - Added `export type LayerRole = 'fond' | 'motif' | 'hole';`
   - Extended `BaseSceneNode` with optional semantic fields: `layerRole?: LayerRole`, `knockoutBelow?: boolean`, `knockoutGapPx?: number`, `punchThroughFond?: boolean`
   - Added `ResolvedNodeSemantics` and `resolveNodeSemantics(node)` helper inferring defaults cleanly (`booleanOp === 'subtract'` -> `'hole'`, `type === 'procedural-tulle'` -> `'fond'`, otherwise `'motif'`, `knockoutBelow` default `true` for `'motif'`, `punchThroughFond` default `true` for `'hole'`)
   - Updated `createSampleMotifNode`, `createDefaultDocument` (all default nodes: `canopyClip`, `tulle`, `topRibbon`, `petal`, `eyelet`, `scallop`, `picot`) and `src/engine/geometry/procedural.ts` factories so `migrateDocumentState(createDefaultDocument())` round-trips cleanly (`projectIO.test.ts` & `tahapB.test.ts` pass).

2. **`src/engine/document/persistence.ts`**
   - Updated `migrateDocumentState(raw)` to populate `layerRole`, `knockoutBelow`, `knockoutGapPx`, `punchThroughFond` via `resolveNodeSemantics` on every legacy `.laceproj` / IndexedDB node.

3. **`src/engine/procedural/laceShui/grammarTypes.ts`**
   - Added optional `semanticRole?: LayerRole`, `knockoutBelow?: boolean`, `knockoutGapPx?: number`, `punchThroughFond?: boolean` on `GeneratedSubLayer`.

4. **`src/engine/renderer/semanticCompositor.ts`** *(New Shared Compositor)*
   - Exported `SemanticCompositor`, `CompositorBuffer`, `BufferFactory` (injectable offscreen surface factory so Node Vitest tests can inject a software RGBA buffer!).
   - Implements the exact **4-pass Semantic Order**:
     - **Pass A (`fond`):** Draws onto dedicated `fondColorBuf` (and `fondMaskBuf` when `includeMask` is enabled via `targetMaskCtx`).
     - **Pass B (`motif`, bottom-to-top Z-order):** If `knockoutBelow && booleanOp === 'add'`, punches outer knockout silhouette $S_i$ (closed fill + expanded `strokePad + knockoutGapPx`) with `destination-out` on BOTH `fond` buffers and `motif` buffers before drawing full motif style onto `motif` buffers.
     - **Pass C (`hole` or `booleanOp === 'subtract'`):** Punches hole interior with `destination-out` on `motif` buffers (and `fond` buffers when `punchThroughFond === true`). If `strokeEnabled && strokeWidth > 0`, draws outside-aligned eyelet border ring onto `motif` buffers.
     - **Pass D (Composite):** Composites `fond` underneath `motif` into `targetColorCtx` (and `targetMaskCtx`).
   - Important design detail preserved: for `GeneratedSubLayer`s without an explicit `knockoutBelow` boolean, `knockoutBelow` defaults to `false` so existing V4 `LaceShui` multi-sublayer overlays (petals -> veins -> cordonnet outline) do not erase each other; explicit `knockoutBelow: true` on V5 sublayers (or `SceneNode`s via `resolveNodeSemantics`) triggers full Painter's Occlusion.

5. **`src/engine/renderer/viewport2d.ts` & `src/gpu/masterRasterizer.ts`**
   - Both now delegate 100% of tile rendering to `SemanticCompositor`, removing the duplicated `renderTileContent`/`drawEvaluatedGeometry` code paths so 2D editor preview and WebGL2 PBR input masks are pixel-identical.
   - `viewport2d.ts` preserves `wall-halfdrop` odd-row shifted seam checks in `buildSeamShiftOffsets`.

6. **`src/engine/geometry/booleanSolver.ts` & `src/export/svgExporter.ts`**
   - Added `bakeTopDownKnockout` implementing exact Clipper2 **Top-Down Cumulative Knockout** (`holeMotifUnion` / `holeFondUnion`, top-to-bottom motif `differenceD` + silhouette `unionD`, `fond` cut by `fondOccluder`, and `[0, 0, tileWidth, tileHeight]` rect clipping).
   - Updated `flattenBooleanNodes` and `exportCleanClippedSvg` to use `bakeTopDownKnockout`.
   - **Performance / Correctness Pitfall Already Fixed:** Unioning symmetry-mirrored batches is done per matrix batch (`unionPerInstanceBatches`) rather than pushing duplicate overlapping polygons into one flat `EvenOdd` subject (which cancels overlapping squares to zero) or calling `unionD` inside a 400-edge per-polygon loop (which previously caused `laceShui.test.ts` SVG export to time out). Keep `unionPerInstanceBatches` and `computeCombined: false` for SVG export!

---

## 3. Remaining Work Blueprint (`Bagian 3` through `Bagian 6`)

Execute items in exact order from `BACKLOG_V5.md` (`Bagian 3` -> `Bagian 4` -> `Bagian 5` -> `Bagian 6`), committing atomically after each Bagian passes `npx tsc --noEmit`, `npm test`, and `npm run build` (plus Live Playwright QA for UI/Canvas/Procedural/3D changes):

### Item 1.4 (Finish Bagian 1 & Commit `feat(v5-knockout): ...`)
- **`src/store/useAppStore.ts`:**
  - Add `setNodeLayerRole(id: NodeId, role: LayerRole)` keeping `booleanOp` synced (`'hole'` <-> `'subtract'`, `'fond'`/`'motif'` -> `'add'`), `knockoutBelow`, and `punchThroughFond`. Keep `setNodeBooleanOp` and `toggleSelectedSubtract` synced with `layerRole`.
  - Add `updateSelectedSemantics(partial: { layerRole?: LayerRole; knockoutBelow?: boolean; knockoutGapPx?: number; punchThroughFond?: boolean; eyeletBorderRing?: boolean })`.
  - Add Auto-Neatness actions: `alignSelectedNodes('left' | 'center-x' | 'right' | 'top' | 'center-y' | 'bottom' | 'tile-center')` and `distributeSelectedNodes('h' | 'v')`.
- **`src/ui/LayerPanel.tsx`:**
  - Replace/augment left op badge with a clickable **Semantic Role Badge** cycling `Fond -> Motif -> Hole`:
    - `Fond`: grid icon (`Grid3x3`), teal `#2DD4BF`
    - `Motif`: flower/shape icon (`Flower2` or `Spline`), `#E4E4E7`
    - `Hole`: dashed circle icon (`CircleDashed`), `#F87171`
- **`src/ui/ContextInspector.tsx`:**
  - Add **`Compositing & Neatness`** `CollapsibleSection` (`defaultOpen`):
    - `<SegmentedControl>` Role: `Fond | Motif | Hole`
    - When `Motif`: `Auto-Knockout Below` toggle + `<ScrubInput label="Gap">` (`0..12 px`)
    - When `Hole`: `Punch Through Fond` toggle + `Eyelet Border Ring` toggle (`strokeEnabled && strokeAlign: 'outside'`)
    - Auto-Neatness button grid: `Align L / C / R`, `Align T / M / B`, `Distribute H / V`, `Snap to Tile Center`, plus `Flatten / Bake Knockout`.
- Verify `tsc` + `npm test` + `npm run build`, update `BACKLOG_V5.md`, and commit **Bagian 1**.

### Item 2 (Bagian 2: Dual-Domain Workspace & 2D Canvas Enhancements)
- **`schema.ts` & `persistence.ts` & `useAppStore.ts`:**
  - Add `export type PatternDomain = 'trim-1d' | 'pattern-2d';` and `patternDomain?: PatternDomain` on `DocumentState` (default `'trim-1d'`, inferred in `migrateDocumentState` from `symmetry.mode.startsWith('wall-')`).
  - Add `setPatternDomain(domain: PatternDomain)`:
    - `'trim-1d'` -> `1024×512`, `symmetry = createDefaultSymmetryConfig('frieze-p1m1')`, `showHemLine = true`, `skirtParams.displayMode = 'ruffle-petticoat'`.
    - `'pattern-2d'` -> `1024×1024`, `symmetry = createDefaultSymmetryConfig('wall-p2mm')`, `showHemLine = false`, `skirtParams.displayMode = 'draped-fabric'` (or `'full-skirt'` temporarily until Bagian 5 adds `'draped-fabric'`).
  - Auto-call `viewport2dRef.current?.fitMasterTile()` in `src/ui/AppShell.tsx` whenever `doc.tileWidth`, `doc.tileHeight`, or `doc.patternDomain` changes.
- **`src/ui/CanvasMiniBar.tsx` & `src/ui/LaceShuiDrawer.tsx`:**
  - Add `<SegmentedControl>` (`1D Trim` | `2D Pattern`); hide `Hem Guide` button in `'pattern-2d'` mode.
- **`src/engine/renderer/viewport2d.ts`, `src/engine/geometry/toroidal.ts`, `src/engine/geometry/spatialIndex.ts`:**
  - **`wall-p4m`:** Ensure all 4 axes (`x=W/2`, `y=H/2`, and both `45°` diagonals through `(W/2, H/2)`) draw in soft Magenta `#E879F9` (shifted properly under `seamOffset50`).
  - **`wall-halfdrop`:** Render crisp dashed brick-offset ghost borders (`+0.5W` on odd rows) with mid-edge alignment ticks and verify `SpatialIndex` hit-testing respects odd-row `+0.5W` offsets via `getPreviewTileOffsets` / `toroidalCoordinateMap`.
  - **2D 4-Corner Seam Check (`Offset 50%`):** For `pattern-2d` or `wall-*`, `getSeamShift` shifts `(W/2, H/2)`, draws both `X` and `Y` Cyan `#22D3EE` crosshairs + 4-corner center reticle, and `viewWorldToLogicalWorld` compensates both axes.

### Item 3 (Bagian 3: 1D Procedural Engine v2 — `src/engine/procedural/trim1d/`)
- **Important Compatibility Rule:** Keep `src/engine/procedural/laceShui/*` intact so existing `laceShui.test.ts` (7 tests) and `v4ProFix.test.ts` (8 tests) continue passing! Add `trim1d/` as a dedicated module and route V5 `ProceduralLaceShuiNode`s when a V5 1D/2D domain preset is selected (e.g., via optional V5 fields on `LaceShuiParams`).
- Implement `trim1dTypes.ts`, `trim1dPresets.ts`, and `trim1dEngine.ts`:
  - **Exact Integer Periodicity:** Module count $k \in \{2, 3, 4, 5, 6, 8\}$ dividing $W$ cleanly ($P = W / k$), mesh cell counts evenly dividing $P$, uniform micro-picots via `pathSampler.ts` Arc-Length LUT.
  - **Rail-Anchored Architecture:** Top heading rail, thin clipped `fond` mesh (`elevation: 0.22`, opacity `0.65`), `motif` modules (`knockoutBelow: true`), `hole` cutouts (`punchThroughFond: true`), and lower contour scallop + picots.
  - **5 Distinct 1D Presets:**
    1. `Spoked Wheel Medallion`
    2. `Scalloped Shell & Fond`
    3. `Double-Rail Floral Vine`
    4. `Venetian Scroll & Picot`
    5. `Raschel Floral Lotus` (Refined)

### Item 4 (Bagian 4: 2D Procedural Engine — `src/engine/procedural/pattern2d/` & Unified Studio UI)
- Implement `src/engine/procedural/pattern2d/`:
  - `torusMath.ts`: `torusNoise2D(u, v, radius, seed)` using 4D Simplex noise on $(R\cos 2\pi u, R\sin 2\pi u, R\cos 2\pi v, R\sin 2\pi v)$ (can reuse `createPeriodicNoise` from `../laceShui/periodicNoise`!) plus `toroidalDistance` and 9-cell torus wrap offsets.
  - `torusPoisson.ts`: Deterministic seeded `sampleToroidalPoissonDisk(W, H, minDist, seed)` guaranteeing toroidal minimum separation across all tile boundaries and corners.
  - `pattern2dTypes.ts`, `pattern2dPresets.ts`, `pattern2dEngine.ts`:
    - **Critical Note:** Remember `SemanticCompositor` expands nodes by `getSymmetryMatrices(doc.symmetry.mode, W, H)`. If `pattern2dEngine` emits geometry already wrapped across the full `[0, W] × [0, H]` tile (e.g. for `Guipure Overlapping Lotus` toroidal Poisson packing), set `doc.symmetry.mode = 'wall-p1'` (where `getSymmetryMatrices` returns `[I]`) OR emit a single fundamental quadrant in `'wall-p2mm'` so mirrors do not self-collide!
    - Implement all **4 Seamless 2D Presets (`1024×1024`)**:
      1. `Chantilly Ogee Botanical` (continuous bobbinet `fond` `0.22`, periodic S-curve ogee trellis + clothoid branches, 5-petal blossoms & hanging bellflowers with `knockoutBelow: true, knockoutGapPx: 1.5`, negative leaf veins `hole`)
      2. `Guipure Overlapping Lotus` (fine hex/guipure `fond` `0.25`, 3-wave `torusPoisson` packing rendered back-to-front with `knockoutBelow: true, knockoutGapPx: 1.5`, bold cordonnet `strokeWidth: 4.5, elevation: 1.0` + curved `gauze-hatch` veins `0.55` -> zero colliding lines across stacked flowers!)
      3. `Baroque Damask Brocade` (symmetrical acanthus medallion & double-ogee frame tuned for both Sheer Lace and Opaque Jacquard/Brocade)
      4. `Swiss Dot & Eyelet Tulle` (fine hex tulle `fond`, half-drop Swiss dots `elevation: 1.0`, Broderie Anglaise `hole` eyelets with `punchThroughFond: true` + raised outer stitch rings)
- Upgrade `src/ui/LaceShuiDrawer.tsx` & `bakeToEditableLayers`:
  - Synced header switcher **`1D Trim (5)`** | **`2D Pattern (4)`**, `<ScrubInput>` Seed + `Roll Seed`, `<FillSlider>`s (`Scale / Repeat Count`, `Motif Density`, `Fond Mesh Scale`, `Knockout Gap (px)`, `Thread Weight`), toggle `Openwork Holes`.
  - **Bake to Editable Layers** creates semantic `GroupNode`s (`[Fond] Ground Net`, `[Motif] Scrolls & Borders`, `[Motif] Primary Florals`, `[Hole] Openwork Cutouts`) with individual selectable motif `PathNode`s and single-step Undo.

### Item 5 (Bagian 5: 3D Viewport — True Sheer Openwork, `Opaque Brocade`, & `Draped Fabric Panel`)
- **`schema.ts`, `pbrPipeline.ts`, `src/gpu/shaders/*.frag`:**
  - Add `LaceMaterialMode = 'sheer-lace' | 'opaque-brocade'` on `PBRConfig.materialMode` (default `'sheer-lace'`).
  - Pass `uMaterialMode` (`0` = sheer, `1` = brocade) into `alphaDilate.frag`, `normalAo.frag`, and `channelBlit.frag` (note: in `channelBlit.frag` when `uChannelMode == 2`, bind `maskTex` so `uMaterialMode == 1` maps `alpha < 0.05` woven background to matte `0.78` and raised motifs (`alpha >= 0.05`) to satin `0.32`!). Check `v3Refactor.test.ts` spy WebGL2 test stays green.
  - Ensure `Fond` threads rasterize thin (`1.5–2.5px`) with opacity `0.55–0.75` so hex pores have exact `alpha === 0` in `maskCanvas`.
- **`src/viewport3d/skirtGenerator.ts`, `studioRig.ts`, `SkirtViewport.tsx`, `PBRSkirtInspector.tsx`:**
  - Add `'draped-fabric'` to `SkirtDisplayMode` (hanging rectangular drape with natural vertical gravity folds, uniform 1:1 UVs, optional dark lining mesh via `skirtParams.showFabricLining` default `true`).
  - In `SkirtViewport.tsx`: ensure `tex.wrapT = THREE.RepeatWrapping` for BOTH `'full-skirt'` AND `'draped-fabric'`. Wire Two-Pass Sheer (`alphaTest: 0.50` core + `alphaTest: 0.12, transparent: true, depthWrite: false` sheer layer) for `'sheer-lace'`, vs opaque (`alphaMap = null, transparent = false, alphaTest = 0`, modulated `roughnessMap`) for `'opaque-brocade'`. Add `Sheer | Brocade` toggle in the 32px 3D header and `PBRSkirtInspector.tsx`.
  - Update purple satin band roughness to `0.52` and sheen to `0.65` in `skirtGenerator.ts` & `SkirtViewport.tsx`.

### Item 6 (Bagian 6 & Hardening Audit)
- **Important Test Environment Gotcha:** `vite.config.ts` runs Vitest with `environment: 'node'` (there is no `document` or browser Canvas in Node Vitest). Therefore in `src/engine/__tests__/semanticCompositor.test.ts`, inject a lightweight pure-TS RGBA `SoftwareCanvas2D` buffer via `new SemanticCompositor(createSoftwareBuffer)` supporting fill/stroke/`destination-out`/`source-over`/`drawImage` so you can assert exact RGBA pixel values (`alpha === 0` inside `Hole`, zero `Fond` pixels under `Motif`, and non-destructive restoration after dragging `Motif`/`Hole`) without adding browser-only mocks!
- **Important Default Test Gotcha:** `tahapB.test.ts` and `skirtGenerator.test.ts` assert that `createDefaultViewportState()` returns `workspaceMode: '2d-design'` and `displayMode: 'hem-trim'`. Keep `createDefaultViewportState()` returning those values and override live UI viewport defaults in `useAppStore.ts` (`ruffle-petticoat`, `bright`), just as V4 already does!
- Create the 3 new unit test suites in `src/engine/__tests__/`:
  1. `semanticCompositor.test.ts`
  2. `topDownKnockoutBake.test.ts`
  3. `torusMath.test.ts` (testing `torusNoise2D`, `torusPoisson`, and all 5×1D + 4×2D presets: determinism, `< 150ms`, zero `NaN`, semantic group bake + Undo)
- Run Live Playwright Hardening Audit at `1440×900` and `1280×720` (with Vite dev server managed cleanly inside the Playwright Node script, zero console/page/WebGL errors, zero `<input type="range">`), verify interactive `Fond`/`Motif`/`Hole` drag + Clean SVG export parity, 5×1D + 4×2D presets, `1D Trim` ↔ `2D Pattern` ↔ `3D Sheer / Opaque Brocade / Draped Fabric` transitions, visually inspect `qa-v5-1d-spoked.png`, `qa-v5-2d-chantilly.png`, `qa-v5-2d-lotus-knockout.png`, and `qa-v5-3d-draped-brocade.png`, delete temporary `.png` screenshots before final commit, and verify `npx tsc --noEmit`, `npm test`, and `npm run build` exit code `0`.

---

## 4. Exact Prompt to Give the Next Agent / Harness

Copy and paste everything inside the code block below:

```markdown
Continue and complete **SPEC V5** in this repository (`C:\Users\Foliv\OneDrive\Documents\GitHub\Pattern`) in **Continuous Autonomous Worker** mode.

### Mandatory Context to Read First
Read these 3 files in the repo root completely before editing any code:
1. `HANDOFF_SPEC_V5_PROGRESS.md` (exact summary of completed uncommitted work in `Bagian 1.1–1.3`, verified build/test baseline, architectural notes, and pitfalls)
2. `BACKLOG_V5.md` (current itemized progress tracker)
3. `SPEC_V5_DUAL_DOMAIN_AND_KNOCKOUT.md` (binding specification for Bagian 1 through Bagian 6)

### Execution Rules (Zero Confirmation, Continuous Loop)
- **Fully Autonomous:** NEVER ask for confirmation, permission, or option choices.
- **Keep Completed Work (`1.1–1.3`):** Build cleanly on top of the existing uncommitted changes (`schema.ts`, `persistence.ts`, `semanticCompositor.ts`, `viewport2d.ts`, `masterRasterizer.ts`, `booleanSolver.ts`, `svgExporter.ts`, `procedural.ts`, `grammarTypes.ts`). Currently `npx tsc --noEmit` and `npm test` (`22` files / `85` tests) pass cleanly.
- **Strict Code & UI Constraints:** ZERO `@ts-ignore`, `@ts-expect-error`, `as any`, `<input type="range">`, raw `<input type="number">`, `bg-slate-*`, neon gradients, or `backdrop-blur` on docked panels. Preserve backward compatibility in `migrateDocumentState`.
- **Sequential Atomic Execution Loop:**
  Work sequentially through `BACKLOG_V5.md` starting at **Bagian 3 (`1D Procedural Engine v2`)** -> **Bagian 4 (`2D Procedural Engine & Unified Studio UI`)** -> **Bagian 5 (`3D Sheer Openwork, Opaque Brocade, & Draped Fabric Panel`)** -> **Bagian 6 & Hardening Audit**:
  1. Mark the active item `[~]` in `BACKLOG_V5.md` and implement it completely.
  2. Verify `npx tsc --noEmit`, `npm test`, and `npm run build` all pass with exit code `0` (on Windows PowerShell 5.1, chain with `; if ($LASTEXITCODE -eq 0) { ... }`).
  3. Mark the item `[x]` in `BACKLOG_V5.md` and make a clean atomic git commit (`feat(v5-...): ...`).
  4. Immediately advance to the next `[ ]` item without pausing.

### Final Hardening Audit Before Finishing
Once all items in `BACKLOG_V5.md` are `[x]`:
- Ensure unit test suites `semanticCompositor.test.ts` (using a pure-TS RGBA software canvas buffer in Node Vitest), `topDownKnockoutBake.test.ts`, and `torusMath.test.ts` (4D torus noise continuity, Poisson-Disk spacing, all 5 1D presets & 4 2D presets, semantic group bake + Undo) pass alongside all existing suites.
- Run Live Playwright QA at `1440×900` and `1280×720` with `0` console errors, `0` page errors, `0` WebGL errors, and `0` `<input type="range">` covering: interactive drag of `Fond`/`Motif`/`Hole` + Clean SVG export parity, `1D Trim` ↔ `2D Pattern` + `Offset 50%`, all 5 1D + 4 2D presets + Bake to Editable Layers, and `3D Sheer Lace` / `Opaque Brocade` / `Draped Fabric`.
- Visually inspect `qa-v5-1d-spoked.png`, `qa-v5-2d-chantilly.png`, `qa-v5-2d-lotus-knockout.png`, and `qa-v5-3d-draped-brocade.png`, fix any visual issues, delete all temporary `.png` screenshots, make the final clean commit, and report commits, test counts, and QA verification results concisely.
```
