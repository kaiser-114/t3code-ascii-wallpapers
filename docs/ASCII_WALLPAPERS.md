# ASCII Wallpapers — Dokumentasi Teknis

## 1. Disclaimer Unofficial Fork & Atribusi

- Repositori ini adalah **unofficial community fork** `kaiser-114/t3code-ascii-wallpapers` yang berbasis pada `pingdotgg/t3code@v0.1.16` (tag `v0.1.16`).
- Fork ini **tidak berafiliasi dengan, tidak disponsori oleh, dan tidak di-endorse oleh T3 Tools, Inc.** Nama, wordmark, logo, dan ikon T3 Code adalah milik T3 Tools, Inc.; jangan menganggap build ini sebagai rilis resmi T3 Code.
- Fitur wallpaper di `apps/web/src/components/ascii-wallpapers/` diadaptasi dari [`erlttt0/antigravity-ascii-wallpapers`](https://github.com/erlttt0/antigravity-ascii-wallpapers) di bawah **MIT License**. Komentar sumber mencantumkan original authors `erlttt0 & NoelDeinhammer`, dan header `wallpaperScenesEngine.js` memuat teks lisensi MIT.
- Dokumentasi ini merujuk ke source code fork saat ini; identifier, path, konstanta, dan nilai yang ditulis di sini diverifikasi langsung dari file terkait.

## 2. Arsitektur Rendering (Web Worker + WebGL2 `R16UI`)

### 2.1 Alur data dan pemilihan backend

```mermaid
flowchart LR
  Host["AsciiWallpaperHost"] --> Canvas["AsciiWallpaperCanvas"]
  Canvas --> WorkerCanvas["WorkerAsciiCanvas"]
  Canvas --> FallbackCanvas["Fallback2DAsciiCanvas"]
  WorkerCanvas -->|"transferControlToOffscreen()"| Offscreen["OffscreenCanvas"]
  Offscreen --> Worker["asciiWallpaperWorker.ts"]
  Worker --> Compute["drawAsciiScene.computeGrid"]
  Compute --> Grid["Uint16Array grid (15-bit kk)"]
  Compute --> Bg["bgCanvas"]
  Compute --> Atlas["atlasCanvas"]
  Grid -->|"R16UI, texImage2D / texSubImage2D"| GridTex["uGridTex R16UI"]
  Bg -->|"texImage2D saat assetsChanged"| BgTex["uBgTex"]
  Atlas -->|"texImage2D saat assetsChanged"| AtlasTex["uAtlasTex"]
  GridTex --> Draw["1 WebGL2 fullscreen triangle draw call"]
  BgTex --> Draw
  AtlasTex --> Draw
  Draw --> Output["OffscreenCanvas framebuffer"]
  Worker -->|"tanpa WebGL2"| Worker2D["worker-2d (OffscreenCanvas 2D)"]
  WorkerCanvas -->|"fallback, worker gagal, atau tema custom"| FallbackCanvas
  FallbackCanvas --> Main2D["main-2d (Canvas 2D)"]
```

- `AsciiWallpaperHost` dipasang di `apps/web/src/routes/__root.tsx`, memanggil `hydrateCustomMedia()`, menerapkan `applyAsciiWallpaperStyle(...)`, mendaftarkan shortcut `Ctrl+Alt+W` (drawer) dan `Ctrl+Alt+Q` (popover kuota), lalu merender `AsciiWallpaperCanvas`, `AsciiWallpaperDrawer`, `AiQuotaPopover`, serta pill fallback di `/welcome`.
- `AsciiWallpaperCanvas` membuat layer lewat `createPortal(..., document.body)`. Nilai `hideCanvas` adalah `!activeTheme || isPictureMode || isAcrylic`.
- Jalur worker dipilih bila `useWorker` bernilai true: `!hideCanvas && state.prefs.theme !== "custom" && !workerFailed && supportsOffscreenWorker()`. `supportsOffscreenWorker()` memeriksa `Worker`, `OffscreenCanvas`, `HTMLCanvasElement`, dan `"transferControlToOffscreen" in HTMLCanvasElement.prototype`.
- `WorkerAsciiCanvas` mentransfer kontrol canvas dengan `canvas.transferControlToOffscreen()`, membuat `new Worker(new URL("./asciiWallpaperWorker.ts", import.meta.url), { type: "module" })`, lalu mengirim pesan `init` dengan transfer `[offscreen]`. Pesan berikutnya (`config`, `resize`, `calm`, `activity`, `dispose`) tidak membuat ulang worker.
- `AsciiWallpaperCanvas` mengukur kolom chat `[data-chat-column]` lewat `measureCalmColumn()` (setengah lebar maksimum `380` px, `t: 44`) dan mengirim pesan `calm`; `ResizeObserver` dan `MutationObserver` dipakai agar tidak polling.
- Di worker, `initRenderer(target)` mencoba `target.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "default", preserveDrawingBuffer: false, desynchronized: true })`. Jika konteks WebGL2 didapat dan `createGlPipeline(gl)` berhasil, backend menjadi `"webgl2-worker"`. Jika `getContext("webgl2")` atau `createGlPipeline(gl)` gagal, worker mencoba `target.getContext("2d", { alpha: false })` menjadi `"worker-2d"`. Jika keduanya gagal, worker mengirim `{ type: "fallback", reason: "no-offscreen-context" }`.
- `Fallback2DAsciiCanvas` adalah backend `"main-2d"`: menggambar langsung di canvas 2D main thread memakai `drawAsciiScene(ctx, ...)`. Jalur ini dipakai saat worker tidak didukung, transfer/worker gagal, worker mengirim pesan `fallback` atau `onerror`, atau `prefs.theme === "custom"` (mode ASCII). `onFallback` mengatur `workerFailed = true` sehingga `WorkerAsciiCanvas` diganti `Fallback2DAsciiCanvas`.
- Mode khusus: tema `custom` dengan media tersedia dan `customMediaMode === "picture"` merender `<img>`/`<video>` cover di layer (bukan canvas), dengan overlay hitam sesuai `customMediaDim`; tema `acrylic` hanya memakai background CSS gradien dan tidak merender canvas.
- Untuk `webgl2-worker`, shader vertex membentuk satu segitiga fullscreen dari `gl_VertexID` (`(-1,-1)`, `(3,-1)`, `(-1,3)`), lalu `gl.drawArrays(gl.TRIANGLES, 0, 3)` menggambar seluruh frame. Fragment shader membaca `uGridTex` (tekstur `R16UI`), `uBgTex` untuk latar, dan `uAtlasTex` untuk glyph/ink; `uPal[16]` menyimpan palet, `uStrength` bernilai `0.35 + (0.65 * intensity) / 100`.
- Koordinat fragment: `pix = vec2(gl_FragCoord.x, uCanvasSize.y - gl_FragCoord.y)`, sel dihitung dari `ipix / uCellSize`, lalu `texelFetch(uGridTex, ivec2(col, row), 0).r`. Nilai `kk == 0u` langsung menulis warna dari `uBgTex`.

### 2.2 Bit packing `kk` 15-bit

Setiap sel grid adalah satu nilai `uint16` di `Uint16Array` `grid` (state `st.K` di engine). Engine mengisi:

```js
const kk = g ? g | c << 5 | tile << 9 | b << 10 | shade << 12 | dl << 13 : 0;
```

Fragment shader membongkar nilai yang sama:

| Field | Bit | Ekspresi shader | Rentang | Fungsi |
| --- | --- | --- | --- | --- |
| `g` | 0–4 | `int(kk & 31u)` | 5 bit, 0–31 | Indeks glyph di atlas; `g == 0` berarti sel kosong dan engine menulis `kk = 0`. |
| `c` | 5–8 | `int((kk >> 5u) & 15u)` | 4 bit, 0–15 | Indeks warna palet `uPal[c]` untuk tile, atau baris glyph `c` di atlas untuk mode glyph. |
| `isTile` | 9 | `((kk >> 9u) & 1u) != 0u` | 1 bit | `0` = glyph/karakter, `1` = tile solid. |
| `b` | 10–11 | `int((kk >> 10u) & 3u)` | 2 bit, 0–3 | Indeks `ALPHA_LUT[4] = {0.45, 0.65, 0.85, 1.0}` untuk glyph. |
| `shade` | 12 | `((kk >> 12u) & 1u) != 0u` | 1 bit | Variasi shade tile: alpha tile `0.78` bila true, `0.94` bila false. Di engine `shade` dipaksa `0` untuk non-tile. |
| `dl` | 13–14 | `int((kk >> 13u) & 3u)` | 2 bit, 0–3 | Indeks `DIM_LUT[4] = {0.22, 0.50, 0.66, 1.0}` untuk glyph. |
| cadangan | 15 | tidak dipakai | 1 bit | Selalu `0`; total field terpakai 15 bit. |

Catatan kompositing shader:

- Untuk `isTile`: tile digambar dengan alpha `0.78`/`0.94` (tergantung `shade`) dan warna `uPal[c]` hanya di area inset `(lx >= uGap && ly >= uGap)` (di luar inset `tileA = 0`), lalu di-composite dengan sampel ink dari `uAtlasTex` di baris `uInkRow` (`inkRow = sc.pal.length`) dan `uInkA`.
- Untuk non-tile: sampel glyph diambil dari baris `c` atlas, lalu alpha akhirnya `glyphTex.a * ALPHA_LUT[b] * DIM_LUT[dl] * uStrength`, di-mix dengan `bg`.
- Engine 2D (`draw`) memakai konstanta setara `ALPHA = [.45, .65, .85, 1]` dan `DIM = [.22, .5, .66, 1]`; di jalur WebGL2 `computeGrid` tidak membuat atau melukis `st.layer`.

### 2.3 Optimasi jalur GPU, tekstur, dan lifecycle

- **Tekstur**: `uBgTex` memakai `RGBA`/`UNSIGNED_BYTE` dengan filter `LINEAR`; `uAtlasTex` memakai `RGBA`/`UNSIGNED_BYTE` dengan filter `NEAREST`; `uGridTex` memakai internal format `gl.R16UI`, format `gl.RED_INTEGER`, tipe `gl.UNSIGNED_SHORT`, filter `NEAREST`, wrap `CLAMP_TO_EDGE`. Sampler unit: `uBgTex = 0`, `uAtlasTex = 1`, `uGridTex = 2`.
- **`UNPACK_ALIGNMENT`**: upload `uGridTex` menyetel `gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2)` sebelum `texImage2D`/`texSubImage2D` karena tiap texel 2 byte; upload `bgCanvas`/`atlasCanvas` menyetel `UNPACK_ALIGNMENT = 4`, `UNPACK_FLIP_Y_WEBGL = 0`, dan `UNPACK_PREMULTIPLY_ALPHA_WEBGL = 0`.
- **Upload bersyarat**: `drawAsciiScene.computeGrid(...)` mengembalikan `assetsChanged`, `dirty`, `grid`, `bgCanvas`, `atlasCanvas`, dan metadata sel. Jika `assetsChanged` atau dimensi grid berubah (`gridW`/`gridH`), worker memakai `gl.texImage2D` penuh. Jika hanya `res.dirty`, worker memakai `gl.texSubImage2D` untuk grid saja. `dirty` di-set oleh engine saat key aset berubah atau saat nilai `kk !== K[p]` untuk suatu sel.
- **Atlas di jalur 2D**: `wallpaperScenesEngine.js` membatasi cache atlas 2D dengan `MAX_ATLASES = 1`. Saat cache penuh, atlas tertua di-evict dan canvas-nya diubah ke `width = 0; height = 0` sebelum dihapus. Jalur WebGL2 tidak memakai cache `atlasFor`; `computeGrid` membuat `buildAtlasCanvas(...)` sekali saat aset berubah, lalu worker menghapus backing store-nya setelah upload.
- **Tanpa `st.layer` di WebGL2**: `draw` 2D mempertahankan canvas `st.layer` dan hanya melukis ulang sel yang berubah; `computeGrid` hanya menghitung grid `Uint16Array`, kanvas background satu-kali, kanvas atlas satu-kali, dan `paletteRgba`, tanpa membuat `st.layer` atau `st.lg`. Ini menghilangkan tahap gambar full-grid 2D dan `drawImage(st.layer)` di jalur GPU.
- **Pembersihan canvas sumber**: setelah `gl.texImage2D(..., res.bgCanvas)` dan `gl.texImage2D(..., res.atlasCanvas)` sukses, worker langsung menyetel `res.bgCanvas.width = 0; res.bgCanvas.height = 0` dan `res.atlasCanvas.width = 0; res.atlasCanvas.height = 0`. `cleanup()` juga menyetel canvas worker ke `0×0` dan memanggil `drawAsciiScene.releaseGrid(gridState)`. `Fallback2DAsciiCanvas` memanggil `drawAsciiScene.release?.(ctx, true)` dan menyetel canvas ke `0×0` saat unmount.
- **Context loss/restore**: listener dipasang pada `OffscreenCanvas` target. `webglcontextlost` memanggil `ev.preventDefault()`, mengatur `contextLost = true`, dan `stopLoop()`. `webglcontextrestored` mengatur `contextLost = false`, membuang pipeline lama dengan `disposeGlPipeline(glPipeline)`, membuat ulang pipeline lewat `createGlPipeline(gl)`. Jika berhasil: `forceReupload = true`, `applyCanvasSize()`, `renderOneFrame()`, lalu `scheduleLoop()`; `forceReupload = true` membuat `renderOneFrame()` tersebut mengosongkan `gridState` sehingga `computeGrid` membangun ulang seluruh aset. Jika gagal: worker mengirim `{ type: "fallback", reason: "webgl2-restore-failed" }` sehingga `onFallback` mengalihkan UI ke `Fallback2DAsciiCanvas`.
- **Tanpa blur GPU**: tidak ada `backdrop-filter: blur`, `backdrop-blur`, atau `blur()` di seluruh `apps/web/src/components/ascii-wallpapers/` (0 kemunculan). Popover, menu, dialog, dan select memakai latar `background: var(--popover) !important` tanpa blur agar teks tetap terbaca tanpa readback blur. Kartu pratinjau tema di drawer juga murni CSS (`ThemeMiniPreview`) tanpa `<canvas>` tambahan.
- **Frame pacing**: worker dan fallback 2D memakai `dprForProfile` dan `minFrameGapMs`/`minFrameGap` yang sama; loop berhenti saat `hidden`, `paused`, atau `contextLost`. Detail nilai ada di bagian Profil Performa.

### 2.4 `asciiWallpaperStyles.ts` dan layer portal

- `AsciiWallpaperHost` memanggil `applyAsciiWallpaperStyle(activeTheme, state.prefs.scrim, state.prefs.recolor)`. Saat tema `null`/`off`, fungsi ini menghapus `<style id="t3-ascii-wallpaper-style">` dan menghapus atribut root `data-ascii-wallpaper`, `data-ascii-recolor`, `data-ascii-light`, dan `data-ascii-theme`.
- Saat aktif, root `document.documentElement` mendapat atribut `data-ascii-wallpaper="on"`, `data-ascii-recolor` (`"true"`/`"false"`), `data-ascii-light` (`"true"`/`"false"`), dan `data-ascii-theme` (id tema). CSS dibangun oleh `buildAsciiWallpaperCss(theme, scrimPercent, recolor)` dan di-inject ke `<head>`.
- **Layer portal**: `AsciiWallpaperCanvas` merender `<div aria-hidden="true" data-ascii-wallpaper-layer="">` ke `document.body` dengan `position: fixed`, `inset: 0`, `zIndex: -1`, `pointerEvents: "none"`, `overflow: "hidden"`, dan `contain: "strict"`. Latar layer adalah `activeTheme.sky`, atau gradien radial/linear untuk tema `acrylic`.
- **Transparansi**: CSS memberi `html[data-ascii-wallpaper="on"]` latar `theme.sky !important`, lalu membuat `body` dan `#root` transparan (`background: transparent !important`) sehingga layer negatif di belakang terlihat. Selector shell chat juga ditransparankan: `[data-chat-root]`, `[data-slot="sidebar-wrapper"]`, `[data-slot="sidebar-inset"]`, `[data-workspace-area="conversation"]`, `[data-workspace-area="conversation"] > div`, serta `[data-chat-column] > div.relative.flex.min-h-0.min-w-0.flex-1`; kontrol titlebar/panel/sidebar (`[data-workspace-titlebar-controls]`, `[data-panel-layout-controls]`, `[data-sidebar-control]`) dan `[data-slot="sidebar-footer"]` juga transparan. `#root` tidak diberi `position` atau `z-index` oleh fitur ini; satu-satunya aturan untuk `#root` adalah latar transparan.
- **Panel & scrim**: `[data-chat-column]` mendapat latar `theme.panel` dengan alpha scrim; sidebar (`[data-slot="sidebar-inner"]`, `[data-app-sidebar] > div`), header (`[data-chat-header]`), panel (`[data-workspace-area="panel"]`), dan composer (`[data-slot="composer-surface"]`, `form[data-composer]`) mendapat alpha turunan scrim. `scrimPercent` dibatasi `0–85` oleh store; `buildAsciiWallpaperCss` menghitung `scrimAlpha = clamp(scrimPercent / 100, 0, 0.88)` lalu alpha header/sidebar/composer dengan batas masing-masing.
- **`recolor` CSS variables**: saat `data-ascii-recolor="true"`, blok CSS `html[data-ascii-wallpaper="on"][data-ascii-recolor="true"]` mengatur `color-scheme` serta variabel tema aplikasi berdasarkan tema wallpaper, antara lain `--background`, `--app-chrome-background`, `--toolbar-background`, `--toolbar-foreground`, `--toolbar-border`, `--surface-raised`, `--foreground`, `--card`, `--card-foreground`, `--popover`, `--popover-foreground`, `--primary`, `--primary-foreground`, `--secondary`, `--muted`, `--muted-foreground`, `--accent`, `--accent-foreground`, `--border`, `--input`, `--ring`, `--message-surface`, `--message-foreground`, `--code-background`, `--code-foreground`, `--sidebar*`, `--sidebar-row-*`, dan `--sidebar-stage-fade`. Ada override tambahan untuk `[data-app-sidebar]` (termasuk `--background: transparent` dan `--sidebar-stage-fade: transparent`). Saat `recolor` false, blok variabel tersebut tidak dipancarkan; latar header/sidebar/composer memakai fallback `color-mix(in srgb, var(--background|--sidebar|--card) N%, transparent)` dan border memakai `var(--border)`, sedangkan latar `[data-chat-column]` tetap memakai `theme.panel` dengan alpha `effectiveScrim`. Warna foreground tombol primer dipilih lewat `accentForeground()` berdasarkan luminansi relatif aksen (`#0b1118` atau `#f8fafc`).

## 3. Referensi File & Titik Integrasi

### 3.1 Seluruh file di `apps/web/src/components/ascii-wallpapers/`

Direktori ini berisi 11 file:

| File | Fungsi ringkas |
| --- | --- |
| `AiQuotaButton.tsx` | UI kuota/token AI: `AiQuotaThreadContextSync`, `AiQuotaHeaderButton`, `AiQuotaSidebarItem`, `AiQuotaPopover`; ringkasan kuota dan pemakaian token, refresh kuota/pemakaian, serta auto-refresh 60 detik saat `showQuotaButton` aktif dan halaman terlihat. |
| `AsciiWallpaperCanvas.tsx` | Host render wallpaper: portal layer `zIndex: -1`, pemilihan `WorkerAsciiCanvas` vs `Fallback2DAsciiCanvas`, lifecycle worker, listener resize/visibility/focus, pengukuran `[data-chat-column]`, serta pengiriman `reportStats` hanya saat `pickerOpen`. |
| `AsciiWallpaperDrawer.tsx` | Drawer pemilih tema: pencarian, filter/kategori, favorit, kontrol Intensity/Backdrop Dim/Glyphs/Density/Theme app/Tombol Kuota AI, pemilih profil performa, status backend/FPS, upload media custom, dan tombol Off/pause/acak. |
| `AsciiWallpaperHeaderButton.tsx` | Tombol pemicu wallpaper: `AsciiWallpaperHeaderButton` (varian header/pill) dan `AsciiWallpaperSidebarItem` (item sidebar); tooltip dan aksen warna tema aktif. |
| `AsciiWallpaperHost.tsx` | Titik mount fitur di root aplikasi: hidrasi media custom, penerapan CSS wallpaper, shortcut `Ctrl+Alt+W`/`Ctrl+Alt+Q`, render Canvas, Drawer, popover kuota, dan pill fallback di `/welcome`. |
| `asciiThemesCatalog.ts` | Katalog 110 entri `ASCII_THEMES`, kategori `ASCII_CATEGORY_DEFS`/`ASCII_CATEGORY_LABELS`, `DEFAULT_CUSTOM_PALETTE`, `DEFAULT_CUSTOM_THEME`, dan `findAsciiTheme(id)`. |
| `asciiWallpaperStore.ts` | Store eksternal (`useSyncExternalStore`), persistensi `localStorage`, validasi/migrasi preferensi, upload media custom + ekstraksi palet/tema (kanvas sampel `64×40`), persistensi blob IndexedDB, aksi `asciiWallpaperActions`, dan penghitung `rendererStats`. |
| `asciiWallpaperStyles.ts` | `buildAsciiWallpaperCss` dan `applyAsciiWallpaperStyle`: inject CSS transparansi/scrim/recolor, serta mengatur/menghapus atribut `data-ascii-*` pada `<html>`. |
| `asciiWallpaperWorker.ts` | Dedicated worker: pipeline WebGL2 (`VERT_SHADER`, `FRAG_SHADER`), unpack/upload tekstur `R16UI`, fallback `worker-2d`, penjadwalan frame berdasarkan profil/focus/hidden, pelaporan `stats`/`fallback`, context loss/restore, dan `cleanup()`. |
| `wallpaperScenesEngine.d.ts` | Deklarasi TypeScript untuk `wallpaperScenesEngine.js`: tipe glyph/scale/tema, `AsciiCalmColumn`, `AsciiComputedGrid`, dan `DrawAsciiSceneFn`/`drawAsciiScene` termasuk `computeGrid`, `releaseGrid`, `setCustomPalette`, `release`. |
| `wallpaperScenesEngine.js` | Engine scene nyata: definisi scene, `background`, `buildAtlasCanvas`, `packPaletteRgba`, `draw` 2D dengan `st.layer` dan `MAX_ATLASES = 1`, `draw.computeGrid` untuk grid `Uint16Array` tanpa `st.layer`, `releaseGrid`, `setCustomPalette`, dan `release`. |

### 3.2 Empat file host T3 Code yang diubah

| File | Perubahan di fork | Catatan agar rebase mudah |
| --- | --- | --- |
| `apps/web/src/routes/__root.tsx` | Tambah import `AsciiWallpaperHost` dan render `<AsciiWallpaperHost />` setelah `<ThemeEditorHost />` di `RootRouteBranch` (+2 baris). | Dua baris tambahan saja; pertahankan posisi di luar `FirstRunGate` agar tetap hidup di semua route, termasuk `/welcome`. |
| `apps/web/src/components/ChatView.tsx` | Tambah import `AiQuotaThreadContextSync`; tambah atribut `data-chat-root=""` pada `<div>` konten utama; bungkus `DeviceSetupDialogHost` dan `<AiQuotaThreadContextSync ...>` dalam fragment saat `!embedded` (+15/−1 baris). `AiQuotaThreadContextSync` menerima `providerInstanceId`, `providerDriver`, `model`, `usedTokens`, `maxTokens`, `inputTokens`, `cachedInputTokens`, `outputTokens` dari konteks thread aktif dan menulisnya ke `asciiWallpaperActions.setThreadContext`. | Hanya import, satu atribut DOM, dan satu blok sync kecil. Jangan ubah logika ChatView lain; bila nama props konteks thread berubah di upstream, sesuaikan pemetaannya. Atribut `data-chat-root` dipakai CSS transparansi (`asciiWallpaperStyles.ts`), sedangkan `data-chat-column` sudah ada di ChatView dan dipakai `measureCalmColumn`. |
| `apps/web/src/components/sidebar/SidebarChrome.tsx` | Tambah import `AiQuotaSidebarItem` dan `AsciiWallpaperSidebarItem`; render keduanya di `SidebarUtilityMenu` sebelum `SidebarThreadUndoNotice` dan `SidebarUpdatePill` (+4 baris). | Empat baris tambahan; aman di-rebase selama struktur `SidebarUtilityMenu` upstream tidak berubah drastis. |
| `apps/web/src/components/usage/UsageLimitsPooled.tsx` | Redesign UI halaman Usage/limit pool: menambah `quotaStyle`, `QuotaDonut`, `PaceBadge`, `PACE_BADGE_META`, `LimitsOverviewStrip`, `splitWindowLabel`, `isShortWindow`, dan merombak `SegmentTriggers`, `PoolWindowCard`, `PoolSection`, serta render `quotaSources` (+687/−89 baris). File ini **tidak** mengimpor atau mereferensikan `ascii-wallpapers/`; perubahan ini adalah bagian UI kuota/pemakaian di fork, bukan rendering wallpaper. | Ini bukan perubahan minimal; konflik saat rebase paling mungkin terjadi di sini. Perlakukan sebagai patch UI terpisah: pertahankan intent komponen fork dan sesuaikan dengan tipe data `@t3tools/shared/usageLimits` terbaru dari upstream. |

Tiga file host pertama hanya menambah titik integrasi kecil (import, atribut, atau item UI). Semua file baru fitur terkonsentrasi di `apps/web/src/components/ascii-wallpapers/`; `UsageLimitsPooled.tsx` adalah satu-satunya file host dengan perubahan besar dan tidak terhubung langsung ke modul wallpaper.

## 4. Penyimpanan Lokal & Privasi

### 4.1 `localStorage` preferensi

- Key: `t3code.asciiWallpapers.v1` (konstanta `WALLPAPER_PREFS_KEY`).
- Nilai disimpan sebagai JSON hasil `JSON.stringify({ ...prefs, prefsVersion: 2 })`; versi skema saat ini `PREFS_SCHEMA_VERSION = 2`. Nama key tetap `.v1` untuk kompatibilitas, sedangkan versi skema ada di field `prefsVersion`.
- Field `AsciiWallpaperPrefs` dan default `defaultPrefs()`:

| Field | Default | Validasi/clamp |
| --- | --- | --- |
| `theme` | `"aurora"` | `"off"`, `"custom"`, atau id yang ada di `ASCII_THEMES`; selain itu kembali ke default. |
| `intensity` | `85` | `10..100`. |
| `scrim` | `38` | `0..85`. |
| `paused` | `prefersReducedMotion()` | boolean; default mengikuti `matchMedia("(prefers-reduced-motion: reduce)")`. |
| `recolor` | `true` | boolean. |
| `glyphs` | `"ascii"` | `ascii`, `braille`, `blocks`, `katakana`. |
| `scale` | `"normal"` | `fine`, `normal`, `chunky`. |
| `perfProfile` | `"balanced"` | `lite`, `balanced`, `quality`. |
| `favorites` | `[]` | array id string valid, di-dedupe dan difilter lewat `findAsciiTheme`. |
| `customMediaMode` | `"ascii"` | `"picture"` hanya jika persis `"picture"`, selain itu `"ascii"`. |
| `customMediaDim` | `35` | `0..85`. |
| `showQuotaButton` | `true` | boolean. |

- **Migrasi sekali**: `legacyVersion` diambil dari `p.prefsVersion` jika number, selain itu `1`. Bila `legacyVersion < 2` dan `perfProfile === "lite"`, nilai diubah menjadi `"balanced"`. Jika data tersimpan tidak punya `prefsVersion` atau nilainya `< 2`, `loadPrefs()` memanggil `savePrefs(validated)` sehingga hasil tervalidasi langsung tersimpan dengan `prefsVersion: 2`; setelah itu pilihan `lite` pada skema 2 tidak dimigrasikan lagi.

### 4.2 IndexedDB media custom

- Database: `IDB_NAME = "t3code-ascii-media"` (dibuka dengan versi `1`).
- Object store: `IDB_STORE = "media"`; key tunggal `IDB_KEY = "current"`.
- Record (`StoredMediaRecord`): `{ blob: Blob, meta: CustomMediaMeta, palette: readonly string[], theme: AsciiThemeDef }`; `meta` berisi `{ kind: "image" | "video", mime, name, size }`.
- `uploadCustomMedia(file)` menyimpan record secara async lewat `saveMediaRecord`; `AsciiWallpaperHost` memanggil `hydrateCustomMedia()` saat mount untuk memuat blob, palet, dan tema; `clearCustomMedia()` memanggil `deleteMediaRecord()` dan mengembalikan tema aktif ke `"aurora"` bila sedang `custom`.
- Error IndexedDB dan quota `localStorage` diabaikan dengan aman (`catch`), sehingga fitur tetap berjalan tanpa persistensi bila storage diblokir.

### 4.3 Privasi dan jaringan

- Tidak ada telemetri atau analytics di komponen `ascii-wallpapers/`.
- Tidak ada request eksternal tambahan dari fitur wallpaper: pencarian source di direktori tersebut tidak menemukan `fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`, atau `EventSource`. Satu-satunya URL di file fitur adalah komentar atribusi sumber.
- Tidak ada font eksternal atau aset CDN; atlas glyph digambar dengan font monospace sistem (`"SF Mono", Menlo, Monaco, Consolas, "Cascadia Mono", monospace`).
- Media custom tetap lokal di browser/WebView (Blob URL + IndexedDB `t3code-ascii-media`) dan tidak diunggah ke server. `AiQuotaButton.tsx` memakai aksi T3 Code yang sudah ada (`refreshUsageLimits`, `refreshProviders`) untuk membaca kuota/pemakaian lewat koneksi backend yang sudah ada, tanpa endpoint eksternal baru dari fork ini.

## 5. Profil Performa & Perilaku Background

Label profil di `AsciiWallpaperDrawer.tsx` (`PERF_OPTIONS`): `lite` = `Hemat · 30`, `balanced` = `Smooth · 60` (default), `quality` = `Ultra · HiDPI`.

| Profil | Label drawer | DPR (`dprForProfile`) | Frame gap focused | Perkiraan FPS focused | Frame gap unfocused | Perkiraan FPS unfocused | Hidden / paused / context lost |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `lite` | `Hemat · 30` | `0.75` | `33 ms` | ~30 FPS | `100 ms` | ~10 FPS | Loop berhenti; tidak ada frame baru. Drawer menampilkan `Paused · 0 FPS` saat `prefs.paused`. |
| `balanced` | `Smooth · 60` | `1` | `15.5 ms` | ~60 FPS (dibatasi rAF) | `83 ms` | ~12 FPS | Loop berhenti; tidak ada frame baru. Drawer menampilkan `Paused · 0 FPS` saat `prefs.paused`. |
| `quality` | `Ultra · HiDPI` | `Math.min(devicePixelRatio || 1, 1.5)` | `15.5 ms` | ~60 FPS (dibatasi rAF) | `83 ms` | ~12 FPS | Loop berhenti; tidak ada frame baru. Drawer menampilkan `Paused · 0 FPS` saat `prefs.paused`. |

Perilaku penting:

- `dprForProfile` dan `minFrameGapMs` di `asciiWallpaperWorker.ts` identik dengan `dprForProfile` dan `minFrameGap` di `AsciiWallpaperCanvas.tsx`. DPR menentukan ukuran pixel canvas `Math.max(1, Math.round(width * dpr)) × Math.max(1, Math.round(height * dpr))` dan juga dipakai `computeGrid` untuk menghitung ukuran sel `aw`/`ah` serta atlas.
- Tick worker: `tick(now)` langsung berhenti tanpa menjadwalkan rAF berikutnya bila `hidden || paused || contextLost || !theme`. Bila aktif, frame dirender hanya jika `now - lastFrameTs >= gap`; `dt` dibatasi `Math.min((now - lastFrameTs) / 1000, 0.3)` lalu `simTime += dt`.
- Status aktivitas di `WorkerAsciiCanvas` berasal dari listener `visibilitychange`, `focus`, dan `blur` yang memanggil `onActivity()` dan mengirim pesan `activity` (`focused: document.hasFocus(), hidden: document.hidden`), serta listener `resize` yang mengirim pesan `resize`. `Fallback2DAsciiCanvas` memiliki listener setara (`resize`, `visibilitychange`, `focus`, `blur`) yang mengatur loop dan flag `focused` secara lokal. Saat `hidden` menjadi true, worker memanggil `stopLoop()`; saat kembali terlihat dari hidden, worker merender satu frame lalu `scheduleLoop()`. Perubahan fokus saja tidak menghentikan loop, tetapi mengubah `gap` frame berikutnya.
- Di worker, `config` dengan `paused = true` memanggil `scheduleLoop()`; `scheduleLoop()` menghentikan loop dan bila `reportStats` aktif mengirim `emitStats(0)`.
- Statistik awal saat `init` (worker) dan saat mount (fallback 2D) memakai estimasi `paused || hidden ? 0 : focused ? (perfProfile === "lite" ? 30 : 60) : 12`. Setelah itu FPS dihitung dari jumlah frame dalam jendela minimal `750 ms`: `Math.round((statsFrames * 1000) / span)`.
- **`rendererStats` (`backend`, `fps`) hanya dilaporkan saat drawer terbuka**: `AsciiWallpaperCanvas` mengirim `reportStats={state.pickerOpen}` ke `WorkerAsciiCanvas` dan `Fallback2DAsciiCanvas`. Pengiriman `reportStats` lewat `config` memperbarui nilai di worker tanpa membuat ulang worker. Akumulasi sampel FPS periodik di worker (`if (renderOneFrame() && reportStats)`) dan di fallback 2D (`if (snap.reportStats)`) hanya berjalan saat `reportStats` true, yaitu saat `pickerOpen`. Saat drawer tertutup, loop tetap merender tetapi tidak ada pembaruan FPS berkala; pengecualiannya: stat awal saat mount/init (dikirim tanpa memandang `reportStats`), `emitStats(0)` dari worker saat hidden/paused hanya bila `reportStats` true, `setRendererStats({ backend: "main-2d", fps: 0 })` dari `schedule()` fallback saat paused/hidden, dan reset `{ backend: "idle", fps: 0 }` saat cleanup. Nilai ini diteruskan ke store lewat `asciiWallpaperActions.setRendererStats({ backend, fps })`.
- Status yang ditampilkan drawer berdasarkan `state.rendererStats` dan kondisi tema: `webgl2-worker` → `WebGL2 · <fps> FPS` (fallback teks `60 FPS` bila fps 0); `worker-2d` → `Worker 2D · <fps> FPS` (atau `ready`); `main-2d` → `Canvas 2D · <fps> FPS` (atau `ready`); `idle` → `Starting...`. Kondisi khusus: `theme === "off"` → `Off`; `acrylic` → `Acrylic CSS`; mode `picture` → `Picture`; `paused` → `Paused · 0 FPS`.
- `drawAsciiScene.computeGrid` dan `draw` memakai `SCALES = { fine: 11, normal: 14, chunky: 18 }` untuk `prefs.scale`; `glyphs` valid adalah `ascii`, `braille`, `blocks`, `katakana`.

## 6. Troubleshooting & FAQ

### Layar kosong atau crash setelah update T3 Code

Pilih **View → Restore Bundled Frontend** di aplikasi desktop T3 Code. Menu ini dimiliki aplikasi desktop dan menghapus pilihan frontend kustom yang tersimpan, sehingga tetap bisa dipakai walaupun halaman kustom blank atau macet. Pada halaman error/crash juga tersedia opsi **Use bundled frontend**.

### Versi T3 Code Desktop tidak cocok dengan `v0.1.16`

Cek versi terpasang di aplikasi desktop T3 Code. Tag rilis upstream adalah `v` diikuti versi terpasang, misalnya `v0.1.16` atau `v0.1.17`. Jika tag untuk versi tersebut tidak ada, jangan paksa rebase ke tag lain; minta versi/tag yang cocok terlebih dahulu.

Di PowerShell 5.1, dengan asumsi perubahan fork sudah di-commit pada branch fitur (atau disimpan dulu):

```powershell
git status
git remote -v
# Jika origin adalah fork dan remote upstream belum ada:
git remote add upstream https://github.com/pingdotgg/t3code.git
git fetch upstream --tags
git tag --list "v0.1.*"
git switch -c rebase-v0.1.17
git rebase v0.1.17
```

Jika checkout Anda menggunakan `origin` yang menunjuk langsung ke `pingdotgg/t3code`, gunakan `git fetch origin --tags` dan `git rebase v0.1.17`. Ganti `v0.1.17` dengan tag `v<versi>` yang sesuai. Jika working tree kotor, commit dulu atau simpan dengan `git stash push -u -m "ascii-wallpapers"` sebelum membuat branch/rebase, lalu selesaikan konflik (terutama `UsageLimitsPooled.tsx` dan `ChatView.tsx`) dengan mempertahankan intent fork dan mengikuti API upstream. Setelah rebase, jalankan `vp i`, `vp run check`, lalu build ulang.

### `vp` tidak dikenali di PowerShell Windows

Vite+ di Windows terpasang di `%LOCALAPPDATA%\vite-plus\bin\vp.exe`. Di PowerShell, panggil dengan path absolut atau tambahkan direktorinya ke `PATH`. Contoh tanpa mengubah `PATH`:

```powershell
& "$env:LOCALAPPDATA\vite-plus\bin\vp.exe" --version
& "$env:LOCALAPPDATA\vite-plus\bin\vp.exe" i
& "$env:LOCALAPPDATA\vite-plus\bin\vp.exe" run dev:web
```

Jika ingin memakai `vp` langsung, tambahkan `%LOCALAPPDATA%\vite-plus\bin` ke `PATH` lalu buka terminal baru. Instalasi Vite+ di Windows juga tersedia lewat `irm https://vite.plus/ps1 | iex`.

### Status drawer menunjukkan `Worker 2D` atau `Canvas 2D`, bukan `WebGL2`

- **`Worker 2D` (`worker-2d`)**: OffscreenCanvas dan worker berjalan, tetapi `getContext("webgl2")` atau pembuatan pipeline WebGL2 gagal, lalu worker berhasil mendapatkan konteks 2D pada OffscreenCanvas. Penyebab umum: WebGL2 tidak didukung/dinonaktifkan, driver GPU bermasalah, atau akselerasi hardware tidak tersedia.
- **`Canvas 2D` (`main-2d`)**: worker tidak dipakai atau gagal, lalu `Fallback2DAsciiCanvas` menggambar di main thread. Penyebab: browser/WebView tidak mendukung `Worker`, `OffscreenCanvas`, atau `transferControlToOffscreen`; transfer/worker creation error; worker `onerror`; worker mengirim `fallback` (termasuk `webgl2-restore-failed` saat restore context gagal); atau `prefs.theme === "custom"` dalam mode ASCII karena `useWorker` mengecualikan tema `custom`.
- Untuk tema `custom` mode `picture`, status memang `Picture` dan canvas tidak dirender; untuk `acrylic`, status `Acrylic CSS`; untuk `off`, status `Off`; saat dijeda, status `Paused · 0 FPS`. Hanya backend `webgl2-worker` yang menampilkan label `WebGL2`.
- Jika status berubah ke fallback setelah context loss, worker mencoba restore; kegagalan restore mengirim fallback dan menyebabkan perpindahan ke `Fallback2DAsciiCanvas`. Ini bukan error UI, melainkan jalur kompatibilitas.

### Batas dan format upload media custom

`asciiWallpaperActions.uploadCustomMedia(file)` memeriksa `file.type` dan `file.size` sebelum memuat media:

| Jenis | MIME yang diterima | Batas ukuran | Pesan error bila melebihi batas |
| --- | --- | --- | --- |
| Gambar | `image/png`, `image/jpeg`, `image/webp`, `image/gif` | `25 * 1024 * 1024` byte (25 MB) | `Ukuran gambar maksimal 25 MB.` |
| Video | `video/mp4`, `video/webm` | `80 * 1024 * 1024` byte (80 MB) | `Ukuran video maksimal 80 MB.` |

- MIME lain ditolak dengan pesan `Format tidak didukung. Gunakan PNG, JPEG, WebP, GIF, MP4, atau WebM.`. Atribut `accept` pada input drawer berisi `image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm`.
- Setelah lolos, media dimuat sebagai `HTMLImageElement` atau `HTMLVideoElement` (`video` diberi `muted`, `loop`, `playsInline`, `preload = "auto"`), lalu `extractThemeFromSource()` mengambil sampel `64×40` untuk menghasilkan palet dan tema custom. Mode `ASCII` memakai `Fallback2DAsciiCanvas` (main-2d) dengan sampler `sampleCustomGrid` (`globalThis.__agyCustomSample`); mode `Picture` menampilkan media langsung dengan `objectFit: cover` dan overlay hitam dengan opacity `Math.max(0, Math.min(0.85, customMediaDim / 100))` (`customMediaDim` dibatasi `0..85`).
- File yang gagal dibaca menghasilkan pesan `Gagal membaca file gambar/video tersebut.` dan Blob URL dibersihkan.

### Clearance titlebar Windows pada `AsciiWallpaperDrawer`

Overlay drawer di-portal ke `document.body` dengan class:

```text
fixed inset-0 z-[90] flex justify-end pt-[var(--workspace-topbar-height,44px)]
```

`pt-[var(--workspace-topbar-height,44px)]` memberi padding atas setinggi titlebar workspace (fallback `44px`) sehingga panel drawer tidak tertutup titlebar/area drag Windows. Panel `<aside>` juga memakai `[-webkit-app-region:no-drag]` agar kontrol di dalam drawer tetap bisa diklik. Jika tinggi titlebar kustom berubah, pastikan variabel CSS `--workspace-topbar-height` diisi dengan benar; jangan menghapus padding atas atau `no-drag` saat memodifikasi drawer.
