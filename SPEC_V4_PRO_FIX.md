UI-nya sudah jauh lebih bersih dan rapi dibanding versi sebelumnya—palet *charcoal* netral dan kontrol *inspector*-nya sudah mulai terasa seperti software studio. Tapi dari keempat tangkapan layar yang kamu kirim, kelihatan jelas **5 masalah inti** yang bikin alur kerjanya masih mengganjal:

1. **Contextual Undo belum ada di Tool Aktif:** Saat ini `Ctrl+Z` langsung menembak `HistoryManager` dokumen, bukan stack lokal milik *Pen / Curvature Tool* yang sedang merangkai titik.
2. **Fitur Outline kurang jelas & tidak terpisah dari garis manual:** Di *Inspector* memang sudah ada `Stroke` dan tombol `Offset -10px`, tapi belum ada kontrol **Stroke Alignment (`Inside / Center / Outside`)**, **Double Outline (*Cordonnet*)**, ataupun preset cepat **`Outline Only` / `Gauze + Outline**`.


3. **Bug Z-Index / Stacking Context Popover:** Karena `LayerDrawer` berada setelah `LeftToolbar` di pohon DOM dengan `z-index` setara, flyout tool dari toolbar otomatis tertutup oleh sidebar layer.
4. **Procedural Generator (`Lace-Shui`) saat ini gagal secara struktur tekstil:** Di hasil sekarang, mesin hanya menggambar gelombang zigzag `VVV` kaku dengan tiga gumpalan bulat dan garis kumis kecil melayang di ruang kosong. Sementara pada renda asli seperti referensimu, keindahannya datang dari **3 tingkat kepadatan benang yang saling mengunci tanpa ruang kosong melayang**: (a) *top selvedge* rapi di atas, (b) **jaring *honeycomb/tulle* penuh** di seluruh celah latar, dan (c) **kelopak bunga/kipas bertingkat yang bagian dalamnya diisi arsiran benang semi-transparan (*directional hatching*) lalu dibingkai *cordonnet* tebal** sehingga tepi *scallop* bawah terbentuk alami mengikuti kontur luar kelopaknya.


5. **Temuan Tambahan dari Viewport 3D & Layout:**
* **Lace-Shui Drawer menutupi kanvas:** Saat dibuka, panel *Lace-Shui* menimpa ~25% sisi kiri *Master Tile*.


* **Header 3D Viewport terlalu penuh di Split Mode:** Dua baris pill bertumpuk di atas viewport 3D memakan ruang vertikal.


* **Preset 3D belum cocok untuk target *petticoat* bertingkat:** Saat ini 3D hanya menampilkan rok solid ungu yang pantulannya agak plastik. Untuk alur kerjamu yang menargetkan **petticoat crinoline bertingkat dengan renda putih tipis berkerut (*sheer gathered lace ruffle*)**, viewport 3D butuh preset geometri **Gathered Lace Ruffle / Tiered Petticoat** dengan pencahayaan studio terang (*soft daylight*) agar transparansi dan kerutan rendanya langsung terbaca nyata.





---

Simpan spesifikasi perbaikan berikut sebagai **`SPEC_V4_PRO_FIX.md`** di root proyek, lalu jalankan dengan prompt otonom di bawahnya.

```markdown
# SPEC V4: CONTEXTUAL UNDO, OUTLINE ENGINE, PORTAL POPOVERS, RASCHEL FLORAL LACE ENGINE, & SHEER PETTICOAT 3D PREVIEW

Dokumen ini adalah spesifikasi perbaikan presisi di atas `SPEC_V3_REFACTOR.md`. Seluruh perubahan wajib dikerjakan secara otonom penuh tanpa konfirmasi/pertanyaan pilihan.

---

## 0. Protokol Eksekusi Otonom
1. DILARANG meminta konfirmasi, izin lanjutan, atau menawarkan pertanyaan pilihan.
2. DILARANG menggunakan `@ts-ignore`, `as any`, atau `<input type="range">`.
3. Wajib commit atomik per bagian (`feat(v4-undo): ...`, `feat(v4-outline): ...`, `fix(v4-ui): ...`, `feat(v4-lace-gen): ...`, `feat(v4-3d): ...`) hanya setelah `npx tsc --noEmit`, `npm test`, `npm run build`, dan Live Playwright QA (`1440×900` & `1280×720`) lulus dengan 0 console/WebGL errors.

---

## 1. Contextual Tool-Level Undo / Redo (`src/engine/tools/toolFSM.ts` & `penTool.ts`)

### Masalah
Saat pengguna sedang merangkai titik di `Pen Tool`, `Curvature Tool`, atau operasi multi-step di `Shape Builder`, menekan `Ctrl+Z` langsung memanggil `HistoryManager.undo()` sehingga membatalkan objek sebelumnya di dokumen alih-alih membatalkan titik terakhir yang sedang dirangkai.

### Solusi Wajib
1. Perluas interface `BaseTool` di `src/engine/tools/toolFSM.ts`:
   ```typescript
   export interface BaseTool {
     // ...existing methods
     /** Mengembalikan true jika shortcut Undo dikonsumsi secara lokal oleh sesi drafting aktif */
     onUndo?: () => boolean;
     /** Mengembalikan true jika shortcut Redo dikonsumsi secara lokal oleh sesi drafting aktif */
     onRedo?: () => boolean;
     isDrafting?: () => boolean;
   }

```

2. Di `penTool.ts` dan `curvatureTool.ts`:
* Tambahkan local draft stack: `redoAnchors: BezierAnchor[] = []`.
* Saat pengguna menambah anchor baru, kosongkan `redoAnchors = []`.
* Saat `onUndo()` dipanggil ketika `draftAnchors.length > 0`:
* Pop anchor terakhir dari `draftAnchors` dan push ke `redoAnchors`.
* Jika `draftAnchors.length === 0`, batalkan sesi drafting dengan bersih (`resetDraft()`).
* Trigger redraw kanvas 2D dan kembalikan `true` (konsumsi event agar `HistoryManager` TIDAK tersentuh).


* Saat `onRedo()` dipanggil ketika `redoAnchors.length > 0`:
* Pop dari `redoAnchors`, kembalikan ke `draftAnchors`, redraw kanvas, dan kembalikan `true`.




3. Di global keyboard handler (`Ctrl/Cmd+Z` dan `Ctrl/Cmd+Shift+Z` / `Ctrl/Cmd+Y`):
* Cek `if (activeTool.onUndo?.()) return;` SEBELUM memanggil `historyManager.undo()`.
* Cek `if (activeTool.onRedo?.()) return;` SEBELUM memanggil `historyManager.redo()`.
* Perbarui `StatusBar` saat `activeTool.isDrafting?.()` aktif agar menampilkan hint: `Ctrl+Z: Undo Titik Terakhir | Enter/Esc: Selesai`.



---

## 2. Dedicated Outline / Cordonnet Properties (`schema.ts`, `viewport2d.ts`, `masterRasterizer.ts`, `RightInspector.tsx`)

Pengguna harus bisa membuat outline presisi (termasuk *double border* dan efek renda *gauze + outline*) langsung dari properti objek tanpa harus menggambar ulang jalur garis.

### 2.1 Ekstensi `NodeStyle` (`src/engine/document/schema.ts`)

Tambahkan properti berikut (dengan default kompatibel mundur di `migrateDocumentState`):

```typescript
export type StrokeAlign = 'center' | 'inside' | 'outside';
export type FillPattern = 'solid' | 'gauze-hatch' | 'fine-mesh';

// Tambahkan ke NodeStyle:
strokeAlign: StrokeAlign;          // Default: 'center'
doubleOutline: boolean;            // Default: false
doubleOutlineGap: number;          // Default: 6 (px Tile Space)
doubleOutlineWidth: number;        // Default: 2.5 (px Tile Space)
fillPattern: FillPattern;          // Default: 'solid'
fillHatchSpacing: number;          // Default: 5 (px, untuk 'gauze-hatch')
fillHatchAngleDeg: number;         // Default: 45
fillOpacity: number;               // Default: 1.0 (terpisah dari strokeOpacity)

```

### 2.2 Rendering & Rasterization

* **`strokeAlign` (`inside` / `outside` / `center`):**
* `center`: stroke standar di tengah path.
* `outside`: render stroke lewat clipping inverse atau *expanded offset contour* (`offsetPath(+strokeWidth/2)`) sehingga isi shape tidak pernah termakan oleh ketebalan outline.
* `inside`: clip ke interior path lalu gambar stroke lebar `2 * strokeWidth`.


* **`doubleOutline`:** Saat aktif, otomatis render outline kedua sejajar menggunakan `offsetPath(path, +(strokeWidth/2 + doubleOutlineGap))` dengan lebar `doubleOutlineWidth`.
* **`fillPattern: 'gauze-hatch'`:** Mengisi interior path tertutup dengan garis arsiran benang paralel halus (spasi `fillHatchSpacing`, sudut `fillHatchAngleDeg`, elevasi `0.45 * elevation`) di dalam *clip path* — langsung menciptakan tampilan kelopak renda semi-transparan dengan bingkai *cordonnet* tebal.

### 2.3 UI Inspector (`RightInspector.tsx`)

Di seksi **Appearance & Outline**, tambahkan:

1. **Quick Style Presets (4 tombol datar 1-klik):**
* `Solid` (`fill: solid 100%, stroke: off`)
* `Outline` (`fill: off, stroke: on 6px outside`)
* `Fill + Out` (`fill: solid, stroke: on`)
* `Lace Petal` (`fill: gauze-hatch 65%, stroke: on 5px outside, elevation: 0.95`)


2. **Kontrol Outline Lengkap:**
* `<SegmentedControl>` untuk `Align`: `In | Center | Out`
* Toggle `Double Outline` + `<ScrubInput Gap>` & `<ScrubInput Width>` (muncul saat aktif)
* Tombol 1-klik **`Expand Outline to Path`** (mengonversi stroke/outline objek terpilih menjadi `PathNode` vektor tertutup yang bisa diedit/di-Boolean langsung, tercatat sebagai 1 transaksi Undo).



---

## 3. Fix UI Layering, Drawer Overlap, & 3D Header Declutter

1. **Toolbar Flyout & Popover Portal (`LeftToolbar.tsx`, `ProTooltip.tsx`):**
* Seluruh flyout tool (`Pen/Curvature`, `Shapes`, `Generators`) dan dropdown popover WAJIB dirender menggunakan `ReactDOM.createPortal(..., document.body)` dengan koordinat dihitung dari `triggerRef.current.getBoundingClientRect()` dan `z-index: var(--z-popover)` (`50`).
* Dengan Portal, flyout dari `LeftToolbar` **tidak akan pernah** tertimpa oleh `LayerDrawer` maupun panel lain.


2. **Lace-Shui Drawer Non-Overlapping:**
* Saat `Lace-Shui Studio` dibuka, tampilkan sebagai **docked left panel** (`width: 260px`) yang menggantikan/menggeser layout flex secara rapi (bukan melayang menutupi *Master Tile*), lalu otomatis memicu `viewport2d.fitToViewport()` (atau menjaga *Master Tile* 100% terlihat).


3. **3D Viewport Single-Row Header:**
* Ringkas header atas `SkirtViewport.tsx` menjadi **1 baris tipis** (`height: 32px`, `bg: var(--bg-panel)` dengan hairline bawah):
* Kiri: Dropdown `Model` (`Ruffle Petticoat` | `Single Lace Strip` | `Skirt Hem` | `Full Skirt`), Dropdown `Camera` (`Front` | `Macro` | `Sheer Backlight`).
* Kanan: Dropdown/Mini-pills `Channel` (`PBR` | `Alpha` | `Normal` | `Height` | `AO` | `Wire`) + tombol toggle `Studio Light` (`Dark` | `Bright Daylight`).





---

## 4. TOTAL OVERHAUL: Realistic Textile Procedural Lace Engine (`src/engine/procedural/laceShui/`)

### Akar Masalah Versi Sebelumnya

Versi lama menghasilkan gelombang zigzag kaku (`VVV`) dengan 3 gumpalan bulat dan garis acak melayang di ruang kosong. Itu bukan struktur tekstil renda.

### Arsitektur Baru: Multi-Density Interlocking Floral Lace Grammar

Rombak total `laceShuiEngine.ts` dan sub-generatornya agar menghasilkan renda tekstil nyata (referensi: Raschel / Chantilly / Venise floral lace trim) dengan **4 hukum struktural wajib**:

1. **Hukum 1 — Zero Floating Islands (Konstruksi Terpadu Penuh):**
* Seluruh bidang antara **Top Selvedge** (`y = topY`, misal `8%` dari tinggi tile) sampai **Bottom Scallop Envelope** (`y = bottomEnvelope(x)`) WAJIB terisi penuh secara berkesinambungan oleh struktur motif + jaring pengikat (*honeycomb/bobbinet ground net*). Tidak boleh ada ruang kosong hitam melayang di antara motif dan pinggiran.


2. **Hukum 2 — Contour-Driven Compound Scallop (Bukan Sine Wave `VVV`):**
* Hapus total gelombang segitiga/sine wave kasar.
* Tepi bawah dibentuk oleh **deretan motif kipas bunga / lotus yang saling bertumpuk harmonis** sepanjang lebar *Master Tile* (misal 1 *Primary Lotus Fan* lebar + 1 *Secondary Floral Fan* di celah antar-lotus, atau 2–3 ulangan per tile).
* Garis tepi *scallop* bawah dihitung sebagai **amplop luar berlekuk (*multi-lobed outer arc*)** yang membungkus tepat ujung tiap kelopak kipas terluar, lengkap dengan **sub-scallop / picot halus** di sepanjang bibir luarnya.


3. **Hukum 3 — 3 Tingkat Kepadatan Benang (Kunci Realisme Renda):**
* **Tier 1 — Bold Satin Cordonnet (`elevation: 1.0`, `fillOpacity: 0`, `strokeWidth: 4–6px`):** Bingkai benang padat & timbul di tepi luar setiap kelopak lotus, daun kipas, tulang daun tengah (*midrib*), garis *top selvedge* (dengan tepi *sawtooth/picot* atas), dan bibir *scallop* bawah.
* **Tier 2 — Directional Veined Gauze Fill (`elevation: 0.45`, `fillPattern: 'gauze-hatch'`, `fillOpacity: 0.65`):** Interior setiap kelopak bunga dan daun TIDAK boleh diisi putih pekat datar (*solid blob*). Isi interior kelopak dengan **garis benang paralel/radial halus** yang mengikuti arah mekar kelopak, atau deretan lubang *openwork eyelets* simetris (seperti daun berlubang pada renda *broderie/raschel*).
* **Tier 3 — Continuous Honeycomb / Organic Mesh Ground (`elevation: 0.25`, `strokeWidth: 2–3px`):** Seluruh area negatif antara *Top Selvedge*, kelopak-kelopak bunga, dan *Bottom Scallop* diisi penuh oleh **jaring heksagonal / bulat organik (*honeycomb bobbinet net*)** yang di-*clip* presisi terhadap amplop luar renda (dan di-*subtract* pada interior kelopak padat agar bersih).


4. **Hukum 4 — 5 Archetype Presets yang Benar-Benar Berbeda & Berkualitas Tekstil:**
* `Raschel Floral Lotus` (**Default baru — terinspirasi referensi renda lotus/kipas**): Top sawtooth selvedge + lotus fan 5-kelopak berarsir (*gauze-hatch*) + kipas daun berlubang (*openwork eyelets*) + jaring *honeycomb* penuh + bibir *multi-lobed scallop*.
* `Chantilly Sheer Blossom`: Jaring *tulle* heksagonal ekstra halus + bunga mawar berlapis semi-transparan + *eyelash/picot* tepi bawah yang lembut.
* `Venise Guipure Relief`: Bordir kelopak tebal bertingkat (*elevation 1.0*) + batang penghubung *guipure bars* rapat dengan *picot* + jaring minimal di celah sempit (tanpa ruang kosong melayang).
* `Gothic Rose & Tracery`: Busur runcing bertingkat saling silang (*lancet tracery*) + *rose medallion* simetris dengan *openwork cutouts* + jaring pengisi latar.
* `Broderie Anglaise Eyelet`: Pita tepi *scallop* rapi dengan deretan bunga lubang *eyelet* berbingkai tebal (*cordonnet*) dan bordir daun simetris.


5. **Default Starter Motif Saat Buka Aplikasi:**
* Ganti motif awal default aplikasi menjadi hasil `Raschel Floral Lotus` (resolusi tile `1024×512` atau `1024×1024` sesuai proporsi), sehingga saat pertama kali dibuka pengguna langsung melihat contoh renda tekstil profesional di 2D maupun 3D.



---

## 5. 3D Viewport: Tiered Sheer Lace Petticoat & Ruffle Strip Mode (`skirtGenerator.ts` & `studioRig.ts`)

Tambahkan dukungan pratinjau 3D yang langsung mencerminkan hasil nyata untuk rok crinoline / petticoat renda putih berkerut:

1. **Dua Geometri 3D Baru di `skirtGenerator.ts`:**
* **`Tiered Lace Petticoat` (Preset Default Baru atau 1-klik di dropdown Model):**
* Membangun siluet *cage crinoline / hoop petticoat* 3–4 tingkat melebar ke bawah (dengan pita vertikal penahan halus dan *hoop band* putih tipis di tiap tingkat).
* Pada setiap tingkat, gantungkan **strip ruffle renda berkerut rapat (*high-frequency soft gathering*)** di mana persamaan radius menggunakan harmonik ganda yang natural ($n \in [24, 48]$ kerutan halus) dengan `repeatU` tinggi (`12–20×`) mengelilingi lingkaran.


* **`Single Gathered Ruffle Strip`:**
* Satu strip renda lebar berkerut gantung (*macro inspection*) yang sangat ideal untuk mengecek detail benang *gauze*, lubang *honeycomb*, dan tepi *scallop* secara dekat tanpa tertutup rok solid.




2. **Sheer Translucent Fabric Shader & Bright Studio Option (`studioRig.ts`):**
* Gunakan `THREE.MeshPhysicalMaterial` dengan `transparent: true`, `alphaTest: 0.04` (mempertahankan *semi-sheer alpha* dari `gauze-hatch` & `tulle` agar tidak terpotong keras jadi biner!), `side: THREE.DoubleSide`, `depthWrite: false` (atau two-pass *alphaTest* untuk benang padat + *transparent blend* untuk jaring tipis agar bebas artefak sorting!), `roughness: 0.72`, `sheen: 0.85`, `sheenRoughness: 0.55`, `transmission: 0.0` (gunakan alpha asli agar ringan & tajam).
* Tambahkan opsi **`Bright Studio`** (latar abu-abu lembut `#D8DBE0` dengan pencahayaan *softbox* putih hangat) di samping **`Dark Studio`** (`#111216`) agar renda putih terlihat autentik seperti foto studio produk asli (serta kurangi *specular* plastik pada kain rok ungu di mode `Skirt Hem` dengan menaikkan `roughness` ke `0.55` + `sheen: 0.6`).



---

## 6. Kriteria Selesai & Live Playwright QA

1. `npx tsc --noEmit`, `npm test`, dan `npm run build` lulus exit code 0.
2. Unit test baru lulus untuk:
* `penTool.onUndo()` / `onRedo()` (membatalkan titik draft tanpa mengubah `HistoryManager.undoStack.length`).
* `strokeAlign` (`inside/center/outside`), `doubleOutline`, dan `expandOutlineToPath`.
* `Raschel Floral Lotus` procedural generator (verifikasi 0 *floating disconnected bounding boxes*, determinisme seed, dan waktu generasi `< 120ms`).


3. Live Playwright QA (`1440×900` & `1280×720`):
* **Test Contextual Undo:** Buat 1 kotak (committed), masuk `Pen Tool`, klik 3 titik draft, tekan `Ctrl+Z` → verifikasi titik ke-3 hilang tapi kotak pertama masih utuh.
* **Test Flyout Z-Index:** Buka `LayerDrawer`, klik tool dengan flyout di `LeftToolbar` → verifikasi *bounding box* popover flyout tidak terpotong dan `elementFromPoint` di tengah flyout mengenai tombol flyout (bukan `LayerDrawer`).
* **Test Visual Procedural & 3D Petticoat:** Ambil screenshot `qa-v4-raschel-2d.png`, `qa-v4-petticoat-3d.png`, dan `qa-v4-outline-inspector.png`, inspeksi secara visual bahwa renda prosedural penuh dengan kelopak berarsir + jaring *honeycomb* + *scallop* menyatu, dan 3D petticoat merender renda *sheer* berkerut dengan bersih. Hapus screenshot sementara sebelum commit akhir.



```

---
