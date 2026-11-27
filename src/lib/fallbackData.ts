import type { MediaCardItem, MediaDetail, PostRecord } from '@/types/media';

// Curated static fallback items using lightweight TMDB sizes (w342 posters, w1280 backdrops)
export const FALLBACK_TRENDING: MediaCardItem[] = [
  {
    id: 'tmdb-movie-157336',
    tmdbId: 157336,
    mediaType: 'movie',
    title: 'Interstellar',
    posterUrl: 'https://image.tmdb.org/t/p/w342/gEU2QniE6E77NI6lCU6MxlNBvIx.jpg',
    backdropUrl: 'https://image.tmdb.org/t/p/w1280/xJHokMbljvjADYdit5fK5VQsXEG.jpg',
    rating: 8.4,
    releaseYear: '2014',
    primaryGenre: 'Sci-Fi',
    qualityLabel: '2160p 4K',
  },
  {
    id: 'tmdb-movie-693134',
    tmdbId: 693134,
    mediaType: 'movie',
    title: 'Dune: Part Two',
    posterUrl: 'https://image.tmdb.org/t/p/w342/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg',
    backdropUrl: 'https://image.tmdb.org/t/p/w1280/xOMo8BRK7PfcJv9JCnx7s5hj0PX.jpg',
    rating: 8.2,
    releaseYear: '2024',
    primaryGenre: 'Sci-Fi',
    qualityLabel: '2160p 4K',
  },
  {
    id: 'tmdb-tv-94605',
    tmdbId: 94605,
    mediaType: 'tv',
    title: 'Arcane',
    posterUrl: 'https://image.tmdb.org/t/p/w342/fqldf2t8ztc9aiwn3k6mlX3tvRT.jpg',
    backdropUrl: 'https://image.tmdb.org/t/p/w1280/rkB4LyZHo1NHXFEDHl9vSD9r1lI.jpg',
    rating: 8.8,
    releaseYear: '2021',
    primaryGenre: 'Animation',
    qualityLabel: 'WEB-DL',
  },
  {
    id: 'tmdb-movie-335984',
    tmdbId: 335984,
    mediaType: 'movie',
    title: 'Blade Runner 2049',
    posterUrl: 'https://image.tmdb.org/t/p/w342/gajva2L0rPYkEWjzgFlBXCAVBE5.jpg',
    backdropUrl: 'https://image.tmdb.org/t/p/w1280/ilRyazdMJwN05exqhwK4tMKBYZs.jpg',
    rating: 7.6,
    releaseYear: '2017',
    primaryGenre: 'Sci-Fi',
    qualityLabel: 'BluRay',
  },
  {
    id: 'tmdb-tv-1396',
    tmdbId: 1396,
    mediaType: 'tv',
    title: 'Breaking Bad',
    posterUrl: 'https://image.tmdb.org/t/p/w342/ztkUQFLlC19CCMYHW9o1zWhJRNq.jpg',
    backdropUrl: 'https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg',
    rating: 8.9,
    releaseYear: '2008',
    primaryGenre: 'Drama',
    qualityLabel: '1080p',
  },
  {
    id: 'tmdb-movie-496243',
    tmdbId: 496243,
    mediaType: 'movie',
    title: 'Parasite',
    posterUrl: 'https://image.tmdb.org/t/p/w342/7IiTTgloJzvGI1TAYymCfbfl3vT.jpg',
    backdropUrl: 'https://image.tmdb.org/t/p/w1280/TU9NIjwzjoKPwQHoHshkFcQUCG.jpg',
    rating: 8.5,
    releaseYear: '2019',
    primaryGenre: 'Thriller',
    qualityLabel: '1080p',
  },
];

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
    thumbnail_url: 'https://image.tmdb.org/t/p/w342/gEU2QniE6E77NI6lCU6MxlNBvIx.jpg',
    backdrop_url: 'https://image.tmdb.org/t/p/w1280/xJHokMbljvjADYdit5fK5VQsXEG.jpg',
    quality_label: '2160p 4K',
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
    thumbnail_url: 'https://image.tmdb.org/t/p/w342/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg',
    backdrop_url: 'https://image.tmdb.org/t/p/w1280/xOMo8BRK7PfcJv9JCnx7s5hj0PX.jpg',
    quality_label: '2160p 4K',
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
      'Tambahkan VITE_TMDB_API_KEY untuk memuat sinopsis, daftar pemeran, dan rekomendasi lengkap secara langsung dari TMDB API.',
    posterUrl: match.posterUrl.replace('/w342/', '/w500/'),
    backdropUrl: match.backdropUrl,
    releaseDate: match.releaseYear ? `${match.releaseYear}-01-01` : null,
    releaseYear: match.releaseYear,
    runtimeMinutes: mediaType === 'movie' ? 148 : 50,
    voteAverage: match.rating,
    voteCount: 12450,
    genres: [match.primaryGenre || 'Drama', 'Sci-Fi', 'Adventure'],
    statusLabel: 'Released',
    cast: [],
    trailerUrl: 'https://www.youtube.com/watch?v=zSWdZVtXT7E',
    recommendations: FALLBACK_TRENDING.filter((i) => i.tmdbId !== match.tmdbId).slice(0, 6),
  };
}
