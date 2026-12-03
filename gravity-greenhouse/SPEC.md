# Gravity Greenhouse — Spesifikasi Arsitektur Teknis

## 1. Ringkasan Konsep Game

**Gravity Greenhouse** adalah game simulasi ekologi dan manajemen rumah kaca luar angkasa 3D berbasis browser yang dibangun dengan **Vite**, **TypeScript**, dan **Three.js** tanpa aset 3D eksternal. Seluruh objek (asteroid, flora, struktur, partikel, dan latar ruang angkasa) dibangkitkan secara prosedural menggunakan geometri *low-poly* dengan `flatShading`.

Premis mekanik inti:
- Pemain mengelola ekosistem tanaman di permukaan sebuah asteroid kecil yang mengorbit di dekat bintang.
- **Kamera terkunci menghadap garis batas siang-malam (*terminator*)**, sedangkan matahari (`DirectionalLight`) berada pada arah tetap di sisi kanan (`+X`).
- Alih-alih menggerakkan kamera mengelilingi planet, **pemain memutar asteroid secara manual** menggunakan *quaternion trackball* untuk mengatur paparan cahaya matahari pada setiap tile:
  - **Sunlit** (`solarExposure > 0.25`): intensitas cahaya tinggi, mendorong fotosintesis, namun mempercepat penguapan kelembapan (*moisture*).
  - **Twilight** (`-0.25 <= solarExposure <= 0.25`): zona seimbang di sekitar garis *terminator*, ideal untuk pertumbuhan stabil.
  - **Dark** (`solarExposure < -0.25`): sisi bayangan dingin, mengurangi penguapan dan memungkinkan kondensasi/pembentukan es kelembapan.

> **Rasional Desain (Fase 1 & Lintas Fase):** Mengunci kamera menghadap *terminator* dan menjadikan rotasi asteroid sebagai interaksi utama memisahkan peran visual dan mekanik secara tegas. Pemain langsung memahami hubungan sebab-akibat antara arah putaran asteroid dengan perubahan zona surya tiap tile secara real-time.

---

## 2. Stack Teknologi & Prinsip Rekayasa

- **Build Tool**: Vite (ES Modules, HMR cepat, *tree-shaking* produksi).
- **Bahasa**: TypeScript (`strict: true`, end-to-end type safety).
- **Render Engine**: Three.js (`WebGLRenderer`, `ACESFilmicToneMapping`, `PCFShadowMap`, `THREE.Timer`).
- **Aset**: 100% prosedural berbasis `BufferGeometry`, `IcosahedronGeometry`, dan material PBR `MeshStandardMaterial({ flatShading: true })`.
- **UI/HUD**: DOM HTML/CSS ringan berlapis di atas `<canvas>` dengan pemisahan state yang jelas antara simulasi dan tampilan.

---

## 3. Arsitektur Modular (`src/`)

Struktur direktori dirancang dengan prinsip *separation of concerns* (SOLID) agar setiap fase pengembangan dapat ditambahkan tanpa merombak fondasi sebelumnya:

```text
gravity-greenhouse/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── SPEC.md
└── src/
    ├── main.ts                      # Entry point & dependency wiring
    ├── style.css                    # Styling viewport penuh & HUD inspektor
    ├── core/
    │   ├── Engine.ts                # Renderer, Scene, Camera terkunci, Lighting, Main Loop
    │   ├── TrackballRotator.ts      # Rotasi asteroid berbasis quaternion trackball + zoom
    │   └── TilePicker.ts            # Raycasting hover & click dengan pemisahan drag vs click
    ├── world/
    │   ├── AsteroidBuilder.ts           # Geometri Icosahedron detail 2, displacement, adjacency graph
    │   ├── AsteroidSurfaceVisualizer.ts # Pewarnaan vertex dinamis (Natural, Moisture, Temp, Nutrients)
    │   ├── FloraRenderer.ts             # Geometri flora prosedural low-poly (3 InstancedMesh)
    │   ├── TileHighlightOverlay.ts      # Visual highlight hover & selected anti z-fighting
    │   └── Starfield.ts                 # Latar belakang starfield prosedural berbasis Points
    ├── simulation/
    │   ├── types.ts                     # Kontrak tipe data Tile, Flora, Inventory, Snapshot
    │   ├── FloraCatalog.ts              # Definisi 3 spesies (Sunbloom, Twilight Moss, Frost Fern)
    │   ├── SolarSimulation.ts           # Kalkulasi solarExposure & klasifikasi zona surya
    │   ├── EnvironmentSimulation.ts     # Dinamika suhu, evaporasi, kondensasi es, difusi, & nutrien
    │   └── FloraSimulation.ts           # Pertumbuhan, stres, panen, & penyebaran benih ke tetangga
    └── ui/
        └── TileInspectorHud.ts          # HUD inspektor, tanam/panen, seed dock, & kontrol simulasi
```

### Diagram Arsitektur & Alur Data

```mermaid
flowchart LR
    Input["Pointer & Wheel Input"] --> Rotator["core/TrackballRotator"]
    Input --> Picker["core/TilePicker"]

    Rotator -->|"quaternion premultiply & zoom"| Engine["core/Engine"]
    Engine -->|"asteroidQuaternion & dt"| Sim["simulation/SolarSimulation"]

    Builder["world/AsteroidBuilder"] -->|"Mesh + TileData[] + Adjacency"| Engine
    Builder -->|"TileData[]"| Sim

    Picker -->|"hoveredTileId / selectedTileId"| Overlay["world/TileHighlightOverlay"]
    Picker -->|"selectedTileId"| HUD["ui/TileInspectorHud"]
    Sim -->|"Live TileSnapshot"| HUD
```

---

## 4. Desain Teknis Komponen Kunci

### 4.1 `AsteroidBuilder` (`src/world/AsteroidBuilder.ts`)
- Geometri dasar menggunakan `new THREE.IcosahedronGeometry(radius, 2)`.
- Geometri dipastikan *non-indexed* (`geometry.index ? geometry.toNonIndexed() : geometry`) sehingga setiap 3 vertex berurutan membentuk **1 tile segitiga diskret**. Pada `detail = 2`, `IcosahedronGeometry` menghasilkan `20 × (2 + 1)² = 180` tile segitiga.
- **Displacement Prosedural Tanpa Celah**:
  - Setiap posisi vertex awal di-kuantisasi menjadi kunci spasial (`Math.round(v * 10000)`).
  - Fungsi noise deterministik 3D mengevaluasi faktor radius hanya berdasarkan kunci spasial tersebut, sehingga seluruh segitiga yang bertemu pada satu titik mengalami pergeseran identik (*watertight mesh*, nol celah).
- **Atribut Per-Tile**:
  - `id`: indeks segitiga (`0..179`), identik dengan `intersection.faceIndex` dari `THREE.Raycaster`.
  - `localCenter`: titik tengah segitiga `(v0 + v1 + v2) / 3` dalam ruang lokal asteroid.
  - `localNormal`: normal permukaan datar `normalize((v1 - v0) × (v2 - v0))` yang diverifikasi mengarah keluar (`dot(localNormal, localCenter) >= 0`).
  - `neighborIds`: daftar ID tile tetangga yang dihitung dari peta vertex bersama (*quantized vertex key*). Dua tile ditetapkan sebagai tetangga langsung jika berbagi tepat **2 vertex bersama** (1 sisi/rusuk bersama), menghasilkan tepat 3 tetangga per tile.

> **Catatan Desain & Kontra-Argumen Adjacency (`neighborIds`):**
> Memilih definisi *2 vertex bersama* (tetangga sisi, derajat graf = 3) dibanding *1+ vertex bersama* (tetangga sudut, derajat 11–12) mencegah difusi kelembapan atau penyebaran akar di Fase 2–3 "melompat" melewati sudut sempit antar segitiga. Risikonya, perambatan spasial di graf derajat 3 terasa sedikit lebih lambat per langkah tick dibanding graf derajat 12; hal ini mudah dikompensasi dengan konstanta laju difusi di Fase 2 tanpa mengubah struktur graf.

### 4.2 Sistem Pencahayaan & Kamera Terkunci Terminator (`src/core/Engine.ts`)
- **Arah Matahari (`SUN_DIRECTION`)**: vektor satuan tetap `(1, 0, 0)` (cahaya sejajar datang dari sisi kanan `+X` menuju titik asal `(0, 0, 0)`).
- **Kamera**: `PerspectiveCamera` dikunci pada sumbu `+Z` di `(0, 0, z)` menatap `(0, 0, 0)`. Garis *terminator* (`x = 0`) membelah asteroid tepat di tengah layar: sisi kanan diterangi matahari (*Sunlit*), sisi kiri berada dalam bayangan (*Dark*), dan pita tengah menghadap kamera adalah *Twilight*.
- **Pencahayaan**:
  - `DirectionalLight` warna hangat (`0xfff1d6`, intensitas `3.2`) sebagai matahari utama.
  - `HemisphereLight` intensitas sangat rendah (`0.22`) bernuansa biru-gelap luar angkasa agar siluet *facet low-poly* di sisi *Dark* tetap terbaca saat interaksi klik/hover tanpa merusak kontras garis *terminator*.
- **Loop & Waktu**: Menggunakan `renderer.setAnimationLoop(...)` dan `THREE.Timer` (terhubung ke `document` agar `delta` membeku saat tab disembunyikan).

### 4.3 Rotasi Trackball Quaternion & Zoom (`src/core/TrackballRotator.ts`)
- Menggunakan proyeksi *virtual trackball* hibrida bola + bidang hiperbolik (*Holroyd trackball*):
  - Di dalam jari-jari transisi (`d² <= r² / 2`): diproyeksikan ke permukaan bola `z = sqrt(r² - d²)`.
  - Di luar jari-jari transisi: diproyeksikan ke permukaan hiperbolik `z = (r² / 2) / d` sehingga transisi di tepi layar tetap halus tanpa lonjakan mendadak.
- Delta rotasi dihitung sebagai `qDelta = Quaternion.setFromAxisAngle(normalize(vPrev × vCurr), angle)` dan diterapkan via **`asteroidGroup.quaternion.premultiply(qDelta).normalize()`**.
- Karena menggunakan `premultiply` dalam ruang kamera/dunia, rotasi bebas *gimbal lock* pada sudut mana pun dan selalu searah gerakan kursor.
- Dilengkapi *rotational inertia* (damping eksponensial halus saat drag dilepas) dan zoom scroll teredam pada `camera.position.z` dalam rentang `[4.0, 11.5]`.

> **Edge Case & Mitigasi:**
> 1. *Drag vs Click*: Jika jarak pergeseran pointer sejak `pointerdown` melebihi `5px`, event dilepas tidak dianggap klik pemilihan tile.
> 2. *Pointer meninggalkan canvas*: Menggunakan `setPointerCapture` pada `pointerdown` agar drag tidak terputus atau "nyangkut" saat kursor keluar dari area viewport.
> 3. *Overlap UI*: Event pointer/wheel yang berasal dari panel HUD diabaikan oleh rotator dan picker agar interaksi tombol UI tidak memutar asteroid.

### 4.4 Raycasting & Highlight Tile (`src/core/TilePicker.ts`, `src/world/TileHighlightOverlay.ts`)
- `TilePicker` hanya melakukan raycast terhadap satu objek target (`asteroidMesh`), bukan seluruh `scene.children`, demi performa tinggi.
- Karena geometri *non-indexed*, `hit.faceIndex` berkorespondensi 1-ke-1 dengan `tileId`.
- `TileHighlightOverlay` merender mesh segitiga overlay terpisah untuk status `hover` dan `selected` sebagai child dari `asteroidGroup`, dengan offset kecil sepanjang `localNormal` + `polygonOffset` untuk mencegah *z-fighting*.

### 4.5 Simulasi Surya & State Tile (`src/simulation/SolarSimulation.ts`)
- Untuk setiap tile, normal dunia dihitung via:
  ```ts
  worldNormal.copy(tile.localNormal).applyQuaternion(asteroidQuaternion).normalize();
  solarExposure = THREE.MathUtils.clamp(worldNormal.dot(SUN_DIRECTION), -1, 1);
  ```
- Klasifikasi zona:
  - `solarExposure > 0.25` → `Sunlit`
  - `-0.25 <= solarExposure <= 0.25` → `Twilight`
  - `solarExposure < -0.25` → `Dark`
- Nilai awal `moisture` (`0..100`) dan `nutrients` (`0..100`) diinisialisasi secara deterministik menggunakan fungsi *seeded 3D value noise* pada `localCenter`, mencerminkan kantong kelembapan es dan urat mineral alami pada asteroid.

### 4.6 HUD Inspektor (`src/ui/TileInspectorHud.ts`)
- Menampilkan informasi real-time saat tile diklik (dan terus diperbarui saat asteroid diputar):
  - **Tile ID** & daftar **Neighbor IDs**.
  - **Zona** (`Sunlit` / `Twilight` / `Dark`) dengan kode warna kontras tinggi.
  - **Solar Exposure** (`-1.00` s.d. `+1.00`) dengan indikator bar bipolar berpusat di nol.
  - **Moisture** (`0%`–`100%`) dan **Nutrients** (`0%`–`100%`) dengan bar terukur.
- Menyediakan *empty state* instruktif saat belum ada tile terpilih, tombol tutup yang aksesibel lewat keyboard (`Tab`/`Enter`/`Escape`), serta tombol reset orientasi asteroid.

### 4.7 Dinamika Lingkungan Fase 2 (`src/simulation/EnvironmentSimulation.ts`)
- Simulasi berjalan dengan **fixed timestep** (`FIXED_DT = 0.1s` / 10 Hz) yang dikalikan `simSpeed` (`0` saat pause, `1x`, `2x`, `4x`) dan dibatasi maks 5 sub-step per frame agar tidak terjadi *spiral of death* saat tab sempat tidak aktif.
- Menggunakan **double buffer** (`nextTemperature`, `nextMoisture`, `nextNutrients`) sehingga perhitungan difusi antar `neighborIds` bersifat independen terhadap urutan indeks tile.
- **Model Termal (`temperature`: `-80°C` s.d. `+80°C`)**:
  - Suhu target keseimbangan dipetakan linear terhadap `solarExposure`: `-58°C` pada `-1.0` (*Dark*), `+14°C` pada `0.0` (*Terminator*), hingga `+62°C` pada `+1.0` (*Sunlit*).
  - Inersia termal membuat suhu mengejar target secara eksponensial (`thermalRate = 0.26 /s`), plus konduksi termal halus antar tile bertetangga.
- **Model Hidrologi (`moisture`: `0%`–`100%`)**:
  - **Evaporasi (Panas / Sunlit)**: Saat `temperature > 20°C`, air menguap proporsional terhadap kelebihan suhu dan ketersediaan air permukaan.
  - **Kondensasi Es (Dingin / Dark)**: Saat `temperature < -12°C`, uap sisa & embun beku berkondensasi secara bertahap hingga batas alami `92%`.
  - **Difusi Lateral Berbasis Pencairan (*Thaw-Gated Graph Laplacian*)**: Air berpindah dari tile lebih basah ke tile tetangga (`neighborIds`) hanya bila kedua tile tidak membeku keras (`temperature > -15°C`). Dengan demikian, pemain dapat mengumpulkan es di sisi *Dark*, lalu memutarnya ke zona *Twilight* agar mencair dan merembes ke tile sekitarnya.
- **Model Nutrien (`nutrients`: `0%`–`100%`)**:
  - Pada kondisi lembap & hangat seimbang (`5°C..35°C`, `moisture >= 25%`), pelapukan mineral dan siklus mikroba memulihkan nutrien secara perlahan menuju garis dasar sehat `68%`.
  - Pada panas ekstrem dan kering (`temperature > 46°C`, `moisture < 15%`), tanah mengalami degradasi (*scorching*) hingga batas minimum `10%`.

### 4.8 Visualisasi Permukaan Dinamis (`src/world/AsteroidSurfaceVisualizer.ts`)
- Memperbarui buffer atribut `color` pada geometri asteroid (`180 tile × 3 vertex = 540 vertex`) secara *zero-allocation* setiap kali tick simulasi selesai atau saat pemain mengganti mode overlay.
- Mendukung 4 mode tampilan:
  1. `Natural`: Kombinasi visual suhu, kelembapan, dan nutrien (es biru pucat saat beku-basah, tanah subur gelap-lembap saat hangat-basah, batu terakota kering saat terpanggang panas).
  2. `Moisture`: Peta warna kelembapan dari cokelat kering ke biru jenuh.
  3. `Temperature`: Peta warna termal dari biru kriogenik ke merah-oranye panas.
  4. `Nutrients`: Peta warna kesuburan tanah dari abu tandus ke hijau subur.

> **Analisis Stabilitas Numerik & Limitasi Fase 2:**
> Untuk skema difusi eksplisit pada graf berderajat `d = 3`, syarat kestabilan numerik adalah `diffusionRate * FIXED_DT * d < 0.5`. Dengan `diffusionRate = 0.24` dan `FIXED_DT = 0.1`, nilai `0.24 × 0.1 × 3 = 0.072` jauh di bawah batas `0.5`, sehingga simulasi dijamin bebas osilasi. Limitasi yang disadari: saat kecepatan `4x` tanpa rotasi pemain, sisi *Sunlit* akan mengering cukup cepat dalam ~30–40 detik — ini memang disengaja untuk melatih pemain memutar asteroid secara berkala sebelum flora hadir di Fase 3.

### 4.9 Sistem Flora & Ekologi Fase 3 (`src/simulation/FloraCatalog.ts`, `src/simulation/FloraSimulation.ts`, `src/world/FloraRenderer.ts`)
- Tiga spesies prosedural *low-poly* dengan relung ekologi kontras di sepanjang garis *terminator*:
  1. **Sunbloom** (*Sun-lover*): Tumbuh cepat di zona *Sunlit* (`+20°C..+52°C`), konsumsi air tinggi, panen bernilai biomassa tinggi (`+28`).
  2. **Twilight Moss** (*Terminator stabilizer*): Tumbuh optimal di zona *Twilight* (`0°C..+30°C`), hemat air, dan **memulihkan nutrien tanah** (`+0.35 %/s`) saat sehat.
  3. **Frost Fern** (*Cryoflora*): Tumbuh di zona *Dark* (`-58°C..+4°C`) dan **meningkatkan kondensasi embun beku** (`+0.55 %/s`) pada tile tempat ia tumbuh.
- **Siklus Hidup & Stres**:
  - Evaluasi kecocokan kondisi tile (`suitability`: `0..1`) memengaruhi laju pertumbuhan (`Sprout` → `Growing` → `Mature`).
  - Saat kondisi di luar batas toleransi (`suitability < 0.45`), tanaman masuk status stres dengan diagnosa spesifik (*Kurang Cahaya*, *Terlalu Panas*, *Terlalu Dingin*, *Kekeringan*, *Nutrien Rendah*) dan kesehatannya menurun hingga `Withered` bila dibiarkan.
- **Penyebaran Benih Alami (*Seed Spread*)**:
  - Tanaman `Mature` yang sehat (`health >= 70%`) menghitung mundur timer penyebaran; saat tercapai, ia menumbuhkan tunas baru secara otomatis pada tile tetangga kosong (`neighborIds`) dengan kecocokan tertinggi (`suitability >= 0.55`).
- **Rendering Hemat Draw-Call (`FloraRenderer`)**:
  - Setiap spesies dibangun secara prosedural dari primitif *low-poly* dengan `vertexColors` yang digabung melalui `BufferGeometryUtils.mergeGeometries`, lalu dirender menggunakan **1 `THREE.InstancedMesh` per spesies** (total hanya 3 *draw call* untuk hingga 180 tanaman).
  - Setiap instance disejajarkan otomatis ke `tile.localCenter` dan `tile.localNormal`, dengan skala mengikuti progres `growth` serta *instance color tint* untuk membedakan status sehat, matang panen, stres, dan layu.

> **Risiko & Pertimbangan Keseimbangan Fase 3:**
> - Karena *Sunbloom* menyedot air cukup cepat di sisi *Sunlit* sementara *Frost Fern* menangkap kelembapan di sisi *Dark*, pemain didorong memutar asteroid secara berkala atau menanam *Twilight Moss* di perbatasan untuk menjaga kelembapan dan nutrien.
> - *InstancedMesh* menonaktifkan `raycast` (`raycast = () => {}`) agar klik pada tajuk tanaman tetap mengenai segitiga permukaan asteroid di bawahnya secara presisi tanpa memblokir seleksi tile.

---

## 5. Roadmap Bertahap

| Fase | Ruang Lingkup | Status |
|---|---|---|
| **Fase 1** | Fondasi Vite+TS+Three.js, `AsteroidBuilder` (180 tile, adjacency), kamera terkunci *terminator*, *quaternion trackball* + zoom, starfield, raycasting hover/klik, HUD inspektor real-time. | **Selesai** |
| **Fase 2** | Dinamika lingkungan (inersia termal, evaporasi di Sunlit, kondensasi es di Dark, difusi lateral *thaw-gated* antar `neighborIds`, siklus nutrien, pewarnaan vertex dinamis 4 mode, kontrol waktu simulasi). | **Selesai** |
| **Fase 3** | Flora prosedural *low-poly* (`Sunbloom`, `Twilight Moss`, `Frost Fern` via `InstancedMesh`), sistem tanam/panen/kompos, pertumbuhan & stres berbasis kondisi tile, umpan balik ekologi ke tanah, dan penyebaran benih otomatis ke `neighborIds`. | **Implementasi Saat Ini** |
| **Fase 4** | Struktur rumah kaca prosedural (kubah kaca, cermin surya, penampung air), sumber daya, misi/ekosistem seimbang, dan audio prosedural Web Audio API. | Menunggu Fase 3 |

> **Risiko Teknis yang Perlu Diwaspadai di Fase Mendatang:**
> - Pada Fase 4, struktur rumah kaca (kubah kaca/cermin) perlu memodifikasi paparan surya efektif atau laju evaporasi pada tile dan tetangganya tanpa merusak urutan *double-buffer* `EnvironmentSimulation`.
