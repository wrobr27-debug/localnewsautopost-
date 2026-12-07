import React, { useState } from 'react';
import {
  FileAudio,
  Copy,
  Check,
  Send,
  AlertCircle,
  ExternalLink,
  RefreshCw,
  Video,
  Search,
  CheckCircle2,
} from 'lucide-react';
import type {
  ExtractedBulletinStory,
  GeneratedArticle,
  GroundingSource,
  StudioCapabilities,
  WriterEngine,
  YouTubeVideo,
} from '../types';
import { SafeArticlePreview } from '../utils/safeArticleParser';

interface ArticleStudioPanelProps {
  selectedVideo: YouTubeVideo | null;
  videoDescription: string;
  transcriptText: string;
  transcriptSource:
    | 'youtube_captions'
    | 'audio_transcription'
    | 'metadata_only'
    | 'audio_upload'
    | 'manual';
  article: GeneratedArticle | null;
  groundingSources: GroundingSource[];
  capabilities: StudioCapabilities;
  generating: boolean;
  transcribingAudio: boolean;
  error: string | null;
  onChangeTranscript: (val: string) => void;
  onUploadAudio: (file: File, languageHint: string) => void;
  onGenerateArticle: (options: {
    language: string;
    tone: string;
    category: string;
    wordCount: number;
    useSearchGrounding: boolean;
    writerEngine: WriterEngine;
    selectedStory?: ExtractedBulletinStory;
    preExtractedStories?: ExtractedBulletinStory[];
  }) => void;
  onUpdateArticle: (updated: GeneratedArticle) => void;
  onGoToFeed: () => void;
  onGoToWordPress: () => void;
}

export function ArticleStudioPanel({
  selectedVideo,
  videoDescription,
  transcriptText,
  transcriptSource,
  article,
  groundingSources,
  capabilities,
  generating,
  transcribingAudio,
  error,
  onChangeTranscript,
  onUploadAudio,
  onGenerateArticle,
  onUpdateArticle,
  onGoToFeed,
  onGoToWordPress,
}: ArticleStudioPanelProps) {
  const [language, setLanguage] = useState('Hindi');
  const [tone, setTone] = useState('Objective Regional Broadsheet');
  const [category, setCategory] = useState('बिलासपुर');
  const [wordCount, setWordCount] = useState(450);
  const [useSearchGrounding, setUseSearchGrounding] = useState(true);
  const [writerEngine, setWriterEngine] = useState<WriterEngine>(
    capabilities.nvidia ? 'nvidia-minimax-m3.1-flash' : 'gemini-4-hydrogen'
  );
  const [previewMode, setPreviewMode] = useState<
    'preview' | 'html' | 'transcript' | 'social'
  >('preview');
  const [copiedHtml, setCopiedHtml] = useState(false);
  const [copiedSocial, setCopiedSocial] = useState<'wa' | 'tg' | null>(null);
  const [editedBannerUrl, setEditedBannerUrl] = useState<string | null>(null);
  const [editingBanner, setEditingBanner] = useState(false);

  React.useEffect(() => {
    setEditedBannerUrl(null);
  }, [selectedVideo?.videoId, article?.headline]);

  const handleGenerateEditedBanner = async () => {
    if (!selectedVideo) return;
    setEditingBanner(true);
    try {
      const resp = await fetch('/api/media/preview-featured', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          videoId: selectedVideo.videoId,
          thumbnailUrl: selectedVideo.thumbnail,
          headline: article?.headline || selectedVideo.title,
          category: article?.suggestedCategory || category,
          focusKeyword: article?.focusKeyword,
          photoSearchQuery: article?.photoSearchQuery,
          photoCredit: selectedVideo.channelName,
        }),
      });
      const data = await resp.json();
      if (resp.ok && data.imageUrl) {
        setEditedBannerUrl(data.imageUrl);
      }
    } catch {
      // Ignore transient preview errors
    } finally {
      setEditingBanner(false);
    }
  };

  const handleCopySocial = async (kind: 'wa' | 'tg', text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedSocial(kind);
    setTimeout(() => setCopiedSocial(null), 1800);
  };

  const handleCopyHtml = async () => {
    if (!article) return;
    await navigator.clipboard.writeText(article.articleHtml);
    setCopiedHtml(true);
    setTimeout(() => setCopiedHtml(false), 1800);
  };

  const seoAudit = React.useMemo(() => {
    if (!article) return null;
    const kw = (article.focusKeyword || '').trim().toLowerCase();
    const kwTokens = kw.split(/\s+/).filter((t) => t.length >= 2);
    const matchesKw = (target: string) => {
      const t = (target || '').toLowerCase();
      if (!kw) return false;
      if (t.includes(kw)) return true;
      return kwTokens.length >= 2 && kwTokens.every((tok) => t.includes(tok));
    };
    const plainBody = article.articleHtml
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const h2Text = Array.from(
      article.articleHtml.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)
    )
      .map((m) => m[1].replace(/<[^>]+>/g, ' ').trim())
      .join(' ');
    const seoTitle = (article.seoTitle || article.headline || '').trim();
    const metaDesc = (article.metaDescription || article.excerpt || '').trim();
    const altText = (article.imageAltText || '').trim();
    const checks = [
      { label: 'Focus keyword in headline', ok: matchesKw(article.headline) },
      { label: 'Focus keyword in SEO title', ok: matchesKw(seoTitle) },
      { label: 'Focus keyword in meta description', ok: matchesKw(metaDesc) },
      {
        label: 'Focus keyword in opening lead & H2',
        ok:
          matchesKw(plainBody.slice(0, 320)) &&
          (!h2Text || matchesKw(h2Text)),
      },
      {
        label: `SEO title length (${seoTitle.length}/60)`,
        ok: seoTitle.length >= 30 && seoTitle.length <= 62,
      },
      {
        label: `Meta description (${metaDesc.length}/156)`,
        ok: metaDesc.length >= 105 && metaDesc.length <= 160,
      },
      {
        label: 'Clean ASCII URL slug',
        ok:
          article.slug.length >= 6 &&
          article.slug.length <= 72 &&
          /^[a-z0-9-]+$/.test(article.slug),
      },
      {
        label: 'Image alt text & 4+ SEO tags',
        ok: altText.length >= 8 && article.suggestedTags.length >= 4,
      },
    ];
    const passed = checks.filter((c) => c.ok).length;
    const score = Math.round((passed / checks.length) * 100);
    return { checks, score, seoTitle, metaDesc };
  }, [article]);

  const handleAudioChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    onUploadAudio(file, language);
    e.target.value = '';
  };

  const wordEstimate = article
    ? article.articleHtml
        .replace(/<[^>]+>/g, ' ')
        .trim()
        .split(/\s+/)
        .filter(Boolean).length
    : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-white border border-[#DDE1E7] border-t-[3px] border-t-[#172B4D] rounded-lg p-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#172B4D] font-serif">
            02. Gemini Article Studio
          </h1>
          <p className="text-sm text-[#697386] mt-1">
            Extract individual Bilaspur stories from broadcast clips or audio notes and convert them into structured WordPress news reports.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {!selectedVideo && (
            <button
              type="button"
              onClick={onGoToFeed}
              className="px-4 py-2 text-sm font-medium text-[#172B4D] bg-white border border-[#DDE1E7] rounded-md hover:bg-[#F6F7F9] transition-colors whitespace-nowrap shrink-0"
            >
              Pick Video from Feed
            </button>
          )}
          {article && (
            <button
              type="button"
              onClick={onGoToWordPress}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#B51F2B] rounded-md hover:bg-[#961822] transition-colors whitespace-nowrap shrink-0"
            >
              <span>Publish to WordPress</span>
              <Send className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-red-900">
              Studio conversion error
            </p>
            <p className="text-sm text-red-700 mt-0.5">{error}</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Column: Source Video, Transcript, Audio Upload & Editorial Controls */}
        <div className="xl:col-span-5 space-y-5">
          {selectedVideo ? (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="aspect-video bg-slate-900">
                <img
                  src={selectedVideo.thumbnail}
                  alt={selectedVideo.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-4 space-y-2">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 tabular-nums">
                  <span className="font-medium text-slate-700">
                    {selectedVideo.channelName}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedVideo.publishedText}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{selectedVideo.videoId}</span>
                </div>
                <h2 className="text-base font-semibold text-slate-900 leading-snug">
                  {selectedVideo.title}
                </h2>
                {videoDescription && (
                  <p className="text-xs text-slate-600 line-clamp-3 leading-relaxed">
                    {videoDescription}
                  </p>
                )}
                <div className="pt-2 flex items-center justify-between border-t border-slate-100">
                  <a
                    href={selectedVideo.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
                  >
                    <span>Open Source Video</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  {selectedVideo && (
                    <button
                      type="button"
                      disabled={editingBanner}
                      onClick={handleGenerateEditedBanner}
                      className="text-xs font-medium text-slate-700 hover:text-slate-900 disabled:opacity-50"
                    >
                      {editingBanner
                        ? 'Designing Banner...'
                        : editedBannerUrl
                          ? 'Refresh 1200×675 Banner'
                          : 'Design Editorial Banner'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onGoToFeed}
                    className="text-xs font-medium text-red-700 hover:text-red-800"
                  >
                    Switch Video
                  </button>
                </div>
                {editedBannerUrl && (
                  <div className="pt-2 space-y-1.5">
                    <div className="text-xs font-medium text-slate-600">
                      Local News Bilaspur Featured Photo (1200×675)
                    </div>
                    <img
                      src={editedBannerUrl}
                      alt="Edited featured banner"
                      className="w-full aspect-video object-cover rounded-lg border border-slate-200"
                    />
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl p-6 text-center space-y-3">
              <Video className="w-7 h-7 text-slate-400 mx-auto" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-900">
                  No YouTube video selected
                </p>
                <p className="text-xs text-slate-600">
                  Select a Bilaspur broadcast from the feed, or paste a transcript / upload reporter audio below.
                </p>
              </div>
            </div>
          )}

          {/* Transcript & Audio Transcription */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Transcript & Reporter Notes
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Source:{' '}
                  {transcriptSource === 'youtube_captions'
                    ? 'Extracted YouTube captions'
                    : transcriptSource === 'audio_transcription'
                      ? 'YouTube audio stream transcript (Gemini)'
                      : transcriptSource === 'audio_upload'
                        ? 'Gemini audio transcription'
                        : transcriptSource === 'manual'
                          ? 'Edited reporter notes'
                          : 'Video metadata & Search grounding'}
                </p>
              </div>

              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer transition-colors whitespace-nowrap shrink-0">
                <FileAudio className="w-3.5 h-3.5" />
                <span>
                  {transcribingAudio ? 'Transcribing...' : 'Transcribe Audio'}
                </span>
                <input
                  type="file"
                  accept="audio/*,.mp3,.wav,.m4a,.ogg"
                  onChange={handleAudioChange}
                  disabled={transcribingAudio}
                  className="hidden"
                />
              </label>
            </div>

            <p className="text-xs text-slate-500">
              Supports .mp3, .wav, .m4a, and .ogg up to 100 MB (long bulletins automatically route through Gemini Files API).
            </p>

            <textarea
              rows={6}
              value={transcriptText}
              onChange={(e) => onChangeTranscript(e.target.value)}
              placeholder="YouTube captions appear here automatically when available, or paste Hindi/Chhattisgarhi transcript notes directly..."
              className="w-full p-3 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-red-700/20 focus:border-red-700 leading-relaxed"
            />
          </div>

          {/* Editorial Parameters */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900">
              Editorial Configuration
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Output Language
                </label>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-red-700"
                >
                  <option value="Hindi">Hindi (Devanagari)</option>
                  <option value="English">English (Broadsheet)</option>
                  <option value="Hinglish">Hinglish (Digital Portal)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  News Beat / Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-red-700"
                >
                  <option value="बिलासपुर">बिलासपुर (Bilaspur)</option>
                  <option value="छत्तीसगढ़">छत्तीसगढ़ (Chhattisgarh)</option>
                  <option value="अपराध">अपराध (Crime)</option>
                  <option value="राजनीति">राजनीति (Politics)</option>
                  <option value="शिक्षा">शिक्षा (Education)</option>
                  <option value="रोज़गार">रोज़गार (Jobs)</option>
                  <option value="स्वास्थ्य">स्वास्थ्य (Health)</option>
                  <option value="व्यापार">व्यापार (Business)</option>
                  <option value="खेल">खेल (Sports)</option>
                  <option value="मनोरंजन">मनोरंजन (Entertainment)</option>
                  <option value="देश">देश (National)</option>
                  <option value="दुनिया">दुनिया (World)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Editorial Tone
                </label>
                <select
                  value={tone}
                  onChange={(e) => setTone(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-red-700"
                >
                  <option value="Objective Regional Broadsheet">
                    Objective Broadsheet
                  </option>
                  <option value="Breaking News Bulletin">
                    Breaking Bulletin
                  </option>
                  <option value="Civic Policy Explainer">
                    Civic Explainer
                  </option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Target Word Count
                </label>
                <select
                  value={wordCount}
                  onChange={(e) => setWordCount(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 tabular-nums focus:outline-none focus:border-red-700"
                >
                  <option value={250}>~250 words (Brief)</option>
                  <option value={450}>~450 words (Standard)</option>
                  <option value={700}>~700 words (In-Depth)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Article Writer Engine
              </label>
              <select
                value={writerEngine}
                onChange={(e) =>
                  setWriterEngine(e.target.value as WriterEngine)
                }
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-red-700"
              >
                <option value="gemini-4-hydrogen">
                  Gemini 4 Hydrogen (Balanced Editorial)
                </option>
                <option value="gemini-3.1-flash-lite">
                  Gemini 3.1 Flash Lite (High-Throughput)
                </option>
                <option value="nvidia-minimax-m3.1-flash">
                  NVIDIA NIM · MiniMax M3.1 Flash
                </option>
              </select>
              {writerEngine === 'nvidia-minimax-m3.1-flash' &&
                !capabilities.nvidia && (
                  <p className="text-xs text-amber-700 mt-1.5">
                    Add NVIDIA_API_KEY in Settings &gt; Secrets to run minimaxai/minimax-m3.1-flash.
                  </p>
                )}
            </div>

            <label className="flex items-start gap-2.5 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={useSearchGrounding}
                onChange={(e) => setUseSearchGrounding(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-red-700 focus:ring-red-700"
              />
              <span className="text-xs text-slate-600 leading-relaxed">
                Verify Bilaspur facts with Google Search grounding before drafting article
              </span>
            </label>

            <button
              type="button"
              disabled={generating || (!selectedVideo && !transcriptText.trim())}
              onClick={() =>
                onGenerateArticle({
                  language,
                  tone,
                  category,
                  wordCount,
                  useSearchGrounding,
                  writerEngine,
                })
              }
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#B51F2B] rounded-md hover:bg-[#961822] transition-colors disabled:opacity-50"
            >
              {generating ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Drafting WordPress Article...</span>
                </>
              ) : (
                <span>
                  {writerEngine === 'nvidia-minimax-m3.1-flash'
                    ? 'Generate Article with MiniMax M3.1 Flash'
                    : 'Generate Article with Gemini'}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Right Column: Article Editor & Broadsheet Preview */}
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          {!article && !generating && (
            <div className="p-12 text-center space-y-2">
              <p className="text-base font-semibold text-slate-900">
                Article workspace is ready
              </p>
              <p className="text-sm text-slate-600 max-w-md mx-auto">
                Click "Generate Article with Gemini" to transform the selected Bilaspur video and transcript into a structured WordPress post with SEO metadata.
              </p>
            </div>
          )}

          {generating && (
            <div className="p-8 space-y-5 animate-pulse">
              <div className="h-7 bg-slate-200 rounded w-4/5" />
              <div className="h-4 bg-slate-100 rounded w-1/3" />
              <div className="space-y-2.5 pt-4">
                <div className="h-4 bg-slate-200 rounded w-full" />
                <div className="h-4 bg-slate-200 rounded w-11/12" />
                <div className="h-4 bg-slate-200 rounded w-10/12" />
                <div className="h-4 bg-slate-200 rounded w-full" />
              </div>
            </div>
          )}

          {article && !generating && (
            <div>
              {/* Preview Toolbar */}
              <div className="px-6 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
                <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setPreviewMode('preview')}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      previewMode === 'preview'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Broadsheet Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewMode('html')}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      previewMode === 'html'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Edit HTML
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewMode('transcript')}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      previewMode === 'transcript'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Cleaned Transcript
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewMode('social')}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      previewMode === 'social'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    WhatsApp / Telegram
                  </button>
                </div>

                <div className="flex items-center gap-3 text-xs text-slate-600 tabular-nums">
                  <span>{wordEstimate} words</span>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={handleCopyHtml}
                    className="inline-flex items-center gap-1.5 font-medium text-slate-700 hover:text-slate-900 whitespace-nowrap shrink-0"
                  >
                    {copiedHtml ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-700" />
                        <span className="text-emerald-700">Copied HTML</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy HTML</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Editable Headline & Slug */}
              <div className="p-6 space-y-5">
                {article.extractedStories &&
                  article.extractedStories.length > 1 && (
                    <div className="border border-[#DDE1E7] border-l-4 border-l-[#B51F2B] rounded-r bg-[#F6F7F9] p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-bold text-[#172B4D]">
                            Individual Stories Detected in Bulletin ({article.extractedStories.length} separate articles)
                          </h3>
                          <p className="text-xs text-[#697386]">
                            Auto-picked the strongest Bilaspur news angle below. Click any other story to draft it as its own separate article.
                          </p>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 gap-2 max-h-56 overflow-y-auto pr-1">
                        {article.extractedStories.map((st) => {
                          const isCurrent =
                            article.selectedStoryTitle === st.headlineHint;
                          return (
                            <div
                              key={`${st.index}-${st.headlineHint}`}
                              className={`flex items-center justify-between gap-3 p-2.5 rounded border text-xs ${
                                isCurrent
                                  ? 'bg-white border-[#B51F2B]'
                                  : 'bg-[#FBFCFD] border-[#DDE1E7]'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-[#172B4D] truncate">
                                  #{st.index} · {st.headlineHint}
                                </div>
                                <div className="text-[#697386] mt-0.5 truncate">
                                  {st.location} · {st.category} · Score{' '}
                                  {st.editorialScore}/100
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={generating}
                                onClick={() =>
                                  onGenerateArticle({
                                    language,
                                    tone,
                                    category: st.category || category,
                                    wordCount,
                                    useSearchGrounding,
                                    writerEngine,
                                    selectedStory: st,
                                    preExtractedStories:
                                      article.extractedStories,
                                  })
                                }
                                className={`px-2.5 py-1.5 rounded font-semibold whitespace-nowrap shrink-0 transition-colors ${
                                  isCurrent
                                    ? 'bg-[#172B4D] text-white'
                                    : 'bg-white text-[#B51F2B] border border-[#B51F2B] hover:bg-[#B51F2B] hover:text-white'
                                }`}
                              >
                                {isCurrent ? 'Active Draft' : 'Draft This Story'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                <div className="space-y-3 pb-5 border-b border-[#DDE1E7]">
                  <div>
                    <label className="block text-xs font-medium text-[#697386] mb-1">
                      Article Headline
                    </label>
                    <input
                      type="text"
                      value={article.headline}
                      onChange={(e) =>
                        onUpdateArticle({
                          ...article,
                          headline: e.target.value,
                        })
                      }
                      className="w-full text-xl font-bold font-serif text-[#172B4D] bg-transparent border border-[#DDE1E7] rounded-md px-3 py-2 focus:outline-none focus:border-[#B51F2B]"
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">
                        WordPress URL Slug
                      </label>
                      <input
                        type="text"
                        value={article.slug}
                        onChange={(e) =>
                          onUpdateArticle({
                            ...article,
                            slug: e.target.value,
                          })
                        }
                        className="w-full font-mono text-xs text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:bg-white focus:border-red-700"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">
                        Tags (comma-separated)
                      </label>
                      <input
                        type="text"
                        value={article.suggestedTags.join(', ')}
                        onChange={(e) =>
                          onUpdateArticle({
                            ...article,
                            suggestedTags: e.target.value
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean),
                          })
                        }
                        className="w-full text-xs text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:bg-white focus:border-red-700"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#697386] mb-1">
                      WordPress Excerpt / Meta Description
                    </label>
                    <textarea
                      rows={2}
                      value={article.excerpt}
                      onChange={(e) =>
                        onUpdateArticle({
                          ...article,
                          excerpt: e.target.value,
                          metaDescription: e.target.value,
                        })
                      }
                      className="w-full text-xs text-[#20242A] bg-[#FBFCFD] border border-[#DDE1E7] rounded-md px-3 py-2 focus:outline-none focus:bg-white focus:border-[#B51F2B]"
                    />
                  </div>

                  {seoAudit && (
                    <div className="mt-2 p-4 rounded-md border border-[#DDE1E7] bg-[#F6F7F9] space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Search className="w-4 h-4 text-[#B51F2B]" />
                          <span className="text-xs font-bold text-[#172B4D]">
                            Rank Math & Google News SEO
                          </span>
                        </div>
                        <span
                          className={`text-xs font-mono font-bold px-2 py-0.5 rounded border ${
                            seoAudit.score >= 85
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          SEO Score: {seoAudit.score}/100
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-medium text-[#697386] mb-1">
                            English Focus Keyword (SEO मुख्य कीवर्ड)
                          </label>
                          <input
                            type="text"
                            value={article.focusKeyword}
                            onChange={(e) =>
                              onUpdateArticle({
                                ...article,
                                focusKeyword: e.target.value,
                              })
                            }
                            className="w-full text-xs text-[#172B4D] font-medium bg-white border border-[#DDE1E7] rounded px-2.5 py-1.5 focus:outline-none focus:border-[#B51F2B]"
                          />
                        </div>
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-[11px] font-medium text-[#697386]">
                              SEO Title (Rank Math)
                            </label>
                            <span
                              className={`text-[10px] font-mono ${
                                (article.seoTitle || '').length > 60
                                  ? 'text-[#B51F2B] font-semibold'
                                  : 'text-[#697386]'
                              }`}
                            >
                              {(article.seoTitle || '').length}/60
                            </span>
                          </div>
                          <input
                            type="text"
                            value={article.seoTitle}
                            onChange={(e) =>
                              onUpdateArticle({
                                ...article,
                                seoTitle: e.target.value,
                              })
                            }
                            className="w-full text-xs text-[#172B4D] bg-white border border-[#DDE1E7] rounded px-2.5 py-1.5 focus:outline-none focus:border-[#B51F2B]"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-[11px] font-medium text-[#697386]">
                              SEO Meta Description
                            </label>
                            <span
                              className={`text-[10px] font-mono ${
                                (article.metaDescription || '').length > 158
                                  ? 'text-[#B51F2B] font-semibold'
                                  : 'text-[#697386]'
                              }`}
                            >
                              {(article.metaDescription || '').length}/156
                            </span>
                          </div>
                          <textarea
                            rows={2}
                            value={article.metaDescription}
                            onChange={(e) =>
                              onUpdateArticle({
                                ...article,
                                metaDescription: e.target.value,
                              })
                            }
                            className="w-full text-xs text-[#20242A] bg-white border border-[#DDE1E7] rounded px-2.5 py-1.5 focus:outline-none focus:border-[#B51F2B]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[#697386] mb-1">
                            Featured Image Alt Text (Google Images)
                          </label>
                          <textarea
                            rows={2}
                            value={article.imageAltText || ''}
                            onChange={(e) =>
                              onUpdateArticle({
                                ...article,
                                imageAltText: e.target.value,
                              })
                            }
                            className="w-full text-xs text-[#20242A] bg-white border border-[#DDE1E7] rounded px-2.5 py-1.5 focus:outline-none focus:border-[#B51F2B]"
                          />
                        </div>
                      </div>

                      <div className="p-3 bg-white border border-[#DDE1E7] rounded space-y-1">
                        <p className="text-[11px] text-[#697386] truncate">
                          https://localnews.developerbilaspur.in/{article.slug}/
                        </p>
                        <p className="text-sm font-semibold text-[#172B4D] leading-snug">
                          {seoAudit.seoTitle || article.headline}
                        </p>
                        <p className="text-xs text-[#3F4650] line-clamp-2 leading-relaxed">
                          {seoAudit.metaDesc}
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-0.5">
                        {seoAudit.checks.map((chk) => (
                          <div
                            key={chk.label}
                            className="flex items-center gap-1.5 text-[11px]"
                          >
                            <CheckCircle2
                              className={`w-3.5 h-3.5 shrink-0 ${
                                chk.ok ? 'text-emerald-700' : 'text-slate-300'
                              }`}
                            />
                            <span
                              className={
                                chk.ok ? 'text-[#20242A]' : 'text-[#697386]'
                              }
                            >
                              {chk.label}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Body Content Tabs */}
                {previewMode === 'preview' && (
                  <div className="space-y-6">
                    <SafeArticlePreview html={article.articleHtml} />

                    {article.keyFacts.length > 0 && (
                      <div className="pt-4 border-t border-slate-200">
                        <h4 className="text-xs font-semibold text-slate-700 mb-2">
                          Key Verified Takeaways
                        </h4>
                        <ul className="space-y-1.5 text-sm text-slate-700 list-disc pl-5">
                          {article.keyFacts.map((fact, idx) => (
                            <li key={idx}>{fact}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {groundingSources.length > 0 && (
                      <div className="pt-4 border-t border-slate-200">
                        <h4 className="text-xs font-semibold text-slate-700 mb-2">
                          Search Grounding References
                        </h4>
                        <div className="space-y-1">
                          {groundingSources.map((src, i) => (
                            <a
                              key={i}
                              href={src.uri}
                              target="_blank"
                              rel="noreferrer"
                              className="flex items-center gap-1.5 text-xs text-red-700 hover:underline truncate"
                            >
                              <ExternalLink className="w-3 h-3 shrink-0" />
                              <span className="truncate">{src.title}</span>
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {previewMode === 'html' && (
                  <textarea
                    rows={16}
                    value={article.articleHtml}
                    onChange={(e) =>
                      onUpdateArticle({
                        ...article,
                        articleHtml: e.target.value,
                      })
                    }
                    className="w-full p-4 font-mono text-xs bg-slate-950 text-slate-100 rounded-lg border border-slate-800 focus:outline-none leading-relaxed"
                  />
                )}

                {previewMode === 'transcript' && (
                  <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
                    {article.cleanedTranscript}
                  </div>
                )}

                {previewMode === 'social' && (
                  <div className="space-y-5">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold text-slate-700">
                          WhatsApp Channel Breaking Bulletin
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopySocial('wa', article.whatsappAlert || '')
                          }
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900"
                        >
                          {copiedSocial === 'wa' ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-700" />
                              <span className="text-emerald-700">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy WhatsApp Text</span>
                            </>
                          )}
                        </button>
                      </div>
                      <textarea
                        rows={4}
                        value={article.whatsappAlert || ''}
                        onChange={(e) =>
                          onUpdateArticle({
                            ...article,
                            whatsappAlert: e.target.value,
                          })
                        }
                        className="w-full p-3 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-red-700"
                      />
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold text-slate-700">
                          Telegram Channel Summary
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopySocial('tg', article.telegramAlert || '')
                          }
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900"
                        >
                          {copiedSocial === 'tg' ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-700" />
                              <span className="text-emerald-700">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy Telegram Text</span>
                            </>
                          )}
                        </button>
                      </div>
                      <textarea
                        rows={4}
                        value={article.telegramAlert || ''}
                        onChange={(e) =>
                          onUpdateArticle({
                            ...article,
                            telegramAlert: e.target.value,
                          })
                        }
                        className="w-full p-3 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-red-700"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
