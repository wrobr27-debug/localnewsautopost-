import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Copy,
  Check,
  Download,
  Play,
  Send,
  ExternalLink,
  AlertCircle,
  Loader2,
  ArrowRight,
  Clock,
  Square,
} from 'lucide-react';
import type {
  GeneratedArticle,
  GroundingSource,
  ProcessedVideoMap,
  PublishRecord,
  WordPressCredentials,
  WorkflowRunResponse,
  WorkflowRunResultItem,
  WorkflowJobStatus,
  WorkflowSchedulerStatus,
  WriterEngine,
  YouTubeVideo,
} from '../types';

type TranscriptionEngine = 'gemini-url' | 'metadata-only';

interface GitHubWorkflowPanelProps {
  wpCredentials: WordPressCredentials;
  wpConnectedUser: string | null;
  processedVideos: ProcessedVideoMap;
  batchTriggerCount?: number;
  batchTriggerQuery?: string;
  onWorkflowPublished: (records: PublishRecord[]) => void;
  onLoadResultIntoStudio: (payload: {
    video: YouTubeVideo;
    article: GeneratedArticle;
    groundingSources: GroundingSource[];
  }) => void;
  onGoToWordPress: () => void;
}

export function GitHubWorkflowPanel({
  wpCredentials,
  wpConnectedUser,
  processedVideos,
  batchTriggerCount = 0,
  batchTriggerQuery,
  onWorkflowPublished,
  onLoadResultIntoStudio,
  onGoToWordPress,
}: GitHubWorkflowPanelProps) {
  const [schedule, setSchedule] = useState('17 * * * *');
  const [intervalMinutes, setIntervalMinutes] = useState(120);
  const [schedulerMode, setSchedulerMode] = useState<'dry-run' | 'publish'>(
    'dry-run'
  );
  const [runImmediatelyOnStart, setRunImmediatelyOnStart] = useState(true);

  const [searchQuery, setSearchQuery] = useState(
    'Bilaspur Chhattisgarh news today'
  );
  const [language, setLanguage] = useState('Hindi');
  const [wpStatus, setWpStatus] = useState<'draft' | 'publish'>('publish');
  const [maxVideos, setMaxVideos] = useState(10);
  const [transcribeEngine, setTranscribeEngine] =
    useState<TranscriptionEngine>('gemini-url');
  const [writerEngine, setWriterEngine] = useState<WriterEngine>(
    'gemini-3.1-flash-lite'
  );
  const [uploadFeaturedMedia, setUploadFeaturedMedia] = useState(true);
  const [editFeaturedImage, setEditFeaturedImage] = useState(true);
  const [embedVideo, setEmbedVideo] = useState(false);
  const [activeFile, setActiveFile] = useState<'script' | 'env' | 'yaml'>('script');
  const [copied, setCopied] = useState(false);

  // Live Workflow Execution State
  const [runningMode, setRunningMode] = useState<'dry-run' | 'publish' | null>(
    null
  );
  const [activeJob, setActiveJob] = useState<WorkflowJobStatus | null>(null);
  const [publishingDryBatch, setPublishingDryBatch] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [runResult, setRunResult] = useState<WorkflowRunResponse | null>(null);
  const [copiedVideoId, setCopiedVideoId] = useState<string | null>(null);

  // Server Auto-Scheduler State (No GitHub required)
  const [schedulerStatus, setSchedulerStatus] =
    useState<WorkflowSchedulerStatus | null>(null);
  const [schedulerBusy, setSchedulerBusy] = useState(false);
  const [schedulerError, setSchedulerError] = useState<string | null>(null);

  const hasWpCreds = Boolean(
    wpCredentials.siteUrl.trim() &&
      wpCredentials.username.trim() &&
      wpCredentials.appPassword.trim()
  );

  const fetchSchedulerStatus = useCallback(async () => {
    try {
      const resp = await fetch('/api/workflow/scheduler/status');
      if (resp.ok) {
        const data = (await resp.json()) as WorkflowSchedulerStatus;
        setSchedulerStatus(data);
      }
    } catch {
      // Ignore transient poll errors
    }
  }, []);

  useEffect(() => {
    void fetchSchedulerStatus();
  }, [fetchSchedulerStatus]);

  useEffect(() => {
    if (!schedulerStatus?.active && !schedulerStatus?.runningNow) return;
    const id = setInterval(() => {
      void fetchSchedulerStatus();
    }, 8000);
    return () => clearInterval(id);
  }, [schedulerStatus?.active, schedulerStatus?.runningNow, fetchSchedulerStatus]);

  useEffect(() => {
    if (hasWpCreds && schedulerMode === 'dry-run' && !schedulerStatus?.active) {
      setSchedulerMode('publish');
    }
  }, [hasWpCreds, schedulerMode, schedulerStatus?.active]);

  const executeWorkflowNow = useCallback(
    async (
      mode: 'dry-run' | 'publish',
      overrideMaxVideos?: number,
      overrideQuery?: string
    ) => {
      setRunningMode(mode);
      setActiveJob(null);
      setRunError(null);
      const effectiveMax = overrideMaxVideos ?? maxVideos;
      const effectiveQuery = overrideQuery?.trim() || searchQuery;
      try {
        const startResp = await fetch('/api/workflow/jobs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            query: effectiveQuery,
            language,
            wpStatus,
            maxVideos: effectiveMax,
            writerEngine,
            uploadFeaturedImage: uploadFeaturedMedia,
            editFeaturedImage,
            includeVideoEmbed: embedVideo,
            useSearchGrounding: true,
            mode,
            skipVideoIds: Object.keys(processedVideos),
            wpCredentials: mode === 'publish' ? wpCredentials : undefined,
          }),
        });
        let jobData = (await startResp.json()) as WorkflowJobStatus & {
          error?: string;
        };
        if (!startResp.ok) {
          throw new Error(jobData.error || 'Workflow execution failed');
        }

        setActiveJob(jobData);
        setRunResult({
          ok: true,
          mode: jobData.mode,
          writerEngine: jobData.writerEngine,
          query: jobData.query,
          scannedCount: jobData.scannedCount,
          skippedDuplicates: jobData.skippedDuplicates,
          processedCount: jobData.processedCount,
          results: jobData.results,
          executedAt: jobData.startedAt,
        });

        while (jobData.status === 'running') {
          await new Promise((resolve) => setTimeout(resolve, 1800));
          const pollResp = await fetch(`/api/workflow/jobs/${jobData.jobId}`);
          if (!pollResp.ok) {
            throw new Error('Lost connection while monitoring batch job');
          }
          jobData = (await pollResp.json()) as WorkflowJobStatus;
          setActiveJob(jobData);
          setRunResult({
            ok: jobData.status !== 'failed',
            mode: jobData.mode,
            writerEngine: jobData.writerEngine,
            query: jobData.query,
            scannedCount: jobData.scannedCount,
            skippedDuplicates: jobData.skippedDuplicates,
            processedCount: jobData.processedCount,
            results: jobData.results,
            executedAt: jobData.finishedAt || jobData.startedAt,
          });
        }

        if (jobData.status === 'failed') {
          throw new Error(jobData.error || 'Batch workflow failed');
        }

        if (mode === 'publish') {
          const publishedRecords: PublishRecord[] = jobData.results
            .filter((item) => item.post && item.article)
            .map((item) => ({
              id: item.post!.id,
              title: item.article!.headline || item.video.title,
              link: item.post!.link,
              status: item.post!.status,
              publishedAt: new Date().toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              }),
              siteUrl: wpCredentials.siteUrl,
              videoId: item.video.videoId,
              featuredMediaId: item.post!.featuredMediaId,
            }));
          if (publishedRecords.length > 0) {
            onWorkflowPublished(publishedRecords);
          }
        }
        void fetchSchedulerStatus();
      } catch (err) {
        setRunError(
          err instanceof Error ? err.message : 'Unable to execute workflow'
        );
      } finally {
        setRunningMode(null);
        setActiveJob(null);
      }
    },
    [
      maxVideos,
      searchQuery,
      language,
      wpStatus,
      writerEngine,
      uploadFeaturedMedia,
      editFeaturedImage,
      embedVideo,
      processedVideos,
      wpCredentials,
      onWorkflowPublished,
      fetchSchedulerStatus,
    ]
  );

  useEffect(() => {
    if (batchTriggerCount > 0) {
      setMaxVideos(10);
      setUploadFeaturedMedia(true);
      if (batchTriggerQuery?.trim()) {
        setSearchQuery(batchTriggerQuery.trim());
      }
      void executeWorkflowNow(
        hasWpCreds ? 'publish' : 'dry-run',
        10,
        batchTriggerQuery
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batchTriggerCount]);

  const handlePublishDryBatch = async () => {
    if (!runResult || !hasWpCreds) return;
    const pendingItems = runResult.results.filter(
      (item) => item.article && !item.post && !item.error
    );
    if (pendingItems.length === 0) return;

    setPublishingDryBatch(true);
    setRunError(null);
    const updatedResults = [...runResult.results];
    const newRecords: PublishRecord[] = [];

    try {
      for (let i = 0; i < updatedResults.length; i++) {
        const item = updatedResults[i];
        if (!item.article || item.post || item.error) continue;
        const resp = await fetch('/api/wordpress/publish', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...wpCredentials,
            title: item.article.headline,
            content: item.article.articleHtml,
            excerpt: item.article.excerpt,
            slug: item.article.slug,
            seoTitle: item.article.seoTitle,
            metaDescription: item.article.metaDescription,
            focusKeyword: item.article.focusKeyword,
            secondaryKeywords: item.article.secondaryKeywords || [],
            imageAltText: item.article.imageAltText,
            seoScore: item.article.seoScore,
            status: wpStatus,
            tagNames: item.article.suggestedTags || [],
            thumbnailUrl: item.video.thumbnail,
            videoUrl: item.video.url,
            editedImageId: item.editedImageId,
            editFeaturedImage,
            categoryLabel: item.article.suggestedCategory,
            photoSearchQuery: item.article.photoSearchQuery,
            uploadFeaturedImage: uploadFeaturedMedia,
            includeVideoEmbed: embedVideo,
          }),
        });
        const data = await resp.json();
        if (resp.ok && data.post) {
          updatedResults[i] = {
            ...item,
            post: {
              id: data.post.id,
              link: data.post.link,
              status: data.post.status,
              featuredMediaId: data.post.featuredMediaId,
            },
          };
          newRecords.push({
            id: data.post.id,
            title: item.article.headline,
            link: data.post.link,
            status: data.post.status,
            publishedAt: new Date().toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            }),
            siteUrl: wpCredentials.siteUrl,
            videoId: item.video.videoId,
            featuredMediaId: data.post.featuredMediaId,
          });
        } else {
          updatedResults[i] = {
            ...item,
            error: data.error || 'WordPress publish failed',
          };
        }
      }

      setRunResult({
        ...runResult,
        mode: 'publish',
        results: updatedResults,
      });
      if (newRecords.length > 0) {
        onWorkflowPublished(newRecords);
      }
    } catch (err) {
      setRunError(
        err instanceof Error ? err.message : 'Batch publish encountered an error'
      );
    } finally {
      setPublishingDryBatch(false);
    }
  };

  const handleToggleScheduler = async () => {
    setSchedulerBusy(true);
    setSchedulerError(null);
    try {
      if (schedulerStatus?.active) {
        const resp = await fetch('/api/workflow/scheduler/stop', {
          method: 'POST',
        });
        const data = (await resp.json()) as WorkflowSchedulerStatus;
        setSchedulerStatus(data);
      } else {
        const resp = await fetch('/api/workflow/scheduler/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            intervalMinutes,
            runImmediately: runImmediatelyOnStart,
            query: searchQuery,
            language,
            wpStatus,
            maxVideos,
            writerEngine,
            uploadFeaturedImage: uploadFeaturedMedia,
            editFeaturedImage,
            includeVideoEmbed: embedVideo,
            useSearchGrounding: true,
            mode: schedulerMode,
            skipVideoIds: Object.keys(processedVideos),
            wpCredentials:
              schedulerMode === 'publish' ? wpCredentials : undefined,
          }),
        });
        const data = (await resp.json()) as WorkflowSchedulerStatus & {
          error?: string;
        };
        if (!resp.ok) {
          throw new Error(data.error || 'Could not start auto-scheduler');
        }
        setSchedulerStatus(data);
      }
    } catch (err) {
      setSchedulerError(
        err instanceof Error ? err.message : 'Scheduler request failed'
      );
    } finally {
      setSchedulerBusy(false);
    }
  };

  const handleCopyAlert = async (item: WorkflowRunResultItem) => {
    const alertText = item.article?.whatsappAlert || item.article?.headline || '';
    const link = item.post?.link || item.video.url;
    await navigator.clipboard.writeText(`${alertText}\n\n${link}`.trim());
    setCopiedVideoId(item.video.videoId);
    setTimeout(() => setCopiedVideoId(null), 1800);
  };

  const envTemplate = useMemo(() => {
    const needsNvidia = writerEngine === 'nvidia-minimax-m3.1-flash';
    const needsGemini =
      transcribeEngine === 'gemini-url' ||
      writerEngine !== 'nvidia-minimax-m3.1-flash';
    return `# Fill these locally to run bilaspur-autopilot.mjs without GitHub
YOUTUBE_API_KEY=your-youtube-v3-api-key
${needsGemini ? 'GEMINI_API_KEY=your-gemini-api-key\n' : ''}${needsNvidia ? 'NVIDIA_API_KEY=nvapi-your-nvidia-key\n' : ''}WP_SITE_URL=${wpCredentials.siteUrl || 'https://your-news-site.com'}
WP_USERNAME=${wpCredentials.username || 'your-wp-username'}
WP_APP_PASSWORD=xxxx-xxxx-xxxx-xxxx

YT_QUERY=${searchQuery}
OUTPUT_LANGUAGE=${language}
WP_STATUS=${wpStatus}
MAX_VIDEOS=${maxVideos}
TRANSCRIBE_ENGINE=${transcribeEngine}
WRITER_ENGINE=${writerEngine}
UPLOAD_FEATURED_MEDIA=${uploadFeaturedMedia}
EMBED_YOUTUBE_VIDEO=${embedVideo}
`;
  }, [
    writerEngine,
    wpCredentials.siteUrl,
    wpCredentials.username,
    searchQuery,
    language,
    wpStatus,
    maxVideos,
    transcribeEngine,
    uploadFeaturedMedia,
    embedVideo,
  ]);

  const runnerScript = useMemo(() => {
    const needsGeminiImport =
      transcribeEngine === 'gemini-url' ||
      writerEngine !== 'nvidia-minimax-m3.1-flash';
    return `// Standalone runner for PC, Mac, Linux, or VPS (No GitHub or yt-dlp required)
// Run with Node 22+: node --env-file=.env bilaspur-autopilot.mjs
import fs from 'node:fs';
import path from 'node:path';
${needsGeminiImport ? "import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';\n" : ''}
const YT_KEY = process.env.YOUTUBE_API_KEY;
const WP_BASE = (process.env.WP_SITE_URL || '').replace(/\\/+$/, '');
const WP_AUTH = Buffer.from(
  \`\${process.env.WP_USERNAME}:\${process.env.WP_APP_PASSWORD}\`
).toString('base64');

const STATE_FILE = path.resolve('data/published-videos.json');

function loadSeenVideos() {
  if (!fs.existsSync(STATE_FILE)) return {};
  return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
}

function saveSeenVideos(state) {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

async function fetchBilaspurVideos(query, limit) {
  const searchParams = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    order: 'date',
    regionCode: 'IN',
    relevanceLanguage: 'hi',
    maxResults: String(limit * 3),
    q: query,
    key: YT_KEY,
  });
  const searchRes = await fetch(
    \`https://www.googleapis.com/youtube/v3/search?\${searchParams.toString()}\`
  );
  const searchJson = await searchRes.json();
  if (!searchRes.ok) {
    throw new Error(searchJson.error?.message || 'YouTube Data API v3 search failed');
  }
  const ids = (searchJson.items || []).map((i) => i.id?.videoId).filter(Boolean);
  if (ids.length === 0) return [];

  const videosParams = new URLSearchParams({
    part: 'snippet,contentDetails',
    id: ids.join(','),
    key: YT_KEY,
  });
  const videosRes = await fetch(
    \`https://www.googleapis.com/youtube/v3/videos?\${videosParams.toString()}\`
  );
  const videosJson = await videosRes.json();
  return videosJson.items || [];
}

async function transcribeWithGemini(watchUrl) {
  if (process.env.TRANSCRIBE_ENGINE !== 'gemini-url' || !process.env.GEMINI_API_KEY) {
    return '';
  }
  try {
${
  needsGeminiImport
    ? `    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    for (const model of ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-4-hydrogen']) {
      try {
        const resp = await ai.models.generateContent({
          model,
          contents: [
            { fileData: { fileUri: watchUrl } },
            { text: 'Transcribe this Bilaspur/Chhattisgarh news report verbatim in Devanagari Hindi (plus key on-screen tickers). Output only the transcript.' },
          ],
          config:
            model === 'gemini-3.5-flash-lite'
              ? undefined
              : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } },
        });
        const text = (resp.text || '').trim();
        if (text.length > 20) return text;
      } catch (innerErr) {
        console.warn(\`Gemini \${model} skipped for \${watchUrl}:\`, innerErr.message);
      }
    }
    return '';`
    : `    return '';`
}
  } catch (err) {
    console.warn(\`Gemini transcript skipped for \${watchUrl}:\`, err.message);
    return '';
  }
}

async function uploadFeaturedThumbnail(videoId, slug) {
  if (process.env.UPLOAD_FEATURED_MEDIA !== 'true') return undefined;
  for (const variant of ['maxresdefault.jpg', 'hqdefault.jpg']) {
    const res = await fetch(\`https://i.ytimg.com/vi/\${videoId}/\${variant}\`);
    if (!res.ok) continue;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 2000) continue;
    const wpMedia = await fetch(\`\${WP_BASE}/wp-json/wp/v2/media\`, {
      method: 'POST',
      headers: {
        Authorization: \`Basic \${WP_AUTH}\`,
        'Content-Disposition': \`attachment; filename="\${slug || videoId}.jpg"\`,
        'Content-Type': 'image/jpeg',
      },
      body: buf,
    });
    if (wpMedia.ok) {
      const json = await wpMedia.json();
      if (json.id) return json.id;
    }
  }
  return undefined;
}

async function generateArticle(prompt) {
  const engine = process.env.WRITER_ENGINE || '${writerEngine}';
  if (engine === 'nvidia-minimax-m3.1-flash') {
    const res = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: \`Bearer \${process.env.NVIDIA_API_KEY}\`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'minimaxai/minimax-m3.1-flash',
        messages: [
          {
            role: 'system',
            content: 'You are a Chhattisgarh newsroom editor for localnews.developerbilaspur.in. Write the article body in natural Hindi centered around one crisp English SEO focusKeyword (2-5 words) and an English hyphenated permalink slug. Return ONLY valid JSON with keys: headline, slug, focusKeyword, excerpt, articleHtml, whatsappAlert.',
          },
          { role: 'user', content: prompt },
        ],
        temperature: 0.4,
        max_tokens: 4096,
        response_format: { type: 'json_object' },
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error?.message || 'NVIDIA NIM request failed');
    const raw = data.choices?.[0]?.message?.content?.trim() || '{}';
    return JSON.parse(raw.replace(/^\`\`\`json\\s*/i, '').replace(/\`\`\`$/i, '').trim());
  }

${
  writerEngine === 'nvidia-minimax-m3.1-flash'
    ? `  throw new Error('Set WRITER_ENGINE=nvidia-minimax-m3.1-flash or export with Gemini enabled');`
    : `  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const draft = await ai.models.generateContent({
    model: engine === 'gemini-3.1-flash-lite' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          headline: { type: Type.STRING },
          slug: { type: Type.STRING },
          excerpt: { type: Type.STRING },
          articleHtml: { type: Type.STRING },
          whatsappAlert: { type: Type.STRING },
        },
        required: ['headline', 'slug', 'excerpt', 'articleHtml', 'whatsappAlert'],
      },
    },
  });
  return JSON.parse(draft.text);`
}
}

async function main() {
  if (!YT_KEY || !WP_BASE) {
    throw new Error('Missing YOUTUBE_API_KEY or WP_SITE_URL in .env');
  }
  const limit = Number(process.env.MAX_VIDEOS || ${maxVideos});
  const query = process.env.YT_QUERY || '${searchQuery}';
  const seen = loadSeenVideos();
  const candidates = await fetchBilaspurVideos(query, limit);
  const freshVideos = candidates.filter((v) => !seen[v.id]).slice(0, limit);

  console.log(\`Scanned \${candidates.length} videos, processing \${freshVideos.length} fresh videos...\`);

  for (const video of freshVideos) {
    const watchUrl = \`https://www.youtube.com/watch?v=\${video.id}\`;
    const title = video.snippet?.title || '';
    const channel = video.snippet?.channelTitle || '';
    const description = video.snippet?.description || '';
    const transcript = await transcribeWithGemini(watchUrl);

    const prompt = \`Write a \${process.env.OUTPUT_LANGUAGE || '${language}'} WordPress news article centered around one crisp English SEO focusKeyword (woven naturally into the Hindi headline, lead, subheading, and body) with an English lowercase hyphenated slug permalink and a 3-line whatsappAlert from:
Title: \${title}
Channel: \${channel}
URL: \${watchUrl}
Description: \${description}
Transcript: \${transcript || 'Not available — use title and description only.'}\`;

    const article = await generateArticle(prompt);
    const featuredMediaId = await uploadFeaturedThumbnail(video.id, article.slug);

    let content = article.articleHtml;
    if ((process.env.EMBED_YOUTUBE_VIDEO || '${embedVideo}') === 'true') {
      content += \`\\n\\n<!-- wp:embed {"url":"\${watchUrl}","type":"video","providerNameSlug":"youtube","responsive":true} -->\\n<figure class="wp-block-embed is-type-video is-provider-youtube wp-block-embed-youtube"><div class="wp-block-embed__wrapper">\\n\${watchUrl}\\n</div></figure>\\n<!-- /wp:embed -->\`;
    }

    const wpRes = await fetch(\`\${WP_BASE}/wp-json/wp/v2/posts\`, {
      method: 'POST',
      headers: {
        Authorization: \`Basic \${WP_AUTH}\`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: article.headline,
        slug: article.slug,
        excerpt: article.excerpt,
        content,
        featured_media: featuredMediaId,
        status: process.env.WP_STATUS || '${wpStatus}',
      }),
    });

    const wpData = await wpRes.json();
    if (wpRes.ok) {
      seen[video.id] = {
        postId: wpData.id,
        link: wpData.link,
        publishedAt: new Date().toISOString(),
      };
      console.log(\`Published \${video.id} -> Post #\${wpData.id} (\${wpData.link})\`);
      console.log(\`WhatsApp Alert:\\n\${article.whatsappAlert}\\n\${wpData.link}\`);
    } else {
      console.error(\`Failed \${video.id}: HTTP \${wpRes.status}\`, wpData);
    }
  }

  saveSeenVideos(seen);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
`;
  }, [transcribeEngine, writerEngine, maxVideos, searchQuery, language, embedVideo, wpStatus]);

  const workflowYaml = useMemo(() => {
    const usesNvidia = writerEngine === 'nvidia-minimax-m3.1-flash';

    return `name: Bilaspur News YouTube to WordPress Autopilot

on:
  schedule:
    - cron: '${schedule}'
  repository_dispatch:
    types: [run-autopilot]
  workflow_dispatch:
    inputs:
      mode:
        description: 'Execution mode (publish or dry-run)'
        required: true
        default: 'publish'
        type: choice
        options: [publish, dry-run]
      wp_status:
        description: 'WordPress post status'
        required: true
        default: '${wpStatus}'
        type: choice
        options: [publish, draft]
      max_videos:
        description: 'Max fresh videos (1-10)'
        required: true
        default: '${maxVideos}'
        type: string

permissions:
  contents: write

concurrency:
  group: bilaspur-news-autopilot
  cancel-in-progress: false

jobs:
  fetch-convert-publish:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 1
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
      - name: Install Devanagari fonts for 1200x675 news banners
        run: |
          sudo apt-get update -qq
          sudo apt-get install -y --no-install-recommends fonts-noto-core fontconfig
          fc-cache -f
      - run: npm install --no-audit --no-fund --legacy-peer-deps
      - name: Run 6-layer Bilaspur YouTube-to-WordPress autopilot
        env:
          GEMINI_API_KEY: \${{ secrets.GEMINI_API_KEY }}
          YOUTUBE_API_KEY: \${{ secrets.YOUTUBE_API_KEY }}
${usesNvidia ? `          NVIDIA_API_KEY: \${{ secrets.NVIDIA_API_KEY }}\n` : ''}          WP_SITE_URL: \${{ secrets.WP_SITE_URL }}
          WP_USERNAME: \${{ secrets.WP_USERNAME }}
          WP_APP_PASSWORD: \${{ secrets.WP_APP_PASSWORD }}
          GITHUB_EVENT_NAME: \${{ github.event_name }}
          MIN_PUBLISH_INTERVAL_MINS: '100'
          AUTOPILOT_MODE: \${{ inputs.mode || 'publish' }}
          WP_STATUS: \${{ inputs.wp_status || '${wpStatus}' }}
          MAX_VIDEOS: \${{ inputs.max_videos || '${maxVideos}' }}
          YT_QUERY: '${searchQuery}'
          WRITER_ENGINE: '${writerEngine}'
          OUTPUT_LANGUAGE: '${language}'
          UPLOAD_FEATURED_MEDIA: '${uploadFeaturedMedia}'
          EDIT_FEATURED_IMAGE: '${editFeaturedImage}'
          EMBED_YOUTUBE_VIDEO: '${embedVideo}'
          USE_SEARCH_GROUNDING: 'true'
        run: npm run autopilot
      - name: Commit updated deduplication log
        if: always()
        run: |
          if [ -f data/published-videos.json ] && [ -n "$(git status --porcelain data/published-videos.json)" ]; then
            git config user.name "github-actions[bot]"
            git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
            BRANCH="\${GITHUB_REF_NAME:-main}"
            cp data/published-videos.json /tmp/published-videos-local.json
            PUSHED=false
            for attempt in 1 2 3; do
              git fetch origin "$BRANCH"
              git reset --hard "origin/$BRANCH"
              node -e '
                const fs = require("fs");
                const remote = fs.existsSync("data/published-videos.json")
                  ? JSON.parse(fs.readFileSync("data/published-videos.json", "utf8"))
                  : {};
                const local = JSON.parse(fs.readFileSync("/tmp/published-videos-local.json", "utf8"));
                fs.mkdirSync("data", { recursive: true });
                fs.writeFileSync("data/published-videos.json", JSON.stringify({ ...remote, ...local }, null, 2) + "\\n");
              '
              if [ -n "$(git status --porcelain data/published-videos.json)" ]; then
                git add data/published-videos.json
                git commit -m "chore: update published videos log"
                if git push origin "HEAD:$BRANCH"; then
                  PUSHED=true
                  break
                fi
                sleep 2
              else
                PUSHED=true
                break
              fi
            done
            [ "$PUSHED" = "true" ] || exit 1
          fi
`;
  }, [
    schedule,
    searchQuery,
    language,
    wpStatus,
    maxVideos,
    writerEngine,
    uploadFeaturedMedia,
    editFeaturedImage,
    embedVideo,
  ]);

  const displayedCode =
    activeFile === 'script'
      ? runnerScript
      : activeFile === 'env'
        ? envTemplate
        : workflowYaml;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(displayedCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadLocalBundle = () => {
    handleDownload('bilaspur-autopilot.mjs', runnerScript);
    setTimeout(() => handleDownload('.env', envTemplate), 180);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#DDE1E7] border-t-[3px] border-t-[#172B4D] rounded-lg p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#172B4D] font-serif">
            04. Auto-Pilot & Standalone Execution
          </h1>
          <p className="text-sm text-[#697386] mt-1">
            Execute the full Bilaspur YouTube-to-WordPress pipeline directly from this server or run it on your own PC or VPS — no GitHub required.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={runningMode !== null}
            onClick={() => executeWorkflowNow('dry-run')}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#172B4D] bg-white border border-[#DDE1E7] rounded-md hover:bg-[#F6F7F9] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {runningMode === 'dry-run' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#172B4D]" />
            ) : (
              <Play className="w-3.5 h-3.5 text-[#172B4D]" />
            )}
            <span>
              {runningMode === 'dry-run'
                ? 'Running Preview...'
                : `Run Now (Dry Run · ${maxVideos})`}
            </span>
          </button>

          <button
            type="button"
            disabled={runningMode !== null || !hasWpCreds}
            onClick={() => executeWorkflowNow('publish')}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#B51F2B] rounded-md hover:bg-[#961822] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {runningMode === 'publish' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Send className="w-3.5 h-3.5" />
            )}
            <span>
              {runningMode === 'publish'
                ? 'Publishing Batch...'
                : `Run & Auto-Publish (${wpStatus})`}
            </span>
          </button>
        </div>
      </div>

      {/* Built-in Server Auto-Scheduler (No GitHub Needed) */}
      <div className="bg-white border border-[#DDE1E7] rounded-lg p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#B51F2B]" />
              <h2 className="text-base font-bold text-[#172B4D]">
                2-Hour Auto-Scheduler (Fetch → Transcript → Best News → Image Edit → WordPress)
              </h2>
            </div>
            <p className="text-xs text-slate-600 tabular-nums">
              Status:{' '}
              <span
                className={`font-semibold ${
                  schedulerStatus?.active ? 'text-emerald-700' : 'text-slate-700'
                }`}
              >
                {schedulerStatus?.active
                  ? schedulerStatus.runningNow
                    ? 'Active · Running tick now'
                    : `Active · Every ${schedulerStatus.intervalMinutes} min`
                  : 'Stopped'}
              </span>
              {schedulerStatus?.lastRunAt && (
                <>
                  {' '}
                  · Last run:{' '}
                  {new Date(schedulerStatus.lastRunAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </>
              )}
              {schedulerStatus?.nextRunAt && (
                <>
                  {' '}
                  · Next run:{' '}
                  {new Date(schedulerStatus.nextRunAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </>
              )}
              {' · '}Server deduplication log:{' '}
              <span className="font-mono font-semibold text-slate-900">
                {schedulerStatus?.serverPublishedCount ?? 0}
              </span>{' '}
              videos
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              value={intervalMinutes}
              disabled={Boolean(schedulerStatus?.active)}
              onChange={(e) => setIntervalMinutes(Number(e.target.value))}
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-red-700 disabled:bg-slate-50"
            >
              <option value={30}>Every 30 Minutes</option>
              <option value={60}>Every 1 Hour</option>
              <option value={120}>Every 2 Hours</option>
              <option value={240}>Every 4 Hours</option>
              <option value={360}>Every 6 Hours</option>
            </select>

            <select
              value={schedulerMode}
              disabled={Boolean(schedulerStatus?.active)}
              onChange={(e) =>
                setSchedulerMode(e.target.value as 'dry-run' | 'publish')
              }
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-red-700 disabled:bg-slate-50"
            >
              <option value="dry-run">Preview Only (Dry Run)</option>
              <option value="publish" disabled={!hasWpCreds}>
                Auto-Publish to WordPress
              </option>
            </select>

            <button
              type="button"
              disabled={
                schedulerBusy ||
                (!schedulerStatus?.active &&
                  schedulerMode === 'publish' &&
                  !hasWpCreds)
              }
              onClick={handleToggleScheduler}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                schedulerStatus?.active
                  ? 'bg-[#172B4D] text-white hover:bg-[#10203b]'
                  : 'bg-[#B51F2B] text-white hover:bg-[#961822]'
              }`}
            >
              {schedulerBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : schedulerStatus?.active ? (
                <Square className="w-3.5 h-3.5" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              <span>
                {schedulerStatus?.active
                  ? 'Stop Scheduler'
                  : 'Start Auto-Scheduler'}
              </span>
            </button>
          </div>
        </div>

        {!schedulerStatus?.active && (
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={runImmediatelyOnStart}
              onChange={(e) => setRunImmediatelyOnStart(e.target.checked)}
              className="rounded border-slate-300 text-red-700 focus:ring-red-700"
            />
            <span>Run first batch immediately when starting scheduler</span>
          </label>
        )}

        {schedulerError && (
          <div className="text-xs text-red-700 flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{schedulerError}</span>
          </div>
        )}

        {schedulerStatus && schedulerStatus.recentRuns.length > 0 && (
          <div className="pt-3 border-t border-slate-200 space-y-2">
            <h3 className="text-xs font-semibold text-slate-700">
              Recent Scheduled Runs
            </h3>
            <div className="space-y-1.5">
              {schedulerStatus.recentRuns.slice(0, 4).map((run) => (
                <div
                  key={run.executedAt}
                  className="text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2 py-1 border-b border-slate-100 last:border-b-0 tabular-nums"
                >
                  <span>
                    <span className="font-mono text-slate-900">
                      {new Date(run.executedAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>{' '}
                    · {run.mode === 'publish' ? 'WordPress Publish' : 'Dry Run'} ·{' '}
                    {run.error
                      ? `Error: ${run.error}`
                      : `Processed ${run.processedCount} (skipped ${run.skippedDuplicates} duplicates)`}
                  </span>
                  {run.items[0]?.postLink && (
                    <a
                      href={run.items[0].postLink}
                      target="_blank"
                      rel="noreferrer"
                      className="text-red-700 font-medium hover:underline inline-flex items-center gap-1"
                    >
                      <span>Latest Post #{run.items[0].postId}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {!hasWpCreds && (
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
          <span>
            <strong className="text-slate-900 font-semibold">Dry Run</strong>{' '}
            works right now with zero WordPress setup. Connect your WordPress site to enable{' '}
            <strong className="text-slate-900 font-semibold">
              Auto-Publish
            </strong>
            .
          </span>
          <button
            type="button"
            onClick={onGoToWordPress}
            className="inline-flex items-center gap-1 font-semibold text-red-700 hover:underline whitespace-nowrap shrink-0"
          >
            <span>Connect WordPress</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {wpConnectedUser && (
        <div className="text-xs text-slate-600 px-1 tabular-nums">
          WordPress ready as{' '}
          <span className="font-semibold text-slate-900">{wpConnectedUser}</span>{' '}
          ({wpCredentials.siteUrl}) · Browser processed log:{' '}
          <span className="font-mono font-semibold text-slate-900">
            {Object.keys(processedVideos).length}
          </span>
        </div>
      )}

      {runError && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-3 text-sm text-red-900">
          <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
          <span>{runError}</span>
        </div>
      )}

      {runningMode && (
        <div className="bg-white border border-[#DDE1E7] border-t-[3px] border-t-[#B51F2B] rounded-lg p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-bold text-[#172B4D]">
              <Loader2 className="w-4 h-4 animate-spin text-[#B51F2B]" />
              <span>
                {activeJob?.stageLabel ||
                  `Executing 6-Stage Bilaspur News Pipeline (${
                    runningMode === 'publish' ? 'Auto-Publish' : 'Dry Run'
                  })...`}
              </span>
            </div>
            {activeJob && (
              <span className="text-xs font-mono font-semibold text-[#172B4D] tabular-nums">
                {activeJob.completedCount} / {activeJob.totalCount} arranged
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {(
              [
                ['selecting_videos', '1. Select Videos'],
                ['transcribing_parallel', '2. Parallel Transcribe'],
                ['analyzing_selecting', '3. Pick Best News'],
                ['generating_articles', '4. Full SEO Articles'],
                ['designing_images', '5. 1200×675 Banners'],
                ['arranging_publishing', '6. Arrange & Post'],
              ] as const
            ).map(([stageKey, label], idx) => {
              const order = [
                'selecting_videos',
                'transcribing_parallel',
                'analyzing_selecting',
                'generating_articles',
                'designing_images',
                'arranging_publishing',
                'completed',
              ];
              const currentIdx = order.indexOf(
                activeJob?.stage || 'selecting_videos'
              );
              const isDone = currentIdx > idx;
              const isCurrent = currentIdx === idx;
              return (
                <div
                  key={stageKey}
                  className={`px-2.5 py-2 rounded border text-[11px] font-medium transition-colors ${
                    isCurrent
                      ? 'bg-[#B51F2B] text-white border-[#B51F2B]'
                      : isDone
                        ? 'bg-[#172B4D] text-white border-[#172B4D]'
                        : 'bg-[#F6F7F9] text-[#697386] border-[#DDE1E7]'
                  }`}
                >
                  {label}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {runResult && (runResult.results.length > 0 || !runningMode) && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm font-semibold text-slate-900">
              Pipeline Run Results ({runResult.mode === 'publish' ? 'WordPress Auto-Publish' : 'Dry Run Preview'})
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="text-xs text-slate-600 tabular-nums">
                Scanned {runResult.scannedCount} · Skipped{' '}
                {runResult.skippedDuplicates} duplicates · Processed{' '}
                <span className="font-mono font-semibold text-slate-900">
                  {runResult.processedCount}
                </span>
              </div>

              {hasWpCreds &&
                runResult.results.some(
                  (r) => r.article && !r.post && !r.error
                ) && (
                  <button
                    type="button"
                    disabled={publishingDryBatch}
                    onClick={handlePublishDryBatch}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-red-700 rounded-lg hover:bg-red-800 whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    {publishingDryBatch ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {publishingDryBatch
                        ? 'Publishing...'
                        : 'Publish All with Featured Image'}
                    </span>
                  </button>
                )}
            </div>
          </div>

          {runResult.results.length === 0 ? (
            <div className="p-6 text-sm text-slate-600">
              All scanned videos have already been processed. Change the query or try another beat to draft fresh posts.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {runResult.results.map((item) => (
                <div
                  key={item.video.videoId}
                  className="p-5 flex flex-col md:flex-row gap-4 items-start"
                >
                  <img
                    src={item.featuredImageUrl || item.video.thumbnail}
                    alt={item.video.title}
                    className="w-full md:w-44 aspect-video object-cover rounded-lg border border-slate-200 shrink-0"
                  />

                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="text-xs text-[#697386] tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      {typeof item.arrangeRank === 'number' && (
                        <span className="font-mono font-bold text-white bg-[#172B4D] px-1.5 py-0.5 rounded text-[10px]">
                          #{item.arrangeRank}
                        </span>
                      )}
                      {item.article?.suggestedCategory && (
                        <span className="font-semibold text-[#B51F2B]">
                          [{item.article.suggestedCategory}]
                        </span>
                      )}
                      <span className="font-semibold text-[#172B4D]">
                        {item.video.channelName}
                      </span>{' '}
                      · {item.video.publishedText} ·{' '}
                      {item.transcriptSource === 'youtube_captions'
                        ? `Captions (${item.transcriptLength} chars)`
                        : item.transcriptSource === 'audio_transcription'
                          ? `Audio Transcript (${item.transcriptLength} chars)`
                          : 'Metadata + Grounding'}
                      {typeof item.editorialScore === 'number' && (
                        <>
                          {' '}
                          ·{' '}
                          <span className="font-semibold text-[#172B4D]">
                            News {item.editorialScore}/100
                          </span>
                        </>
                      )}
                      {typeof item.article?.seoScore === 'number' && (
                        <>
                          {' '}
                          ·{' '}
                          <span className="font-semibold text-emerald-700">
                            SEO {item.article.seoScore}/100
                          </span>
                        </>
                      )}
                      {item.featuredImageUrl && !item.post && (
                        <>
                          {' '}
                          ·{' '}
                          {item.editedImageId
                            ? 'Edited 1024×576 Banner Ready'
                            : 'Featured Image Ready'}
                        </>
                      )}
                      {item.post && (
                        <>
                          {' '}
                          ·{' '}
                          <span className="font-semibold text-emerald-700">
                            WordPress #{item.post.id} ({item.post.status}
                            {item.post.featuredMediaId
                              ? ` · Media #${item.post.featuredMediaId}`
                              : ''}
                            )
                          </span>
                        </>
                      )}
                    </div>

                    {item.error ? (
                      <div className="text-sm text-red-700">
                        {item.video.title} — Error: {item.error}
                      </div>
                    ) : (
                      <>
                        <h3 className="text-base font-bold text-slate-900 leading-snug">
                          {item.article?.headline || item.video.title}
                        </h3>
                        {item.bestAngle && (
                          <p className="text-xs text-slate-700 leading-relaxed">
                            <span className="font-semibold text-slate-900">
                              Selected Best Angle:
                            </span>{' '}
                            {item.bestAngle}
                          </p>
                        )}
                        {item.article?.excerpt && (
                          <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">
                            {item.article.excerpt}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-3 pt-1">
                          {item.post?.link && (
                            <a
                              href={item.post.link}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 hover:underline whitespace-nowrap"
                            >
                              <span>View WordPress Post</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}

                          {item.article && (
                            <button
                              type="button"
                              onClick={() => handleCopyAlert(item)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 whitespace-nowrap"
                            >
                              {copiedVideoId === item.video.videoId ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                                  <span className="text-emerald-700">
                                    Copied WhatsApp Alert
                                  </span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  <span>Copy WhatsApp Alert</span>
                                </>
                              )}
                            </button>
                          )}

                          {item.article && (
                            <button
                              type="button"
                              onClick={() =>
                                onLoadResultIntoStudio({
                                  video: item.video,
                                  article: item.article!,
                                  groundingSources:
                                    item.groundingSources || [],
                                })
                              }
                              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-900 hover:text-red-700 whitespace-nowrap"
                            >
                              <span>Open in Studio</span>
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">
            Pipeline Parameters
          </h2>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Article Writer Model
            </label>
            <select
              value={writerEngine}
              onChange={(e) => setWriterEngine(e.target.value as WriterEngine)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-red-700"
            >
              <option value="nvidia-minimax-m3.1-flash">
                NVIDIA NIM · MiniMax M3.1 Flash
              </option>
              <option value="gemini-3.1-flash-lite">
                Gemini 3.1 Flash Lite
              </option>
              <option value="gemini-4-hydrogen">Gemini 4 Hydrogen</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              YouTube Search Query
            </label>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-red-700"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Language
              </label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-red-700"
              >
                <option value="Hindi">Hindi</option>
                <option value="English">English</option>
                <option value="Hinglish">Hinglish</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                WP Status
              </label>
              <select
                value={wpStatus}
                onChange={(e) =>
                  setWpStatus(e.target.value as 'draft' | 'publish')
                }
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-red-700"
              >
                <option value="publish">Publish Directly</option>
                <option value="draft">Save as Draft</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Articles Per Batch (1–10)
            </label>
            <input
              type="number"
              min={1}
              max={10}
              value={maxVideos}
              onChange={(e) =>
                setMaxVideos(
                  Math.max(1, Math.min(10, Number(e.target.value) || 1))
                )
              }
              className="w-full px-3 py-2 text-sm tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-red-700"
            />
          </div>

          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={uploadFeaturedMedia}
                onChange={(e) => setUploadFeaturedMedia(e.target.checked)}
                className="rounded border-slate-300 text-red-700 focus:ring-red-700"
              />
              <span>Upload YouTube thumbnail as Featured Image</span>
            </label>
            {uploadFeaturedMedia && (
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer pl-5">
                <input
                  type="checkbox"
                  checked={editFeaturedImage}
                  onChange={(e) => setEditFeaturedImage(e.target.checked)}
                  className="rounded border-slate-300 text-red-700 focus:ring-red-700"
                />
                <span>
                  Edit thumbnail into 1024×576 Local News Bilaspur banner
                </span>
              </label>
            )}
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={embedVideo}
                onChange={(e) => setEmbedVideo(e.target.checked)}
                className="rounded border-slate-300 text-red-700 focus:ring-red-700"
              />
              <span>Embed YouTube video at end of post</span>
            </label>
          </div>

          <div className="pt-3 border-t border-slate-200 space-y-3">
            <h3 className="text-xs font-semibold text-slate-800">
              Run on PC, Mac, or VPS (No GitHub)
            </h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                YouTube Transcription Engine
              </label>
              <select
                value={transcribeEngine}
                onChange={(e) => {
                  setTranscribeEngine(e.target.value as TranscriptionEngine);
                }}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-red-700"
              >
                <option value="gemini-url">
                  Gemini Video+Audio API (gemini-3.5-flash-lite · Zero yt-dlp)
                </option>
                <option value="metadata-only">Metadata Only (Title &amp; Description)</option>
              </select>
            </div>
            <ol className="space-y-1.5 text-xs text-slate-600 list-decimal list-inside leading-relaxed">
              <li>Click Download Local Bundle to save the script &amp; .env file.</li>
              <li>
                Run <code className="font-mono text-slate-900">node --env-file=.env bilaspur-autopilot.mjs</code>
              </li>
              <li>
                Schedule via Windows Task Scheduler or Linux <code className="font-mono text-slate-900">crontab</code> ({schedule}).
              </li>
            </ol>
          </div>
        </div>

        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
              <button
                type="button"
                onClick={() => setActiveFile('script')}
                className={`px-3 py-1 text-xs font-mono rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  activeFile === 'script'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                bilaspur-autopilot.mjs
              </button>
              <button
                type="button"
                onClick={() => setActiveFile('env')}
                className={`px-3 py-1 text-xs font-mono rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  activeFile === 'env'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                .env
              </button>
              <button
                type="button"
                onClick={() => setActiveFile('yaml')}
                className={`px-3 py-1 text-xs font-mono rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  activeFile === 'yaml'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Optional: GitHub YAML
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                    <span className="text-emerald-700">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleDownloadLocalBundle}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Local Bundle</span>
              </button>
            </div>
          </div>

          {activeFile === 'yaml' && (
            <div className="px-5 py-2.5 bg-slate-100 border-b border-slate-200 flex items-center justify-between gap-3 text-xs text-slate-600">
              <span>Optional GitHub Actions workflow — not needed if using the Built-In Auto-Scheduler or Local Bundle above.</span>
              <select
                value={schedule}
                onChange={(e) => setSchedule(e.target.value)}
                className="px-2 py-1 text-xs bg-white border border-slate-300 rounded text-slate-900"
              >
                <option value="23 */2 * * *">23 */2 * * *</option>
                <option value="23 */4 * * *">23 */4 * * *</option>
                <option value="23 */6 * * *">23 */6 * * *</option>
                <option value="30 1 * * *">30 1 * * *</option>
              </select>
            </div>
          )}

          <pre className="p-5 bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto leading-relaxed max-h-[560px]">
            <code>{displayedCode}</code>
          </pre>
        </div>
      </div>
    </div>
  );
}
