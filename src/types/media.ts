export type MediaType = 'movie' | 'tv';
export type PostStatus = 'draft' | 'published';
export type AuthRole = 'admin' | 'user';

export interface AuthUser {
  id?: number;
  username: string;
  email: string | null;
  role: AuthRole;
}

export interface AuthSession {
  authenticated: boolean;
  user: AuthUser | null;
}

export interface LibraryMediaInput {
  tmdb_id: number;
  media_type: MediaType;
  post_slug?: string | null;
  title: string;
  poster_url: string;
  backdrop_url?: string | null;
  release_year?: string | null;
  vote_average?: number | null;
  release_type?: string | null;
  resolution?: string | null;
}

export interface BookmarkItem {
  id?: number;
  tmdb_id: number;
  media_type: MediaType;
  post_slug: string | null;
  title: string;
  poster_url: string;
  backdrop_url: string | null;
  release_year: string | null;
  vote_average: number | null;
  release_type: string | null;
  resolution: string | null;
  created_at: string;
}

export interface WatchHistoryInput extends LibraryMediaInput {
  season_number?: number | null;
  episode_number?: number | null;
  episode_title?: string | null;
  position_seconds: number;
  duration_seconds?: number | null;
}

export interface WatchHistoryItem {
  id?: number;
  tmdb_id: number;
  media_type: MediaType;
  post_slug: string | null;
  title: string;
  poster_url: string;
  backdrop_url: string | null;
  release_year: string | null;
  vote_average: number | null;
  release_type: string | null;
  resolution: string | null;
  season_number: number | null;
  episode_number: number | null;
  episode_title: string | null;
  position_seconds: number;
  duration_seconds: number | null;
  watched_at: string;
}
export type HeroSourceTab = 'recent' | 'trending' | 'top_rated';
export type ReleaseType = 'WEB-DL' | 'BluRay' | 'CAM';
export type VideoResolution = '480p' | '720p' | '1080p' | '2160p';
export type SeriesStatus = 'Ongoing' | 'Complete';

export interface EpisodeRecord {
  id?: number;
  post_id?: number;
  season_number: number;
  episode_number: number;
  title: string | null;
  video_url: string;
  video_servers?: string | string[] | null;
  created_at?: string;
}

export interface PostRecord {
  id: number;
  tmdb_id: number;
  media_type: MediaType;
  title: string;
  slug: string;
  video_url: string;
  video_servers?: string | string[] | null;
  thumbnail_url: string;
  backdrop_url: string | null;
  quality_label: string | null;
  release_type: ReleaseType | null;
  resolution: VideoResolution | null;
  series_status: SeriesStatus | null;
  release_year: string | null;
  original_language?: string | null;
  vote_average: number | null;
  markdown_content: string | null;
  is_featured?: number;
  is_trending?: number;
  status: PostStatus;
  published_at: string;
  updated_at: string;
  edited_at?: string | null;
  episodes?: EpisodeRecord[];
}

export interface MediaCardItem {
  id: string;
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  posterUrl: string;
  backdropUrl: string | null;
  rating: number | null;
  releaseYear: string | null;
  originalLanguage?: string | null;
  primaryGenre?: string | null;
  logoUrl?: string | null;
  releaseType?: string | null;
  resolution?: string | null;
  qualityLabel?: string | null;
  publishedAt?: string | null;
  overview?: string;
  slug?: string;
  hasCmsPost?: boolean;
  isFeatured?: boolean;
  isTrending?: boolean;
  videoUrl?: string;
  videoServers?: string[];
}

export interface CastMember {
  id: number;
  name: string;
  character: string;
  profileUrl: string | null;
}

export interface TmdbVideo {
  id: string;
  key: string;
  name: string;
  site: string;
  type: string;
  official: boolean;
}

export interface TmdbSeasonSummary {
  seasonNumber: number;
  name: string;
  episodeCount: number;
}

export interface TmdbSeasonEpisode {
  episodeNumber: number;
  name: string;
  overview: string;
  runtimeMinutes: number | null;
  stillUrl: string | null;
}

export interface MediaDetail {
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  tagline: string | null;
  overview: string;
  posterUrl: string;
  backdropUrl: string | null;
  releaseDate: string | null;
  releaseYear: string | null;
  originalLanguage?: string | null;
  runtimeMinutes: number | null;
  voteAverage: number | null;
  voteCount: number | null;
  genres: string[];
  statusLabel: string | null;
  seriesStatus: SeriesStatus | null;
  seasons: TmdbSeasonSummary[];
  cast: CastMember[];
  trailerUrl: string | null;
  recommendations: MediaCardItem[];
}

export interface CapabilitiesResponse {
  s3Enabled: boolean;
  dbConfigured: boolean;
}

export interface AppConfigResponse {
  tmdb_api_key: string;
  video_source_worker_url?: string;
  donation_url?: string;
  donation_note?: string;
}

export interface TmdbGalleryImage {
  filePath: string;
  previewUrl: string;
  fullUrl: string;
  width: number;
  height: number;
  language: string | null;
}

export interface TmdbMediaGallery {
  posters: TmdbGalleryImage[];
  backdrops: TmdbGalleryImage[];
  logos: TmdbGalleryImage[];
  preferredLogoUrl: string | null;
  preferredLanguageBackdropUrl: string | null;
}

export type RequestStatus = 'pending' | 'approved' | 'added' | 'rejected';

export interface CommunityRequestItem {
  id: number;
  account_key: string;
  requester_username: string;
  tmdb_id: number | null;
  media_type: MediaType;
  title: string;
  normalized_title: string;
  release_year: string | null;
  poster_url: string | null;
  backdrop_url: string | null;
  vote_average: number | null;
  notes: string | null;
  status: RequestStatus;
  upvotes: number;
  downvotes: number;
  score: number;
  created_at: string;
  updated_at: string;
  user_vote: number;
  available_post_slug?: string | null;
  available_tmdb_id?: number | null;
  available_media_type?: MediaType | null;
}

export interface ExistingCmsPostSummary {
  id: number;
  tmdb_id: number;
  media_type: MediaType;
  title: string;
  slug: string;
  thumbnail_url: string;
  release_year: string | null;
  vote_average: number | null;
}

export interface GoogleDriveAccountProfile {
  email: string | null;
  name: string | null;
  picture: string | null;
}

export interface GoogleDriveStatus {
  configured: boolean;
  connected: boolean;
  canUpload?: boolean;
  credentialsUrl: string;
  projectId: string | null;
  clientIdMasked: string | null;
  redirectUri: string;
  account: GoogleDriveAccountProfile | null;
  connectedAt: string | null;
  expiresAt: number | null;
}

export interface GoogleDriveFolderItem {
  id: string;
  name: string;
  modifiedTime: string | null;
}

export interface GoogleDriveVideoItem {
  id: string;
  name: string;
  mimeType: string;
  extension: 'mp4' | 'mkv';
  sizeBytes: number | null;
  width: number | null;
  height: number | null;
  durationMillis: number | null;
  thumbnailLink: string | null;
  modifiedTime: string | null;
  streamUrl: string;
}

export interface GoogleDriveBrowseResponse {
  ok: boolean;
  folderId: string;
  source: 'my-drive' | 'shared';
  folders: GoogleDriveFolderItem[];
  videos: GoogleDriveVideoItem[];
  nextPageToken: string | null;
}

export interface S3BucketItem {
  name: string;
  creationDate: string | null;
}

export interface S3FolderItem {
  prefix: string;
  name: string;
}

export interface S3VideoItem {
  bucket: string;
  key: string;
  name: string;
  extension: 'mp4' | 'mkv';
  mimeType: string;
  sizeBytes: number;
  lastModified: string | null;
  etag: string | null;
  streamUrl: string;
}

export interface S3StatusResponse {
  configured: boolean;
  reachable: boolean;
  provider: string;
  endpoint: string;
  region: string;
  bucket: string;
  publicUrl: string;
  forcePathStyle: boolean;
  listVersion: 1 | 2;
  uploadCutoff: string;
  chunkSize: string;
  uploadPrefix: string;
  hasCredentials: boolean;
  accessKeyIdMasked: string | null;
  secretAccessKeyMasked: string | null;
  source: 'd1' | 'env' | 'none';
  buckets: S3BucketItem[];
  error: string | null;
}

export interface S3BrowseResponse {
  ok: boolean;
  bucket: string;
  prefix: string;
  folders: S3FolderItem[];
  videos: S3VideoItem[];
  nextContinuationToken: string | null;
  isTruncated: boolean;
  buckets?: S3BucketItem[];
}

export type OutputUploadDestination = 'vps' | 'gdrive' | 's3';

export interface VpsToolStatus {
  available: boolean;
  version: string | null;
}

export interface VpsHealthInfo {
  ok: boolean;
  service: string;
  uptimeSeconds: number;
  publicBaseUrl: string;
  activeJobs: number;
  runningJobs?: number;
  queuedJobs?: number;
  maxConcurrentJobs: number;
  maxQueuedJobs?: number;
  disk: {
    totalBytes: number | null;
    freeBytes: number | null;
  };
  tools: {
    ffmpeg: VpsToolStatus;
    ffprobe: VpsToolStatus;
    mkvmerge: VpsToolStatus;
    aria2c: VpsToolStatus;
  };
}

export interface VpsStatusResponse {
  configured: boolean;
  reachable: boolean;
  baseUrl: string;
  hasApiKey: boolean;
  apiKeyMasked: string | null;
  source: 'd1' | 'env' | 'none';
  health: VpsHealthInfo | null;
  error: string | null;
  errorCode?: string;
}

export interface VpsFolderItem {
  relPath: string;
  name: string;
  modifiedTime: string;
  protected?: boolean;
  itemCount?: number;
  sizeBytes?: number;
}

export interface VpsVideoItem {
  relPath: string;
  name: string;
  extension: 'mp4' | 'mkv';
  sizeBytes: number;
  modifiedTime: string;
  streamUrl: string;
}

export interface VpsOtherFileItem {
  relPath: string;
  name: string;
  extension: string;
  sizeBytes: number;
  modifiedTime: string;
}

export interface VpsBrowseResponse {
  ok: boolean;
  dir: string;
  folders: VpsFolderItem[];
  videos: VpsVideoItem[];
  otherFiles?: VpsOtherFileItem[];
  disk?: {
    totalBytes: number | null;
    freeBytes: number | null;
  };
}

export interface VpsDeleteFilesResponse {
  ok: boolean;
  deleted: string[];
  failed: { path: string; error: string }[];
  freedBytes: number;
  disk?: {
    totalBytes: number | null;
    freeBytes: number | null;
  };
}

export interface VpsUploadedSubtitle {
  id: string;
  fileName: string;
  format: 'srt' | 'vtt' | 'ass' | 'ssa';
  sizeBytes: number;
}

export interface VpsMediaProbe {
  formatName: string;
  durationSec: number | null;
  sizeBytes: number | null;
  video: {
    codec: string;
    pixFmt: string;
    width: number | null;
    height: number | null;
  };
  audio: { index: number; codec: string; channels: number | null; language: string | null }[];
  subtitles: {
    index: number;
    codec: string;
    language: string | null;
    title: string | null;
  }[];
}

export interface VpsCropdetectResult {
  recommendedCrop: string | null;
  hasBlackBars: boolean;
  sourceWidth: number | null;
  sourceHeight: number | null;
  durationSec: number | null;
  sampleStartSec: number;
  sampleDurationSec: number;
  sampleWindowLabel: string;
  windowAdjusted: boolean;
  windowNote: string | null;
  samplesCount: number;
  rawLines: string[];
  outputText: string;
  summary: string;
}

export interface VpsJobResult {
  relPath: string;
  name: string;
  extension: 'mp4' | 'mkv';
  sizeBytes: number;
  streamUrl: string;
  destination?: OutputUploadDestination;
  gdriveFileId?: string | null;
  s3Bucket?: string | null;
  s3Key?: string | null;
  cropApplied?: string | null;
  cropdetect?: VpsCropdetectResult | null;
  burnedSubtitle?: string | null;
  autoApplied?: boolean;
  autoApplyPostId?: number | null;
  autoApplyPostTitle?: string | null;
  autoApplyLabel?: string | null;
  autoApplyTargetKind?: 'main' | 'backup' | 'episode' | 'episode-backup' | string | null;
  autoApplyError?: string | null;
  probe?: VpsMediaProbe;
}

export interface VpsJobRecord {
  id: string;
  kind:
    | 'import_url'
    | 'import_gdrive'
    | 'import_s3'
    | 'process_video'
    | 'cropdetect_check'
    | string;
  title?: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  stage: string;
  progress: number;
  subtitleCount?: number;
  optimizeStream?: boolean;
  cropBlackBars?: boolean;
  burnSubtitle?: boolean;
  outputDestination?: OutputUploadDestination;
  queuePosition?: number | null;
  etaSeconds?: number | null;
  encodeSpeed?: number | null;
  read?: boolean;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  error: string | null;
  result: VpsJobResult | null;
}

export interface VpsJobsSummary {
  total: number;
  active: number;
  running?: number;
  queued?: number;
  completed: number;
  failed: number;
  unread: number;
}

export interface VpsJobsListResponse {
  ok: boolean;
  configured: boolean;
  reachable: boolean;
  jobs: VpsJobRecord[];
  summary: VpsJobsSummary;
  error: string | null;
  errorCode?: string;
}

export type SubsourceAllowedLanguage = 'indonesian' | 'english';

export interface SubsourceStatusResponse {
  configured: boolean;
  hasApiKey: boolean;
  apiKeyMasked: string | null;
  source: 'd1' | 'env' | 'none';
  verified: boolean | null;
  error: string | null;
}

export interface SubsourceMovieItem {
  movieId: number;
  title: string;
  alternateTitle: string | null;
  type: 'movie' | 'tvseries';
  releaseYear: number | null;
  imdbId: string | null;
  season: number | null;
  subtitleCount: number;
  posterUrl: string | null;
  subsourceLink: string | null;
}

export interface SubsourceMovieSearchResponse {
  ok: boolean;
  matchMethod: 'imdb' | 'text';
  imdbId: string | null;
  movies: SubsourceMovieItem[];
}

export interface SubsourceSubtitleItem {
  subtitleId: number;
  movieId: number;
  language: SubsourceAllowedLanguage;
  isoLang: 'ind' | 'eng';
  languageLabel: 'Indonesia' | 'English';
  releaseInfo: string[];
  primaryRelease: string;
  commentary: string | null;
  files: number;
  size: number | null;
  downloads: number;
  hearingImpaired: boolean;
  foreignParts: boolean;
  productionType: string | null;
  releaseType: string | null;
  preview: string | null;
  uploader: string | null;
  createdAt: string | null;
}

export interface SubsourceSubtitleListResponse {
  ok: boolean;
  movieId: number;
  allowedLanguages: SubsourceAllowedLanguage[];
  subtitles: SubsourceSubtitleItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
}

export interface SubsourceArchiveEntry {
  entryName: string;
  fileName: string;
  format: 'srt' | 'vtt' | 'ass' | 'ssa';
  sizeBytes: number;
}

export interface SubsourceStageResponse {
  ok: boolean;
  requiresSelection?: boolean;
  subtitleId?: number;
  language: SubsourceAllowedLanguage;
  isoLang: 'ind' | 'eng';
  languageLabel: 'Indonesia' | 'English';
  subtitle?: VpsUploadedSubtitle;
  entries?: SubsourceArchiveEntry[];
}
