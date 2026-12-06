---
description: Aturan kerja, verifikasi, GitHub push, dan Cloudflare Workers deployment untuk proyek Cinevault (LeviStream).
---

# Cinevault (LeviStream) — Agent Workflow Rules

Ikuti alur ini setiap kali menyelesaikan perubahan kode pada repositori ini:

1. **Verifikasi Sebelum Rilis**
   - Pastikan berkas yang diubah lulus format (`npx oxfmt --check <files>`), *linting* (`npm run lint`), pemeriksaan tipe (`npm run typecheck`), dan *unit test* (`npm run test`).
   - Jaga *git diff* tetap bersih hanya pada berkas yang memang diubah.

2. **Push ke GitHub & Deploy Ulang ke Cloudflare Workers**
   - Setelah perubahan selesai diverifikasi, lakukan *stage*, *commit* (menggunakan format *Conventional Commits*, mis. `feat(...): ...` atau `fix(...): ...`), dan `git push origin main`.
   - Jalankan `npm run deploy` (`npm run build && wrangler deploy --keep-vars`) untuk mempublikasikan pembaruan ke Cloudflare Workers (`cinevault`).
   - Jika perubahan juga menyentuh `video-source-worker/`, lakukan *deploy* ulang worker terkait di direktori `video-source-worker/`.
