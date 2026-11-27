# CineVault

Aplikasi web katalog & streaming film/serial TV modern berbasis **Vite 8**, **React 19**, **Tailwind CSS v4 (Dark Glassmorphism)**, **Hono**, **Cloudflare Workers**, dan **Cloudflare D1**, dilengkapi CMS bergaya blog dengan **TMDB Auto-Fill**, editor Markdown opsional, dan dukungan opsional S3-compatible bucket.

## Fitur Utama

- **Dynamic Hero Banner Slider:** Tab glassmorphism untuk berpindah sumber antara **Recently Added** (CMS D1), **Trending** (TMDB `/trending/all/day`), dan **Top Rating** (TMDB `/movie/top_rated` & `/tv/top_rated`).
- **Mobile Horizontal Carousel:** Touch swipe halus menggunakan Embla Carousel beserta navigasi desktop.
- **TMDB-First dengan Override Opsional:** Metadata, sinopsis, pemeran, dan trailer otomatis dari TMDB API v3 (client-side fetch + `localStorage` caching) serta fallback offline/tanpa API key.
- **CMS Super Simpel (Hanya 2 Field Wajib):**
  - `URL Video` (YouTube, Vimeo, `.mp4`, `.m3u8`)
  - `URL Gambar / Thumbnail` (otomatis dari TMDB CDN `image.tmdb.org`, URL eksternal, atau unggah ke bucket S3 opsional)
  - Editor Markdown dengan Rich-Text Toolbar & Live Preview (opsional) + penjadwalan `published_at`.
- **100% Free-Tier Friendly:** Aset statis disajikan langsung via Cloudflare Assets/CDN, indeks SQL D1 teroptimasi, header `Cache-Control`, serta penyimpanan S3 sepenuhnya opsional.

## Setup Lokal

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

## Perintah Verifikasi & Deploy

- `npm run typecheck` — Type checking TypeScript (App & Worker)
- `npm run lint` — OXLint + `oxlint-tailwindcss`
- `npm run fmt:check` — OXFmt format check
- `npm run test` — Unit & integration tests (Vitest)
- `npm run db:migrate:remote` — Terapkan skema D1 ke Cloudflare produksi
- `npm run deploy` — Build Vite 8 & deploy ke Cloudflare Workers
