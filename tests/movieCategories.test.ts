import { describe, expect, it } from 'vitest';
import {
  getMovieCategoryConfig,
  MOVIE_CATEGORIES,
  parseMovieCategory,
} from '../src/lib/movieCategories';
import {
  filterCmsMoviesByCategory,
  getGenresByMediaType,
  TMDB_ANIMATION_GENRE_ID,
} from '../src/lib/tmdb';
import type { MediaCardItem } from '../src/types/media';

function makeMovieCard(tmdbId: number, overrides: Partial<MediaCardItem> = {}): MediaCardItem {
  return {
    id: `cms-${tmdbId}`,
    tmdbId,
    mediaType: 'movie',
    title: `Movie ${tmdbId}`,
    posterUrl: `https://image.tmdb.org/t/p/w342/poster-${tmdbId}.jpg`,
    backdropUrl: null,
    rating: 7.9,
    releaseYear: '2024',
    originalLanguage: 'en',
    primaryGenre: 'Drama',
    releaseType: 'WEB-DL',
    resolution: '1080p',
    qualityLabel: '1080p',
    hasCmsPost: true,
    ...overrides,
  };
}

describe('Movie catalog categories config', () => {
  it('exposes Western, Oscar Movie, Box Office, and regional categories', () => {
    expect(MOVIE_CATEGORIES.map((c) => c.key)).toEqual([
      'all',
      'western',
      'oscar',
      'box_office',
      'indonesia',
      'korea',
      'anime_movie',
      'classic',
    ]);

    expect(getMovieCategoryConfig('western')).toMatchObject({
      dropdownLabel: 'Western',
      originalLanguage: 'en',
      withOriginCountry: 'US|GB|CA|AU|NZ',
    });

    expect(getMovieCategoryConfig('oscar')).toMatchObject({
      dropdownLabel: 'Oscar Movie',
      minRating: 7.6,
      defaultDiscoverSort: 'vote_average.desc',
    });

    expect(getMovieCategoryConfig('box_office')).toMatchObject({
      dropdownLabel: 'Box Office',
      defaultDiscoverSort: 'revenue.desc',
    });
  });

  it('normalizes valid and unknown movie category query params safely', () => {
    expect(parseMovieCategory('western')).toBe('western');
    expect(parseMovieCategory(' OSCAR ')).toBe('oscar');
    expect(parseMovieCategory('box_office')).toBe('box_office');
    expect(parseMovieCategory('anime_movie')).toBe('anime_movie');
    expect(parseMovieCategory('unknown')).toBe('all');
    expect(parseMovieCategory(null)).toBe('all');
  });

  it('filters CMS movies accurately by category', () => {
    const items = [
      makeMovieCard(1, {
        title: 'Oppenheimer',
        originalLanguage: 'en',
        rating: 8.2,
        releaseYear: '2023',
      }),
      makeMovieCard(2, {
        title: 'The Godfather',
        originalLanguage: 'en',
        rating: 8.7,
        releaseYear: '1972',
      }),
      makeMovieCard(3, {
        title: 'Low Rated',
        originalLanguage: 'en',
        rating: 5.5,
        releaseYear: '2024',
      }),
      makeMovieCard(4, {
        title: 'Spirited Away',
        originalLanguage: 'ja',
        rating: 8.5,
        releaseYear: '2001',
        primaryGenre: 'Animation',
      }),
      makeMovieCard(5, {
        title: 'Godzilla Minus One',
        originalLanguage: 'ja',
        rating: 7.9,
        releaseYear: '2023',
        primaryGenre: 'Action',
      }),
      makeMovieCard(6, {
        title: 'Sengkolo',
        originalLanguage: 'id',
        rating: 6.4,
        releaseYear: '2024',
      }),
    ];

    expect(filterCmsMoviesByCategory(items, 'oscar').map((m) => m.title)).toEqual([
      'Oppenheimer',
      'The Godfather',
      'Spirited Away',
      'Godzilla Minus One',
    ]);
    expect(filterCmsMoviesByCategory(items, 'classic').map((m) => m.title)).toEqual([
      'The Godfather',
    ]);
    expect(filterCmsMoviesByCategory(items, 'indonesia').map((m) => m.title)).toEqual(['Sengkolo']);
    expect(
      filterCmsMoviesByCategory(items, 'anime_movie', {
        4: [TMDB_ANIMATION_GENRE_ID, 14],
        5: [28, 878],
      }).map((m) => m.title)
    ).toEqual(['Spirited Away']);
  });
});

describe('Media-specific genre catalogs', () => {
  it('provides distinct movie and TV genre lists with native TMDB IDs', () => {
    const movieGenres = getGenresByMediaType('movie');
    const tvGenres = getGenresByMediaType('tv');

    expect(movieGenres.some((g) => g.id === 37 && g.name === 'Western')).toBe(true);
    expect(movieGenres.some((g) => g.id === 28 && g.name === 'Action')).toBe(true);

    expect(tvGenres.some((g) => g.id === 10759 && g.name === 'Action & Adventure')).toBe(true);
    expect(tvGenres.some((g) => g.id === 10765 && g.name === 'Sci-Fi & Fantasy')).toBe(true);
    expect(tvGenres.some((g) => g.id === 10764 && g.name === 'Reality')).toBe(true);
    expect(tvGenres.some((g) => g.id === 10762 && g.name === 'Kids')).toBe(true);
  });
});
