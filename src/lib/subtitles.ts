import { createFile, type Movie, type Sample, TX3GParser, VTTin4Parser } from 'mp4box';

export interface ExtractedSubtitleTrack {
  id: string;
  label: string;
  srclang: string;
  isIndonesian: boolean;
  format: 'vtt' | 'ass';
  vttContent: string;
  assContent?: string;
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

  if (cleanName && !/^(und|unknown|track\s*\d*|subtitle\s*\d*)$/i.test(cleanName)) {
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

export function cuesToWebVtt(
  cues: { startSec: number; endSec: number; text: string }[]
): string {
  const lines = ['WEBVTT', ''];
  for (const cue of cues) {
    const cleanText = cue.text.replace(/\r\n?/g, '\n').trim();
    if (!cleanText) continue;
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
  const cues: { startSec: number; endSec: number; text: string }[] = [];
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
}

async function fetchByteRange(
  url: string,
  start: number,
  end: number,
  signal?: AbortSignal
): Promise<ByteRangeResult | null> {
  try {
    const res = await fetch(url, {
      headers: { Range: `bytes=${start}-${end}` },
      signal,
    });
    if (res.status !== 206 && res.status !== 200) return null;

    let totalSize: number | null = null;
    const contentRange = res.headers.get('Content-Range');
    if (contentRange) {
      const match = contentRange.match(/\/(\d+)$/);
      if (match) {
        totalSize = Number.parseInt(match[1], 10);
      }
    }
    const buffer = await res.arrayBuffer();
    return { buffer, totalSize };
  } catch {
    return null;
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

async function extractMp4Subtitles(
  url: string,
  initialRange: ByteRangeResult,
  signal?: AbortSignal
): Promise<ExtractedSubtitleTrack[]> {
  const mp4File = createFile();
  let movieInfo: Movie | null = null;

  const collectedSamples = new Map<number, Sample[]>();

  mp4File.onReady = (info) => {
    movieInfo = info;
  };

  mp4File.onSamples = (trackId, _user, samples) => {
    const existing = collectedSamples.get(trackId) ?? [];
    existing.push(...samples);
    collectedSamples.set(trackId, existing);
  };

  let nextOffset = mp4File.appendBuffer(toMp4BoxBuffer(initialRange.buffer, 0));
  const totalSize = initialRange.totalSize;

  // Jump via Range requests (up to 4 jumps) to locate moov atom if placed at the end of MP4
  let jumps = 0;
  while (
    !movieInfo &&
    typeof nextOffset === 'number' &&
    nextOffset > 0 &&
    jumps < 4 &&
    !signal?.aborted
  ) {
    jumps++;
    const rangeEnd = totalSize
      ? Math.min(totalSize - 1, nextOffset + 1024 * 1024 - 1)
      : nextOffset + 1024 * 1024 - 1;
    if (rangeEnd < nextOffset) break;

    const chunk = await fetchByteRange(url, nextOffset, rangeEnd, signal);
    if (!chunk || chunk.buffer.byteLength === 0) break;
    nextOffset = mp4File.appendBuffer(toMp4BoxBuffer(chunk.buffer, nextOffset));
  }

  const readyMovie = movieInfo as Movie | null;
  if (!readyMovie) return [];

  const subTracks = readyMovie.tracks.filter(
    (t) =>
      t.type === 'subtitles' ||
      /tx3g|wvtt|stpp|sbtl|text/i.test(t.codec || '')
  );

  if (subTracks.length === 0) return [];

  // Request extraction of subtitle samples
  const byteRangesToFetch: { start: number; end: number }[] = [];
  for (const track of subTracks) {
    mp4File.setExtractionOptions(track.id, null, { nbSamples: 4000 });
    const internalTrack = mp4File.getTrackById(track.id) as unknown as {
      samples?: { offset: number; size: number }[];
    } | null;

    for (const sample of internalTrack?.samples ?? []) {
      if (sample.size <= 0 || sample.offset < 0) continue;
      const sStart = sample.offset;
      const sEnd = sample.offset + sample.size - 1;
      const last = byteRangesToFetch[byteRangesToFetch.length - 1];
      if (last && sStart <= last.end + 65_536) {
        last.end = Math.max(last.end, sEnd);
      } else {
        byteRangesToFetch.push({ start: sStart, end: sEnd });
      }
    }
  }

  mp4File.start();

  // Fetch only the subtitle sample byte ranges (capped at 16 ranges / 2 MB total)
  let fetchedBytes = 0;
  for (const range of byteRangesToFetch.slice(0, 16)) {
    if (signal?.aborted || fetchedBytes > 2 * 1024 * 1024) break;
    const clampedEnd = Math.min(range.end, range.start + 512 * 1024 - 1);
    const chunk = await fetchByteRange(url, range.start, clampedEnd, signal);
    if (!chunk) continue;
    fetchedBytes += chunk.buffer.byteLength;
    mp4File.appendBuffer(toMp4BoxBuffer(chunk.buffer, range.start));
  }
  mp4File.flush();

  const decoder = new TextDecoder('utf-8');
  const tx3gParser = new TX3GParser();
  const vttParser = new VTTin4Parser();

  const results: ExtractedSubtitleTrack[] = [];

  subTracks.forEach((track, idx) => {
    const samples = collectedSamples.get(track.id) ?? [];
    const meta = formatSubtitleTrackLabel(track.language, track.name, idx);
    const cues: { startSec: number; endSec: number; text: string }[] = [];
    let rawAssLines: string[] = [];

    for (const sample of samples) {
      if (!sample.data || sample.data.byteLength === 0) continue;
      const timescale = sample.timescale || track.timescale || 1000;
      const startSec = (sample.cts ?? sample.dts ?? 0) / timescale;
      const endSec = startSec + (sample.duration || timescale) / timescale;

      let text = '';
      if (/tx3g/i.test(track.codec || '')) {
        try {
          text = tx3gParser.parseSample(sample) || '';
        } catch {
          text = decoder.decode(sample.data);
        }
      } else if (/wvtt/i.test(track.codec || '')) {
        try {
          text = vttParser.getText(startSec, endSec, sample.data) || '';
        } catch {
          text = decoder.decode(sample.data);
        }
      } else {
        text = decoder.decode(sample.data);
      }

      const clean = text.replace(/\0/g, '').trim();
      if (!clean) continue;
      if (clean.includes('[Script Info]') || clean.startsWith('Dialogue:')) {
        rawAssLines.push(clean);
      }
      cues.push({ startSec, endSec, text: clean });
    }

    if (rawAssLines.length > 0 && rawAssLines.join('\n').includes('[Script Info]')) {
      const assScript = rawAssLines.join('\n');
      results.push({
        id: `mp4-sub-${track.id}`,
        label: meta.label,
        srclang: meta.srclang,
        isIndonesian: meta.isIndonesian,
        format: 'ass',
        vttContent: assToWebVtt(assScript),
        assContent: assScript,
      });
    } else if (cues.length > 0) {
      const combinedText = cues.map((c) => c.text).join('\n');
      const vttContent = /^WEBVTT/i.test(combinedText)
        ? combinedText
        : /^\d+\s*\n\d{1,2}:\d{2}:\d{2},\d{3}/m.test(combinedText)
          ? srtToWebVtt(combinedText)
          : cuesToWebVtt(cues);
      results.push({
        id: `mp4-sub-${track.id}`,
        label: meta.label,
        srclang: meta.srclang,
        isIndonesian: meta.isIndonesian,
        format: 'vtt',
        vttContent,
      });
    }
  });

  return results;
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

  // Search for Tracks element ID (0x16 0x54 0xAE 0x6B)
  let tracksOffset = -1;
  for (let i = 0; i < bytes.length - 8; i++) {
    if (
      bytes[i] === 0x16 &&
      bytes[i + 1] === 0x54 &&
      bytes[i + 2] === 0xae &&
      bytes[i + 3] === 0x6b
    ) {
      tracksOffset = i + 4;
      break;
    }
  }
  if (tracksOffset < 0) return [];

  const tracksSize = readEbmlVint(bytes, tracksOffset, true);
  if (!tracksSize) return [];

  let pos = tracksOffset + tracksSize.length;
  const tracksEnd = Math.min(bytes.length, pos + tracksSize.value);

  while (pos < tracksEnd - 2) {
    const elId = readEbmlVint(bytes, pos, false);
    if (!elId) break;
    pos += elId.length;
    const elSize = readEbmlVint(bytes, pos, true);
    if (!elSize) break;
    pos += elSize.length;
    const elEnd = Math.min(tracksEnd, pos + elSize.value);

    // TrackEntry (0xAE)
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
        } else if ((subId.value === 0x22b59c || subId.value === 0x22b59d) && slice.length > 0) {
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

function extractMkvSubtitles(buffer: ArrayBuffer): ExtractedSubtitleTrack[] {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 4 || bytes[0] !== 0x1a || bytes[1] !== 0x45 || bytes[2] !== 0xdf || bytes[3] !== 0xa3) {
    return [];
  }

  const mkvTracks = parseMkvTrackEntries(bytes);
  if (mkvTracks.length === 0) return [];

  return mkvTracks.map((t, idx) => {
    const meta = formatSubtitleTrackLabel(t.language, t.name, idx);
    const isAss = /S_TEXT\/(ASS|SSA)/i.test(t.codecId);
    if (isAss && t.codecPrivate) {
      return {
        id: `mkv-sub-${t.trackNumber}`,
        label: meta.label,
        srclang: meta.srclang,
        isIndonesian: meta.isIndonesian,
        format: 'ass',
        vttContent: assToWebVtt(t.codecPrivate),
        assContent: t.codecPrivate,
      };
    }

    return {
      id: `mkv-sub-${t.trackNumber}`,
      label: meta.label,
      srclang: meta.srclang,
      isIndonesian: meta.isIndonesian,
      format: 'vtt',
      vttContent: 'WEBVTT\n\n',
    };
  });
}

export async function extractEmbeddedSubtitlesFromUrl(
  url: string,
  signal?: AbortSignal
): Promise<ExtractedSubtitleTrack[]> {
  // Fetch only the first 512 KB via HTTP Range Request
  const initial = await fetchByteRange(url, 0, 512 * 1024 - 1, signal);
  if (!initial || initial.buffer.byteLength < 12) return [];

  const bytes = new Uint8Array(initial.buffer);
  // Check for MKV / WebM EBML header
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return extractMkvSubtitles(initial.buffer);
  }

  return extractMp4Subtitles(url, initial, signal);
}
