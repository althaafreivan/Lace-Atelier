Mantap kalau SPEC V5 sudah tuntas. Ide untuk **SPEC V6** ini sangat masuk akal secara teknis maupun komersial: menggabungkan **Botanical Engraving / Inkwash Extractor** (mengubah scan warna ber-noise dari *Biodiversity Heritage Library* [BHL] menjadi karya hitam-putih *engraving/inkwash* bersih seperti Gambar 4 $\rightarrow$ Gambar 1) sekaligus menghubungkannya langsung ke **Image-to-Lace Architectural Synthesizer** (untuk membentuk pita renda *scallop* seperti Gambar 2, *insertion band* seperti Gambar 3, maupun pola *all-over* 2D).

Seluruh pipeline pemrosesan citra di SPEC V6 dirancang berjalan **100% lokal di browser melalui Web Worker (`Transferable ArrayBuffer`)**—tanpa biaya API, tanpa upload ke server luar, dan tetap terhubung penuh ke **Semantic Auto-Knockout (`Fond` $\rightarrow$ `Motif` $\rightarrow$ `Hole`)** serta **WebGL2 PBR Pipeline** yang sudah dibangun di V5.

Simpan dokumen di bawah ini sebagai **`SPEC_V6_BOTANICAL_ENGRAVE_AND_IMAGE_TO_LACE.md`** di root repositori.

```markdown
# SPEC V6: BOTANICAL ENGRAVE / INKWASH EXTRACTOR & IMAGE-TO-LACE SYNTHESIZER

Dokumen ini adalah spesifikasi produksi untuk **V6**, dibangun langsung di atas arsitektur **Semantic Auto-Knockout (`Fond` → `Motif` → `Hole`)**, **Dual-Domain (`1D Trim` / `2D Pattern`)**, dan **WebGL2 PBR Pipeline** dari SPEC V5.

---

## 0. Tujuan Produksi & Guardrails Teknis

1. **Dua Output Utama Komersial dalam Satu Pipeline:**
   - **Standalone Botanical Engraving / Inkwash Studio:** Mengubah ilustrasi botani berwarna atau ber-noise (scan BHL, litograf, *woodcut*, foto bunga/daun di atas kertas tua) menjadi aset **B&W Engraving / Inkwash** beresolusi tinggi (transparan atau latar putih) siap ekspor **PNG 16-bit/8-bit** dan **Clean Vector SVG**.
   - **Image-to-Lace Synthesizer:** Mengonversi motif botani hasil ekstraksi secara otomatis menjadi **1D Scalloped Lace Trim**, **1D Insertion / Galloon Band**, atau **2D All-Over Botanical Lace** lengkap dengan *Auto-Knockout*, *Cordonnet Outline*, jaring *Tulle/Bobbinet (`Fond`)*, dan peta **PBR (Alpha, Height, Normal, AO, Roughness)**.
2. **Non-Blocking Performance:** Seluruh algoritma CV (*CIELAB Flat-Field*, *Bilateral Denosing*, *Structure Tensor XDoG*, *Morphological Envelope*) berjalan di **Dedicated Web Worker** (`Transferable` `ImageData`) dengan target latensi **< 250 ms** untuk input `2048×2048 px`.
3. **Strict Engineering Standards:**
   - Zero `@ts-ignore`, `@ts-expect-error`, `as any`, `<input type="range">`, raw `<input type="number">`, `bg-slate-*`, maupun `backdrop-blur` pada panel docked.
   - Seluruh field baru pada `DocumentState` & `SceneNode` wajib memiliki migrasi aman di `migrateDocumentState(raw)`.
   - Windows PowerShell 5.1: rangkai perintah terminal dengan `; if ($LASTEXITCODE -eq 0) { ... }` (tanpa `&&` atau `||`).

---

## 1. BAGIAN 1: BHL Scan De-Noising & Paper Normalization Engine (`src/engine/botanical/scanCleaner.ts`)

**Masalah Nyata pada Input Scan (BHL / Arsip Antik):**
Gambar sumber (seperti *Dendrobium moniliforme* dari BHL) memiliki kertas menguning tidak merata, bayangan lipatan buku (*gutter shadow*), bintik jamur cokelat (*foxing spots*), serat kertas, dan teks keterangan Latin di bagian bawah.

### 1.1 Estimasi & Koreksi Latar Kertas (*Flat-Field Paper Normalization*)
1. **Border Paper Sampling (CIELAB):**
   - Ambil sampel piksel dari strip tepi `16 px` di keempat sisi gambar.
   - Buang *outlier* gelap (bayangan lipatan jilid buku) menggunakan *trimmed median* (`persentil 40%–85%` pada channel $L^*$) untuk mendapatkan warna kertas murni $P_{\text{base}} = (L_0^*, a_0^*, b_0^*)$.
   - Bangun grid permukaan iluminasi kertas rendah-resolusi (`16×16` blok interpolasi bilinear) $P(x, y)$ dari lokal maksimum terang tiap blok agar gradasi bayangan halaman dan *vignette* terkompensasi penuh.
2. **Divide-by-Paper Normalization:**
   - Hitung citra ternormalisasi $I_{\text{norm}}(x, y) = \text{clamp}\!\left(\frac{I(x, y)}{P(x, y)}, 0, 1\right)$.
   - Kertas krem tua langsung berubah menjadi putih bersih (`1.0`) tanpa merusak gradasi warna halus pada kelopak merah muda maupun hijau daun.

### 1.2 Pembersihan Noise, Foxing, & Teks Bawah (*Artifact & Caption Isolation*)
1. **Edge-Preserving Bilateral Filter:**
   - Terapkan filter bilateral cepat ($\sigma_s = 2.0$, $\sigma_r = 0.08$) pada ruang CIELAB untuk meratakan bintik serat kertas dan *JPEG block noise* sambil menjaga ketajaman garis urat bunga.
2. **Chroma-Luminance Foreground Score:**
   - Hitung jarak perseptual dari warna kertas ternormalisasi:
     $$D(x, y) = \sqrt{w_L (1 - L_{\text{norm}})^2 + w_C (a_{\text{norm}}^2 + b_{\text{norm}}^2)}$$
   - Bintik *foxing* tipis yang memiliki $D(x, y) < \tau_{\text{paper}}$ langsung ditekan ke nol.
3. **Connected-Component Island & Caption Pruning:**
   - Lakukan *8-connected component labeling* pada masker kandidat foreground.
   - **Auto-Remove Dust & Foxing:** Buang komponen dengan luas `< minSpeckleArea` (default `0.03%` luas kanvas).
   - **Auto-Remove Botanical Caption Text:** Deteksi komponen terpisah di `15%` area terbawah yang memiliki *bounding box* pipih (`aspectRatio > 4.0`, tinggi `< 4%` tinggi gambar) dan terpisah jarak vertikal `> 12 px` dari komponen utama—otomatis menghapus teks seperti *"Dendrobium moniliforme. Swartz."* (dengan toggle `Auto-Remove Caption` di UI).
   - **Manual Touch-Up Mask (Non-Destructive):** Sediakan kuas `Keep (+) / Erase (-)` yang disimpan sebagai *mask delta* terpisah sehingga pengguna bisa memulihkan atau menghapus bagian kecil secara presisi.

---

## 2. BAGIAN 2: Dual-Mode Botanical Extractor (`src/engine/botanical/engraveExtractor.ts`)

Menghasilkan dua representasi yang saling melengkapi dari gambar yang sudah dibersihkan di Bagian 1:

### 2.1 Mode A: Pure B&W Botanical Engraving / Inkwash (`Image 4 → Image 1`)
Dirancang untuk menghasilkan ilustrasi hitam-putih tajam bergaya *copperplate engraving* & *inkwash* tradisional:
1. **Structure Tensor & Tangent Flow Field:**
   - Hitung gradien Sobel $(I_x, I_y)$ dan matriks *Structure Tensor* $J = \begin{pmatrix} I_x^2 & I_x I_y \\ I_x I_y & I_y^2 \end{pmatrix}$ yang dihaluskan dengan Gaussian $\sigma_c = 2.5$.
   - Ekstrak vektor tangen lokal $\mathbf{t}(x, y)$ (arah alur tulang daun & lengkung kelopak) dan koherensi anisotropi $A(x, y) \in [0, 1]$.
2. **Flow-Guided Difference of Gaussians (FDoG / XDoG):**
   - Lakukan penyaringan DoG terarah mengikuti garis alur $\mathbf{t}(x, y)$ (*Line Integral Convolution* pendek) lalu diferensiasikan tegak lurus arah garis:
     $$E_{\text{XDoG}}(x, y) = (1 + p) G_{\sigma}(x, y) - p G_{k\sigma}(x, y)$$
   - Mengubah gradasi lembut kelopak merah muda menjadi garis-garis arsir urat tajam seperti cukilan tembaga klasik.
3. **Inkwash Shadow Core & Tonal Curve:**
   - Gabungkan garis tajam $E_{\text{XDoG}}$ dengan kurva *inkwash* luminansi non-linear:
     $$I_{\text{ink}}(x, y) = \text{smoothstep}\!\left(\tau_{\text{low}}, \tau_{\text{high}}, \; L_{\text{norm}}^{\gamma_{\text{ink}}} \cdot \text{clamp}(E_{\text{XDoG}}, 0, 1)\right)$$
   - Area bayangan dalam daun tetap memiliki hitam pekat ekspresif (*inkwash core*), sementara bagian kelopak terang tetap bersih dengan urat halus.
4. **Output Modes:**
   - `White Paper (Print/Illustration)`: Latar `#FFFFFF` + tinta `#000000`.
   - `Transparent Ink (Alpha Cutout)`: Tinta putih/hitam dengan kanal Alpha presisi (`alpha = 1 - I_ink`), siap dipakai di desain grafis maupun 3D decal.
   - `Vectorized Engraving SVG`: *Contour tracing* multi-level (Marching Squares + Ramer-Douglas-Peucker + Cubic Bezier fitting) menghasilkan file `.svg` vektor bersih.

### 2.2 Mode B: Lace Thread Engraving & Semantic Decomposition (`Image 4 → Image 2 & 3`)
Mengubah hasil ekstraksi botani menjadi **node semantik siap pakai di kanvas renda** dengan 4 lapisan fisik terpisah:
1. **Outer Knockout Silhouette (`layerRole: 'motif'`, `knockoutBelow: true`):**
   - Ambil masker gabungan seluruh motif, terapkan *morphological closing* (radius `3–6 px`) + *interior hole filling* sehingga terbentuk siluet tertutup yang utuh.
   - Saat ditempatkan di atas jaring `Fond`, siluet ini otomatis memotong jaring di belakang bunga tanpa perlu pemotongan manual.
2. **Cordonnet Raised Border (`elevation: 1.0`):**
   - Hitung cincin tepi terluar siluet (`dilate(S, r_cordonnet) - erode(S, r_cordonnet)`) digabung dengan *ridge* batas antar-kelopak utama agar tepi setiap bunga memiliki benang bordir tebal yang timbul di *Normal/Height map*.
3. **Directional Thread Hatching (`elevation: 0.55`):**
   - Alih-alih blok putih padat, nilai gelap-terang kelopak memodulasi **garis benang paralel melengkung** (mengikuti *Structure Tensor* $\mathbf{t}(x, y)$ dengan frekuensi garis `threadPitchPx`), menghasilkan tekstur anyaman benang nyata pada kelopak dan daun.
4. **Internal Openwork Veins (`layerRole: 'hole'`, `punchThroughFond: true`):**
   - Opsional: mengekstrak tulang daun utama atau titik tengah bunga sebagai lubang tembus pandang sejati.

---

## 3. BAGIAN 3: Image-to-Lace Architectural Synthesizer (`src/engine/botanical/imageToLace.ts`)

Mengambil satu atau lebih `BotanicalMotifNode` yang sudah diekstrak dan membungkusnya secara prosedural menjadi salah satu dari **3 arsitektur renda komersial**:

### 3.1 Mode 1: `Scalloped Edge Trim` (Referensi Gambar 2)
1. **Periodic Motif Placement:**
   - Menempatkan rumpun botani secara periodik sebanyak $k \in \{1, 2, 3, 4\}$ modul per lebar *tile* $W$ ($P = W / k$), dengan pilihan `Repeat (p111)` atau `Mirrored Pair (p1m1)` serta kemiringan batang (*stem tilt*) otomatis agar membentuk irama gelombang bawah.
   - Menambahkan ranting dan kuncup daun prosedural kecil (*clothoid sprigs*) di ruang kosong bagian atas antar-rumpun.
2. **Contour-Hugging Lower Scallop & Picot Generator:**
   - Hitung profil batas bawah maksimum dari seluruh motif pada setiap kolom $x \in [0, W)$:
     $$y_{\text{raw}}(x) = \max \{ y \mid (x, y) \in \text{MotifSilhouette} \} + \text{marginPx}$$
   - Haluskan $y_{\text{raw}}(x)$ secara periodik (wrapping di $x = 0$ dan $x = W$) menggunakan filter Gaussian + *cubic spline* sehingga membentuk **kurva scallop bawah yang memeluk tepat kontur alami bunga dan daun** tanpa sudut patah.
   - Gambar **3 lapis bingkai bawah** mengikuti kurva $y_{\text{env}}(x)$:
     1. *Outer Cordonnet Scallop* (`strokeWidth: 4.5 px`, `elevation: 1.0`).
     2. *Inner Ladder / Eyelet Lace Band* (jarak `10–14 px` sejajar di dalam kurva bawah).
     3. *Arc-Length Uniform Micro-Picots* (lingkaran/busur kecil berjarak seragam sepanjang kurva tepi luar).
3. **Upper Geometric Heading Rail:**
   - Membangun rel atas berlapis (garis rel ganda + pita *zigzag* + *diamond mesh* + *top picot*).
4. **Auto-Clipped & Auto-Knocked-Out Ground Net (`layerRole: 'fond'`):**
   - Mengisi seluruh area tertutup antara `yTopRail` dan $y_{\text{env}}(x)$ dengan jaring **Hexagonal / Spiderweb Tulle** (`elevation: 0.22`), sementara siluet motif botani secara otomatis melubangi jaring di baliknya (`knockoutBelow: true`).

### 3.2 Mode 2: `Insertion / Galloon Band` (Referensi Gambar 3)
1. **Symmetric Top & Bottom Architectural Borders:**
   - Memasang dua pita batas lurus yang identik di tepi atas dan tepi bawah (pilihan motif tepi: *Fan Shell Rail*, *Diamond Chevron Rail*, atau *Scalloped Picot Rail*).
2. **Rhythmic Central Floral Repetition & Gap-Filling Tendrils:**
   - Mengulang rumpun botani utama di zona tengah pita.
   - Menghitung **Toroidal Distance Transform** dari seluruh motif yang terpasang; pada area kosong dengan jarak $> R_{\text{gap}}$, sistem menumbuhkan **sulur spiral *clothoid* dan bunga 5-kelopak kecil** secara otomatis sehingga kepadatan renda merata dari ujung ke ujung.
3. **Full-Band Bobbinet Net (`layerRole: 'fond'`):**
   - Jaring *diamond/hexagonal bobbinet* penuh merentang dari rel atas ke rel bawah dengan titik simpul (*bobbinet dots*) dan *Auto-Knockout* penuh di balik seluruh bunga.

### 3.3 Mode 3: `2D All-Over Botanical Lace`
- Mengintegrasikan motif botani hasil ekstraksi langsung ke dalam mesin **2D Toroidal Poisson-Disk (`torusPoisson.ts`)** dari V5 dengan *9-cell wrap*, penghubung sulur *ogee*, dan latar jaring *Chantilly/Guipure* kontinu.

---

## 4. BAGIAN 4: Schema, Web Worker, & Studio UI (`BotanicalStudioDrawer.tsx`)

### 4.1 Ekstensi Schema & Persistence (`schema.ts` & `persistence.ts`)
Tambahkan tipe node baru `BotanicalMotifNode` yang kompatibel penuh dengan `SemanticCompositor`, `SpatialIndex`, `Transform Gizmo`, dan `WebGL2 PBR`:
```typescript
export interface BotanicalExtractionParams {
  paperNormalize: boolean;       // Default: true
  denoiseStrength: number;       // 0..1 (default: 0.45)
  foxingRemoval: number;         // 0..1 (default: 0.50)
  autoRemoveCaption: boolean;    // Default: true
  extractionMode: 'engrave-bw' | 'lace-thread';
  inkThreshold: number;          // 0..1 (default: 0.52)
  lineCrispness: number;         // 0..1 (XDoG weight, default: 0.70)
  inkwashDepth: number;          // 0.3..2.5 (gamma core, default: 1.15)
  threadPitchPx: number;         // 3..12 px (untuk mode 'lace-thread', default: 5)
  cordonnetWidthPx: number;      // 0..10 px (default: 3.5)
  transparentBg: boolean;        // Default: true
}

export interface BotanicalMotifNode extends BaseSceneNode {
  type: 'botanical-motif';
  sourceDataUrl: string;         // Gambar input terkompresi (maks 2048px)
  extraction: BotanicalExtractionParams;
  // Hasil raster ter-cache dari worker (tidak perlu disimpan di JSON jika bisa diregenerate, atau disimpan untuk instant load)
  cachedColorDataUrl?: string;
  cachedElevationDataUrl?: string;
  cachedSilhouettePolygon?: Point[][]; // Dipakai oleh Clipper2 Top-Down Bake & SVG Export!
  width: number;
  height: number;
}

```

* **Clipper2 & SVG Export Integration:** `cachedSilhouettePolygon` (dan kontur vektor hasil *Marching Squares* pada mode `engrave-bw`) memungkinkan `bakeTopDownKnockout` dan `exportCleanClippedSvg` bekerja mulus pada `BotanicalMotifNode` tanpa kehilangan presisi vektor!

### 4.2 Dedicated Image Processing Worker (`src/workers/botanicalWorker.ts`)

* Mengelola antrean *latest-wins* (membatalkan job lama otomatis saat pengguna menggeser slider).
* Menggunakan `Transferable` `ArrayBuffer` untuk mengirim piksel hasil (`colorBuffer`, `elevationBuffer`, `silhouetteMask`) tanpa *memory copy* berlebih.

### 4.3 UI Studio: `Botanical Studio` Tab / Drawer (`src/ui/BotanicalStudioDrawer.tsx`)

Tambahkan tombol **`Botanical Extract`** di **ActivityRail** (ikon daun/ukiran `Leaf`):

1. **Dropzone & Sample Library:** Drag-and-drop gambar PNG/JPG/WebP (hingga 4K, otomatis *downscale* aman ke max `2048px`), ditambah 2 sampel bawaan (*Color Orchid Lithograph* & *B&W Botanical Study*) untuk uji instan 1-klik.
2. **Step 1 — Scan Cleanup & Engrave/Inkwash Controls:**
* Switcher: `B&W Engrave / Inkwash` | `Lace Thread Motif`
* `<FillSlider>`: `Denoise & Foxing`, `Ink Threshold`, `Line Crispness (XDoG)`, `Inkwash Shadow Depth`, serta `Thread Pitch` & `Cordonnet Width` (saat mode `Lace Thread`).
* Toggle: `Auto-Remove Caption` & `Transparent Background`.
* Tombol Ekspor Langsung (tanpa wajib bikin renda): **`Export Engrave PNG`** & **`Export Vector SVG`**.


3. **Step 2 — Frame Into Seamless Lace (1-Klik):**
* Switcher Arsitektur: `None (Motif Only)` | `1D Scalloped Trim` | `1D Insertion Band` | `2D All-Over Lace`
* `<FillSlider>`: `Repeat Count (k)`, `Scallop Margin`, `Filler Tendrils`, `Ground Net Scale`, `Knockout Gap`.
* Tombol **`Insert Into Canvas`** / **`Bake to Editable Layers`** (menghasilkan grup semantik `[Fond] Ground Net`, `[Motif] Botanical Clusters`, `[Motif] Scallop & Rails`, `[Hole] Openwork` yang bisa langsung diedit dan dilihat dalam 3D PBR!).



---

## 5. Unit Tests & Live Playwright Verification

1. **Unit Tests (`src/engine/__tests__/botanicalExtractor.test.ts`):**
* Uji `scanCleaner`: verifikasi latar kertas kuning + bintik *foxing* + teks bawah terhapus bersih menjadi putih (`L* > 0.96`), sementara kelopak bunga dan daun tetap utuh.
* Uji `engraveExtractor`: verifikasi output deterministik, zero `NaN`, siluet tertutup valid untuk `SemanticCompositor` (`knockoutBelow: true`), dan profil elevasi 3-tingkat (`Fond 0.22`, `Hatch 0.55`, `Cordonnet 1.0`).
* Uji `imageToLace`: verifikasi `Scalloped Edge Trim` menghasilkan kurva *scallop* bawah yang kontinu periodik ($|y_{\text{env}}(0) - y_{\text{env}}(W)| < 10^{-4}$), dan `Insertion Band` memiliki rel atas & bawah simetris.


2. **Live Playwright QA (`1440×900` & `1280×720` — 0 console/page/WebGL errors):**
* Uji unggah gambar botani berwarna berlatar krem + teks bawah $\rightarrow$ verifikasi konversi bersih ke `B&W Engrave / Inkwash` dan ekspor SVG/PNG.
* Uji konversi ke `1D Scalloped Trim` (seperti Gambar 2) dan `1D Insertion Band` (seperti Gambar 3) $\rightarrow$ verifikasi jaring `Fond` terpotong otomatis di balik bunga (`Auto-Knockout`), uji `Offset 50%` tanpa patahan sambungan, dan inspeksi hasil 3D PBR *Sheer Lace*.



```
