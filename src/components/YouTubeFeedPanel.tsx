import React, { useState } from 'react';
import {
  Search,
  RefreshCw,
  ArrowRight,
  Link2,
  ExternalLink,
  AlertCircle,
  Video,
  Zap,
  Loader2,
} from 'lucide-react';
import type {
  ProcessedVideoMap,
  YouTubeFeedSource,
  YouTubeVideo,
} from '../types';

export interface YouTubeFeedOptions {
  sort?: 'date' | 'relevance' | 'viewCount';
  timeframe?: 'all' | '24h' | '7d' | '30d';
  channelId?: string;
}

interface YouTubeFeedPanelProps {
  videos: YouTubeVideo[];
  loading: boolean;
  error: string | null;
  activeQuery: string;
  feedSource: YouTubeFeedSource | null;
  sortOrder: 'date' | 'relevance' | 'viewCount';
  timeframe: 'all' | '24h' | '7d' | '30d';
  channelFilter: string;
  processedVideos: ProcessedVideoMap;
  selectedVideoId?: string;
  inspectingId: string | null;
  autoDrafting?: boolean;
  onFetchFeed: (query: string, options?: YouTubeFeedOptions) => void;
  onInspectUrl: (urlOrId: string) => void;
  onSelectVideo: (video: YouTubeVideo) => void;
  onOneClickAutoDraft?: () => void;
  onBatchTenArticles?: () => void;
}

const BILASPUR_BEATS = [
  { label: 'All Bilaspur', query: 'Bilaspur Chhattisgarh news today' },
  {
    label: 'High Court & Civic',
    query: 'Bilaspur High Court municipal corporation Chhattisgarh news',
  },
  {
    label: 'Crime & Traffic',
    query: 'Bilaspur police crime traffic Chhattisgarh news',
  },
  {
    label: 'CG Politics',
    query: 'Bilaspur Chhattisgarh politics administration news',
  },
  {
    label: 'Railways & SECL',
    query: 'Bilaspur railway SECL Chhattisgarh news',
  },
];

const DEFAULT_WATCHLIST = [
  { label: 'All Channels', handle: '' },
  { label: 'IBC24 News', handle: '@IBC24InNews' },
  { label: 'Bansal News', handle: '@BansalNewsMPCG' },
  { label: 'Zee MPCG', handle: '@ZeeMPCG' },
  { label: 'News18 MPCG', handle: '@News18MPCG' },
];

export function YouTubeFeedPanel({
  videos,
  loading,
  error,
  activeQuery,
  feedSource,
  sortOrder,
  timeframe,
  channelFilter,
  processedVideos,
  selectedVideoId,
  inspectingId,
  autoDrafting = false,
  onFetchFeed,
  onInspectUrl,
  onSelectVideo,
  onOneClickAutoDraft,
  onBatchTenArticles,
}: YouTubeFeedPanelProps) {
  const [searchInput, setSearchInput] = useState(activeQuery);
  const [channelInput, setChannelInput] = useState(channelFilter);
  const [directUrl, setDirectUrl] = useState('');
  const [hideProcessed, setHideProcessed] = useState(false);
  const [customChannels, setCustomChannels] = useState<
    Array<{ label: string; handle: string }>
  >(() => {
    try {
      const saved = localStorage.getItem('bilaspur_watchlist_channels');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [newWatchHandle, setNewWatchHandle] = useState('');
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({});

  const watchlist = [...DEFAULT_WATCHLIST, ...customChannels];

  const handleAddWatchChannel = () => {
    const raw = newWatchHandle.trim();
    if (!raw) return;
    const label = raw.replace(/^@/, '');
    const next = [...customChannels, { label, handle: raw }];
    setCustomChannels(next);
    setNewWatchHandle('');
    try {
      localStorage.setItem('bilaspur_watchlist_channels', JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
    setChannelInput(raw);
    triggerFetch(activeQuery, { channelId: raw });
  };

  const visibleVideos = hideProcessed
    ? videos.filter((v) => !processedVideos[v.videoId])
    : videos;

  const triggerFetch = (
    queryOverride?: string,
    opts?: YouTubeFeedOptions
  ) => {
    const q = (queryOverride ?? searchInput).trim() || 'Bilaspur Chhattisgarh news today';
    onFetchFeed(q, {
      sort: opts?.sort ?? sortOrder,
      timeframe: opts?.timeframe ?? timeframe,
      channelId: opts?.channelId ?? channelInput.trim(),
    });
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    triggerFetch();
  };

  const handleInspectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!directUrl.trim()) return;
    onInspectUrl(directUrl.trim());
  };

  return (
    <div className="space-y-6">
      {/* Control Header & Direct URL Inspector */}
      <div className="bg-white border border-[#DDE1E7] border-t-[3px] border-t-[#172B4D] rounded-lg p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#172B4D] font-serif">
              01. Bilaspur YouTube News Feed
            </h1>
            <p className="text-sm text-[#697386] mt-1">
              Discover live Chhattisgarh and Bilaspur broadcast clips via YouTube Data API v3 or inspect any YouTube video URL to extract individual stories and captions.
            </p>
            {feedSource && (
              <p className="text-xs text-[#697386] mt-1.5">
                {feedSource === 'youtube_data_api_v3'
                  ? 'Feed Source · Official YouTube Data API v3'
                  : 'Feed Source · Public Fallback (Add YOUTUBE_API_KEY in Settings > Secrets for YouTube Data API v3)'}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => triggerFetch(activeQuery)}
              disabled={loading || autoDrafting}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-[#172B4D] bg-white border border-[#DDE1E7] rounded-md hover:bg-[#F6F7F9] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw
                className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`}
              />
              <span>Refresh Feed</span>
            </button>

            {onOneClickAutoDraft && (
              <button
                type="button"
                onClick={onOneClickAutoDraft}
                disabled={autoDrafting}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#B51F2B] rounded-md hover:bg-[#961822] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                {autoDrafting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Zap className="w-4 h-4" />
                )}
                <span>
                  {autoDrafting
                    ? 'Preparing Article...'
                    : 'Auto-Fetch & Ready Article'}
                </span>
              </button>
            )}

            {onBatchTenArticles && (
              <button
                type="button"
                onClick={onBatchTenArticles}
                disabled={autoDrafting}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#172B4D] rounded-md hover:bg-[#10203b] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Zap className="w-4 h-4" />
                <span>Batch 10 Articles</span>
              </button>
            )}
          </div>
        </div>

        {/* Beat Filter Tabs & Hide-Processed Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
            {BILASPUR_BEATS.map((beat) => {
              const isActive = activeQuery === beat.query;
              return (
                <button
                  key={beat.label}
                  type="button"
                  onClick={() => {
                    setSearchInput(beat.query);
                    triggerFetch(beat.query);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {beat.label}
                </button>
              );
            })}
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={hideProcessed}
              onChange={(e) => setHideProcessed(e.target.checked)}
              className="rounded border-slate-300 text-red-700 focus:ring-red-700"
            />
            <span>Hide already published videos</span>
          </label>
        </div>

        {/* Bilaspur & CG Channel Watchlist */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-xs font-medium text-slate-500 mr-1">
            Watchlist:
          </span>
          {watchlist.map((ch) => {
            const active = channelFilter === ch.handle;
            return (
              <button
                key={`${ch.label}-${ch.handle}`}
                type="button"
                onClick={() => {
                  setChannelInput(ch.handle);
                  triggerFetch(activeQuery, { channelId: ch.handle });
                }}
                className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                }`}
              >
                {ch.label}
              </button>
            );
          })}

          <div className="inline-flex items-center gap-1 ml-1">
            <input
              type="text"
              value={newWatchHandle}
              onChange={(e) => setNewWatchHandle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddWatchChannel();
                }
              }}
              placeholder="+ @handle or UC..."
              aria-label="Add channel to watchlist"
              className="w-36 px-2 py-1 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-800 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-red-700"
            />
            <button
              type="button"
              onClick={handleAddWatchChannel}
              disabled={!newWatchHandle.trim()}
              className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              Pin
            </button>
          </div>
        </div>

        {/* Search + Data API v3 Parameters + URL Inspect */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-1">
          <form onSubmit={handleSearchSubmit} className="space-y-3">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search Bilaspur topics (e.g. Arpa river, Sarkanda, SECR)..."
                  aria-label="Search Bilaspur YouTube news"
                  className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-red-700/20 focus:border-red-700"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="px-4 py-2 text-sm font-medium text-white bg-[#172B4D] rounded-md hover:bg-[#10203b] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                Search Feed
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <select
                value={sortOrder}
                aria-label="Sort videos by"
                onChange={(e) =>
                  triggerFetch(activeQuery, {
                    sort: e.target.value as 'date' | 'relevance' | 'viewCount',
                  })
                }
                className="px-2.5 py-1.5 text-xs bg-[#F6F7F9] border border-[#DDE1E7] rounded-md text-[#20242A] focus:outline-none focus:border-[#B51F2B]"
              >
                <option value="date">Sort: Latest First</option>
                <option value="relevance">Sort: Relevance</option>
                <option value="viewCount">Sort: Most Viewed</option>
              </select>

              <select
                value={timeframe}
                aria-label="Published timeframe"
                onChange={(e) =>
                  triggerFetch(activeQuery, {
                    timeframe: e.target.value as 'all' | '24h' | '7d' | '30d',
                  })
                }
                className="px-2.5 py-1.5 text-xs bg-[#F6F7F9] border border-[#DDE1E7] rounded-md text-[#20242A] focus:outline-none focus:border-[#B51F2B]"
              >
                <option value="all">Window: Any Time</option>
                <option value="24h">Window: Last 24 Hours</option>
                <option value="7d">Window: Last 7 Days</option>
                <option value="30d">Window: Last 30 Days</option>
              </select>

              <input
                type="text"
                value={channelInput}
                onChange={(e) => setChannelInput(e.target.value)}
                placeholder="Channel @handle or UC..."
                aria-label="Filter by YouTube channel handle or ID"
                className="px-2.5 py-1.5 text-xs bg-[#F6F7F9] border border-[#DDE1E7] rounded-md text-[#20242A] placeholder:text-[#697386] focus:outline-none focus:bg-white focus:border-[#B51F2B]"
              />
            </div>
          </form>

          <form onSubmit={handleInspectSubmit} className="flex gap-2 items-start">
            <div className="relative flex-1">
              <Link2 className="w-4 h-4 text-[#697386] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={directUrl}
                onChange={(e) => setDirectUrl(e.target.value)}
                placeholder="Paste any YouTube URL or 11-char video ID..."
                aria-label="Inspect YouTube video URL"
                className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-[#DDE1E7] rounded-md text-[#20242A] placeholder:text-[#697386] focus:outline-none focus:ring-2 focus:ring-[#B51F2B]/20 focus:border-[#B51F2B]"
              />
            </div>
            <button
              type="submit"
              disabled={!directUrl.trim() || inspectingId !== null}
              className="px-4 py-2 text-sm font-medium text-white bg-[#B51F2B] rounded-md hover:bg-[#961822] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {inspectingId === 'direct' ? 'Inspecting...' : 'Load Video'}
            </button>
          </form>
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-red-900">
                Could not fetch YouTube feed
              </p>
              <p className="text-sm text-red-700 mt-0.5">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => triggerFetch(activeQuery)}
            className="px-3 py-1.5 text-xs font-medium text-red-800 bg-white border border-red-300 rounded-lg hover:bg-red-50 whitespace-nowrap shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="bg-white border border-slate-200 rounded-xl overflow-hidden animate-pulse"
            >
              <div className="aspect-video bg-slate-200" />
              <div className="p-4 space-y-3">
                <div className="h-4 bg-slate-200 rounded w-3/4" />
                <div className="h-4 bg-slate-200 rounded w-1/2" />
                <div className="h-3 bg-slate-100 rounded w-2/3" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && visibleVideos.length === 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
          <Video className="w-8 h-8 text-slate-400 mx-auto mb-3" />
          <h2 className="text-base font-semibold text-slate-900">
            {videos.length > 0 && hideProcessed
              ? 'All fetched videos in this batch are already processed'
              : 'No Bilaspur news clips matched this query'}
          </h2>
          <p className="text-sm text-slate-600 mt-1 max-w-md mx-auto">
            {videos.length > 0 && hideProcessed
              ? 'Uncheck "Hide already published videos" or refresh with another beat filter.'
              : 'Try switching to a broader Bilaspur beat filter or paste a specific YouTube broadcast URL above.'}
          </p>
          <button
            type="button"
            onClick={() => {
              const fallback = BILASPUR_BEATS[0].query;
              setHideProcessed(false);
              setSearchInput(fallback);
              setChannelInput('');
              triggerFetch(fallback, {
                sort: 'date',
                timeframe: 'all',
                channelId: '',
              });
            }}
            className="mt-4 px-4 py-2 text-sm font-medium text-white bg-red-700 rounded-lg hover:bg-red-800 transition-colors"
          >
            Reset to All Bilaspur News
          </button>
        </div>
      )}

      {/* Populated Grid */}
      {!loading && visibleVideos.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {visibleVideos.map((video) => {
            const isSelected = selectedVideoId === video.videoId;
            const isInspecting = inspectingId === video.videoId;
            const thumbFailed = brokenThumbs[video.videoId];
            const processed = processedVideos[video.videoId];

            return (
              <article
                key={video.videoId}
                className={`bg-white border rounded-xl overflow-hidden flex flex-col transition-colors ${
                  isSelected
                    ? 'border-red-700 ring-1 ring-red-700'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="relative aspect-video bg-slate-900 overflow-hidden">
                  {!thumbFailed ? (
                    <img
                      src={video.thumbnail}
                      alt={video.title}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setBrokenThumbs((prev) => ({
                          ...prev,
                          [video.videoId]: true,
                        }))
                      }
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-slate-100 text-slate-500 p-4 text-center">
                      <Video className="w-7 h-7 mb-2 text-slate-400" />
                      <span className="text-xs font-medium line-clamp-2">
                        {video.title}
                      </span>
                    </div>
                  )}
                </div>

                <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 mb-1.5 tabular-nums">
                      <span className="font-medium text-slate-700 truncate max-w-[160px]">
                        {video.channelName}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{video.publishedText}</span>
                      {video.duration && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{video.duration}</span>
                        </>
                      )}
                      {processed && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-emerald-700">
                            {processed.status === 'publish'
                              ? 'Published'
                              : 'Drafted'}
                            {processed.postId ? ` #${processed.postId}` : ''}
                          </span>
                        </>
                      )}
                    </div>

                    <h2 className="text-base font-bold font-serif text-[#172B4D] leading-snug line-clamp-2">
                      {video.title}
                    </h2>

                    {video.snippet && (
                      <p className="text-xs text-[#697386] mt-2 line-clamp-2 leading-relaxed">
                        {video.snippet}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-[#DDE1E7] gap-2">
                    <a
                      href={video.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#697386] hover:text-[#172B4D] whitespace-nowrap shrink-0"
                    >
                      <span>Watch on YouTube</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>

                    <button
                      type="button"
                      onClick={() => onSelectVideo(video)}
                      disabled={isInspecting || autoDrafting}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        isSelected
                          ? 'bg-[#B51F2B] text-white hover:bg-[#961822]'
                          : 'bg-[#172B4D] text-white hover:bg-[#10203b]'
                      } disabled:opacity-50`}
                    >
                      <span>
                        {isInspecting
                          ? 'Drafting Article...'
                          : isSelected
                            ? 'Open in Studio'
                            : 'Auto-Draft Article'}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
