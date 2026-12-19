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

- [ ] **2.1** Perbaikan shader GLSL & uniform caching (`src/gpu/`): straight-alpha safety (`B-10`), uniform location cache, tangent-aligned micro-twist & parabolic thread profile, half-drop GPU wrapping (`uHalfDrop`), single source of truth `normalStrength` (`B-08`), `materialMode` (`sheer-lace` | `opaque-brocade`) & channel `Roughness`.
- [ ] **2.2** Perbaikan 3D Viewport (`src/viewport3d/`): `uv1` attribute, bind `texHeight` sebagai `bumpMap`, fix two-pass sheer `depthFunc: THREE.LessDepth` (`B-09`), `Opaque Brocade`, model baru `draped-fabric`, perbaikan kontras & `wrapT`, tombol `Roughness` & switcher `Sheer | Brocade` (`B-16`).

---

## FASE 3: Artisan Geometry Primitives (`src/engine/procedural/artisan/`)

- [ ] **3.1** `curvilinearHatch.ts` — Flow-aligned embroidery hatching (`fan-longitudinal`, `chevron-vein`, `contour-inset`).
- [ ] **3.2** `calligraphicRibbon.ts` — Variable-width cordonnet & scrolls dengan tapering kaligrafis.
- [ ] **3.3** `organicBridges.ts` — Tangential S-curve Venetian brides & periodic $C^1$ scallops.
- [ ] **3.4** `microAsymmetry.ts` — Controlled artisan perturbation deterministik.
- [ ] **3.5** `botanicalMotifs.ts` — Parametric 3-tier flora library (`buildLayeredBlossom`, `buildLotusCluster`, `buildBellflower`, `buildAcanthusLeaf`, `buildClothoidSprig`).

---

## FASE 4: Full Dual-Domain Procedural Suite & V6 Upgrade

- [ ] **4.1** 1D Procedural Engine v2 (`src/engine/procedural/trim1d/`): 5 arsitektur struktural berbeda.
- [ ] **4.2** 2D Procedural Engine (`src/engine/procedural/pattern2d/`): 4 preset seamless 4-arah.
- [ ] **4.3** Unified Studio UI (`LaceShuiDrawer.tsx`) tersinkronisasi dengan `patternDomain`.
- [ ] **4.4** V6 Botanical Studio: proxy preview `<= 640px` (`< 40 ms`), optimasi full-res `2048px` (`< 250 ms`), dan komposisi 3-skala (`B-11`).
- [ ] **4.5** Unit tests `artisanPrimitives.test.ts`, `v7PresetsAndBudget.test.ts`, & Live Playwright Hardening Audit.
