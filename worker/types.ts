export interface Env {
  DB?: D1Database;
  ASSETS?: Fetcher;
  ADMIN_USERNAME?: string;
  ADMIN_EMAIL?: string;
  ADMIN_PASSWORD?: string;
  JWT_SECRET?: string;
  ALLOWED_ORIGIN?: string;
  TMDB_API_KEY?: string;
  VITE_TMDB_API_KEY?: string;
  VIDEO_SOURCE_WORKER_URL?: string;
  VPS_BACKEND_URL?: string;
  VPS_API_KEY?: string;
  SUBSOURCE_API_KEY?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  S3_ENDPOINT?: string;
  S3_REGION?: string;
  S3_BUCKET?: string;
  S3_ACCESS_KEY_ID?: string;
  S3_SECRET_ACCESS_KEY?: string;
  S3_PUBLIC_URL?: string;
  S3_FORCE_PATH_STYLE?: string;
  S3_LIST_VERSION?: string;
  S3_UPLOAD_CUTOFF?: string;
  S3_CHUNK_SIZE?: string;
  S3_PROVIDER?: string;
  S3_UPLOAD_PREFIX?: string;
}

export type UserRole = 'user' | 'admin';

export interface UserRecord {
  id: number;
  username: string;
  email: string;
  password_hash: string;
  role: UserRole;
  created_at: string;
  updated_at: string;
}

export interface BookmarkRecord {
  id: number;
  account_key: string;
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

export interface WatchHistoryRecord {
  id: number;
  account_key: string;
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

export type RequestStatus = 'pending' | 'approved' | 'added' | 'rejected';

export interface ContentRequestRecord {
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
  user_vote?: number;
  available_post_slug?: string | null;
  available_tmdb_id?: number | null;
  available_media_type?: MediaType | null;
}

export interface SettingRecord {
  key: string;
  value: string | null;
  updated_at: string;
}

export type MediaType = 'movie' | 'tv';
export type PostStatus = 'draft' | 'published';
export type ReleaseType = 'WEB-DL' | 'BluRay' | 'CAM';
export type VideoResolution = '480p' | '720p' | '1080p' | '2160p';
export type SeriesStatus = 'Ongoing' | 'Complete';

export interface EpisodeRecord {
  id: number;
  post_id: number;
  season_number: number;
  episode_number: number;
  title: string | null;
  video_url: string;
  video_servers: string | null;
  created_at: string;
}

export interface PostRecord {
  id: number;
  tmdb_id: number;
  media_type: MediaType;
  title: string;
  slug: string;
  video_url: string;
  video_servers: string | null;
  thumbnail_url: string;
  backdrop_url: string | null;
  quality_label: string | null;
  release_type: ReleaseType | null;
  resolution: VideoResolution | null;
  series_status: SeriesStatus | null;
  release_year: string | null;
  original_language: string | null;
  vote_average: number | null;
  markdown_content: string | null;
  is_featured: number;
  is_trending: number;
  status: PostStatus;
  published_at: string;
  updated_at: string;
  edited_at?: string | null;
  episodes?: EpisodeRecord[];
}
