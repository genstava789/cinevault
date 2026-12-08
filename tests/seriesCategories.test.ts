import { describe, expect, it } from 'vitest';
import {
  getSeriesCategoryConfig,
  parseSeriesCategory,
  SERIES_CATEGORIES,
} from '../src/lib/seriesCategories';
import {
  filterJapaneseCmsSeries,
  mergeSeriesItems,
  TMDB_ANIMATION_GENRE_ID,
} from '../src/lib/tmdb';
import type { MediaCardItem } from '../src/types/media';

function makeSeriesCard(tmdbId: number, overrides: Partial<MediaCardItem> = {}): MediaCardItem {
  return {
    id: `${overrides.hasCmsPost ? 'cms' : 'tmdb-tv'}-${tmdbId}`,
    tmdbId,
    mediaType: 'tv',
    title: `Series ${tmdbId}`,
    posterUrl: `https://image.tmdb.org/t/p/w342/poster-${tmdbId}.jpg`,
    backdropUrl: null,
    rating: 8.1,
    releaseYear: '2025',
    originalLanguage: 'ko',
    releaseType: 'WEB-DL',
    resolution: '1080p',
    qualityLabel: '1080p',
    ...overrides,
  };
}

describe('Series Terbaru categories & dropdown config', () => {
  it('exposes the 5 required dropdown categories in exact order with matching view-all links', () => {
    expect(SERIES_CATEGORIES.map((c) => c.dropdownLabel)).toEqual([
      'Semua',
      'K-Drama',
      'C-Drama',
      'J-Drama',
      'Anime',
    ]);

    expect(getSeriesCategoryConfig('all')).toMatchObject({
      dropdownLabel: 'Semua',
      pillLabel: 'Series Terbaru',
      viewAllTo: '/tv?sort=newest',
      originalLanguage: null,
    });

    expect(getSeriesCategoryConfig('kdrama')).toMatchObject({
      pillLabel: 'K-Drama',
      viewAllTo: '/tv?category=kdrama',
      originalLanguage: 'ko',
    });

    expect(getSeriesCategoryConfig('cdrama')).toMatchObject({
      pillLabel: 'C-Drama',
      viewAllTo: '/tv?category=cdrama',
      originalLanguage: 'zh',
    });

    expect(getSeriesCategoryConfig('jdrama')).toMatchObject({
      pillLabel: 'J-Drama',
      viewAllTo: '/tv?category=jdrama',
      originalLanguage: 'ja',
    });

    expect(getSeriesCategoryConfig('anime')).toMatchObject({
      pillLabel: 'Anime',
      viewAllTo: '/tv?category=anime',
      originalLanguage: 'ja',
      withGenres: String(TMDB_ANIMATION_GENRE_ID),
    });
  });

  it('normalizes valid and unknown category query params safely', () => {
    expect(parseSeriesCategory('kdrama')).toBe('kdrama');
    expect(parseSeriesCategory('C-Drama')).toBe('all');
    expect(parseSeriesCategory('CDRAMA')).toBe('cdrama');
    expect(parseSeriesCategory(' jdrama ')).toBe('jdrama');
    expect(parseSeriesCategory('anime')).toBe('anime');
    expect(parseSeriesCategory(null)).toBe('all');
    expect(parseSeriesCategory('')).toBe('all');
  });
});

describe('mergeSeriesItems & Japanese CMS category separation', () => {
  it('prioritizes CMS TV series, deduplicates TMDB fallback items, and filters out movies', () => {
    const cms = [
      makeSeriesCard(1001, { hasCmsPost: true, title: 'CMS K-Drama 1' }),
      makeSeriesCard(1002, { hasCmsPost: true, title: 'CMS K-Drama 2' }),
      makeSeriesCard(9999, {
        hasCmsPost: true,
        mediaType: 'movie',
        title: 'Movie Should Be Ignored',
      }),
    ];
    const api = [
      makeSeriesCard(1001, { hasCmsPost: false, title: 'TMDB Duplicate 1001' }),
      makeSeriesCard(2001, { hasCmsPost: false, title: 'TMDB K-Drama 2001' }),
      makeSeriesCard(2002, { hasCmsPost: false, title: 'TMDB K-Drama 2002' }),
    ];

    const merged = mergeSeriesItems(cms, api, 20);
    expect(merged.map((m) => m.tmdbId)).toEqual([1001, 1002, 2001, 2002]);
    expect(merged[0]).toMatchObject({ tmdbId: 1001, hasCmsPost: true, title: 'CMS K-Drama 1' });
    expect(merged[2]).toMatchObject({ tmdbId: 2001, hasCmsPost: false });
  });

  it('returns an empty list cleanly when neither CMS nor TMDB provides items', () => {
    expect(mergeSeriesItems([], [], 20)).toEqual([]);
  });

  it('separates Japanese live-action J-Drama from Animation Anime using TMDB genre IDs', () => {
    const jaSeries = [
      makeSeriesCard(37854, {
        hasCmsPost: true,
        originalLanguage: 'ja',
        title: 'One Piece',
      }),
      makeSeriesCard(110316, {
        hasCmsPost: true,
        originalLanguage: 'ja',
        title: 'Alice in Borderland',
      }),
      makeSeriesCard(50001, {
        hasCmsPost: true,
        originalLanguage: 'ko',
        title: 'Korean Series Ignored',
      }),
    ];

    const genreMap: Record<number, number[]> = {
      37854: [10759, 35, TMDB_ANIMATION_GENRE_ID],
      110316: [18, 9648, 10759],
    };

    const anime = filterJapaneseCmsSeries(jaSeries, 'anime', genreMap);
    const jdrama = filterJapaneseCmsSeries(jaSeries, 'jdrama', genreMap);

    expect(anime.map((i) => i.title)).toEqual(['One Piece']);
    expect(jdrama.map((i) => i.title)).toEqual(['Alice in Borderland']);
  });
});
