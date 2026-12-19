# BACKLOG V8.1 — P0 Re-Entry Fix, Pixel-Locked Split-Wipe, True-Center Top Bar & Fluid Morph Choreography

Acuan spesifikasi: [`SPEC_V8_1_FIXES_AND_FLUID_MORPH.md`](SPEC_V8_1_FIXES_AND_FLUID_MORPH.md)  
Baseline V8: `BACKLOG_V8.md` (34 test files / 161 tests passing)

---

## FASE A: Perbaikan Bug Kritis (P0 Stability, Split-Wipe Precision, & Top Bar True Centering)

### 1.1 Eliminasi Blank Black Screen Re-Entry (`Canvas → Lace → Botanical → Canvas → Botanical`)
- [x] Reproduksi bug via Playwright & dokumentasikan exact stack trace (`InvalidStateError: drawImage on detached ImageBitmap` di `BotanicalHeroViewport.tsx` karena `.close()` dipanggil saat unmount padahal `workerResult.previewBitmap` masih tersimpan di Zustand).
- [x] Guard lifecycle `ImageBitmap` di `src/workers/botanicalWorkerClient.ts` (`WeakSet<ImageBitmap>`, `isImageBitmapUsable`, `safeCloseImageBitmap`, `jobId` mismatch check, `worker.onerror` handler).
- [x] Jadikan `src/store/useBotanicalStore.ts` satu-satunya pemilik lifecycle `workerResult.previewBitmap` dengan `bitmapGenerationId` & monotonic `latestExtractionRequestId`.
- [x] Hardening rapid toggle di `src/ui/motion/SpringPresence.tsx` (`presentRef`, `transitionGenRef`, cancel exit callback saat re-enter).
- [x] Reset dangling `context-menu` & `focusScope` saat perpindahan `heroMode` di `src/ui/AppShell.tsx`.
- [x] Tambah WebGL context loss/restore guard & zero-size resize guard di `src/viewport3d/SkirtViewport.tsx`.
- [x] Buat `src/ui/chrome/ErrorBoundary.tsx` (`ErrorBoundary` + `ViewportErrorBoundary`, borderless recovery card dengan `Reload View` & `Switch to Canvas`) dan pasang di `src/main.tsx` serta ketiga Hero Viewport di `src/ui/AppShell.tsx`.

### 1.2 Pixel-Locked Botanical Split-Wipe (`src/ui/BotanicalHeroViewport.tsx`)
- [x] Buat `src/engine/botanical/splitWipeMath.ts` (`computeSplitWipeMetrics`, `computeSplitWipeMetricsFromRatio`, `computeBotanicalStageLayout`, `screenToImagePx`).
- [x] Hapus `activePreviewBitmapRef` & unmount `.close()` dari `BotanicalHeroViewport.tsx`; gunakan `isImageBitmapUsable`.
- [x] Terapkan arsitektur **Single Viewport Coordinate Space** (`Processed` & `Original` sama-sama `position: absolute; inset: 0` dengan matriks transform identik; `clip-path: inset(0 ${rootW - splitPx}px 0 0)` dan divider `translate3d(${splitPx}px, 0, 0)` dari satu `splitPx` sinkron).
- [x] Sinkronkan micro labels (`Original` / `Cleaned / Engrave` / `Lace Thread`) dan `screenToImagePx` untuk Touch-Up Brush.

### 1.3 True-Center Top Capsule Bar (`src/ui/chrome/TopCapsuleBar.tsx`)
- [x] Tambah `.topbar-compact-label` media query (`<= 1080px`) di `src/ui/tokens.css`.
- [x] Ubah container `TopCapsuleBar.tsx` menjadi symmetric CSS Grid `minmax(0, 1fr) auto minmax(0, 1fr)` (`justify-self: start / center / end`).
- [x] Polish proporsi internal mode pill (`30px` tab height, ikon monoline 14px, label `12.5px`, `gap: 6px`).

### 1.4 Tests, Live Playwright Verification & Commit Fase A
- [x] Tambahkan `src/engine/__tests__/botanicalSplitMath.test.ts` (4/4 passed).
- [x] Perbarui `src/engine/__tests__/uiHygieneV8.test.ts` (8/8 passed — verifikasi `ErrorBoundary` terpasang & CSS Grid `TopCapsuleBar`).
- [x] Jalankan Playwright stress test 2 putaran (`Canvas → Lace → Botanical → Canvas → Botanical → Lace → 3D → Canvas → Botanical` + rapid clicks `< 120 ms`): **`0` pageerror, `0` console.error, `0` WebGL error, `0` ErrorBoundary fallback**, Botanical canvas `420×520` alpha `255`.
- [x] Split-wipe zoom precision assert (`100% / 200% / 350%` × ratios `0.25 / 0.5 / 0.75` + horizontal pan): **`0.000px` drift**.
- [x] Top bar true centering assert: **`0.00px` offset** pada `1440×900` (gaps `239.6 / 403.0px`), `1280×720` (gaps `159.6 / 323.0px`), dan `1024×768` (gaps `157.8 / 235.3px`).
- [x] Lulus `npx tsc --noEmit` (`exit code 0`), `npx vitest run --maxWorkers=1` (**35/35 test files, 166/166 tests passed**), `npm run build` (`exit code 0`, `1.18s`), dan commit `fix(v8.1-phaseA): fix botanical re-entry crash, zoom split-wipe drift, and top bar centering`.

---

## FASE B: macOS/iOS Fluid Morph Choreography & Satisfying Tactile Hover System (Complete)

### 2.1 Continuous Workspace Mode Morph
- [x] Buat `src/ui/motion/ModeMorphStage.tsx` dengan directional depth-parallax (`translate3d` + `scale` + `opacity`, `pointer-events: none` saat exit, zero blank gap, pembatalan exit aman pada re-enter cepat, dan single persistent `<SkirtViewport />`).
- [x] Signature 3D PiP ↔ Full 3D Hero FLIP morph (`SPRING_PIP_MORPH`, `transform-origin: 0 0`).
- [x] Upgrade `src/ui/motion/SharedPillIndicator.tsx` dengan velocity-coupled elastic stretch (`stretchX` / `squashY`, capped tepat `<= 1.14`, kembali presisi `(1.0, 1.0)` saat mendarat).

### 2.2 Dynamic Island-Style Floating Dock Morph (`src/ui/chrome/FloatingDock.tsx`)
- [x] GPU `scaleX` width-morph capsule background (`floating-dock-pill-bg`, zero CSS `width` animation, callback-ref `dockEl` mount tracking agar aman saat kembali dari mode `3D`).
- [x] Staggered icon choreography (`18 ms` micro-stagger, cancelable via `staggerGenRef`).
- [x] Restrained macOS dock hover wave (`scale(1.13)` / `scale(1.05)`) + sliding hover pill (`dock-hover-pill`) + detent click feedback (`scale(0.94)`) + spring bump pada ikon `Layers` & spin pada `Roll Seed`.

### 2.3 Origin-Anchored Popover, Context Menu, & Sheet Morphs
- [x] Upgrade `src/ui/motion/SpringPresence.tsx` untuk `originRect` / `(cursorX, cursorY)` `transform-origin` + `SpringContentSlide` + pemulihan `pointerEvents` target saat re-enter.
- [x] Buat `src/ui/motion/SlidingRowHighlight.tsx` dan integrasikan pada `ContextMenuHost`, `LayerPanel`, dan `History` popover (ditempatkan setelah sibling rows agar inline refs React 19 selalu terpasang sebelum `useLayoutEffect`).
- [x] Cross-slide vertikal mikro pada pergantian konten `ContextInspector` dan right-sheet drawer di `AppShell.tsx`.

### 2.4 Tactile Micro-Hover, Specular Gleam & Verification
- [x] Buat `src/ui/motion/SpecularSurface.tsx` untuk `TopCapsuleBar` & `FloatingDock` (cursor-tracked gleam `<= 0.07`, non-aktif saat `prefers-reduced-motion`).
- [x] Botanical Split-Wipe hover feedback (`1.18` hover / `1.08` drag pada inner pill agar drift tetap `0.000px`, auto-fading `"Original"` / `"Result"` labels) & `<FillSlider>` magnetic bound elasticity (`<= 1.02`).
- [x] Tambahkan `src/engine/__tests__/motionMorph.test.ts` (4/4 passed) & perluas `src/engine/__tests__/uiHygieneV8.test.ts` (9/9 passed).
- [x] Live Playwright QA (`1440×900`, `1280×720`, `1024×768`, SwiftShader WebGL2):
  - Re-entry stress test 2 putaran (`Canvas → Lace → Botanical → Canvas → Botanical → Lace → 3D → Canvas → Botanical`) + rapid `< 120 ms` burst: **PASS** (`0` pageerror, `0` console.error, `0` ErrorBoundary, `<= 1` visible 3D WebGL canvas, non-blank Botanical canvas).
  - TopBar true centering: **`0.00px` offset** pada `1440×900` (gaps `239.6 / 403.0px`), `1280×720` (gaps `159.6 / 323.0px`), dan `1024×768` (gaps `157.8 / 235.3px`).
  - Botanical split-wipe drift `<= 1px` di `100% / 200% / 350%` + horizontal pan, hover handle expansion, & edge auto-fade (`opacity: 0` di tepi): **PASS**.
  - Dock GPU pill bg (zero `width` transition), `dock-hover-pill` & hover wave, `LayerPanel` / `History` / `ContextMenu` `SlidingRowHighlight`, simultaneous blur surfaces **`4 <= 4`**: **PASS**.
  - `prefers-reduced-motion: reduce`: **`gleamCount: 0`, `rmErrors: []`**: **PASS**.
- [x] Final gate lulus: `npx tsc --noEmit` (`exit code 0`), `npx vitest run --maxWorkers=1` (**36/36 test files, 171/171 tests passed**), `npm run build` (`exit code 0`, `1.14s`).
