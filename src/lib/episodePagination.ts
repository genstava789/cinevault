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
 * Computes a sliding window of visible 1-based page numbers centered around the current page.
 */
export function getVisibleEpisodePages(
  currentPage: number,
  totalPages: number,
  maxButtons = 5
): number[] {
  const safeTotal = Math.max(1, Math.floor(totalPages));
  const safeMax = Math.max(1, Math.floor(maxButtons));
  const safeCurrent = clampEpisodePage(currentPage, safeTotal);

  if (safeTotal <= safeMax) {
    return Array.from({ length: safeTotal }, (_, i) => i + 1);
  }

  const half = Math.floor(safeMax / 2);
  let start = Math.max(1, safeCurrent - half);
  const end = Math.min(safeTotal, start + safeMax - 1);
  start = Math.max(1, end - safeMax + 1);
  return Array.from({ length: end - start + 1 }, (_, i) => start + i);
}

/**
 * Formats an episode number range label (e.g. "1–10" or "21") for a given pagination page.
 */
export function getEpisodePageRangeLabel(
  episodes: readonly { episodeNumber: number }[],
  page: number,
  perPage = EPISODES_PER_PAGE
): string {
  const slice = getPagedEpisodes(episodes, page, perPage);
  if (slice.length === 0) {
    return String(clampEpisodePage(page, getEpisodePageCount(episodes.length, perPage)));
  }
  const first = slice[0].episodeNumber;
  const last = slice[slice.length - 1].episodeNumber;
  return first === last ? `${first}` : `${first}–${last}`;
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
