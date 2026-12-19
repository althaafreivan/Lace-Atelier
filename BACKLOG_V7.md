# BACKLOG V7 — Production Hardening, Pro PBR/3D, & Artisan Procedural Engine

Acuan spesifikasi: [`SPEC_V7_HARDENING_AND_ARTISAN_PROCEDURAL.md`](SPEC_V7_HARDENING_AND_ARTISAN_PROCEDURAL.md)  
Baseline commit: `a0857c4` (24 test files / 94 tests passing)

---

## FASE 1: Bug-Zero Core, Unified Ground Net, Instanced Performance, & 4-Way Parity

**Target Bug:** `B-01`, `B-02`, `B-03`, `B-04`, `B-05`, `B-06`, `B-07`, `B-12`, `B-13`, `B-14`, `B-15`, `B-17`, `B-18`, `B-20`

### 1.1 Unified Ground Net Tertutup (`B-01`)
- [x] Buat `src/engine/procedural/shared/groundNetGen.ts` dengan 4 pola topologi tertutup (`hex-honeycomb`, `diamond-bobbinet`, `point-de-paris`, `spiderweb-guipure`), derajat simpul interior `>= 2`, periodik X/Y (termasuk parity baris genap `point-de-paris` & kontraksi short-edge Union-Find `spiderweb-guipure`), clipping bersih (buang segmen `< 1.5 px`), polyline chaining, dan default PBR (`strokeWidth: 1.5–1.7 px`, `elevation: 0.22`, `threadRoundness: 0.65`, `fillOpacity: 0`, `strokeOpacity: 0.72`).
- [x] Perbarui `GroundNetPattern` di `src/engine/botanical/botanicalTypes.ts` (tetap backward compatible).
- [x] Ganti rumus hex rusak di `src/engine/botanical/imageToLace.ts` dan delegasikan `meshPicotGen.ts` ke `groundNetGen.ts`.

### 1.2 Arsitektur Instanced Motif & Pemangkasan Anchor (`B-03`)
- [x] Tambahkan `SymbolDef`, `PathNode.sourceSymbolId`, dan `DocumentState.symbolDefs` di `src/engine/document/schema.ts` serta migrasi aman di `src/engine/document/persistence.ts`.
- [x] Dukung resolusi `symbolDefs` & `knockoutSilhouettePolys` di `evaluateNodeGeometry` (`procedural.ts`), `SpatialIndex` (`spatialIndex.ts`), `SemanticCompositor` (`semanticCompositor.ts` + offscreen bitmap cache), `bakeTopDownKnockout` / `flattenBooleanNodes` (`booleanSolver.ts`), dan `svgExporter.ts`.
- [x] Hapus pre-bake 9-cell toroidal / 3-cell horizontal wrap di `src/engine/botanical/imageToLace.ts`, sederhanakan geometri kanonik 1× dengan RDP `1.2 px`, dan keluarkan node instance ringan.

### 1.3 Polaritas Tinta `engrave-bw` di Kanvas Gelap (`B-02`)
- [x] Pisahkan output **Print B&W** (`colorRgba` & `svgMarkup`: tinta `#141414` di atas putih/transparan) vs **Insert Into Lace Canvas** (`vectorLayers`) di `src/engine/botanical/engraveExtractor.ts`.
- [x] Mode `engrave-bw` dengan `transparentBg: true` memakai warna benang kanvas (`#F5F0E6`) tanpa siluet `knockoutBelow: true` hitam. Mode `opaquePaperBacking` / `transparentBg: false` mengisi `#FFFFFF` (`knockoutBelow: true`) di belakang tinta `#141414`.
- [x] Sinkronkan `insertBotanicalMotif` & `bakeSelectedBotanicalMotifNode` di `src/store/useAppStore.ts`.

### 1.4 Clean Preset Replacement, Semantic Role Integrity, & Domain Sync (`B-04`, `B-05`, `B-06`, `B-07`, `B-17`)
- [x] Tambahkan `mode: 'replace' | 'add-layer'` (default `'replace'`) di `selectLaceShuiArchetype`, bersihkan root/symbolDefs lama, sinkronkan `patternDomain`, `tileWidth`, `tileHeight`, `symmetry.mode`, dan panggil `fitMasterTile()` via `fitRequestNonce`.
- [x] Perbarui `setPatternDomain` agar dokumen preset prosedural murni otomatis berganti ke preset default domain tujuan (`trim-1d` ↔ `pattern-2d`).
- [x] Salin `layerRole`, `knockoutBelow`, `knockoutGapPx`, `punchThroughFond` di `bakeLaceShuiToGroup` (`laceShuiEngine.ts`) ke dalam 4 `GroupNode` semantik (`[Fond] Ground Net`, `[Motif] Scrolls & Borders`, `[Motif] Primary Florals`, `[Hole] Openwork Cutouts`).
- [x] Set `semanticRole` dan `knockoutBelow` eksplisit pada sub-layer `LaceShui` (`L5a` fond, `L5d` hole + `punchThroughFond`, `L3a`/`L2` motif + `knockoutBelow: true`, `L3b`/`L3c`/`L3d` overlay `knockoutBelow: false`).
- [x] Set `layerRole` eksplisit di `src/engine/procedural/laceComposer.ts` dan perbaiki distribusi X eyelet non-mirror (`[0.1W..0.9W]`).

### 1.5 Paritas 4-Jalur, Perbaikan Geometri, & PRNG Terpusat (`B-12`, `B-13`, `B-14`, `B-15`, `B-18`, `B-20`)
- [x] Konsolidasikan `mulberry32` + `nextDeterministicSeed` ke `src/engine/procedural/shared/prng.ts`; hapus seluruh `Math.random()` di `useAppStore.ts` & `laceComposer.ts`.
- [x] Samakan Z-order `eyeletBorderRing` di `booleanSolver.ts` (`topEyeletRings` di Pass C paling atas) dengan `SemanticCompositor`.
- [x] Tambahkan `periodicX?: boolean` $C^1$ pada `openPolylineToSmoothBeziers` (`skeletonGen.ts`) dan hapus *dead code* `evaluateScallopEdgeY`.
- [x] Perbaiki `pt.y > tileHeight` dan hull wrap `shiftX ∈ [-tileWidth, 0, +tileWidth]` di `bridgeGen.ts`.
- [x] Naikkan sampling superformula di `botanicalGen.ts` ke `Math.max(64, Math.ceil(m * 12))`.
- [x] Aktifkan `fitTolerancePx` melalui reduksi adaptif RDP di `organicStroke.ts`.

### Verifikasi Fase 1
- [x] Unit test `src/engine/__tests__/groundNetTopology.test.ts` (6 tests passing).
- [x] Unit test `src/engine/__tests__/parityAndBake.test.ts` (6 tests passing).
- [x] Hygiene scan 0 hits (`@ts-ignore`, `@ts-expect-error`, `as any`, `<input type="range"`, `type="number"`, `Math.random(`, `console.log(`).
- [x] Lulus `npx tsc --noEmit`, `npm test` (**26 test files / 106 tests passed**), `npm run build` (`exit code 0`, 949ms).

#### Perbandingan Jumlah Anchor V6 (`orchid-lithograph`, `420×520`)
| Arsitektur | Baseline V6 | Sesudah V7 Fase 1 (`node + symbolDefs`) | Perubahan | Anggaran Target |
|---|---:|---:|---:|---:|
| `scalloped-trim` | 26,532 | **3,464** (`2,041 + 1,423`) | **-86.9%** | `< 4,500` (PASS) |
| `insertion-band` | 42,924 | **5,022** (`3,599 + 1,423`) | **-88.3%** | `< 5,500` (PASS) |
| `allover-2d` | 90,614 | **5,089** (`3,666 + 1,423`) | **-94.4%** | `< 6,000` (PASS) |

---

## FASE 2: WebGL2 PBR Shader Hardening & 3D Viewport Pro

- [x] **2.1** Perbaikan shader GLSL & uniform caching (`src/gpu/`):
  - Hapus un-premultiply `/ alpha` pada `alphaDilate.frag` & `heightSynthesize.frag`, serta set `UNPACK_PREMULTIPLY_ALPHA_WEBGL = false` di `pbrPipeline.ts` (`B-10`).
  - Cache seluruh `WebGLUniformLocation` saat kompilasi program shader di `pbrPipeline.ts` (zero lookup saat `runLive`).
  - Terapkan penampang benang parabolik `sqrt(max(0.0, 1.0 - (1.0 - d)^2))`, pilinan serat terarah mengikuti tangen gradien JFA (`±8%` pada `elevation > 0.4`), dan `max()` blending di `heightSynthesize.frag`.
  - Tambahkan `uHalfDrop` pada `jfaStep.frag`, `heightSynthesize.frag`, `alphaDilate.frag`, dan `normalAo.frag` untuk wrapping `wall-halfdrop` seamless.
  - Tambahkan `materialMode: 'sheer-lace' | 'opaque-brocade'` & `brocadeBaseColor` pada `PBRConfig` (plus migrasi aman di `persistence.ts`) dan modulasi `roughnessMap` (`0.78` matte vs `0.32` satin) di `channelBlit.frag` (bind `maskTex` pada `TEXTURE0` saat blit roughness).
- [x] **2.2** Perbaikan 3D Viewport (`src/viewport3d/` & `PBRSkirtInspector.tsx`):
  - Kunci `normalScale.set(1.0, 1.0)` di `SkirtViewport.tsx` agar `uNormalStrength` hanya diterapkan sekali di `normalAo.frag` (`B-08`).
  - Tambahkan atribut `uv1` (salinan `uv`) di semua geometri `skirtGenerator.ts`, bind `texHeight` sebagai `bumpMap` (`bumpScale: 0.022 * reliefScale`), dan perbaiki Two-Pass Sheer dengan `depthFunc: THREE.LessDepth` pada `laceSheerMat` (`B-09`).
  - Implementasikan model 3D **`Draped Fabric Panel`** (`draped-fabric`) dengan gelombang lipatan gravitasi 3 harmonik kosinus, UV 1:1 seragam, *dark lining* default (`#23212A`), kamera preset di `studioRig.ts`, serta mode **`Opaque Brocade`** + color picker `Cloth Base`.
  - Tambahkan tombol/opsi **`Roughness`** di header 3D & inspector, switcher **`Sheer | Brocade`** di header 3D, `wrapT = RepeatWrapping` untuk `full-skirt`, `draped-fabric`, dan `pattern-2d`, perbaikan kontras kain dasar rok default (`#484354` / `#6B5B63`), serta pita satin `roughness: 0.52, sheen: 0.65` (`B-16`).

### Verifikasi Fase 2
- [x] Unit test `src/gpu/__tests__/pbrPipelineV7.test.ts` (3 tests passing: uniform cache, GLSL straight-alpha/parabolic/tangent/half-drop/brocade, dan `migrateDocumentState` untuk `opaque-brocade`).
- [x] Unit test `src/viewport3d/__tests__/skirtGenerator.test.ts` (5 tests passing: `uv1` di 5 display mode, `draped-fabric` gravity folds/1:1 UV/dark lining, preset contrast `#484354` & `satinRoughness: 0.52`).
- [x] Seluruh test lama hijau (`v3Refactor.test.ts` 5/5, `tahapB.test.ts` 5/5, `v4ProFix.test.ts` 8/8, `v5DomainAndKnockout.test.ts` 5/5; `laceShui.test.ts` 7/7 lulus saat dijalankan terpisah setelah 1× kontensi CPU paralel 139ms vs <100ms).
- [x] Hygiene scan 0 hits (`HYGIENE_OK`), `npx tsc --noEmit` exit 0, `npm test` (27 test files / 112 tests total), `npm run build` exit 0 (1.56s).

---

## FASE 3: Artisan Geometry Primitives (`src/engine/procedural/artisan/`)

- [x] **3.1** `curvilinearHatch.ts` — Flow-aligned embroidery hatching (`fan-longitudinal`, `chevron-vein`, `contour-inset`), ter-clip ketat di dalam kontur inset (`cordonnetWidth * 0.45`) dengan penjaminan ujung segmen selalu strictly inside kontur.
- [x] **3.2** `calligraphicRibbon.ts` — Variable-width cordonnet & scrolls dengan tapering `sin^gamma`, pembengkakan kelengkungan (`curvatureSwell`), drift organik berfrekuensi rendah (`periodicNoise`), guard self-intersection sisi cekung, dukungan `closedLoop` winding berlawanan, dan reduksi Bezier adaptif kelengkungan.
- [x] **3.3** `organicBridges.ts` — Tangential S-curve Venetian brides berpinggang ramping (`0.72x`) dengan 1–3 picot tetesan tegak lurus normal kurva, serta `buildPeriodicC1Scallop` dengan kontinuitas posisi dan turunan pertama $C^1$ eksak across `x = 0 ↔ W`.
- [x] **3.4** `microAsymmetry.ts` — Perturbasi deterministik `jitterScalar`, `jitterPetalParams` (±6% panjang, ±5% lebar, ±3.5° sudut), dan `breakMirrorSymmetry` berbasis `organicImperfection` (`0..1`).
- [x] **3.5** `botanicalMotifs.ts` + `index.ts` — Pembangun motif 3-tier semantik (`buildLayeredBlossom`, `buildLotusCluster`, `buildBellflower`, `buildAcanthusLeaf`, `buildClothoidSprig`) dengan `knockoutBelow`, `curvilinearHatch`, `calligraphicRibbon`, dan lubang urat `hole`.

### Verifikasi Fase 3
- [x] Unit test `src/engine/__tests__/artisanPrimitives.test.ts` (10 tests passing: clipping ketat seluruh ujung & sampel interior arsiran di dalam kontur kelopak, tapering lebar ujung < tengah + curvature swell + `closedLoop` winding berlawanan, kontak tangensial & picot Venetian bride, kontinuitas $C^1$ periodik `|y(0)-y(W)| < 1e-5` & `|slope(0)-slope(W)| < 1e-3`, determinisme seed, zero `NaN`, dan 5 motif semantik).
- [x] Hygiene scan 0 hits (`HYGIENE_OK`).
- [x] Lulus `npx tsc --noEmit` exit 0, `npm test` (28 test files / 122 tests total; `artisanPrimitives.test.ts`, `laceShui.test.ts`, dan `v4ProFix.test.ts` lulus 25/25 berurutan tanpa kontensi CPU paralel), `npm run build` exit 0 (967ms).

---

## FASE 4: Full Dual-Domain Procedural Suite & V6 Upgrade

- [x] **4.1** 1D Procedural Engine v2 (`src/engine/procedural/trim1d/`): 5 arsitektur struktural berbeda (`Spoked Wheel Medallion`, `Scalloped Shell & Fond`, `Double-Rail Floral Vine`, `Venetian Scroll & Picot`, `Artisan Raschel Lotus`) menggunakan `groundNetGen.ts`, primitif `artisan/`, `buildPeriodicC1Scallop`, dan `Auto-Knockout`.
- [x] **4.2** 2D Procedural Engine (`src/engine/procedural/pattern2d/`): 4 preset seamless 4-arah `1024×1024` (`Chantilly Ogee Botanical`, `Guipure Overlapping Lotus` 3-wave depth, `Baroque Damask Brocade`, `Swiss Dot & Eyelet Tulle`) dengan `periodicNoise.ts` 4D torus, `torusPoisson.ts`, `groundNetGen.ts` (`halfDropPeriodic`), dan `SemanticCompositor` per-subLayer wrap.
- [x] **4.3** Unified Studio UI (`LaceShuiDrawer.tsx`) tersinkronisasi dengan `DocumentState.patternDomain` (`1D Trim (5)` | `2D Pattern (4)`), `Replace Canvas | Add as Layer`, `<FillSlider>` `Organic Imperfection (%)`, `Fond Mesh Scale`, `Knockout Gap`, toggle `Flow-Aligned Hatch` & `Openwork Holes`, serta `Bake to Editable Layers` dengan grup semantik `[Fond] / [Motif] / [Hole]` dan single-step Undo.
- [x] **4.4** V6 Botanical Studio (`B-11`): jalur `quality: 'preview'` (`maxEdge 360 <= 640px`, 3-tap bilateral & fast-skip) vs `quality: 'full'` (`<= 2048px`, separable bilateral + 4096-entry LUTs + `ExtractorScratchPool` + 5-tap binomial tensor kernel + inlined Lab/sRGB/bilinear loops), serta upgrade `imageToLace.ts` (`insertion-band` & `allover-2d`) ke 3-tier scale (`0.72`, `1.0`, `1.16`) + `buildClothoidSprig` instanced fillers + `generateOrganicBride`.
- [x] **4.5** Unit tests `v7PresetsAndBudget.test.ts` (determinisme, zero `NaN`, `C¹`, `< 150 ms`, `< 8,000` anchor untuk seluruh 5×1D + 4×2D, `< 6,000` anchor untuk 3×V6, proxy worker `< 60 ms`) & Live Playwright Hardening Audit (`1440×900` & `1280×720`, SwiftShader WebGL2, `0` console/page/WebGL errors, `0` `<input type="range">`).

### Perbaikan Visual QA Fase 4
- `venetianScroll.ts`: Memisahkan scroll kiri C, kanan C, dan tengah S ke 3 layer terpisah agar silangan tidak memicu lubang checkerboard `evenodd` dan tiap scroll melakukan `Auto-Knockout` bersih.
- `PBRSkirtInspector.tsx`: Mengubah baris tombol channel inspect 3D menjadi grid `3×2` agar tombol `Roughness` tidak terpotong di sisi kanan.
- `laceShuiEngine.ts` & `curvilinearHatch.ts`: Menurunkan default `stepsPerCurve` ke `7` untuk menjaga seluruh preset 1D/2D `< 8,000` anchor, sambil tetap mempertahankan split per-motif `L3a` untuk kompatibilitas `parityAndBake.test.ts`.

### Verifikasi Fase 4
- [x] Live Playwright QA (`1440×900` & `1280×720`, SwiftShader WebGL2): `0` console errors, `0` page errors, `0` WebGL errors, `0` `<input type="range">`, non-blank 2D (`1911 px`) & 3D (`1896 px`) canvases. Inspeksi visual lulus untuk seluruh 5 preset 1D + `Offset 50%`, 4 preset 2D + `Offset 50%` (4-corner seamless), zoom 300%, baked semantic groups `[Fond]/[Motif]/[Hole]`, V6 `B&W Engrave` + `Image-to-Lace` `allover-2d`, serta 3D `Draped Fabric` (`Sheer Lace` & `Opaque Brocade`) dan channel `Roughness`.
- [x] Screenshot dan skrip QA sementara dihapus seluruhnya.
- [x] Hygiene scan 0 hits (`HYGIENE_OK`).
- [x] Lulus `npx tsc --noEmit` exit 0, `npm test` (**29 test files / 126 tests**), `npm run build` exit 0.
