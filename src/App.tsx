import { useCallback, useEffect, useState } from 'react';
import {
  Tv,
  FileText,
  Globe,
  Clock,
  Zap,
  Loader2,
  FlaskConical,
} from 'lucide-react';
import type {
  ExtractedBulletinStory,
  GeneratedArticle,
  GroundingSource,
  ProcessedVideoMap,
  PublishRecord,
  StudioCapabilities,
  StudioTab,
  WordPressCategory,
  WordPressCredentials,
  WriterEngine,
  YouTubeFeedSource,
  YouTubeVideo,
} from './types';

function isMultiNewsBulletinTitle(title: string): boolean {
  return /(\b\d+\s*(बड़ी खबरें|बडी खबरें|ताजा खबरें|ताज़ा खबरें|मुख्य समाचार|खबरें|fatafat|top\s*news|news\b)|फटाफट|नॉनस्टॉप|nonstop|speed\s*news|morning\s*news|evening\s*bulletin|आज की बड़ी|दिनभर की बड़ी|सुपरफास्ट)/i.test(
    title
  );
}
import {
  YouTubeFeedPanel,
  type YouTubeFeedOptions,
} from './components/YouTubeFeedPanel';
import { ArticleStudioPanel } from './components/ArticleStudioPanel';
import { WordPressPublisherPanel } from './components/WordPressPublisherPanel';
import { GitHubWorkflowPanel } from './components/GitHubWorkflowPanel';
import { PipelineTestLabPanel } from './components/PipelineTestLabPanel';

export default function App() {
  const [activeTab, setActiveTab] = useState<StudioTab>('feed');

  // YouTube Feed State
  const [videos, setVideos] = useState<YouTubeVideo[]>([]);
  const [feedLoading, setFeedLoading] = useState(true);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [activeQuery, setActiveQuery] = useState(
    'Bilaspur Chhattisgarh news today'
  );
  const [feedSource, setFeedSource] = useState<YouTubeFeedSource | null>(null);
  const [sortOrder, setSortOrder] = useState<'date' | 'relevance' | 'viewCount'>(
    'date'
  );
  const [timeframe, setTimeframe] = useState<'all' | '24h' | '7d' | '30d'>(
    '24h'
  );
  const [channelFilter, setChannelFilter] = useState('');
  const [inspectingId, setInspectingId] = useState<string | null>(null);

  // Article Studio State
  const [selectedVideo, setSelectedVideo] = useState<YouTubeVideo | null>(null);
  const [videoDescription, setVideoDescription] = useState('');
  const [transcriptText, setTranscriptText] = useState('');
  const [transcriptSource, setTranscriptSource] = useState<
    | 'youtube_captions'
    | 'audio_transcription'
    | 'metadata_only'
    | 'audio_upload'
    | 'manual'
  >('metadata_only');
  const [article, setArticle] = useState<GeneratedArticle | null>(null);
  const [groundingSources, setGroundingSources] = useState<GroundingSource[]>(
    []
  );
  const [generating, setGenerating] = useState(false);
  const [autoDrafting, setAutoDrafting] = useState(false);
  const [batchTriggerCount, setBatchTriggerCount] = useState(0);
  const [transcribingAudio, setTranscribingAudio] = useState(false);
  const [studioError, setStudioError] = useState<string | null>(null);
  const [capabilities, setCapabilities] = useState<StudioCapabilities>({
    gemini: true,
    nvidia: false,
    youtubeV3: false,
  });

  // WordPress State
  const [wpCredentials, setWpCredentials] = useState<WordPressCredentials>({
    siteUrl: '',
    username: '',
    appPassword: '',
  });
  const [wpCategories, setWpCategories] = useState<WordPressCategory[]>([]);
  const [wpConnectedUser, setWpConnectedUser] = useState<string | null>(null);
  const [publishHistory, setPublishHistory] = useState<PublishRecord[]>([]);
  const [processedVideos, setProcessedVideos] = useState<ProcessedVideoMap>(
    () => {
      try {
        const raw = localStorage.getItem('bilaspur_processed_videos');
        return raw ? (JSON.parse(raw) as ProcessedVideoMap) : {};
      } catch {
        return {};
      }
    }
  );

  const fetchFeed = useCallback(
    async (query: string, options?: YouTubeFeedOptions) => {
      const nextSort = options?.sort ?? sortOrder;
      const nextTimeframe = options?.timeframe ?? timeframe;
      const nextChannel = options?.channelId ?? channelFilter;

      setFeedLoading(true);
      setFeedError(null);
      setActiveQuery(query);
      setSortOrder(nextSort);
      setTimeframe(nextTimeframe);
      setChannelFilter(nextChannel);

      try {
        const params = new URLSearchParams({
          query,
          sort: nextSort,
          timeframe: nextTimeframe,
        });
        if (nextChannel.trim()) {
          params.set('channelId', nextChannel.trim());
        }
        const resp = await fetch(`/api/youtube/feed?${params.toString()}`);
        const data = await resp.json();
        if (!resp.ok) {
          throw new Error(data.error || 'Failed to load YouTube feed');
        }
        setVideos(data.videos || []);
        setFeedSource(data.source || null);
      } catch (err) {
        setFeedError(
          err instanceof Error ? err.message : 'Unable to reach YouTube feed'
        );
      } finally {
        setFeedLoading(false);
      }
    },
    [sortOrder, timeframe, channelFilter]
  );

  useEffect(() => {
    fetch('/api/studio/capabilities')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setCapabilities(data);
      })
      .catch(() => {});

    fetchFeed('Bilaspur Chhattisgarh news today', {
      sort: 'date',
      timeframe: 'all',
      channelId: '',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleUploadAudio = async (file: File, languageHint: string) => {
    setTranscribingAudio(true);
    setStudioError(null);
    try {
      const mimeType = file.type || 'audio/mpeg';
      let resp: Response;

      if (file.size >= 8 * 1024 * 1024) {
        const params = new URLSearchParams({ mimeType, languageHint });
        resp = await fetch(
          `/api/gemini/transcribe-audio-file?${params.toString()}`,
          {
            method: 'POST',
            headers: { 'Content-Type': mimeType },
            body: file,
          }
        );
      } else {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        let binary = '';
        for (let i = 0; i < bytes.byteLength; i++) {
          binary += String.fromCharCode(bytes[i]);
        }
        const audioBase64 = btoa(binary);

        resp = await fetch('/api/gemini/transcribe-audio', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64,
            mimeType,
            languageHint,
          }),
        });
      }

      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Audio transcription failed');
      }
      setTranscriptText(data.transcript || '');
      setTranscriptSource('audio_upload');
    } catch (err) {
      setStudioError(
        err instanceof Error ? err.message : 'Could not transcribe audio file'
      );
    } finally {
      setTranscribingAudio(false);
    }
  };

  const handleGenerateArticle = async (options: {
    language: string;
    tone: string;
    category: string;
    wordCount: number;
    useSearchGrounding: boolean;
    writerEngine: WriterEngine;
    selectedStory?: ExtractedBulletinStory;
    preExtractedStories?: ExtractedBulletinStory[];
  }) => {
    setGenerating(true);
    setStudioError(null);
    try {
      const resp = await fetch('/api/gemini/convert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          videoUrl: selectedVideo?.url,
          videoId: selectedVideo?.videoId,
          title: selectedVideo?.title || 'Bilaspur News Dispatch',
          channelName: selectedVideo?.channelName,
          description: videoDescription,
          transcriptText,
          ...options,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Article generation failed');
      }
      const nextArticle = data.article as GeneratedArticle;
      if (
        (!nextArticle.extractedStories ||
          nextArticle.extractedStories.length === 0) &&
        options.preExtractedStories &&
        options.preExtractedStories.length > 0
      ) {
        nextArticle.extractedStories = options.preExtractedStories;
        nextArticle.isMultiNewsBulletin = true;
      }
      setArticle(nextArticle);
      setGroundingSources(data.groundingSources || []);
    } catch (err) {
      setStudioError(
        err instanceof Error ? err.message : 'Failed to generate article'
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleOneClickAutoDraft = async (
    targetVideo?: YouTubeVideo,
    urlOverride?: string
  ) => {
    setAutoDrafting(true);
    setStudioError(null);
    setFeedError(null);
    try {
      let chosenVideo = targetVideo || null;

      if (!chosenVideo && !urlOverride) {
        const params = new URLSearchParams({
          query: activeQuery,
          sort: sortOrder,
          timeframe,
        });
        if (channelFilter.trim()) {
          params.set('channelId', channelFilter.trim());
        }
        const feedResp = await fetch(`/api/youtube/feed?${params.toString()}`);
        const feedData = await feedResp.json();
        if (!feedResp.ok) {
          throw new Error(feedData.error || 'Failed to fetch YouTube news');
        }
        const fetchedVideos = (feedData.videos || []) as YouTubeVideo[];
        setVideos(fetchedVideos);
        setFeedSource(feedData.source || null);

        const unprocessed = fetchedVideos.filter(
          (v) => !processedVideos[v.videoId]
        );
        const focusedUnprocessed = unprocessed.find(
          (v) => !isMultiNewsBulletinTitle(v.title)
        );
        const focusedAny = fetchedVideos.find(
          (v) => !isMultiNewsBulletinTitle(v.title)
        );
        chosenVideo =
          focusedUnprocessed ||
          unprocessed[0] ||
          focusedAny ||
          fetchedVideos[0] ||
          null;

        if (!chosenVideo) {
          throw new Error(
            'No Bilaspur news videos found for the current filter.'
          );
        }
      }

      const lookupInput = urlOverride || chosenVideo!.url;
      setInspectingId(chosenVideo ? chosenVideo.videoId : 'direct');

      let inspectedVideo = chosenVideo;
      let desc = chosenVideo?.fullDescription || chosenVideo?.snippet || '';
      let extractedTranscript = '';
      let extractedSource:
        | 'youtube_captions'
        | 'audio_transcription'
        | 'metadata_only'
        | 'audio_upload'
        | 'manual' = 'metadata_only';

      try {
        const inspectResp = await fetch('/api/youtube/inspect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ urlOrId: lookupInput }),
        });
        const inspectData = await inspectResp.json();
        if (inspectResp.ok) {
          inspectedVideo = inspectData.video || chosenVideo;
          desc = inspectData.description || desc;
          extractedTranscript = inspectData.transcript || '';
          extractedSource = inspectData.transcriptSource || 'metadata_only';
        } else if (!chosenVideo) {
          throw new Error(inspectData.error || 'Could not inspect video URL');
        }
      } catch (inspectErr) {
        if (!chosenVideo) throw inspectErr;
      }

      setSelectedVideo(inspectedVideo);
      setVideoDescription(desc);
      setTranscriptText(extractedTranscript);
      setTranscriptSource(extractedSource);
      setArticle(null);
      setGroundingSources([]);
      setActiveTab('studio');
      setGenerating(true);

      const defaultEngine: WriterEngine = capabilities.nvidia
        ? 'nvidia-minimax-m3.1-flash'
        : 'gemini-4-hydrogen';

      const convertResp = await fetch('/api/gemini/convert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          videoUrl: inspectedVideo?.url,
          videoId: inspectedVideo?.videoId,
          title: inspectedVideo?.title || 'Bilaspur News Dispatch',
          channelName: inspectedVideo?.channelName,
          description: desc,
          transcriptText: extractedTranscript,
          language: 'Hindi',
          tone: 'Objective Regional Newsroom',
          category: 'बिलासपुर',
          wordCount: 450,
          useSearchGrounding: true,
          writerEngine: defaultEngine,
        }),
      });
      const convertData = await convertResp.json();
      if (!convertResp.ok) {
        throw new Error(convertData.error || 'Article generation failed');
      }
      setArticle(convertData.article);
      setGroundingSources(convertData.groundingSources || []);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Auto-draft pipeline failed';
      setStudioError(msg);
      if (activeTab === 'feed') setFeedError(msg);
    } finally {
      setInspectingId(null);
      setGenerating(false);
      setAutoDrafting(false);
    }
  };

  const navItems: Array<{
    id: StudioTab;
    label: string;
    shortLabel: string;
    icon: typeof Tv;
  }> = [
    { id: 'feed', label: 'YouTube Feed', shortLabel: 'Feed', icon: Tv },
    {
      id: 'studio',
      label: 'Article Studio',
      shortLabel: 'Studio',
      icon: FileText,
    },
    {
      id: 'wordpress',
      label: 'WordPress',
      shortLabel: 'WordPress',
      icon: Globe,
    },
    {
      id: 'github',
      label: 'Auto-Pilot',
      shortLabel: 'Auto-Pilot',
      icon: Clock,
    },
    {
      id: 'testlab',
      label: 'Live Test Lab',
      shortLabel: 'Test Lab',
      icon: FlaskConical,
    },
  ];

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#20242A] flex flex-col">
      {/* 3-Zone Top Header Bar matched to Local News Bilaspur */}
      <header className="bg-white border-t-[3px] border-t-[#B51F2B] border-b border-b-[#DDE1E7] px-6 h-14 flex items-center justify-between gap-8 sticky top-0 z-30">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('feed');
          }}
          className="text-base font-bold tracking-tight text-[#172B4D] whitespace-nowrap shrink-0 flex items-center gap-2"
        >
          <span className="inline-block w-2 h-5 bg-[#B51F2B] rounded-xs" />
          <span>लोकल न्यूज़ बिलासपुर · Newsroom</span>
        </a>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#697386]">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                activeTab === item.id
                  ? 'text-[#172B4D] font-semibold border-[#B51F2B]'
                  : 'border-transparent hover:text-[#172B4D]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={() => handleOneClickAutoDraft()}
            disabled={autoDrafting || generating}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#B51F2B] rounded-md hover:bg-[#961822] transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            {autoDrafting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Zap className="w-3.5 h-3.5" />
            )}
            <span>
              {autoDrafting
                ? 'Fetching & Drafting...'
                : '1-Click Fetch & Draft'}
            </span>
          </button>
        </div>
      </header>

      {/* Mobile Navigation Row */}
      <div className="md:hidden bg-white border-b border-[#DDE1E7] px-4 py-2 flex items-center gap-1 overflow-x-auto">
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveTab(item.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
              activeTab === item.id
                ? 'bg-[#172B4D] text-white'
                : 'text-[#697386] hover:bg-[#F6F7F9]'
            }`}
          >
            {item.shortLabel}
          </button>
        ))}
      </div>

      {/* Main Workspace Canvas */}
      <div className="flex-1 flex max-w-[1440px] w-full mx-auto">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex flex-col w-64 shrink-0 border-r border-[#DDE1E7] bg-white px-4 py-6 justify-between">
          <div className="space-y-6">
            <div>
              <p className="px-3 text-xs font-semibold text-[#697386] mb-2">
                Pipeline Stages
              </p>
              <nav className="space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveTab(item.id)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#F6F7F9] text-[#172B4D] border-l-[3px] border-l-[#B51F2B]'
                          : 'text-[#697386] hover:bg-[#F6F7F9] hover:text-[#172B4D]'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-[#B51F2B]' : 'text-[#697386]'
                        }`}
                      />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>

            <div className="pt-5 border-t border-[#DDE1E7] px-3 space-y-3">
              <p className="text-xs font-semibold text-[#697386]">
                Session Summary
              </p>
              <div className="space-y-2 text-xs text-[#697386] tabular-nums">
                <div className="flex items-center justify-between">
                  <span>Feed Videos</span>
                  <span className="font-mono font-medium text-[#172B4D]">
                    {videos.length}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Active Draft</span>
                  <span className="font-mono font-medium text-[#172B4D]">
                    {article ? 'Ready' : 'None'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Published Posts</span>
                  <span className="font-mono font-medium text-[#172B4D]">
                    {publishHistory.length}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="px-3 pt-4 border-t border-[#DDE1E7] text-xs text-[#697386] leading-relaxed">
            localnews.developerbilaspur.in · Bilaspur newsroom automation studio.
          </div>
        </aside>

        {/* Primary Viewport */}
        <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8">
          {activeTab === 'feed' && (
            <YouTubeFeedPanel
              videos={videos}
              loading={feedLoading}
              error={feedError}
              activeQuery={activeQuery}
              feedSource={feedSource}
              sortOrder={sortOrder}
              timeframe={timeframe}
              channelFilter={channelFilter}
              processedVideos={processedVideos}
              selectedVideoId={selectedVideo?.videoId}
              inspectingId={inspectingId}
              autoDrafting={autoDrafting}
              onFetchFeed={fetchFeed}
              onInspectUrl={(urlOrId) => handleOneClickAutoDraft(undefined, urlOrId)}
              onSelectVideo={(video) => handleOneClickAutoDraft(video)}
              onOneClickAutoDraft={() => handleOneClickAutoDraft()}
              onBatchTenArticles={() => {
                setBatchTriggerCount((c) => c + 1);
                setActiveTab('github');
              }}
            />
          )}

          {activeTab === 'studio' && (
            <ArticleStudioPanel
              selectedVideo={selectedVideo}
              videoDescription={videoDescription}
              transcriptText={transcriptText}
              transcriptSource={transcriptSource}
              article={article}
              groundingSources={groundingSources}
              capabilities={capabilities}
              generating={generating}
              transcribingAudio={transcribingAudio}
              error={studioError}
              onChangeTranscript={(val) => {
                setTranscriptText(val);
                setTranscriptSource('manual');
              }}
              onUploadAudio={handleUploadAudio}
              onGenerateArticle={handleGenerateArticle}
              onUpdateArticle={setArticle}
              onGoToFeed={() => setActiveTab('feed')}
              onGoToWordPress={() => setActiveTab('wordpress')}
            />
          )}

          {activeTab === 'wordpress' && (
            <WordPressPublisherPanel
              article={article}
              selectedVideo={selectedVideo}
              credentials={wpCredentials}
              categories={wpCategories}
              connectedUser={wpConnectedUser}
              publishHistory={publishHistory}
              onUpdateCredentials={setWpCredentials}
              onConnectionSuccess={(user, cats) => {
                setWpConnectedUser(user);
                setWpCategories(cats);
              }}
              onPublishSuccess={(rec) => {
                setPublishHistory((prev) => [rec, ...prev]);
                const vid = rec.videoId || selectedVideo?.videoId;
                if (vid) {
                  setProcessedVideos((prev) => {
                    const next: ProcessedVideoMap = {
                      ...prev,
                      [vid]: {
                        status:
                          rec.status === 'publish'
                            ? 'publish'
                            : rec.status === 'pending'
                            ? 'pending'
                            : 'draft',
                        postId: rec.id,
                        postLink: rec.link,
                        processedAt: new Date().toISOString(),
                      },
                    };
                    try {
                      localStorage.setItem(
                        'bilaspur_processed_videos',
                        JSON.stringify(next)
                      );
                    } catch {
                      // Ignore storage quota issues
                    }
                    return next;
                  });
                }
              }}
              onGoToStudio={() => setActiveTab('studio')}
            />
          )}

          {activeTab === 'github' && (
            <GitHubWorkflowPanel
              wpCredentials={wpCredentials}
              wpConnectedUser={wpConnectedUser}
              processedVideos={processedVideos}
              batchTriggerCount={batchTriggerCount}
              batchTriggerQuery={activeQuery}
              onWorkflowPublished={(records) => {
                setPublishHistory((prev) => [...records, ...prev]);
                setProcessedVideos((prev) => {
                  const next: ProcessedVideoMap = { ...prev };
                  for (const rec of records) {
                    if (rec.videoId) {
                      next[rec.videoId] = {
                        status:
                          rec.status === 'publish'
                            ? 'publish'
                            : rec.status === 'pending'
                            ? 'pending'
                            : 'draft',
                        postId: rec.id,
                        postLink: rec.link,
                        processedAt: new Date().toISOString(),
                      };
                    }
                  }
                  try {
                    localStorage.setItem(
                      'bilaspur_processed_videos',
                      JSON.stringify(next)
                    );
                  } catch {
                    // Ignore storage quota issues
                  }
                  return next;
                });
              }}
              onLoadResultIntoStudio={({ video, article: loadedArticle, groundingSources: sources }) => {
                setSelectedVideo(video);
                setVideoDescription(video.fullDescription || video.snippet || '');
                setTranscriptText(loadedArticle.cleanedTranscript || '');
                setTranscriptSource('metadata_only');
                setArticle(loadedArticle);
                setGroundingSources(sources);
                setStudioError(null);
                setActiveTab('studio');
              }}
              onGoToWordPress={() => setActiveTab('wordpress')}
            />
          )}

          {activeTab === 'testlab' && (
            <PipelineTestLabPanel
              capabilities={capabilities}
              wpCredentials={wpCredentials}
              wpConnectedUser={wpConnectedUser}
              defaultQuery={activeQuery}
              onLoadIntoStudio={({ video, transcript, article: loadedArticle }) => {
                setSelectedVideo(video);
                setVideoDescription(video.fullDescription || video.snippet || '');
                setTranscriptText(transcript || loadedArticle.cleanedTranscript || '');
                setTranscriptSource('audio_transcription');
                setArticle(loadedArticle);
                setGroundingSources([]);
                setStudioError(null);
                setActiveTab('studio');
              }}
              onGoToWordPress={() => setActiveTab('wordpress')}
              onPublished={(rec) => {
                setPublishHistory((prev) => [rec, ...prev]);
                if (rec.videoId) {
                  setProcessedVideos((prev) => {
                    const next: ProcessedVideoMap = {
                      ...prev,
                      [rec.videoId!]: {
                        status:
                          rec.status === 'publish'
                            ? 'publish'
                            : rec.status === 'pending'
                              ? 'pending'
                              : 'draft',
                        postId: rec.id,
                        postLink: rec.link,
                        processedAt: new Date().toISOString(),
                      },
                    };
                    try {
                      localStorage.setItem(
                        'bilaspur_processed_videos',
                        JSON.stringify(next)
                      );
                    } catch {
                      // Ignore storage quota issues
                    }
                    return next;
                  });
                }
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}
