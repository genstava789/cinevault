export const EPISODES_PER_PAGE = 10;

/**
 * Returns the total number of pages (at least 1) for a list of episodes.
 */
export function getEpisodePageCount(totalEpisodes: number, perPage = EPISODES_PER_PAGE): number {
  const safePerPage = Math.max(1, Math.floor(perPage));
  if (!Number.isFinite(totalEpisodes) || totalEpisodes <= 0) {
    return 1;
  }
  return Math.max(1, Math.ceil(totalEpisodes / safePerPage));
}

/**
 * Clamps a 1-based episode page index into [1, totalPages].
 */
export function clampEpisodePage(page: number, totalPages: number): number {
  const safeTotal = Math.max(1, Math.floor(totalPages));
  if (!Number.isFinite(page)) {
    return 1;
  }
  return Math.min(Math.max(1, Math.floor(page)), safeTotal);
}

/**
 * Slices episodes for the given 1-based page after clamping within bounds.
 */
export function getPagedEpisodes<T>(
  episodes: readonly T[],
  page: number,
  perPage = EPISODES_PER_PAGE
): T[] {
  const safePerPage = Math.max(1, Math.floor(perPage));
  const totalPages = getEpisodePageCount(episodes.length, safePerPage);
  const safePage = clampEpisodePage(page, totalPages);
  const start = (safePage - 1) * safePerPage;
  return episodes.slice(start, start + safePerPage);
}

/**
 * Finds the 1-based page containing the given season & episode, defaulting to 1.
 */
export function findPageForEpisode(
  episodes: readonly { seasonNumber: number; episodeNumber: number }[],
  seasonNumber: number,
  episodeNumber: number,
  perPage = EPISODES_PER_PAGE
): number {
  const safePerPage = Math.max(1, Math.floor(perPage));
  const index = episodes.findIndex(
    (ep) => ep.seasonNumber === seasonNumber && ep.episodeNumber === episodeNumber
  );
  if (index < 0) {
    return 1;
  }
  return Math.floor(index / safePerPage) + 1;
}

/**
 * Returns a strictly upward target window.scrollY so the episode section header clears the fixed
 * navbar when scrolled past, or null when no scroll adjustment is needed.
 */
export function computeEpisodeScrollAdjustment(
  rectTop: number,
  currentScrollY: number,
  viewportWidth: number
): number | null {
  if (!Number.isFinite(rectTop) || !Number.isFinite(currentScrollY)) {
    return null;
  }
  const topOffset = viewportWidth < 768 ? 72 : 84;
  if (rectTop >= topOffset) {
    return null;
  }
  const target = Math.max(0, Math.floor(currentScrollY + rectTop - topOffset));
  return target < currentScrollY ? target : null;
}
