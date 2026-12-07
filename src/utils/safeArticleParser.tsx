import React from 'react';

interface StatCard {
  value: string;
  label: string;
  pct?: number;
}

interface ArticleBlock {
  type:
    | 'lead'
    | 'highlights'
    | 'stats'
    | 'bg'
    | 'faq'
    | 'advisory'
    | 'h2'
    | 'p'
    | 'blockquote'
    | 'ul';
  text?: string;
  title?: string;
  items?: string[];
  stats?: StatCard[];
  faqPairs?: Array<{ q: string; a: string }>;
}

function stripTags(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function findClosingDivIndex(html: string, openTagEnd: number): number {
  let depth = 1;
  const tagRegex = /<\/?div\b[^>]*>/gi;
  tagRegex.lastIndex = openTagEnd;
  let m: RegExpExecArray | null;
  while ((m = tagRegex.exec(html)) !== null) {
    if (m[0].startsWith('</')) {
      depth--;
      if (depth === 0) {
        return m.index;
      }
    } else {
      depth++;
    }
  }
  return html.length;
}

export function parseArticleHtmlToBlocks(html: string): ArticleBlock[] {
  const blocks: ArticleBlock[] = [];
  let cursor = 0;

  const openRegex =
    /<p\s+class="lnb-lede"[^>]*>([\s\S]*?)<\/p>|<div\s+class="(lnb-keypoints|lnb-stats|lnb-context|lnb-faq|lnb-reader|lnb-lead-box|lnb-highlights-box|lnb-stat-box|lnb-bg-box|lnb-advisory-box)"[^>]*>|<(h2|p|blockquote|ul)(?:\s[^>]*)?>([\s\S]*?)<\/\3>/gi;

  while (cursor < html.length) {
    openRegex.lastIndex = cursor;
    const match = openRegex.exec(html);
    if (!match) break;

    if (match[1] !== undefined) {
      const text = stripTags(match[1]);
      if (text) blocks.push({ type: 'lead', text });
      cursor = openRegex.lastIndex;
      continue;
    }

    if (match[2] !== undefined) {
      const cls = match[2];
      const openEnd = openRegex.lastIndex;
      const closeStart = findClosingDivIndex(html, openEnd);
      const inner = html.slice(openEnd, closeStart);
      cursor = Math.min(html.length, closeStart + 6);

      if (cls === 'lnb-lead-box') {
        const text = stripTags(inner);
        if (text) blocks.push({ type: 'lead', text });
      } else if (cls === 'lnb-keypoints' || cls === 'lnb-highlights-box') {
        const titleMatch = inner.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i);
        const items = Array.from(inner.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi))
          .map((m) => stripTags(m[1]))
          .filter(Boolean);
        if (items.length > 0) {
          blocks.push({
            type: 'highlights',
            title: titleMatch ? stripTags(titleMatch[1]) : 'मुख्य बिंदु',
            items,
          });
        }
      } else if (cls === 'lnb-stats' || cls === 'lnb-stat-box') {
        const stats: StatCard[] = [];
        const statCardRegex =
          /<div\s+class="lnb-stat"[^>]*>([\s\S]*?)(?=<div\s+class="lnb-stat"|$)/gi;
        const cardMatches = Array.from(inner.matchAll(statCardRegex));
        if (cardMatches.length > 0) {
          for (const cm of cardMatches) {
            const cardInner = cm[1];
            const valMatch = cardInner.match(
              /<span\s+class="lnb-stat-value"[^>]*>([\s\S]*?)<\/span>/i
            );
            const lblMatch = cardInner.match(
              /<span\s+class="lnb-stat-label"[^>]*>([\s\S]*?)<\/span>/i
            );
            const pctMatch = cardInner.match(/width:\s*(\d+)%/i);
            if (valMatch) {
              stats.push({
                value: stripTags(valMatch[1]),
                label: lblMatch ? stripTags(lblMatch[1]) : '',
                pct: pctMatch ? Number(pctMatch[1]) : undefined,
              });
            }
          }
        } else {
          const valMatch = inner.match(
            /<span\s+class="lnb-stat-value"[^>]*>([\s\S]*?)<\/span>/i
          );
          const lblMatch = inner.match(
            /<span\s+class="lnb-stat-label"[^>]*>([\s\S]*?)<\/span>/i
          );
          const pctMatch = inner.match(/width:\s*(\d+)%/i);
          if (valMatch) {
            stats.push({
              value: stripTags(valMatch[1]),
              label: lblMatch ? stripTags(lblMatch[1]) : '',
              pct: pctMatch ? Number(pctMatch[1]) : undefined,
            });
          }
        }
        if (stats.length > 0) {
          blocks.push({ type: 'stats', stats });
        }
      } else if (cls === 'lnb-context' || cls === 'lnb-bg-box') {
        const h3Match = inner.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i);
        const paras = Array.from(inner.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)).map(
          (m) => stripTags(m[1])
        );
        blocks.push({
          type: 'bg',
          title: h3Match ? stripTags(h3Match[1]) : paras[0] || 'पृष्ठभूमि',
          text: h3Match ? paras[0] || stripTags(inner) : paras[1] || stripTags(inner),
        });
      } else if (cls === 'lnb-faq') {
        const h3Match = inner.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i);
        const qMatches = Array.from(
          inner.matchAll(/<h4[^>]*>([\s\S]*?)<\/h4>\s*<p[^>]*>([\s\S]*?)<\/p>/gi)
        );
        const faqPairs = qMatches
          .map((m) => ({ q: stripTags(m[1]), a: stripTags(m[2]) }))
          .filter((item) => item.q && item.a);
        if (faqPairs.length > 0) {
          blocks.push({
            type: 'faq',
            title: h3Match ? stripTags(h3Match[1]) : 'मुख्य सवाल-जवाब',
            faqPairs,
          });
        }
      } else if (cls === 'lnb-reader' || cls === 'lnb-advisory-box') {
        const h3Match = inner.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i);
        const paras = Array.from(inner.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)).map(
          (m) => stripTags(m[1])
        );
        blocks.push({
          type: 'advisory',
          title: h3Match ? stripTags(h3Match[1]) : paras[0] || 'पाठकों के लिए',
          text: h3Match ? paras[0] || stripTags(inner) : paras[1] || stripTags(inner),
        });
      }
      continue;
    }

    const tag = match[3].toLowerCase() as 'h2' | 'p' | 'blockquote' | 'ul';
    const inner = match[4];
    cursor = openRegex.lastIndex;

    if (tag === 'ul') {
      const items = Array.from(inner.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi))
        .map((m) => stripTags(m[1]))
        .filter(Boolean);
      if (items.length > 0) {
        blocks.push({ type: 'ul', items });
      }
    } else {
      const text = stripTags(inner);
      if (text) {
        blocks.push({ type: tag, text });
      }
    }
  }

  if (blocks.length === 0 && html.trim()) {
    const fallbackParagraphs = html
      .split(/\n{2,}/)
      .map((line) => stripTags(line))
      .filter(Boolean);
    for (const text of fallbackParagraphs) {
      blocks.push({ type: 'p', text });
    }
  }

  return blocks;
}

export function SafeArticlePreview({ html }: { html: string }) {
  const blocks = parseArticleHtmlToBlocks(html);

  if (blocks.length === 0) {
    return (
      <p className="text-sm text-[#697386]">
        No article body available yet.
      </p>
    );
  }

  return (
    <div className="space-y-4 text-[#20242A] leading-relaxed">
      {blocks.map((block, index) => {
        if (block.type === 'lead') {
          return (
            <p
              key={index}
              className="px-4 py-3.5 bg-[#EFF2F5] border-b-2 border-[#B51F2B] text-[16px] font-bold text-[#172B4D] leading-[1.75]"
            >
              {block.text}
            </p>
          );
        }
        if (block.type === 'highlights' && block.items) {
          return (
            <div
              key={index}
              className="border-l-4 border-[#B51F2B] bg-[#EFF2F5] px-4 py-3.5 space-y-2"
            >
              <h3 className="text-base font-bold text-[#172B4D] font-serif">
                {block.title || 'मुख्य बिंदु'}
              </h3>
              <ul className="space-y-1.5 text-sm text-[#2C3238] list-disc pl-5 marker:text-[#B51F2B]">
                {block.items.map((item, idx) => {
                  const colonIdx = item.indexOf(':');
                  if (colonIdx > 2 && colonIdx < 70) {
                    return (
                      <li key={idx}>
                        <strong className="text-[#172B4D]">
                          {item.slice(0, colonIdx + 1)}
                        </strong>{' '}
                        {item.slice(colonIdx + 1).trim()}
                      </li>
                    );
                  }
                  return <li key={idx}>{item}</li>;
                })}
              </ul>
            </div>
          );
        }
        if (block.type === 'stats' && block.stats && block.stats.length > 0) {
          return (
            <div
              key={index}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
            >
              {block.stats.map((st, idx) => (
                <div
                  key={idx}
                  className="border border-[#DDE1E7] border-t-[3px] border-t-[#172B4D] rounded px-4 py-3 bg-white text-center"
                >
                  <div className="text-xl font-bold text-[#B51F2B] font-serif tabular-nums">
                    {st.value}
                  </div>
                  {st.label && (
                    <div className="text-xs text-[#697386] mt-1 leading-snug">
                      {st.label}
                    </div>
                  )}
                  {typeof st.pct === 'number' && (
                    <div className="h-1.5 mt-2.5 rounded-full bg-[#EFF2F5] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#B51F2B] to-[#E4572E]"
                        style={{ width: `${st.pct}%` }}
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          );
        }
        if (block.type === 'h2') {
          return (
            <h2
              key={index}
              className="border-l-4 border-[#B51F2B] pl-3 text-xl font-bold font-serif text-[#172B4D] pt-1"
            >
              {block.text}
            </h2>
          );
        }
        if (block.type === 'bg') {
          return (
            <div
              key={index}
              className="bg-white border border-[#DDE1E7] rounded px-4 py-3.5 space-y-1.5"
            >
              <h3 className="text-base font-bold font-serif text-[#172B4D]">
                {block.title}
              </h3>
              <p className="text-sm text-[#3F4650] leading-relaxed">{block.text}</p>
            </div>
          );
        }
        if (block.type === 'faq' && block.faqPairs) {
          return (
            <div
              key={index}
              className="bg-white border border-[#DDE1E7] border-t-[3px] border-t-[#B51F2B] rounded px-4 py-3.5 space-y-2.5"
            >
              <h3 className="text-base font-bold font-serif text-[#172B4D]">
                {block.title || 'मुख्य सवाल-जवाब'}
              </h3>
              <div className="space-y-2.5">
                {block.faqPairs.map((item, idx) => (
                  <div
                    key={idx}
                    className="pt-2 border-t border-[#DDE1E7] first:pt-0 first:border-t-0"
                  >
                    <h4 className="text-sm font-bold text-[#172B4D]">
                      {item.q}
                    </h4>
                    <p className="text-sm text-[#3F4650] leading-relaxed mt-0.5">
                      {item.a}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          );
        }
        if (block.type === 'advisory') {
          return (
            <div
              key={index}
              className="bg-white border border-[#DDE1E7] border-l-4 border-l-[#172B4D] rounded px-4 py-3.5 space-y-1.5"
            >
              <h3 className="text-base font-bold font-serif text-[#172B4D]">
                {block.title}
              </h3>
              <p className="text-sm text-[#3F4650] leading-relaxed">{block.text}</p>
            </div>
          );
        }
        if (block.type === 'blockquote') {
          return (
            <blockquote
              key={index}
              className="border-l-4 border-[#B51F2B] bg-[#EFF2F5] px-4 py-3 italic text-sm text-[#20242A]"
            >
              {block.text}
            </blockquote>
          );
        }
        if (block.type === 'ul' && block.items) {
          return (
            <ul
              key={index}
              className="list-disc pl-5 space-y-1 text-sm text-[#2C3238] marker:text-[#B51F2B]"
            >
              {block.items.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          );
        }
        return (
          <p key={index} className="text-[15px] text-[#20242A] leading-[1.8]">
            {block.text}
          </p>
        );
      })}
    </div>
  );
}
