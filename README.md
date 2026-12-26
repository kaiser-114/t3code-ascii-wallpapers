# ASCII Wallpapers & AI Quota HUD — Unofficial Custom Frontend for T3 Code

> **Unofficial community fork.** Repositori ini adalah fork komunitas tidak resmi berbasis `pingdotgg/t3code@v0.1.16` (branch [`ascii-wallpapers`](https://github.com/kaiser-114/t3code-ascii-wallpapers/tree/ascii-wallpapers)) dari [`pingdotgg/t3code`](https://github.com/pingdotgg/t3code). Proyek ini tidak berafiliasi dengan atau didukung oleh T3 Tools, Inc. Nama "T3 Code" adalah merek T3 Tools, Inc. dan hanya dipakai untuk atribusi serta menjelaskan kompatibilitas.

Custom frontend untuk T3 Code Desktop v0.1.16: wallpaper ASCII animatif, HUD kuota dan pemakaian token AI, serta tampilan Limits di halaman Usage. Repositori: <https://github.com/kaiser-114/t3code-ascii-wallpapers>.

## Fitur Utama

### 110 Live Animated ASCII Wallpapers

- Katalog 110 tema (termasuk slot `Your background` dan tema `Acrylic Glass`): 81 Dark, 29 Light, dalam 7 kategori: `Scenes`, `Solar System`, `Sea & Ocean`, `Nature`, `Space & Sci-Fi`, `Abstract & EQ`, `Minimal & Glass`.
- 4 glyph set: `ASCII`, `Braille`, `Blocks`, `Katakana`. 3 tingkat kepadatan grid: `Fine`, `Normal`, `Chunky`.
- Mode `Acrylic`: tema `Acrylic Glass` hanya memakai latar tiga gradient CSS (dua radial + satu linear) di layer wallpaper, tanpa canvas/WebGL; status drawer `Acrylic CSS`.
- Upload media custom (`Your background`): gambar PNG/JPEG/WebP/GIF maks. 25 MB atau video MP4/WebM maks. 80 MB. Palet tema diekstrak otomatis dari media; pilih mode `ASCII` atau `Picture` (slider `Dim` 0–85%). Blob media disimpan di IndexedDB.
- `Theme app`: saat aktif, variabel warna UI di-recolor memakai palet tema dan latar utama (chat, sidebar, header, composer) dibuat semi-transparan sesuai `Backdrop Dim` agar wallpaper terlihat; default aktif.
- Header drawer: pencarian, filter `All`/`Dark`/`Light`/`Minimal`/`Fav`, acak (`Acak tema`), pause/play, `Off`, dan tutup (`Esc`); daftar tema dikelompokkan per kategori, masing-masing dengan tombol favorit.
- Panel `Controls`: `Intensity` (10–100%), `Backdrop Dim` (0–85%), `Glyphs` (`ASCII`/`Braille`/`Blocks`/`Katakana`), `Density` (`Fine`/`Normal`/`Chunky`), checkbox `Theme app` dan `Tombol Kuota AI` (keduanya default aktif), preset `Performance`, status live, serta upload media custom.

### Renderer: Web Worker + OffscreenCanvas + WebGL2

- Tema standar dirender di Web Worker melalui `OffscreenCanvas`. Backend utama `webgl2-worker`: WebGL2 single-pass `R16UI` (`gl.R16UI` + `usampler2D`), 1 GPU draw call fullscreen triangle per frame (`gl.drawArrays(gl.TRIANGLES, 0, 3)`), `0ms` kerja render di main thread, `MAX_ATLASES = 1` untuk cache atlas jalur 2D, dan `0` pemakaian `backdrop-filter: blur` di layer wallpaper.
- Preset `Performance`: `Hemat · 30` (profil `lite`), `Smooth · 60` (default, profil `balanced`), `Ultra · HiDPI` (profil `quality`).
- FPS: target 30 FPS untuk `lite` dan 60 FPS untuk `balanced`/`quality` saat fokus; 12 FPS saat window tidak fokus (10 FPS untuk `lite`); 0 FPS saat pause atau window/tab `hidden` (render loop dihentikan).
- Indikator status live di drawer: `WebGL2 · 60 FPS`, `Worker 2D · … FPS`/`ready`, `Canvas 2D · … FPS`/`ready`, `Acrylic CSS`, `Picture`, `Paused · 0 FPS`, `Off`, atau `Starting...`.
- Fallback otomatis: WebGL2 gagal → `Worker 2D` (`OffscreenCanvas` 2D); Worker/OffscreenCanvas tidak tersedia atau gagal → `Canvas 2D` di main thread. Media custom mode `ASCII` juga memakai `Canvas 2D`; mode `Picture` dan `Acrylic` tidak memakai canvas.

### AI Quota & Token Usage HUD

- Ikon native di footer sidebar kiri bawah, sejajar dengan ikon bawaan `Settings`, `Pull requests`, `Issues`, dan `Usage` (PR/Issues mengikuti dukungan environment dan pengaturan visibilitas). Ikon kuota (ring persentase atau `Gauge`) membuka popover; ikon `ASCII Wallpapers` (Sparkles) ada di sebelahnya. Visibilitas ikon kuota diatur lewat checkbox `Tombol Kuota AI` di drawer (default aktif).
- Popover `Sisa Kuota & Token AI` (fixed kiri bawah) berisi tiga bagian:
  1. **Context Thread Aktif** — model, persentase sisa context, bar dan angka `Terpakai`/`Sisa`, serta chip token `In`, `Cache`, `Out`.
  2. **Sisa Kuota Model AI** — pooled limits per provider/akun dan HTTP quota sources: persentase `tersisa`, bar kuota, dan countdown reset. Jika ada provider yang belum memberi izin, tombol `Aktifkan Izin Usage` membuka `UsageAccessDialog` native. Jika belum ada data kuota, tersedia tombol `Refresh` dan `Buka Providers`; ikon refresh juga ada di header popover.
  3. **Pemakaian Token AI** — toggle `24j | 7h`, total token, chip `Input`/`Cached`/`Output`, dan daftar hingga 5 `Model teratas`. Tombol `Buka Usage` tampil saat izin usage belum lengkap atau belum ada pemakaian; tombol footer `Usage Lengkap →` selalu tersedia.

### Usage → Limits Command Center

Tab metrik **Limits** di halaman **Usage** menampilkan:

- Strip ringkasan 3 kartu: **Pool Health** (rata-rata sisa semua window, `QuotaDonut`, badge `Healthy`/`Moderate`/`Low`, jumlah `N windows · M providers`), **Lowest Quota** (kuota terendah `% left`/`used`, label, bar gradien), dan **Next Reset** (countdown reset terdekat atau `All full`; subteks provider/timestamp atau `No active cooldown`).
- Grid 2 kolom di desktop (`md:grid-cols-2`) untuk window dalam satu provider bila window > 1; kartu multi-akun memakai lebar penuh (`md:col-span-2`). HTTP quota sources juga tampil sebagai kartu dalam grid 2 kolom.
- Tiap kartu: `QuotaDonut` radial, bar progres gradien (untuk pool multi-akun tersegmentasi per akun, dengan nama akun dan hatch refill), tick vertikal even-pace pada bar, dan footer `Even pace N%` dengan delta buffer (`+N% buffer` / `-N% buffer`; saat menampilkan `used` menjadi `below`/`above`).
- Badge pace: `Under pace`, `On pace`, atau `Ahead of pace`. Chip countdown reset tampil di footer kartu; pool multi-akun memakai chip refill (`+N% in <durasi>`) bila ada refill, plus legend akun.
- Legend di bawah strip: `Vertical tick = even-pace target across the window · Hover or click any bar for account details`.

## Cara Pasang

### Prasyarat

- **T3 Code Desktop v0.1.16.** Cek versi di **About T3 Code**. Frontend harus cocok dengan desktop dan server yang terpasang.
- **Git.**
- **Vite+ (`vp`).** Pasang lewat [viteplus.dev/guide](https://viteplus.dev/guide/) atau [development guide](./docs/operations/00_development.md): Windows PowerShell `irm https://vite.plus/ps1 | iex`; macOS/Linux `curl -fsSL https://vite.plus | bash`. `vp` memakai versi Node yang dipin di `package.json`.

### 1. Clone dan instal dependensi

Jalankan dari folder induk:

```powershell
git clone --depth 1 --branch ascii-wallpapers https://github.com/kaiser-114/t3code-ascii-wallpapers.git
cd t3code-ascii-wallpapers
vp i
```

Di Windows, jika checkout `.repos/` gagal karena path terlalu panjang, tambahkan `-c core.longpaths=true` setelah `git` pada perintah clone.

### 2. Build frontend

Jalankan dari root checkout. Output build ada di `apps/web/dist` dan harus memiliki `index.html` di root folder tersebut.

**Windows (PowerShell 5.1)**

```powershell
Set-Location .\apps\web
Remove-Item Env:VITE_HTTP_URL -ErrorAction SilentlyContinue
Remove-Item Env:VITE_WS_URL -ErrorAction SilentlyContinue
$env:T3CODE_WEB_SOURCEMAP = "0"
vp build
```

Jika `vp` belum ada di `PATH` pada Windows, dari `apps\web` jalankan build memakai path instalasi default Vite+: `& "$env:LOCALAPPDATA\vite-plus\bin\vp.exe" build`.

**macOS / Linux (bash/zsh)**

```bash
cd apps/web && unset VITE_HTTP_URL VITE_WS_URL && T3CODE_WEB_SOURCEMAP=0 vp build
```

`VITE_HTTP_URL` dan `VITE_WS_URL` sengaja dikosongkan agar desktop bridge yang menyuplai alamat backend. `T3CODE_WEB_SOURCEMAP=0` mematikan source map build.

### 3. Aktifkan di T3 Code Desktop

1. Simpan pekerjaan yang belum terkirim. Mengganti frontend memuat ulang window; server dan agent yang berjalan tetap lanjut.
2. Di Windows/Linux, tekan **Alt** untuk menampilkan menu. Buka **View → Use Custom Frontend…**.
3. Masukkan **absolute path** ke folder `apps/web/dist` (folder yang berisi `index.html`), atau pilih lewat **Browse…**.
4. Klik **Trust and Use**. T3 Code mengingat pilihan ini di perangkat tersebut, memuat ulang window, dan memuat ulang otomatis saat isi folder build berubah.

> **Hanya gunakan kode yang Anda percayai.** Custom frontend berjalan dengan izin desktop Anda: dapat membaca percakapan, mengakses environment yang terhubung, dan menjalankan command—termasuk perubahan yang kemudian dibuat oleh agent atau kontributor lain. Gunakan dengan risiko sendiri. Ringkasan dari [`docs/user/custom-frontends.md`](./docs/user/custom-frontends.md).

### 4. Kembali ke frontend bawaan atau pemulihan

- **View → Restore Bundled Frontend** menghapus pilihan custom frontend. Menu ini milik aplikasi desktop dan tetap bisa dipakai walau halaman custom blank atau macet.
- Jika folder build hilang, perbaiki lalu pilih **Try again**. Layar gagal muat dan crash screen juga menyediakan **Use bundled frontend**.

## Shortcut & Kontrol

| Aksi | Kontrol |
| --- | --- |
| Buka/tutup drawer **ASCII Wallpapers** | `Ctrl+Alt+W` atau ikon Sparkles di footer sidebar kiri bawah |
| Buka/tutup popover **Sisa Kuota & Token AI** | `Ctrl+Alt+Q` atau ikon kuota (ring/gauge) di footer sidebar kiri bawah |
| Tutup drawer/popover yang aktif | `Esc` |
| Pilih preset performa | Tombol `Performance` di drawer: `Hemat · 30`, `Smooth · 60` (default), `Ultra · HiDPI` |
| Tampilkan/sembunyikan ikon kuota | Checkbox `Tombol Kuota AI` di drawer; popover tetap dapat dibuka lewat `Ctrl+Alt+Q` |
| Recolor UI mengikuti tema | Checkbox `Theme app` di drawer (default aktif) |

Handler shortcut menerima `Ctrl` atau `Cmd` + `Alt` (Option) + `W`/`Q` tanpa `Shift`; label UI dan tabel memakai `Ctrl+Alt+W`/`Ctrl+Alt+Q`.

Kontrol drawer lainnya: pencarian tema, filter `All`/`Dark`/`Light`/`Minimal`/`Fav`, tombol favorit per tema, acak, pause/play, `Off`, `Intensity` (10–100%), `Backdrop Dim` (0–85%), `Glyphs`, `Density`, `Theme app`, `Tombol Kuota AI`, preset `Performance`, status live, dan upload media custom (`ASCII`/`Picture`, `Dim` 0–85%).

## Cara Update ke Versi T3 Code Lebih Baru

Ikuti bagian *Keep your fork up to date* di [`docs/user/custom-frontends.md`](./docs/user/custom-frontends.md). Ringkasnya:

1. Cek versi di **About T3 Code**. Tag rilis upstream adalah `v` + versi (mis. `v0.1.16-nightly.20261208.5905`; checkout ini memakai tag `v0.1.16`). Jika tag yang cocok tidak ada, berhenti—kemungkinan aplikasi memakai build lokal atau preview.
2. Dari root checkout, tambahkan remote upstream jika belum ada, lalu ambil tag:

   ```powershell
   git remote add upstream https://github.com/pingdotgg/t3code.git
   git fetch upstream --tags
   ```

3. Commit atau sisihkan perubahan yang belum di-commit, lalu rebase ke tag versi: `git rebase vX.Y.Z` (ganti `vX.Y.Z` dengan versi aktual, misalnya `v0.1.16`). Selesaikan konflik dengan mempertahankan maksud fork sambil mengikuti API upstream yang baru. Jangan pernah push ke `upstream`.
4. Jalankan `vp i`, lalu `vp run check`; perbaiki error yang muncul akibat rebase.
5. Build ulang `apps/web/dist` memakai blok build di bagian **Cara Pasang** di atas. Saat `index.html` baru selesai ditulis, jendela T3 Code memuat ulang build tersebut.

## Dokumentasi Lengkap

- [`docs/ASCII_WALLPAPERS.md`](./docs/ASCII_WALLPAPERS.md) — dokumentasi teknis ASCII Wallpapers: arsitektur renderer (Web Worker/WebGL2 `R16UI`), bit packing grid, profil performa, referensi file & titik integrasi, penyimpanan lokal/privasi, dan troubleshooting.
- [`docs/user/custom-frontends.md`](./docs/user/custom-frontends.md) — custom frontend desktop: pemilihan build, izin trust, update fork, Tailscale/LAN, dan pemulihan.
- [`docs/operations/00_development.md`](./docs/operations/00_development.md) — setup Vite+ dan alur development upstream.

## Lisensi & Kredit

- **Lisensi:** [MIT License](./LICENSE) (Copyright (c) 2026 T3 Tools Inc.).
- **Upstream:** [`pingdotgg/t3code`](https://github.com/pingdotgg/t3code) (MIT), basis tag `v0.1.16`.
- **Wallpaper ASCII:** [`erlttt0/antigravity-ascii-wallpapers`](https://github.com/erlttt0/antigravity-ascii-wallpapers) oleh `erlttt0` & `NoelDeinhammer` (MIT). Fitur wallpaper di `apps/web/src/components/ascii-wallpapers/` (termasuk scene engine dan katalog tema) diadaptasi dari proyek tersebut; header `wallpaperScenesEngine.js` memuat teks MIT License dengan `Copyright (c) 2026 Mix4o445`.

**Trademarks and forks.** [MIT License](./LICENSE) hanya berlaku untuk kode sumber dan tidak memberikan hak atas merek, service mark, trade name, trade dress, atau branding T3 Tools, Inc. — termasuk nama **T3 Code**/**T3 Connect**/**T3 Tools**, wordmark dan logo **T3**, ikon aplikasi, serta domain resmi. Repositori ini adalah fork komunitas tidak resmi, tidak berafiliasi dengan atau didukung oleh T3 Tools, Inc., dan tidak boleh dipresentasikan sebagai rilis resmi T3 Code. Jika mendistribusikan ulang, gunakan branding sendiri, jangan memakai logo/wordmark T3 atau nama/domain "T3 Code" sebagai nama proyek, dan nyatakan secara jelas bahwa proyek tidak resmi. Kebijakan lengkap: [`TRADEMARK.md`](./TRADEMARK.md).
