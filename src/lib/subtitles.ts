import { createFile, type Movie, type Track } from 'mp4box';

export interface SubtitleCue {
  startSec: number;
  endSec: number;
  text: string;
}

export interface ExtractedSubtitleTrack {
  id: string;
  label: string;
  srclang: string;
  isIndonesian: boolean;
  isDefault: boolean;
  format: 'vtt' | 'ass';
  vttContent: string;
  assContent?: string;
  initialCueKeys: string[];
}

export interface SubtitleExtractionSession {
  tracks: ExtractedSubtitleTrack[];
  startBackgroundLoading: (
    onCue: (trackId: string, cue: SubtitleCue) => void,
    getCurrentTime: () => number
  ) => Promise<void>;
}

const LANGUAGE_NAME_MAP: Record<string, { label: string; srclang: string }> = {
  eng: { label: 'English', srclang: 'en' },
  en: { label: 'English', srclang: 'en' },
  jpn: { label: 'Japanese', srclang: 'ja' },
  ja: { label: 'Japanese', srclang: 'ja' },
  kor: { label: 'Korean', srclang: 'ko' },
  ko: { label: 'Korean', srclang: 'ko' },
  zho: { label: 'Chinese', srclang: 'zh' },
  chi: { label: 'Chinese', srclang: 'zh' },
  zh: { label: 'Chinese', srclang: 'zh' },
  msa: { label: 'Malay', srclang: 'ms' },
  may: { label: 'Malay', srclang: 'ms' },
  ms: { label: 'Malay', srclang: 'ms' },
  ara: { label: 'Arabic', srclang: 'ar' },
  ar: { label: 'Arabic', srclang: 'ar' },
  spa: { label: 'Spanish', srclang: 'es' },
  es: { label: 'Spanish', srclang: 'es' },
  fra: { label: 'French', srclang: 'fr' },
  fre: { label: 'French', srclang: 'fr' },
  fr: { label: 'French', srclang: 'fr' },
  deu: { label: 'German', srclang: 'de' },
  ger: { label: 'German', srclang: 'de' },
  de: { label: 'German', srclang: 'de' },
  ita: { label: 'Italian', srclang: 'it' },
  it: { label: 'Italian', srclang: 'it' },
  por: { label: 'Portuguese', srclang: 'pt' },
  pt: { label: 'Portuguese', srclang: 'pt' },
  rus: { label: 'Russian', srclang: 'ru' },
  ru: { label: 'Russian', srclang: 'ru' },
  tha: { label: 'Thai', srclang: 'th' },
  th: { label: 'Thai', srclang: 'th' },
  vie: { label: 'Vietnamese', srclang: 'vi' },
  vi: { label: 'Vietnamese', srclang: 'vi' },
  hin: { label: 'Hindi', srclang: 'hi' },
  hi: { label: 'Hindi', srclang: 'hi' },
  tam: { label: 'Tamil', srclang: 'ta' },
  ta: { label: 'Tamil', srclang: 'ta' },
  tgl: { label: 'Filipino', srclang: 'tl' },
  fil: { label: 'Filipino', srclang: 'tl' },
  tl: { label: 'Filipino', srclang: 'tl' },
};

export function formatSubtitleTrackLabel(
  language?: string | null,
  name?: string | null,
  index = 0
): { label: string; srclang: string; isIndonesian: boolean } {
  const rawLang = (language || '').trim().toLowerCase();
  const baseLang = rawLang.split(/[-_]/)[0] || '';
  const cleanName = (name || '').trim();

  if (
    baseLang === 'ind' ||
    baseLang === 'id' ||
    baseLang === 'in' ||
    rawLang === 'indonesian' ||
    /indonesia/i.test(cleanName)
  ) {
    return { label: 'Indonesia', srclang: 'id', isIndonesian: true };
  }

  const mapped = LANGUAGE_NAME_MAP[rawLang] || LANGUAGE_NAME_MAP[baseLang];
  if (mapped) {
    return { label: mapped.label, srclang: mapped.srclang, isIndonesian: false };
  }

  if (baseLang && baseLang !== 'und' && baseLang !== 'unk' && typeof Intl !== 'undefined') {
    try {
      const displayNames = new Intl.DisplayNames(['en'], { type: 'language' });
      const resolved = displayNames.of(baseLang);
      if (resolved && resolved.toLowerCase() !== baseLang) {
        return { label: resolved, srclang: baseLang.slice(0, 2), isIndonesian: false };
      }
    } catch {
      // Ignore invalid language code
    }
  }

  if (
    cleanName &&
    !/^(und|unknown|track\s*\d*|subtitle\s*\d*|subtitlehandler)$/i.test(cleanName)
  ) {
    return {
      label: cleanName,
      srclang: baseLang && baseLang !== 'und' ? baseLang.slice(0, 2) : 'und',
      isIndonesian: false,
    };
  }

  return {
    label: `Track ${index + 1}`,
    srclang: 'und',
    isIndonesian: false,
  };
}

export function sortExtractedSubtitleTracks(
  tracks: ExtractedSubtitleTrack[]
): ExtractedSubtitleTrack[] {
  const rank = (track: ExtractedSubtitleTrack): number => {
    const lang = (track.srclang || '').trim().toLowerCase();
    if (track.isIndonesian || lang === 'id' || lang === 'ind') return 0;
    if (lang === 'en' || lang === 'eng' || /^english$/i.test(track.label)) return 1;
    return 2;
  };

  const sorted = [...tracks].sort((a, b) => rank(a) - rank(b));
  const indoIdx = sorted.findIndex((t) => t.isIndonesian || (t.srclang || '').toLowerCase() === 'id');
  const defaultIdx = indoIdx >= 0 ? indoIdx : 0;

  return sorted.map((t, idx) => ({
    ...t,
    isDefault: idx === defaultIdx,
  }));
}

export interface Mp4EditEntry {
  segment_duration: number;
  media_time: number;
  media_rate_integer?: number;
  media_rate_fraction?: number;
}

export function computeTrackElstOffsetSec(
  entries: readonly Mp4EditEntry[] | undefined,
  movieTimescale: number,
  trackTimescale: number
): number {
  if (!entries || entries.length === 0) return 0;
  const safeMovieTs = movieTimescale > 0 ? movieTimescale : 1000;
  const safeTrackTs = trackTimescale > 0 ? trackTimescale : 1000;

  let emptyDelaySec = 0;
  let mediaStartOffsetSec = 0;

  for (const entry of entries) {
    if (entry.media_time === -1 || entry.media_time < 0) {
      emptyDelaySec += Math.max(0, entry.segment_duration || 0) / safeMovieTs;
      continue;
    }
    mediaStartOffsetSec = entry.media_time / safeTrackTs;
    break;
  }

  return emptyDelaySec - mediaStartOffsetSec;
}

export function computeMp4SubtitleSyncOffsetSec(params: {
  movieTimescale: number;
  videoEdits?: readonly Mp4EditEntry[];
  videoTimescale?: number;
  subtitleEdits?: readonly Mp4EditEntry[];
  subtitleTimescale?: number;
}): number {
  const subtitleOffset = computeTrackElstOffsetSec(
    params.subtitleEdits,
    params.movieTimescale,
    params.subtitleTimescale || 1000
  );
  const videoOffset = computeTrackElstOffsetSec(
    params.videoEdits,
    params.movieTimescale,
    params.videoTimescale || 1000
  );
  return subtitleOffset - videoOffset;
}

export function srtToWebVtt(srtText: string): string {
  const normalized = srtText.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!normalized) return 'WEBVTT\n\n';
  if (/^WEBVTT/i.test(normalized)) return normalized;

  const converted = normalized.replace(
    /(\d{1,2}:\d{2}:\d{2}),(\d{3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}),(\d{3})/g,
    '$1.$2 --> $3.$4'
  );
  return `WEBVTT\n\n${converted}\n`;
}

function formatVttTime(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(n).padStart(3, '0');
  return `${pad2(hrs)}:${pad2(mins)}:${pad2(secs)}.${pad3(ms)}`;
}

export function cuesToWebVtt(cues: SubtitleCue[]): string {
  const lines = ['WEBVTT', ''];
  for (const cue of cues) {
    const cleanText = cue.text.replace(/\r\n?/g, '\n').trim();
    if (!cleanText || cue.endSec <= cue.startSec) continue;
    lines.push(`${formatVttTime(cue.startSec)} --> ${formatVttTime(cue.endSec)}`);
    lines.push(cleanText);
    lines.push('');
  }
  return lines.join('\n');
}

function parseAssTimeToSec(raw: string): number {
  const match = raw.trim().match(/^(\d+):(\d{2}):(\d{2})\.(\d{1,3})$/);
  if (!match) return 0;
  const h = Number(match[1]);
  const m = Number(match[2]);
  const s = Number(match[3]);
  const frac = match[4].padEnd(3, '0').slice(0, 3);
  return h * 3600 + m * 60 + s + Number(frac) / 1000;
}

export function assToWebVtt(assText: string): string {
  const lines = assText.replace(/\r\n?/g, '\n').split('\n');
  const cues: SubtitleCue[] = [];
  let startIdx = 1;
  let endIdx = 2;
  let textIdx = 9;

  for (const line of lines) {
    if (line.startsWith('Format:')) {
      const cols = line
        .slice(7)
        .split(',')
        .map((c) => c.trim().toLowerCase());
      const sI = cols.indexOf('start');
      const eI = cols.indexOf('end');
      const tI = cols.indexOf('text');
      if (sI >= 0) startIdx = sI;
      if (eI >= 0) endIdx = eI;
      if (tI >= 0) textIdx = tI;
    } else if (line.startsWith('Dialogue:')) {
      const rest = line.slice(9).trim();
      const parts: string[] = [];
      let cursor = 0;
      for (let i = 0; i < textIdx; i++) {
        const comma = rest.indexOf(',', cursor);
        if (comma === -1) break;
        parts.push(rest.slice(cursor, comma));
        cursor = comma + 1;
      }
      parts.push(rest.slice(cursor));

      const startSec = parseAssTimeToSec(parts[startIdx] || '');
      const endSec = parseAssTimeToSec(parts[endIdx] || '');
      const rawText = (parts[textIdx] || '')
        .replace(/\{[^}]*\}/g, '')
        .replace(/\\N|\\n/g, '\n')
        .replace(/\\h/g, ' ')
        .trim();

      if (rawText && endSec > startSec) {
        cues.push({ startSec, endSec, text: rawText });
      }
    }
  }

  return cuesToWebVtt(cues);
}

interface ByteRangeResult {
  buffer: ArrayBuffer;
  totalSize: number | null;
  resolvedUrl?: string;
}

class RangeFetchContext {
  readonly originalUrl: string;
  private directUrl: string | null = null;
  private directBlocked = false;
  private proxyBase: string;

  constructor(originalUrl: string) {
    this.originalUrl = originalUrl;
    const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
    this.proxyBase = `${apiBase}/api/subtitle-extract`;
  }

  private parseRangeResponse(res: Response, buffer: ArrayBuffer): ByteRangeResult {
    let totalSize: number | null = null;
    const contentRange = res.headers.get('Content-Range');
    if (contentRange) {
      const match = contentRange.match(/\/(\d+)$/);
      if (match) {
        totalSize = Number.parseInt(match[1], 10);
      }
    }
    const resolved = res.headers.get('X-Resolved-Url') || res.url || undefined;
    return { buffer, totalSize, resolvedUrl: resolved };
  }

  async fetchRange(
    start: number,
    end: number,
    signal?: AbortSignal
  ): Promise<ByteRangeResult | null> {
    const rangeHeader = `bytes=${start}-${end}`;

    // 1. Try direct fetch (works immediately on CORS-enabled CDNs or resolved redirect URLs)
    if (!this.directBlocked) {
      const target = this.directUrl || this.originalUrl;
      try {
        const res = await fetch(target, {
          headers: { Range: rangeHeader },
          signal,
        });
        if (res.status === 206 || res.status === 200) {
          const buf = await res.arrayBuffer();
          if (res.url && res.url !== this.originalUrl) {
            this.directUrl = res.url;
          }
          return this.parseRangeResponse(res, buf);
        }
      } catch {
        // Blocked by CORS or network error -> fall back to Worker Range proxy
        this.directBlocked = true;
      }
    }

    // 2. Fallback through Worker /api/subtitle-extract?url=...
    try {
      const proxyUrl = `${this.proxyBase}?url=${encodeURIComponent(this.originalUrl)}`;
      const res = await fetch(proxyUrl, {
        headers: { Range: rangeHeader },
        signal,
      });
      if (res.status !== 206 && res.status !== 200) return null;
      const buf = await res.arrayBuffer();
      const parsed = this.parseRangeResponse(res, buf);

      // If proxy resolved a redirect to a CORS-enabled CDN (e.g. HF CDN), allow fast direct reads
      if (
        this.directBlocked &&
        !this.directUrl &&
        parsed.resolvedUrl &&
        parsed.resolvedUrl !== this.originalUrl
      ) {
        this.directUrl = parsed.resolvedUrl;
        this.directBlocked = false;
      }

      return parsed;
    } catch {
      return null;
    }
  }
}

interface MP4BufferWithStart extends ArrayBuffer {
  fileStart: number;
}

function toMp4BoxBuffer(ab: ArrayBuffer, fileStart: number): MP4BufferWithStart {
  const buf = ab as MP4BufferWithStart;
  buf.fileStart = fileStart;
  return buf;
}

export interface RawMp4SampleMeta {
  offset: number;
  size: number;
  cts: number;
  dts?: number;
  duration: number;
  timescale?: number;
}

export interface SampleBatch {
  trackId: number;
  codec: string;
  trackTimescale: number;
  syncOffsetSec: number;
  start: number;
  end: number;
  samples: RawMp4SampleMeta[];
}

function decodeTx3gSampleBytes(bytes: Uint8Array): string {
  if (bytes.length < 2) return '';
  const textLen = (bytes[0] << 8) | bytes[1];
  if (textLen === 0 || 2 + textLen > bytes.length) {
    if (textLen === 0) return '';
    return new TextDecoder('utf-8').decode(bytes.subarray(2)).replace(/\0/g, '').trim();
  }
  return new TextDecoder('utf-8')
    .decode(bytes.subarray(2, 2 + textLen))
    .replace(/\0/g, '')
    .trim();
}

function decodeWvttSampleBytes(bytes: Uint8Array): string {
  const decoder = new TextDecoder('utf-8');
  // Scan ISO BMFF boxes for 'payl' (VTTCuePayloadBox) inside 'vttc'
  let pos = 0;
  const parts: string[] = [];
  while (pos + 8 <= bytes.length) {
    const size =
      (bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3];
    const boxType = String.fromCharCode(
      bytes[pos + 4],
      bytes[pos + 5],
      bytes[pos + 6],
      bytes[pos + 7]
    );
    if (size < 8 || pos + size > bytes.length) break;
    if (boxType === 'vttc') {
      let inner = pos + 8;
      const boxEnd = pos + size;
      while (inner + 8 <= boxEnd) {
        const iSize =
          (bytes[inner] << 24) |
          (bytes[inner + 1] << 16) |
          (bytes[inner + 2] << 8) |
          bytes[inner + 3];
        const iType = String.fromCharCode(
          bytes[inner + 4],
          bytes[inner + 5],
          bytes[inner + 6],
          bytes[inner + 7]
        );
        if (iSize < 8 || inner + iSize > boxEnd) break;
        if (iType === 'payl') {
          parts.push(decoder.decode(bytes.subarray(inner + 8, inner + iSize)));
        }
        inner += iSize;
      }
    }
    pos += size;
  }
  if (parts.length > 0) return parts.join('\n').trim();
  return decoder.decode(bytes).replace(/\0/g, '').trim();
}

function decodeSubtitleSample(bytes: Uint8Array, codec: string): string {
  if (/tx3g/i.test(codec)) {
    return decodeTx3gSampleBytes(bytes);
  }
  if (/wvtt/i.test(codec)) {
    return decodeWvttSampleBytes(bytes);
  }
  return new TextDecoder('utf-8').decode(bytes).replace(/\0/g, '').trim();
}

export function buildSampleBatches(
  track: Track,
  samples: RawMp4SampleMeta[],
  syncOffsetSec = 0
): SampleBatch[] {
  const codec = track.codec || '';
  const trackTimescale = track.timescale || 1000;
  const isTx3g = /tx3g/i.test(codec);

  // Skip empty tx3g samples (2-byte 0x0000 silent intervals in MP4)
  const nonEmpty = samples.filter((s) => s.offset >= 0 && s.size > (isTx3g ? 2 : 0));
  const sorted = [...nonEmpty].sort((a, b) => a.offset - b.offset);

  const batches: SampleBatch[] = [];
  const MAX_GAP = 16_384; // Merge samples within 16 KB
  const MAX_BATCH_BYTES = 262_144; // Max 256 KB per Range request

  for (const sample of sorted) {
    const sStart = sample.offset;
    const sEnd = sample.offset + sample.size - 1;
    const last = batches[batches.length - 1];
    if (last && sStart <= last.end + MAX_GAP && sEnd - last.start + 1 <= MAX_BATCH_BYTES) {
      last.end = Math.max(last.end, sEnd);
      last.samples.push(sample);
    } else {
      batches.push({
        trackId: track.id,
        codec,
        trackTimescale,
        syncOffsetSec,
        start: sStart,
        end: sEnd,
        samples: [sample],
      });
    }
  }

  return batches;
}

export function decodeBatchCues(batch: SampleBatch, data: ArrayBuffer): SubtitleCue[] {
  const bytes = new Uint8Array(data);
  const cues: SubtitleCue[] = [];
  for (const sample of batch.samples) {
    const relStart = sample.offset - batch.start;
    const relEnd = relStart + sample.size;
    if (relStart < 0 || relEnd > bytes.length) continue;
    const slice = bytes.subarray(relStart, relEnd);
    const text = decodeSubtitleSample(slice, batch.codec);
    if (!text) continue;

    const ts = sample.timescale || batch.trackTimescale || 1000;
    const rawCts = typeof sample.cts === 'number' ? sample.cts : (sample.dts ?? 0);
    const rawStartSec = rawCts / ts;
    const rawEndSec = sample.duration > 0 ? (rawCts + sample.duration) / ts : rawStartSec + 0.5;
    const startSec = Math.max(0, rawStartSec + batch.syncOffsetSec);
    const endSec = Math.max(startSec, rawEndSec + batch.syncOffsetSec);
    if (endSec <= startSec) continue;

    cues.push({ startSec, endSec, text });
  }
  return cues;
}

async function extractMp4SubtitleSession(
  fetcher: RangeFetchContext,
  initialRange: ByteRangeResult,
  signal?: AbortSignal
): Promise<SubtitleExtractionSession | null> {
  const mp4File = createFile();
  let movieInfo: Movie | null = null;

  mp4File.onReady = (info) => {
    movieInfo = info;
  };

  let nextOffset = mp4File.appendBuffer(toMp4BoxBuffer(initialRange.buffer, 0));
  const totalSize = initialRange.totalSize;

  // Jump via Range requests (up to 8 jumps of 2 MB) to locate & parse full moov box
  let jumps = 0;
  while (
    !movieInfo &&
    typeof nextOffset === 'number' &&
    nextOffset > 0 &&
    jumps < 8 &&
    !signal?.aborted
  ) {
    jumps++;
    const rangeEnd = totalSize
      ? Math.min(totalSize - 1, nextOffset + 2 * 1024 * 1024 - 1)
      : nextOffset + 2 * 1024 * 1024 - 1;
    if (rangeEnd < nextOffset) break;

    const chunk = await fetcher.fetchRange(nextOffset, rangeEnd, signal);
    if (!chunk || chunk.buffer.byteLength === 0) break;
    nextOffset = mp4File.appendBuffer(toMp4BoxBuffer(chunk.buffer, nextOffset));
  }

  const readyMovie = movieInfo as Movie | null;
  if (!readyMovie) return null;

  const subTracks = readyMovie.tracks.filter(
    (t) => t.type === 'subtitles' || /tx3g|wvtt|stpp|sbtl|text/i.test(t.codec || '')
  );
  if (subTracks.length === 0) return null;

  const primaryVideoTrack = readyMovie.videoTracks[0] ?? null;
  const videoInternalTrack = primaryVideoTrack
    ? (mp4File.getTrackById(primaryVideoTrack.id) as unknown as {
        edts?: { elst?: { entries?: Mp4EditEntry[] } };
      } | null)
    : null;
  const videoEdits = primaryVideoTrack?.edits ?? videoInternalTrack?.edts?.elst?.entries;

  const trackEntries: {
    trackMeta: ExtractedSubtitleTrack;
    batches: SampleBatch[];
  }[] = [];

  subTracks.forEach((track, idx) => {
    const labelInfo = formatSubtitleTrackLabel(track.language, track.name, idx);
    const internalTrack = mp4File.getTrackById(track.id) as unknown as {
      samples?: RawMp4SampleMeta[];
      edts?: { elst?: { entries?: Mp4EditEntry[] } };
    } | null;
    const subtitleEdits = track.edits ?? internalTrack?.edts?.elst?.entries;
    const syncOffsetSec = computeMp4SubtitleSyncOffsetSec({
      movieTimescale: readyMovie.timescale || track.movie_timescale || 1000,
      videoEdits,
      videoTimescale: primaryVideoTrack?.timescale || 1000,
      subtitleEdits,
      subtitleTimescale: track.timescale || 1000,
    });
    const batches = buildSampleBatches(track, internalTrack?.samples ?? [], syncOffsetSec);

    trackEntries.push({
      trackMeta: {
        id: `mp4-sub-${track.id}`,
        label: labelInfo.label,
        srclang: labelInfo.srclang,
        isIndonesian: labelInfo.isIndonesian,
        isDefault: false,
        format: 'vtt',
        vttContent: 'WEBVTT\n\n',
        initialCueKeys: [],
      },
      batches,
    });
  });

  // Fetch first 16 cue batches right away so initial subtitles & CC menu work immediately
  const initialBatches: { entryIdx: number; batch: SampleBatch }[] = [];
  const remainingBatches: { entryIdx: number; batch: SampleBatch; approxSec: number }[] = [];

  trackEntries.forEach((entry, entryIdx) => {
    entry.batches.forEach((batch, batchIdx) => {
      const firstSample = batch.samples[0];
      const ts = firstSample?.timescale || batch.trackTimescale || 1000;
      const firstCts = firstSample
        ? typeof firstSample.cts === 'number'
          ? firstSample.cts
          : (firstSample.dts ?? 0)
        : 0;
      const approxSec = Math.max(0, firstCts / ts + batch.syncOffsetSec);

      if (batchIdx < 16) {
        initialBatches.push({ entryIdx, batch });
      } else {
        remainingBatches.push({ entryIdx, batch, approxSec });
      }
    });
  });

  const initialCuesByEntry = new Map<number, SubtitleCue[]>();
  const CONCURRENCY = 8;
  for (let i = 0; i < initialBatches.length; i += CONCURRENCY) {
    if (signal?.aborted) break;
    const slice = initialBatches.slice(i, i + CONCURRENCY);
    await Promise.all(
      slice.map(async ({ entryIdx, batch }) => {
        const res = await fetcher.fetchRange(batch.start, batch.end, signal);
        if (!res) return;
        const cues = decodeBatchCues(batch, res.buffer);
        const list = initialCuesByEntry.get(entryIdx) ?? [];
        list.push(...cues);
        initialCuesByEntry.set(entryIdx, list);
      })
    );
  }

  for (let i = 0; i < trackEntries.length; i++) {
    const cues = (initialCuesByEntry.get(i) ?? []).sort((a, b) => a.startSec - b.startSec);
    trackEntries[i].trackMeta.vttContent = cuesToWebVtt(cues);
    trackEntries[i].trackMeta.initialCueKeys = cues.map(
      (c) => `${c.startSec.toFixed(3)}:${c.endSec.toFixed(3)}`
    );
  }

  const tracks = sortExtractedSubtitleTracks(trackEntries.map((e) => e.trackMeta));

  const startBackgroundLoading = async (
    onCue: (trackId: string, cue: SubtitleCue) => void,
    getCurrentTime: () => number
  ) => {
    const pending = [...remainingBatches];
    const BG_CONCURRENCY = 10;

    while (pending.length > 0 && !signal?.aborted) {
      const nowSec = getCurrentTime();
      // Prioritize subtitle batches near current playback time (forward window first)
      pending.sort((a, b) => {
        const da = a.approxSec >= nowSec - 5 ? a.approxSec - nowSec : nowSec - a.approxSec + 3600;
        const db = b.approxSec >= nowSec - 5 ? b.approxSec - nowSec : nowSec - b.approxSec + 3600;
        return da - db;
      });

      const chunk = pending.splice(0, BG_CONCURRENCY);
      await Promise.all(
        chunk.map(async ({ entryIdx, batch }) => {
          if (signal?.aborted) return;
          const res = await fetcher.fetchRange(batch.start, batch.end, signal);
          if (!res || signal?.aborted) return;
          const cues = decodeBatchCues(batch, res.buffer);
          const trackId = trackEntries[entryIdx].trackMeta.id;
          for (const cue of cues) {
            onCue(trackId, cue);
          }
        })
      );
    }
  };

  return { tracks, startBackgroundLoading };
}

// ---------- Lightweight MKV / WebM EBML Track & Subtitle Inspector ----------

function readEbmlVint(bytes: Uint8Array, offset: number, maskLengthBit = true): {
  value: number;
  length: number;
} | null {
  if (offset >= bytes.length) return null;
  const first = bytes[offset];
  if (first === 0) return null;
  let length = 1;
  let mask = 0x80;
  while (length <= 8 && (first & mask) === 0) {
    mask >>= 1;
    length++;
  }
  if (length > 8 || offset + length > bytes.length) return null;

  let value = maskLengthBit ? first & (mask - 1) : first;
  for (let i = 1; i < length; i++) {
    value = value * 256 + bytes[offset + i];
  }
  return { value, length };
}

interface MkvSubtitleTrackMeta {
  trackNumber: number;
  language: string | null;
  name: string | null;
  codecId: string;
  codecPrivate: string;
}

function parseMkvTrackEntries(bytes: Uint8Array): MkvSubtitleTrackMeta[] {
  const decoder = new TextDecoder('utf-8');
  const tracks: MkvSubtitleTrackMeta[] = [];

  // Locate actual Tracks element (0x16 0x54 0xAE 0x6B), skipping SeekID references inside SeekHead
  let tracksOffset = -1;
  let tracksSize: { value: number; length: number } | null = null;
  for (let i = 0; i < bytes.length - 8; i++) {
    if (
      bytes[i] === 0x16 &&
      bytes[i + 1] === 0x54 &&
      bytes[i + 2] === 0xae &&
      bytes[i + 3] === 0x6b
    ) {
      // Skip 4-byte SeekID value preceded by SeekID tag (0x53 0xAB)
      if (i >= 3 && bytes[i - 3] === 0x53 && bytes[i - 2] === 0xab) {
        continue;
      }
      const candidateSize = readEbmlVint(bytes, i + 4, true);
      if (!candidateSize || candidateSize.value <= 0 || candidateSize.value > bytes.length) {
        continue;
      }
      const firstChildOffset = i + 4 + candidateSize.length;
      if (firstChildOffset < bytes.length && bytes[firstChildOffset] === 0xae) {
        tracksOffset = firstChildOffset;
        tracksSize = candidateSize;
        break;
      }
    }
  }
  if (tracksOffset < 0 || !tracksSize) return [];

  let pos = tracksOffset;
  const tracksEnd = Math.min(bytes.length, pos + tracksSize.value);

  while (pos < tracksEnd - 2) {
    const elId = readEbmlVint(bytes, pos, false);
    if (!elId) break;
    pos += elId.length;
    const elSize = readEbmlVint(bytes, pos, true);
    if (!elSize) break;
    pos += elSize.length;
    const elEnd = Math.min(tracksEnd, pos + elSize.value);

    if (elId.value === 0xae) {
      let trackNumber = 0;
      let trackType = 0;
      let language: string | null = null;
      let name: string | null = null;
      let codecId = '';
      let codecPrivate = '';

      let subPos = pos;
      while (subPos < elEnd - 2) {
        const subId = readEbmlVint(bytes, subPos, false);
        if (!subId) break;
        subPos += subId.length;
        const subSize = readEbmlVint(bytes, subPos, true);
        if (!subSize) break;
        subPos += subSize.length;
        const subEnd = Math.min(elEnd, subPos + subSize.value);
        const slice = bytes.subarray(subPos, subEnd);

        if (subId.value === 0xd7 && slice.length > 0) {
          trackNumber = slice.reduce((acc, b) => acc * 256 + b, 0);
        } else if (subId.value === 0x83 && slice.length > 0) {
          trackType = slice[0];
        } else if (subId.value === 0x22b59c && slice.length > 0 && !language) {
          language = decoder.decode(slice).replace(/\0/g, '').trim();
        } else if (subId.value === 0x22b59d && slice.length > 0) {
          // Prefer LanguageIETF when present
          language = decoder.decode(slice).replace(/\0/g, '').trim();
        } else if (subId.value === 0x536e && slice.length > 0) {
          name = decoder.decode(slice).replace(/\0/g, '').trim();
        } else if (subId.value === 0x86 && slice.length > 0) {
          codecId = decoder.decode(slice).replace(/\0/g, '').trim();
        } else if (subId.value === 0x63a2 && slice.length > 0) {
          codecPrivate = decoder.decode(slice).replace(/\0/g, '');
        }

        subPos = subEnd;
      }

      if (trackType === 0x11 && trackNumber > 0) {
        tracks.push({ trackNumber, language, name, codecId, codecPrivate });
      }
    }

    pos = elEnd;
  }

  return tracks;
}

function readUintBe(bytes: Uint8Array): number {
  let val = 0;
  for (let i = 0; i < bytes.length; i++) {
    val = val * 256 + bytes[i];
  }
  return val;
}

function parseMkvTimecodeScale(bytes: Uint8Array): number {
  // Search Info TimecodeScale (0x2A 0xD7 0xB1)
  for (let i = 0; i < Math.min(bytes.length - 12, 32_768); i++) {
    if (bytes[i] === 0x2a && bytes[i + 1] === 0xd7 && bytes[i + 2] === 0xb1) {
      if (i >= 3 && bytes[i - 3] === 0x53 && bytes[i - 2] === 0xab) continue;
      const sz = readEbmlVint(bytes, i + 3, true);
      if (sz && sz.value >= 1 && sz.value <= 8 && i + 3 + sz.length + sz.value <= bytes.length) {
        return readUintBe(bytes.subarray(i + 3 + sz.length, i + 3 + sz.length + sz.value));
      }
    }
  }
  return 1_000_000;
}

function parseMkvBlockHeader(
  slice: Uint8Array,
  clusterTimecodeMs: number,
  timecodeScaleNs: number
): { trackNumber: number; startSec: number; payload: Uint8Array } | null {
  const trackVint = readEbmlVint(slice, 0, true);
  if (!trackVint || trackVint.length + 3 > slice.length) return null;
  const off = trackVint.length;
  const relRaw = (slice[off] << 8) | slice[off + 1];
  const relTimecode = relRaw >= 0x8000 ? relRaw - 0x10000 : relRaw;
  const startSec = Math.max(0, ((clusterTimecodeMs + relTimecode) * timecodeScaleNs) / 1_000_000_000);
  return {
    trackNumber: trackVint.value,
    startSec,
    payload: slice.subarray(off + 3),
  };
}

function decodeMkvSubtitlePayload(payload: Uint8Array, codecId: string): string {
  const raw = new TextDecoder('utf-8').decode(payload).replace(/\0/g, '').trim();
  if (!raw) return '';
  if (/S_TEXT\/(ASS|SSA)/i.test(codecId)) {
    // MKV ASS block stores: ReadOrder,Layer,Style,Name,MarginL,MarginR,MarginV,Effect,Text
    const parts = raw.split(',');
    const textPart = parts.length >= 9 ? parts.slice(8).join(',') : raw;
    return textPart
      .replace(/\{[^}]*\}/g, '')
      .replace(/\\N|\\n/g, '\n')
      .replace(/\\h/g, ' ')
      .trim();
  }
  return raw.replace(/<[^>]+>/g, '').trim();
}

export function extractMkvClusterCues(
  bytes: Uint8Array,
  subtitleTracksByNum: Map<number, MkvSubtitleTrackMeta>,
  timecodeScaleNs = 1_000_000
): Map<number, SubtitleCue[]> {
  const cuesByTrack = new Map<number, SubtitleCue[]>();
  const decoder = new TextDecoder('utf-8');
  void decoder;

  let pos = 0;
  while (pos < bytes.length - 8) {
    // Find Cluster (0x1F 0x43 0xB6 0x75)
    let clusterStart = -1;
    for (let i = pos; i < bytes.length - 8; i++) {
      if (
        bytes[i] === 0x1f &&
        bytes[i + 1] === 0x43 &&
        bytes[i + 2] === 0xb6 &&
        bytes[i + 3] === 0x75
      ) {
        if (i >= 3 && bytes[i - 3] === 0x53 && bytes[i - 2] === 0xab) continue;
        clusterStart = i + 4;
        break;
      }
    }
    if (clusterStart < 0) break;

    const clusterSize = readEbmlVint(bytes, clusterStart, true);
    if (!clusterSize) break;
    let cPos = clusterStart + clusterSize.length;
    // Handle unknown-size Cluster (all 1s VINT) or bounded Cluster
    const isUnknownSize = clusterSize.value === Math.pow(2, 7 * clusterSize.length) - 1;
    const cEnd = isUnknownSize ? bytes.length : Math.min(bytes.length, cPos + clusterSize.value);
    let clusterTimecodeMs = 0;

    while (cPos < cEnd - 2) {
      const elId = readEbmlVint(bytes, cPos, false);
      if (!elId) break;
      // Stop if we hit next Cluster on unknown-size cluster
      if (elId.value === 0x1f43b675) break;
      cPos += elId.length;
      const elSize = readEbmlVint(bytes, cPos, true);
      if (!elSize) break;
      cPos += elSize.length;
      const elEnd = Math.min(cEnd, cPos + elSize.value);
      if (elEnd > bytes.length) break;

      if (elId.value === 0xe7) {
        clusterTimecodeMs = readUintBe(bytes.subarray(cPos, elEnd));
      } else if (elId.value === 0xa3) {
        const blk = parseMkvBlockHeader(
          bytes.subarray(cPos, elEnd),
          clusterTimecodeMs,
          timecodeScaleNs
        );
        const meta = blk ? subtitleTracksByNum.get(blk.trackNumber) : undefined;
        if (blk && meta) {
          const text = decodeMkvSubtitlePayload(blk.payload, meta.codecId);
          if (text) {
            const list = cuesByTrack.get(blk.trackNumber) ?? [];
            list.push({ startSec: blk.startSec, endSec: blk.startSec + 3.0, text });
            cuesByTrack.set(blk.trackNumber, list);
          }
        }
      } else if (elId.value === 0xa0) {
        // BlockGroup: contains Block (0xA1) + optional BlockDuration (0x9B)
        let gPos = cPos;
        let blockInfo: { trackNumber: number; startSec: number; payload: Uint8Array } | null = null;
        let durationSec = 3.0;
        while (gPos < elEnd - 2) {
          const gId = readEbmlVint(bytes, gPos, false);
          if (!gId) break;
          gPos += gId.length;
          const gSize = readEbmlVint(bytes, gPos, true);
          if (!gSize) break;
          gPos += gSize.length;
          const gEnd = Math.min(elEnd, gPos + gSize.value);
          if (gId.value === 0xa1) {
            blockInfo = parseMkvBlockHeader(
              bytes.subarray(gPos, gEnd),
              clusterTimecodeMs,
              timecodeScaleNs
            );
          } else if (gId.value === 0x9b && gEnd > gPos) {
            const rawDur = readUintBe(bytes.subarray(gPos, gEnd));
            durationSec = Math.max(0.4, (rawDur * timecodeScaleNs) / 1_000_000_000);
          }
          gPos = gEnd;
        }
        const meta = blockInfo ? subtitleTracksByNum.get(blockInfo.trackNumber) : undefined;
        if (blockInfo && meta) {
          const text = decodeMkvSubtitlePayload(blockInfo.payload, meta.codecId);
          if (text) {
            const list = cuesByTrack.get(blockInfo.trackNumber) ?? [];
            list.push({
              startSec: blockInfo.startSec,
              endSec: blockInfo.startSec + durationSec,
              text,
            });
            cuesByTrack.set(blockInfo.trackNumber, list);
          }
        }
      }

      cPos = elEnd;
    }

    pos = cEnd;
  }

  return cuesByTrack;
}

export function extractMkvSubtitleSessionFromBuffer(
  buffer: ArrayBuffer,
  fetcher?: RangeFetchContext,
  totalSize?: number | null,
  signal?: AbortSignal
): SubtitleExtractionSession | null {
  const bytes = new Uint8Array(buffer);
  if (
    bytes.length < 4 ||
    bytes[0] !== 0x1a ||
    bytes[1] !== 0x45 ||
    bytes[2] !== 0xdf ||
    bytes[3] !== 0xa3
  ) {
    return null;
  }

  const mkvTracks = parseMkvTrackEntries(bytes);
  if (mkvTracks.length === 0) return null;

  const timecodeScaleNs = parseMkvTimecodeScale(bytes);
  const trackMetaMap = new Map(mkvTracks.map((t) => [t.trackNumber, t]));
  const initialCuesMap = extractMkvClusterCues(bytes, trackMetaMap, timecodeScaleNs);

  const rawTracks: ExtractedSubtitleTrack[] = mkvTracks.map((t, idx) => {
    const meta = formatSubtitleTrackLabel(t.language, t.name, idx);
    const cues = initialCuesMap.get(t.trackNumber) ?? [];
    const vttContent = cues.length > 0 ? cuesToWebVtt(cues) : 'WEBVTT\n\n';
    return {
      id: `mkv-sub-${t.trackNumber}`,
      label: meta.label,
      srclang: meta.srclang,
      isIndonesian: meta.isIndonesian,
      isDefault: false,
      format: 'vtt',
      vttContent,
      initialCueKeys: cues.map((c) => `${c.startSec.toFixed(3)}:${c.endSec.toFixed(3)}`),
    };
  });
  const tracks = sortExtractedSubtitleTracks(rawTracks);

  const startBackgroundLoading = async (
    onCue: (trackId: string, cue: SubtitleCue) => void
  ) => {
    if (!fetcher) return;
    // Scan first 8 MB of Clusters in 1 MB steps so opening/early MKV cues populate progressively
    let cursor = bytes.length;
    const maxScanBytes = totalSize ? Math.min(totalSize, 8 * 1024 * 1024) : 8 * 1024 * 1024;
    const step = 1024 * 1024;

    while (cursor < maxScanBytes && !signal?.aborted) {
      const end = Math.min(maxScanBytes - 1, cursor + step - 1);
      const res = await fetcher.fetchRange(cursor, end, signal);
      if (!res || res.buffer.byteLength === 0 || signal?.aborted) break;
      const chunkCues = extractMkvClusterCues(
        new Uint8Array(res.buffer),
        trackMetaMap,
        timecodeScaleNs
      );
      for (const [trackNum, cueList] of chunkCues.entries()) {
        for (const cue of cueList) {
          onCue(`mkv-sub-${trackNum}`, cue);
        }
      }
      cursor += res.buffer.byteLength;
    }
  };

  return {
    tracks,
    startBackgroundLoading,
  };
}

export async function startEmbeddedSubtitleExtraction(
  url: string,
  signal?: AbortSignal
): Promise<SubtitleExtractionSession | null> {
  const fetcher = new RangeFetchContext(url);
  const initial = await fetcher.fetchRange(0, 512 * 1024 - 1, signal);
  if (!initial || initial.buffer.byteLength < 12) return null;

  const bytes = new Uint8Array(initial.buffer);
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return extractMkvSubtitleSessionFromBuffer(
      initial.buffer,
      fetcher,
      initial.totalSize,
      signal
    );
  }

  return extractMp4SubtitleSession(fetcher, initial, signal);
}
