# MASTER TECHNICAL SPECIFICATION: LACE ATELIER (v1.0)

**Aplikasi Web Profesional untuk Desain Seamless Lace Trim, Vector Pattern, & Real-Time PBR Texture Synthesis dengan 3D Garment Viewport**

---

## 0. Protokol Eksekusi Orchestrator (Wajib Dipatuhi)

Dokumen ini adalah *Single Source of Truth* untuk pembangunan **Lace Atelier** secara bertahap lintas 4 Milestone. Orchestrator/Coding Agent wajib mematuhi aturan berikut di setiap milestone:

1. **Milestone Gating Ketat:** Kerjakan **hanya** milestone yang sedang diperintahkan. Dilarang menulis kode *stub* kosong, `TODO`, atau fungsionalitas setengah jadi untuk milestone berikutnya.
2. **Strict TypeScript & Zero-Warning Build:** Aktifkan `"strict": true`, `"noUnusedLocals": true`, dan `"noImplicitAny": true` di `tsconfig.json`. Setiap milestone baru dianggap selesai setelah `npx tsc --noEmit`, `npm run build`, dan seluruh *unit test* geometri lulus tanpa error.
3. **Verifikasi Dependensi Sebelum Instalasi:** Pastikan versi paket kompatibel dengan Vite + React + TypeScript sebelum memodifikasi `package.json`. Gunakan abstraksi antarmuka (*interface*) untuk library eksternal kritis (seperti *Boolean Solver*).
4. **Decoupled Architecture Rule:** React hanya bertanggung jawab atas UI (*chrome*). Seluruh *render loop* kanvas 2D, *hit-testing*, *tool state machine*, kalkulasi geometri, dan *WebGL2 shader pipeline* wajib hidup di luar siklus *re-render* React (Pure TypeScript di `src/engine/` dan `src/gpu/`).
5. **Plain Serializable State Rule:** Dilarang menyimpan instance `Map`, `Set`, `HTMLElement`, atau class ber-method di dalam `DocumentState`. Gunakan murni `Record<string, T>`, array, string, number, dan boolean agar *Immer patches*, *IndexedDB auto-save*, dan ekspor `.laceproj` berjalan deterministik tanpa *custom reviver*.

---

## 1. Arsitektur Sistem & Tech Stack Terkunci

### 1.1 Alur Data & Pemisahan Layer

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                     UI CHROME LAYER (React + Tailwind)                     │
│  Toolbar | Layer Tree | Inspector | SplitWorkspace | CommandPalette | Bar  │
└────────────────▲──────────────────────────────────────────┬────────────────┘
                 │ Throttled UI Snapshots (Zustand)         │ Typed Commands
┌────────────────┴──────────────────────────────────────────▼────────────────┐
│                      CORE ENGINE (Pure TypeScript)                         │
│  ┌──────────────────┐  ┌────────────────────┐  ┌────────────────────────┐  │
│  │ DocumentStore    │◄─┤ HistoryManager     │◄─┤ ToolFSM & PointerInput │  │
│  │ (Normalized Flat)│  │ (Immer Patches)    │  │ (setPointerCapture)    │  │
│  └────────┬─────────┘  └────────────────────┘  └────────────────────────┘  │
│           │            ┌────────────────────┐  ┌────────────────────────┐  │
│           ├───────────►│ SpatialIndex       │  │ Geometry & Procedural  │  │
│           │            │ (RBush R-Tree)     │  │ (Bezier/Clipper2/LUT)  │  │
│           │            └────────────────────┘  └────────────────────────┘  │
│           ▼                                                                │
│  ┌──────────────────┐   Dirty Flag + rAF Throttle                          │
│  │ Viewport2D       │─────────────────────────────────────────┐            │
│  │ (Canvas2D + DPR) │                                         │            │
│  └──────────────────┘                                         ▼            │
└───────────────────────────────────────────────────┬────────────────────────┘
                                                    │ Offscreen Master Tile
┌───────────────────────────────────────────────────▼────────────────────────┐
│           GPU PBR PIPELINE (WebGL2 Offscreen Ping-Pong FBOs)               │
│  Pass 1: Elevation/Mask → Pass 2: Toroidal JFA SDF → Pass 3: Thread Height │
│  → Pass 4: Scharr Normal & Pseudo-AO → Pass 5: Edge Alpha Dilation         │
└─────────────────────────┬──────────────────────────────┬───────────────────┘
                          │ GPU CanvasTexture Transfer   │ ReadPixels / FastPNG
                          ▼                              ▼
┌─────────────────────────────────────────┐  ┌───────────────────────────────┐
│   3D GARMENT VIEWPORT (Three.js)        │  │  EXPORT ENGINE                │
│   Procedural Ruffled Skirt + Overhang   │  │  4K PBR ZIP (8/16-bit) +      │
│   Hem Trim + GLB/OBJ Drop-In + Lighting │  │  Clean Clipped SVG + Clipboard│
└─────────────────────────────────────────┘  └───────────────────────────────┘

```

### 1.2 Tech Stack

| Kategori | Paket / Teknologi | Peran & Alasan Teknis |
| --- | --- | --- |
| **Core & Build** | Vite, React, TypeScript (strict), Tailwind CSS, `lucide-react` | Build instan, HMR cepat untuk GLSL shader, UI modular dengan ikon konsisten. |
| **State & History** | `zustand`, `immer` (`enablePatches()`) | Selektor UI presisi + *structural sharing* untuk Undo/Redo berbasis *delta patch*. |
| **Spatial Index** | `rbush`, `@types/rbush` | R-Tree untuk *hit-testing*, seleksi *marquee*, dan *snapping* dalam kompleksitas $O(\log N)$. |
| **Exact Boolean** | `clipper2-js` (di balik antarmuka `IBooleanSolver`) | Operasi Boolean deterministik pada poligon adaptif tanpa bug *self-intersection* dan tanpa masalah konfigurasi WASM bundler. |
| **3D Viewport** | `three`, `@types/three` | *Procedural ruffled skirt*, *orbit controls*, *PMREM studio lighting*, dan *GLB/OBJ loader*. |
| **PBR Compute** | Native **WebGL2** (`#version 300 es`) | Kontrol penuh atas *ping-pong FBO*, `RGBA16F`, dan *Toroidal Jump Flooding SDF*. |
| **Export & Storage** | `jszip`, `fast-png`, `idb-keyval` | Paket tekstur `.zip`, enkoder PNG 16-bit *grayscale* asli untuk *Height Map*, dan *auto-save* IndexedDB. |
| **Testing** | `vitest` | *Unit testing* wajib untuk matematika Bezier, matriks simetri, *Undo/Redo coalescing*, dan *Arc-Length LUT*. |

---

## 2. Canonical Data Model & Kontrak TypeScript

Seluruh tipe inti didefinisikan di `src/engine/document/schema.ts`.

```typescript
export type NodeId = string;
export type HandleMode = 'corner' | 'mirrored' | 'asymmetric' | 'auto-smooth';
export type BooleanOp = 'add' | 'subtract' | 'intersect' | 'exclude';
export type SymmetryMode =
  | 'none'
  | 'frieze-p1'     // 1D Horizontal repeat
  | 'frieze-p1m1'   // 1D Horizontal repeat + vertical mirror center (Scallop default)
  | 'frieze-p11g'   // 1D Horizontal glide reflection
  | 'wall-p1'       // 2D Grid repeat
  | 'wall-p2mm'     // 2D 4-quadrant mirror
  | 'wall-p4m'      // 2D 8-way kaleidoscope square
  | 'wall-halfdrop';// 2D Half-drop / brick offset

export interface Vec2 {
  x: number;
  y: number;
}

export interface BezierAnchor {
  id: string;
  pos: Vec2;
  /** Offset RELATIF terhadap pos (bukan koordinat absolut) */
  handleIn: Vec2;
  handleOut: Vec2;
  mode: HandleMode;
}

export interface Transform2D {
  x: number;
  y: number;
  rotation: number; // radian
  scaleX: number;
  scaleY: number;
}

export interface NodeStyle {
  fillEnabled: boolean;
  fillColor: string;      // Hex, default '#F5F0E6' (ivory lace)
  strokeEnabled: boolean;
  strokeColor: string;
  strokeWidth: number;    // Dalam satuan Tile Space
  strokeCap: 'round' | 'butt' | 'square';
  strokeJoin: 'round' | 'miter' | 'bevel';
  opacity: number;        // 0..1
  /** Ketinggian lapisan pada Height Map PBR (0.0 .. 1.0) */
  elevation: number;
  /** Profil penampang benang: 0 = datar, 1 = membulat penuh */
  threadRoundness: number;
}

export interface BaseSceneNode {
  id: NodeId;
  name: string;
  parentId: NodeId | null;
  visible: boolean;
  locked: boolean;
  booleanOp: BooleanOp;
  transform: Transform2D;
  style: NodeStyle;
}

export interface PathNode extends BaseSceneNode {
  type: 'path';
  closed: boolean;
  anchors: BezierAnchor[];
  /** Mendukung compound path (misal hasil import SVG atau Bake Boolean) */
  subPaths?: { closed: boolean; anchors: BezierAnchor[] }[];
}

export interface GroupNode extends BaseSceneNode {
  type: 'group';
  childIds: NodeId[];
  expanded: boolean;
}

export interface ScallopNode extends BaseSceneNode {
  type: 'procedural-scallop';
  params: {
    archCount: number;       // 1..16 per tile width
    yBaseline: number;       // Posisi vertikal di Tile Space (0..tileHeight)
    archDepth: number;       // Kedalaman lengkungan
    cuspSharpness: number;   // 0..1 (kelancipan lembah antar-busur)
    borderWidth: number;     // Ketebalan bingkai luar
    doubleBorder: boolean;
    doubleBorderGap: number;
    fillBodyAbove: boolean;  // Mengisi area kain di atas garis scallop
  };
}

export interface TulleNode extends BaseSceneNode {
  type: 'procedural-tulle';
  params: {
    pattern: 'hex' | 'diamond' | 'square';
    cellSize: number;        // 8..128 px tile space
    threadWidth: number;     // 0.5..8 px
    rotationDeg: number;
    /** ID PathNode opsional yang memotong area jaring tulle */
    clipPathId: NodeId | null;
  };
}

export interface PathStampNode extends BaseSceneNode {
  type: 'procedural-stamp';
  params: {
    targetPathId: NodeId;
    stampKind: 'picot' | 'pearl' | 'eyelet' | 'custom-svg';
    customStampPaths?: { closed: boolean; anchors: BezierAnchor[] }[];
    spacing: number;         // Jarak antar stamp dalam satuan arc-length
    stampSize: number;
    normalOffset: number;    // Geser keluar/masuk sepanjang vektor normal kurva
    alignToTangent: boolean;
    scaleTaperEnds: number;  // 0..1 mengecil di kedua ujung kurva
    alternateFlip: boolean;
  };
}

export type SceneNode = PathNode | GroupNode | ScallopNode | TulleNode | PathStampNode;

export interface SymmetryConfig {
  mode: SymmetryMode;
  showAxes: boolean;
  previewTilesX: number;     // Default 5 untuk Frieze, 3 untuk Wallpaper
  previewTilesY: number;     // Default 1 untuk Frieze, 3 untuk Wallpaper
  ghostOpacity: number;      // Default 0.65 agar Master Tile mudah dibedakan
}

export interface PBRConfig {
  previewResolution: 512 | 1024;
  bevelRadiusPx: number;     // Radius SDF untuk ketebalan benang (default 12)
  weaveScale: number;        // Frekuensi micro-weave noise
  weaveIntensity: number;    // 0..1
  normalStrength: number;    // 0.1..10.0
  normalFormat: 'opengl' | 'directx';
  aoStrength: number;        // 0..1
  aoRadiusPx: number;        // 2..32
  dilationPx: number;        // 0..24 (bleed padding anti-mipmap halo)
  baseColorHex: string;      // Warna tint akhir benang renda
  roughnessBase: number;     // 0.2..1.0
  sheenIntensity: number;    // 0..1
}

export interface DocumentState {
  schemaVersion: 1;
  id: string;
  name: string;
  tileWidth: number;         // Default 1024 (Tile Space kanonik)
  tileHeight: number;        // Default 512 (untuk trim 2:1) atau 1024 (1:1)
  rootIds: NodeId[];         // Urutan render bottom-to-top
  nodes: Record<NodeId, SceneNode>;
  symmetry: SymmetryConfig;
  pbr: PBRConfig;
}

```

### 2.1 Pemisahan Zona State

1. **Document State (`DocumentState`):** Masuk *Undo/Redo Stack* dan *IndexedDB Auto-Save*.
2. **Ephemeral State (`EphemeralState`):** Kursor aktif, *rubber-band Bezier preview*, garis *snap guide*, kotak *marquee*, dan daftar `selectedIds` sementara saat dragging. **Tidak masuk Undo Stack.**
3. **Viewport State (`ViewportState`):** `camera2D: { panX, panY, zoom }`, `activeTool`, `snapConfig`, `viewport3DChannel` (`final | alpha | normal | height | ao`), `skirtParams`. **Tidak masuk Undo Stack** (menekan `Ctrl+Z` dilarang mengubah posisi kamera).

---

## 3. Spesifikasi Matematis & Algoritma Inti

Seluruh algoritma di bawah ini wajib diimplementasikan secara eksak di `src/engine/geometry/` dan `src/gpu/shaders/`.

### 3.1 Sistem 3 Ruang Koordinat

* **Tile Space:** $p_{\text{tile}} \in [0, W] \times [0, H]$. Semua `BezierAnchor.pos` dan parameter geometri disimpan di sini.
* **World Space:** Sama dengan skala Tile Space, di mana Master Tile menempati $[0, W] \times [0, H]$ dan salinan tiling menempati $[k_x W, (k_x+1)W] \times [k_y H, (k_y+1)H]$.
* **Screen Space:**

$$p_{\text{screen}} = (p_{\text{world}} \cdot \text{zoom}) + \text{pan}, \qquad p_{\text{world}} = \frac{p_{\text{screen}} - \text{pan}}{\text{zoom}}$$



Semua radius *hit-test* (`hitRadiusScreen = 9px`) dikonversi ke World Space menggunakan $r_{\text{world}} = r_{\text{screen}} / \text{zoom}$ agar kenyamanan klik identik di zoom `10%` maupun `3200%`.

### 3.2 Matriks Simetri Frieze & Wallpaper + 9-Cell Ghosting

Setiap mode simetri mengembalikan daftar matriks transformasi afin $3\times 3$ lokal $M_k$ dalam *Master Tile* $[0, W]\times[0, H]$:

* `frieze-p1`: $\{I\}$
* `frieze-p1m1`: $\{I,\; T(W, 0) \cdot S(-1, 1)\}$ (cermin terhadap $x = W/2$)
* `frieze-p11g`: $\{I,\; T(W/2, H) \cdot S(1, -1)\}$ (dibungkus modulo $W$ pada sumbu $X$)
* `wall-p2mm`: $\{I,\; M_x,\; M_y,\; M_x M_y\}$ dengan cermin di $x = W/2$ dan $y = H/2$
* `wall-p4m` (khusus $W = H$): 8 elemen grup dihedral $D_4$ berpusat di $(W/2, H/2)$ (rotasi $0^\circ, 90^\circ, 180^\circ, 270^\circ$ dikombinasikan dengan refleksi $x \leftrightarrow y$)
* `wall-halfdrop`: Salinan pada baris $k_y$ ganjil mendapatkan translasi ekstra $\Delta x = 0.5 W$.

**Non-Destructive 9-Cell Wrap-Around:**
Saat meraster *Master Tile* untuk WebGL2 maupun merender pratinjau 2D, setiap bentuk setelah transformasi simetri $M_k$ dicek *bounding box*-nya. Jika melampaui $[0, W]$ (pada mode Frieze & Wallpaper) atau $[0, H]$ (khusus mode Wallpaper), sistem menggambar ulang bentuk tersebut dengan offset translasi $(\Delta x, \Delta y) \in \{-W, 0, +W\} \times \{-H, 0, +H\}$ (untuk Frieze, $\Delta y = 0$ saja). Geometri asli tidak pernah terpotong.

### 3.3 Direct Segment Dragging (Cubic Bezier)

Untuk segmen Cubic Bezier $B(t) = (1-t)^3 P_0 + b_1(t) P_1 + b_2(t) P_2 + t^3 P_3$ di mana $b_1(t) = 3(1-t)^2 t$ dan $b_2(t) = 3(1-t) t^2$:
Ketika pengguna mengklik badan kurva pada parameter terdekat $t^*$ (di-clamp ke $[0.1, 0.9]$ untuk mencegah ledakan *handle*) dan menarik sebesar $\Delta = (\Delta x, \Delta y)$, perbarui kedua *control point* dengan solusi norma-minimum eksak:


$$D = b_1(t^*)^2 + b_2(t^*)^2, \qquad P_1^{\text{new}} = P_1^{\text{orig}} + \frac{b_1(t^*)}{D}\,\Delta, \qquad P_2^{\text{new}} = P_2^{\text{orig}} + \frac{b_2(t^*)}{D}\,\Delta$$


Ini menjamin $B_{\text{new}}(t^*) = B_{\text{orig}}(t^*) + \Delta$ secara persis sehingga kurva selalu menempel di ujung kursor mouse.

### 3.4 Curvature Tool (Centripetal Catmull-Rom ke Cubic Bezier)

Untuk 4 titik berurutan $P_{i-1}, P_i, P_{i+1}, P_{i+2}$ (dengan titik virtual cermin pada ujung kurva terbuka: $P_{-1} = 2P_0 - P_1$), hitung panjang tali berakar ($\alpha = 0.5$):


$$d_1 = \Vert{}P_i - P_{i-1}\Vert{}^{0.5}, \quad d_2 = \Vert{}P_{i+1} - P_i\Vert{}^{0.5}, \quad d_3 = \Vert{}P_{i+2} - P_{i+1}\Vert{}^{0.5}$$


Jika $d_1, d_2, d_3 > 10^{-4}$, *control point* absolut $C_1$ (outgoing dari $P_i$) dan $C_2$ (incoming ke $P_{i+1}$) dihitung tertutup:


$$C_1 = \frac{d_1^2 P_{i+1} - d_2^2 P_{i-1} + (2d_1^2 + 3d_1 d_2 + d_2^2) P_i}{3 d_1 (d_1 + d_2)}$$

$$C_2 = \frac{d_3^2 P_i - d_2^2 P_{i+2} + (2d_3^2 + 3d_3 d_2 + d_2^2) P_{i+1}}{3 d_3 (d_3 + d_2)}$$


Simpan `handleOut = C_1 - P_i` dan `handleIn = C_2 - P_{i+1}`. Metode ini menjamin kelengkungan mulus tanpa *overshoot* atau *self-intersection* pada sudut rapat.

### 3.5 Lazy Mouse Stabilizer & Curve Fitting

* **Pulled-String Stabilizer:** Diberikan posisi kursor baru $C_t$, posisi kuas sebelumnya $P_{t-1}$, dan radius tali $r \ge 0$: jika $\Vert{}C_t - P_{t-1}\Vert{} > r$, maka

$$P_t = C_t - r \cdot \frac{C_t - P_{t-1}}{\Vert{}C_t - P_{t-1}\Vert{}}$$



Jika $\le r$, $P_t = P_{t-1}$.
* **Simplifikasi & Fitting:** Saat `pointerup`, array titik $P_0 \dots P_m$ disederhanakan dengan **Ramer-Douglas-Peucker** ($\epsilon = 1.5\text{ px}$), kemudian dikonversi ke *Cubic Bezier* menggunakan **Philip Schneider’s Curve Fitting Algorithm** (deteksi sudut tajam via *dot product* $< \cos(60^\circ)$ lalu iterasi *Newton-Raphson reparameterization* dengan toleransi error $\le 2.0\text{ px}$).

### 3.6 Arc-Length Parameterization (LUT untuk Path Stamp / Picot)

Untuk setiap segmen Cubic Bezier, lakukan subdivisi adaptif atau sampling 32 langkah untuk membangun *Lookup Table* kumulatif $(t_k, s_k)$ hingga total panjang kurva $L$. Untuk mencari titik pada jarak seragam $s \in [0, L]$, lakukan *binary search* pada LUT + interpolasi linear untuk mendapatkan $t(s)$, lalu evaluasi posisi $B(t)$, vektor tangen satuan $\vec{T}(t) = \frac{B'(t)}{\Vert{}B'(t)\Vert{}}$, dan vektor normal satuan $\vec{N}(t) = (-T_y, T_x)$.

### 3.7 GPU PBR Pipeline (5 Pass WebGL2 `#version 300 es`)

**Konvensi Koordinat Kritis:** Saat mengunggah *Offscreen Canvas2D* ke WebGL2, wajib panggil `gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)` sehingga `v = 1.0` adalah atas gambar dan `v = 0.0` adalah bawah gambar. Saat mengekspor dengan `gl.readPixels`, balik baris Y secara vertikal sebelum ditulis ke PNG.

1. **Pass 1 — Layered Raster & Elevation (`RGBA16F`):**
Rasterisasi Canvas2D offscreen menghasilkan dua input (atau *multi-pass* per grup elevasi): `uMaskTex` (`R = alpha`, `G = elevation [0..1]`, `B = roundness [0..1]`, `A = 1`) dan `uColorTex` (`RGB = albedo`, `A = alpha`). Layer dengan `booleanOp === 'subtract'` menggunakan `globalCompositeOperation = 'destination-out'` agar lubang langsung menembus *alpha* dan *elevation* secara real-time di 60 FPS.
2. **Pass 2 — Toroidal Jump Flooding Algorithm (JFA SDF):**
* *Inisialisasi (`jfaSeed.frag`):*
* Untuk **Interior SDF** (bevel benang): piksel dengan `alpha < 0.5` menyimpan seed `vec2(uv)`, piksel benang (`alpha >= 0.5`) menyimpan `vec2(-1.0)`.
* Untuk **Exterior SDF** (dilation & pseudo-AO): kebalikannya (`alpha >= 0.5` menyimpan `uv`, sisanya `vec2(-1.0)`).


* *Iterasi (`jfaStep.frag`):* Dijalankan untuk `step = N/2, N/4, ..., 1` (plus 1 pass tambahan `step = 1`). Untuk setiap 9 tetangga `(dx, dy) ∈ {-1,0,1}^2`:
```glsl
vec2 sampleUV = uv + vec2(dx, dy) * stepUV;
if (uWrapX) sampleUV.x = fract(sampleUV.x);
if (uWrapY) sampleUV.y = fract(sampleUV.y);
if ((!uWrapX && (sampleUV.x < 0.0 || sampleUV.x > 1.0)) ||
    (!uWrapY && (sampleUV.y < 0.0 || sampleUV.y > 1.0))) continue;

vec2 seed = texture(uPrevJfa, sampleUV).xy;
if (seed.x < 0.0) continue;
vec2 d = abs(uv - seed);
if (uWrapX) d.x = min(d.x, 1.0 - d.x);
if (uWrapY) d.y = min(d.y, 1.0 - d.y);
// Skala aspek jika tileWidth != tileHeight
d *= vec2(uAspectX, uAspectY);
float distSq = dot(d, d);

```


Simpan `seed` dengan `distSq` terkecil.


3. **Pass 3 — Thread Bevel Height & Micro-Weave (`heightSynthesize.frag`):**
Diberikan jarak interior $d_{\text{px}}$ dari Pass 2 dan radius bevel $r$:

$$h_{\text{bevel}} = \sqrt{1 - \left(1 - \text{clamp}\left(\frac{d_{\text{px}}}{r}, 0, 1\right)\right)^2}$$



Gabungkan dengan elevasi layer $E$ dan *procedural anisotropic weave noise* $W(u,v) \in [-0.5, 0.5]$:

$$H(u,v) = \text{alpha} \cdot \left(E \cdot \text{mix}(1.0,\, h_{\text{bevel}},\, \text{roundness}) + \text{weaveIntensity} \cdot W(u,v) \cdot h_{\text{bevel}}\right)$$


4. **Pass 4 — Scharr Normal Map & Pseudo-AO (`normalAo.frag`):**
Gunakan kernel Scharr $3\times 3$ (dengan UV *wrap* sesuai `uWrapX / uWrapY`) untuk menghitung gradien $G_x = \partial H / \partial u$ dan $G_y = \partial H / \partial v$:

$$K_x = \frac{1}{32}\begin{bmatrix}-3 & 0 & 3\\ -10 & 0 & 10\\ -3 & 0 & 3\end{bmatrix}, \qquad K_y = \frac{1}{32}\begin{bmatrix}-3 & -10 & -3\\ 0 & 0 & 0\\ 3 & 10 & 3\end{bmatrix}$$


$$\vec{N}_{\text{OpenGL}} = \text{normalize}(-G_x \cdot s,\; -G_y \cdot s,\; 1.0), \qquad \vec{N}_{\text{DirectX}} = \text{normalize}(-G_x \cdot s,\; +G_y \cdot s,\; 1.0)$$



Encode ke RGB: `N * 0.5 + 0.5`.
**Pseudo-AO:** Hitung rata-rata *height* lokal dengan 8–16 sampel cincin (*ring samples*) beradius `aoRadiusPx`; area benang yang lebih rendah dari rata-rata sekitarnya (celah antar-sulur & bawah bordir) digelapkan secara proporsional.
5. **Pass 5 — Edge Alpha Dilation (`alphaDilate.frag`):**
Untuk piksel dengan `alpha < 0.01` yang memiliki jarak exterior SDF $\le \text{dilationPx}$, salin nilai warna `RGB` dari koordinat `exteriorSeed` (tetap mempertahankan `A = 0` pada Alpha Map, sementara *Albedo Map* terisi warna tepi benang agar bebas *dark halo* saat *mipmapping* di Blender/Three.js).

### 3.8 Procedural Ruffled Skirt & Overhang Lace Trim (Three.js)

Di `src/viewport3d/skirtGenerator.ts`, bangun dua `THREE.BufferGeometry` terindeks dengan $160$ segmen radial ($\theta \in [0, 2\pi]$) dan $40$ segmen vertikal ($v \in [0, 1]$ dari pinggang $y = H$ ke hem $y = 0$):


$$r(\theta, v) = R_{\text{top}} + (R_{\text{bottom}} - R_{\text{top}}) \cdot v + A \cdot v^{1.5} \cdot \left(\sin(n\theta) + 0.3\sin(2n\theta + \phi)\right)$$

* **Base Skirt Mesh:** Mencakup $v \in [0, 1]$, lengkap dengan opsi *satin hem band* pada $v \in [0.82, 1.0]$ (memungkinkan pratinjau langsung kombinasi warna *Porcelain White + Royal Violet Satin Band + Ivory/Gold Lace*).
* **Lace Trim Outline Mesh:** Mencakup $v \in [1 - h_{\text{trim}},\, 1 + h_{\text{overhang}}]$ (sebagian menempel di tepi rok dan sebagian menggantung bebas di bawah hem agar siluet *scallop* langsung terbaca jelas!), digeser keluar sepanjang vektor normal permukaan sebesar `+0.0025` unit agar bebas *z-fighting*.
* Pemetaan UV: $U = \frac{\theta}{2\pi} \cdot \text{repeatCount}$ (`RepeatWrapping`), $V = \frac{v - v_{\text{start}}}{v_{\text{end}} - v_{\text{start}}}$ (`ClampToEdgeWrapping`).
* Panggil `geometry.computeVertexNormals()` setelah seluruh posisi vertex dihitung.



---

## 4. Rencana Eksekusi Bertahap (4 Milestone)

---

### MILESTONE 1: Core Engine, Normalized Store, Undo/Redo, & 2D Symmetry Canvas

**Tujuan:** Membangun fondasi arsitektur yang kokoh, *Undo/Redo* tanpa kebocoran memori, *auto-save* IndexedDB, serta kanvas 2D berkecepatan tinggi dengan proyeksi simetri *Frieze/Wallpaper* dan *9-cell wrap-around*.

#### File yang Wajib Dibuat

```text
src/
├── main.tsx                           # Panggil enablePatches() dari immer sebelum render
├── engine/
│   ├── document/
│   │   ├── schema.ts                  # Seluruh tipe Section 2 + factory default document
│   │   ├── historyManager.ts          # Transaction Manager, Immer Patches, Coalescing (max 250)
│   │   ├── documentStore.ts           # Pure TS Document Engine + Event Emitter (dirty flags)
│   │   └── persistence.ts             # Debounced IndexedDB auto-save (1500ms) + recovery
│   ├── geometry/
│   │   ├── transform.ts               # Matriks 3x3, invert, applyPoint, bbox calculation
│   │   └── symmetry.ts                # Frieze (p1, p1m1, p11g) & Wallpaper (p1, p2mm, p4m, halfdrop) + 9-cell offsets
│   └── renderer/
│       └── viewport2d.ts              # High-DPI Canvas2D renderer (Master Tile, Ghosts, Grid, Symmetry Axes, Pan/Zoom)
├── store/
│   └── useAppStore.ts                 # Bridge Zustand ke DocumentStore + ViewportState
└── ui/
    ├── AppShell.tsx                   # Layout dasar 3-kolom (Toolbar kiri, Canvas tengah, Inspector kanan)
    ├── SymmetryInspector.tsx          # Kontrol Mode Simetri, Ukuran Tile (W×H), Axis toggle, Ghost opacity
    └── HistoryDebugBar.tsx            # Tombol Undo/Redo + label transaksi aktif + status Auto-Save

```

#### Spesifikasi Kritis Milestone 1

1. **`historyManager.ts`:**
* Implementasikan `beginTransaction(label, selectionBefore, coalesceKey?)`, `updateDraft(mutatorFn)`, `commitTransaction(selectionAfter)`, dan `abortTransaction()`.
* Jika `commitTransaction` memiliki `coalesceKey` yang identik dengan entri terakhir dan selisih waktu `< 400ms`, gabungkan `patches` dan pertahankan `inversePatches` awal.
* Jika mutasi menghasilkan `patches.length === 0`, jangan dorong entri kosong ke stack.
* Pintasan keyboard global: `Ctrl/Cmd+Z` (Undo), `Ctrl/Cmd+Shift+Z` & `Ctrl/Cmd+Y` (Redo).


2. **`viewport2d.ts`:**
* Navigasi standar industri: `Wheel` (zoom berpusat pada posisi kursor mouse), `Middle Mouse Drag` atau `Space + Left Drag` (pan), `Ctrl+0` (Fit Master Tile to Viewport).
* Render batas *Master Tile* dengan bingkai tegas, sumbu simetri dengan garis putus-putus berwarna subtil, dan proyeksi sel sekeliling (*5×1* untuk Frieze, *3×3* untuk Wallpaper) sesuai `ghostOpacity`.
* Sediakan 2–3 *test shape* atau tombol *Add Sample Motif* (seperti oval/busur dasar) yang dapat digeser bebas melintasi tepi *Master Tile* untuk memverifikasi *9-cell wrap-around* dan *Undo/Redo* sejak hari pertama.



#### Definition of Done (Verifikasi Milestone 1)

* [ ] `npx tsc --noEmit` dan `npm run build` lulus tanpa error.
* [ ] *Unit test* (`vitest`) lulus untuk: `symmetry.ts` (semua 7 mode simetri + *wrap-around*), `historyManager.ts` (commit, undo, redo, abort rollback, transaction coalescing, dan cap 250).
* [ ] Uji manual: Geser bentuk melewati tepi kanan *Master Tile* $\rightarrow$ otomatis muncul tersambung mulus di tepi kiri; tekan `Ctrl+Z` $\rightarrow$ kembali mulus dalam 1 langkah tanpa menggeser kamera; refresh browser $\rightarrow$ dokumen pulih otomatis dari IndexedDB.

---

### MILESTONE 2: Pro Curve Editor, Spatial Index, SVG Import, Hybrid Boolean, & Lace Generators

**Tujuan:** Membangun pengalaman menggambar dan mengedit kurva semulus Figma/Affinity Designer untuk pengguna mouse, mengimpor file `.svg` menjadi vektor yang bisa diedit penuh, melubangi tekstur secara *non-destructive* maupun *exact bake*, serta menghadirkan generator khusus renda.

#### File yang Wajib Dibuat / Diperbarui

```text
src/engine/
├── geometry/
│   ├── bezierMath.ts       # Evaluasi Cubic Bezier, derivative, nearestPoint(t), Direct Segment Drag, Split at t, Centripetal Catmull-Rom
│   ├── stabilizer.ts       # Lazy Mouse pulled-string, RDP simplification, Schneider Cubic Bezier fitting
│   ├── pathSampler.ts      # Arc-Length LUT, uniform sampling, tangent & normal vectors
│   ├── spatialIndex.ts     # RBush R-Tree wrapper (rebuild incremental, hitTestPath, hitTestAnchor, findSnapTargets)
│   ├── svgImporter.ts      # Parse SVG DOM -> flatten <g>/matrix transforms -> konversi rect/circle/ellipse/polygon/arc(A)/Q/S/T ke Canonical Cubic Bezier
│   ├── booleanSolver.ts    # Interface IBooleanSolver + implementasi Clipper2 (adaptive Bezier flattening -> union/diff/intersect/xor -> PathNode)
│   └── procedural.ts       # Generator geometri untuk ScallopNode, TulleNode, dan PathStampNode (menghasilkan subPaths siap render & export)
└── tools/
    ├── toolFSM.ts          # Base Tool Interface + PointerEvent router dengan setPointerCapture
    ├── selectTool.ts       # Select, Marquee, Transform Bounding Box (Move/Scale/Rotate), Direct Node Edit & Direct Segment Dragging
    ├── penTool.ts          # Classic Bezier Pen (rubber-band preview, Space move, Alt break, Shift 15° lock, close path snap)
    ├── curvatureTool.ts    # Klik-klik langsung menghasilkan kurva Centripetal Catmull-Rom mulus
    ├── brushTool.ts        # Freehand Vector Brush + Lazy Mouse visual ring + auto Bezier fit
    └── stampTool.ts        # Menempelkan/mengedit PathStampNode pada kurva yang diklik
src/ui/
├── ToolbarLeft.tsx         # Select (V), Node Edit (A), Pen (P), Curvature (C), Brush (B), Scallop, Tulle, Stamp, SVG Import
├── LayerPanel.tsx          # Drag-and-drop reorder, Group, Visibility, Lock, Boolean Op (+/-/∩/⊕), Elevation slider mini
└── NodeInspector.tsx       # Kontrol HandleMode (4 tipe), Style (Fill/Stroke/Elevation/Roundness), & parameter Scallop/Tulle/Stamp

```

#### Spesifikasi Kritis Milestone 2

1. **Snapping Engine (`spatialIndex.ts`):**
* *Magnetic snapping* (threshold `8px` screen space) ke: sumbu simetri ($x = W/2$, $y = H/2$), batas *Master Tile* ($x=0, W$; $y=0, H$), titik *anchor* lain, dan *grid* opsional. Tampilkan garis panduan magnetik berwarna cyan/magenta saat *snap* aktif.


2. **Kurva & Node Ergonomics:**
* Klik ganda pada badan segmen di mode *Node Edit* menyisipkan *anchor* baru persis di titik $t^*$ menggunakan *De Casteljau subdivision* (bentuk kurva tidak berubah sedikit pun).
* Menekan `Backspace`/`Delete` pada *anchor* terseleksi melakukan *curve-preserving heal* (memperpanjang handle tetangga secara proporsional) alih-alih memutus jalur.


3. **SVG Importer (`svgImporter.ts`):**
* Wajib mendukung *Drag-and-Drop* file `.svg` langsung ke kanvas dan tombol *Import SVG*.
* Normalisasi otomatis: skala *viewBox* SVG agar muat proporsional di `60%` ukuran *Master Tile* dan letakkan di tengah *Master Tile*, konversi seluruh *Elliptical Arc* (`A/a`) sesuai spesifikasi W3C SVG F.6.5 menjadi segmen *Cubic Bezier*, lalu bungkus menjadi satu `GroupNode` berisi `PathNode` yang sepenuhnya dapat diedit.


4. **Hybrid Boolean:**
* **Live (60 FPS):** Di `viewport2d.ts` dan rasterizer offscreen, layer dengan `booleanOp: 'subtract'` menggunakan `destination-out` pada *compositing buffer* sehingga lubang *eyelet* atau potongan *scallop* langsung terlihat real-time saat digeser.
* **Exact Vector Bake:** Tombol *Flatten Boolean* di toolbar/inspector memanggil `booleanSolver.ts` (`Clipper2`) untuk menggabungkan/memotong `selectedIds` secara permanen menjadi satu `PathNode` baru (tercatat sebagai 1 transaksi Undo).



#### Definition of Done (Verifikasi Milestone 2)

* [ ] `npx tsc --noEmit`, `npm run build`, dan seluruh *unit test* (`bezierMath`, `stabilizer`, `pathSampler`, `svgImporter`, `booleanSolver`, `procedural`) lulus.
* [ ] Uji manual: Drag-and-drop file `.svg` kompleks (dengan `<g transform>` dan kurva `A/C/Q`) $\rightarrow$ muncul utuh dan titik Bezier-nya dapat ditarik langsung (*Direct Segment Dragging*).
* [ ] Uji manual: Buat *Scallop Arch*, isi bagian atas dengan *Tulle Hex Netting*, tambahkan *Picot* sepanjang busur, lalu taruh lingkaran bertipe `Subtract` di tengahnya $\rightarrow$ lubang terpotong real-time di 60 FPS dan tetap ikut tersinkronisasi di seluruh *tiled preview*.

---

### MILESTONE 3: WebGL2 5-Pass PBR Pipeline & Live 3D Procedural Skirt Viewport

**Tujuan:** Mengubah hasil desain vektor 2D menjadi tekstur PBR lengkap (*Albedo, Alpha, Height, Normal, AO*) secara *real-time* di GPU, lalu menempelkannya langsung ke *generated mesh* rok bergelombang di panel 3D samping.

#### File yang Wajib Dibuat / Diperbarui

```text
src/gpu/
├── masterRasterizer.ts       # Meraster Master Tile (termasuk simetri, 9-cell wrap, boolean live, elevation & roundness channels) ke Offscreen Canvas2D
├── shaders/
│   ├── fullscreenQuad.vert   # Vertex shader #version 300 es shared
│   ├── jfaSeed.frag          # Seed Interior SDF & Exterior SDF
│   ├── jfaStep.frag          # Toroidal Jump Flooding (respects uWrapX / uWrapY)
│   ├── heightSynthesize.frag # Thread bevel profile + elevation + procedural weave noise
│   ├── normalAo.frag         # Scharr Normal (OpenGL/DirectX) + Ring-sampled Pseudo-AO
│   └── alphaDilate.frag      # Edge bleed padding untuk Albedo anti-mipmap-halo
└── pbrPipeline.ts            # WebGL2 context manager, ping-pong RGBA16F FBOs, EXT_color_buffer_float guard, transfer canvas outputs, disposal bersih
src/viewport3d/
├── skirtGenerator.ts         # Procedural ruffled skirt mesh + hem satin band + overhanging lace trim mesh
├── studioRig.ts              # 3-Point studio lighting, Backlight sheer rig, PMREM neutral environment
└── SkirtViewport.tsx         # Three.js component, OrbitControls, live CanvasTexture sync (debounced ~32ms saat drag), preset kamera & channel inspector
src/ui/
├── SplitWorkspace.tsx        # Resizable split-pane (2D Canvas Kiri | 3D Skirt Preview Kanan) + tombol collapse
└── PBRSkirtInspector.tsx     # Slider Bevel, Weave, Normal Strength, AO, Dilation, Preset Kain Rok (Porcelain White + Royal Violet, Ivory, Midnight Velvet), Slider Pleat Count & Repeat Count

```

#### Spesifikasi Kritis Milestone 3

1. **GPU Pipeline Reliability (`pbrPipeline.ts`):**
* Periksa `gl.getExtension('EXT_color_buffer_float')`. Jika tidak tersedia pada GPU lama, fallback otomatis ke `RGBA8` dengan encoding 16-bit koordinat seed `(lowByte, highByte)` agar aplikasi tidak pernah *blank* di mesin mana pun.
* Hindari CPU stall saat *live editing*: jangan panggil `gl.readPixels` pada setiap *frame*. Render hasil akhir tiap channel (`albedo`, `alpha`, `height`, `normal`, `ao`) ke 5 *small offscreen 2D transfer canvases* via `ctx.drawImage(webglCanvas, ...)` atau langsung jadikan `THREE.CanvasTexture` lalu set `texture.needsUpdate = true`.
* *Dirty-flag scheduling:* Pipeline hanya berjalan ulang ketika `DocumentStore` atau `PBRConfig` berubah, dengan *throttle* `~32ms` selama *continuous drag* dan 1 *final full-res pass* segera setelah `pointerup`.


2. **3D Skirt Viewport (`SkirtViewport.tsx`):**
* Sertakan preset kain bawaan langsung di panel 3D:
* **Aristocrat Porcelain (Default):** Rok *Porcelain White* (`#EAECEF`), lis satin *Deep Royal Violet* (`#4A3B8C`, roughness `0.28`), renda *Antique Ivory* (`#F4EFE6`).
* **Twilight Velvet:** Rok gelap matte (`#1E1B24`) untuk inspeksi kontras tepi *alpha* renda.
* **Blush Rococo:** Rok *Soft Blush Pink* (`#F2D7DC`) dengan lis *Cobalt Blue* (`#33489B`).


* **Camera Presets:** `Front Full`, `Hem Close-up` (fokus makro pada jahitan renda & normal map), dan `Backlight Sheer` (memperkuat *rim light* belakang untuk memeriksa lubang jaring *tulle*).
* **Channel Inspector:** Saklar cepat di pojok viewport 3D: `Final PBR`, `Alpha`, `Normal`, `Height`, `AO`, dan `Wireframe`.
* Wajib menangani `ResizeObserver` pada split-pane dan memanggil `.dispose()` untuk seluruh geometry, material, texture, dan renderer saat unmount (zero WebGL memory leak).



#### Definition of Done (Verifikasi Milestone 3)

* [ ] `npx tsc --noEmit` dan `npm run build` lulus tanpa error.
* [ ] Uji visual: Menggambar kurva atau menggeser lubang `Subtract` di panel 2D kiri langsung memperbarui siluet *overhanging lace*, tekstur benang timbul (*Normal Map*), dan transparansi pada rok 3D di panel kanan dalam `< 100ms`.
* [ ] Uji *seamless*: Pada mode `frieze-p1m1`, tidak ada garis patahan (*seam*) pada *Normal Map* maupun *Alpha Map* di titik sambungan $U = 0 / 1$ sekeliling rok 3D.
* [ ] Uji memori: Mengedit selama 5 menit dan mengganti ukuran resolusi preview `512 ↔ 1024` tidak memicu *WebGL context lost* atau peningkatan VRAM tak terkendali.

---

### MILESTONE 4: Production Export Engine, SVG Clipboard Interop, Custom 3D Drop-In, & Pro UX Polish

**Tujuan:** Melengkapi aplikasi dengan seluruh fitur alur kerja produksi nyata: ekspor paket PBR hingga 4K (termasuk Height 16-bit), ekspor `.svg` bersih terpotong rapi di batas *tile*, *copy-paste* SVG dengan software eksternal, impor *mesh* `.glb`/`.obj` asli pengguna ke viewport 3D, *Command Palette*, dan *Status Bar*.

#### File yang Wajib Dibuat / Diperbarui

```text
src/export/
├── exportManager.ts     # Render dedicated high-res pass (512/1024/2048/4096) via pbrPipeline -> readPixels -> PNG 8-bit & 16-bit (fast-png) -> JSZip bundle
├── svgExporter.ts       # Flatten simetri + 9-cell wrap + exact Clipper2 clip terhadap [0,0,W,H] -> Clean SVG 1.1 file
├── clipboardInterop.ts  # Ctrl+C / Ctrl+V dual MIME (application/x-lace-nodes+json & image/svg+xml)
└── projectIO.ts         # Save/Load file .laceproj (JSON terkompresi + validasi schemaVersion)
src/viewport3d/
└── customModelLoader.ts # GLTFLoader & OBJLoader drag-and-drop ke 3D Viewport + pemilih material slot untuk live lace binding
src/ui/
├── ExportModal.tsx      # Pemilihan resolusi (512..4096), channel checklist, OpenGL/DirectX toggle, 8/16-bit Height, preview estimasi ukuran, tombol Export ZIP / Export SVG
├── CommandPalette.tsx   # Modal Ctrl+K dengan fuzzy search semua aksi & shortcut
└── StatusBar.tsx        # Bar bawah ala Blender: hint modifier dinamis sesuai activeTool + koordinat kursor (Tile Space) + jumlah node + status VRAM/FPS

```

#### Spesifikasi Kritis Milestone 4

1. **4K Export & 16-bit Height PNG (`exportManager.ts`):**
* Saat mengekspor resolusi `2048` atau `4096`, buat *temporary offscreen render target* (jangan mengubah ukuran FBO *live preview*), jalankan 5 pass penuh, baca `Float32Array` dari Height FBO lalu kuantisasi ke `Uint16Array` (`0..65535`) dan encode dengan `fast-png` (`depth: 16, channels: 1`). Segera `.deleteFramebuffer()` / `.deleteTexture()` setelah selesai agar memori GPU langsung kembali normal.
* File di dalam `.zip`:
* `{projectName}_Albedo.png` (dengan *Edge Alpha Dilation* diterapkan)
* `{projectName}_Alpha.png` (8-bit grayscale)
* `{projectName}_Height.png` (8-bit atau 16-bit grayscale sesuai pilihan)
* `{projectName}_Normal_{OpenGL|DirectX}.png` (8-bit RGB)
* `{projectName}_AO.png` (8-bit grayscale)
* `{projectName}_Roughness.png` (8-bit grayscale)
* `{projectName}_metadata.json` (berisi dimensi tile, aspect ratio, dan konfigurasi PBR untuk referensi di Blender/Three.js).




2. **Clean Seamless SVG Exporter (`svgExporter.ts`):**
* Melakukan *flatten* seluruh proyeksi simetri dan *9-cell wrap-around*, menerapkan seluruh operasi `Subtract`/`Intersect` melalui `booleanSolver.ts`, lalu memotong (*clip*) hasil akhirnya secara presisi terhadap persegi panjang `viewBox="0 0 W H"`. File `.svg` hasil ekspor langsung siap pakai di Illustrator, Inkscape, maupun Blender (*Import SVG*).


3. **Custom `.GLB` / `.OBJ` Drop-In (`customModelLoader.ts`):**
* Pengguna dapat men-drag file `.glb` atau `.obj` (misalnya ekspor rok langsung dari Marvelous Designer/Blender) ke panel 3D Viewport.
* Aplikasi menampilkan *dropdown* daftar *mesh/material slot* dari file tersebut, lalu pengguna cukup memilih slot mana yang akan ditempeli material *Lace PBR live* sementara slot lain mempertahankan material aslinya.


4. **Pro UX Polish:**
* **Context-Aware Status Bar:** Berubah otomatis sesuai *active tool* (contoh Pen Tool: `Klik: Corner | Drag: Smooth | Alt: Patahkan Handle | Space: Geser Anchor | Shift: Kunci 15° | Enter/Esc: Selesai`).
* **Command Palette (`Ctrl+K`):** Akses cepat ke seluruh perintah (*Flatten Boolean, Convert Procedural to Path, Reset Camera, Center Selection, Export 4K PBR, Save .laceproj*).



#### Definition of Done (Verifikasi Milestone 4)

* [ ] `npx tsc --noEmit`, `npm run build`, dan seluruh *test suite* lulus tanpa satu pun error atau warning.
* [ ] Uji ekspor 4K: Mengekspor paket `.zip` 4096px menghasilkan 6 peta PBR valid (tanpa terbalik vertikal Y, tanpa *black halo* di tepi Alpha, dan *Height Map* 16-bit terbaca halus di Blender sebagai *Displacement*).
* [ ] Uji SVG Interop: Copy kurva dari Inkscape/Figma lalu `Ctrl+V` ke Lace Atelier berhasil menempelkan path editable; sebaliknya ekspor `.svg` terbuka mulus di browser/Blender tepat di dalam batas `viewBox`.
* [ ] Uji 3D Drop-In: Menyeret file `.glb` atau `.obj` ke viewport 3D berhasil merender model dan menempelkan tekstur renda *live* pada material slot yang dipilih.

---

## 5. Prompt Pemicu untuk Menjalankan Orchestrator per Milestone

Simpan dokumen di atas sebagai `SPEC.md` di root proyek, lalu jalankan orchestrator (Antigravity / Claude Code) secara berurutan menggunakan pola prompt berikut:

> **Prompt Milestone 1:**
> Baca `SPEC.md` secara menyeluruh. Eksekusi **hanya Milestone 1** dengan mematuhi seluruh aturan pada Section 0, kontrak data pada Section 2, dan matematika pada Section 3.1–3.2. Setelah semua file dan unit test (`vitest`) selesai, jalankan `npx tsc --noEmit`, `npm test`, dan `npm run build`, lalu verifikasi setiap item pada checklist *Definition of Done* Milestone 1 sebelum berhenti.

> **Prompt Milestone 2:**
> Baca `SPEC.md` dan periksa codebase Milestone 1 yang sudah ada. Eksekusi **hanya Milestone 2** (Section 3.3–3.6 dan spesifikasi Milestone 2). Jangan merusak kontrak data atau arsitektur Undo/Redo dari Milestone 1. Jalankan `npx tsc --noEmit`, `npm test`, dan `npm run build`, lalu laporkan status setiap item *Definition of Done* Milestone 2.

> **Prompt Milestone 3:**
> Baca `SPEC.md` dan integrasikan **Milestone 3** (WebGL2 5-Pass PBR Pipeline sesuai Section 3.7 dan Live 3D Procedural Skirt Viewport sesuai Section 3.8). Pastikan konvensi `UNPACK_FLIP_Y_WEBGL`, `EXT_color_buffer_float` fallback, dan pembersihan memori WebGL diterapkan dengan tepat. Verifikasi `npx tsc --noEmit`, `npm test`, dan `npm run build`.

> **Prompt Milestone 4:**
> Baca `SPEC.md` dan selesaikan **Milestone 4** (4K PBR ZIP + 16-bit Height Export, Clean Clipped SVG Export, SVG Clipboard Interop, Custom GLB/OBJ 3D Drop-In, `.laceproj` I/O, Command Palette, dan Status Bar). Pastikan semua build dan test suite lulus penuh sesuai checklist *Definition of Done* Milestone 4.