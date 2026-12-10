Simpan spesifikasi berikut sebagai `SPEC_V2_OVERHAUL.md` di root proyek, lalu jalankan menggunakan prompt eksekusi otonom di bagian akhir.

```markdown
# SPEC V2 OVERHAUL: LACE ATELIER — PRO DRAFTING, WORKSPACE UX, & LACE-SHUI PROCEDURAL ENGINE

Dokumen ini adalah ekstensi spesifikasi resmi di atas `spesifikasi.md` (v1.0). Fokus utamanya adalah merombak kenyamanan interaksi 2D setara Figma/Illustrator, menyederhanakan arsitektur UI menjadi berbasis *Workspace Modes* & *Context-Sensitive Inspector*, menjadikan *Master Tile* natural secara toroidal, serta membangun **Lace-Shui Procedural Grammar Engine** (terinspirasi arsitektur deterministik `LingDong-/shan-shui-inf`).

---

## 0. Protokol Eksekusi Orchestrator (Wajib Dipatuhi)

1. **Otonom Penuh (Zero Confirmation & Zero Choice Prompts):**
   - DILARANG meminta konfirmasi, izin lanjutan, atau menanyakan pilihan opsi apa pun kepada pengguna.
   - Ambil keputusan teknis paling deterministik, stabil, dan sesuai standar industri dalam koridor dokumen ini, lalu eksekusi langsung.
2. **Kompatibilitas Mundur & Migrasi State:**
   - Dilarang merusak kontrak inti `HistoryManager` (Immer patches + transaction coalescing), `WebGL2 PBR Pipeline`, `3D Skirt Viewport`, maupun `Export Engine` dari v1.0.
   - Jika menambah field pada `DocumentState` (misal `guides`, `proceduralLaceNodes`, atau `widthProfile`), pertahankan kompatibilitas dengan data IndexedDB lama melalui fungsi migrasi otomatis `migrateDocumentState(raw)` agar pengguna tidak pernah mengalami crash saat reload.
3. **Version Control (Git) Disiplin:**
   - Lakukan commit atomik per sub-modul/tahap setelah seluruh test dan build lulus (format: `feat(v2-a): ...`, `feat(v2-b): ...`, `feat(v2-c): ...`, `fix(qa): ...`).
   - Dilarang commit saat build/test gagal; dilarang `git reset --hard` atau `git push --force`.
4. **Phase Gating Ketat & Live Browser QA:**
   - Eksekusi wajib berurutan: **Tahap A → Tahap B → Tahap C**.
   - DILARANG berpindah ke tahap berikutnya sebelum tahap saat ini lulus:
     1. `npx tsc --noEmit` (exit code 0, zero `@ts-ignore`, zero `as any`).
     2. `npm test` (unit test nyata untuk seluruh algoritma baru, exit code 0).
     3. `npm run build` (exit code 0).
     4. **Live Browser QA via Playwright** (0 console errors, 0 page errors, inspeksi visual screenshot pada `1440×900` dan `1280×720`).
   - Setelah satu tahap lulus 100% dan di-commit bersih, langsung lanjutkan otomatis ke tahap berikutnya.
5. **Circuit Breaker (Anti Infinite Loop):**
   - Jika mengalami error yang sama sebanyak **3 kali berturut-turut**, hentikan pendekatan itu, evaluasi akar masalah, dan langsung jalankan 1 pendekatan alternatif yang patuh spesifikasi tanpa menanyakan pilihan.

---

## 1. TAHAP A: 2D Precision Drafting & Passive Assistance Engine

**Tujuan:** Membuat operasi menggambar, membuat garis lurus, melengkungkan kurva, memotong/menggabungkan bentuk, dan mengatur ketebalan sulur terasa presisi dan ringan hanya dengan mouse.

### A.1 Alat Bantu Pasif (Selalu Aktif di Latar Belakang)

Buat modul `src/engine/interaction/constraints.ts` dan `src/engine/interaction/smartGuides.ts`:

1. **Universal Directional & Angle Lock (`Shift`):**
   - Berlaku seragam pada: `Line Tool`, `Pen Tool` (antar-anchor & tarikan handle), `Select Tool` (pergeseran objek pada sumbu $0^\circ, 45^\circ, 90^\circ$), `Transform Gizmo` (rotasi kelipatan $15^\circ$, skala kunci aspek rasio), dan `Primitive Shapes` (lingkaran/persegi sempurna).
   - Formula proyeksi wajib:
     $$\theta = \text{atan2}(y - y_0, x - x_0), \quad \theta_s = \text{round}\!\left(\frac{\theta}{\Delta\theta}\right)\Delta\theta, \quad r = (x - x_0)\cos\theta_s + (y - y_0)\sin\theta_s$$
     $$p_{\text{locked}} = (x_0 + r\cos\theta_s,\; y_0 + r\sin\theta_s)$$
     dengan $\Delta\theta = \pi/4$ ($45^\circ$) untuk garis/drag dan $\Delta\theta = \pi/12$ ($15^\circ$) untuk rotasi.
2. **Phantom Mirror Cursors (`viewport2d.ts`):**
   - Selama kursor berada di atas kanvas 2D dan `symmetry.mode !== 'none'`, render kursor bayangan kecil (*crosshair/dot* ber-opacity `0.55`, warna Magenta `#E879F9`) pada seluruh posisi hasil proyeksi matriks simetri $M_k(p_{\text{cursor}})$ secara *real-time* sebelum pengguna mengklik.
3. **Smart Guides & Geometric Inference (`smartGuides.ts`):**
   - Threshold snap dalam Screen Space: `8px` ($r_{\text{world}} = 8 / \text{zoom}$).
   - Target snap prioritas (dari tertinggi ke terendah):
     1. Titik *anchor* path lain & titik awal path aktif (untuk *close path* dengan ikon lingkaran kecil).
     2. Sumbu simetri ($x = W/2$, $y = H/2$) dan batas *Master Tile* ($x = 0, W$; $y = 0, H$).
     3. *User Draggable Guides* (dari penggaris).
     4. Perataan horizontal/vertikal (*alignment inference*) terhadap bounding box (kiri, tengah, kanan, atas, tengah, bawah) dan *anchor* objek lain di *SpatialIndex* (`rbush`).
     5. Arah **tangen** dan **tegak lurus ($90^\circ$)** terhadap segmen terakhir yang baru digambar.
   - Tampilkan garis panduan tipis penuh (`1px` screen space, warna `#22D3EE` untuk Tile/Guide, `#E879F9` untuk Symmetry/Inference) dan tanda `×` kecil di titik *snap*.
   - Menahan tombol `Ctrl` (atau `Meta`) sementara menonaktifkan snapping (*snap bypass*) untuk penempatan bebas mikro.
4. **Symmetry Tangent Lock:**
   - Ketika sebuah *anchor* berada dalam toleransi `< 1px` dari sumbu simetri vertikal ($x = W/2$ atau $x = 0, W$), menarik *handle* dekat sudut $0^\circ$ atau $180^\circ$ ($\pm 10^\circ$) otomatis men-snap *handle* tegak lurus terhadap sumbu ($h_y = 0$) dengan indikator badge kecil `⊥` agar sambungan cermin selalu $G^1$ mulus tanpa patahan (*cusp kink*).
5. **Cursor Telemetry HUD (`viewport2d.ts`):**
   - Render *floating pill* mungil (`11px monospace`, latar gelap semi-transparan `rgba(15,17,23,0.85)`, offset `+16px, +18px` dari kursor) selama *active drag/draw*:
     - Line / Pen: `L: 142.5px · 45.0°`
     - Drag / Move: `ΔX: +32.0 · ΔY: 0.0`
     - Resize / Primitive: `W: 120.0 × H: 120.0`
     - Rotate: `∠ 30.0°`
6. **On-Canvas Transform Gizmo & Universal Modifier Chords:**
   - Saat 1 atau lebih node terseleksi di `Select Tool (V)`, render kotak seleksi dengan 8 *resize handle* di sudut/tengah sisi + zona rotasi di luar 4 sudut (kursor berubah jadi panah lengkung).
   - `Shift + Scale` = kunci rasio; `Alt + Scale` = skala dari titik pusat.
   - `Alt + Drag` pada objek terseleksi = duplikasi cepat (*clone & drag*) dalam 1 transaksi Undo.
   - `Space + Drag` = pan sementara di semua tool tanpa membatalkan *tool* atau kurva yang sedang digambar.
   - `Esc` = selesaikan path terbuka (di Pen/Curvature) atau batalkan seleksi (di Select).
7. **Rulers & Draggable Guides (`src/ui/CanvasRulers.tsx`):**
   - Penggaris 20px di tepi atas dan kiri viewport 2D yang tersinkronisasi dengan koordinat *Tile Space* dan zoom kamera.
   - Menarik mouse dari penggaris ke dalam kanvas menciptakan garis bantu (*guide*) horizontal/vertikal yang masuk `DocumentState.guides` (bisa digeser, dihapus dengan menarik kembali ke penggaris, dan di-Undo).

### A.2 Alat Aktif Inti (Revisi & Penambahan)

1. **Dedicated Primitive Tools (`src/engine/tools/primitiveTool.ts`):**
   - `Line (L)`: Drag dari titik A ke B (dengan `Shift` 45° lock) langsung membentuk `PathNode` 2-anchor lurus.
   - `Ellipse (O)`: Drag membuat elips 4-anchor Bezier ($\kappa = 0.5522847498$); `Shift` = lingkaran sempurna; `Alt` = dari tengah.
   - `Rectangle (R)`: Drag membuat persegi 4-anchor; mendukung slider/handle *corner radius*.
   - `Petal / Teardrop (S)`: Drag membuat kelopak renda simetris 4-anchor (pangkal lancip, ujung membulat/runcing) yang langsung siap jadi kelopak bunga atau *eyelet*.
2. **Pen Tool Sempurna (`src/engine/tools/penTool.ts`):**
   - Klik lepas = *corner anchor* (garis lurus mulus); klik-drag = *mirrored smooth anchor*.
   - **Rubber-Band Preview:** Selalu tampilkan proyeksi segmen kurva berikutnya secara *live* mengikuti kursor (termasuk efek `Shift` angle lock) sebelum tombol mouse diklik.
   - **Retract Outgoing Handle:** Mengklik 1 kali pada *anchor* terakhir yang baru dibuat langsung me-reset `handleOut = { x: 0, y: 0 }` dan mengubah mode node ke `'asymmetric'` / `'corner'` sehingga segmen berikutnya keluar sebagai garis lurus tajam (standar Adobe Illustrator).
   - `Alt` saat sedang drag handle = patahkan *outgoing handle* secara independen (`mode: 'corner'`).
   - `Space` saat sedang drag = geser posisi *anchor* yang sedang dibuat.
3. **Shape Builder Tool (`M` — `src/engine/tools/shapeBuilderTool.ts`):**
   - Bekerja pada objek-objek terseleksi (atau seluruh path yang saling beririsan jika belum ada seleksi).
   - Memecah wilayah irisan menggunakan `booleanSolver.ts` (*planar face decomposition* berbasis Clipper2).
   - Saat kursor *hover*, sorot (*highlight*) wilayah tertutup di bawah kursor dengan *hatching* halus.
   - **Drag biasa** melewati 2+ wilayah $\rightarrow$ gabung (*Union*) menjadi satu `PathNode`.
   - **`Alt + Drag` / `Alt + Click`** pada wilayah tertutup $\rightarrow$ hapus/lubangi wilayah tersebut (*Subtract* / *Punch Hole*) secara presisi. Seluruh aksi tercatat sebagai 1 transaksi Undo.
4. **Offset Path Action (`src/engine/geometry/offsetPath.ts`):**
   - Menggunakan Clipper2 `InflatePaths` (join type: `Round` / `Miter`) untuk membuat jalur paralel di luar (`+d`) atau di dalam (`-d`) dari `PathNode` atau `ScallopNode` terseleksi, menghasilkan *double-border* atau lis bordir *cordonnet* dalam 1 klik.
5. **Variable Stroke Width / Taper Tool (`W` — `src/engine/tools/widthTool.ts`):**
   - Tambahkan field opsional `widthProfile?: Array<{ t: number; width: number }>` pada `PathNode` (t $\in [0, 1]$ sepanjang panjang busur).
   - Saat `widthProfile` aktif, renderer 2D dan rasterizer PBR mengekspansi *spine* kurva menjadi poligon tertutup dengan ketebalan terinterpolasi mulus (menggunakan *smoothstep / cubic Hermite* antar titik profil) + opsi **Preset Taper** (*Uniform, Leaf Taper, Tear Drop, Ribbon*).
   - Pengguna dapat mengklik titik mana pun pada kurva dengan Width Tool (`W`) dan menarik tegak lurus untuk menebalkan/menipiskan segmen sulur secara visual langsung di kanvas.

### Definition of Done — Tahap A
- [ ] `npx tsc --noEmit`, `npm test`, dan `npm run build` lulus (exit code 0).
- [ ] Unit test lulus untuk: `constraints.ts` (Shift lock $45^\circ/15^\circ$, Symmetry Tangent Lock), `smartGuides.ts`, `offsetPath.ts`, `widthProfile` expansion, dan `shapeBuilderTool` planar decomposition.
- [ ] Live Playwright QA: Verifikasi membuat garis lurus horizontal/vertikal dengan `Line` + `Shift`, menggambar lengkungan lalu *retract handle* di `Pen Tool`, menarik *guide* dari ruler, dan *Phantom Mirror Cursors* tampil di kuadran cermin.

---

## 2. TAHAP B: UI Workspace Overhaul & Toroidal Master Tile UX

**Tujuan:** Menghilangkan kepadatan visual (*control dumping*), membuat hierarki antarmuka yang tenang dan jelas seperti Figma/Blender, serta menjadikan interaksi Master Tile terasa mulus tanpa "tembok batas".

### B.1 Arsitektur 3 Workspace Modes (`ViewportState.workspaceMode`)

Tambahkan *Segmented Switcher* yang jelas di tengah Top Bar:

1. **`2D Design` (Default Saat Pertama Buka):**
   - Kanvas 2D mengambil seluruh ruang tengah yang lapang.
   - Rok 3D tampil sebagai **Floating PiP Mini-Preview** (`220×260px`) di pojok kanan bawah kanvas 2D (dapat di-drag, di-minimize menjadi tombol pill kecil, atau diklik ikon *expand* untuk pindah ke `Split` / `3D LookDev`).
   - Slider PBR (*Bevel, Weave, Normal, AO*) dan kontrol kain rok **tidak ditampilkan** di Inspector kanan pada mode ini agar fokus 100% pada desain pola 2D.
2. **`Split`:**
   - Split-pane *resizable* (default `60%` 2D Kiri / `40%` 3D Kanan) dengan *min-width guard* agar tidak ada panel yang terpotong/gepeng.
   - Panel Layer Kiri dan Inspector Kanan memiliki tombol *collapse* (`[ ]` / `Tab` untuk *focus mode*) agar kanvas tetap lega pada layar `1280×720`.
3. **`3D LookDev`:**
   - Fokus penuh pada 3D Skirt Viewport (kiri-tengah), sedangkan Inspector Kanan secara eksklusif menampilkan: **Fabric & Skirt Presets**, **Skirt Geometry Sliders** (*Pleat Count, Gather Depth, Repeat Count, Trim Overhang*), **Lighting & Camera Presets**, **Channel Inspector** (*Final PBR, Alpha, Normal, Height, AO*), dan **PBR Synthesis Sliders** (*Bevel, Weave, Normal Strength, AO, Dilation*).

### B.2 Pembersihan Hierarki Panel (Strict Progressive Disclosure)

1. **Top Bar Ramping (`44px`):**
   - Kiri: Logo/Nama Proyek (editable), Menu `File` (New, Open `.laceproj`, Save `.laceproj`, Import SVG), tombol `Undo / Redo` + indikator status *Auto-Saved*.
   - Tengah: Workspace Mode Switcher (`2D Design` | `Split` | `3D LookDev`) + tombol aksen **Lace-Shui Generator** (ditambahkan di Tahap C).
   - Kanan: Tombol `Command Palette (Ctrl+K)` dan tombol primer `Export`.
2. **Slim Left Toolbar (`48px`, Maksimal 8 Slot Utama + Flyout):**
   - `V` Select & Transform
   - `A` Direct Node & Segment Edit
   - `P` Pen / Curvature *(flyout: Classic Pen `P`, Curvature `C`)*
   - `L` Shapes *(flyout: Line `L`, Ellipse `O`, Rect `R`, Petal `S`)*
   - `B` Stabilized Brush
   - `M` Shape Builder (Union / Alt-Punch)
   - `W` Stroke Width / Taper
   - `G` Lace Generators *(flyout: Scallop Arch, Tulle Netting, Path Stamp/Picot)*
   - Setiap tombol wajib menampilkan tooltip dengan nama lengkap + shortcut keyboard dan indikator aktif yang tegas.
3. **Collapsible Docked Left Layer Drawer (`220px`, Toggleable):**
   - Dipisahkan dari Inspector kanan (berada tepat di sebelah kanan Toolbar Kiri, seperti Figma).
   - Menampilkan pohon *Layer* yang bersih: *Visibility eye*, *Lock*, *Boolean Op badge* (`+`, `−`, `∩`) yang bisa diklik langsung untuk siklus mode, nama layer, dan bar kecil indikator *Elevation*.
4. **Strict Context-Sensitive Right Inspector (`264px`):**
   - **Aturan Keras:** Di mode `2D Design`, tampilkan **maksimal 8–10 kontrol aktif** yang relevan dengan kondisi seleksi saat ini (pengaturan lanjutan dimasukkan dalam *collapsible accordion* yang tertutup secara default):
     - **0 objek terseleksi:** Pengaturan *Master Tile* (Preset rasio `Trim 2:1`, `Wide 3:1`, `Square 1:1`, ukuran W×H), *Symmetry Mode*, *Ghost Opacity*, *Snap & Grid toggle*.
     - **1+ Path terseleksi:** *Quick Transform* (`X, Y, W, H, Rot`), *Fill & Stroke* + *Taper Preset*, *PBR Elevation* (1 slider ringkas), *Boolean Op*, dan tombol *Quick Actions* (`Offset Path`, `Flatten Boolean`, `Flip H/V`).
     - **Anchor terseleksi (mode `A`):** 4 tombol ikon *Handle Mode* (`Corner`, `Mirrored`, `Asymmetric`, `Auto-Smooth`), tombol `Heal Delete`, dan koordinat `X, Y`.
     - **Procedural Node terseleksi:** Parameter spesifik node tersebut + tombol `Bake to Editable Paths`.
5. **Floating Canvas Mini-Bar (Di Bawah Top Bar Kanvas 2D):**
   - Pill melayang ringkas di bagian atas tengah kanvas 2D berisi 4 tombol cepat yang paling sering dipakai saat mendesain *seamless pattern*:
     - Dropdown cepat **Symmetry Mode**
     - Tombol toggle **Seam Check: Offset 50%**
     - Tombol toggle **Hem Line Guide**
     - Kontrol **Zoom (`100%` / Fit `Ctrl+0`)**

### B.3 Perombakan UX Master Tile (Toroidal & Jelas Secara Visual)

1. **Toroidal Hit-Testing & Cross-Boundary Drawing:**
   - Pada `viewport2d.ts` dan `toolFSM.ts`, mengklik objek di sel *ghost* mana pun memetakan koordinat klik secara modulo ke *Tile Space* (dan mempertimbangkan cermin simetri) sehingga pengguna bisa memilih, menarik, atau memodifikasi objek di mana saja di kanvas tanpa terhalang "tembok" batas Master Tile.
   - Saat menggambar kurva dari dalam Master Tile melewati tepi kanan ($x > W$) atau kiri ($x < 0$), kurva tetap dilanjutkan secara kontinu tanpa terputus atau melompat; proyeksi *9-cell wrap-around* langsung menampilkan kemunculannya di sisi berlawanan secara *live*.
2. **Hierarki Visual Master Tile:**
   - Area di luar kotak Master Tile diberi *subtle dimming mask* (`rgba(10, 12, 18, 0.38)`) sehingga kotak Master Tile langsung terbaca terang sebagai zona kerja utama.
   - Garis batas *Tile Seam* ($x=0, W$; $y=0, H$): warna **Cyan** (`#22D3EE`, solid tipis `1.5px`) dengan label kecil di pojok kiri atas kotak: `Master Tile · 1024×512`.
   - Garis sumbu cermin *Symmetry Axis*: warna **Magenta** (`#E879F9`, garis putus-putus `4,4`).
   - **Hem Line Guide (Opsional, aktif default pada mode Frieze):** Garis putus-putus emas tipis (`#F59E0B`) yang menandai batas kain rok di 3D (bagian atas menempel kain rok, bagian bawah menggantung bebas sebagai *overhang scallop*), tersinkronisasi langsung dengan rasio `trimOverhang` di `SkirtViewport`.
3. **Seam Check: Offset 50% (`ViewportState.seamOffset50`):**
   - Saat aktif, render *Master Tile* dan proyeksi tiling di-offset secara visual sebesar $+W/2$ pada sumbu X (dan $+H/2$ pada sumbu Y untuk mode Wallpaper), serta garis batas *Tile Seam* Cyan berpindah tepat ke tengah layar.
   - Semua koordinat input mouse dikompensasi balik (`x_tile = wrap(x_world - W/2, W)`), sehingga pengguna dapat menggambar, melubangi, dan memoles sambungan *seamless* persis di tengah layar dengan nyaman.

### Definition of Done — Tahap B
- [ ] `npx tsc --noEmit`, `npm test`, dan `npm run build` lulus (exit code 0).
- [ ] Unit test lulus untuk: `toroidalCoordinateMap`, `seamOffset50` round-trip inverse transform, dan `migrateDocumentState`.
- [ ] Live Playwright QA (`1440×900` & `1280×720`):
  - First load masuk ke `2D Design` dengan kanvas terang & luas, tidak ada elemen tumpang tindih atau terpotong, PiP 3D tampil di pojok kanan bawah.
  - Beralih `2D Design` → `Split` → `3D LookDev` → `2D Design` tanpa WebGL context lost atau blank canvas.
  - Mengaktifkan `Seam Check: Offset 50%`, menggambar melewati garis seam Cyan di tengah layar, lalu mematikan Offset 50% $\rightarrow$ pola tersambung 100% seamless di 2D maupun rok 3D.

---

## 3. TAHAP C: "Lace-Shui" Procedural Lace Grammar Engine

**Tujuan:** Menghadirkan generator pola renda prosedural deterministik berbasis matematika komposisi murni (filosofi `LingDong-/shan-shui-inf` versi tekstil renda) yang 100% seamless, terhubung secara fisik (*no floating islands*), berlapis elevasi PBR, dan dapat di-*bake* menjadi vektor `PathNode` yang sepenuhnya bisa diedit manual.

### C.1 Arsitektur Modul (`src/engine/procedural/laceShui/`)

```text
src/engine/procedural/laceShui/
├── prng.ts               # Seeded Mulberry32 PRNG + hash helpers
├── periodicNoise.ts      # 2D Circle (Frieze) & 4D Torus (Wallpaper) Simplex Noise
├── grammarTypes.ts       # LaceShuiParams, ArchetypePreset, GeneratedLayerSet
├── skeletonGen.ts        # L1: Harmonic Scallop / Ogive Arch & Medallion Framing
├── scrollGen.ts          # L2: Euler Spiral (Clothoid) Rinceaux + Spatial Collision Grid
├── botanicalGen.ts       # L3: Gielis Superformula Petals/Leaves & Phyllotaxis Rosettes
├── bridgeGen.ts          # L4: Constrained Nearest-Neighbor / Delaunay Guipure Bar Bridges
├── meshPicotGen.ts       # L5: Clipped Hex Tulle, Edge Picots, & Broderie Eyelet Cutouts
├── organicStroke.ts      # Variable-width normal expansion + Schneider Cubic Bezier fitting
├── presets.ts            # 5 Archetype Presets (Victorian, Gothic, Venise, Baroque, Eyelet)
└── laceShuiEngine.ts     # Master pipeline: Params -> GroupNode (5 sub-layers L1..L5)

```

### C.2 Spesifikasi Matematis & Algoritma Wajib

1. **Deterministik & Seamless Noise (`prng.ts`, `periodicNoise.ts`):**
* Gunakan PRNG **Mulberry32** berbasis integer `seed` (100% deterministik lintas browser).
* Seluruh sampling noise 1D sepanjang lebar *tile* $u \in [0, 1]$ wajib dipetakan ke lingkaran 2D beradius $R$:

$$N_{\text{periodic}}(u) = \text{Simplex2D}\!\big(R\cos(2\pi u) + s_x,\; R\sin(2\pi u) + s_y\big)$$



sehingga nilai dan turunan pertama di $u=0$ dan $u=1$ identik persis.


2. **L1 — Architectural Skeleton (`skeletonGen.ts`, `elevation: 0.85`):**
* Menghasilkan batas atas (*heading band*), siluet tepi bawah periodik (*scallop/ogive*), dan bingkai medali internal:

$$y_{\text{edge}}(u) = y_{\text{base}} + A_1 \left|\sin(\pi k u)\right|^{\alpha} + A_2 \cos(2\pi k u)$$



di mana $k = \text{archCount}$, $\alpha \in [0.4, 1.6]$ ($\alpha < 0.75$ = busur runcing *Gothic*, $\alpha \approx 1.0$ = setengah lingkaran *Victorian*, $\alpha > 1.2$ = lembut lebar *Rococo*).
* Menghasilkan kurva ganda (*double border*) via `offsetPath` dan *bounding polygon* tertutup $P_{\text{silhouette}}$ sebagai wadah bagi L2–L5.


3. **L2 — Primary Scrolls & Vines (`scrollGen.ts`, `elevation: 0.70`):**
* Membangun sulur *S-scroll* dan *C-scroll* menggunakan integrasi numerik **Euler Spiral (Clothoid)** di mana kelengkungan $\kappa(s) = a \cdot s + b$:

$$\theta(s) = \theta_0 + b s + \frac{1}{2} a s^2, \quad x(s+\Delta s) = x(s) + \Delta s \cos\theta(s), \quad y(s+\Delta s) = y(s) + \Delta s \sin\theta(s)$$


* Setiap langkah sulur divalidasi terhadap **Spatial Collision Grid** (sel ukuran `8px` dalam *Tile Space*) dan uji *point-in-polygon* terhadap $P_{\text{silhouette}}$: pertumbuhan sulur berhenti atau melingkar (*curl back*) secara anggun sebelum menabrak batas luar atau sulur lain.
* Setiap cabang utama menyisakan titik jangkar (*bud anchor nodes*) beserta vektor tangennya untuk ditempati L3.


4. **L3 — Botanical Motifs & Rosettes (`botanicalGen.ts`, `elevation: 1.00`):**
* Ditempatkan di puncak medali simetri dan *bud anchor nodes* dari L2.
* Bentuk bunga, daun, dan bintang gotik dihasilkan lewat **Gielis Superformula**:

$$r(\theta) = \left(\left|\frac{\cos\left(\frac{m\theta}{4}\right)}{a}\right|^{n_2} + \left|\frac{\sin\left(\frac{m\theta}{4}\right)}{b}\right|^{n_3}\right)^{-1/n_1}$$


* Untuk roset/mawar pusat, susun 2–3 cincin kelopak menggunakan **Phyllotaxis Golden Angle** ($\theta_i = i \cdot 137.508^\circ$, $r_i = c\sqrt{i}$) dengan elevasi bertingkat dari luar ke dalam (`0.88` → `1.00`).


5. **L4 — Structural Guipure Bridges (`bridgeGen.ts`, `elevation: 0.45`):**
* Mencegah motif melayang di udara (wajib untuk *Venise / Guipure*):
* Sampel titik kandidat di sepanjang kontur L1, L2, dan L3. Bangun graf koneksi antar-komponen berbeda dengan jarak $d \in [d_{\min}, d_{\max}]$ yang segmen penghubungnya berada di dalam $P_{\text{silhouette}}$ dan tidak memotong interior motif lain.
* Gunakan *minimum-angle pruning* agar benang penghubung (*brides*) tersebar rapi seperti jaring organik (tidak bertumpuk di satu titik), dan tambahkan *micro-picot* di titik tengah setiap jembatan panjang.


6. **L5 — Ground Tulle, Edge Picots, & Eyelet Cutouts (`meshPicotGen.ts`):**
* **Hexagonal/Diamond Tulle (`elevation: 0.20`):** Di-clip presisi terhadap $P_{\text{silhouette}}$ ketika `tulleDensity > 0`.
* **Edge Picots (`elevation: 0.75`):** Didistribusikan merata sepanjang tepi terluar L1 memakai *Arc-Length LUT*.
* **Eyelet Cutouts (`booleanOp: 'subtract'`):** Ditempatkan secara opsional di pusat kelopak besar dan sepanjang sabuk *heading* atas (menghasilkan lubang *Broderie Anglaise* lengkap dengan bingkai bordir di sekeliling lubang).


7. **Organic Variable-Width Vectorization (`organicStroke.ts`):**
* Mengekspansi *spine* sulur L2 dan bingkai L1 menjadi poligon tertutup dengan profil lebar organik $w(s) = w_{\min} + (w_{\max} - w_{\min})\sin^\gamma(\pi s / L) \cdot (1 + \eta N_{\text{periodic}}(s))$, lalu menyederhanakannya menjadi `PathNode` Cubic Bezier ringan via Schneider Curve Fitting agar tetap tajam dan mudah diedit pengguna.



### C.3 Integrasi UI: Lace-Shui Procedural Studio (`src/ui/LaceShuiDrawer.tsx`)

* Dapat dibuka dari tombol **Lace-Shui** di Top Bar (berupa *floating side card* di sisi kiri-kanan agar kanvas 2D dan PiP/3D Skirt tetap terlihat *live* saat parameter digeser).
* **5 Archetype Presets (1-Klik):**
1. `Victorian Floral Scallop` (busur bulat $\alpha=1.0$, sulur *clothoid*, mawar superformula, jaring *tulle* halus, *edge picots*)
2. `Gothic Cathedral Arch` (busur lancip $\alpha=0.55$, *rose window* 8-simetri, *eyelet cutouts* tinggi)
3. `Venise Guipure Relief` (*tulle = 0*, bordir tebal elevasi tinggi, *Guipure bar bridges* rapat, *picots*)
4. `Baroque Rinceaux Border` (sulur S-scroll besar, daun acanthus bervariasi lebar, lis ganda)
5. `Delicate Eyelet Trim` (minimalis, *scallop* dangkal, deretan lubang *broderie anglaise* simetris)


* **Kontrol Makro (Maksimal 7 Kontrol Bersih):**
* `Seed` input + tombol **Roll Seed** (ikon dadu, eksekusi `< 60ms`).
* Slider: `Arch Count (1–8)`, `Arch Pointiness (α)`, `Floral Density`, `Vine Complexity`, `Bridge / Tulle Mix`, `Thread Weight`.


* **Dua Mode Komit:**
* **Keep Live Procedural:** Menyimpan 1 node `ProceduralLaceShuiNode` (atau grup bertanda) yang dapat di-roll ulang kapan saja (masuk Undo Stack).
* **Bake to Editable Layers:** Mengonversi seluruh lapisan L1–L5 menjadi `GroupNode` berisi `PathNode` standar dengan `elevation` & `booleanOp` terpasang, sehingga setiap kelopak, sulur, dan lubang dapat langsung diedit dengan `Select`, `Node Edit`, `Pen`, `Width`, maupun `Shape Builder` tool.



### Definition of Done — Tahap C

* [ ] `npx tsc --noEmit`, `npm test`, dan `npm run build` lulus (exit code 0).
* [ ] Unit test lulus untuk: `prng` determinism (seed sama = geometri byte-identical), `periodicNoise` continuity ($|N(0) - N(1)| < 10^{-5}$), `scrollGen` bounds/collision, `botanicalGen` superformula valid closed paths, `bridgeGen` connectivity tanpa *self-intersection*, dan kecepatan generasi `< 100ms` untuk seluruh 5 preset.
* [ ] Live Playwright QA (`1440×900`):
* Buka `Lace-Shui Studio`, uji seluruh 5 Archetype Presets dan `Roll Seed`, verifikasi pola muncul tajam di 2D (dengan *wrap-around* seamless) dan langsung merender benang timbul + *overhang scallop* di 3D Skirt Viewport tanpa patahan seam.
* Klik **Bake to Editable Layers**, pilih satu kelopak/sulur dengan `Select Tool` & `Node Edit`, geser titik Bezier-nya, lalu tekan `Ctrl+Z` untuk memastikan integrasi penuh dengan `HistoryManager`.


