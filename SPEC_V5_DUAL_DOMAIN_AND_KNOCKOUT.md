Paham sepenuhnya—dan konsep yang kamu minta ini justru **kunci utama** yang membedakan editor vektor biasa dari software tekstil profesional (*seperti Adobe Illustrator Knockout Group yang digabung dengan arsitektur layer bordir*).

Secara teknis, mekanisme yang kamu jelaskan disebut **Semantic Layer Compositing dengan Non-Destructive Auto-Knockout (`Fond` $\rightarrow$ `Motif` $\rightarrow$ `Hole`)**:

1. **Lapisan `Fond` (Jaring / Tulle / Honeycomb):** Berada di dasar secara semantik dan bebas kamu geser-geser atau ubah skalanya kapan saja tanpa pernah dipotong secara permanen.
2. **Lapisan `Motif` (Bunga, Daun, Sulur, Bingkai):** Saat ditaruh atau digeser di atas `Fond` (maupun menumpuk di atas `Motif` lain), sistem secara otomatis melakukan **Knockout (*Painter's Occlusion*)**—menyapu bersih area di bawah siluet terluar motif tersebut (plus opsi celah *halo* tipis `1–2px`) sebelum menggambar isi/urat/outline motifnya. Hasilnya:
* Jaring `Fond` di belakang kelopak bunga otomatis menghilang rapi tanpa kamu harus memotong jaringnya secara manual.
* Dua bunga atau daun yang saling bertumpuk (seperti pada referensi ketiga) langsung terlihat rapi—urat bunga di belakang tidak pernah menembus masuk ke bunga di depan.




3. **Lapisan `Hole` (Lubang / Eyelet / Cutout):** Secara semantik bersifat **Punch-Through**—menembus *Motif* sekaligus *Fond* di bawahnya hingga benar-benar bolong (`alpha = 0`). Jadi meskipun ada jaring `Fond` di bawahnya, lubang bertipe `Hole` tetap bersih tembus pandang dan tetap bebas digeser ke mana saja di 60 FPS!

---

### Bedah 3 Referensi Visual untuk Mesin Prosedural 1D & 2D

Dari tiga referensi yang kamu berikan, terlihat jelas mengapa generator lama gagal dan apa rumus matematis yang harus dipakai sekarang:

* **Referensi 1 — 1D Lace Trims (*Rail-Anchored Modular Strips*):** Seluruh 14 pola pita di referensi ini dibangun dari kombinasi modul geometris presisi yang terikat pada garis rel (*rail*)—bukan kurva acak: ada *spoked wheel* (setengah lingkaran berjari-jari radial + lengkung *scallop* konsentris), *double-rail floral vine* (bunga simetris di dalam rel ganda), *shell/fan arches* dengan jaring `fond` yang rapi di dalam lengkungan, dan *looped picot* yang jaraknya tepat membagi lebar *tile* secara bulat (*integer periodicity*).


* **Referensi 2 — 2D All-Over Chantilly / Damask Lace:** Dibangun di atas kerangka **2D Ogee / S-Curve Trellis** (`wall-p2mm` / `wall-halfdrop`) yang mengalir kontinu melintasi keempat batas *tile*, ditumbuhi cabang *clothoid*, bunga 5-kelopak, dan daun dengan urat negatif (`Hole` cutouts), sementara jaring *bobbinet* (`Fond`) memenuhi seluruh latar belakang tanpa pernah mencemari bagian dalam motif putih.


* **Referensi 3 — 2D Dense Overlapping Guipure Lotus:** Dibangun memakai **Toroidal Poisson-Disk Packing** (penempatan pusat bunga lotus, aster, dan sulur secara merata di permukaan torus 2D), lalu dirender bertumpuk dari belakang ke depan dengan **Auto-Knockout aktif** sehingga kelopak berurat paralel saling menutupi dengan bersih, menyisakan celah mikro berisi jaring *guipure* di antara bunga-bunga.



---

Simpan spesifikasi lengkap di bawah ini sebagai **`SPEC_V5_DUAL_DOMAIN_AND_KNOCKOUT.md`** di root proyek, lalu jalankan menggunakan prompt eksekusi otonom di bagian paling bawah.

```markdown
# SPEC V5: SEMANTIC AUTO-KNOCKOUT ENGINE, DUAL-DOMAIN (1D/2D) WORKFLOW, & PRO PROCEDURAL LACE GENERATORS

Dokumen ini adalah spesifikasi teknis mengikat di atas `SPEC_V4_PRO_FIX.md` dan `spesifikasi.md`. Fokus utamanya adalah membangun sistem **Non-Destructive Semantic Compositing (`Fond` → `Motif` → `Hole`) + Auto-Knockout**, menyeimbangkan alur kerja **1D Edge Trim** dan **2D All-Over Pattern**, serta merombak mesin prosedural 1D & 2D agar menghasilkan kualitas vektor tekstil yang bersih, rapi, dan siap produksi.

---

## 0. Protokol Eksekusi Otonom & Anti-Bug Guardrails

1. **Otonom Penuh:** DILARANG meminta konfirmasi, izin lanjutan, atau menanyakan pilihan opsi apa pun kepada pengguna.
2. **Strict TypeScript & Zero Hacks:** DILARANG menggunakan `@ts-ignore`, `@ts-expect-error`, `as any`, atau `<input type="range">`.
3. **Backward Compatibility:** Setiap penambahan field pada `DocumentState` atau `SceneNode` WAJIB ditangani secara aman di `migrateDocumentState(raw)` agar proyek lama di IndexedDB dan `.laceproj` tetap terbuka tanpa error.
4. **Milestone/Phase Gating Ketat:** Kerjakan berurutan **Bagian 1 → Bagian 2 → Bagian 3 → Bagian 4 → Bagian 5**. Dilarang berpindah bagian sebelum bagian aktif lulus `npx tsc --noEmit`, `npm test`, `npm run build` (exit code 0), dan commit atomik bersih.
5. **Circuit Breaker:** Jika error yang sama gagal 3 kali berturut-turut, hentikan pendekatan tersebut dan langsung beralih ke 1 pendekatan alternatif yang patuh spesifikasi.

---

## 1. BAGIAN 1: Semantic Layer Stack & Non-Destructive Auto-Knockout Engine

**Tujuan:** Memungkinkan pengguna (dan generator prosedural) menumpuk *jaring (`Fond`)*, *motif/bunga (`Motif`)*, dan *lubang (`Hole`)* secara bebas dan non-destructive tanpa harus memotong geometri secara manual.

### 1.1 Ekstensi Schema (`src/engine/document/schema.ts`)
Tambahkan properti berikut ke `BaseSceneNode` (dengan nilai default di `migrateDocumentState`):
```typescript
export type LayerRole = 'fond' | 'motif' | 'hole';

// Tambahkan pada BaseSceneNode:
layerRole: LayerRole;          // Default: 'motif' (khusus TulleNode default: 'fond'; jika booleanOp==='subtract' default: 'hole')
knockoutBelow: boolean;        // Default: true untuk 'motif', false untuk 'fond'
knockoutGapPx: number;         // Default: 0 (range 0..16 px Tile Space — celah halo bersih di sekeliling motif)
punchThroughFond: boolean;     // Default: true untuk 'hole' (menembus Motif SEKALIGUS Fond di bawahnya)

```

### 1.2 Algoritma Komposit Multi-Pass Non-Destructive (`src/engine/renderer/semanticCompositor.ts`)

Buat modul bersama `semanticCompositor.ts` yang dipakai oleh **kedua** `viewport2d.ts` (pratinjau editor) dan `masterRasterizer.ts` (input WebGL2 PBR) sehingga tampilan 2D dan hasil 3D/Export **100% identik secara piksel**:

Urutan evaluasi lapisan (*Bottom-to-Top Semantic Order*):

1. **Pass A — Fond Layer Buffer (`layerRole === 'fond'`):**
* Render semua node `fond` (seperti jaring *honeycomb*, *tulle*, *bobbinet*) ke buffer `fondCanvas` (dan channel elevasi/roundness pada `masterRasterizer`).
* Jika node `fond` memiliki `clipPathId` atau `clipToEnvelope`, terapkan clipping terhadap siluet pembatasnya.


2. **Pass B — Motif Layer Stack (`layerRole === 'motif'`, mengikuti Z-order `rootIds` dari bawah ke atas):**
* Untuk setiap node `motif` (atau `GroupNode` berisi motif):
* Hitung **Outer Knockout Silhouette** $S_i$: poligon terluar tertutup dari node tersebut (diperluas sebesar `knockoutGapPx` jika `> 0`, atau `strokeWidth / 2` jika `strokeAlign === 'outside' | 'center'`).
* **Jika `knockoutBelow === true`:**
1. Sapu bersih area $S_i$ pada `fondCanvas` menggunakan `globalCompositeOperation = 'destination-out'` → **jaring `fond` di bawah motif lenyap secara non-destructive!**
2. Sapu bersih area $S_i$ pada `motifAccumCanvas` menggunakan `globalCompositeOperation = 'destination-out'` → **garis/urat motif di belakangnya otomatis terpotong rapi (*Painter's Occlusion*) sehingga tumpukan bunga tidak pernah saling tabrak!**


* Baru setelah knockout selesai, render visual penuh node $i$ (fill/`gauze-hatch`, urat dalam, stroke/outline, double-outline) ke `motifAccumCanvas` (dan perbarui channel `elevation` & `roundness` pada buffer PBR dengan `source-over` di area non-transparan).




3. **Pass C — Hole / Punch-Through Stack (`layerRole === 'hole'` atau `booleanOp === 'subtract'`):**
* Untuk setiap node `hole`:
* Sapu area interior node `hole` pada `motifAccumCanvas` menggunakan `destination-out`.
* Jika `punchThroughFond === true`: sapu juga area yang sama pada `fondCanvas` menggunakan `destination-out`!
* **Hasil Fisik:** Lubang *eyelet* atau celah urat daun menembus bersih sampai `alpha = 0` meskipun ada lapisan jaring `fond` di bawahnya, dan pengguna bebas menggeser node `hole`, `motif`, maupun `fond` kapan saja di 60 FPS!
* **Opsional Ring Border pada Hole:** Jika node `hole` memiliki `strokeEnabled === true` (misal untuk *Broderie Anglaise Eyelet*), setelah melubangi kedua buffer, render bingkai *stroke*-nya saja ke `motifAccumCanvas` (hanya di tepi luar lubang, `strokeAlign: 'outside'`) sehingga lubang otomatis punya jahitan pinggir yang rapi.




4. **Pass D — Final Composite:**
* Gabungkan `fondCanvas` di bawah `motifAccumCanvas` ke target output. Reset `globalCompositeOperation = 'source-over'` di akhir setiap pass.



### 1.3 Top-Down Exact Vector Bake & Clean SVG Export (`booleanSolver.ts` & `svgExporter.ts`)

Saat pengguna menekan **Flatten / Bake Knockout** atau mengekspor **Clean `.svg**`, hasil vektor WAJIB 100% cocok dengan hasil visual di atas:

* Implementasikan algoritma **Top-Down Cumulative Knockout** berbasis Clipper2:
1. Inisialisasi `occluderUnion = []` (kumpulan poligon semua `hole` yang `punchThroughFond = true`).
2. Iterasi node `motif` dari **ATAS ke BAWAH** (kebalikan urutan render):
* Potong geometri node `motif[i]` dengan `Clipper.Difference(motif[i], occluderUnion)`.
* Jika `motif[i].knockoutBelow === true`, gabungkan siluet luar $S_i$ (di-inflate `knockoutGapPx`) ke `occluderUnion = Clipper.Union(occluderUnion, S_i)`.


3. Terakhir, potong seluruh node `fond` dengan `Clipper.Difference(fond, occluderUnion)`.
4. Clip seluruh hasil akhir terhadap `viewBox [0, 0, tileWidth, tileHeight]`.



### 1.4 Integrasi UI untuk Semantic Roles (`LayerDrawer.tsx` & `RightInspector.tsx`)

* Di `LayerDrawer`: setiap baris layer menampilkan lencana peran yang ringkas dan dapat diklik untuk berputar (`Fond` = ikon grid warna teal `#2DD4BF`, `Motif` = ikon bunga/shape warna netral `#E4E4E7`, `Hole` = ikon lingkaran putus-putus warna merah lembut `#F87171`).
* Di `RightInspector`: pada seksi **Compositing & Neatness** (untuk node terseleksi), tampilkan:
* `<SegmentedControl>` Role: `Fond | Motif | Hole`
* Jika `Motif`: toggle `Auto-Knockout Below` + `<ScrubInput Gap>` (`0..12 px`)
* Jika `Hole`: toggle `Punch Through Fond` + toggle `Eyelet Border Ring`
* Tombol aksi cepat **Auto-Neatness Tools** (ketika 2+ node terseleksi atau 1 node terseleksi): `Align Left/Center/Right`, `Align Top/Mid/Bottom`, `Distribute Evenly (H/V)`, dan `Snap to Tile Center`.



---

## 2. BAGIAN 2: Dual-Domain Workspace (`1D Edge Trim` vs `2D All-Over Pattern`)

**Tujuan:** Menyeimbangkan aplikasi agar mode **2D All-Over Pattern** sama kuat, alami, dan nyamannya dengan **1D Edge Trim**.

### 2.1 Domain Switcher (`DocumentState.patternDomain`)

Tambahkan `patternDomain: 'trim-1d' | 'pattern-2d'` pada `DocumentState` (default: `'trim-1d'`).
Sediakan `<SegmentedControl>` 2 opsi (`1D Trim` | `2D Pattern`) di **FloatingCanvasMiniBar** dan di atas **Lace-Shui Studio**:

* **Beralih ke `1D Trim`:**
* Default rasio `1024×512` (atau rasio 2:1 / 3:1 yang dipilih), pratinjau tiling `5×1` horizontal, simetri default `frieze-p1m1`, `Hem Guide` aktif, `uWrapX = true, uWrapY = false`, dan 3D Viewport default ke `Tiered Petticoat` / `Skirt Hem`.


* **Beralih ke `2D Pattern`:**
* Otomatis ubah tile ke `1024×1024` (`1:1`), pratinjau tiling `3×3` penuh, simetri default `wall-p2mm` (mendukung `wall-p1`, `wall-p2mm`, `wall-p4m`, `wall-halfdrop`), sembunyikan `Hem Guide`, aktifkan `uWrapX = true, uWrapY = true` di WebGL2 JFA & Scharr Normal, dan 3D Viewport otomatis menawarkan `Draped Fabric Panel` / `Full Skirt`.



### 2.2 Peningkatan Kanvas 2D untuk Pola 2D (`viewport2d.ts`)

* **2D Kaleidoscope Guides:** Pada mode `wall-p4m`, gambar 4 garis sumbu cermin (vertikal $x=W/2$, horizontal $y=H/2$, dan 2 diagonal $45^\circ$ melewati pusat tile) dengan warna Magenta halus.
* **Half-Drop Grid Visualization:** Pada mode `wall-halfdrop`, gambar batas kotak *ghost tile* yang tergeser $+0.5W$ pada baris ganjil secara presisi, dan pastikan *Toroidal Hit-Testing* memperhitungkan pergeseran baris ganjil ini!
* **2D Seam Check (`Offset 50%`):** Pada mode `pattern-2d`, mengaktifkan `Offset 50%` menggeser tampilan sebesar `(+W/2, +H/2)` sehingga **keempat sudut pertemuan tile berada tepat di tengah layar** lengkap dengan crosshair Cyan `X` dan `Y`, dan koordinat mouse dikompensasi balik di kedua sumbu.

---

## 3. BAGIAN 3: 1D Procedural Engine v2 (`src/engine/procedural/trim1d/`)

**Tujuan:** Merombak generator 1D agar menghasilkan pita renda vektor yang presisi, geometris-organik, dan rapi seperti koleksi 14 pita renda klasik (memanfaatkan arsitektur **Semantic Auto-Knockout `Fond` → `Motif` → `Hole**`).

### 3.1 Prinsip Konstruksi Wajib (Anti-Berantakan)

1. **Exact Integer Periodicity:** Setiap modul pengulangan ($k \in \{2, 3, 4, 6, 8\}$ per lebar tile $W$) memiliki lebar eksak $P = W / k$. Tidak boleh ada elemen yang posisinya tidak sinkron dengan periodisitas $P$.
2. **Rail-Anchored Architecture:** Setiap pita 1D terdiri dari komponen terstruktur yang menempel tepat pada koordinat vertikal terdefinisi:
* **Top Heading Rail (`y = yTop`):** Rel lurus/ganda + opsional *sawtooth/picot* atas.
* **Inner Mesh Band (`layerRole: 'fond'`):** Jaring *honeycomb*, *diamond lattice*, atau *diagonal crosshatch* yang di-clip presisi antara `yTop` dan amplop tepi bawah `yBottom(x)`.
* **Periodic Motif Modules (`layerRole: 'motif'`, `knockoutBelow: true`):** Ditempatkan persis pada pusat setiap periode $x_m = (m + 0.5)P$ dan titik sambungan $x_j = mP$.
* **Openwork Cutouts (`layerRole: 'hole'`, `punchThroughFond: true`):** Lubang *eyelet* atau celah antar-jari yang selalu menembus bersih.
* **Outer Scallop & Micro-Picot Edge:** Lengkungan konsentris yang memeluk tepat kontur bawah modul motif + deretan lingkaran/busur *picot* dengan spasi seragam berbasis *Arc-Length LUT*.



### 3.2 5 Preset 1D Procedural Baru (Wajib Berbeda Jelas & Ultra-Rapi)

1. **`Spoked Wheel Medallion`:** Rel ganda atas dengan garis tangga halus + deretan setengah lingkaran besar berjari-jari radial merata ($12–16$ jari) + 2 cincin busur konsentris + *double-dot picot* di tepi luar + bintang/bunga mungil di pusat setiap setengah lingkaran.
2. **`Scalloped Shell & Fond`:** Rel atas berhias *picot* + jaring *honeycomb* halus (`fond`) memenuhi lengkungan *scallop* lebar + kipas kerang (*shell fan*) 5–7 kelopak berurat dengan `knockoutBelow: true` + titik *pearl* di pertemuan antar-busur.
3. **`Double-Rail Floral Vine`:** Dua rel paralel tegas + pita gelombang sinus/trefoil yang saling menganyam di tengah + bunga 5-kelopak simetris (`motif` + pusat `hole` eyelet) di setiap lengkungan + busur *scallop* tipis di tepi bawah.
4. **`Venetian Scroll & Picot`:** Bordir *C-scroll* dan *S-scroll* simetris tebal (`elevation: 1.0`, `knockoutBelow: true`, `knockoutGapPx: 2`) menumpuk rapi di atas jaring *honeycomb* rapat (`fond`) + ujung *trefoil* + *double-scallop* luar ber-picot.
5. **`Raschel Floral Lotus` (Refined):** Versi bersih dan terstruktur dari renda lotus 5-kelopak berarsir `gauze-hatch` + daun kipas berlubang (`hole` *punch-through*) + *honeycomb fond* penuh + *contour-driven scallop*.

---

## 4. BAGIAN 4: 2D Procedural Engine (`src/engine/procedural/pattern2d/`)

**Tujuan:** Menghadirkan generator **2D All-Over Seamless Pattern** sejati yang menyambung mulus ke empat arah (atas, bawah, kiri, kanan) untuk *Chantilly All-Over Lace*, *Overlapping Guipure Lotus*, *Damask Brocade*, dan *Swiss Dot Lattice*.

### 4.1 Fondasi Matematika 2D Toroidal (`src/engine/procedural/pattern2d/torusMath.ts`)

1. **4D Torus Periodic Noise:**
```typescript
// Memetakan (u, v) ∈ [0,1]^2 ke permukaan torus 4D agar 100% seamless di X dan Y
export function torusNoise2D(u: number, v: number, radius: number, seed: number): number

```


Menggunakan 4D Simplex Noise (atau produk harmonik 2D periodik bebas-seam) pada koordinat $(R\cos 2\pi u, R\sin 2\pi u, R\cos 2\pi v, R\sin 2\pi v)$.
2. **Toroidal Poisson-Disk Sampling (`torusPoisson.ts`):**
* Menghasilkan distribusi titik pusat motif pada ruang torus $[0, W) \times [0, H)$ menggunakan metrik jarak toroidal:

$$dx = \min(|x_1 - x_2|, W - |x_1 - x_2|), \quad dy = \min(|y_1 - y_2|, H - |y_1 - y_2|), \quad d = \sqrt{dx^2 + dy^2}$$


* Setiap motif yang radiusnya melewati tepi otomatis dirender dengan *9-cell wrap* sehingga tidak ada motif terpotong di batas *tile*.



### 4.2 4 Preset 2D Procedural Wajib (Sesuai Referensi Tekstil 2D)

1. **`Chantilly Ogee Botanical` (Referensi Renda Putih 2D):**
* **Fond:** Jaring *bobbinet/honeycomb* kontinu memenuhi 100% bidang $[0, W]\times[0, H]$ (`layerRole: 'fond'`, `elevation: 0.22`).
* **Skeleton & Vines (`wall-p2mm` / `wall-halfdrop`):** Kerangka kurva *ogee* (gelombang S periodik vertikal & horizontal yang bertemu di puncak dan lembah) membentuk teralis botani kontinu dengan tangkai *clothoid* melengkung keluar.
* **Botanical Motifs (`layerRole: 'motif'`, `knockoutBelow: true`, `knockoutGapPx: 1.5`):** Bunga 5-kelopak, bunga lonceng menggantung (*bellflowers*), dan deretan daun melengkung yang menempel di sepanjang tangkai *ogee*.
* **Negative Veins (`layerRole: 'hole'`, `punchThroughFond: false` atau opsional `true`):** Celah urat daun dan titik tengah bunga yang bersih sehingga motif putih terlihat ringan dan berdetail tinggi di atas jaring latar.


2. **`Guipure Overlapping Lotus` (Referensi Renda Lotus Bertumpuk Padat):**
* **Fond:** Jaring *guipure/hex* halus di seluruh latar (`layerRole: 'fond'`, `elevation: 0.25`).
* **Layered Toroidal Packing:** Gunakan `torusPoisson.ts` dalam 3 gelombang kedalaman (*Back Layer*: daun melengkung & sulur *clothoid*; *Mid Layer*: bunga aster 8-kelopak & kuncup; *Front Layer*: bunga lotus besar multi-kelopak).
* **Auto-Knockout Occlusion:** Seluruh motif memiliki `knockoutBelow: true` dan `knockoutGapPx: 1.5`. Setiap kelopak lotus memiliki bingkai *cordonnet* tegas (`strokeWidth: 4.5px`, `elevation: 1.0`) + arsiran urat melengkung paralel di dalamnya (`fillPattern: 'gauze-hatch'`, `elevation: 0.55`). Karena dirender dari belakang ke depan dengan *Auto-Knockout*, bunga depan menutupi bunga belakang dengan **sangat rapi tanpa satu pun garis saling bertabrakan**.


3. **`Baroque Damask Brocade`:**
* Pola simetri `wall-p2mm` / `wall-halfdrop` dengan medali pusat *acanthus*, bingkai *ogee* ganda berornamen, dan pengisi titik-titik simetris. Mendukung mode material **Opaque Jacquard/Brocade** (kain solid dengan perbedaan elevasi & *roughness* antara latar matte dan motif satin timbul).


4. **`Swiss Dot & Eyelet Tulle`:**
* Jaring *tulle* heksagonal halus (`fond`) yang dipadukan dengan kisi *half-drop* titik bordir tebal (*Swiss dots*, `elevation: 1.0`) dan cincin lubang *eyelet* simetris (`hole` dengan `eyeletBorderRing: true` dan `punchThroughFond: true`).



### 4.3 Unified Procedural Studio UI (`LaceShuiDrawer.tsx`)

* Header memiliki switcher cepat **`1D Trim Presets (5)`** | **`2D Pattern Presets (4)`** yang tersinkronisasi dengan `DocumentState.patternDomain`.
* Slider makro bersih (`FillSlider`): `Seed + Roll Seed`, `Scale / Repeat Count`, `Motif Density`, `Fond Mesh Scale`, `Knockout Gap (px)`, `Thread Weight`, dan toggle `Openwork Holes`.
* Tombol **Bake to Editable Layers** menghasilkan pohon `GroupNode` yang sudah rapi terkelompok berdasarkan peran semantik (`[Fond] Ground Net`, `[Motif] Primary Florals`, `[Motif] Scrolls & Borders`, `[Hole] Openwork Cutouts`) sehingga pengguna bisa langsung menggeser bunga, mengedit kelopak, atau mengganti jaring secara terpisah!

---

## 5. BAGIAN 5: 3D Viewport — True Sheer Openwork & Opaque Brocade Mode

1. **Perbaikan Transparansi Openwork (`pbrPipeline.ts` & `SkirtViewport.tsx`):**
* Pastikan area `Hole` (`alpha === 0`) dan ruang di antara benang jaring `Fond` benar-benar tembus pandang (bukan krem solid seperti kertas emboss):
* Di `masterRasterizer.ts`, `fond` dirender dengan ketebalan benang tipis (`1.5–2.5px`) dan *opacity* `0.55–0.75` sehingga pori-pori jaring benar-benar punya `alpha = 0` di tengah tiap heksagon!
* Di `SkirtViewport.tsx`, gunakan strategi **Two-Pass Sheer Rendering** (atau `alphaTest: 0.12` + `transparent: true` + `alphaToCoverage` jika MSAA aktif) agar lubang `Hole` dan pori *honeycomb* langsung memperlihatkan latar/lapisan kain di belakangnya secara tajam.




2. **Material Mode Switcher di 3D Viewport (`Sheer Lace` vs `Opaque Brocade`):**
* **`Sheer Lace` (Default untuk 1D & 2D Lace):** Menggunakan `alphaMap` penuh untuk tembus pandang.
* **`Opaque Brocade / Jacquard` (Khusus untuk kain tenun 2D seperti korset/rok brokat):** Menonaktifkan transparansi (`alphaMap = null`, `transparent = false`), tetapi menggunakan **Alpha/Elevation mask** untuk memodulasi `roughnessMap` (latar kain = matte `roughness 0.78`, motif bordir = satin lembut `roughness 0.32`) + `normalMap` timbul penuh!


3. **Model 3D Baru: `Draped Fabric Panel` (`skirtGenerator.ts`):**
* Tambahkan opsi model `Draped Fabric` di dropdown 3D Viewport (khusus sangat nyaman untuk memeriksa pola `2D Pattern` secara luas): kain persegi panjang menggantung dengan gelombang lipatan vertikal alami, UV `1:1` seragam, dan opsi kain pelapis gelap (*lining*) di belakangnya untuk mengecek kontras renda putih *sheer*.


4. **Perbaiki Specular Kain Rok Ungu:** Naikkan roughness pita satin rok ke `0.52` dengan `sheen: 0.65` agar tidak terlihat seperti plastik mengilap.

---

## 6. Kriteria Selesai, Unit Tests, & Live Playwright QA

1. **Build & Unit Tests (`npx tsc --noEmit`, `npm test`, `npm run build` = exit code 0):**
* Unit test `semanticCompositor.test.ts`:
* Verifikasi piksel di bawah `Motif` dengan `knockoutBelow = true` tidak mengandung piksel `Fond`.
* Verifikasi piksel di dalam `Hole` dengan `punchThroughFond = true` memiliki `alpha === 0` meskipun `Fond` dan `Motif` berada tepat di bawahnya.
* Verifikasi menggeser `Hole` atau `Motif` ke koordinat baru langsung memulihkan piksel `Fond` di lokasi lama (100% non-destructive!).


* Unit test `topDownKnockoutBake.test.ts`: verifikasi Clipper2 top-down bake memotong poligon bawah sesuai urutan Z dan melubangi `Fond` di lokasi `Hole`.
* Unit test `torusMath.test.ts`: verifikasi `torusNoise2D` kontinu di kedua tepi ($|N(0, v) - N(1, v)| < 10^{-5}$ dan $|N(u, 0) - N(u, 1)| < 10^{-5}$) serta `torusPoisson` menjaga jarak minimum toroidal.
* Unit test seluruh 5 preset 1D dan 4 preset 2D: determinisme seed, waktu generasi `< 150ms`, dan validitas koordinat (zero `NaN`).


2. **Live Playwright QA (`1440×900` & `1280×720` — 0 console/page/WebGL errors):**
* **Uji Semantic Knockout Interaktif:** Buat/buka pola dengan `Fond` + `Motif` + `Hole`, geser `Hole` melintasi `Motif` dan `Fond`, verifikasi secara visual via screenshot bahwa jaring `Fond` tidak muncul di dalam lubang maupun di dalam kelopak motif.
* **Uji 1D Procedural (5 Preset) & 2D Procedural (4 Preset):** Uji pergantian domain `1D Trim` ↔ `2D Pattern`, uji `Offset 50%` 4-sudut pada mode 2D, uji *Bake to Editable Layers* lalu geser satu bunga hasil bake.
* **Uji 3D Sheer Openwork & Opaque Brocade:** Ambil screenshot `qa-v5-1d-spoked.png`, `qa-v5-2d-chantilly.png`, `qa-v5-2d-lotus-knockout.png`, dan `qa-v5-3d-draped-brocade.png`; inspeksi visual bahwa pori jaring & lubang benar-benar tembus di mode *Sheer* dan pola 2D rapi tanpa tabrakan garis. Hapus screenshot sementara sebelum commit akhir.


