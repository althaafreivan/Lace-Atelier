# BACKLOG V8 — Fluid Canvas-First UI, GPU Spring Motion, Anti-Lag Rendering, Contextual Interaction & Freeform Seed Generative Engine

Acuan spesifikasi: [`SPEC_V8_FLUID_UI_PERF_AND_GENERATIVE_SEED.md`](SPEC_V8_FLUID_UI_PERF_AND_GENERATIVE_SEED.md)  
Baseline V7: `BACKLOG_V7.md` (29 test files / 126 tests passing)

---

## FASE 1: Anti-Lag Rendering Engine & Dual-Canvas Separation

### 1.1 Arsitektur 3-Layer Terisolasi (Compositor Separation)
- [x] Pisahkan stack viewport menjadi 3 lapisan independen dengan `contain: layout paint style` dan `translateZ(0)`:
  - **Layer 0 — Pattern Canvas Layer** (`<canvas data-layer="pattern">`, `isolation: isolate`): hanya merender pola utama (`SemanticCompositor`: `Fond` → `Motif` → `Hole`, tiling, `seamOffset50`, atau Botanical preview bitmap).
  - **Layer 1 — Interactive Overlay Canvas Layer** (`<canvas data-layer="overlay">`, `pointer-events: none`): seleksi, Bezier handles, guides, ghost grid, marquee, hover, `Offset 50%` crosshair, phantom cursors, dan telemetri.
  - **Layer 2 — Fluid UI Chrome Layer** (`<div data-layer="ui-chrome">`, `pointer-events: none` di container; `auto` di tiap pill/sheet).

### 1.2 Canonical Tile Bitmap Cache, LRU Symbol Cache, & Zoom Settle (`src/engine/renderer/tileCache.ts`)
- [x] Buat `src/engine/renderer/tileCache.ts`:
  - `TileBitmapCache` dengan hash/revision key (`docRevision`, `tileWidth`, `tileHeight`, `patternDomain`, `symmetryMode`, `seamOffset50`, `zoomBucket`, `previewQuality`) dan batas `maxEdge <= 2048 px`.
  - Fast-path pan & zoom via GPU `drawImage` blit berulang (tanpa memanggil ulang `SemanticCompositor`).
  - `ZoomSettleScheduler` dengan debounce `140 ms` untuk crisp settle re-rasterization saat zoom bucket berubah.
  - Interactive Drag Proxy Mode (`previewQuality: 'interactive-proxy'`, 1× scale selama drag transaksi aktif dan kembali tajam saat `pointerup`).
  - `sanitizeCameraForBlit` & `computeSafeBlitMatrix` (zero `NaN` guarantee).
- [x] Integrasikan `SymbolBitmapLRUCache` (`<= 64 entries / 48 MB`, scale buckets `0.5× / 1× / 2×`) ke `SemanticCompositor`.

### 1.3 Zero Layout Thrashing, Selector Isolation, & Non-Blocking Botanical Pipeline
- [x] Ganti `getBoundingClientRect()` di hot-path pointer/wheel/rAF (`viewport2d.ts`, `CanvasRulers.tsx`, `BotanicalStudioDrawer.tsx`, `AppShell.tsx` split drag) dengan `ResizeObserver` ter-cache.
- [x] Buat `src/ui/Viewport2DHost.tsx` (`React.memo` + `forwardRef`) dengan langganan imperatif `useAppStore.subscribe` sehingga hover/pan/UI toggle tidak memicu re-render Pattern Canvas maupun React tree.
- [x] Audit & optimalkan selector `useAppStore` (`useShallow` / granular selectors) di `AppShell.tsx`, `CanvasMiniBar.tsx`, `FloatingContextBar.tsx`, `LayerPanel.tsx`, `ContextInspector.tsx`, dan `StatusBar.tsx`.
- [x] Pastikan `botanicalWorker.ts` / `botanicalWorkerClient.ts` menerapkan *latest-wins* + `rAF` throttle (maksimal 1 job in-flight) + `createImageBitmap` preview blit dengan `.close()` anti-leak.
- [x] Guard `setCursorTilePos` dan tambahkan `setHoveredNodeId` di `useAppStore.ts`.

### 1.4 Verifikasi Fase 1
- [x] Unit test `src/engine/__tests__/tileCacheAndPerf.test.ts` (6 tests passing).
- [x] Ban-list hygiene scan `0` hits (`@ts-ignore`, `@ts-expect-error`, `as any`, `<input type="range"`, `type="number"`, `bg-slate-`, `Math.random(`, `console.log(`, empty `catch {}`).
- [x] Lulus `npx tsc --noEmit` (`exit code 0`), `npm test` (30 test files / 132 tests passing; 4 test sensitif CPU `tileCacheAndPerf`, `v4ProFix`, `laceShui`, `v7PresetsAndBudget` lulus 25/25 dengan `--maxWorkers=1`), dan `npm run build` (`exit code 0`, 1.34s).
- [x] Commit: `feat(v8-phase1): separate pattern and overlay canvas layers with tile and symbol bitmap caches`.

---

## FASE 2: Focus Scope Manager, Scoped Shortcuts, & Universal Context Menu

### 2.1 Browser Interaction Lockdown & Focus Scope Machine
- [x] Terapkan CSS workspace lockdown di `src/ui/tokens.css` (`user-select: none`, `overscroll-behavior: none`, `overflow: hidden`, `touch-action: none` di kanvas, re-enable `user-select: text` khusus input/textarea/selectable, matikan ghost image drag, tambah V8 borderless surface/shadow/specular tokens).
- [x] Bangun `src/engine/input/focusScope.ts` (`'canvas-2d' | 'layers' | 'studio-preview' | 'viewport-3d' | 'text-input' | 'modal' | 'context-menu'`).
- [x] Bangun `src/engine/input/shortcutManager.ts` (capture-phase global router dengan `preventDefault()` dan bypass penuh saat `'text-input'`).
- [x] Intercept `wheel` dengan `{ passive: false }` saat `ctrlKey || metaKey` pada root workspace.

### 2.2 Matriks Shortcut Wajib (Cross-Platform `Ctrl` / `Cmd`)
- [x] Implementasikan `Ctrl/Cmd+A`, `Shift+A`, `C/X/V`, `D`, `G`/`Shift+G`, `Delete`/`Backspace`, `Arrow`/`Shift+Arrow` (debounce Undo `300 ms`), `]`/`[`, `Z`/`Shift+Z`/`Y`, `Space+Drag`, `0`/`1`, `O`/`H`/`G`, `R`, `Esc` bertingkat (6-tier), dan `?` cheat-sheet (`ShortcutCheatSheet.tsx`).

### 2.3 Universal Spring Context Menu System & Micro-Interactions
- [x] Bangun `src/ui/chrome/contextMenuBuilder.ts`, `src/ui/chrome/ContextMenuHost.tsx` (collision clamping, submenu hover intent `160 ms`, navigasi keyboard, ikon monoline 14px, borderless soft elevation), dan `src/ui/chrome/studioActionBridge.ts`.
- [x] Context menu terhubung ke 6 konteks / 5 titik: Canvas kosong, Node/Multi-selection, Layer row (`inline rename`, `role`, `solo`), Lace Studio viewport, Botanical Studio viewport, dan 3D viewport.
- [x] Tambah bounds clamp saat pan di `viewport2d.ts`, inline rename layer di `LayerPanel.tsx`, dan Floating Toast Pill (`FloatingToast.tsx`).
- [x] Unit test `src/engine/__tests__/focusScopeAndShortcuts.test.ts` (6 tests passing).
- [x] Lulus `npx tsc --noEmit` (`exit code 0`), `npx vitest run --maxWorkers=1` (**31 test files / 138 tests passed**), dan `npm run build` (`exit code 0`, 1.05s).
- [x] Commit: `feat(v8-phase2): add focus scope manager, scoped shortcuts, and universal context menus`.

---

## FASE 3: GPU-Only Spring Physics Motion System & Controlled Vibrancy Tokens

### 3.1 Analytical Spring Engine (`src/ui/motion/spring.ts`)
- [x] Implementasikan damped harmonic oscillator analitis (underdamped, critically damped, overdamped, `dt <= 0.064s`, velocity-preserving retargeting).
- [x] Sediakan preset `SPRING_SNAPPY`, `SPRING_FLUID`, `SPRING_GENTLE`, `SPRING_DETENT`, dan `SPRING_SHEET`.

### 3.2 Direct-DOM Motion Primitives (`src/ui/motion/`)
- [x] Bangun `motionDriver.ts` (single centralized `rAF` loop, auto-idle, direct `ref.style.transform`/`opacity`, dynamic `will-change`).
- [x] Bangun `SharedPillIndicator.tsx` (FLIP `translate3d` + `scale3d`).
- [x] Bangun `SpringPresence.tsx` (mount/unmount dengan exit `pointer-events: none` & `aria-hidden="true"`).
- [x] Tambahkan `useReducedMotion()` dan bersihkan konflik CSS `transition` vs JS spring (`SegmentedControl`, `CollapsibleSection`, `ProTooltip`, `ContextMenuHost`, `FloatingToast`, `FloatingContextBar`, `ShortcutCheatSheet`, `CommandPalette`, `ExportModal`).

### 3.3 Borderless Elevation & Controlled Backdrop Blur (`src/ui/tokens.css`, `vibrancy.ts`)
- [x] Perbarui palet netral tinted-charcoal, soft shadow, inset specular hairline (Zero Hard Border Ban di seluruh `src/ui/`).
- [x] Terapkan budget `.glass-surface` / `.glass-surface-elevated` maks 4 permukaan terluar bersamaan + zero nested blur guard + `prefers-reduced-transparency` + auto-degrade guard `> 28 ms` (`vibrancy.ts`).
- [x] Unit test `src/engine/__tests__/springMotion.test.ts` (10 tests) & `src/engine/__tests__/uiHygieneV8.test.ts` (5 tests).
- [x] Lulus `npx tsc --noEmit` (`exit code 0`), `npx vitest run --maxWorkers=1` (**33 test files / 153 tests passed**), dan `npm run build` (`exit code 0`, 1.15s).
- [x] Commit: `feat(v8-phase3): add gpu-only analytical spring physics and controlled vibrancy tokens`.

---

## FASE 4: Canvas-First Fluid UI Redesign & Unified Hero Viewport

### 4.1 Tata Letak Spatial Baru
- [x] Tata ulang `AppShell.tsx` menjadi detached floating sheets (margin `12 px`, rounded `18–22 px`, zero hard borders, `>= 88–92%` area kanvas bersih saat idle, default `layerDrawerOpen: false` di live store).
- [x] Top capsule bars (`src/ui/chrome/TopCapsuleBar.tsx`): Left `[Logo · File · Undo/Redo ▾]` dengan History & Diagnostics popover ringkas (menggantikan `HistoryDebugBar.tsx`), Center `[Canvas | Lace | Botanical | 3D]` dengan `SharedPillIndicator`, Right `[Command] [Export] [Inspector Toggle]`.
- [x] Bottom-left telemetry pill ringkas (`1D/2D`, `Zoom %`, cursor `X, Y` / Botanical `W×H`, `ms`, `Zoom %`) menggantikan `StatusBar.tsx`.

### 4.2 Floating Bottom Tool Dock (`src/ui/chrome/FloatingDock.tsx`)
- [x] Gantikan `ToolbarLeft.tsx` dengan `FloatingDock.tsx` (6 slot kontekstual + popup spring per mode: `Canvas`, `Lace Studio`, `Botanical Studio`; terintegrasi `Hand Pan` dan `DNA Lock` chips + spring die spin).

### 4.3 Unified Hero Viewport Sharing & DKV Cleanup
- [x] Hapus thumbnail preview sempit di `BotanicalStudioDrawer.tsx` dan `LaceShuiDrawer.tsx`; buat `src/store/useBotanicalStore.ts` + `src/ui/BotanicalHeroViewport.tsx` (GPU `clip-path` interactive Before/After Split-Wipe, zoom `25%–400%`, pan, dan Touch-Up Brush resolusi penuh).
- [x] `Lace Studio` langsung menggunakan Hero Viewport penuh untuk live tiled preview + optional draggable mini 3D PiP.
- [x] Terapkan tipografi `tabular-nums`, hierarki skala (`11px` uppercase section label, `13.5px` sheet title), dan progressive disclosure ketat di `ContextInspector.tsx` (menyembunyikan kontrol Fill/Hatch/Elevation saat role `Hole`, menyembunyikan opsi Stroke saat disabled).
- [x] Hapus file legacy yang digantikan: `ToolbarLeft.tsx`, `HistoryDebugBar.tsx`, `StatusBar.tsx`, `CanvasMiniBar.tsx`.
- [x] Perluas `src/engine/__tests__/uiHygieneV8.test.ts` (6 tests) untuk memverifikasi arsitektur Fase 4.
- [x] Lulus `npx tsc --noEmit` (`exit code 0`), `npm run build` (`exit code 0`, 2.34s), dan `npx vitest run --maxWorkers=1` (**33/33 test files, 154/154 tests passed**; 2 timing test `v7PresetsAndBudget.test.ts` lulus 4/4 saat tidak berebut CPU dengan `vite build`).
- [x] Commit: `feat(v8-phase4): redesign canvas-first fluid ui, floating dock, and shared hero viewport`.

---

## FASE 5: Freeform Seed-Driven Generative Lace Engine & Verification

### 5.1 Modular Genome & Species Generator (`src/engine/procedural/freeform/`)
- [x] Buat `genome.ts` (7 independent gene streams via `prng.ts` `fork(salt)`, `Lock`/`Roll` per gen, shareable DNA code encode/decode `LACE1D-...` / `LACE2D-...` + short code + JSON).
- [x] Buat `motifGenome.ts` (parametric floral, leaf/foliage, geometric/medallion, ornamental scroll dengan fast interior curvilinear hatching bebas Clipper2 overhead di dalam loop).

### 5.2 Composition Grammars & Taste Scorer
- [x] Buat `freeformTrim1d.ts` (frieze symmetry, rhythm periodicity, heading rail, zone budget, C1 periodic edge + picots, isolasi penuh gen `motifSpecies` vs `edge`).
- [x] Buat `freeformPattern2d.ts` (`wall-p1/p2mm/p4m/halfdrop`, 5 makro struktur, `groundNetGen.ts`, Auto-Knockout, `symbolDefs` instancing `< 7,500` anchor).
- [x] Buat `tasteScorer.ts` (coverage, hierarchy variance, seam & margin check, connectivity, rejection sampling maks 6 percobaan).

### 5.3 Integrasi UI, Tests, & Live Playwright Audit
- [x] Integrasikan tab `Freeform Seed | Curated Presets`, 7 DNA Genome Chips (`Lock`/`Roll`), selectable DNA Code + Paste/Apply, 4 slider makro (`Density`, `Organic Imperfection`, `Complexity`, `Openwork Ratio`), dan `Bake to Editable Layers` (`[Fond]/[Motif]/[Hole]` + `symbolDefs` single-step Undo) di Lace Studio.
- [x] Integrasi 4-way parity `symbolDefs` instancing pada `procedural.ts`, `semanticCompositor.ts`, `booleanSolver.ts` (`bakeTopDownKnockout` & `booleanFlattenNodes`), dan `persistence.ts`.
- [x] Polish visual hasil QA: sinkronisasi `draft.name` di mode Freeform, spacing `freeform-meta-pill`, dan sembunyikan redundant header `SkirtViewport` di mode `3d-lookdev` agar tidak bertumpuk di belakang `TopCapsuleBar`.
- [x] Unit tests `src/engine/__tests__/freeformGenerator.test.ts` (6 tests) & `src/engine/__tests__/uiHygieneV8.test.ts` (7 tests) — total **34/34 test files, 161/161 tests passed** (`--maxWorkers=1`), `npx tsc --noEmit` (`exit code 0`), `npm run build` (`exit code 0`, 1.13s).
- [x] Live Playwright Audit (`1440×900`, `1280×720`, `1024×768`, SwiftShader WebGL2): `0` console error, `0` page error, `0` WebGL error, `0` `<input type="range">`, `6` dock slots, `3` simultaneous blur surfaces (`<= 4`), `0` rigid borders, `Ctrl+A` scoping verified (`""` on canvas vs full input select + `user-select: text` on DNA code), **5/5 context menus zero clipping**, Botanical Studio Split-Wipe verified, **3× 1D & 3× 2D Freeform seeds visually inspected**, 3D PBR `Sheer Lace`/`Opaque Brocade` clean.
- [x] Commit: `feat(v8-phase5): add freeform seed-driven lace engine with lockable dna and complete v8 qa`.
