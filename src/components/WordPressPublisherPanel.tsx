import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Send,
  PlugZap,
  Globe,
  Copy,
  Check,
} from 'lucide-react';
import type {
  GeneratedArticle,
  PublishRecord,
  WordPressCategory,
  WordPressCredentials,
  YouTubeVideo,
} from '../types';

interface WordPressPublisherPanelProps {
  article: GeneratedArticle | null;
  selectedVideo: YouTubeVideo | null;
  credentials: WordPressCredentials;
  categories: WordPressCategory[];
  connectedUser: string | null;
  publishHistory: PublishRecord[];
  onUpdateCredentials: (creds: WordPressCredentials) => void;
  onConnectionSuccess: (user: string, categories: WordPressCategory[]) => void;
  onPublishSuccess: (record: PublishRecord) => void;
  onGoToStudio: () => void;
}

const BEAT_SYNONYMS: Array<[string[], string[]]> = [
  [['बिलासपुर', 'bilaspur'], ['bilaspur', 'बिलासपुर', 'sarkanda', 'vyapar vihar', 'bilha', 'takhatpur', 'masturi', 'मस्तूरी', 'सरकंडा', 'तखतपुर', 'बिल्हा', 'कोटा', 'रतनपुर', 'सीपत', 'चकरभाठा']],
  [['छत्तीसगढ़', 'chhattisgarh'], ['chhattisgarh', 'छत्तीसगढ़', 'cg', 'raipur', 'रायपुर', 'दुर्ग', 'भिलाई', 'कोरबा', 'रायगढ़']],
  [['अपराध', 'crime'], ['crime', 'police', 'अपराध', 'पुलिस', 'arrest', 'गिरफ्तार', 'हत्या', 'चोरी', 'चक्काजाम', 'हंगामा', 'एफआईआर']],
  [['राजनीति', 'politics'], ['politics', 'bjp', 'congress', 'राजनीति', 'चुनाव', 'भाजपा', 'कांग्रेस', 'सरपंच', 'मुख्यमंत्री', 'विधानसभा']],
  [['शिक्षा', 'education'], ['education', 'school', 'college', 'शिक्षा', 'स्कूल', 'कॉलेज', 'छात्र', 'परीक्षा', 'विश्वविद्यालय']],
  [['रोज़गार', 'रोजगार', 'jobs'], ['job', 'jobs', 'recruitment', 'रोज़गार', 'रोजगार', 'भर्ती', 'नौकरी']],
  [['स्वास्थ्य', 'health'], ['health', 'hospital', 'स्वास्थ्य', 'अस्पताल', 'डॉक्टर', 'पीलिया', 'दवा', 'मरीज']],
  [['व्यापार', 'business'], ['business', 'market', 'bank', 'व्यापार', 'बाजार', 'बैंक']],
  [['खेल', 'sports'], ['sports', 'cricket', 'खेल', 'क्रिकेट', 'मैच']],
  [['मनोरंजन', 'entertainment'], ['entertainment', 'cinema', 'मनोरंजन', 'फिल्म']],
  [['देश', 'national', 'india'], ['देश', 'national', 'india', 'दिल्ली', 'सुप्रीम कोर्ट', 'लोकसभा', 'केंद्र सरकार']],
  [['दुनिया', 'world', 'international'], ['दुनिया', 'world', 'international', 'अमेरिका', 'रूस', 'यूक्रेन']],
];

function containsWordToken(text: string, term: string): boolean {
  const clean = term.trim().toLowerCase();
  if (!clean) return false;
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(
    `(?<![\\u0900-\\u097Fa-z0-9])${escaped}(?![\\u0900-\\u097Fa-z0-9])`,
    'iu'
  ).test(text);
}

export function WordPressPublisherPanel({
  article,
  selectedVideo,
  credentials,
  categories,
  connectedUser,
  publishHistory,
  onUpdateCredentials,
  onConnectionSuccess,
  onPublishSuccess,
  onGoToStudio,
}: WordPressPublisherPanelProps) {
  const [testing, setTesting] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [lastPublishedLink, setLastPublishedLink] = useState<string | null>(null);
  const [copiedBulletin, setCopiedBulletin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [postStatus, setPostStatus] = useState<'draft' | 'publish' | 'pending'>(
    'draft'
  );
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<number[]>([]);
  const [uploadFeaturedImage, setUploadFeaturedImage] = useState(true);
  const [editFeaturedImage, setEditFeaturedImage] = useState(true);
  const [includeVideoEmbed, setIncludeVideoEmbed] = useState(false);

  useEffect(() => {
    if (!article || categories.length === 0) return;
    const suggestedLower = (article.suggestedCategory || '').trim().toLowerCase();
    const headlineLower = (article.headline || '').trim().toLowerCase();

    const matchesCategory = (cat: WordPressCategory, text: string): boolean => {
      const catName = cat.name.trim().toLowerCase();
      if (!catName || catName === 'uncategorized') return false;
      if (containsWordToken(text, catName)) return true;
      for (const [keys, terms] of BEAT_SYNONYMS) {
        if (
          keys.some((k) => containsWordToken(catName, k)) &&
          terms.some((term) => containsWordToken(text, term))
        ) {
          return true;
        }
      }
      return false;
    };

    const matchedIds: number[] = [];
    const pushUnique = (id: number) => {
      if (!matchedIds.includes(id) && matchedIds.length < 2) {
        matchedIds.push(id);
      }
    };

    if (suggestedLower) {
      for (const cat of categories) {
        if (matchesCategory(cat, suggestedLower)) {
          pushUnique(cat.id);
          break;
        }
      }
    }

    if (matchedIds.length < 2 && headlineLower) {
      for (const cat of categories) {
        if (matchedIds.length >= 2) break;
        if (matchesCategory(cat, headlineLower)) {
          pushUnique(cat.id);
        }
      }
    }

    if (matchedIds.length > 0) {
      setSelectedCategoryIds(matchedIds.slice(0, 2));
    }
  }, [article, categories]);

  const handleTestConnection = async (e: React.FormEvent) => {
    e.preventDefault();
    setTesting(true);
    setError(null);
    setStatusMessage(null);
    try {
      const resp = await fetch('/api/wordpress/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(credentials),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Connection failed');
      }
      onConnectionSuccess(data.user.name, data.categories || []);
      setStatusMessage(
        `Connected as ${data.user.name} via ${
          data.authMethod === 'wp_login_cookie'
            ? 'WordPress Login Session'
            : 'Application Password'
        }. Loaded ${(data.categories || []).length} WordPress categories.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connection failed');
    } finally {
      setTesting(false);
    }
  };

  const handlePublish = async () => {
    if (!article) return;
    setPublishing(true);
    setError(null);
    setStatusMessage(null);
    setLastPublishedLink(null);
    try {
      const resp = await fetch('/api/wordpress/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...credentials,
          title: article.headline,
          content: article.articleHtml,
          excerpt: article.excerpt,
          slug: article.slug,
          seoTitle: article.seoTitle,
          metaDescription: article.metaDescription,
          focusKeyword: article.focusKeyword,
          secondaryKeywords: article.secondaryKeywords || [],
          imageAltText: article.imageAltText,
          seoScore: article.seoScore,
          status: postStatus,
          categoryIds: selectedCategoryIds,
          tagNames: article.suggestedTags,
          thumbnailUrl: selectedVideo?.thumbnail,
          videoUrl: selectedVideo?.url,
          editFeaturedImage,
          categoryLabel: article.suggestedCategory,
          photoSearchQuery: article.photoSearchQuery,
          uploadFeaturedImage,
          includeVideoEmbed,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'WordPress publish failed');
      }
      onPublishSuccess({
        id: data.post.id,
        title: data.post.title,
        link: data.post.link,
        status: data.post.status,
        publishedAt: new Date().toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
        }),
        siteUrl: credentials.siteUrl,
        videoId: selectedVideo?.videoId,
        featuredMediaId: data.post.featuredMediaId,
      });
      setLastPublishedLink(data.post.link);
      setStatusMessage(
        `Post #${data.post.id} created as "${data.post.status}" on WordPress${
          data.post.featuredMediaId
            ? ` with featured image #${data.post.featuredMediaId}`
            : ''
        }${data.post.rankMathSynced ? ' + Rank Math SEO synced' : ''}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Publish failed');
    } finally {
      setPublishing(false);
    }
  };

  const handleCopyBulletinWithLink = async () => {
    if (!article) return;
    const baseText =
      article.whatsappAlert || `${article.headline}\n\n${article.excerpt}`;
    const fullText = lastPublishedLink
      ? `${baseText}\n\nपूरी खबर पढ़ें: ${lastPublishedLink}`
      : baseText;
    await navigator.clipboard.writeText(fullText);
    setCopiedBulletin(true);
    setTimeout(() => setCopiedBulletin(false), 1800);
  };

  const toggleCategory = (id: number) => {
    setSelectedCategoryIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#DDE1E7] border-t-[3px] border-t-[#172B4D] rounded-lg p-6">
        <h1 className="text-2xl font-bold tracking-tight text-[#172B4D] font-serif">
          03. WordPress REST Publisher
        </h1>
        <p className="text-sm text-[#697386] mt-1">
          Push your Bilaspur news article to WordPress with automatic 1024×576 featured banner upload, YouTube embed, and category matching.
        </p>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
          <p className="text-sm text-red-800">{error}</p>
        </div>
      )}

      {statusMessage && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            <p className="text-sm text-emerald-900">{statusMessage}</p>
          </div>
          {article && (
            <button
              type="button"
              onClick={handleCopyBulletinWithLink}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-900 bg-white border border-emerald-300 rounded-lg hover:bg-emerald-100/50 whitespace-nowrap shrink-0"
            >
              {copiedBulletin ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Bulletin Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy WhatsApp Bulletin + Link</span>
                </>
              )}
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* WordPress Connection Form */}
        <form
          onSubmit={handleTestConnection}
          className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900">
              WordPress Site Credentials
            </h2>
            {connectedUser && (
              <span className="text-xs font-medium text-emerald-700">
                Connected · {connectedUser}
              </span>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              WordPress Site URL
            </label>
            <input
              type="url"
              required
              value={credentials.siteUrl}
              onChange={(e) =>
                onUpdateCredentials({ ...credentials, siteUrl: e.target.value })
              }
              placeholder="https://localnews.developerbilaspur.in"
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-red-700"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              WordPress Username
            </label>
            <input
              type="text"
              required
              value={credentials.username}
              onChange={(e) =>
                onUpdateCredentials({
                  ...credentials,
                  username: e.target.value,
                })
              }
              placeholder="editor_admin"
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-red-700"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#20242A] mb-1">
              WordPress Password / Application Password
            </label>
            <input
              type="password"
              required
              value={credentials.appPassword}
              onChange={(e) =>
                onUpdateCredentials({
                  ...credentials,
                  appPassword: e.target.value,
                })
              }
              placeholder="WP login password or xxxx xxxx xxxx xxxx"
              className="w-full px-3 py-2 font-mono text-sm bg-white border border-[#DDE1E7] rounded-md text-[#172B4D] placeholder:text-[#697386] focus:outline-none focus:border-[#B51F2B]"
            />
            <p className="text-xs text-[#697386] mt-1.5">
              Supports your regular WordPress Dashboard password as well as 24-character Application Passwords (Users → Profile → Application Passwords).
            </p>
          </div>

          <button
            type="submit"
            disabled={testing}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#172B4D] rounded-md hover:bg-[#10203b] transition-colors disabled:opacity-50"
          >
            <PlugZap className="w-4 h-4" />
            <span>
              {testing ? 'Testing Connection...' : 'Test Connection & Load Categories'}
            </span>
          </button>
        </form>

        {/* Active Article Dispatch Panel */}
        <div className="lg:col-span-7 bg-white border border-[#DDE1E7] rounded-lg p-6 space-y-5">
          <h2 className="text-base font-bold text-[#172B4D]">
            Publish Queue Item
          </h2>

          {!article ? (
            <div className="py-8 text-center space-y-3 border border-dashed border-[#DDE1E7] rounded-md">
              <Globe className="w-7 h-7 text-[#697386] mx-auto" />
              <p className="text-sm text-[#697386]">
                No drafted article in memory yet. Generate one in the Gemini Article Studio first.
              </p>
              <button
                type="button"
                onClick={onGoToStudio}
                className="px-4 py-2 text-sm font-medium text-white bg-[#B51F2B] rounded-md hover:bg-[#961822] transition-colors"
              >
                Open Article Studio
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="p-4 bg-[#F6F7F9] border border-[#DDE1E7] rounded-md space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-[#697386] font-mono">
                    /{article.slug}
                  </p>
                  <span className="text-[11px] font-mono font-semibold text-[#172B4D]">
                    Focus: {article.focusKeyword}
                    {typeof article.seoScore === 'number'
                      ? ` • SEO ${article.seoScore}/100`
                      : ''}
                  </span>
                </div>
                <h3 className="text-lg font-bold font-serif text-[#172B4D]">
                  {article.headline}
                </h3>
                <p className="text-xs text-[#3F4650] leading-relaxed">
                  {article.metaDescription || article.excerpt}
                </p>
                <p className="text-xs text-[#697386] pt-1">
                  Tags: {article.suggestedTags.join(' · ')}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Post Status
                  </label>
                  <select
                    value={postStatus}
                    onChange={(e) =>
                      setPostStatus(
                        e.target.value as 'draft' | 'publish' | 'pending'
                      )
                    }
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-red-700"
                  >
                    <option value="draft">Save as Draft (Recommended)</option>
                    <option value="pending">Pending Editorial Review</option>
                    <option value="publish">Publish Immediately</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    WordPress Categories
                  </label>
                  {categories.length === 0 ? (
                    <p className="text-xs text-slate-500 py-2">
                      Test connection to load site categories (defaults to Uncategorized).
                    </p>
                  ) : (
                    <div className="max-h-28 overflow-y-auto border border-slate-200 rounded-lg p-2 space-y-1">
                      {categories.map((cat) => (
                        <label
                          key={cat.id}
                          className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={selectedCategoryIds.includes(cat.id)}
                            onChange={() => toggleCategory(cat.id)}
                            className="rounded border-slate-300 text-red-700"
                          />
                          <span>{cat.name}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {selectedVideo && (
                <div className="flex flex-col gap-2.5 pt-1">
                  <div className="flex flex-col sm:flex-row gap-4">
                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={uploadFeaturedImage}
                        onChange={(e) => setUploadFeaturedImage(e.target.checked)}
                        className="rounded border-slate-300 text-red-700 focus:ring-red-700"
                      />
                      <span>Upload YouTube thumbnail as Featured Image</span>
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeVideoEmbed}
                        onChange={(e) => setIncludeVideoEmbed(e.target.checked)}
                        className="rounded border-slate-300 text-red-700 focus:ring-red-700"
                      />
                      <span>Embed YouTube player at end of post</span>
                    </label>
                  </div>
                  {uploadFeaturedImage && (
                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editFeaturedImage}
                        onChange={(e) => setEditFeaturedImage(e.target.checked)}
                        className="rounded border-slate-300 text-red-700 focus:ring-red-700"
                      />
                      <span>
                        Generate 1200×675 Local News Bilaspur editorial featured banner
                      </span>
                    </label>
                  )}
                </div>
              )}

              <button
                type="button"
                disabled={
                  publishing ||
                  !credentials.siteUrl ||
                  !credentials.username ||
                  !credentials.appPassword
                }
                onClick={handlePublish}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#B51F2B] rounded-md hover:bg-[#961822] transition-colors disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                <span>
                  {publishing
                    ? 'Sending to WordPress...'
                    : `Send Post to WordPress (${postStatus})`}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Publish History Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">
            Session Publish Log
          </h2>
          <span className="text-xs text-slate-500 tabular-nums">
            {publishHistory.length} published
          </span>
        </div>
        {publishHistory.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Articles dispatched to WordPress during this session will appear here with direct post links.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="py-2.5 px-4">Post ID</th>
                  <th className="py-2.5 px-4">Headline</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Time</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {publishHistory.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-600 tabular-nums">
                      #{item.id}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900 max-w-md truncate">
                      {item.title}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-700 capitalize">
                      {item.status}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-500 tabular-nums">
                      {item.publishedAt}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <a
                        href={item.link}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:underline"
                      >
                        <span>View Post</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
