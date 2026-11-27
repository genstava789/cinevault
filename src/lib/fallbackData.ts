import type { MediaCardItem, MediaDetail, PostRecord } from '@/types/media';

// Curated static fallback items so the UI stays cinematic and functional
// even before TMDB_API_KEY is configured or if the backend is offline.
export const FALLBACK_TRENDING: MediaCardItem[] = [
  {
    id: 'tmdb-movie-157336',
    tmdbId: 157336,
    mediaType: 'movie',
    title: 'Interstellar',
    posterUrl: 'https://image.tmdb.org/t/p/w500/gEU2QniE6E77NI6lCU6MxlNBvIx.jpg',
    backdropUrl: 'https://image.tmdb.org/t/p/original/xJHokMbljvjADYdit5fK5VQsXEG.jpg',
    rating: 8.4,
    releaseYear: '2014',
    qualityLabel: '4K IMAX',
    overview:
      'Ketika Bumi menjadi tidak lagi layak huni, seorang mantan pilot NASA memimpin tim penjelajah melewati lubang cacing demi mencari rumah baru bagi umat manusia.',
  },
  {
    id: 'tmdb-movie-693134',
    tmdbId: 693134,
    mediaType: 'movie',
    title: 'Dune: Part Two',
    posterUrl: 'https://image.tmdb.org/t/p/w500/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg',
    backdropUrl: 'https://image.tmdb.org/t/p/original/xOMo8BRK7PfcJv9JCnx7s5hj0PX.jpg',
    rating: 8.2,
    releaseYear: '2024',
    qualityLabel: '4K Dolby',
    overview:
      'Paul Atreides bersatu dengan Chani dan suku Fremen sembari menempuh jalan balas dendam terhadap para konspirator yang menghancurkan keluarganya.',
  },
  {
    id: 'tmdb-tv-94605',
    tmdbId: 94605,
    mediaType: 'tv',
    title: 'Arcane',
    posterUrl: 'https://image.tmdb.org/t/p/w500/fqldf2t8ztc93wn3kMx integer',
    backdropUrl: 'https://image.tmdb.org/t/p/original/q8eejfqfwl87t2J61fM27K36X2h.jpg',
    rating: 8.8,
    releaseYear: '2021',
    qualityLabel: 'WEB-DL',
    overview:
      'Di tengah ketegangan antara kota utopis Piltover dan kota bawah tanah Zaun yang tertindas, dua saudari bertarung di sisi berseberangan.',
  },
  {
    id: 'tmdb-movie-335984',
    tmdbId: 335984,
    mediaType: 'movie',
    title: 'Blade Runner 2049',
    posterUrl: 'https://image.tmdb.org/t/p/w500/gajva2L0rPYkEWjzgFlBXCAVBE5.jpg',
    backdropUrl: 'https://image.tmdb.org/t/p/original/ilRyazdMJwN05exqhwK4tMKBYZs.jpg',
    rating: 7.6,
    releaseYear: '2017',
    qualityLabel: 'Bluray',
    overview:
      'Penemuan rahasia yang telah lama terkubur oleh seorang Blade Runner muda membawanya dalam misi melacak Rick Deckard yang hilang selama tiga dekade.',
  },
  {
    id: 'tmdb-tv-1396',
    tmdbId: 1396,
    mediaType: 'tv',
    title: 'Breaking Bad',
    posterUrl: 'https://image.tmdb.org/t/p/w500/ztkUQFLlC19CCMYHW9o1zWhJRNq.jpg',
    backdropUrl: 'https://image.tmdb.org/t/p/original/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg',
    rating: 8.9,
    releaseYear: '2008',
    qualityLabel: 'Bluray',
    overview:
      'Seorang guru kimia SMA yang didiagnosis kanker paru-paru beralih membuat dan menjual sabu demi menjamin masa depan finansial keluarganya.',
  },
  {
    id: 'tmdb-movie-496243',
    tmdbId: 496243,
    mediaType: 'movie',
    title: 'Parasite',
    posterUrl: 'https://image.tmdb.org/t/p/w500/7IiTTgloJzvGI1TAYymCfbfl3vT.jpg',
    backdropUrl: 'https://image.tmdb.org/t/p/original/TU9NIjwzjoKPwQHoHshkFcQUCG.jpg',
    rating: 8.5,
    releaseYear: '2019',
    qualityLabel: '4K HDR',
    overview:
      'Keserakahan dan diskriminasi kelas mengancam hubungan simbiosis yang baru terbentuk antara keluarga kaya Park dan keluarga miskin Kim.',
  },
];

// Fix Arcane poster URL to a known valid TMDB poster path
FALLBACK_TRENDING[2].posterUrl = 'https://image.tmdb.org/t/p/w500/fqldf2t8ztc93wn3kMx8X3cE2hI.jpg';

export const FALLBACK_TOP_RATED: MediaCardItem[] = [
  FALLBACK_TRENDING[4],
  FALLBACK_TRENDING[2],
  FALLBACK_TRENDING[5],
  FALLBACK_TRENDING[0],
  FALLBACK_TRENDING[1],
  FALLBACK_TRENDING[3],
];

export const FALLBACK_SAMPLE_POSTS: PostRecord[] = [
  {
    id: 1,
    tmdb_id: 157336,
    media_type: 'movie',
    title: 'Interstellar',
    slug: 'interstellar',
    video_url: 'https://www.youtube.com/watch?v=zSWdZVtXT7E',
    thumbnail_url: 'https://image.tmdb.org/t/p/w500/gEU2QniE6E77NI6lCU6MxlNBvIx.jpg',
    backdrop_url: 'https://image.tmdb.org/t/p/original/xJHokMbljvjADYdit5fK5VQsXEG.jpg',
    quality_label: '4K IMAX',
    release_year: '2014',
    vote_average: 8.4,
    markdown_content:
      '### Catatan Kurasi\n\nKarya fiksi ilmiah epik Christopher Nolan dengan skor musik legendaris Hans Zimmer dan sinematografi 70mm IMAX.\n\n- **Audio:** Dolby Atmos / DTS-HD\n- **Status:** Tersedia trailer & stream demo publik',
    status: 'published',
    published_at: '2026-01-15T12:00:00.000Z',
    updated_at: '2026-01-15T12:00:00.000Z',
  },
  {
    id: 2,
    tmdb_id: 693134,
    media_type: 'movie',
    title: 'Dune: Part Two',
    slug: 'dune-part-two',
    video_url: 'https://www.youtube.com/watch?v=Way9Dexny3w',
    thumbnail_url: 'https://image.tmdb.org/t/p/w500/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg',
    backdrop_url: 'https://image.tmdb.org/t/p/original/xOMo8BRK7PfcJv9JCnx7s5hj0PX.jpg',
    quality_label: '4K Dolby',
    release_year: '2024',
    vote_average: 8.2,
    markdown_content: null,
    status: 'published',
    published_at: '2026-01-10T10:00:00.000Z',
    updated_at: '2026-01-10T10:00:00.000Z',
  },
];

export function getFallbackDetail(mediaType: 'movie' | 'tv', tmdbId: number): MediaDetail {
  const match =
    FALLBACK_TRENDING.find((item) => item.tmdbId === tmdbId && item.mediaType === mediaType) ??
    FALLBACK_TRENDING[0];

  return {
    tmdbId: match.tmdbId,
    mediaType: match.mediaType,
    title: match.title,
    tagline: 'Sinema Pilihan CineVault',
    overview:
      match.overview ||
      'Tambahkan VITE_TMDB_API_KEY untuk memuat sinopsis, daftar pemeran, dan rekomendasi lengkap secara langsung dari TMDB API.',
    posterUrl: match.posterUrl,
    backdropUrl: match.backdropUrl,
    releaseDate: match.releaseYear ? `${match.releaseYear}-01-01` : null,
    releaseYear: match.releaseYear,
    runtimeMinutes: mediaType === 'movie' ? 148 : 50,
    voteAverage: match.rating,
    voteCount: 12450,
    genres: ['Sci-Fi', 'Drama', 'Adventure'],
    statusLabel: 'Released',
    cast: [],
    trailerUrl: 'https://www.youtube.com/watch?v=zSWdZVtXT7E',
    recommendations: FALLBACK_TRENDING.filter((i) => i.tmdbId !== match.tmdbId).slice(0, 6),
  };
}
