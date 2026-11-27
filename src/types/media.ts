export type MediaType = 'movie' | 'tv';
export type PostStatus = 'draft' | 'published';
export type HeroSourceTab = 'recent' | 'trending' | 'top_rated';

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
  original_language?: string | null;
  vote_average: number | null;
  markdown_content: string | null;
  is_trending?: number;
  status: PostStatus;
  published_at: string;
  updated_at: string;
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
  isTrending?: boolean;
  videoUrl?: string;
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
  runtimeMinutes: number | null;
  voteAverage: number | null;
  voteCount: number | null;
  genres: string[];
  statusLabel: string | null;
  cast: CastMember[];
  trailerUrl: string | null;
  recommendations: MediaCardItem[];
}

export interface CapabilitiesResponse {
  s3Enabled: boolean;
  dbConfigured: boolean;
}
