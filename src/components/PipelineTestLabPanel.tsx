import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Loader2,
  Play,
  RotateCcw,
  SkipForward,
  Terminal,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import type {
  GeneratedArticle,
  PipelineTestJob,
  PipelineTestStep,
  PublishRecord,
  StudioCapabilities,
  WordPressCredentials,
  YouTubeVideo,
} from '../types';
import { SafeArticlePreview } from '../utils/safeArticleParser';

interface PipelineTestLabPanelProps {
  capabilities: StudioCapabilities;
  wpCredentials: WordPressCredentials;
  wpConnectedUser: string | null;
  defaultQuery: string;
  onLoadIntoStudio: (payload: {
    video: YouTubeVideo;
    transcript: string;
    article: GeneratedArticle;
  }) => void;
  onGoToWordPress: () => void;
  onPublished: (record: PublishRecord) => void;
}

function formatSeconds(ms?: number): string {
  if (typeof ms !== 'number' || Number.isNaN(ms)) return '—';
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

async function fetchJsonSafe<T = Record<string, unknown>>(
  url: string,
  init?: RequestInit
): Promise<{ ok: boolean; status: number; data: T }> {
  const attempt = async () => {
    const resp = await fetch(url, init);
    const text = await resp.text();
    const trimmed = text.trim();
    const looksLikeHtml =
      trimmed.startsWith('<!doctype') ||
      trimmed.startsWith('<!DOCTYPE') ||
      trimmed.startsWith('<html');
    return { resp, trimmed, looksLikeHtml };
  };

  let res = await attempt();
  // If preview container just woke from idle or returned a transient HTML gateway page, retry once
  if (res.looksLikeHtml) {
    await new Promise((r) => setTimeout(r, 900));
    res = await attempt();
  }

  if (res.looksLikeHtml) {
    throw new Error(
      `Preview session returned an HTML page (HTTP ${res.resp.status}) instead of API JSON. Refresh this browser tab (Ctrl+R) and click Start again.`
    );
  }

  let parsed: T;
  try {
    parsed = (res.trimmed ? JSON.parse(res.trimmed) : {}) as T;
  } catch {
    throw new Error(
      `Unexpected server response (HTTP ${res.resp.status}): ${res.trimmed.slice(0, 120) || 'empty response'}`
    );
  }

  return { ok: res.resp.ok, status: res.resp.status, data: parsed };
}

export function PipelineTestLabPanel({
  capabilities,
  wpCredentials,
  wpConnectedUser,
  defaultQuery,
  onLoadIntoStudio,
  onGoToWordPress,
  onPublished,
}: PipelineTestLabPanelProps) {
  const [query, setQuery] = useState(
    defaultQuery || 'Bilaspur Chhattisgarh news today'
  );
  const [customVideoUrl, setCustomVideoUrl] = useState('');
  const [transcribeModel, setTranscribeModel] = useState<
    'gemini-3.5-flash-lite' | 'gemini-3.1-flash-lite' | 'gemini-4-hydrogen'
  >('gemini-3.5-flash-lite');
  const [skipCaptions, setSkipCaptions] = useState(true);
  const [publishToWordPress, setPublishToWordPress] = useState(false);
  const [wpStatus, setWpStatus] = useState<'draft' | 'publish'>('draft');

  const [job, setJob] = useState<PipelineTestJob | null>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [copiedTranscript, setCopiedTranscript] = useState(false);
  const [expandedLogs, setExpandedLogs] = useState<Record<string, boolean>>({});
  const [showArticlePreview, setShowArticlePreview] = useState(true);
  const [uploadedAudio, setUploadedAudio] = useState<{
    audioToken: string;
    fileName: string;
    sizeBytes: number;
  } | null>(null);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [loadingSampleAudio, setLoadingSampleAudio] = useState(false);

  const reportedPublishIdRef = useRef<number | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);

  const wpReady = Boolean(
    wpCredentials.siteUrl.trim() &&
      wpCredentials.username.trim() &&
      wpCredentials.appPassword.trim()
  );

  // Live stopwatch while test job is running
  useEffect(() => {
    if (!job) {
      setElapsedMs(0);
      return;
    }
    if (job.status !== 'running') {
      if (typeof job.totalDurationMs === 'number') {
        setElapsedMs(job.totalDurationMs);
      }
      return;
    }
    const startTs = Date.parse(job.startedAt);
    const tick = () => {
      setElapsedMs(Math.max(0, Date.now() - startTs));
    };
    tick();
    const timer = window.setInterval(tick, 120);
    return () => window.clearInterval(timer);
  }, [job?.jobId, job?.status, job?.startedAt, job?.totalDurationMs]);

  // Poll job status every 850ms while running
  useEffect(() => {
    if (!job?.jobId || job.status !== 'running') return;
    let cancelled = false;

    const poll = async () => {
      try {
        const resp = await fetch(
          `/api/test-pipeline/jobs/${encodeURIComponent(job.jobId)}`
        );
        if (!resp.ok || cancelled) return;
        const latest = (await resp.json()) as PipelineTestJob;
        if (cancelled) return;
        setJob(latest);

        if (
          latest.publishedPost &&
          latest.publishedPost.id !== reportedPublishIdRef.current
        ) {
          reportedPublishIdRef.current = latest.publishedPost.id;
          onPublished({
            id: latest.publishedPost.id,
            title:
              latest.article?.headline ||
              latest.selectedVideo?.title ||
              'Published News Article',
            link: latest.publishedPost.link,
            status: latest.publishedPost.status,
            publishedAt: new Date().toISOString(),
            siteUrl: wpCredentials.siteUrl,
            videoId: latest.selectedVideo?.videoId,
            featuredMediaId: latest.publishedPost.featuredMediaId,
          });
        }
      } catch {
        // Keep polling on transient network blip
      }
    };

    const interval = window.setInterval(() => {
      void poll();
    }, 850);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [job?.jobId, job?.status, onPublished, wpCredentials.siteUrl]);

  const handleUploadLocalClip = async (file: File) => {
    setUploadingAudio(true);
    setStartError(null);
    try {
      const { ok, data } = await fetchJsonSafe<{
        audioToken: string;
        fileName: string;
        sizeBytes: number;
        error?: string;
      }>('/api/test-pipeline/upload-audio', {
        method: 'POST',
        headers: {
          'Content-Type': file.type || 'application/octet-stream',
          'x-file-name': file.name,
        },
        body: file,
      });
      if (!ok) {
        throw new Error(data.error || 'Audio upload failed.');
      }
      setUploadedAudio(data);
    } catch (err) {
      setStartError(
        err instanceof Error ? err.message : 'Could not upload audio clip.'
      );
    } finally {
      setUploadingAudio(false);
      if (audioInputRef.current) audioInputRef.current.value = '';
    }
  };

  const handleLoadSampleHindiAudio = async (autoStartAfter = false) => {
    setLoadingSampleAudio(true);
    setStartError(null);
    try {
      const { ok, data } = await fetchJsonSafe<{
        audioToken: string;
        fileName: string;
        sizeBytes: number;
        error?: string;
      }>('/api/test-pipeline/sample-hindi-audio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          headline: job?.selectedVideo?.title || undefined,
        }),
      });
      if (!ok) {
        throw new Error(data.error || 'Could not load Hindi sample audio.');
      }
      setUploadedAudio(data);
      if (autoStartAfter) {
        await handleStartTest(data.audioToken);
      }
    } catch (err) {
      setStartError(
        err instanceof Error
          ? err.message
          : 'Failed to prepare Hindi benchmark audio.'
      );
    } finally {
      setLoadingSampleAudio(false);
    }
  };

  const handleStartTest = async (overrideAudioToken?: string) => {
    setStarting(true);
    setStartError(null);
    reportedPublishIdRef.current = null;
    try {
      const { ok, data } = await fetchJsonSafe<
        PipelineTestJob & { error?: string }
      >('/api/test-pipeline/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: query.trim() || 'Bilaspur Chhattisgarh news today',
          customVideoUrl: customVideoUrl.trim() || undefined,
          uploadedAudioToken:
            overrideAudioToken ?? uploadedAudio?.audioToken ?? undefined,
          transcribeModel,
          skipCaptions,
          publishToWordPress: publishToWordPress && wpReady,
          wpStatus,
          wpCredentials: publishToWordPress && wpReady ? wpCredentials : undefined,
        }),
      });
      if (!ok) {
        throw new Error(data.error || 'Could not start pipeline test.');
      }
      setJob(data);
      setExpandedLogs({});
    } catch (err) {
      setStartError(
        err instanceof Error ? err.message : 'Failed to start live pipeline test'
      );
    } finally {
      setStarting(false);
    }
  };

  const handleCopyTranscript = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTranscript(true);
      window.setTimeout(() => setCopiedTranscript(false), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const toggleLogs = (stepId: string) => {
    setExpandedLogs((prev) => ({ ...prev, [stepId]: !prev[stepId] }));
  };

  const completedStepsCount = useMemo(() => {
    if (!job) return 0;
    return job.steps.filter(
      (s) => s.status === 'done' || s.status === 'skipped'
    ).length;
  }, [job]);

  const phaseTimings = useMemo(() => {
    if (!job) return [];
    const byId = new Map(job.steps.map((s) => [s.id, s]));
    const items = [
      { label: 'Fetch 24h', step: byId.get('fetch_videos') },
      { label: 'Captions', step: byId.get('audio_download') },
      { label: 'Gemini Prep', step: byId.get('whisper_load') },
      { label: 'Gemini STT', step: byId.get('whisper_transcribe') },
      { label: 'NVIDIA Write', step: byId.get('article_write') },
      { label: 'Real Photo', step: byId.get('nvidia_image_gen') },
      { label: 'Banner Edit', step: byId.get('banner_edit') },
    ];
    return items.map((item) => ({
      label: item.label,
      status: item.step?.status || 'pending',
      durationMs: item.step?.durationMs,
    }));
  }, [job]);

  const isRunning = job?.status === 'running' || starting;

  return (
    <div className="space-y-6">
      {/* Header + Primary One-Click Start Controls */}
      <section className="bg-white border border-[#DDE1E7] rounded-md overflow-hidden">
        <div className="px-6 py-5 border-b border-[#DDE1E7] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <span className="inline-block w-1.5 h-5 bg-[#B51F2B] rounded-xs" />
              <h1 className="text-xl font-bold text-[#172B4D] tracking-tight">
                Live Pipeline Test Lab · Gemini Transcribe + NVIDIA
              </h1>
            </div>
            <p className="text-sm text-[#697386]">
              Press Start once to inspect every micro-step live — 24h YouTube
              fetch, direct Gemini YouTube Video+Audio Hindi transcription (zero
              cookies or proxies), NVIDIA Hindi + English-keyword SEO article
              drafting, real documentary photo sourcing (Wikimedia Commons /
              broadcast frame), and Sharp 1200×675 website banner compositing.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {job && !isRunning && (
              <button
                type="button"
                onClick={() => {
                  setJob(null);
                  setStartError(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-[#172B4D] bg-[#F6F7F9] border border-[#DDE1E7] rounded-md hover:bg-[#ECEFF3] transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleStartTest()}
              disabled={isRunning || !capabilities.nvidia || !capabilities.gemini}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#B51F2B] rounded-md hover:bg-[#961822] transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              {isRunning ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Play className="w-4 h-4 fill-current" />
              )}
              <span>
                {starting
                  ? 'Starting Pipeline...'
                  : job?.status === 'running'
                    ? 'Pipeline Running...'
                    : 'Start Live Pipeline Test'}
              </span>
            </button>
          </div>
        </div>

        {/* Engine Readiness Bar */}
        <div className="px-6 py-3 bg-[#F6F7F9] border-b border-[#DDE1E7] flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
          <div className="flex items-center gap-2">
            <span
              className={`w-2 h-2 rounded-full ${
                capabilities.geminiTranscribe || capabilities.gemini
                  ? 'bg-[#15803D]'
                  : 'bg-[#B51F2B]'
              }`}
            />
            <span className="font-semibold text-[#172B4D]">Gemini STT API:</span>
            <span className="text-[#697386]">
              {capabilities.geminiTranscribe || capabilities.gemini
                ? 'Connected (YouTube URL · Up to 8h/day Free)'
                : 'GEMINI_API_KEY missing'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`w-2 h-2 rounded-full ${
                capabilities.nvidia ? 'bg-[#15803D]' : 'bg-[#B51F2B]'
              }`}
            />
            <span className="font-semibold text-[#172B4D]">NVIDIA NIM API:</span>
            <span className="text-[#697386]">
              {capabilities.nvidia
                ? 'Connected (Article Writing & Editorial Analysis)'
                : 'NVIDIA_API_KEY missing'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`w-2 h-2 rounded-full ${
                capabilities.youtubeV3 ? 'bg-[#15803D]' : 'bg-[#D97706]'
              }`}
            />
            <span className="font-semibold text-[#172B4D]">YouTube 24h Feed:</span>
            <span className="text-[#697386]">
              {capabilities.youtubeV3 ? 'Data API v3' : 'Public Today Filter'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`w-2 h-2 rounded-full ${
                wpReady ? 'bg-[#15803D]' : 'bg-[#94A3B8]'
              }`}
            />
            <span className="font-semibold text-[#172B4D]">WordPress:</span>
            <span className="text-[#697386]">
              {wpReady
                ? wpConnectedUser
                  ? `Connected (${wpConnectedUser})`
                  : wpCredentials.siteUrl
                : 'Dry-run verification mode'}
            </span>
          </div>
        </div>

        {/* Compact Test Configuration Grid */}
        <div className="p-6 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#172B4D] mb-1.5">
              Today’s YouTube Query (Last 24h)
            </label>
            <input
              type="text"
              value={query}
              disabled={isRunning}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Bilaspur Chhattisgarh news today"
              className="w-full px-3 py-2 text-sm border border-[#DDE1E7] rounded-md bg-white text-[#20242A] focus:outline-none focus:border-[#172B4D] disabled:bg-[#F6F7F9]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#172B4D] mb-1.5">
              Custom YouTube URL (Optional)
            </label>
            <input
              type="text"
              value={customVideoUrl}
              disabled={isRunning}
              onChange={(e) => setCustomVideoUrl(e.target.value)}
              placeholder="Leave blank to auto-pick today’s top video"
              className="w-full px-3 py-2 text-sm border border-[#DDE1E7] rounded-md bg-white text-[#20242A] focus:outline-none focus:border-[#172B4D] disabled:bg-[#F6F7F9]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#172B4D] mb-1.5">
              Gemini Transcribe Model
            </label>
            <select
              value={transcribeModel}
              disabled={isRunning}
              onChange={(e) =>
                setTranscribeModel(
                  e.target.value as
                    | 'gemini-3.5-flash-lite'
                    | 'gemini-3.1-flash-lite'
                    | 'gemini-4-hydrogen'
                )
              }
              className="w-full px-2.5 py-2 text-sm border border-[#DDE1E7] rounded-md bg-white text-[#20242A] focus:outline-none focus:border-[#172B4D] disabled:bg-[#F6F7F9]"
            >
              <option value="gemini-3.5-flash-lite">
                gemini-3.5-flash-lite (Recommended · Fast &amp; Reliable)
              </option>
              <option value="gemini-3.1-flash-lite">
                gemini-3.1-flash-lite (Flash Lite Fallback)
              </option>
              <option value="gemini-4-hydrogen">
                gemini-4-hydrogen (Balanced Fallback)
              </option>
            </select>
          </div>

          <div className="flex flex-col justify-center gap-2.5 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-[#20242A] cursor-pointer">
              <input
                type="checkbox"
                checked={skipCaptions}
                disabled={isRunning}
                onChange={(e) => setSkipCaptions(e.target.checked)}
                className="rounded border-[#DDE1E7] accent-[#B51F2B]"
              />
              <span className="font-medium">
                Skip YT Captions (Always run Gemini Video AI)
              </span>
            </label>

            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-2 text-xs text-[#20242A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={publishToWordPress && wpReady}
                  disabled={isRunning || !wpReady}
                  onChange={(e) => setPublishToWordPress(e.target.checked)}
                  className="rounded border-[#DDE1E7] accent-[#172B4D]"
                />
                <span className={!wpReady ? 'text-[#697386]' : 'font-medium'}>
                  Also Publish to WP
                </span>
              </label>
              {publishToWordPress && wpReady && (
                <select
                  value={wpStatus}
                  disabled={isRunning}
                  onChange={(e) =>
                    setWpStatus(e.target.value as 'draft' | 'publish')
                  }
                  className="px-2 py-0.5 text-xs border border-[#DDE1E7] rounded bg-white text-[#172B4D]"
                >
                  <option value="draft">Draft</option>
                  <option value="publish">Publish</option>
                </select>
              )}
              {!wpReady && (
                <button
                  type="button"
                  onClick={onGoToWordPress}
                  className="text-xs text-[#B51F2B] hover:underline font-medium"
                >
                  Connect WP
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Optional Local Audio/Video Override */}
        <div className="px-6 pb-5 pt-1 border-t border-[#ECEFF3] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 pt-3">
            <input
              ref={audioInputRef}
              type="file"
              accept="audio/*,video/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleUploadLocalClip(f);
              }}
            />
            <button
              type="button"
              disabled={isRunning || uploadingAudio}
              onClick={() => audioInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#172B4D] bg-[#F6F7F9] border border-[#DDE1E7] rounded hover:bg-[#ECEFF3] disabled:opacity-60"
            >
              {uploadingAudio ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5 text-[#B51F2B]" />
              )}
              <span>
                {uploadingAudio ? 'Uploading Clip...' : 'Upload Local Audio/Video'}
              </span>
            </button>

            <button
              type="button"
              disabled={isRunning || loadingSampleAudio}
              onClick={() => void handleLoadSampleHindiAudio(false)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#172B4D] bg-white border border-[#DDE1E7] rounded hover:bg-[#F6F7F9] disabled:opacity-60"
            >
              {loadingSampleAudio ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Volume2 className="w-3.5 h-3.5 text-[#172B4D]" />
              )}
              <span>
                {loadingSampleAudio
                  ? 'Preparing Hindi Audio...'
                  : 'Use Sample Hindi Audio (Gemini Audio Test)'}
              </span>
            </button>

            {uploadedAudio && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs bg-[#ECFDF5] border border-[#A7F3D0] text-[#15803D] rounded font-medium">
                <span>
                  {uploadedAudio.fileName} (
                  {(uploadedAudio.sizeBytes / (1024 * 1024)).toFixed(2)} MB)
                </span>
                <button
                  type="button"
                  onClick={() => setUploadedAudio(null)}
                  disabled={isRunning}
                  className="hover:text-[#991B1B]"
                  title="Remove attached clip"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            )}
          </div>

          <span className="text-[11px] text-[#697386] pt-3">
            Direct YouTube URLs require zero cookies, proxies, or yt-dlp.
          </span>
        </div>

        {startError && (
          <div className="mx-6 mb-5 p-3.5 bg-[#FEF2F2] border border-[#FECACA] rounded-md flex items-start gap-2.5 text-sm text-[#991B1B]">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{startError}</span>
          </div>
        )}
      </section>

      {/* Live Stopwatch & Benchmark Summary Bar */}
      {job && (
        <section className="bg-white border border-[#DDE1E7] rounded-md p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              {job.status === 'running' ? (
                <div className="w-9 h-9 rounded-md bg-[#FEF2F2] border border-[#FECACA] flex items-center justify-center">
                  <Loader2 className="w-5 h-5 text-[#B51F2B] animate-spin" />
                </div>
              ) : job.status === 'completed' ? (
                <div className="w-9 h-9 rounded-md bg-[#ECFDF5] border border-[#A7F3D0] flex items-center justify-center">
                  <CheckCircle2 className="w-5 h-5 text-[#15803D]" />
                </div>
              ) : (
                <div className="w-9 h-9 rounded-md bg-[#FEF2F2] border border-[#FECACA] flex items-center justify-center">
                  <AlertCircle className="w-5 h-5 text-[#B51F2B]" />
                </div>
              )}
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-bold text-[#172B4D]">
                    {job.status === 'running'
                      ? 'Pipeline Running Live…'
                      : job.status === 'completed'
                        ? 'All 12 Pipeline Micro-Steps Completed'
                        : 'Pipeline Stopped With Error'}
                  </h2>
                  <span className="text-xs font-mono text-[#697386] tabular-nums">
                    ({completedStepsCount}/{job.steps.length} steps)
                  </span>
                </div>
                <p className="text-xs text-[#697386]">
                  Transcribe:{' '}
                  <strong className="text-[#172B4D]">
                    {job.config.transcribeModel}
                  </strong>{' '}
                  · Writer &amp; Image:{' '}
                  <strong className="text-[#172B4D]">NVIDIA NIM</strong>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="px-4 py-2 bg-[#172B4D] text-white rounded-md flex items-center gap-2 tabular-nums">
                <Clock className="w-4 h-4 text-[#FCA5A5]" />
                <span className="text-xs uppercase tracking-wider text-slate-300">
                  Total Time
                </span>
                <span className="font-mono text-base font-bold">
                  {(elapsedMs / 1000).toFixed(1)}s
                </span>
              </div>

              {job.status === 'completed' && job.selectedVideo && job.article && (
                <button
                  type="button"
                  onClick={() =>
                    onLoadIntoStudio({
                      video: job.selectedVideo!,
                      transcript: job.transcript || '',
                      article: job.article!,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#B51F2B] rounded-md hover:bg-[#961822] transition-colors"
                >
                  <span>Open in Article Studio</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Per-Phase Timing Breakdown */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 pt-2 border-t border-[#ECEFF3] tabular-nums">
            {phaseTimings.map((item) => (
              <div
                key={item.label}
                className={`px-3 py-2 rounded border text-xs ${
                  item.status === 'running'
                    ? 'bg-[#FEF2F2] border-[#FCA5A5]'
                    : item.status === 'done'
                      ? 'bg-[#F6F7F9] border-[#DDE1E7]'
                      : item.status === 'error'
                        ? 'bg-[#FEF2F2] border-[#F87171]'
                        : 'bg-white border-[#ECEFF3] opacity-70'
                }`}
              >
                <div className="text-[11px] font-medium text-[#697386] truncate">
                  {item.label}
                </div>
                <div className="font-mono font-bold text-[#172B4D] mt-0.5">
                  {item.status === 'running'
                    ? 'Running…'
                    : item.status === 'skipped'
                      ? 'Skipped'
                      : formatSeconds(item.durationMs)}
                </div>
              </div>
            ))}
          </div>

          {job.error && (
            <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded text-xs text-[#991B1B] font-medium">
              Error: {job.error}
            </div>
          )}
        </section>
      )}

      {/* 12-Step Live Trace Timeline */}
      {job ? (
        <section className="space-y-3">
          {job.steps.map((step) => (
            <StepTraceCard
              key={step.id}
              step={step}
              job={job}
              logsOpen={
                expandedLogs[step.id] ??
                (step.status === 'running' || step.status === 'error')
              }
              onToggleLogs={() => toggleLogs(step.id)}
              copiedTranscript={copiedTranscript}
              onCopyTranscript={handleCopyTranscript}
              showArticlePreview={showArticlePreview}
              onToggleArticlePreview={() => setShowArticlePreview((v) => !v)}
            />
          ))}
        </section>
      ) : (
        <section className="bg-white border border-[#DDE1E7] rounded-md p-8 text-center space-y-3">
          <div className="w-11 h-11 mx-auto rounded-md bg-[#F6F7F9] border border-[#DDE1E7] flex items-center justify-center text-[#172B4D]">
            <Terminal className="w-5 h-5" />
          </div>
          <h2 className="text-base font-bold text-[#172B4D]">
            Ready to Benchmark Gemini Transcribe + NVIDIA End-to-End
          </h2>
          <p className="text-sm text-[#697386] max-w-xl mx-auto">
            Click <strong>Start Live Pipeline Test</strong> above to watch all 12
            micro-steps run live with exact millisecond timings, direct Gemini
            YouTube Hindi speech &amp; ticker transcription, NVIDIA article
            drafting, and Before vs After image editing comparison.
          </p>
        </section>
      )}
    </div>
  );
}

interface StepTraceCardProps {
  step: PipelineTestStep;
  job: PipelineTestJob;
  logsOpen: boolean;
  onToggleLogs: () => void;
  copiedTranscript: boolean;
  onCopyTranscript: (text: string) => void;
  showArticlePreview: boolean;
  onToggleArticlePreview: () => void;
}

function StepTraceCard({
  step,
  job,
  logsOpen,
  onToggleLogs,
  copiedTranscript,
  onCopyTranscript,
  showArticlePreview,
  onToggleArticlePreview,
}: StepTraceCardProps) {
  const data = step.data || {};

  const statusBorder =
    step.status === 'running'
      ? 'border-[#B51F2B] ring-1 ring-[#B51F2B]/15'
      : step.status === 'done'
        ? 'border-[#DDE1E7]'
        : step.status === 'error'
          ? 'border-[#DC2626]'
          : 'border-[#E6E9EE] opacity-80';

  const statusIcon =
    step.status === 'running' ? (
      <Loader2 className="w-4 h-4 text-[#B51F2B] animate-spin shrink-0" />
    ) : step.status === 'done' ? (
      <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
    ) : step.status === 'skipped' ? (
      <SkipForward className="w-4 h-4 text-[#697386] shrink-0" />
    ) : step.status === 'error' ? (
      <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0" />
    ) : (
      <span className="w-4 h-4 rounded-full border-2 border-[#CBD5E1] inline-block shrink-0" />
    );

  const sampleVideos = Array.isArray(data.sampleVideos)
    ? (data.sampleVideos as Array<{
        videoId: string;
        title: string;
        channelName: string;
        publishedText: string;
        duration?: string;
        isBulletin?: boolean;
      }>)
    : [];

  const transcriptText =
    typeof data.transcript === 'string' ? data.transcript : '';

  return (
    <div className={`bg-white border rounded-md overflow-hidden transition-colors ${statusBorder}`}>
      {/* Step Header Row */}
      <div className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          {statusIcon}
          <span className="font-mono text-xs font-bold text-[#697386] tabular-nums shrink-0">
            {String(step.order).padStart(2, '0')}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-[#172B4D]">{step.title}</h3>
              <span className="text-[11px] font-medium text-[#697386] bg-[#F6F7F9] border border-[#DDE1E7] px-2 py-0.5 rounded">
                {step.engine}
              </span>
            </div>
            <p className="text-xs text-[#4B5563] mt-0.5 break-words">
              {step.detail}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
          <span className="font-mono text-xs font-semibold text-[#172B4D] tabular-nums">
            {step.status === 'running'
              ? 'Running…'
              : step.status === 'pending'
                ? 'Waiting'
                : formatSeconds(step.durationMs)}
          </span>
          {step.logs.length > 0 && (
            <button
              type="button"
              onClick={onToggleLogs}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#697386] hover:text-[#172B4D] bg-[#F6F7F9] border border-[#DDE1E7] rounded"
            >
              <span>Logs ({step.logs.length})</span>
              {logsOpen ? (
                <ChevronUp className="w-3 h-3" />
              ) : (
                <ChevronDown className="w-3 h-3" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Expandable Live Timestamped Step Logs */}
      {logsOpen && step.logs.length > 0 && (
        <div className="px-5 py-3 bg-[#0F172A] text-slate-200 font-mono text-[11px] leading-relaxed space-y-1 max-h-48 overflow-y-auto border-t border-[#1E293B]">
          {step.logs.map((line, i) => (
            <div key={i} className="break-words">
              {line}
            </div>
          ))}
        </div>
      )}

      {/* Step 01: Fetched Today's 24h Video List */}
      {step.id === 'fetch_videos' && sampleVideos.length > 0 && (
        <div className="px-5 py-3.5 bg-[#F8FAFC] border-t border-[#ECEFF3] space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#697386]">
            Sample Videos Fetched (Last 24 Hours · Showing {sampleVideos.length} of{' '}
            {String(data.totalFetched ?? sampleVideos.length)})
          </div>
          <div className="divide-y divide-[#E6E9EE] border border-[#DDE1E7] rounded bg-white">
            {sampleVideos.map((v) => (
              <div
                key={v.videoId}
                className="px-3 py-2 flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-medium text-[#172B4D] truncate">
                    {v.title}
                  </div>
                  <div className="text-[11px] text-[#697386]">
                    {v.channelName} · {v.publishedText}
                    {v.duration ? ` · ${v.duration}` : ''}
                  </div>
                </div>
                {v.isBulletin && (
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#FEF3C7] text-[#92400E] shrink-0">
                    Bulletin
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Step 02: Selected Video Card */}
      {step.id === 'filter_select' && step.status === 'done' && job.selectedVideo && (
        <div className="px-5 py-3.5 bg-[#F8FAFC] border-t border-[#ECEFF3] flex flex-col sm:flex-row gap-4 items-start">
          <img
            src={job.selectedVideo.thumbnail}
            alt={job.selectedVideo.title}
            className="w-40 aspect-video object-cover rounded border border-[#DDE1E7] shrink-0 bg-slate-900"
          />
          <div className="min-w-0 space-y-1.5 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-[#172B4D]">
                {job.selectedVideo.channelName}
              </span>
              <span className="text-[#697386]">· {job.selectedVideo.publishedText}</span>
              {typeof job.selectedVideo.editorialScore === 'number' && (
                <span className="font-mono font-semibold text-[#15803D] bg-[#ECFDF5] border border-[#A7F3D0] px-1.5 py-0.5 rounded">
                  Editorial Score: {job.selectedVideo.editorialScore}/100
                </span>
              )}
              {typeof data.nvidiaModel === 'string' && (
                <span className="font-mono text-[11px] text-[#697386]">
                  Model: {data.nvidiaModel}
                </span>
              )}
            </div>
            <div className="text-sm font-bold text-[#172B4D]">
              {job.selectedVideo.title}
            </div>
            {typeof data.reason === 'string' && data.reason && (
              <p className="text-xs text-[#4B5563]">
                <strong className="text-[#172B4D]">Selection Reason:</strong>{' '}
                {data.reason}
              </p>
            )}
            <a
              href={job.selectedVideo.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#B51F2B] hover:underline"
            >
              <span>Watch on YouTube</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      )}

      {/* Step 03: Built-in YouTube Captions Check */}
      {step.id === 'audio_download' && step.status === 'done' && (
        <div className="px-5 py-3 bg-[#F8FAFC] border-t border-[#ECEFF3] flex flex-wrap gap-6 text-xs tabular-nums">
          <div>
            <span className="text-[#697386]">Caption Track: </span>
            <strong className="text-[#172B4D] font-mono uppercase">
              {String(data.captionsLang ?? 'hi')}
            </strong>
          </div>
          <div>
            <span className="text-[#697386]">Characters: </span>
            <strong className="text-[#172B4D] font-mono">
              {String(data.charCount ?? 0)}
            </strong>
          </div>
        </div>
      )}

      {/* Step 05: Gemini Transcribe Metrics + Full Verbatim Transcript */}
      {step.id === 'whisper_transcribe' &&
        step.status === 'done' &&
        transcriptText && (
          <div className="px-5 py-4 bg-[#F8FAFC] border-t border-[#ECEFF3] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
                {typeof data.modelUsed === 'string' && (
                  <span>
                    Model:{' '}
                    <strong className="font-mono text-[#172B4D]">
                      {data.modelUsed}
                    </strong>
                  </span>
                )}
                <span>
                  Words:{' '}
                  <strong className="font-mono text-[#172B4D]">
                    {String(data.wordCount ?? 0)}
                  </strong>
                </span>
                <span>
                  Chars:{' '}
                  <strong className="font-mono text-[#172B4D]">
                    {String(data.charCount ?? transcriptText.length)}
                  </strong>
                </span>
              </div>

              <button
                type="button"
                onClick={() => onCopyTranscript(transcriptText)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[#172B4D] bg-white border border-[#DDE1E7] rounded hover:bg-[#F6F7F9]"
              >
                {copiedTranscript ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#15803D]" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Transcript</span>
                  </>
                )}
              </button>
            </div>

            <div className="bg-white border border-[#DDE1E7] rounded p-3.5 text-sm leading-7 text-[#20242A] max-h-60 overflow-y-auto whitespace-pre-wrap">
              {transcriptText}
            </div>
          </div>
        )}

      {/* Step 06: Story Analysis */}
      {step.id === 'story_analysis' && step.status === 'done' && (
        <div className="px-5 py-3.5 bg-[#F8FAFC] border-t border-[#ECEFF3] space-y-2 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            {typeof data.nvidiaModel === 'string' && (
              <span>
                NVIDIA Model:{' '}
                <strong className="font-mono text-[#172B4D]">
                  {data.nvidiaModel}
                </strong>
              </span>
            )}
            <span>
              Beat:{' '}
              <strong className="text-[#B51F2B]">
                {String(data.bestCategory || 'बिलासपुर')}
              </strong>
            </span>
            {data.editorialScore !== undefined && (
              <span>
                Score:{' '}
                <strong className="font-mono text-[#15803D]">
                  {String(data.editorialScore)}/100
                </strong>
              </span>
            )}
          </div>
          {typeof data.bestAngle === 'string' && data.bestAngle && (
            <p className="text-sm text-[#172B4D] bg-white border border-[#DDE1E7] rounded px-3 py-2">
              <strong>Lead News Angle:</strong> {data.bestAngle}
            </p>
          )}
          {Array.isArray(data.keyEntities) && data.keyEntities.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[#697386]">Entities:</span>
              {(data.keyEntities as string[]).map((ent, idx) => (
                <span
                  key={idx}
                  className="px-2 py-0.5 bg-white border border-[#DDE1E7] rounded text-[#172B4D]"
                >
                  {ent}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Step 07: NVIDIA Article Writing + Rank Math SEO Scorecard */}
      {step.id === 'article_write' && step.status === 'done' && job.article && (
        <div className="px-5 py-4 bg-[#F8FAFC] border-t border-[#ECEFF3] space-y-3">
          <div className="bg-white border border-[#DDE1E7] rounded p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 bg-[#B51F2B] text-white font-semibold rounded">
                  {job.article.suggestedCategory}
                </span>
                {typeof data.nvidiaModel === 'string' && (
                  <span className="font-mono text-[#697386]">
                    NVIDIA: {data.nvidiaModel}
                  </span>
                )}
              </div>
              <span className="font-mono font-bold text-[#15803D] bg-[#ECFDF5] border border-[#A7F3D0] px-2 py-0.5 rounded tabular-nums">
                Rank Math SEO: {job.article.seoScore ?? 0}/100
              </span>
            </div>
            <h4 className="text-base font-bold text-[#172B4D] leading-snug">
              {job.article.headline}
            </h4>
            <p className="text-xs text-[#4B5563] leading-relaxed">
              {job.article.excerpt}
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-2 border-t border-[#ECEFF3] text-xs">
              <div>
                <span className="text-[#697386]">Focus Keyword: </span>
                <strong className="text-[#172B4D]">
                  {job.article.focusKeyword}
                </strong>
              </div>
              <div>
                <span className="text-[#697386]">URL Slug: </span>
                <code className="font-mono text-[#172B4D]">
                  /{job.article.slug}
                </code>
              </div>
              <div>
                <span className="text-[#697386]">SEO Title: </span>
                <span className="text-[#20242A]">{job.article.seoTitle}</span>
              </div>
              <div>
                <span className="text-[#697386]">Meta Desc: </span>
                <span className="text-[#20242A]">
                  {job.article.metaDescription}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Step 08: Native .lnb-* Audit + Live Rendered Article Preview */}
      {step.id === 'html_seo_build' && step.status === 'done' && job.article && (
        <div className="px-5 py-4 bg-[#F8FAFC] border-t border-[#ECEFF3] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
              <span>
                Words:{' '}
                <strong className="font-mono text-[#172B4D]">
                  ~{String(data.wordCount ?? 0)}
                </strong>
              </span>
              <span>
                Bold मुख्य बिंदु:{' '}
                <strong className="font-mono text-[#15803D]">
                  {String(data.boldKeypoints ?? '—')}
                </strong>
              </span>
              <span>
                Lede:{' '}
                <strong className="text-[#172B4D]">
                  {data.hasLede ? 'Yes' : 'No'}
                </strong>
              </span>
              <span>
                Stats Box:{' '}
                <strong className="text-[#172B4D]">
                  {data.hasStats ? 'Yes' : 'None'}
                </strong>
              </span>
              <span>
                Context Box:{' '}
                <strong className="text-[#172B4D]">
                  {data.hasContext ? 'Yes' : 'No'}
                </strong>
              </span>
            </div>

            <button
              type="button"
              onClick={onToggleArticlePreview}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[#172B4D] bg-white border border-[#DDE1E7] rounded hover:bg-[#F6F7F9]"
            >
              <FileText className="w-3.5 h-3.5 text-[#B51F2B]" />
              <span>
                {showArticlePreview
                  ? 'Hide Rendered Article'
                  : 'Show Rendered Article'}
              </span>
            </button>
          </div>

          {showArticlePreview && (
            <div className="bg-white border border-[#DDE1E7] rounded-md p-5 max-h-[420px] overflow-y-auto">
              <SafeArticlePreview html={job.article.articleHtml} />
            </div>
          )}
        </div>
      )}

      {/* Step 09: In-Video Frames & Fallback Search Queries */}
      {step.id === 'image_prompt' &&
        step.status === 'done' &&
        typeof data.imagePrompt === 'string' && (
          <div className="px-5 py-3 bg-[#F8FAFC] border-t border-[#ECEFF3] text-xs space-y-1">
            <div className="font-semibold text-[#697386]">
              In-Video Frames & Fallback Photo Queries:
            </div>
            <p className="font-mono text-[11px] bg-white border border-[#DDE1E7] rounded p-2.5 text-[#172B4D] leading-relaxed">
              {data.imagePrompt}
            </p>
          </div>
        )}

      {/* Step 10: AI Vision Selected Photo (shown while Step 11 is still running or if Step 11 hasn't finished yet) */}
      {step.id === 'nvidia_image_gen' &&
        step.status === 'done' &&
        job.rawImageUrl &&
        !job.editedImageUrl && (
          <div className="px-5 py-4 bg-[#F8FAFC] border-t border-[#ECEFF3]">
            <div className="text-xs font-semibold text-[#172B4D] mb-2">
              Selected Documentary Base Photo ({job.rawImageCredit || 'In-Video Frame'})
            </div>
            <img
              src={job.rawImageUrl}
              alt="Selected documentary source photograph"
              className="w-full max-w-md aspect-video object-cover rounded border border-[#DDE1E7]"
            />
          </div>
        )}

      {/* Step 11: Side-by-Side Before (Real Source Photo) vs After (Edited 1200x675 Branded Banner) */}
      {step.id === 'banner_edit' &&
        step.status === 'done' &&
        job.editedImageUrl && (
          <div className="px-5 py-4 bg-[#F8FAFC] border-t border-[#ECEFF3] space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-[#172B4D]">
                <ImageIcon className="w-3.5 h-3.5 text-[#B51F2B]" />
                <span>
                  Before (Real Source Photo) vs After (Edited 1200×675 Website
                  Banner)
                </span>
              </div>
              <a
                href={job.editedImageUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#B51F2B] hover:underline"
              >
                <span>Open Full 1200×675 Banner</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {job.rawImageUrl && (
                <div className="bg-white border border-[#DDE1E7] rounded p-2.5 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-[#172B4D] uppercase tracking-wide">
                      Before · Real Source Photo
                    </span>
                    <span className="font-mono text-[#697386] truncate max-w-[60%]">
                      {job.rawImageCredit || 'Wikimedia Commons'}
                    </span>
                  </div>
                  <img
                    src={job.rawImageUrl}
                    alt="Real documentary source photo before website template compositing"
                    className="w-full aspect-video object-cover rounded border border-[#ECEFF3]"
                  />
                </div>
              )}

              <div className="bg-white border border-[#B51F2B]/40 rounded p-2.5 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-[#B51F2B] uppercase tracking-wide">
                    After · Edited 1200×675 LNB Banner
                  </span>
                  <span className="font-mono text-[#697386]">
                    {typeof data.jpegBytes === 'number'
                      ? `${Math.round(data.jpegBytes / 1024)} KB JPEG`
                      : '1200×675 JPEG'}
                  </span>
                </div>
                <img
                  src={job.editedImageUrl}
                  alt="Edited 1200x675 Local News Bilaspur branded banner"
                  className="w-full aspect-video object-cover rounded border border-[#ECEFF3]"
                />
              </div>
            </div>
          </div>
        )}

      {/* Step 12: WordPress Published Post Link */}
      {step.id === 'wp_publish' &&
        step.status === 'done' &&
        job.publishedPost && (
          <div className="px-5 py-3.5 bg-[#ECFDF5] border-t border-[#A7F3D0] flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5">
              <div className="font-bold text-[#15803D]">
                Published to WordPress · Post #{job.publishedPost.id} (
                {job.publishedPost.status})
              </div>
              <div className="text-[#166534]">
                Featured Media ID: {job.publishedPost.featuredMediaId ?? '—'} ·
                Rank Math Synced:{' '}
                {job.publishedPost.rankMathSynced ? 'Yes' : 'Attempted'}
              </div>
            </div>
            <a
              href={job.publishedPost.link}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#15803D] text-white font-semibold rounded hover:bg-[#166534]"
            >
              <span>View Live Post</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        )}
    </div>
  );
}
