export interface YouTubeVideo {
  videoId: string;
  title: string;
  channelName: string;
  channelUrl: string;
  publishedText: string;
  duration: string;
  viewCount: string;
  snippet: string;
  fullDescription?: string;
  thumbnail: string;
  url: string;
  editorialScore?: number;
  bestAngle?: string;
  cleanBannerTitle?: string;
}

export type YouTubeFeedSource = 'youtube_data_api_v3' | 'public_fallback';

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface ExtractedBulletinStory {
  index: number;
  headlineHint: string;
  summary: string;
  location: string;
  category: string;
  isBilaspurSpecific: boolean;
  editorialScore: number;
  bestAngle: string;
}

export interface GeneratedArticle {
  headline: string;
  slug: string;
  excerpt: string;
  articleHtml: string;
  cleanedTranscript: string;
  seoTitle: string;
  metaDescription: string;
  focusKeyword: string;
  secondaryKeywords?: string[];
  imageAltText?: string;
  faqItems?: Array<{ question: string; answer: string }>;
  seoScore?: number;
  suggestedCategory: string;
  suggestedTags: string[];
  keyFacts: string[];
  photoSearchQuery?: string;
  photoCredit?: string;
  whatsappAlert?: string;
  telegramAlert?: string;
  isMultiNewsBulletin?: boolean;
  selectedStoryTitle?: string;
  extractedStories?: ExtractedBulletinStory[];
}

export interface WordPressCategory {
  id: number;
  name: string;
  count: number;
}

export interface WordPressCredentials {
  siteUrl: string;
  username: string;
  appPassword: string;
}

export interface PublishRecord {
  id: number;
  title: string;
  link: string;
  status: string;
  publishedAt: string;
  siteUrl: string;
  videoId?: string;
  featuredMediaId?: number;
}

export interface ProcessedVideoMap {
  [videoId: string]: {
    status: 'draft' | 'publish' | 'pending';
    postId?: number;
    postLink?: string;
    processedAt: string;
  };
}

export type WriterEngine =
  | 'gemini-4-hydrogen'
  | 'gemini-3.1-flash-lite'
  | 'nvidia-minimax-m3.1-flash';

export interface StudioCapabilities {
  gemini: boolean;
  nvidia: boolean;
  youtubeV3: boolean;
  geminiTranscribe?: boolean;
}

export type StudioTab = 'feed' | 'studio' | 'wordpress' | 'github' | 'testlab';

export type PipelineTestStepStatus =
  | 'pending'
  | 'running'
  | 'done'
  | 'skipped'
  | 'error';

export interface PipelineTestStep {
  id: string;
  order: number;
  title: string;
  engine: string;
  status: PipelineTestStepStatus;
  detail: string;
  logs: string[];
  startedAt?: string;
  finishedAt?: string;
  durationMs?: number;
  data?: Record<string, unknown>;
}

export interface PipelineTestJob {
  jobId: string;
  status: 'running' | 'completed' | 'failed';
  startedAt: string;
  finishedAt?: string;
  totalDurationMs?: number;
  config: {
    query: string;
    customVideoUrl?: string;
    transcribeModel:
      | 'gemini-3.5-flash-lite'
      | 'gemini-3.1-flash-lite'
      | 'gemini-4-hydrogen';
    skipCaptions: boolean;
    publishToWordPress: boolean;
    wpStatus: 'draft' | 'publish';
  };
  steps: PipelineTestStep[];
  selectedVideo?: YouTubeVideo;
  transcript?: string;
  transcriptSource?: string;
  article?: GeneratedArticle;
  rawImageUrl?: string;
  rawImageCredit?: string;
  editedImageId?: string;
  editedImageUrl?: string;
  publishedPost?: {
    id: number;
    link: string;
    status: string;
    featuredMediaId?: number;
    rankMathSynced?: boolean;
  };
  error?: string;
}

export type WorkflowStage =
  | 'selecting_videos'
  | 'transcribing_parallel'
  | 'analyzing_selecting'
  | 'generating_articles'
  | 'designing_images'
  | 'arranging_publishing'
  | 'completed';

export interface WorkflowRunResultItem {
  arrangeRank?: number;
  video: YouTubeVideo;
  transcriptSource:
    | 'youtube_captions'
    | 'audio_transcription'
    | 'metadata_only';
  transcriptLength: number;
  editorialScore?: number;
  bestAngle?: string;
  editedImageId?: string;
  featuredImageUrl?: string;
  article?: GeneratedArticle;
  groundingSources?: GroundingSource[];
  post?: {
    id: number;
    link: string;
    status: string;
    featuredMediaId?: number;
  };
  error?: string;
}

export interface WorkflowRunResponse {
  ok: boolean;
  mode: 'dry-run' | 'publish';
  writerEngine: WriterEngine;
  query: string;
  scannedCount: number;
  skippedDuplicates: number;
  processedCount: number;
  results: WorkflowRunResultItem[];
  executedAt: string;
}

export interface WorkflowJobStatus {
  jobId: string;
  status: 'running' | 'completed' | 'failed';
  stage?: WorkflowStage;
  stageLabel?: string;
  mode: 'dry-run' | 'publish';
  writerEngine: WriterEngine;
  query: string;
  scannedCount: number;
  skippedDuplicates: number;
  totalCount: number;
  completedCount: number;
  processedCount: number;
  results: WorkflowRunResultItem[];
  error?: string;
  startedAt: string;
  finishedAt?: string;
}

export interface WorkflowSchedulerStatus {
  active: boolean;
  intervalMinutes: number;
  nextRunAt: string | null;
  lastRunAt: string | null;
  runningNow: boolean;
  serverPublishedCount: number;
  configSummary: {
    query?: string;
    language?: string;
    wpStatus?: 'draft' | 'publish';
    maxVideos?: number;
    writerEngine?: WriterEngine;
    mode?: 'dry-run' | 'publish';
    wpSiteUrl?: string;
  } | null;
  recentRuns: Array<{
    executedAt: string;
    mode: 'dry-run' | 'publish';
    processedCount: number;
    skippedDuplicates: number;
    error?: string;
    items: Array<{
      videoId: string;
      headline: string;
      postId?: number;
      postLink?: string;
      status?: string;
    }>;
  }>;
}


