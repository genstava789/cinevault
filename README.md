# CineVault

Aplikasi web katalog & streaming film/serial TV modern berbasis **Vite 8**, **React 19**, **Tailwind CSS v4 (Dark Glassmorphism)**, **Hono**, **Cloudflare Workers**, dan **Cloudflare D1**, dilengkapi CMS bergaya blog dengan **TMDB Auto-Fill**, **Google Drive Quick Auth**, serta **Backend VPS Media Server (Python + FastAPI)** untuk download via `aria2c`, optimisasi streaming/konversi audio AAC dengan `ffmpeg`, dan penggabungan softsub (`.srt`, `.vtt`, `.ass`) tanpa re-encode video menggunakan `ffmpeg` / `mkvmerge`.

## Fitur Utama

- **Dynamic Hero Banner Slider:** Layout poster lebih terang dengan tombol navigasi slide kiri/kanan di pojok kiri bawah, pagination dots, dan tab untuk berpindah sumber konten (**Recently Added**, **Trending**, **Top Rating**).
- **Section Film Indonesia (20 Item):** Menampilkan film berbahasa Indonesia dengan prioritas konten CMS (`/admin`) dan fallback otomatis dari TMDB API hingga 20 item.
- **Mobile Horizontal Carousel:** Touch swipe halus menggunakan Embla Carousel beserta navigasi desktop.
- **TMDB-First dengan Override Opsional:** Metadata, sinopsis, pemeran, dan trailer otomatis dari TMDB API v3 (client-side fetch + `localStorage` caching) serta fallback offline/tanpa API key.
- **CMS `/admin` Lengkap:**
  - Input `URL Video` multi-sumber: URL langsung, **Upload from Drive** (Quick Auth via URL `credentials.json`), **Upload from Server (VPS)** (browse file lokal VPS, download direct URL via `aria2c`, atau salin langsung dari Google Drive), serta **Encode / Add Subtitle** lintas sumber.
  - Pengaturan Google Drive Quick Auth & Backend VPS terintegrasi rapi di modal **Pengaturan Global CMS (D1)**.
  - Editor Markdown dengan Rich-Text Toolbar & Live Preview (opsional), penjadwalan `published_at`, serta dukungan opsional S3-compatible bucket.
- **100% Free-Tier Friendly:** Frontend & Worker berjalan di Cloudflare Workers/Assets + D1, sementara pemrosesan media berat ditangani secara terpisah di VPS melalui Docker.

## Setup Lokal (Frontend & Cloudflare Worker)

1. Salin template konfigurasi:
   ```bash
   cp .env.example .env
   cp .dev.vars.example .dev.vars
   ```
2. Isi `VITE_TMDB_API_KEY` di `.env` serta `ADMIN_PASSWORD` dan `JWT_SECRET` di `.dev.vars`.
3. Terapkan migrasi D1 lokal:
   ```bash
   npm run db:migrate:local
   ```
4. Jalankan server pengembangan Vite 8 + Cloudflare Workers (`workerd`):
   ```bash
   npm run dev
   ```

## Perintah Verifikasi & Deploy Worker

- `npm run typecheck` — Type checking TypeScript (App & Worker)
- `npm run lint` — OXLint + `oxlint-tailwindcss`
- `npm run fmt:check` — OXFmt format check
- `npm run test` — Unit & integration tests (Vitest)
- `npm run db:migrate:remote` — Terapkan skema D1 ke Cloudflare produksi
- `npm run deploy` — Build Vite 8 & deploy ke Cloudflare Workers

---

## Deploy Backend VPS Media Server (Python + FastAPI) dengan Docker

Backend VPS berada di direktori [`vps-media-server/`](./vps-media-server) dan sudah dikemas dengan [`Dockerfile`](./vps-media-server/Dockerfile) serta [`docker-compose.yml`](./vps-media-server/docker-compose.yml).

Image Docker berbasis `python:3.12-slim` dan secara otomatis menyertakan:
- **FastAPI + Uvicorn** (`--proxy-headers`) untuk REST API & HTTP `206 Partial Content` Range video streaming
- **`ffmpeg` & `ffprobe`** untuk inspeksi stream, optimisasi MP4 (`+faststart`), konversi audio AAC, dan softsub muxing MP4 (`mov_text`)
- **`mkvtoolnix` (`mkvmerge`)** untuk penggabungan softsub MKV tanpa re-encode video
- **`aria2c`** untuk download direct URL multi-koneksi yang aman
- Non-root user (`appuser`) dengan volume persisten `/data/media` serta built-in Docker `HEALTHCHECK` pada endpoint `/health`

### Prasyarat VPS

- Linux VPS (Ubuntu/Debian disarankan) dengan **Docker Engine** dan **Docker Compose v2** (`docker compose version`)
- Spesifikasi disarankan: minimal **2 vCPU**, **4–8 GB RAM**, dan ruang disk mencukupi sesuai ukuran pustaka video
- Domain/subdomain HTTPS yang diarahkan ke VPS (misalnya via Nginx, Caddy, Cloudflare Tunnel, atau `boxd` proxy)

### 1. Clone Repository di VPS

```bash
git clone https://github.com/genstava789/cinevault.git
cd cinevault/vps-media-server
```

### 2. Buat & Konfigurasi File `.env`

Salin template `.env.example` lalu buat secret key acak:

```bash
cp .env.example .env
chmod 600 .env
openssl rand -hex 24
```

Edit `.env` sesuai konfigurasi VPS Anda:

```dotenv
PORT=3100
HOST_BIND_IP=0.0.0.0
HOST_MEDIA_DIR=./media
PUBLIC_BASE_URL=https://media.domain-anda.com
VPS_API_KEY=tempel-hasil-openssl-rand-hex-24-di-sini
MAX_CONCURRENT_JOBS=2
```

> **Catatan:**
> - Jika menggunakan reverse proxy di VPS yang sama (Nginx/Caddy), Anda dapat mengubah `HOST_BIND_IP=127.0.0.1` agar port `3100` tidak terbuka langsung ke internet publik.
> - Jika sudah memiliki folder media existing di VPS (misalnya `/home/boxd/cinevault-media`), arahkan `HOST_MEDIA_DIR=/home/boxd/cinevault-media`. Container otomatis menyiapkan sub-folder `library/`, `downloads/`, `encoded/`, dan `tmp/`.

### 3. Build & Jalankan Container

```bash
docker compose up -d --build
```

Pantau status container & log startup:

```bash
docker compose ps
docker compose logs -f cinevault-vps
```

### 4. Verifikasi Healthcheck & Ketersediaan Tools

Uji endpoint publik liveness:

```bash
curl -fsS http://127.0.0.1:3100/health
```

Uji autentikasi & deteksi `ffmpeg`, `ffprobe`, `mkvmerge`, serta `aria2c` (ganti `<VPS_API_KEY>` dengan nilai dari `.env`):

```bash
curl -fsS -H "Authorization: Bearer <VPS_API_KEY>" http://127.0.0.1:3100/api/vps/health
```

Respons sukses akan mengembalikan `"ok": true` beserta versi `ffmpeg`, `ffprobe`, `mkvmerge`, dan `aria2c` yang terdeteksi di dalam container.

### 5. Ekspos HTTPS ke Publik

Agar browser dan Cloudflare Worker dapat terhubung secara aman (tanpa error mixed-content HTTPS), arahkan subdomain HTTPS ke port `3100`:

- **Opsi A — Caddy (otomatis TLS Let's Encrypt):**
  ```caddyfile
  media.domain-anda.com {
      reverse_proxy 127.0.0.1:3100 {
          flush_interval -1
      }
  }
  ```

- **Opsi B — Nginx Reverse Proxy:**
  ```nginx
  server {
      listen 443 ssl http2;
      server_name media.domain-anda.com;

      # Sesuaikan sertifikat SSL Anda (mis. Certbot)
      client_max_body_size 15M;

      location / {
          proxy_pass http://127.0.0.1:3100;
          proxy_http_version 1.1;
          proxy_set_header Host $host;
          proxy_set_header X-Real-IP $remote_addr;
          proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
          proxy_set_header X-Forwarded-Proto $scheme;
          proxy_buffering off;
          proxy_request_buffering off;
          proxy_read_timeout 600s;
      }
  }
  ```

- **Opsi C — Boxd Cloud VM (`boxd.sh`):**
  ```bash
  boxd machine proxy add <nama-vm> --name media --port 3100
  ```
  Lalu gunakan URL `https://media.<nama-vm>.<region>.boxd.sh` sebagai `PUBLIC_BASE_URL`.

### 6. Hubungkan Backend VPS ke CMS `/admin`

1. Buka halaman `/admin` pada website CineVault Anda dan login.
2. Klik tombol **Pengaturan Global CMS (D1)**.
3. Pada bagian **Backend VPS (FastAPI)**, isi:
   - **VPS Backend URL**: sama dengan `PUBLIC_BASE_URL` (contoh: `https://media.domain-anda.com`)
   - **VPS API Key**: sama dengan `VPS_API_KEY` di file `.env` VPS
4. Klik **Simpan**, lalu klik **Tes Koneksi VPS** untuk memastikan status online serta tools (`ffmpeg`, `mkvmerge`, `aria2c`) aktif.
5. Kini pada form **Tambah / Edit Konten**, Anda dapat menggunakan tombol **Upload from Server (VPS)** dan **Encode / Add Subtitle** langsung dari CMS.

### 7. Perintah Operasional & Update

- **Menambah file video lokal manual ke pustaka VPS:** salin file `.mp4` atau `.mkv` ke folder `$HOST_MEDIA_DIR/library/` di host VPS — file akan langsung terbaca pada browser file VPS di CMS.
- **Update ke versi terbaru dari GitHub:**
  ```bash
  cd /path/to/cinevault
  git pull --ff-only origin main
  cd vps-media-server
  docker compose up -d --build
  ```
- **Restart / Stop container:**
  ```bash
  docker compose restart
  docker compose down
  ```
  *(Data video tetap aman di folder `HOST_MEDIA_DIR` pada host karena tersimpan di bind mount volume.)*
