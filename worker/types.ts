export interface Env {
  DB?: D1Database;
  ASSETS?: Fetcher;
  ADMIN_PASSWORD?: string;
  JWT_SECRET?: string;
  ALLOWED_ORIGIN?: string;
  S3_ENDPOINT?: string;
  S3_REGION?: string;
  S3_BUCKET?: string;
  S3_ACCESS_KEY_ID?: string;
  S3_SECRET_ACCESS_KEY?: string;
  S3_PUBLIC_URL?: string;
}

export type MediaType = 'movie' | 'tv';
export type PostStatus = 'draft' | 'published';

export interface PostRecord {
  id: number;
  tmdb_id: number;
  media_type: MediaType;
  title: string;
  slug: string;
  video_url: string;
  thumbnail_url: string;
  backdrop_url: string | null;
  quality_label: string | null;
  release_type: string | null;
  resolution: string | null;
  release_year: string | null;
  original_language: string | null;
  vote_average: number | null;
  markdown_content: string | null;
  is_trending: number;
  status: PostStatus;
  published_at: string;
  updated_at: string;
}
