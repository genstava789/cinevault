import { describe, expect, it } from 'vitest';
import app from '../worker/index';
import { signJwt } from '../worker/lib/crypto';
import {
  buildSubsourceLanguageParam,
  normalizeAllowedSubsourceLanguage,
  normalizeAndFilterSubsourceSubtitles,
  rankSubsourceMovies,
  type SubsourceMovieItem,
} from '../worker/lib/subsource';
import type { Env } from '../worker/types';

describe('SubSource Helper & Strict Language Filtering (Indonesian & English Only)', () => {
  it('allows only Indonesian and English languages', () => {
    expect(normalizeAllowedSubsourceLanguage('indonesian')).toBe('indonesian');
    expect(normalizeAllowedSubsourceLanguage('Indonesian')).toBe('indonesian');
    expect(normalizeAllowedSubsourceLanguage('id')).toBe('indonesian');
    expect(normalizeAllowedSubsourceLanguage('english')).toBe('english');
    expect(normalizeAllowedSubsourceLanguage('EN')).toBe('english');

    expect(normalizeAllowedSubsourceLanguage('french')).toBeNull();
    expect(normalizeAllowedSubsourceLanguage('arabic')).toBeNull();
    expect(normalizeAllowedSubsourceLanguage('spanish')).toBeNull();
    expect(normalizeAllowedSubsourceLanguage('japanese')).toBeNull();
    expect(normalizeAllowedSubsourceLanguage('')).toBeNull();

    expect(buildSubsourceLanguageParam(null)).toBe('indonesian,english');
    expect(buildSubsourceLanguageParam('all')).toBe('indonesian,english');
    expect(buildSubsourceLanguageParam('french')).toBe('indonesian,english');
    expect(buildSubsourceLanguageParam('indonesian')).toBe('indonesian');
    expect(buildSubsourceLanguageParam('english')).toBe('english');
  });

  it('filters subtitle payloads strictly to Indonesian and English only', () => {
    const rawList = [
      {
        subtitleId: 101,
        movieId: 17803,
        language: 'indonesian',
        releaseInfo: ['Avengers.Endgame.2019.1080p.WEB-DL'],
        downloads: 120,
        files: 1,
      },
      {
        subtitleId: 102,
        movieId: 17803,
        language: 'french',
        releaseInfo: ['Avengers.Endgame.FRENCH'],
        downloads: 999,
      },
      {
        subtitleId: 103,
        movieId: 17803,
        language: 'arabic',
        releaseInfo: ['Avengers.Endgame.ARABIC'],
        downloads: 500,
      },
      {
        subtitleId: 104,
        movieId: 17803,
        language: 'english',
        releaseInfo: ['Avengers.Endgame.2019.BluRay.1080p'],
        downloads: 450,
        files: 1,
      },
    ];

    const allAllowed = normalizeAndFilterSubsourceSubtitles(rawList);
    expect(allAllowed.map((s) => s.subtitleId)).toEqual([101, 104]);
    expect(allAllowed[0]).toMatchObject({
      language: 'indonesian',
      isoLang: 'ind',
      languageLabel: 'Indonesia',
    });
    expect(allAllowed[1]).toMatchObject({
      language: 'english',
      isoLang: 'eng',
      languageLabel: 'English',
    });

    const indoOnly = normalizeAndFilterSubsourceSubtitles(rawList, 'indonesian');
    expect(indoOnly.map((s) => s.subtitleId)).toEqual([101]);

    const releaseFiltered = normalizeAndFilterSubsourceSubtitles(rawList, null, 'bluray');
    expect(releaseFiltered.map((s) => s.subtitleId)).toEqual([104]);
  });

  it('ranks SubSource movies prioritizing IMDb, season, year, and type match', () => {
    const items: SubsourceMovieItem[] = [
      {
        movieId: 1,
        title: 'Breaking Bad',
        alternateTitle: null,
        type: 'tvseries',
        releaseYear: 2008,
        imdbId: 'tt0903747',
        season: 1,
        subtitleCount: 300,
        posterUrl: null,
        subsourceLink: null,
      },
      {
        movieId: 2,
        title: 'Breaking Bad',
        alternateTitle: null,
        type: 'tvseries',
        releaseYear: 2008,
        imdbId: 'tt0903747',
        season: 3,
        subtitleCount: 400,
        posterUrl: null,
        subsourceLink: null,
      },
      {
        movieId: 3,
        title: 'Breaking Bad Documentary',
        alternateTitle: null,
        type: 'movie',
        releaseYear: 2019,
        imdbId: null,
        season: null,
        subtitleCount: 10,
        posterUrl: null,
        subsourceLink: null,
      },
    ];

    const ranked = rankSubsourceMovies(items, {
      mediaType: 'tv',
      year: 2008,
      season: 3,
      imdbId: 'tt0903747',
      title: 'Breaking Bad',
    });
    expect(ranked[0].movieId).toBe(2);
  });
});

describe('Worker SubSource Admin Routes', () => {
  const baseEnv: Env = {
    ADMIN_USERNAME: 'admin',
    ADMIN_PASSWORD: 'demo-admin-password',
    JWT_SECRET: 'demo-jwt-secret-32-characters-minimum',
  };

  it('requires admin auth on all /api/admin/subsource/* routes', async () => {
    expect((await app.request('/api/admin/subsource/status', {}, baseEnv)).status).toBe(401);
    expect((await app.request('/api/admin/subsource/movies?q=Matrix', {}, baseEnv)).status).toBe(
      401
    );
    expect(
      (await app.request('/api/admin/subsource/subtitles?movieId=17803', {}, baseEnv)).status
    ).toBe(401);
    expect(
      (await app.request('/api/admin/vps/subtitles/subsource', { method: 'POST' }, baseEnv)).status
    ).toBe(401);
  });

  it('enforces Indonesian/English language filter and handles unconfigured key cleanly', async () => {
    const { token } = await signJwt('admin', baseEnv.JWT_SECRET!, 3600, {
      role: 'admin',
      username: 'admin',
    });

    // Unconfigured status
    const statusRes = await app.request(
      '/api/admin/subsource/status',
      { headers: { Authorization: `Bearer ${token}` } },
      baseEnv
    );
    expect(statusRes.status).toBe(200);
    expect(await statusRes.json()).toMatchObject({ configured: false, hasApiKey: false });

    // Unconfigured movies search -> 503
    const moviesRes = await app.request(
      '/api/admin/subsource/movies?q=Avengers',
      { headers: { Authorization: `Bearer ${token}` } },
      baseEnv
    );
    expect(moviesRes.status).toBe(503);
    expect(await moviesRes.json()).toMatchObject({ ok: false, code: 'SUBSOURCE_NOT_CONFIGURED' });

    // Rejects disallowed language when listing subtitles
    const envWithKey: Env = { ...baseEnv, SUBSOURCE_API_KEY: 'sk_test_dummy_key_123456' };
    const badLangList = await app.request(
      '/api/admin/subsource/subtitles?movieId=17803&lang=french',
      { headers: { Authorization: `Bearer ${token}` } },
      envWithKey
    );
    expect(badLangList.status).toBe(400);

    // Rejects disallowed language when staging subtitle to VPS
    const badLangStage = await app.request(
      '/api/admin/vps/subtitles/subsource',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ subtitleId: 10285438, language: 'spanish' }),
      },
      envWithKey
    );
    expect(badLangStage.status).toBe(400);
  });
});
