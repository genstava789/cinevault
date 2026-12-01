import { describe, expect, it } from 'vitest';
import {
  clampEpisodePage,
  computeEpisodeScrollAdjustment,
  EPISODES_PER_PAGE,
  findPageForEpisode,
  getEpisodePageCount,
  getEpisodePageRangeLabel,
  getPagedEpisodes,
  getVisibleEpisodePages,
} from '../src/lib/episodePagination';

function makeEpisodes(count: number, seasonNumber = 1) {
  return Array.from({ length: count }, (_, idx) => ({
    seasonNumber,
    episodeNumber: idx + 1,
    title: `Episode ${idx + 1}`,
  }));
}

describe('TV Episode Pagination Helpers', () => {
  it('computes total pages and clamps page numbers safely', () => {
    expect(EPISODES_PER_PAGE).toBe(10);
    expect(getEpisodePageCount(0)).toBe(1);
    expect(getEpisodePageCount(10)).toBe(1);
    expect(getEpisodePageCount(12)).toBe(2);
    expect(getEpisodePageCount(24)).toBe(3);

    expect(clampEpisodePage(0, 3)).toBe(1);
    expect(clampEpisodePage(-5, 3)).toBe(1);
    expect(clampEpisodePage(Number.NaN, 3)).toBe(1);
    expect(clampEpisodePage(2, 3)).toBe(2);
    expect(clampEpisodePage(99, 3)).toBe(3);
  });

  it('slices paged episodes and formats episode range labels accurately', () => {
    const eps12 = makeEpisodes(12);
    expect(getPagedEpisodes(eps12, 1).map((e) => e.episodeNumber)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);
    expect(getPagedEpisodes(eps12, 2).map((e) => e.episodeNumber)).toEqual([11, 12]);
    expect(getEpisodePageRangeLabel(eps12, 1)).toBe('1–10');
    expect(getEpisodePageRangeLabel(eps12, 2)).toBe('11–12');

    const eps21 = makeEpisodes(21);
    expect(getEpisodePageRangeLabel(eps21, 3)).toBe('21');
  });

  it('computes sliding visible page windows for large series', () => {
    expect(getVisibleEpisodePages(1, 3, 5)).toEqual([1, 2, 3]);
    expect(getVisibleEpisodePages(1, 12, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(getVisibleEpisodePages(6, 12, 5)).toEqual([4, 5, 6, 7, 8]);
    expect(getVisibleEpisodePages(12, 12, 5)).toEqual([8, 9, 10, 11, 12]);
  });

  it('resolves the starting page containing the active episode', () => {
    const eps25 = makeEpisodes(25, 2);
    expect(findPageForEpisode(eps25, 2, 1)).toBe(1);
    expect(findPageForEpisode(eps25, 2, 10)).toBe(1);
    expect(findPageForEpisode(eps25, 2, 11)).toBe(2);
    expect(findPageForEpisode(eps25, 2, 24)).toBe(3);
    expect(findPageForEpisode(eps25, 1, 14)).toBe(1);
  });

  it('never scrolls downward and aligns episode header below navbar when scrolled past', () => {
    // Header already comfortably in view on mobile and desktop -> no scroll
    expect(computeEpisodeScrollAdjustment(72, 200, 390)).toBeNull();
    expect(computeEpisodeScrollAdjustment(180, 500, 390)).toBeNull();
    expect(computeEpisodeScrollAdjustment(84, 700, 1280)).toBeNull();
    expect(computeEpisodeScrollAdjustment(240, 500, 1440)).toBeNull();

    // Header scrolled off top or behind fixed mobile header (56px + 16px = 72px clearance)
    expect(computeEpisodeScrollAdjustment(-320, 680, 390)).toBe(288);
    expect(computeEpisodeScrollAdjustment(30, 330, 390)).toBe(288);

    // Header scrolled off top or behind desktop floating pill (84px clearance)
    expect(computeEpisodeScrollAdjustment(-116, 900, 1280)).toBe(700);
    expect(computeEpisodeScrollAdjustment(40, 760, 1280)).toBe(716);

    // Clamps safely at 0 and handles non-finite inputs
    expect(computeEpisodeScrollAdjustment(-50, 20, 390)).toBe(0);
    expect(computeEpisodeScrollAdjustment(-50, 0, 390)).toBeNull();
    expect(computeEpisodeScrollAdjustment(Number.NaN, 100, 390)).toBeNull();
  });
});
