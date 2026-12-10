
# SPEC V3: 1:1 3D PIPELINE FIX, PRO STUDIO UI SYSTEM, & PRECISION MOTION

Dokumen ini adalah spesifikasi teknis mengikat untuk memperbaiki bug sinkronisasi 3D Preview pada mode rasio `1:1` serta merombak total antarmuka dan interaksi **Lace Atelier** agar setara dengan instrumen grafis profesional (Figma, Blender, Plasticity, Linear) tanpa estetika dashboard generik.

---

## 0. Aturan Eksekusi Otonom (Zero-Guesswork Protocol)

1. **Otonom Penuh:** DILARANG meminta konfirmasi, izin lanjutan, atau menawarkan pertanyaan pilihan apa pun.
2. **Ban List (Dilarang Keras Muncul di Codebase UI):**
   - Dilarang menggunakan `<input type="range">` HTML bawaan di komponen mana pun (harus diganti `<FillSlider />` atau `<ScrubInput />`).
   - Dilarang menggunakan palet slate/biru-ungu bawaan Tailwind (`bg-slate-*`, `bg-indigo-*`, `from-purple-*`, `to-indigo-*`, `bg-gradient-to-*`) untuk permukaan chrome/panel UI.
   - Dilarang menggunakan `backdrop-blur-*` pada panel utama yang menempel (*docked panels*) dan dilarang menggunakan `shadow-xl` / `shadow-2xl` / neon glow (`shadow-blue-*`, `shadow-purple-*`).
   - Dilarang menggunakan pola *card-in-card* (`rounded-xl border bg-... p-4`) di dalam Layer Panel maupun Right Inspector.
   - Dilarang menggunakan `@ts-ignore`, `@ts-expect-error`, atau `as any`.
3. **Version Control & Gate:** Commit atomik per bagian (`fix(3d): ...`, `feat(ui-primitives): ...`, `refactor(ui-chrome): ...`, `test(qa): ...`) hanya setelah `npx tsc --noEmit`, `npm test`, `npm run build`, dan Live Playwright QA lulus exit code 0.

---

## 1. FIX KRITIS: 3D Preview Tidak Update di Mode 1:1 (`1024×1024`)

### 1.1 Audit & Kontrak Alur Resize Dimensi Tile
Saat pengguna mengganti preset dimensi tile (misal `2:1 (1024×512)` → `1:1 (1024×1024)` atau `3:1 (1536×512)`), wajib terjadi rantai sinkronisasi berikut secara deterministik:

1. **`DocumentStore` (`src/engine/document/documentStore.ts`):**
   - Mutasi `setTileSize(width, height)` wajib menaikkan `geometryRevision` dan memancarkan event `document:changed` dengan flag `{ geometryDirty: true, tileSizeChanged: true }`.
   - Tidak boleh menunggu pengguna menggeser/menggambar node untuk memicu ulang rasterisasi PBR.
2. **`masterRasterizer.ts`:**
   - Ukuran offscreen canvas rasterizer wajib dihitung langsung dari rasio `tileWidth : tileHeight` yang diskalakan ke `pbr.previewResolution`:
     - Jika `tileWidth >= tileHeight`: `outW = previewResolution`, `outH = Math.max(64, Math.round(previewResolution * (tileHeight / tileWidth)))`.
     - Jika `tileHeight > tileWidth`: `outH = previewResolution`, `outW = Math.max(64, Math.round(previewResolution * (tileWidth / tileHeight)))`.
   - Pada mode `1:1` dengan `previewResolution = 512` → `outW = 512, outH = 512`; dengan `previewResolution = 1024` → `outW = 1024, outH = 1024`.
   - Cek `canvas.width !== outW || canvas.height !== outH`: jika berbeda, perbarui ukuran `maskCanvas` dan `colorCanvas`, lalu reset `ctx.setTransform(1, 0, 0, 1, 0, 0)` sebelum merender.
3. **`pbrPipeline.ts` (WebGL2 Re-Allocation Guard):**
   - Simpan state `allocatedWidth` dan `allocatedHeight`.
   - Sebelum menjalankan Pass 1, cek `if (outW !== allocatedWidth || outH !== allocatedHeight)`:
     1. Panggil `.deleteFramebuffer()` dan `.deleteTexture()` untuk seluruh ping-pong FBO dan tekstur output lama (zero VRAM leak).
     2. Alokasikan ulang seluruh FBO, tekstur `RGBA16F` (atau fallback `RGBA8`), dan 5 *transfer canvas* (`albedo`, `alpha`, `height`, `normal`, `ao`) pada dimensi `(outW, outH)` yang baru.
     3. Hitung ulang jumlah langkah JFA: `jfaSteps = Math.ceil(Math.log2(Math.max(outW, outH)))`.
     4. Perbarui uniform aspek `uTexelSize = [1 / outW, 1 / outH]` dan `uAspect = [outW / Math.max(outW, outH), outH / Math.max(outW, outH)]`.
     5. Set uniform `uWrapX = symmetry.mode !== 'none'` dan `uWrapY = symmetry.mode.startsWith('wall-')`.
     6. Naikkan counter `textureVersion` dan tandai `dimensionsChanged = true` pada payload hasil render.
4. **`SkirtViewport.tsx` & PiP 3D Preview (Three.js Texture Re-Binding):**
   - Di Three.js (WebGL2), mengubah dimensi `canvas` milik `THREE.CanvasTexture` yang sudah ada lalu hanya menyetel `needsUpdate = true` dapat menyebabkan gagal update/silent WebGL error.
   - **Wajib:** Setiap kali `dimensionsChanged === true` (atau `tex.image.width !== sourceCanvas.width || tex.image.height !== sourceCanvas.height`):
     1. Panggil `.dispose()` pada seluruh `THREE.CanvasTexture` lama (`map`, `alphaMap`, `normalMap`, `aoMap`).
     2. Buat instance `new THREE.CanvasTexture(sourceCanvas)` baru dengan `wrapS = THREE.RepeatWrapping`, `wrapT = isFullSkirt ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping`, `anisotropy = renderer.capabilities.getMaxAnisotropy()`, dan `colorSpace = THREE.SRGBColorSpace` (khusus `map`).
     3. Pasang ke material rok/trim dan set `material.needsUpdate = true`.
   - Pastikan baik **Viewport 3D Utama** (`Split` / `3D LookDev`) maupun **Floating PiP 3D** (`2D Design`) berlangganan (*subscribe*) pada event `pbr:updated` yang sama dan langsung memperbarui frame saat dimensi berubah.
5. **Mode Pemetaan 3D: `Hem Trim` vs `Full Skirt` (`skirtGenerator.ts`):**
   - Tambahkan properti `displayMode: 'hem-trim' | 'full-skirt'` di `ViewportState.skirtParams`.
   - Pada mode **`hem-trim`**: hitung tinggi fisik pita trim agar proporsional terhadap aspek rasio `tileHeight / tileWidth` (di-clamp aman `0.12 .. 0.45` tinggi rok) sehingga pola `1:1` tidak terlihat gepeng.
   - Pada mode **`full-skirt`**: tampilkan mesh overlay renda menutupi seluruh badan rok ($v \in [0, 1]$, offset normal `+0.002`) dengan `repeatV = repeatU * (skirtArcHeight / skirtCircumference) * (tileWidth / tileHeight)` agar pola `1:1` membungkus rok secara seragam tanpa distorsi.
   - Ketika pengguna memilih preset `Square 1:1`, tampilkan indikator atau biarkan pengguna beralih 1-klik antara `Hem Trim` dan `Full Skirt` langsung di header 3D Viewport.

---

## 2. Sistem Design Tokens (`src/ui/tokens.css`)

Buat file `src/ui/tokens.css` dan impor di `src/main.tsx`. Seluruh komponen UI wajib menggunakan token ini (tanpa warna *hardcoded* acak):

```css
:root {
  /* True Neutral Charcoal Surfaces (Zero Blue/Purple Tint) */
  --bg-well: #0E0E10;           /* Latar terdalam di belakang kanvas 2D & 3D */
  --bg-panel: #151518;          /* TopBar, LeftToolbar, LayerDrawer, RightInspector */
  --bg-elevated: #1C1C20;       /* Popover, Flyout, Modal, Floating Mini-Bar */
  --bg-control: #202025;        /* Input field, tombol sekunder, dropdown */
  --bg-control-hover: #28282E;  /* Hover kontrol */
  --bg-control-active: #303038; /* Active/pressed kontrol */

  /* Hairline Borders */
  --border-subtle: rgba(255, 255, 255, 0.06);
  --border-default: rgba(255, 255, 255, 0.10);
  --border-strong: rgba(255, 255, 255, 0.18);

  /* Typography */
  --text-primary: #E4E4E7;
  --text-secondary: #8E8E98;
  --text-muted: #5C5C66;
  --font-sans: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  --font-mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, monospace;

  /* Single Restrained Accent (Solid, No Gradients, No Glow) */
  --accent: #3B82F6;
  --accent-hover: #2563EB;
  --accent-subtle: rgba(59, 130, 246, 0.16);
  --accent-border: rgba(59, 130, 246, 0.45);

  /* Semantic Indicators (Khusus Kanvas & Status, Bukan Dekorasi Chrome) */
  --semantic-seam: #22D3EE;     /* Tile Seam Cyan */
  --semantic-sym: #E879F9;      /* Symmetry Axis Magenta */
  --semantic-hem: #F59E0B;      /* Skirt Hem Line Amber */
  --semantic-danger: #EF4444;   /* Subtract / Delete */
  --semantic-success: #10B981;  /* Auto-saved dot */

  /* Dimensions & Radius */
  --control-h: 26px;
  --radius-sm: 4px;
  --radius-md: 6px;
  --radius-lg: 8px;

  /* Motion Tokens */
  --ease-crisp: cubic-bezier(0.2, 0, 0, 1);
  --dur-micro: 90ms;
  --dur-spatial: 140ms;

  /* Strict Z-Index Scale */
  --z-canvas: 1;
  --z-rulers: 10;
  --z-floating: 20;   /* Mini-Bar & 3D PiP */
  --z-panels: 30;     /* Toolbar, LayerDrawer, Inspector, TopBar */
  --z-popover: 50;    /* Tool Flyouts, Dropdowns */
  --z-tooltip: 60;    /* Instant/Warmup Tooltips */
  --z-modal: 80;      /* ExportModal, CommandPalette */
}

```

**Aturan Tipografi & Scrollbar Global (`tokens.css`):**

* Ukuran font UI dasar: `12px` (`line-height: 16px`), label seksi: `11px` (`font-weight: 500`, `color: var(--text-secondary)`, **bukan** `uppercase` berjarak lebar).
* Seluruh angka (koordinat, input, ruler, status bar, FPS) wajib memakai `font-variant-numeric: tabular-nums`.
* Pasang *custom thin scrollbar* (`width: 6px`, thumb `rgba(255,255,255,0.12)`, hover `rgba(255,255,255,0.22)`, track `transparent`) agar panel tidak memunculkan scrollbar putih bawaan OS.

---

## 3. Komponen Input Presisi (`src/ui/primitives/`)

Buat 5 komponen primitif reusable yang digunakan di seluruh aplikasi:

### 3.1 `<ScrubInput />` (`src/ui/primitives/ScrubInput.tsx`)

Menggantikan seluruh `<input type="number">` mentah:

* **Layout:** Tinggi `26px`, background `var(--bg-control)`, border `1px solid transparent` (hover: `var(--border-default)`, focus: `var(--accent)`), radius `var(--radius-sm)`, padding `0 6px`. Kiri = label singkat (`X`, `Y`, `W`, `H`, `R`, warna `var(--text-muted)`), kanan = nilai `tabular-nums` + unit opsional (`px`, `°`).
* **Pointer FSM (Click vs Drag):**
* `pointerdown` pada area label (atau seluruh kotak saat tidak sedang mengetik) → panggil `setPointerCapture(pointerId)`, catat `startX` dan `startValue`.
* Jika `|clientX - startX| >= 3px`: masuk mode **Scrubbing**. Panggil `onScrubStart?.()` (yang memanggil `historyManager.beginTransaction(...)`).
* Selama `pointermove`: hitung `delta = (clientX - startX) * step * (e.shiftKey ? 0.1 : 1.0)`, clamp ke `[min, max]`, panggil `onChange(newValue)` secara live.
* Saat `pointerup`: jika dalam mode Scrubbing, panggil `onScrubEnd?.()` (`historyManager.commitTransaction(...)`). Jika `< 3px` (klik murni), fokuskan `<input>` dan seleksi seluruh teks (`select()`).
* Menekan `Escape` saat scrubbing atau mengetik → batalkan ke `startValue` dan panggil `onScrubCancel?.()` (`historyManager.abortTransaction()`).
* `Alt + Click` pada label → reset ke `defaultValue` dalam 1 transaksi Undo.


* **Expression Evaluator:** Saat mengetik langsung dan menekan `Enter`, dukung ekspresi aritmetika dasar aman (`+`, `-`, `*`, `/`, misal `1024/2` → `512`) tanpa `eval()`.

### 3.2 `<FillSlider />` (`src/ui/primitives/FillSlider.tsx`)

Menggantikan 100% `<input type="range">` di Inspector, PBR, Skirt, dan Lace-Shui:

* **Desain Ala Blender:** Kotak datar tinggi `26px`, background `var(--bg-control)`, di dalamnya terdapat bilah isi (*fill bar*) datar warna `rgba(255, 255, 255, 0.08)` (saat aktif/drag: `var(--accent-subtle)`) yang lebarnya proporsional `(value - min) / (max - min) * 100%`.
* Teks label berada di kiri (`11px`, `var(--text-secondary)`), angka nilai di kanan (`11px tabular-nums`, `var(--text-primary)`).
* **Interaksi:** Drag horizontal di mana saja pada kotak mengubah nilai secara mulus (`Shift` = presisi `0.1×`, `Alt + Click` = reset default); klik tanpa drag (`< 3px`) membuka input teks langsung di tempat (*inline edit*). Wajib terintegrasi `onScrubStart / onScrubEnd / onScrubCancel` dengan `HistoryManager` agar 1 tarikan = 1 langkah Undo.

### 3.3 `<SegmentedControl />` (`src/ui/primitives/SegmentedControl.tsx`)

Digunakan untuk Workspace Switcher (`2D Design | Split | 3D LookDev`), Handle Mode, Alignment, dan `Hem Trim | Full Skirt`:

* Container `var(--bg-well)` dengan border `1px solid var(--border-subtle)`, padding `2px`, radius `var(--radius-md)`.
* Memiliki satu elemen latar aktif (*sliding thumb*, warna `var(--bg-control-active)`) yang posisinya dihitung dari `offsetLeft` & `offsetWidth` tombol aktif dan berpindah dengan `transition: transform var(--dur-spatial) var(--ease-crisp), width var(--dur-spatial) var(--ease-crisp)`.

### 3.4 `<ProTooltip />` (`src/ui/primitives/ProTooltip.tsx`)

Digunakan di seluruh tombol toolbar dan ikon aksi:

* Menampilkan nama aksi + lencana shortcut keyboard (`<kbd>` monospaced `10px`, misal `Pen Tool` `[P]`).
* **Warmup Delay:** Hover pertama menunggu `350ms` agar tidak berisik saat kursor melintas cepat; jika pengguna langsung menggeser kursor ke tombol lain dalam jendela `500ms` setelah tooltip tertutup, tooltip berikutnya muncul instan (`0ms`).

### 3.5 `<CollapsibleSection />` (`src/ui/primitives/CollapsibleSection.tsx`)

Pengganti semua kartu bersarang di Inspector:

* Header datar tinggi `30px` dengan `border-top: 1px solid var(--border-subtle)`, ikon chevron kecil `12px` yang berotasi `0deg → 90deg` (`140ms var(--ease-crisp)`), dan label `11px font-medium text-[var(--text-secondary)]`.
* Body memakai transisi CSS `grid-template-rows: 0fr → 1fr` (`140ms var(--ease-crisp)`) dengan `overflow: hidden` agar buka-tutup halus tanpa *layout shift*.

---

## 4. Blueprint Refactor Per-Komponen (Zero Ambiguity)

1. **`TopBar` (`height: 40px`, `bg: var(--bg-panel)`, `border-bottom: 1px solid var(--border-subtle)`):**
* **Kiri:** Menu `File` (dropdown popover: New, Open `.laceproj`, Save `.laceproj`, Import SVG), nama proyek inline-editable (`max-w-[160px] truncate`), pemisah vertikal `1px`, tombol ikon `Undo` & `Redo` (disabled opacity `0.35`), titik hijau kecil `6px` (`--semantic-success`) untuk status *Saved* (tanpa teks panjang yang memenuhi bar).
* **Tengah:** `<SegmentedControl />` 3 opsi (`2D Design`, `Split`, `3D LookDev`), plus tombol `Lace-Shui` (ikon *Sparkles/Flower* `14px`, warna netral solid — bukan gradien neon).
* **Kanan:** Tombol pencarian/aksi `Ctrl+K` (pill tipis `var(--bg-control)`), dan tombol primer `Export` (`bg: var(--accent)`, tinggi `26px`, radius `var(--radius-sm)`, tanpa shadow/glow).


2. **`LeftToolbar` (`width: 44px`, `bg: var(--bg-panel)`, `border-right: 1px solid var(--border-subtle)`):**
* Tepat 8 slot ikon `32×32px` berpusat vertikal (`gap: 4px`), seluruh ikon Lucide `size={16} strokeWidth={1.5}`.
* Tombol aktif: `bg: var(--accent-subtle)`, `color: var(--accent)`, `border: 1px solid var(--accent-border)` (bukan kotak biru terang penuh yang menyilaukan).
* Slot dengan flyout (`Pen/Curvature`, `Shapes`, `Generators`) memiliki segitiga sudut kanan bawah `4px`. Klik-tahan atau klik saat sudah aktif membuka popover flyout ke kanan (`140ms var(--ease-crisp)`, `scale(0.97) → 1`).
* Tombol paling bawah (terpisah `mt-auto`): Toggle `Layer Drawer` (`L` / ikon Layers).


3. **`LayerDrawer` (`width: 216px`, docked di kanan `LeftToolbar`, collapsible):**
* Header tinggi `32px`: judul `Layers` + tombol `+ Path` dan `+ Group`.
* Setiap baris layer tinggi `28px`, flat (`border-bottom: 1px solid transparent`), hover `var(--bg-control)`, terpilih `var(--accent-subtle)`.
* Isi baris: tombol `BooleanOp` (`+`, `−`, `∩` warna merah lembut khusus `−`), ikon tipe node `13px`, nama layer (`truncate`), bar elevasi mini `24×3px`, ikon `Lock` & `Eye` (hanya tampil jelas saat hover atau aktif/hidden agar tidak berisik).


4. **`RightInspector` (`width: 260px`, `bg: var(--bg-panel)`, `border-left: 1px solid var(--border-subtle)`):**
* **Zero card-in-card.** Setiap grup dipisahkan oleh `<CollapsibleSection />` dengan hairline `1px`.
* **Mode `2D Design` / `Split`:**
* *0 terseleksi:* Seksi `Master Tile` (preset pills `2:1`, `3:1`, `1:1` + `<ScrubInput W / H>`), Seksi `Symmetry` (dropdown mode + `<FillSlider Ghost Opacity>` + toggle Axes), Seksi `Snapping` (toggle Snap, Grid, Smart Guides).
* *Path terseleksi:* Seksi `Transform` (grid 2-kolom `<ScrubInput X, Y, W, H, Rot>`), Seksi `Appearance` (Color swatch datar + `<ScrubInput Stroke>` + `<FillSlider Opacity>` + `<FillSlider Elevation>`), Seksi `Actions` (baris tombol datar: `Offset`, `Boolean`, `Flip H`, `Flip V`). Seksi `Advanced Stroke` (Cap, Join, Taper, Roundness) berada di accordion tertutup default.
* *Mode Node Edit (`A`) + Anchor terseleksi:* Seksi `Node` (4 tombol `<SegmentedControl>` Corner/Mirrored/Asymmetric/Smooth + `<ScrubInput X, Y>` + tombol `Heal Delete`).


* **Mode `3D LookDev`:**
* Seksi `Garment Mapping` (`<SegmentedControl>` `Hem Trim | Full Skirt` + preset kain 3 pill datar + `<FillSlider>` Pleat Count, Gather Depth, Repeat Count, Trim Overhang).
* Seksi `PBR Synthesis` (`<FillSlider>` Bevel Radius, Normal Strength, Weave Intensity, AO Strength, Edge Dilation + `<SegmentedControl>` `OpenGL | DirectX`).
* Seksi `Viewport & Lighting` (Camera presets `Front | Macro | Sheer` + Channel Inspector `PBR | Alpha | Normal | Height | AO`).




5. **`FloatingCanvasMiniBar` (Atas tengah kanvas 2D, `top: 10px`):**
* Satu baris pill tinggi `30px`, `bg: var(--bg-elevated)`, `border: 1px solid var(--border-default)`, radius `var(--radius-md)` (tanpa blur berat).
* Isi: Dropdown ringkas `Symmetry`, tombol toggle `Offset 50%`, tombol toggle `Hem Guide`, dan tombol `Zoom %` (klik = `Fit to View`).


6. **`Floating 3D PiP` (Khusus Mode `2D Design`, pojok kanan bawah `right: 12px, bottom: 12px`):**
* Ukuran `210×240px`, `bg: var(--bg-panel)`, `border: 1px solid var(--border-default)`, radius `var(--radius-lg)`.
* Header tipis `24px`: label `3D Preview`, tombol cepat `Hem | Full`, tombol `Minimize`, dan tombol `Expand to Split`.
* Wajib terhubung ke `pbr:updated` agar langsung berubah saat mode `1:1` atau motif diedit.


7. **`StatusBar` (`height: 24px`, `bg: var(--bg-panel)`, `border-top: 1px solid var(--border-subtle)`):**
* Kiri: Nama tool aktif + daftar hint shortcut dinamis (`11px`, tombol `<kbd>` kontras halus).
* Kanan: Koordinat kursor `X: 512.0  Y: 256.0` (`tabular-nums`), dimensi tile aktif (`1024×1024`), dan jumlah node.



---

## 5. Spesifikasi Motion & Micro-Interaction (Strict Motion Budget)

| Interaksi | Aturan Transisi |
| --- | --- |
| **Kanvas 2D/3D & Dragging** (Select, Pan, Zoom, Pen, Scrubbing angka, Resize split pane) | **`transition: none` (0ms wajib).** Dilarang ada transisi CSS apa pun pada posisi node, cursor HUD, atau lebar split-pane saat di-drag. |
| **Tombol, Baris Layer, Input Hover/Focus** | `transition: background-color 90ms ease-out, border-color 90ms ease-out, color 90ms ease-out`. Tombol klik memakai `active:scale-[0.98]` (`60ms`). |
| **Popover, Flyout, Modal, Lace-Shui Drawer** | Masuk/keluar `140ms var(--ease-crisp)` pada `opacity` (`0 → 1`) dan `transform` (`scale(0.97) translateY(-2px) → scale(1) translateY(0)`). Dilarang animasi *bounce*, *spring*, atau durasi `> 180ms`. |
| **Segmented Control Pill & Accordion** | `140ms var(--ease-crisp)` pada `transform`/`width` (pill) dan `grid-template-rows` (accordion). |
| **Reduced Motion** | `@media (prefers-reduced-motion: reduce)` mematikan seluruh durasi transisi ke `0.01ms`. |

---

## 6. Kriteria Selesai & Live Playwright QA Deterministik

Seluruh poin berikut wajib lulus **secara programatik dan visual**:

1. **Build & Unit Test:**
* `npx tsc --noEmit` (exit code 0).
* `npm test` (exit code 0), wajib mencakup unit test baru untuk:
* `pbrPipeline` resize `1024×512` → `1024×1024` (verifikasi dimensi transfer canvas, `jfaSteps`, dan disposal).
* `ScrubInput` expression evaluator (`1024/2`, `100+25`, invalid input fallback) & `HistoryManager` single-transaction coalescing saat scrubbing.


* `npm run build` (exit code 0).


2. **Playwright Automated Assertions (`1440×900` & `1280×720`):**
* **Zero Errors:** `consoleErrors.length === 0`, `pageErrors.length === 0`, `webglErrors.length === 0`.
* **Zero AI-Slop Range Inputs:** `document.querySelectorAll('input[type="range"]').length === 0` di seluruh mode (`2D Design`, `Split`, `3D LookDev`, `Lace-Shui Drawer`).
* **1:1 Mode 3D Update Proof (Pixel Diff):**
1. Pindah ke `Split` mode, ambil buffer piksel/dataURL canvas 3D pada rasio `2:1`.
2. Klik preset `1:1` (`1024×1024`), tunggu 250ms, ambil dataURL canvas 3D → **assert dataURL berbeda** (viewport 3D benar-benar ter-render ulang).
3. Gambar satu bentuk baru (atau klik `Roll Seed` di `Lace-Shui`), tunggu 250ms, ambil dataURL canvas 3D → **assert dataURL berubah lagi** (pipeline live 1:1 aktif).
4. Toggle `Full Skirt` ↔ `Hem Trim` → **assert canvas 3D berubah tanpa WebGL error**.


* **ScrubInput Undo Test:** Drag `<FillSlider>` atau `<ScrubInput>` sejauh `40px`, lalu tekan `Ctrl+Z` → nilai kembali tepat ke nilai awal dalam **1 langkah Undo**.
* **Visual Audit Screenshots:** Ambil dan inspeksi screenshot `qa-v3-2d.png`, `qa-v3-split-1to1.png`, `qa-v3-lookdev.png`, dan `qa-v3-laceshui.png` untuk memastikan tidak ada elemen terpotong, tumpang tindih, atau kontras rusak. Hapus file screenshot sementara sebelum commit akhir.
