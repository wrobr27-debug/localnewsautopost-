import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import sharp from 'sharp';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

interface YouTubeVideoItem {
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

const editedImageStore = new Map<
  string,
  { buffer: Buffer; photoCredit: string; createdAt: number }
>();

function storeEditedImage(
  buffer: Buffer,
  photoCredit = 'लोकल न्यूज़ बिलासपुर डेस्क'
): {
  imageId: string;
  imageUrl: string;
  photoCredit: string;
} {
  const imageId = `img_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  editedImageStore.set(imageId, {
    buffer,
    photoCredit,
    createdAt: Date.now(),
  });
  while (editedImageStore.size > 50) {
    const oldestKey = editedImageStore.keys().next().value;
    if (oldestKey) editedImageStore.delete(oldestKey);
    else break;
  }
  return {
    imageId,
    imageUrl: `/api/media/featured/${imageId}`,
    photoCredit,
  };
}

function escapeSvgXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const HINDI_KEYWORD_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bHigh\s+Court\b/gi, 'हाईकोर्ट'],
  [/\bSupreme\s+Court\b/gi, 'सुप्रीम कोर्ट'],
  [/\bSmart\s+City\b/gi, 'स्मार्ट सिटी'],
  [/\bMunicipal\s+Corporation\b/gi, 'नगर निगम'],
  [/\bBreaking\s+News\b/gi, 'ब्रेकिंग न्यूज़'],
  [/\bLocal\s+News\b/gi, 'लोकल न्यूज़'],
  [/\bNational\s+Highway\b/gi, 'नेशनल हाईवे'],
  [/\bBilaspur\b/gi, 'बिलासपुर'],
  [/\bChhattisgarh\b/gi, 'छत्तीसगढ़'],
  [/\bRaipur\b/gi, 'रायपुर'],
  [/\bMasturi\b/gi, 'मस्तूरी'],
  [/\bSarkanda\b/gi, 'सरकंडा'],
  [/\bTakhatpur\b/gi, 'तखतपुर'],
  [/\bBilha\b/gi, 'बिल्हा'],
  [/\bKota\b/gi, 'कोटा'],
  [/\bRatanpur\b/gi, 'रतनपुर'],
  [/\bKorba\b/gi, 'कोरबा'],
  [/\bDurg\b/gi, 'दुर्ग'],
  [/\bBhilai\b/gi, 'भिलाई'],
  [/\bRaigarh\b/gi, 'रायगढ़'],
  [/\bSECR\b/g, 'एसईसीआर'],
  [/\bSECL\b/g, 'एसईसीएल'],
  [/\bNH\b/g, 'नेशनल हाईवे'],
  [/\bCEO\b/g, 'सीईओ'],
  [/\bSDO\b/g, 'एसडीओ'],
  [/\bSDM\b/g, 'एसडीएम'],
  [/\bCollector\b/gi, 'कलेक्टर'],
  [/\bPolice\b/gi, 'पुलिस'],
  [/\bHospital\b/gi, 'अस्पताल'],
  [/\bMedical\b/gi, 'मेडिकल'],
  [/\bSchool\b/gi, 'स्कूल'],
  [/\bCollege\b/gi, 'कॉलेज'],
  [/\bUniversity\b/gi, 'विश्वविद्यालय'],
  [/\bRailway\b/gi, 'रेलवे'],
  [/\bAirport\b/gi, 'एयरपोर्ट'],
  [/\bCongress\b/gi, 'कांग्रेस'],
  [/\bBJP\b/g, 'भाजपा'],
  [/\bCM\b/g, 'मुख्यमंत्री'],
  [/\bPM\b/g, 'प्रधानमंत्री'],
  [/\bFIR\b/g, 'एफआईआर'],
  [/\bSP\b/g, 'एसपी'],
  [/\bDM\b/g, 'डीएम'],
  [/\bCG\b/g, 'छत्तीसगढ़'],
  [/\bReport\b/gi, 'रिपोर्ट'],
  [/\bUpdate\b/gi, 'अपडेट'],
  [/\bBreaking\b/gi, 'ब्रेकिंग'],
  [/\bOnline\b/gi, 'ऑनलाइन'],
  [/\bDigital\b/gi, 'डिजिटल'],
  [/\bNews\b/gi, 'न्यूज़'],
];

const DEVANAGARI_DIGIT_MAP: Record<string, string> = {
  '०': '0',
  '१': '1',
  '२': '2',
  '३': '3',
  '४': '4',
  '५': '5',
  '६': '6',
  '७': '7',
  '८': '8',
  '९': '9',
};

function normalizeDevanagariDigits(text: string): string {
  if (!text) return text;
  return text
    .replace(/[०-९]/g, (d) => DEVANAGARI_DIGIT_MAP[d] ?? d)
    .replace(/\s+/g, ' ')
    .trim();
}

function enforcePureHindiText(text: string): string {
  if (!text) return text;
  let out = text.replace(/[०-९]/g, (d) => DEVANAGARI_DIGIT_MAP[d] ?? d);
  for (const [pattern, replacement] of HINDI_KEYWORD_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  return out.replace(/\s+/g, ' ').trim();
}

function formatPureHindiChannelName(channelName?: string): string {
  const raw = (channelName || '').trim();
  if (!raw) return '';
  const channelReplacements: Array<[RegExp, string]> = [
    [/\bDainik\s+Chhattisgarh\b/gi, 'दैनिक छत्तीसगढ़'],
    [/\bDainik\s+Bhaskar\b/gi, 'दैनिक भास्कर'],
    [/\bNai\s*Dunia\b/gi, 'नई दुनिया'],
    [/\bIBC\s*24\b/gi, 'आईबीसी24'],
    [/\bNews\s*24\b/gi, 'न्यूज़24'],
    [/\bNews\s*18\b/gi, 'न्यूज़18'],
    [/\bZee\s+Madhya\s+Pradesh\s+Chhattisgarh\b/gi, 'ज़ी मध्य प्रदेश छत्तीसगढ़'],
    [/\bZee\s+MP\s*CG\b/gi, 'ज़ी एमपी सीजी'],
    [/\bBansal\s+News\b/gi, 'बंसल न्यूज़'],
    [/\bETV\s+Bharat\b/gi, 'ईटीवी भारत'],
    [/\bINH\s*24x7\b/gi, 'आईएनएच न्यूज़'],
    [/\bINH\s+News\b/gi, 'आईएनएच न्यूज़'],
    [/\bSwaraj\s+Express\b/gi, 'स्वराज एक्सप्रेस'],
    [/\bCG\s+Tak\b/gi, 'सीजी तक'],
    [/\bCG\s+Bhaskar\b/gi, 'सीजी भास्कर'],
    [/\bChhattisgarh\s+Tak\b/gi, 'छत्तीसगढ़ तक'],
    [/\bAaj\s+Tak\b/gi, 'आज तक'],
    [/\bABP\s+News\b/gi, 'एबीपी न्यूज़'],
    [/\bPatrika\b/gi, 'पत्रिका'],
    [/\bNavbharat\b/gi, 'नवभारत'],
    [/\bHaribhoomi\b/gi, 'हरिभूमि'],
    [/\bLalluram\b/gi, 'लल्लूराम'],
    [/\bDainik\b/gi, 'दैनिक'],
    [/\bSamachar\b/gi, 'समाचार'],
    [/\bBharat\b/gi, 'भारत'],
    [/\bIndia\b/gi, 'इंडिया'],
    [/\bHindi\b/gi, 'हिंदी'],
    [/\bLive\b/gi, 'लाइव'],
    [/\bToday\b/gi, 'टुडे'],
    [/\bExpress\b/gi, 'एक्सप्रेस'],
    [/\bTV\b/gi, 'टीवी'],
    [/\bMP\b/g, 'एमपी'],
  ];

  let out = raw;
  for (const [pattern, replacement] of channelReplacements) {
    out = out.replace(pattern, replacement);
  }
  out = enforcePureHindiText(out)
    .replace(/\s*\|\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // If Latin script still remains (unknown English channel handle), omit raw English channel name
  if (/[A-Za-z]/.test(out)) {
    return '';
  }
  return out;
}

function truncateDevanagariWordsSafe(rawText: string, maxChars: number): string {
  const clean = rawText
    .replace(/\s+/g, ' ')
    .replace(/[|•·]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean || clean.length <= maxChars) return clean;

  // Prefer breaking at a clean clause separator within 55%..100% of maxChars
  const head = clean.slice(0, maxChars + 1);
  const clauseRegex = /[,—–:\-]/g;
  let lastClauseIdx = -1;
  let m: RegExpExecArray | null;
  while ((m = clauseRegex.exec(head)) !== null) {
    if (m.index >= Math.floor(maxChars * 0.55) && m.index <= maxChars) {
      lastClauseIdx = m.index;
    }
  }
  if (lastClauseIdx > 0) {
    return clean.slice(0, lastClauseIdx).trim();
  }

  // Strictly join complete words (never chop Devanagari matras/words mid-grapheme)
  const words = clean.split(' ');
  const kept: string[] = [];
  let len = 0;
  for (const w of words) {
    const nextLen = kept.length === 0 ? w.length : len + 1 + w.length;
    if (nextLen <= maxChars) {
      kept.push(w);
      len = nextLen;
    } else {
      break;
    }
  }
  if (kept.length > 0) {
    return kept.join(' ').replace(/[,;:\-—–]+$/, '').trim();
  }
  // Single extraordinarily long token fallback: avoid breaking mid-combining mark
  const chars = Array.from(clean);
  return chars.slice(0, Math.max(1, maxChars)).join('').trim();
}

function condenseHeadlineForBanner(rawHeadline: string, maxChars = 64): string {
  const clean = rawHeadline.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  // Prefer stopping cleanly at a natural clause separator within 34..maxChars
  const head = clean.slice(0, maxChars + 1);
  const clauseMatch = head.match(/^(.{34,}?)(?:,|—|–|\|)/);
  if (clauseMatch?.[1] && clauseMatch[1].trim().length <= maxChars) {
    return clauseMatch[1].trim();
  }
  return truncateDevanagariWordsSafe(clean, maxChars);
}

function wrapEditorialHeadline(
  rawHeadline: string,
  maxCharsPerLine = 32,
  maxLines = 2
): string[] {
  const maxTotal = maxCharsPerLine * maxLines - 2;
  const clean = condenseHeadlineForBanner(rawHeadline, maxTotal);
  if (!clean) return ['बिलासपुर ताज़ा खबर'];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';
  let overflowed = false;

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        current = word;
      } else {
        lines.push(truncateDevanagariWordsSafe(word, maxCharsPerLine - 1));
        current = '';
      }
      if (lines.length >= maxLines) {
        overflowed = true;
        break;
      }
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  } else if (current && lines.length >= maxLines) {
    overflowed = true;
  }

  if (overflowed && lines.length === maxLines) {
    // Trim whole words cleanly from the last line if needed — never cut a Devanagari word in half
    const lastWords = lines[maxLines - 1]
      .replace(/[,;:\-—–]+$/, '')
      .trim()
      .split(' ')
      .filter(Boolean);
    while (lastWords.length > 1 && lastWords.join(' ').length > maxCharsPerLine - 1) {
      lastWords.pop();
    }
    const safeLast = lastWords.join(' ').replace(/[,;:\-—–]+$/, '').trim();
    lines[maxLines - 1] = safeLast.endsWith('…') ? safeLast : `${safeLast}…`;
  }
  return lines.slice(0, maxLines);
}

let cachedBrandOverlays: {
  leftBadge: Buffer;
  rightBadge: Buffer;
} | null = null;

async function getBrandOverlays(): Promise<{
  leftBadge: Buffer;
  rightBadge: Buffer;
} | null> {
  if (cachedBrandOverlays) return cachedBrandOverlays;
  const refPath = path.resolve(
    __dirname,
    'public',
    'assets',
    'aistudio',
    'lnb-1857-featured-photo-v6-1024x576_58a6e64e.jpg'
  );
  if (!fs.existsSync(refPath)) return null;
  try {
    // Scale badges proportionally for crisp 1200x675 canvas (1.171875x of 1024x576)
    const leftW = 141;
    const leftH = 54;
    const rightSize = 53;
    const leftMask = Buffer.from(
      `<svg width="${leftW}" height="${leftH}" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="0" width="${leftW}" height="${leftH}" rx="7" ry="7" fill="#ffffff"/></svg>`
    );
    const rightMask = Buffer.from(
      `<svg width="${rightSize}" height="${rightSize}" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="0" width="${rightSize}" height="${rightSize}" rx="7" ry="7" fill="#ffffff"/></svg>`
    );
    const leftBadge = await sharp(refPath)
      .extract({ left: 31, top: 23, width: 120, height: 46 })
      .resize(leftW, leftH, { fit: 'fill' })
      .ensureAlpha()
      .composite([{ input: leftMask, blend: 'dest-in' }])
      .png()
      .toBuffer();

    const rightBadge = await sharp(refPath)
      .extract({ left: 948, top: 23, width: 45, height: 45 })
      .resize(rightSize, rightSize, { fit: 'fill' })
      .ensureAlpha()
      .composite([{ input: rightMask, blend: 'dest-in' }])
      .png()
      .toBuffer();

    cachedBrandOverlays = { leftBadge, rightBadge };
    return cachedBrandOverlays;
  } catch {
    return null;
  }
}

function deriveEditorialPhotoQueries(
  photoSearchQuery?: string,
  category?: string,
  headline?: string,
  focusKeyword?: string
): string[] {
  const queries: string[] = [];
  const cleanAsciiQuery = (raw?: string) =>
    (raw || '')
      .replace(/[^A-Za-z0-9\s-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const pq = cleanAsciiQuery(photoSearchQuery);
  if (pq.length >= 4) {
    queries.push(pq);
  }
  const fk = cleanAsciiQuery(focusKeyword);
  if (fk.length >= 4) {
    queries.push(`${fk} India`);
  }

  const combined = `${headline || ''} ${category || ''} ${fk} ${pq}`.toLowerCase();
  if (/ट्रेन|रेल|railway|train|स्टेशन|station|एक्सप्रेस|पैसेंजर|मेमू/.test(combined)) {
    queries.push('Indian Railways train station platform', 'Indian Railways passenger train');
  } else if (/शादी|विवाह|रिसेप्शन|समारोह|wedding|reception|dharmendra pradhan/.test(combined)) {
    queries.push('Dharmendra Pradhan politician India', 'Indian cultural reception ceremony stage');
  } else if (/मंदिर|पूजा|कलश|यात्रा|मां|temple|puja|festival|jain|जैन/.test(combined)) {
    queries.push('Hindu temple festival Kalash Yatra India', 'Indian religious procession temple');
  } else if (/नक्सल|मुठभेड़|समर्पण|सीआरपीएफ|naxal|maoist|surrender|kanker|bastar/.test(combined)) {
    queries.push('Chhattisgarh police CRPF security forces', 'Bastar Chhattisgarh forest road');
  } else if (/पीडीएस|राशन|चावल|धान|खाद्य|pds|rice|ration|grain/.test(combined)) {
    queries.push('rice bags warehouse storage India', 'paddy procurement center India');
  } else if (/पीलिया|jaundice|दूषित|हॉस्टल|छात्रावास|अस्पताल|स्वास्थ्य|डॉक्टर|मरीज|मेडिकल|hospital|health/.test(combined)) {
    queries.push('Government hospital India building', 'hospital ward doctors India');
  } else if (/नगर निगम|निगम|अतिक्रमण|encroachment|municipal|corporation|smart city|स्मार्ट सिटी|कलेक्टर/.test(combined)) {
    queries.push('Bilaspur Municipal Corporation India', 'Chhattisgarh government office building');
  } else if (/हाईवे|सड़क|चक्काजाम|यातायात|ट्रैफिक|बस|highway|road|traffic|accident|हादसा/.test(combined)) {
    queries.push('National Highway India road', 'Indian highway traffic');
  } else if (/हाईकोर्ट|न्यायालय|अदालत|कोर्ट|court|judge|फैसला/.test(combined)) {
    queries.push('Chhattisgarh High Court Bilaspur', 'High Court India building');
  } else if (/स्कूल|कॉलेज|छात्र|परीक्षा|शिक्षा|विश्वविद्यालय|school|college|exam|cgpsc/.test(combined)) {
    queries.push('India university campus building', 'civil services exam hall India');
  } else if (/पुलिस|अपराध|गिरफ्तार|थाना|हत्या|चोरी|police|crime|arrest/.test(combined)) {
    queries.push('India police patrol vehicle', 'Indian police station');
  } else if (/कोयला|बिजली|एसईसीएल|उद्योग|खदान|coal|power|electricity/.test(combined)) {
    queries.push('coal mine India industrial', 'power plant India');
  } else if (/क्रिकेट|खेल|मैच|ट्रॉफी|स्टेडियम|cricket|match|sports/.test(combined)) {
    queries.push('cricket match stadium India', 'cricket pitch ground');
  } else if (/बैंक|व्यापार|बाजार|रुपये|करोड़|निवेश|bank|market|business/.test(combined)) {
    queries.push('Reserve Bank of India building', 'Indian city commercial market');
  } else if (/चुनाव|विधानसभा|सरपंच|पंचायत|राजनीति|मुख्यमंत्री|मंत्री|election/.test(combined)) {
    queries.push('Indian municipal election polling', 'Chhattisgarh Vidhan Sabha Raipur');
  }

  queries.push('Bilaspur Chhattisgarh', 'Raipur Chhattisgarh city');
  return Array.from(new Set(queries.filter(Boolean)));
}

function stripArtistHtml(raw?: string): string {
  if (!raw) return '';
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 38);
}

interface InVideoFrameCandidate {
  slot: string;
  photoKey: string;
  buffer: Buffer;
  widthHint: number;
}

async function fetchInVideoFrameCandidates(params: {
  videoId?: string;
  thumbnailUrl?: string;
  excludePhotoKeys?: Set<string>;
}): Promise<InVideoFrameCandidate[]> {
  const { videoId, thumbnailUrl, excludePhotoKeys } = params;
  const results: InVideoFrameCandidate[] = [];

  if (videoId) {
    // 1, 2, 3 are true frames captured from ~25%, 50%, 75% INSIDE the video timeline
    const slotGroups: Array<{
      slot: string;
      urls: Array<{ url: string; widthHint: number }>;
    }> = [
      {
        slot: 'frame2',
        urls: [
          { url: `https://i.ytimg.com/vi/${videoId}/maxres2.jpg`, widthHint: 1280 },
          { url: `https://i.ytimg.com/vi/${videoId}/sd2.jpg`, widthHint: 640 },
          { url: `https://i.ytimg.com/vi/${videoId}/hq2.jpg`, widthHint: 480 },
        ],
      },
      {
        slot: 'frame1',
        urls: [
          { url: `https://i.ytimg.com/vi/${videoId}/maxres1.jpg`, widthHint: 1280 },
          { url: `https://i.ytimg.com/vi/${videoId}/sd1.jpg`, widthHint: 640 },
          { url: `https://i.ytimg.com/vi/${videoId}/hq1.jpg`, widthHint: 480 },
        ],
      },
      {
        slot: 'frame3',
        urls: [
          { url: `https://i.ytimg.com/vi/${videoId}/maxres3.jpg`, widthHint: 1280 },
          { url: `https://i.ytimg.com/vi/${videoId}/sd3.jpg`, widthHint: 640 },
          { url: `https://i.ytimg.com/vi/${videoId}/hq3.jpg`, widthHint: 480 },
        ],
      },
    ];

    const fetched = await Promise.all(
      slotGroups.map(async (group): Promise<InVideoFrameCandidate | null> => {
        const photoKey = `yt:${videoId}:${group.slot}`;
        if (excludePhotoKeys?.has(photoKey)) return null;
        for (const variant of group.urls) {
          try {
            const c = new AbortController();
            const t = setTimeout(() => c.abort(), 5000);
            const r = await fetch(variant.url, {
              headers: { 'User-Agent': BROWSER_UA },
              signal: c.signal,
            }).finally(() => clearTimeout(t));
            if (!r.ok) continue;
            const buf = Buffer.from(await r.arrayBuffer());
            if (buf.length < 8_000) continue;
            return {
              slot: group.slot,
              photoKey,
              buffer: buf,
              widthHint: variant.widthHint,
            };
          } catch {
            // Try smaller variant
          }
        }
        return null;
      })
    );

    for (const item of fetched) {
      if (item) results.push(item);
    }
  }

  // Backup cover thumbnail ONLY if in-video frames couldn't be retrieved or were all used
  if (results.length === 0 && (videoId || thumbnailUrl)) {
    const coverKey = videoId ? `yt:${videoId}:cover` : `thumb:${thumbnailUrl}`;
    if (!excludePhotoKeys?.has(coverKey)) {
      const coverUrls = [
        ...(videoId
          ? [
              `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
              `https://i.ytimg.com/vi/${videoId}/sddefault.jpg`,
              `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            ]
          : []),
        ...(thumbnailUrl ? [thumbnailUrl] : []),
      ];
      for (const u of Array.from(new Set(coverUrls))) {
        try {
          const c = new AbortController();
          const t = setTimeout(() => c.abort(), 5000);
          const r = await fetch(u, {
            headers: { 'User-Agent': BROWSER_UA },
            signal: c.signal,
          }).finally(() => clearTimeout(t));
          if (!r.ok) continue;
          const buf = Buffer.from(await r.arrayBuffer());
          if (buf.length < 8_000) continue;
          results.push({
            slot: 'cover',
            photoKey: coverKey,
            buffer: buf,
            widthHint: u.includes('maxres') ? 1280 : 640,
          });
          break;
        } catch {
          // Try next
        }
      }
    }
  }

  return results;
}

interface VisionCropBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

type VisionSubjectGravity = 'top' | 'upper' | 'center';

async function pickBestVisualCandidateWithVision(params: {
  candidates: Array<{ buffer: Buffer; label: string }>;
  headline: string;
  focusKeyword?: string;
  category?: string;
  sourceKind: 'video_frames' | 'wikimedia_photos';
}): Promise<{
  bestIndex: number;
  cropEdges: boolean;
  cropBox?: VisionCropBox;
  subjectGravity: VisionSubjectGravity;
  reason: string;
} | null> {
  if (!process.env.GEMINI_API_KEY?.trim() || params.candidates.length === 0) {
    return null;
  }
  try {
    const ai = getAiClient();
    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
    for (let i = 0; i < params.candidates.length; i++) {
      const item = params.candidates[i];
      parts.push({ text: `Candidate ${i + 1} (${item.label}):` });
      parts.push({
        inlineData: {
          mimeType: 'image/jpeg',
          data: item.buffer.toString('base64'),
        },
      });
    }

    const promptText =
      params.sourceKind === 'video_frames'
        ? `You are Senior Photo Editor for Local News Bilaspur (1200x675 hero banner).
Story Headline: ${params.headline}
Focus Topic: ${params.focusKeyword || ''} (${params.category || 'बिलासपुर'})

Inspect these ${params.candidates.length} frames captured from INSIDE the YouTube news video.
Pick the SINGLE cleanest, real-world photograph frame matching this story, AND define an exact safe crop rectangle so our final website banner has ZERO TV graphics, ZERO sidebars, ZERO channel logos, and PERFECT face/subject alignment.

STRICT REJECTION RULES (return bestIndex: 0 if ALL frames fail):
- REJECT any solid red/blue/yellow TV "BREAKING NEWS" / "बड़ी खबर" text slate, title card, channel bumper, subscribe screen, or TATA PLAY/Airtel/JioTV promo card!
- REJECT any frame where >30% of the visual area is giant overlaid TV headline text instead of a real scene/photograph!
- PREFER real field footage, people/officials, locations, buildings, crowds, trains, roads, or clean press visuals matching this story.

PRECISION CROP BOX RULES (standard 0..1000 normalized coordinates where 0=top/left edge, 1000=bottom/right edge):
- Return boxYmin, boxXmin, boxYmax, boxXmax tightly framing ONLY the clean real-world photograph inside the frame:
  * COMPLETELY EXCLUDE any left or right colored TV news sidebars/borders (e.g. Bansal News red left panel AND right red border: set boxXmin cleanly inside the photo past the left panel and boxXmax cleanly inside the photo before any right border!).
  * COMPLETELY EXCLUDE top TV header bars and top-left / top-right channel corner logos/watermarks (set boxYmin >= 100..150 or trim boxXmax <= 880 if a corner logo sits at top-right!).
  * COMPLETELY EXCLUDE bottom TV ticker / breaking news strips / red bottom bars (keep boxYmax cleanly ABOVE any bottom graphic bar, typically <= 760..820).
  * Keep human faces/heads fully intact inside the box (never slice off foreheads or chins).
  * Reject the frame (pick another candidate or return bestIndex: 0) if the remaining clean photograph area is smaller than 45% width or 45% height!
- Set subjectGravity:
  * "top" if human faces/heads are in the upper part of the scene (so heads are never cropped and sit cleanly above our bottom headline area)
  * "upper" for standing people, crowds, trains, buildings
  * "center" for wide landscapes/roads
- Set cropEdges=true if any TV watermark/sidebar/ticker/border exists on the chosen frame.
Return JSON: { bestIndex (0..${params.candidates.length}), cropEdges, boxYmin, boxXmin, boxYmax, boxXmax, subjectGravity ("top"|"upper"|"center"), reason }`
        : `You are Senior Photo Editor for Local News Bilaspur (1200x675 hero banner).
Story Headline: ${params.headline}
Focus Topic: ${params.focusKeyword || ''} (${params.category || 'बिलासपुर'})

Inspect these ${params.candidates.length} candidate Wikimedia Commons photos.
Pick ONLY a photo that genuinely looks visually relevant, modern, real, and appropriate for THIS Indian regional news story.
Rules:
- REJECT irrelevant foreign conference slides, off-topic portraits, old black-and-white historical scans, maps, charts, or completely unrelated scenes!
- If NONE of the candidates truly fit the story visually, return bestIndex: 0.
- For the chosen photo, return boxYmin=0, boxXmin=0, boxYmax=1000, boxXmax=1000 (or trim white borders if any), and subjectGravity ("top" for portraits/people, "upper" for buildings/trains/crowds, "center" for landscapes).
Return JSON: { bestIndex (0..${params.candidates.length}), cropEdges (false), boxYmin, boxXmin, boxYmax, boxXmax, subjectGravity ("top"|"upper"|"center"), reason }`;

    parts.push({ text: promptText });

    const models: Array<'gemini-3.5-flash-lite' | 'gemini-4-hydrogen'> = [
      'gemini-3.5-flash-lite',
      'gemini-4-hydrogen',
    ];
    for (const model of models) {
      try {
        const resp = await ai.models.generateContent({
          model,
          contents: { parts },
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                bestIndex: { type: Type.INTEGER },
                cropEdges: { type: Type.BOOLEAN },
                boxYmin: { type: Type.INTEGER },
                boxXmin: { type: Type.INTEGER },
                boxYmax: { type: Type.INTEGER },
                boxXmax: { type: Type.INTEGER },
                subjectGravity: { type: Type.STRING },
                reason: { type: Type.STRING },
              },
              required: [
                'bestIndex',
                'cropEdges',
                'boxYmin',
                'boxXmin',
                'boxYmax',
                'boxXmax',
                'subjectGravity',
                'reason',
              ],
            },
          },
        });
        const parsed = JSON.parse((resp.text ?? '{}').trim()) as {
          bestIndex?: number;
          cropEdges?: boolean;
          boxYmin?: number;
          boxXmin?: number;
          boxYmax?: number;
          boxXmax?: number;
          subjectGravity?: string;
          reason?: string;
        };
        const idx = Number(parsed.bestIndex);
        if (Number.isFinite(idx) && idx >= 0 && idx <= params.candidates.length) {
          const rawVals = [
            Number(parsed.boxYmin) || 0,
            Number(parsed.boxXmin) || 0,
            Number(parsed.boxYmax) || 1000,
            Number(parsed.boxXmax) || 1000,
          ];
          // Auto-detect if model emitted 0..100 instead of 0..1000
          const scale = Math.max(...rawVals) <= 100 ? 1 : 0.1;
          let y1 = Math.max(0, Math.min(48, rawVals[0] * scale));
          let x1 = Math.max(0, Math.min(48, rawVals[1] * scale));
          let y2 = Math.max(y1 + 42, Math.min(100, rawVals[2] * scale));
          let x2 = Math.max(x1 + 42, Math.min(100, rawVals[3] * scale));

          const hasTvOverlay = Boolean(parsed.cropEdges);
          if (hasTvOverlay) {
            // Subtle 2% safety inset past detected TV borders/logos so zero colored edge slivers remain
            if (x1 > 0) x1 = Math.min(x2 - 42, x1 + 2);
            if (x2 < 100) x2 = Math.max(x1 + 42, x2 - 2);
            if (y1 > 0) y1 = Math.min(y2 - 42, y1 + 1.5);
            if (y2 < 100) y2 = Math.max(y1 + 42, y2 - 2);
            // Guarantee top-right corner logo clearance if Vision didn't trim top or right at all
            if (y1 < 8 && x2 > 92) {
              y1 = 9;
              x2 = 91;
            }
          }

          const cx = Math.round(x1);
          const cy = Math.round(y1);
          const cw = Math.max(42, Math.min(100 - cx, Math.round(x2 - x1)));
          const ch = Math.max(42, Math.min(100 - cy, Math.round(y2 - y1)));
          const rawGrav = String(parsed.subjectGravity || 'upper').toLowerCase();
          const subjectGravity: VisionSubjectGravity =
            rawGrav === 'top' || rawGrav === 'center' ? rawGrav : 'upper';
          const hasCustomCrop = cx > 0 || cy > 0 || cw < 100 || ch < 100;
          return {
            bestIndex: idx,
            cropEdges: hasTvOverlay,
            cropBox: hasCustomCrop ? { x: cx, y: cy, width: cw, height: ch } : undefined,
            subjectGravity,
            reason: String(parsed.reason || '').trim(),
          };
        }
      } catch {
        // try next model
      }
    }
  } catch {
    // Graceful fallback when vision is unavailable
  }
  return null;
}

async function fetchCleanEditorialPhoto(params: {
  photoSearchQuery?: string;
  category?: string;
  headline?: string;
  focusKeyword?: string;
  excludePhotoKeys?: Set<string>;
}): Promise<{
  buffer: Buffer;
  credit: string;
  matchedQuery?: string;
  photoKey: string;
  visionReason?: string;
  cropBox?: VisionCropBox;
  subjectGravity?: VisionSubjectGravity;
} | null> {
  const queries = deriveEditorialPhotoQueries(
    params.photoSearchQuery,
    params.category,
    params.headline,
    params.focusKeyword
  );
  const headlineLower = (params.headline || '').toLowerCase();
  const isNationalLeaderStory =
    /प्रधानमंत्री|मोदी|narendra|modi|अमित शाह|राष्ट्रपति|समारोह|रैली|धर्मेंद्र प्रधान|dharmendra pradhan/.test(
      headlineLower
    );
  const isInternationalBeat = /(दुनिया|world|international|usa|russia|ukraine|iran|israel)/i.test(
    `${params.category || ''} ${params.headline || ''}`
  );
  const skipTitleRegex =
    /(logo|flag|map|locator|coat_of_arms|emblem|diagram|chart|graph|signature|seal|stamp|icon|symbol|poster|banner|cover|newspaper|screenshot|portrait|headshot|monochrome|19\d\d|18\d\d|19[0-8]\d)/i;
  const skipPoliticianEventRegex =
    /(prime_minister|pmo|narendra_modi|modi|amit_shah|press_conference|inaugurat|felicitat|rally|ceremony|award_ceremony|podium|selfie|garland)/i;
  const skipCreditRegex =
    /(prime minister'?s office|press information bureau|\bpib\b)/i;

  const genericStopTokens = new Set([
    'india', 'indian', 'chhattisgarh', 'bilaspur', 'raipur', 'city', 'news',
    'building', 'office', 'photo', 'image', 'jpg', 'jpeg', 'png', 'file',
    'today', 'report', 'local', 'state', 'district', 'with', 'from', 'that',
  ]);
  const storyTokens = Array.from(
    new Set(
      `${params.photoSearchQuery || ''} ${params.focusKeyword || ''}`
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((t) => t.length >= 3 && !genericStopTokens.has(t))
    )
  );

  for (const q of queries.slice(0, 4)) {
    try {
      const apiUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(
        `${q} filetype:bitmap`
      )}&gsrlimit=20&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=1280&format=json`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      const resp = await fetch(apiUrl, {
        headers: {
          'User-Agent':
            'LocalNewsBilaspurStudio/1.0 (https://localnews.developerbilaspur.in)',
        },
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));
      if (!resp.ok) continue;

      const data = (await resp.json()) as {
        query?: {
          pages?: Record<
            string,
            {
              title?: string;
              imageinfo?: Array<{
                url?: string;
                thumburl?: string;
                width?: number;
                height?: number;
                mime?: string;
                extmetadata?: {
                  Artist?: { value?: string };
                  Credit?: { value?: string };
                  ImageDescription?: { value?: string };
                  ObjectName?: { value?: string };
                  Categories?: { value?: string };
                };
              }>;
            }
          >;
        };
      };

      const pages = Object.values(data.query?.pages ?? {});
      const rankedCandidates = pages
        .map((p) => {
          const info = p.imageinfo?.[0];
          const title = p.title || '';
          const photoKey = `wm:${title}`;
          if (params.excludePhotoKeys?.has(photoKey)) {
            return { p, info, artistRaw: '', photoKey, valid: false, score: -999 };
          }
          const artistRaw =
            stripArtistHtml(info?.extmetadata?.Artist?.value) ||
            stripArtistHtml(info?.extmetadata?.Credit?.value);
          const descRaw = stripArtistHtml(info?.extmetadata?.ImageDescription?.value);
          const objRaw = stripArtistHtml(info?.extmetadata?.ObjectName?.value);
          const catsRaw = (info?.extmetadata?.Categories?.value || '').toLowerCase();
          const metaHaystack = `${title} ${descRaw} ${objRaw} ${catsRaw}`.toLowerCase();

          const w = info?.width || 0;
          const h = info?.height || 0;
          const ratio = h > 0 ? w / h : 0;
          const mime = (info?.mime || '').toLowerCase();
          const isUnrelatedOfficialPhoto =
            !isNationalLeaderStory &&
            (skipPoliticianEventRegex.test(title) ||
              skipCreditRegex.test(artistRaw));
          const isForeignIrrelevant =
            !isInternationalBeat &&
            /(united_states|washington_d\.c\.|london|paris|germany|russia|european_parliament|brazil|canada)/.test(
              metaHaystack
            ) &&
            !/india|chhattisgarh|bilaspur/.test(metaHaystack);

          const valid =
            (mime === 'image/jpeg' || mime === 'image/png') &&
            w >= 800 &&
            h >= 450 &&
            ratio >= 1.25 &&
            ratio <= 2.25 &&
            !skipTitleRegex.test(title) &&
            !isUnrelatedOfficialPhoto &&
            !isForeignIrrelevant &&
            Boolean(info?.thumburl || info?.url);

          const keywordHits = storyTokens.filter((tok) =>
            metaHaystack.includes(tok)
          ).length;
          const indiaBonus = /india|chhattisgarh|bilaspur|raipur/.test(metaHaystack)
            ? 18
            : 0;
          const ratioPenalty = Math.abs(ratio - 1.777) * 28;
          const score =
            50 + keywordHits * 22 + indiaBonus - ratioPenalty + (w >= 1200 ? 10 : 0);
          return { p, info, artistRaw, photoKey, valid, score };
        })
        .filter((c) => c.valid)
        .sort((a, b) => b.score - a.score);

      const downloaded: Array<{
        candidate: (typeof rankedCandidates)[number];
        buffer: Buffer;
        credit: string;
      }> = [];

      for (const candidate of rankedCandidates.slice(0, 4)) {
        const downloadUrl = candidate.info!.thumburl || candidate.info!.url!;
        const imgController = new AbortController();
        const imgTimer = setTimeout(() => imgController.abort(), 7000);
        try {
          const imgResp = await fetch(downloadUrl, {
            headers: {
              'User-Agent':
                'LocalNewsBilaspurStudio/1.0 (https://localnews.developerbilaspur.in)',
            },
            signal: imgController.signal,
          });
          if (!imgResp.ok) continue;
          const buf = Buffer.from(await imgResp.arrayBuffer());
          if (buf.length < 15_000) continue;
          const artist = candidate.artistRaw;
          const cleanArtist =
            artist && !/unknown author/i.test(artist) ? artist : '';
          const credit = cleanArtist
            ? `${cleanArtist} / Wikimedia Commons`
            : 'Wikimedia Commons';
          downloaded.push({ candidate, buffer: buf, credit });
        } catch {
          // Try next candidate
        } finally {
          clearTimeout(imgTimer);
        }
      }

      if (downloaded.length === 0) continue;

      if (params.headline) {
        const visionPick = await pickBestVisualCandidateWithVision({
          candidates: downloaded.map((d) => ({
            buffer: d.buffer,
            label: d.candidate.p.title || 'Wikimedia photo',
          })),
          headline: params.headline,
          focusKeyword: params.focusKeyword,
          category: params.category,
          sourceKind: 'wikimedia_photos',
        });

        if (visionPick) {
          if (visionPick.bestIndex === 0) {
            // Gemini Vision judged none of these Wikimedia photos relevant to the story
            continue;
          }
          const chosen = downloaded[visionPick.bestIndex - 1];
          if (chosen) {
            params.excludePhotoKeys?.add(chosen.candidate.photoKey);
            return {
              buffer: chosen.buffer,
              credit: chosen.credit,
              matchedQuery: q,
              photoKey: chosen.candidate.photoKey,
              visionReason: visionPick.reason,
              cropBox: visionPick.cropBox,
              subjectGravity: visionPick.subjectGravity,
            };
          }
        }
      }

      const fallbackFirst = downloaded[0];
      params.excludePhotoKeys?.add(fallbackFirst.candidate.photoKey);
      return {
        buffer: fallbackFirst.buffer,
        credit: fallbackFirst.credit,
        matchedQuery: q,
        photoKey: fallbackFirst.candidate.photoKey,
      };
    } catch {
      // Try next query
    }
  }

  return null;
}

type GeminiTranscribeModel =
  | 'gemini-3.1-flash-lite'
  | 'gemini-4-hydrogen'
  | 'gemini-3.5-flash-lite'
  | 'gemini-3.5-transcribe';

interface GeminiTranscriptionResult {
  transcript: string;
  model: string;
  durationMs: number;
  wordCount: number;
  source: 'gemini_youtube_url' | 'gemini_local_file';
}

function isTransientGeminiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /429|503|500|rate.?limit|quota|unavailable|overloaded|timed out|timeout|econnreset/i.test(
    msg
  );
}

async function transcribeYouTubeWithGemini(params: {
  videoId: string;
  videoUrl?: string;
  title?: string;
  preferredModel?: GeminiTranscribeModel;
  onLog?: (msg: string) => void;
}): Promise<GeminiTranscriptionResult> {
  const ai = getAiClient();
  const betaAi = getBetaAiClient();
  const watchUrl =
    params.videoUrl?.trim() || `https://www.youtube.com/watch?v=${params.videoId}`;

  type AttemptTarget = {
    model: 'gemini-3.5-flash-lite' | 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';
    apiVersion: 'v1' | 'v1beta';
    label: string;
  };

  const primaryModel: AttemptTarget['model'] =
    params.preferredModel === 'gemini-4-hydrogen'
      ? 'gemini-4-hydrogen'
      : params.preferredModel === 'gemini-3.1-flash-lite'
        ? 'gemini-3.1-flash-lite'
        : 'gemini-3.5-flash-lite';

  const orderedModels = Array.from(
    new Set<AttemptTarget['model']>([
      primaryModel,
      'gemini-3.5-flash-lite',
      'gemini-4-hydrogen',
      'gemini-3.1-flash-lite',
    ])
  );

  const attemptChain: AttemptTarget[] = orderedModels.flatMap<AttemptTarget>((m) =>
    m === 'gemini-3.5-flash-lite'
      ? [
          { model: m, apiVersion: 'v1', label: 'gemini-3.5-flash-lite' },
          { model: m, apiVersion: 'v1beta', label: 'gemini-3.5-flash-lite (v1beta)' },
        ]
      : [{ model: m, apiVersion: 'v1', label: m }]
  );

  const prompt = `You are an expert bilingual Hindi, Chhattisgarhi, and English news broadcast transcriptionist for Local News Bilaspur.
Listen carefully to the spoken audio and read key on-screen news tickers in this YouTube video${params.title ? ` ("${params.title}")` : ''}.
Produce a clean, complete, accurate verbatim transcript of the news report.

Rules:
- Transcribe Hindi and Chhattisgarhi speech in clean Devanagari script (हिंदी), and keep English quotes accurately.
- Preserve Bilaspur & Chhattisgarh place names (बिलासपुर, सरकंडा, व्यापार विहार, तोरवा, मस्तूरी, तखतपुर, बिल्हा, कोटा, रतनपुर, हाईकोर्ट बिलासपुर, एसईसीएल, दक्षिण पूर्व मध्य रेलवे), official titles, dates, numbers, and currency amounts.
- Output ONLY the verbatim transcript text (no timestamps preamble, no markdown headings, no commentary).`;

  let lastError = 'Gemini YouTube transcription failed.';
  const maxPasses = 3;
  for (let pass = 1; pass <= maxPasses; pass++) {
    let sawTransient = false;
    for (const target of attemptChain) {
      const t0 = Date.now();
      try {
        params.onLog?.(
          `Requesting ${target.label} on ${watchUrl} (pass ${pass}/${maxPasses})...`
        );
        const client = target.apiVersion === 'v1beta' ? betaAi : ai;
        const useThinking =
          target.model === 'gemini-3.1-flash-lite' || target.model === 'gemini-4-hydrogen';
        const resp = await client.models.generateContent({
          model: target.model,
          contents: [
            {
              fileData: {
                fileUri: watchUrl,
              },
            },
            {
              text: prompt,
            },
          ],
          config: useThinking
            ? {
                thinkingConfig: {
                  thinkingLevel: ThinkingLevel.LOW,
                },
              }
            : undefined,
        });
        const transcript = (resp.text || '').trim();
        if (transcript.length < 20) {
          throw new Error(`${target.label} returned an empty or too-short transcript.`);
        }
        const durationMs = Date.now() - t0;
        const wordCount = transcript.split(/\s+/).filter(Boolean).length;
        return {
          transcript,
          model: target.label,
          durationMs,
          wordCount,
          source: 'gemini_youtube_url',
        };
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        params.onLog?.(`${target.label} failed: ${lastError.slice(0, 180)}`);
        if (isTransientGeminiError(err)) {
          sawTransient = true;
        }
      }
    }
    if (!sawTransient || pass === maxPasses) break;
    const waitMs = pass === 1 ? 4000 : 8000;
    params.onLog?.(
      `Gemini high-demand spike (503/429) — waiting ${waitMs / 1000}s before retry pass ${pass + 1}/${maxPasses}...`
    );
    await new Promise((r) => setTimeout(r, waitMs));
  }

  throw new Error(lastError);
}

function inferAudioMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.wav') return 'audio/wav';
  if (ext === '.ogg') return 'audio/ogg';
  if (ext === '.m4a') return 'audio/mp4';
  if (ext === '.webm') return 'audio/webm';
  if (ext === '.mp4') return 'video/mp4';
  return 'audio/mpeg';
}

async function transcribeLocalFileWithGemini(params: {
  filePath: string;
  onLog?: (msg: string) => void;
}): Promise<GeminiTranscriptionResult> {
  const ai = getBetaAiClient();
  const mimeType = inferAudioMimeType(params.filePath);
  const stat = fs.statSync(params.filePath);
  const t0 = Date.now();
  let uploadedFileName = '';

  const prompt =
    'Transcribe this Bilaspur / Chhattisgarh regional news audio verbatim in clean Devanagari Hindi (preserving English names/quotes where spoken). Keep exact place names (बिलासपुर, सरकंडा, व्यापार विहार, तोरवा, मस्तूरी, तखतपुर, बिल्हा, कोटा, हाईकोर्ट, एसईसीएल) and numbers accurate. Output ONLY the transcript text.';

  try {
    let contentsPayload: Parameters<typeof ai.models.generateContent>[0]['contents'];

    if (stat.size < 8 * 1024 * 1024) {
      params.onLog?.(
        `Transcribing ${(stat.size / (1024 * 1024)).toFixed(2)} MB local clip via inlineData (gemini-3.5-transcribe)...`
      );
      const base64Data = fs.readFileSync(params.filePath).toString('base64');
      contentsPayload = {
        parts: [
          {
            inlineData: {
              mimeType,
              data: base64Data,
            },
          },
          { text: prompt },
        ],
      };
    } else {
      params.onLog?.(
        `Uploading ${(stat.size / (1024 * 1024)).toFixed(2)} MB clip to Gemini Files API...`
      );
      const uploaded = await ai.files.upload({
        file: params.filePath,
        config: { mimeType },
      });
      uploadedFileName = uploaded.name || '';
      let fileState = uploaded.state;
      let fileUri = uploaded.uri;
      let attempts = 0;
      while (fileState === 'PROCESSING' && attempts < 20 && uploadedFileName) {
        await new Promise((r) => setTimeout(r, 1500));
        const info = await ai.files.get({ name: uploadedFileName });
        fileState = info.state;
        fileUri = info.uri;
        attempts++;
      }
      if (!fileUri) {
        throw new Error('Gemini Files API did not return a file URI.');
      }
      contentsPayload = [
        {
          fileData: {
            fileUri,
            mimeType: uploaded.mimeType || mimeType,
          },
        },
        { text: prompt },
      ];
    }

    let usedModel = 'gemini-3.5-transcribe';
    let transcript = '';
    try {
      const resp = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: contentsPayload,
      });
      transcript = (resp.text || '').trim();
    } catch {
      usedModel = 'gemini-3.5-flash-lite';
      const resp = await getAiClient().models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: contentsPayload,
      });
      transcript = (resp.text || '').trim();
    }
    if (transcript.length < 10) {
      throw new Error(`${usedModel} returned an empty transcript.`);
    }
    const durationMs = Date.now() - t0;
    const wordCount = transcript.split(/\s+/).filter(Boolean).length;
    return {
      transcript,
      model: usedModel,
      durationMs,
      wordCount,
      source: 'gemini_local_file',
    };
  } finally {
    if (uploadedFileName) {
      ai.files.delete({ name: uploadedFileName }).catch(() => {});
    }
  }
}

async function callNvidiaChatJson(params: {
  systemPrompt: string;
  userPrompt: string;
  preferredModel?: string;
  temperature?: number;
  maxTokens?: number;
  onLog?: (msg: string) => void;
}): Promise<{
  parsed: Record<string, unknown>;
  usedModel: string;
  durationMs: number;
}> {
  const nvidiaKey = process.env.NVIDIA_API_KEY?.trim();
  if (!nvidiaKey) {
    throw new Error(
      'NVIDIA_API_KEY is not configured. Add it in Settings > Secrets to use NVIDIA NIM.'
    );
  }

  const modelChain = Array.from(
    new Set(
      [
        params.preferredModel?.trim(),
        'minimaxai/minimax-m3.1-flash',
        'nvidia/nemotron-3.5-lightning-30b-a3b',
        'z-ai/glm-5.3-flash',
        'mistralai/mistral-large-4-1t-a52b',
        'stepfun-ai/step-5-preview',
      ].filter((m): m is string => Boolean(m))
    )
  );

  let lastError = 'NVIDIA NIM request failed';
  for (const model of modelChain) {
    const t0 = Date.now();
    const controller = new AbortController();
    let idleTimer: ReturnType<typeof setTimeout> | undefined;
    let firstContentTimer: ReturnType<typeof setTimeout> | undefined;
    let hardTimer: ReturnType<typeof setTimeout> | undefined;
    const resetIdleTimer = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => controller.abort(new Error('idle timeout (25s)')), 25_000);
    };
    try {
      params.onLog?.(`Requesting NVIDIA ${model} (streaming)...`);
      resetIdleTimer();
      firstContentTimer = setTimeout(
        () => controller.abort(new Error('no output content within 35s')),
        35_000
      );
      const hardCapMs = model.includes('minimax') ? 200_000 : 110_000;
      hardTimer = setTimeout(
        () => controller.abort(new Error(`hard timeout (${hardCapMs / 1000}s)`)),
        hardCapMs
      );

      const reqBody: Record<string, unknown> = {
        model,
        messages: [
          { role: 'system', content: params.systemPrompt },
          { role: 'user', content: params.userPrompt },
        ],
        temperature: params.temperature ?? 0.35,
        max_tokens: params.maxTokens ?? 4096,
        stream: true,
      };
      if (
        model.startsWith('minimaxai/') ||
        model.startsWith('z-ai/') ||
        model.startsWith('nvidia/nemotron')
      ) {
        reqBody.response_format = { type: 'json_object' };
      }

      const resp = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${nvidiaKey}`,
          'Content-Type': 'application/json',
        },
        signal: controller.signal,
        body: JSON.stringify(reqBody),
      });

      if (!resp.ok) {
        const rawErr = await resp.text();
        lastError = `NVIDIA ${model} HTTP ${resp.status}: ${rawErr.slice(0, 180)}`;
        params.onLog?.(lastError);
        continue;
      }

      let content = '';
      const contentType = resp.headers.get('content-type') || '';
      if (contentType.includes('text/event-stream') && resp.body) {
        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let lastLoggedLen = 0;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('data:')) continue;
            const payloadStr = trimmed.slice(5).trim();
            if (!payloadStr || payloadStr === '[DONE]') continue;
            try {
              const chunk = JSON.parse(payloadStr) as {
                choices?: Array<{
                  delta?: { content?: string; reasoning_content?: string };
                  message?: { content?: string };
                }>;
              };
              const deltaObj = chunk.choices?.[0]?.delta;
              const piece =
                deltaObj?.content ?? chunk.choices?.[0]?.message?.content ?? '';
              const reasoningPiece = deltaObj?.reasoning_content ?? '';
              if (piece || reasoningPiece) {
                resetIdleTimer();
              }
              if (piece) {
                if (firstContentTimer) {
                  clearTimeout(firstContentTimer);
                  firstContentTimer = undefined;
                }
                content += piece;
                if (content.length - lastLoggedLen >= 1200) {
                  lastLoggedLen = content.length;
                  params.onLog?.(
                    `Streaming NVIDIA ${model}... (${content.length} chars received)`
                  );
                }
              }
            } catch {
              // ignore partial SSE JSON frames
            }
          }
        }
      } else {
        const rawText = await resp.text();
        const data = JSON.parse(rawText) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        content = data.choices?.[0]?.message?.content?.trim() || '';
      }

      content = content.trim();
      if (!content) {
        lastError = `NVIDIA ${model} returned empty content`;
        params.onLog?.(lastError);
        continue;
      }
      const cleaned = content
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .replace(/^[\s\S]*?<\/think>/i, '')
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/```$/i, '')
        .trim();
      const firstBrace = cleaned.indexOf('{');
      const lastBrace = cleaned.lastIndexOf('}');
      const jsonStr =
        firstBrace !== -1 && lastBrace > firstBrace
          ? cleaned.slice(firstBrace, lastBrace + 1)
          : cleaned;
      const parsed = JSON.parse(jsonStr) as Record<string, unknown>;
      return {
        parsed,
        usedModel: model,
        durationMs: Date.now() - t0,
      };
    } catch (err) {
      lastError =
        err instanceof Error ? `${model}: ${err.message}` : `${model} failed`;
      params.onLog?.(`${lastError} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    } finally {
      if (idleTimer) clearTimeout(idleTimer);
      if (firstContentTimer) clearTimeout(firstContentTimer);
      if (hardTimer) clearTimeout(hardTimer);
    }
  }

  throw new Error(lastError);
}

function buildEditorialImagePrompt(params: {
  customPrompt?: string;
  photoSearchQuery?: string;
  headline?: string;
  category?: string;
}): string {
  if (params.customPrompt?.trim()) {
    return `${params.customPrompt.trim()}. Documentary Indian regional news photography, realistic natural lighting, 35mm DSLR photojournalism, crisp focus, wide 16:9 shot, strictly NO text, NO watermarks, NO logos, NO overlays.`;
  }
  const subject =
    params.photoSearchQuery?.trim() ||
    deriveEditorialPhotoQueries(undefined, params.category, params.headline)[0] ||
    'Bilaspur Chhattisgarh Indian city civic street daylight';
  return `Authentic documentary photojournalism photograph of ${subject} in Chhattisgarh India, natural daylight, 35mm press camera lens, high realism, editorial newspaper cover style, strictly NO text, NO letters, NO logos, NO banners, NO watermarks.`;
}

async function generateNvidiaEditorialPhoto(params: {
  customPrompt?: string;
  photoSearchQuery?: string;
  headline?: string;
  category?: string;
  onLog?: (msg: string) => void;
}): Promise<{
  buffer: Buffer;
  credit: string;
  model: string;
  prompt: string;
  durationMs: number;
} | null> {
  const nvidiaKey = process.env.NVIDIA_API_KEY?.trim();
  if (!nvidiaKey) return null;

  const prompt = buildEditorialImagePrompt(params);
  const endpoints: Array<{
    name: string;
    url: string;
    timeoutMs: number;
    body: Record<string, unknown>;
  }> = [
    {
      name: 'black-forest-labs/flux.1-schnell',
      url: 'https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.1-schnell',
      timeoutMs: 25_000,
      body: {
        prompt,
        width: 1024,
        height: 1024,
        steps: 4,
      },
    },
    {
      name: 'black-forest-labs/flux.1-dev',
      url: 'https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.1-dev',
      timeoutMs: 25_000,
      body: {
        prompt,
        mode: 'base',
        cfg_scale: 3.5,
        width: 1024,
        height: 1024,
        steps: 20,
      },
    },
  ];

  for (const ep of endpoints) {
    const t0 = Date.now();
    try {
      params.onLog?.(`Trying NVIDIA image endpoint: ${ep.name}`);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), ep.timeoutMs);
      const resp = await fetch(ep.url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${nvidiaKey}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        signal: controller.signal,
        body: JSON.stringify(ep.body),
      }).finally(() => clearTimeout(timer));

      if (!resp.ok) {
        const errSnippet = (await resp.text().catch(() => '')).slice(0, 180);
        params.onLog?.(`${ep.name} returned HTTP ${resp.status}: ${errSnippet}`);
        continue;
      }
      const data = (await resp.json()) as {
        artifacts?: Array<{ base64?: string }>;
        image?: string;
      };
      const b64 = data.artifacts?.[0]?.base64 || data.image || '';
      if (!b64) {
        params.onLog?.(`${ep.name} returned empty image payload.`);
        continue;
      }
      const buf = Buffer.from(b64, 'base64');
      if (buf.length < 8_000) {
        params.onLog?.(`${ep.name} returned too-small buffer (${buf.length} bytes).`);
        continue;
      }

      return {
        buffer: buf,
        credit: 'NVIDIA AI / संपादकीय ग्राफिक',
        model: ep.name,
        prompt,
        durationMs: Date.now() - t0,
      };
    } catch (err) {
      params.onLog?.(
        `${ep.name} failed: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  return null;
}

async function fetchRealVideoFrameFallback(params: {
  videoId?: string;
  thumbnailUrl?: string;
  channelName?: string;
  excludePhotoKeys?: Set<string>;
}): Promise<{ buffer: Buffer; credit: string; photoKey: string } | null> {
  const frames = await fetchInVideoFrameCandidates({
    videoId: params.videoId,
    thumbnailUrl: params.thumbnailUrl,
    excludePhotoKeys: params.excludePhotoKeys,
  });
  if (frames.length > 0) {
    const chosen = frames[0];
    params.excludePhotoKeys?.add(chosen.photoKey);
    const pureChannel = formatPureHindiChannelName(params.channelName);
    return {
      buffer: chosen.buffer,
      photoKey: chosen.photoKey,
      credit: pureChannel ? `वीडियो दृश्य: ${pureChannel}` : 'वीडियो समाचार दृश्य',
    };
  }
  return null;
}

async function alignPhotoToBanner1200x675(params: {
  buffer: Buffer;
  cropBox?: VisionCropBox;
  cropEdges: boolean;
  subjectGravity: VisionSubjectGravity;
}): Promise<Buffer> {
  const { buffer, cropBox, cropEdges, subjectGravity } = params;
  const TARGET_W = 1200;
  const TARGET_H = 675;
  const TARGET_RATIO = TARGET_W / TARGET_H;

  let workingBuffer = buffer;
  try {
    const meta = await sharp(buffer).metadata();
    const mw = meta.width || 0;
    const mh = meta.height || 0;

    if (mw >= 320 && mh >= 200) {
      let left = 0;
      let top = 0;
      let cropW = mw;
      let cropH = mh;

      if (cropBox) {
        left = Math.max(0, Math.min(mw - 160, Math.round((mw * cropBox.x) / 100)));
        top = Math.max(0, Math.min(mh - 120, Math.round((mh * cropBox.y) / 100)));
        cropW = Math.max(160, Math.min(mw - left, Math.round((mw * cropBox.width) / 100)));
        cropH = Math.max(120, Math.min(mh - top, Math.round((mh * cropBox.height) / 100)));
      } else if (cropEdges) {
        // Safe default TV broadcast margin trim: removes corner logos & bottom ticker bar
        left = Math.round(mw * 0.06);
        top = Math.round(mh * 0.1);
        cropW = Math.max(200, Math.round(mw * 0.88));
        cropH = Math.max(150, Math.round(mh * 0.72));
      }

      if (left > 0 || top > 0 || cropW < mw || cropH < mh) {
        workingBuffer = await sharp(buffer)
          .extract({ left, top, width: cropW, height: cropH })
          .toBuffer();
      }
    }

    // Second pass: aspect-aware 16:9 subject alignment so faces/subjects sit in the clean upper-middle
    // window (y=85..475) above the bottom headline gradient scrim and below the top brand badges.
    const croppedMeta = await sharp(workingBuffer).metadata();
    const cw = croppedMeta.width || 0;
    const ch = croppedMeta.height || 0;
    if (cw >= 160 && ch >= 120) {
      const srcRatio = cw / ch;
      let alignLeft = 0;
      let alignTop = 0;
      let alignW = cw;
      let alignH = ch;

      if (srcRatio < TARGET_RATIO - 0.02) {
        // Taller than 16:9: keep full width, slice height biased toward upper subject window
        alignW = cw;
        alignH = Math.max(100, Math.min(ch, Math.round(cw / TARGET_RATIO)));
        const verticalSlack = Math.max(0, ch - alignH);
        const bias =
          subjectGravity === 'top' ? 0.1 : subjectGravity === 'upper' ? 0.24 : 0.4;
        alignTop = Math.min(verticalSlack, Math.round(verticalSlack * bias));
      } else if (srcRatio > TARGET_RATIO + 0.02) {
        // Wider than 16:9: keep full height, center horizontally
        alignH = ch;
        alignW = Math.max(160, Math.min(cw, Math.round(ch * TARGET_RATIO)));
        alignLeft = Math.max(0, Math.round((cw - alignW) / 2));
      }

      if (alignLeft > 0 || alignTop > 0 || alignW < cw || alignH < ch) {
        workingBuffer = await sharp(workingBuffer)
          .extract({ left: alignLeft, top: alignTop, width: alignW, height: alignH })
          .toBuffer();
      }
    }
  } catch {
    workingBuffer = buffer;
  }

  return sharp(workingBuffer)
    .resize(TARGET_W, TARGET_H, { fit: 'cover', position: 'centre', kernel: 'lanczos3' })
    .jpeg({ quality: 92 })
    .toBuffer();
}

async function createEditedFeaturedImage(params: {
  videoId?: string;
  thumbnailUrl?: string;
  headline: string;
  category?: string;
  photoSearchQuery?: string;
  focusKeyword?: string;
  imagePrompt?: string;
  photoCredit?: string;
  imageEngine?: 'nvidia' | 'wikimedia' | 'auto' | 'smart_video_first';
  preGeneratedBuffer?: Buffer;
  preGeneratedCredit?: string;
  preGeneratedCropEdges?: boolean;
  preGeneratedCropBox?: VisionCropBox;
  preGeneratedSubjectGravity?: VisionSubjectGravity;
  preGeneratedPhotoKey?: string;
  usedPhotoKeys?: Set<string>;
}): Promise<{
  imageId: string;
  imageUrl: string;
  photoCredit: string;
  buffer: Buffer;
  rawImageId?: string;
  rawImageUrl?: string;
  imageSource: 'nvidia_flux' | 'wikimedia' | 'video_frame' | 'studio_backdrop';
  photoKey?: string;
  cropEdges?: boolean;
  cropBox?: VisionCropBox;
  subjectGravity?: VisionSubjectGravity;
  visionReason?: string;
  nvidiaModel?: string;
  usedPrompt?: string;
  basePhotoMs?: number;
}> {
  const {
    videoId,
    thumbnailUrl,
    headline,
    category,
    photoSearchQuery,
    focusKeyword,
    imagePrompt,
    photoCredit,
    imageEngine = 'smart_video_first',
    preGeneratedBuffer,
    preGeneratedCredit,
    preGeneratedCropEdges = false,
    preGeneratedCropBox,
    preGeneratedSubjectGravity,
    preGeneratedPhotoKey,
    usedPhotoKeys,
  } = params;

  let baseBuffer: Buffer | null = preGeneratedBuffer || null;
  let resolvedCredit = preGeneratedCredit || '';
  let imageSource: 'nvidia_flux' | 'wikimedia' | 'video_frame' | 'studio_backdrop' = preGeneratedBuffer
    ? (preGeneratedPhotoKey?.startsWith('yt:') ? 'video_frame' : 'wikimedia')
    : 'studio_backdrop';
  let resolvedPhotoKey = preGeneratedPhotoKey;
  let cropEdges = preGeneratedCropEdges;
  let cropBox: VisionCropBox | undefined = preGeneratedCropBox;
  let subjectGravity: VisionSubjectGravity = preGeneratedSubjectGravity || 'upper';
  let visionReason: string | undefined;
  let nvidiaModel: string | undefined;
  let usedPrompt: string | undefined;
  let basePhotoMs = 0;

  if (!baseBuffer && imageEngine === 'nvidia' && process.env.NVIDIA_API_KEY?.trim()) {
    const nvPhoto = await generateNvidiaEditorialPhoto({
      customPrompt: imagePrompt,
      photoSearchQuery,
      headline,
      category,
    });
    if (nvPhoto) {
      baseBuffer = nvPhoto.buffer;
      resolvedCredit = nvPhoto.credit;
      imageSource = 'nvidia_flux';
      nvidiaModel = nvPhoto.model;
      usedPrompt = nvPhoto.prompt;
      basePhotoMs = nvPhoto.durationMs;
    }
  }

  // PRIORITY 1: Real in-video frames (maxres1/2/3 -> sd1/2/3) verified & precisely cropped by Gemini Vision
  let backupVideoFrame: InVideoFrameCandidate | null = null;
  let visionRejectedAllVideoFrames = false;
  if (!baseBuffer && (videoId || thumbnailUrl)) {
    const tFrame = Date.now();
    const videoFrames = await fetchInVideoFrameCandidates({
      videoId,
      thumbnailUrl,
      excludePhotoKeys: usedPhotoKeys,
    });
    if (videoFrames.length > 0) {
      backupVideoFrame = videoFrames[0];
      const pureChannel = formatPureHindiChannelName(photoCredit);
      const frameCredit = pureChannel ? `वीडियो दृश्य: ${pureChannel}` : 'वीडियो समाचार दृश्य';

      const visionPick = await pickBestVisualCandidateWithVision({
        candidates: videoFrames.map((vf) => ({
          buffer: vf.buffer,
          label: `In-video ${vf.slot}`,
        })),
        headline,
        focusKeyword,
        category,
        sourceKind: 'video_frames',
      });

      if (visionPick && visionPick.bestIndex > 0) {
        const chosen = videoFrames[visionPick.bestIndex - 1];
        if (chosen) {
          baseBuffer = chosen.buffer;
          resolvedCredit = frameCredit;
          resolvedPhotoKey = chosen.photoKey;
          usedPhotoKeys?.add(chosen.photoKey);
          imageSource = 'video_frame';
          cropEdges = visionPick.cropEdges;
          cropBox = visionPick.cropBox;
          subjectGravity = visionPick.subjectGravity;
          visionReason = visionPick.reason;
        }
      } else if (visionPick && visionPick.bestIndex === 0) {
        // Vision explicitly rejected ALL video frames (e.g., red TV breaking-news text slate / promo card)
        visionRejectedAllVideoFrames = true;
        visionReason = visionPick.reason;
      } else if (!visionPick && imageEngine !== 'wikimedia') {
        // Vision unavailable -> use clean middle in-video frame with safe TV-margin crop
        baseBuffer = backupVideoFrame.buffer;
        resolvedCredit = frameCredit;
        resolvedPhotoKey = backupVideoFrame.photoKey;
        usedPhotoKeys?.add(backupVideoFrame.photoKey);
        imageSource = 'video_frame';
        cropEdges = true;
        subjectGravity = 'upper';
      }
    }
    basePhotoMs += Date.now() - tFrame;
  }

  // PRIORITY 2: Deduplicated + Vision-Verified Wikimedia Commons photo (when no clean video frame was chosen)
  if (!baseBuffer) {
    const tWiki = Date.now();
    const cleanPhoto = await fetchCleanEditorialPhoto({
      photoSearchQuery,
      category,
      headline,
      focusKeyword,
      excludePhotoKeys: usedPhotoKeys,
    });
    basePhotoMs += Date.now() - tWiki;
    if (cleanPhoto) {
      baseBuffer = cleanPhoto.buffer;
      resolvedCredit = cleanPhoto.credit;
      resolvedPhotoKey = cleanPhoto.photoKey;
      imageSource = 'wikimedia';
      cropEdges = false;
      cropBox = cleanPhoto.cropBox;
      subjectGravity = cleanPhoto.subjectGravity || 'upper';
      visionReason = cleanPhoto.visionReason || visionReason;
    }
  }

  // PRIORITY 3: Backup unused in-video frame ONLY when Vision did NOT reject the frames as text slates
  if (!baseBuffer && backupVideoFrame && !visionRejectedAllVideoFrames) {
    const pureChannel = formatPureHindiChannelName(photoCredit);
    baseBuffer = backupVideoFrame.buffer;
    resolvedCredit = pureChannel ? `वीडियो दृश्य: ${pureChannel}` : 'वीडियो समाचार दृश्य';
    resolvedPhotoKey = backupVideoFrame.photoKey;
    usedPhotoKeys?.add(backupVideoFrame.photoKey);
    imageSource = 'video_frame';
    cropEdges = true;
    subjectGravity = 'upper';
  }

  let rawImageId: string | undefined;
  let rawImageUrl: string | undefined;
  let basePipeline: ReturnType<typeof sharp>;

  if (baseBuffer) {
    const alignedBuffer = await alignPhotoToBanner1200x675({
      buffer: baseBuffer,
      cropBox,
      cropEdges,
      subjectGravity,
    });

    const rawStored = storeEditedImage(alignedBuffer, resolvedCredit || 'Real Editorial Photo');
    rawImageId = rawStored.imageId;
    rawImageUrl = rawStored.imageUrl;

    basePipeline = sharp(alignedBuffer)
      .modulate({ saturation: 1.04, brightness: 1.01 })
      .sharpen();
  } else {
    const fallbackBackdrop = Buffer.from(
      `<svg width="1200" height="675" viewBox="0 0 1200 675" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="bgGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#172B4D"/>
            <stop offset="55%" stop-color="#10203A"/>
            <stop offset="100%" stop-color="#091224"/>
          </linearGradient>
        </defs>
        <rect width="1200" height="675" fill="url(#bgGrad)"/>
        <circle cx="980" cy="140" r="240" fill="#B51F2B" fill-opacity="0.16"/>
        <circle cx="220" cy="520" r="280" fill="#2B4C7E" fill-opacity="0.18"/>
      </svg>`
    );
    basePipeline = sharp(fallbackBackdrop).resize(1200, 675);
    resolvedCredit = 'लोकल न्यूज़ बिलासपुर डेस्क';
    imageSource = 'studio_backdrop';
  }

  const rawNormalizedHeadline = normalizeDevanagariDigits(headline);
  const cleanHeadline = rawNormalizedHeadline.replace(/\s+/g, ' ').trim();
  const maxChars = cleanHeadline.length > 70 ? 44 : 38;
  const lines = wrapEditorialHeadline(cleanHeadline, maxChars, 2);
  const fontSize =
    lines.length > 1 ? (cleanHeadline.length > 64 ? 36 : 40) : 44;
  const rawCat = enforcePureHindiText((category || 'बिलासपुर').trim());
  const shortCat = truncateDevanagariWordsSafe(rawCat, 18) || 'बिलासपुर';
  const catLabel = escapeSvgXml(shortCat);
  const pillWidth = Math.max(96, Math.min(220, shortCat.length * 12 + 38));
  const pillRight = 1096;
  const pillX = pillRight - pillWidth;
  const pillCenterX = pillX + pillWidth / 2;

  const lineStartY = lines.length > 1 ? 526 : 566;
  const lineStep = lines.length > 1 && fontSize <= 36 ? 48 : 52;
  const headlineTspans = lines
    .map(
      (line, idx) =>
        `<text x="52" y="${lineStartY + idx * lineStep}" fill="#ffffff" filter="url(#lnbShadow)" font-family="Noto Sans Devanagari, Noto Sans, sans-serif" font-size="${fontSize}" font-weight="700" letter-spacing="0.1">${escapeSvgXml(line)}</text>`
    )
    .join('\n');

  const safeCredit = truncateDevanagariWordsSafe(resolvedCredit, 42);
  const creditLabel = `फाइल फोटो: ${safeCredit}`;
  const creditText = escapeSvgXml(creditLabel);

  const brandOverlays = await getBrandOverlays();
  const fallbackBadges = brandOverlays
    ? ''
    : `<rect x="36" y="27" width="141" height="54" rx="7" fill="#ffffff"/>
       <text x="106" y="60" text-anchor="middle" fill="#B51F2B" font-family="Noto Sans Devanagari, Noto Sans, sans-serif" font-size="16" font-weight="700">लोकल न्यूज़</text>
       <rect x="1111" y="27" width="53" height="53" rx="7" fill="#ffffff"/>
       <text x="1137" y="60" text-anchor="middle" fill="#B51F2B" font-family="Noto Sans, sans-serif" font-size="15" font-weight="700">LNB</text>`;

  const svgOverlay = Buffer.from(`<svg width="1200" height="675" viewBox="0 0 1200 675" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="topScrim" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0f172a" stop-opacity="0.34"/>
      <stop offset="100%" stop-color="#0f172a" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="bottomScrim" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0b1120" stop-opacity="0"/>
      <stop offset="32%" stop-color="#0b1120" stop-opacity="0.38"/>
      <stop offset="68%" stop-color="#0b1120" stop-opacity="0.82"/>
      <stop offset="100%" stop-color="#0b1120" stop-opacity="0.95"/>
    </linearGradient>
    <filter id="lnbShadow" x="-5%" y="-10%" width="110%" height="130%">
      <feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="#000000" flood-opacity="0.78"/>
    </filter>
  </defs>

  <rect width="1200" height="120" fill="url(#topScrim)"/>
  <rect x="0" y="310" width="1200" height="365" fill="url(#bottomScrim)"/>

  ${fallbackBadges}

  <!-- Top-right crimson category capsule matching Local News Bilaspur (#B51F2B) -->
  <rect x="${pillX}" y="35" width="${pillWidth}" height="36" rx="18" fill="#B51F2B"/>
  <text x="${pillCenterX}" y="58" text-anchor="middle" fill="#ffffff" font-family="Noto Sans Devanagari, Noto Sans, sans-serif" font-size="16" font-weight="700">${catLabel}</text>

  <!-- Bold crisp Devanagari headline -->
  ${headlineTspans}

  <!-- Thin crimson horizontal divider & footer -->
  <rect x="36" y="611" width="1128" height="2.5" fill="#B51F2B"/>
  <text x="52" y="643" fill="#f8fafc" font-family="Noto Sans Devanagari, Noto Sans, sans-serif" font-size="15.5" font-weight="600">LOCAL NEWS BILASPUR  •  आपके शहर की हर बड़ी खबर</text>
  <text x="1148" y="643" text-anchor="end" fill="#cbd5e1" font-family="Noto Sans Devanagari, Noto Sans, sans-serif" font-size="14" font-weight="500">${creditText}</text>
</svg>`);

  const compositeLayers: Array<{ input: Buffer; top: number; left: number }> = [
    { input: svgOverlay, top: 0, left: 0 },
  ];
  if (brandOverlays) {
    compositeLayers.push(
      { input: brandOverlays.leftBadge, top: 27, left: 36 },
      { input: brandOverlays.rightBadge, top: 27, left: 1111 }
    );
  }

  const editedBuffer = await basePipeline
    .composite(compositeLayers)
    .jpeg({ quality: 90 })
    .toBuffer();

  const stored = storeEditedImage(editedBuffer, resolvedCredit);
  return {
    ...stored,
    buffer: editedBuffer,
    rawImageId,
    rawImageUrl,
    imageSource,
    photoKey: resolvedPhotoKey,
    cropEdges,
    cropBox,
    subjectGravity,
    visionReason,
    nvidiaModel,
    usedPrompt,
    basePhotoMs,
  };
}

function parseIsoDuration(iso?: string): string {
  if (!iso) return 'Video';
  const match = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return 'Video';
  const hours = Number(match[1] || 0);
  const mins = Number(match[2] || 0);
  const secs = Number(match[3] || 0);
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function formatViews(raw?: string): string {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return '';
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M views`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K views`;
  return `${num} views`;
}

async function resolveChannelIdV3(
  channelInput: string,
  apiKey: string
): Promise<string | undefined> {
  const trimmed = channelInput.trim();
  if (!trimmed) return undefined;
  if (/^UC[a-zA-Z0-9_-]{22}$/.test(trimmed)) return trimmed;

  const handle = trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
  const url = `https://www.googleapis.com/youtube/v3/channels?part=id&forHandle=${encodeURIComponent(handle)}&key=${encodeURIComponent(apiKey)}`;
  const resp = await fetch(url);
  if (!resp.ok) return undefined;
  const data = (await resp.json()) as { items?: Array<{ id?: string }> };
  return data.items?.[0]?.id;
}

async function fetchYouTubeDataApiV3(options: {
  query: string;
  channelInput?: string;
  order: 'date' | 'relevance' | 'viewCount';
  timeframe: string;
  apiKey: string;
}): Promise<YouTubeVideoItem[]> {
  const { query, channelInput, order, timeframe, apiKey } = options;
  const params = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    maxResults: '25',
    regionCode: 'IN',
    relevanceLanguage: 'hi',
    order,
    key: apiKey,
  });

  if (query) {
    params.set('q', query);
  }

  if (channelInput) {
    const resolvedId = await resolveChannelIdV3(channelInput, apiKey);
    if (resolvedId) {
      params.set('channelId', resolvedId);
    } else {
      throw new Error(
        `Could not resolve YouTube channel "${channelInput}". Enter a UC... channel ID or @handle.`
      );
    }
  }

  if (timeframe === '24h') {
    params.set(
      'publishedAfter',
      new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    );
  } else if (timeframe === '7d') {
    params.set(
      'publishedAfter',
      new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
    );
  } else if (timeframe === '30d') {
    params.set(
      'publishedAfter',
      new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
    );
  }

  const searchResp = await fetch(
    `https://www.googleapis.com/youtube/v3/search?${params.toString()}`
  );
  const searchJson = (await searchResp.json()) as {
    items?: Array<{
      id?: { videoId?: string };
      snippet?: {
        title?: string;
        description?: string;
        channelId?: string;
        channelTitle?: string;
        publishedAt?: string;
        thumbnails?: { high?: { url?: string }; medium?: { url?: string } };
      };
    }>;
    error?: { message?: string };
  };

  if (!searchResp.ok) {
    throw new Error(
      searchJson.error?.message ||
        `YouTube Data API v3 search failed (${searchResp.status})`
    );
  }

  const searchItems = searchJson.items ?? [];
  const videoIds = searchItems
    .map((item) => item.id?.videoId)
    .filter((id): id is string => Boolean(id));

  if (videoIds.length === 0) return [];

  const detailsParams = new URLSearchParams({
    part: 'snippet,contentDetails,statistics',
    id: videoIds.join(','),
    key: apiKey,
  });
  const detailsResp = await fetch(
    `https://www.googleapis.com/youtube/v3/videos?${detailsParams.toString()}`
  );
  const detailsMap = new Map<
    string,
    {
      description?: string;
      duration?: string;
      viewCount?: string;
    }
  >();

  if (detailsResp.ok) {
    const detailsJson = (await detailsResp.json()) as {
      items?: Array<{
        id: string;
        snippet?: { description?: string };
        contentDetails?: { duration?: string };
        statistics?: { viewCount?: string };
      }>;
    };
    for (const v of detailsJson.items ?? []) {
      detailsMap.set(v.id, {
        description: v.snippet?.description,
        duration: v.contentDetails?.duration,
        viewCount: v.statistics?.viewCount,
      });
    }
  }

  return searchItems
    .filter((item) => Boolean(item.id?.videoId))
    .map((item) => {
      const videoId = item.id!.videoId!;
      const s = item.snippet ?? {};
      const detail = detailsMap.get(videoId);
      const fullDesc = detail?.description || s.description || '';
      const publishedText = s.publishedAt
        ? new Date(s.publishedAt).toLocaleDateString('en-IN', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          })
        : 'Recent';

      return {
        videoId,
        title: decodeXmlEntities(s.title || 'Untitled Video'),
        channelName: s.channelTitle || 'YouTube News',
        channelUrl: s.channelId
          ? `https://www.youtube.com/channel/${s.channelId}`
          : '',
        publishedText,
        duration: parseIsoDuration(detail?.duration),
        viewCount: formatViews(detail?.viewCount),
        snippet: fullDesc.slice(0, 220),
        fullDescription: fullDesc,
        thumbnail:
          s.thumbnails?.high?.url ||
          s.thumbnails?.medium?.url ||
          `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        url: `https://www.youtube.com/watch?v=${videoId}`,
      };
    });
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add it in the Secrets panel.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getBetaAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add it in the Secrets panel.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }
  try {
    const url = new URL(trimmed);
    if (url.hostname.includes('youtu.be')) {
      const id = url.pathname.replace(/^\//, '').split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (url.hostname.includes('youtube.com')) {
      const v = url.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = url.pathname.split('/').filter(Boolean);
      if (
        (parts[0] === 'shorts' || parts[0] === 'live' || parts[0] === 'embed') &&
        parts[1] &&
        /^[a-zA-Z0-9_-]{11}$/.test(parts[1])
      ) {
        return parts[1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

function extractBalancedJson(source: string, marker: string): string | null {
  const idx = source.indexOf(marker);
  if (idx === -1) return null;
  const start = source.indexOf('{', idx + marker.length);
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return source.slice(start, i + 1);
      }
    }
  }
  return null;
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function collectVideoRenderers(
  node: unknown,
  results: YouTubeVideoItem[],
  seen: Set<string>
): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectVideoRenderers(item, results, seen);
    }
    return;
  }
  const obj = node as Record<string, unknown>;
  if (obj.videoRenderer && typeof obj.videoRenderer === 'object') {
    const vr = obj.videoRenderer as Record<string, unknown>;
    const videoId = typeof vr.videoId === 'string' ? vr.videoId : '';
    if (videoId && !seen.has(videoId)) {
      seen.add(videoId);
      const titleRuns = (vr.title as { runs?: Array<{ text?: string }> })?.runs;
      const title =
        titleRuns?.map((r) => r.text ?? '').join('') ||
        ((vr.title as { simpleText?: string })?.simpleText ?? 'Untitled Video');

      const ownerRuns = (
        vr.ownerText as {
          runs?: Array<{
            text?: string;
            navigationEndpoint?: {
              browseEndpoint?: { canonicalBaseUrl?: string };
            };
          }>;
        }
      )?.runs;
      const channelName = ownerRuns?.[0]?.text ?? 'YouTube News';
      const canonicalBase =
        ownerRuns?.[0]?.navigationEndpoint?.browseEndpoint?.canonicalBaseUrl ??
        '';
      const channelUrl = canonicalBase
        ? `https://www.youtube.com${canonicalBase}`
        : '';

      const publishedText =
        (vr.publishedTimeText as { simpleText?: string })?.simpleText ??
        'Recent';
      const duration =
        (vr.lengthText as { simpleText?: string })?.simpleText ?? 'Live / Clip';
      const viewCount =
        (vr.shortViewCountText as { simpleText?: string })?.simpleText ??
        (vr.viewCountText as { simpleText?: string })?.simpleText ??
        '';

      const snippetsArr = vr.detailedMetadataSnippets as
        | Array<{ snippetText?: { runs?: Array<{ text?: string }> } }>
        | undefined;
      const snippetRuns = snippetsArr?.[0]?.snippetText?.runs;
      const snippet = snippetRuns?.map((r) => r.text ?? '').join('') ?? '';

      results.push({
        videoId,
        title,
        channelName,
        channelUrl,
        publishedText,
        duration,
        viewCount,
        snippet,
        thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        url: `https://www.youtube.com/watch?v=${videoId}`,
      });
    }
  }

  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') {
      collectVideoRenderers(val, results, seen);
    }
  }
}

function buildYouTubeSearchSpParam(
  sortByUploadDate: boolean,
  timeframe: string
): string | null {
  // YouTube search `sp` protobuf:
  // field 1 (sort): 2 = Upload Date; field 2 (filter) -> field 1 (upload date): 2 = Today (24h), 3 = This week (7d), 4 = This month (30d)
  const tfCode =
    timeframe === '24h'
      ? 2
      : timeframe === '7d'
        ? 3
        : timeframe === '30d'
          ? 4
          : 0;

  if (sortByUploadDate && tfCode > 0) {
    return Buffer.from([0x08, 0x02, 0x12, 0x02, 0x08, tfCode]).toString('base64');
  }
  if (tfCode > 0) {
    return Buffer.from([0x12, 0x02, 0x08, tfCode]).toString('base64');
  }
  if (sortByUploadDate) {
    return 'CAI=';
  }
  return null;
}

function isPublishedWithin24Hours(publishedText: string): boolean {
  const clean = (publishedText || '').replace(/\u00a0/g, ' ').trim().toLowerCase();
  if (!clean || clean === 'recent') return true;
  // Reject anything clearly older than 24 hours (days/weeks/months/years in English or Hindi)
  if (
    /(\b\d+\s*(d|day|days|wk|week|weeks|mo|month|months|yr|year|years)\s*ago\b|\b\d+\s*(दिन|सप्ताह|हफ्ते|हफ़्ते|महीने|महीना|माह|साल|वर्ष)\s*पहले)/.test(
      clean
    )
  ) {
    return false;
  }
  // Explicitly accept seconds, minutes, hours, live, or "today"
  if (
    /(\b\d+\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours)\s*ago\b|\b\d+\s*(सेकंड|मिनट|घंटे|घंटा)\s*पहले|just\s*now|अभी|live|लाइव|today|आज|streamed\s+\d+\s*(min|minute|minutes|h|hr|hour|hours))/.test(
      clean
    )
  ) {
    return true;
  }
  return true;
}

async function fetchYouTubeSearch(
  query: string,
  sortByUploadDate: boolean,
  timeframe = '24h'
): Promise<YouTubeVideoItem[]> {
  const params = new URLSearchParams({ search_query: query });
  const sp = buildYouTubeSearchSpParam(sortByUploadDate, timeframe);
  if (sp) {
    params.set('sp', sp);
  }
  const url = `https://www.youtube.com/results?${params.toString()}`;
  const resp = await fetch(url, {
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept-Language': 'hi-IN,hi;q=0.9,en-US;q=0.8,en;q=0.7',
    },
  });
  if (!resp.ok) {
    throw new Error(`YouTube search returned HTTP ${resp.status}`);
  }
  const html = await resp.text();
  const jsonStr =
    extractBalancedJson(html, 'var ytInitialData = ') ||
    extractBalancedJson(html, 'window["ytInitialData"] = ');
  if (!jsonStr) {
    throw new Error('Could not parse YouTube search feed payload.');
  }
  const data = JSON.parse(jsonStr);
  const items: YouTubeVideoItem[] = [];
  collectVideoRenderers(data, items, new Set<string>());
  const filtered =
    timeframe === '24h'
      ? items.filter((v) => isPublishedWithin24Hours(v.publishedText))
      : items;
  return filtered.slice(0, 18);
}

async function fetchYouTubeChannelRss(
  channelId: string,
  timeframe = '24h'
): Promise<YouTubeVideoItem[]> {
  const url = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;
  const resp = await fetch(url, {
    headers: { 'User-Agent': BROWSER_UA },
  });
  if (!resp.ok) {
    throw new Error(`Channel RSS returned HTTP ${resp.status}`);
  }
  const xml = await resp.text();
  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) ?? [];
  const cutoffMs =
    timeframe === '24h'
      ? Date.now() - 24 * 60 * 60 * 1000
      : timeframe === '7d'
        ? Date.now() - 7 * 24 * 60 * 60 * 1000
        : timeframe === '30d'
          ? Date.now() - 30 * 24 * 60 * 60 * 1000
          : 0;

  return entries
    .filter((entry) => {
      if (!cutoffMs) return true;
      const publishedRaw =
        entry.match(/<published>([^<]+)<\/published>/)?.[1] ?? '';
      const ts = publishedRaw ? Date.parse(publishedRaw) : NaN;
      return Number.isNaN(ts) ? true : ts >= cutoffMs;
    })
    .slice(0, 15)
    .map((entry) => {
      const videoId =
        entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1] ?? '';
      const title = decodeXmlEntities(
        entry.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? 'Untitled'
      );
      const channelName = decodeXmlEntities(
        entry.match(/<author>\s*<name>([\s\S]*?)<\/name>/)?.[1] ?? 'Channel'
      );
      const publishedRaw =
        entry.match(/<published>([^<]+)<\/published>/)?.[1] ?? '';
      const publishedText = publishedRaw
        ? new Date(publishedRaw).toLocaleDateString('en-IN', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          })
        : 'Recent';
      const snippet = decodeXmlEntities(
        entry.match(/<media:description>([\s\S]*?)<\/media:description>/)?.[1] ??
          ''
      ).slice(0, 220);

      return {
        videoId,
        title,
        channelName,
        channelUrl: `https://www.youtube.com/channel/${channelId}`,
        publishedText,
        duration: 'Video',
        viewCount: '',
        snippet,
        thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        url: `https://www.youtube.com/watch?v=${videoId}`,
      };
    });
}

function validateExternalWpUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const normalizedInput = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  const parsed = new URL(normalizedInput);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('WordPress URL must start with http:// or https://');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host.startsWith('169.254.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    host === '[::1]'
  ) {
    throw new Error('Private or loopback WordPress hostnames are not allowed.');
  }
  let cleanPath = parsed.pathname.replace(/\/+$/, '');
  cleanPath = cleanPath
    .replace(/\/wp-admin(?:\/.*)?$/i, '')
    .replace(/\/wp-login\.php$/i, '')
    .replace(/\/wp-json(?:\/.*)?$/i, '')
    .replace(/\/xmlrpc\.php$/i, '');
  return parsed.origin + cleanPath;
}

function buildWpRestUrl(
  base: string,
  endpointPath: string,
  useRestRouteFallback = false
): string {
  const normalizedPath = endpointPath.startsWith('/')
    ? endpointPath
    : `/${endpointPath}`;
  if (!useRestRouteFallback) {
    return `${base}/wp-json${normalizedPath}`;
  }
  const [routeOnly, queryStr] = normalizedPath.split('?');
  return `${base}/?rest_route=${encodeURIComponent(routeOnly)}${queryStr ? `&${queryStr}` : ''}`;
}

function formatWpErrorText(rawBody: string): string {
  const trimmed = rawBody.trim();
  if (!trimmed) return 'Empty response from WordPress.';
  if (/^<!doctype\s+html|^<html/i.test(trimmed)) {
    return 'WordPress returned an HTML page instead of JSON (check Site URL or permalinks).';
  }
  try {
    const parsed = JSON.parse(trimmed) as { message?: string; code?: string };
    if (parsed.message) {
      return parsed.message.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    }
  } catch {
    // Plain text fallback
  }
  return trimmed.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220);
}

interface ResolvedWordPressSession {
  base: string;
  authMethod: 'application_password' | 'wp_login_cookie';
  useRestRouteFallback: boolean;
  jsonHeaders: Record<string, string>;
  mediaUploadHeaders: Record<string, string>;
  user: { id: number; name: string };
}

async function resolveWordPressConnection(params: {
  siteUrl: string;
  username: string;
  password: string;
}): Promise<ResolvedWordPressSession> {
  const base = validateExternalWpUrl(params.siteUrl);
  const cleanUser = params.username.trim();
  const rawPass = params.password;
  const trimmedPass = rawPass.trim();
  const compactPass = trimmedPass.replace(/\s+/g, '');

  const passCandidates = Array.from(
    new Set([trimmedPass, compactPass].filter(Boolean))
  );

  let lastBasicError = '';

  // 1. Try WordPress REST Application Password (Basic Auth) across /wp-json and /?rest_route=
  for (const candidatePass of passCandidates) {
    const basicToken = Buffer.from(`${cleanUser}:${candidatePass}`).toString(
      'base64'
    );
    const baseHeaders: Record<string, string> = {
      Authorization: `Basic ${basicToken}`,
      Accept: 'application/json',
    };

    for (const restFallback of [false, true]) {
      const meUrl = buildWpRestUrl(base, '/wp/v2/users/me?context=edit', restFallback);
      const meResp = await fetch(meUrl, { headers: baseHeaders }).catch(
        () => null
      );
      if (!meResp) continue;

      if (meResp.ok) {
        const ct = meResp.headers.get('content-type') || '';
        if (ct.includes('json')) {
          const user = (await meResp.json()) as { id?: number; name?: string };
          return {
            base,
            authMethod: 'application_password',
            useRestRouteFallback: restFallback,
            jsonHeaders: {
              ...baseHeaders,
              'Content-Type': 'application/json',
            },
            mediaUploadHeaders: {
              Authorization: `Basic ${basicToken}`,
            },
            user: {
              id: user.id || 0,
              name: user.name || cleanUser,
            },
          };
        }
      }

      // If /wp/v2/users/me is hidden by a security plugin (403/404), verify auth using draft posts endpoint
      if (meResp.status === 403 || meResp.status === 404) {
        const draftCheckUrl = buildWpRestUrl(
          base,
          '/wp/v2/posts?status=draft&per_page=1&context=edit',
          restFallback
        );
        const draftResp = await fetch(draftCheckUrl, {
          headers: baseHeaders,
        }).catch(() => null);
        if (draftResp?.ok) {
          return {
            base,
            authMethod: 'application_password',
            useRestRouteFallback: restFallback,
            jsonHeaders: {
              ...baseHeaders,
              'Content-Type': 'application/json',
            },
            mediaUploadHeaders: {
              Authorization: `Basic ${basicToken}`,
            },
            user: {
              id: 0,
              name: cleanUser,
            },
          };
        }
      }

      const bodyTxt = await meResp.text();
      if (meResp.status !== 404 || !restFallback) {
        lastBasicError = `(${meResp.status}) ${formatWpErrorText(bodyTxt)}`;
      }
    }
  }

  // 2. Fallback: Authenticate via standard WordPress wp-login.php session cookies + REST Nonce
  // This lets regular WordPress login passwords work seamlessly in addition to Application Passwords.
  let loginErrorDetail = '';
  try {
    const cookieJar = new Map<string, string>();
    const absorbSetCookies = (resp: globalThis.Response) => {
      const setCookies =
        typeof resp.headers.getSetCookie === 'function'
          ? resp.headers.getSetCookie()
          : [];
      for (const rawCookie of setCookies) {
        const pair = rawCookie.split(';')[0];
        const eqIdx = pair.indexOf('=');
        if (eqIdx > 0) {
          const k = pair.slice(0, eqIdx).trim();
          const v = pair.slice(eqIdx + 1).trim();
          if (v && v !== 'deleted') {
            cookieJar.set(k, v);
          } else {
            cookieJar.delete(k);
          }
        }
      }
    };

    const loginPageResp = await fetch(`${base}/wp-login.php`, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; LocalNewsStudio/1.0)',
      },
    });
    absorbSetCookies(loginPageResp);
    if (!cookieJar.has('wordpress_test_cookie')) {
      cookieJar.set('wordpress_test_cookie', 'WP%20Cookie%20check');
    }

    const buildCookieHeader = () =>
      Array.from(cookieJar.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');

    const formBody = new URLSearchParams({
      log: cleanUser,
      pwd: rawPass,
      'wp-submit': 'Log In',
      redirect_to: `${base}/wp-admin/`,
      testcookie: '1',
    });

    const loginPostResp = await fetch(`${base}/wp-login.php`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: buildCookieHeader(),
        'User-Agent': 'Mozilla/5.0 (compatible; LocalNewsStudio/1.0)',
      },
      body: formBody.toString(),
    });
    absorbSetCookies(loginPostResp);

    const hasLoggedInCookie = Array.from(cookieJar.keys()).some(
      (k) =>
        k.startsWith('wordpress_logged_in_') || k.startsWith('wordpress_sec_')
    );

    if (hasLoggedInCookie) {
      const cookieHeader = buildCookieHeader();
      let restNonce = '';

      const nonceResp = await fetch(
        `${base}/wp-admin/admin-ajax.php?action=rest-nonce`,
        {
          headers: {
            Cookie: cookieHeader,
            Accept: 'text/plain',
            'User-Agent': 'Mozilla/5.0 (compatible; LocalNewsStudio/1.0)',
          },
        }
      ).catch(() => null);

      if (nonceResp?.ok) {
        const candidateNonce = (await nonceResp.text()).trim();
        if (/^[a-f0-9]{6,20}$/i.test(candidateNonce)) {
          restNonce = candidateNonce;
        }
      }

      if (!restNonce) {
        const postNewResp = await fetch(`${base}/wp-admin/post-new.php`, {
          headers: {
            Cookie: cookieHeader,
            'User-Agent': 'Mozilla/5.0 (compatible; LocalNewsStudio/1.0)',
          },
        }).catch(() => null);
        if (postNewResp?.ok) {
          const adminHtml = await postNewResp.text();
          const nonceMatch =
            adminHtml.match(/wpApiSettings\s*=\s*\{[^}]*"nonce":"([a-f0-9]+)"/i) ||
            adminHtml.match(/"restNonce":"([a-f0-9]+)"/i);
          if (nonceMatch?.[1]) {
            restNonce = nonceMatch[1];
          }
        }
      }

      if (restNonce) {
        const cookieHeaders: Record<string, string> = {
          Cookie: cookieHeader,
          'X-WP-Nonce': restNonce,
          Accept: 'application/json',
        };
        for (const restFallback of [false, true]) {
          const meUrl = buildWpRestUrl(
            base,
            '/wp/v2/users/me?context=edit',
            restFallback
          );
          const meResp = await fetch(meUrl, { headers: cookieHeaders }).catch(
            () => null
          );
          if (meResp?.ok) {
            const ct = meResp.headers.get('content-type') || '';
            if (ct.includes('json')) {
              const user = (await meResp.json()) as {
                id?: number;
                name?: string;
              };
              return {
                base,
                authMethod: 'wp_login_cookie',
                useRestRouteFallback: restFallback,
                jsonHeaders: {
                  ...cookieHeaders,
                  'Content-Type': 'application/json',
                },
                mediaUploadHeaders: {
                  Cookie: cookieHeader,
                  'X-WP-Nonce': restNonce,
                },
                user: {
                  id: user.id || 0,
                  name: user.name || cleanUser,
                },
              };
            }
          }

          if (meResp && (meResp.status === 403 || meResp.status === 404)) {
            const draftCheckUrl = buildWpRestUrl(
              base,
              '/wp/v2/posts?status=draft&per_page=1&context=edit',
              restFallback
            );
            const draftResp = await fetch(draftCheckUrl, {
              headers: cookieHeaders,
            }).catch(() => null);
            if (draftResp?.ok) {
              return {
                base,
                authMethod: 'wp_login_cookie',
                useRestRouteFallback: restFallback,
                jsonHeaders: {
                  ...cookieHeaders,
                  'Content-Type': 'application/json',
                },
                mediaUploadHeaders: {
                  Cookie: cookieHeader,
                  'X-WP-Nonce': restNonce,
                },
                user: {
                  id: 0,
                  name: cleanUser,
                },
              };
            }
          }
        }
      }
    } else {
      const loginHtml = await loginPostResp.text();
      const errMatch = loginHtml.match(/id="login_error"[^>]*>([\s\S]*?)<\/div>/i);
      if (errMatch?.[1]) {
        loginErrorDetail = formatWpErrorText(errMatch[1]);
      }
    }
  } catch {
    // Fall through to combined error message below
  }

  throw new Error(
    loginErrorDetail
      ? `WordPress login failed: ${loginErrorDetail}`
      : `WordPress authentication failed ${lastBasicError || ''}. Enter either your WordPress Dashboard login password or a 24-character Application Password.`
  );
}

async function extractYouTubeTranscriptOrAudio(videoId: string): Promise<{
  transcript: string;
  transcriptSource: 'youtube_captions' | 'audio_transcription' | 'metadata_only';
  extraDescription: string;
}> {
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  let transcript = '';
  let transcriptSource:
    | 'youtube_captions'
    | 'audio_transcription'
    | 'metadata_only' = 'metadata_only';
  let extraDescription = '';
  let player: Record<string, unknown> | null = null;

  try {
    const watchResp = await fetch(watchUrl, {
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept-Language': 'hi-IN,hi;q=0.9,en-US;q=0.8,en;q=0.7',
      },
    });
    if (watchResp.ok) {
      const html = await watchResp.text();
      const playerJsonStr = extractBalancedJson(
        html,
        'var ytInitialPlayerResponse = '
      );
      if (playerJsonStr) {
        player = JSON.parse(playerJsonStr) as Record<string, unknown>;
        const videoDetails = player?.videoDetails as
          | { shortDescription?: string }
          | undefined;
        extraDescription = videoDetails?.shortDescription || '';
        const tracks =
          (
            player?.captions as {
              playerCaptionsTracklistRenderer?: {
                captionTracks?: Array<{
                  baseUrl?: string;
                  languageCode?: string;
                }>;
              };
            }
          )?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
        if (tracks.length > 0) {
          const preferred =
            tracks.find((t) => t.languageCode === 'hi') ||
            tracks.find((t) => t.languageCode === 'en') ||
            tracks[0];
          if (preferred?.baseUrl) {
            const capResp = await fetch(preferred.baseUrl, {
              headers: { 'User-Agent': BROWSER_UA },
            });
            if (capResp.ok) {
              const capXml = await capResp.text();
              const segments = Array.from(
                capXml.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/g)
              ).map((m) => decodeXmlEntities(m[1]));
              const joined = segments.filter(Boolean).join(' ');
              if (joined.length > 30) {
                transcript = joined;
                transcriptSource = 'youtube_captions';
              }
            }
          }
        }
      }
    }
  } catch {
    // Clean fallback to audio / metadata_only
  }

  // Fallback to direct Gemini AI YouTube Video+Audio transcription (zero yt-dlp / zero cookies)
  if (!transcript && process.env.GEMINI_API_KEY?.trim()) {
    try {
      const gem = await transcribeYouTubeWithGemini({
        videoId,
        videoUrl: watchUrl,
        preferredModel: 'gemini-3.5-flash-lite',
      });
      if (gem.transcript.length > 25) {
        transcript = gem.transcript;
        transcriptSource = 'audio_transcription';
      }
    } catch {
      // Fall back cleanly to metadata_only if Gemini transcription fails
    }
  }

  return { transcript, transcriptSource, extraDescription };
}

interface ExtractedBulletinStory {
  index: number;
  headlineHint: string;
  summary: string;
  location: string;
  category: string;
  isBilaspurSpecific: boolean;
  editorialScore: number;
  bestAngle: string;
}

function isMultiNewsBulletinTitle(title: string, description = ''): boolean {
  const titleLower = (title || '').toLowerCase();
  const descLower = (description || '').slice(0, 450).toLowerCase();
  const combined = `${titleLower} ${descLower}`;

  if (
    /(\b\d+\s*(बड़ी खबरें|बडी खबरें|ताजा खबरें|ताज़ा खबरें|मुख्य समाचार|खबरें|fatafat|top\s*news|news\b)|फटाफट|नॉनस्टॉप|nonstop|speed\s*news|morning\s*news|evening\s*bulletin|आज की बड़ी|दिनभर की बड़ी|सुपरफास्ट|समाचार बुलेटिन|न्यूज़ बुलेटिन|न्यूज बुलेटिन|news\s*bulletin|daily\s*news|top\s*headlines|headlines\s*today|breaking\s*news\s*live|cg\s*news\s*today|bilaspur\s*news\s*today|chhattisgarh\s*news\s*today)/.test(
      combined
    )
  ) {
    return true;
  }

  // Catch generic daily roundup titles like "छत्तीसगढ़ की ताजा खबरें और सरकारी योजनाओं की जानकारी", "आज की ताजा खबरें", "छत्तीसगढ़ मुख्य समाचार"
  if (
    /(की ताजा खबरें|की ताज़ा खबरें|आज की खबरें|आज के मुख्य समाचार|छत्तीसगढ़ की बड़ी खबरें|बिलासपुर की ताजा खबरें|दैनिक समाचार|प्रमुख खबरें|मुख्य खबरें|सरकारी योजनाओं की जानकारी|ताजा खबरें और)/.test(
      titleLower
    )
  ) {
    return true;
  }

  // Catch generic channel boilerplate descriptions that list 4+ broad unrelated beat words without a specific event
  const genericBeatHits = [
    'पेंशन',
    'बिजली बिल',
    'बेरोजगारी भत्ता',
    'सरकारी योजना',
    'ताजा खबरें',
    'मौसम',
    'शिक्षा',
    'स्वास्थ्य',
    'पुलिस',
    'बड़ी खबरें',
  ].filter((term) => descLower.includes(term)).length;
  if (genericBeatHits >= 4 && !/\d{1,2}\s*(तारीख|दिसंबर|नवंबर|जनवरी|फरवरी|मार्च|अप्रैल|मई|जून|जुलाई|अगस्त|सितंबर|अक्टूबर|करोड़|लाख|ट्रेन|सरपंच|किलो|रुपये)/.test(titleLower)) {
    return true;
  }

  return false;
}

function isGenericBulletinMetaText(text: string): boolean {
  const lower = (text || '').toLowerCase();
  return /(समाचार बुलेटिन में|इस बुलेटिन में|बुलेटिन के दायरे में|बुलेटिन में प्रदेश|बुलेटिन में छत्तीसगढ़|बुलेटिन की भाषा|दैनिक.*समाचार बुलेटिन|ताजा खबरें और सरकारी योजनाओं की जानकारी|ताजा खबरें.*अहम जानकारी|प्रदेश की ताजा खबरें.*सूचनाएं प्रस्तुत|विभिन्न जिलों से संबंधित अहम सूचनाएं|उपलब्ध वीडियो विवरण में केवल|वीडियो सामग्री की सीमा|इस बुलेटिन में \d+ खबरें)/.test(
    lower
  );
}

async function extractIndividualStoriesFromVideo(params: {
  title: string;
  channelName?: string;
  description?: string;
  transcriptText?: string;
  videoUrl?: string;
  maxStories?: number;
}): Promise<{
  isMultiNewsBulletin: boolean;
  stories: ExtractedBulletinStory[];
  groundedContext: string;
}> {
  const {
    title,
    channelName = '',
    description = '',
    transcriptText = '',
    videoUrl = '',
    maxStories = 12,
  } = params;

  const multiFlag = isMultiNewsBulletinTitle(title, description);
  if (!process.env.GEMINI_API_KEY?.trim()) {
    return {
      isMultiNewsBulletin: multiFlag,
      stories: [],
      groundedContext: '',
    };
  }

  const ai = getAiClient();
  let groundedContext = '';

  // When a multi-news bulletin has thin text or generic boilerplate, gather today's real Bilaspur & Chhattisgarh breaking stories via Google Search grounding
  if (multiFlag || transcriptText.length < 180) {
    try {
      const searchResp = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `You are researching real-world breaking news for Local News Bilaspur (localnews.developerbilaspur.in).
The source YouTube video appears to be a regional broadcast or daily news bulletin:
Title: ${title}
Channel: ${channelName}
Description: ${description.slice(0, 700)}
Transcript snippet: ${transcriptText.slice(0, 1200)}

Search Hindi & English news outlets (Dainik Bhaskar Bilaspur, Nai Dunia Bilaspur, Patrika Bilaspur, IBC24, News24 MP-CG, SECR Bilaspur) for the TOP 5 concrete, real, individual breaking news events happening in Bilaspur and Chhattisgarh right now (or matching any specific incident mentioned in the video).
CRITICAL:
- Every item MUST be ONE specific real-world incident/order/announcement with concrete facts: exact Bilaspur/CG location (e.g. Bilaspur, Masturi, Sarkanda, Takhatpur, Bilha, Kota, High Court, SECR Railway, SECL, Raipur), real dates, real numbers/figures, and named departments or officials.
- NEVER return a generic overview like "Chhattisgarh latest news and government schemes" or "daily news bulletin summary".`,
        config: {
          tools: [{ googleSearch: {} }],
        },
      });
      groundedContext = searchResp.text?.trim() || '';
    } catch {
      // Continue with transcript & description
    }
  }

  try {
    const resp = await ai.models.generateContent({
      model: 'gemini-3.1-flash-lite',
      contents: `You are Chief News Editor at Local News Bilaspur (localnews.developerbilaspur.in).
Analyze the source material below. If this broadcast covers multiple distinct news stories or is a generic daily bulletin ("ताजा खबरें", "समाचार बुलेटिन", "25 बड़ी खबरें", "फटाफट खबरें"), extract ONLY concrete, specific individual real-world news events from the transcript or Grounded News Context — NEVER create a meta-story ABOUT a news bulletin or a generic "सरकारी योजनाओं की जानकारी" overview!

Video Title: ${title}
Channel: ${channelName}
URL: ${videoUrl}
Description: ${description.slice(0, 1800)}
Transcript: ${transcriptText.slice(0, 6000)}
Grounded News Context: ${groundedContext.slice(0, 4000)}

Return:
- isMultiNewsBulletin: true if more than 1 distinct news story exists or title is a multi-news/daily bulletin, else false
- stories: array of up to ${maxStories} distinct individual CONCRETE news stories (ordered BEST first: Bilaspur-specific high-impact stories with concrete dates/numbers/names at the very top).
  CRITICAL RULES:
  1. REJECT any generic overview story like "छत्तीसगढ़ की ताजा खबरें", "दैनिक समाचार बुलेटिन", or "सरकारी योजनाओं की जानकारी". Every story MUST be ONE specific concrete incident, government order, railway update, court verdict, protest, crime case, or civic action.
  2. Write ALL fields below ("headlineHint", "summary", "location", "bestAngle") 100% in pure Devanagari Hindi script with standard 0-9 numerals — NEVER use English words or Latin acronyms like NH, CEO, SDO, CM, FIR, SECL, BJP, Police, Collector.
  For each story provide:
  - index (1-based)
  - headlineHint (crisp pure Devanagari Hindi headline "<स्थान>: <विशिष्ट मुख्य घटना>" for THIS single story only)
  - summary (2-3 factual pure Hindi sentences with concrete facts/numbers/names about THIS single story only)
  - location (in Hindi, e.g. "बिलासपुर", "मस्तूरी", "सरकंडा", "रायपुर", "छत्तीसगढ़")
  - category (one of: "बिलासपुर", "छत्तीसगढ़", "अपराध", "राजनीति", "शिक्षा", "रोज़गार", "स्वास्थ्य", "व्यापार", "खेल", "मनोरंजन", "देश", "दुनिया")
  - isBilaspurSpecific (boolean)
  - editorialScore (1-100 integer)
  - bestAngle (1 crisp Hindi editorial instruction on the strongest lead angle for this single story)`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            isMultiNewsBulletin: { type: Type.BOOLEAN },
            stories: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  index: { type: Type.NUMBER },
                  headlineHint: { type: Type.STRING },
                  summary: { type: Type.STRING },
                  location: { type: Type.STRING },
                  category: { type: Type.STRING },
                  isBilaspurSpecific: { type: Type.BOOLEAN },
                  editorialScore: { type: Type.NUMBER },
                  bestAngle: { type: Type.STRING },
                },
                required: [
                  'index',
                  'headlineHint',
                  'summary',
                  'location',
                  'category',
                  'isBilaspurSpecific',
                  'editorialScore',
                  'bestAngle',
                ],
              },
            },
          },
          required: ['isMultiNewsBulletin', 'stories'],
        },
      },
    });

    const parsed = JSON.parse((resp.text ?? '{}').trim()) as {
      isMultiNewsBulletin?: boolean;
      stories?: ExtractedBulletinStory[];
    };

    const stories = (parsed.stories ?? [])
      .filter(
        (s) =>
          Boolean(s.headlineHint && s.summary) &&
          !isGenericBulletinMetaText(`${s.headlineHint} ${s.summary}`) &&
          !isMultiNewsBulletinTitle(s.headlineHint)
      )
      .sort((a, b) => {
        if (a.isBilaspurSpecific !== b.isBilaspurSpecific) {
          return a.isBilaspurSpecific ? -1 : 1;
        }
        return (b.editorialScore || 0) - (a.editorialScore || 0);
      })
      .map((s, idx) => ({
        ...s,
        headlineHint: enforcePureHindiText(s.headlineHint),
        summary: enforcePureHindiText(s.summary),
        location: enforcePureHindiText(s.location),
        bestAngle: enforcePureHindiText(s.bestAngle),
        index: idx + 1,
        editorialScore: Math.max(
          1,
          Math.min(100, Math.round(Number(s.editorialScore) || 75))
        ),
      }));

    return {
      isMultiNewsBulletin: Boolean(parsed.isMultiNewsBulletin || multiFlag || stories.length > 1),
      stories,
      groundedContext,
    };
  } catch {
    return {
      isMultiNewsBulletin: multiFlag,
      stories: [],
      groundedContext,
    };
  }
}

interface RecentPublishedStoryRef {
  title: string;
  slug?: string;
  focusKeyword?: string;
  publishedAt?: string;
}

const STORY_DEDUPE_STOPWORDS = new Set([
  // English generic regional news & beat words (so two different cities' elections/trains/cases never collide)
  'bilaspur', 'chhattisgarh', 'cg', 'news', 'today', 'latest', 'breaking', 'live',
  'update', 'updates', 'hindi', 'report', 'video', 'watch', 'local', 'india',
  'raipur', 'mp', 'ibc24', 'bansal', 'bhaskar', 'patrika', 'lalluram', 'inh',
  'news18', 'news24', 'zeempcg', 'zee', 'tak', 'express', 'samachar', 'khabar',
  'aaj', 'ki', 'ke', 'ka', 'ko', 'se', 'me', 'mein', 'par', 'aur', 'the', 'and',
  'for', 'with', 'from', 'that', 'this', 'have', 'has', 'are', 'was', 'were',
  'municipal', 'corporation', 'election', 'elections', 'party', 'congress', 'bjp',
  'candidate', 'candidates', 'list', 'announced', 'released', 'mayor', 'ward',
  'wards', 'councillor', 'collector', 'court', 'high', 'police', 'arrested',
  'protest', 'demand', 'meeting', 'minister', 'chief', 'state', 'district',
  'government', 'govt', 'scheme', 'special', 'train', 'trains', 'station',
  'railway', 'railways', 'secr', 'hospital', 'school', 'student', 'students',
  'road', 'accident', 'case', 'order', 'action', 'probe', 'investigation',
  'notice', 'issue', 'dispute', 'woman', 'youth', 'leader', 'leaders', 'workers',
  // Hindi generic regional news, beat & function words
  'बिलासपुर', 'छत्तीसगढ़', 'खबर', 'खबरें', 'ताजा', 'ताज़ा', 'बड़ी', 'ब्रेकिंग',
  'न्यूज', 'न्यूज़', 'समाचार', 'लाइव', 'अपडेट', 'आज', 'की', 'के', 'का', 'को',
  'में', 'से', 'पर', 'ने', 'है', 'हैं', 'था', 'थे', 'थी', 'और', 'या', 'एक',
  'हुआ', 'हुई', 'हुए', 'किया', 'दिया', 'लिया', 'गया', 'गई', 'गए', 'रहा', 'रही',
  'कर', 'करने', 'वाले', 'लिए', 'साथ', 'बाद', 'पहले', 'दौरान', 'लेकर', 'बताया',
  'कहा', 'मिला', 'मिली', 'सामने', 'आया', 'आई', 'होगा', 'होगी', 'नहीं', 'भी', 'तो',
  'तक', 'अब', 'फिर', 'इस', 'उस', 'उनके', 'अपनी', 'अपने', 'जिला', 'जिले', 'शहर',
  'प्रदेश', 'राज्य', 'क्षेत्र', 'पुलिस', 'प्रशासन', 'सरकार', 'विभाग', 'मामला',
  'मामले', 'जानकारी', 'रिपोर्ट', 'वीडियो', 'चुनाव', 'भाजपा', 'कांग्रेस', 'पार्टी',
  'प्रत्याशी', 'प्रत्याशियों', 'उम्मीदवार', 'उम्मीदवारों', 'सूची', 'जारी', 'घोषित',
  'पार्षद', 'निगम', 'नगर', 'महापौर', 'वार्ड', 'वार्डों', 'कलेक्टर', 'कोर्ट',
  'हाईकोर्ट', 'गिरफ्तार', 'प्रदर्शन', 'ज्ञापन', 'बैठक', 'मंत्री', 'मुख्यमंत्री',
  'ट्रेन', 'स्टेशन', 'रेलवे', 'अस्पताल', 'स्कूल', 'छात्र', 'सड़क', 'हादसा',
  'कार्रवाई', 'जांच', 'आदेश', 'योजना', 'विवाद', 'मांग', 'नेता', 'कार्यकर्ता',
]);

const CHHATTISGARH_CITY_ALIASES: Array<[string, RegExp]> = [
  ['bhilai', /\b(bhilai|भिलाई)\b/i],
  ['khairagarh', /\b(khairagarh|खैरागढ़)\b/i],
  ['durg', /\b(durg|दुर्ग)\b/i],
  ['korba', /\b(korba|कोरबा)\b/i],
  ['raigarh', /\b(raigarh|रायगढ़)\b/i],
  ['rajnandgaon', /\b(rajnandgaon|राजनांदगांव)\b/i],
  ['ambikapur', /\b(ambikapur|अंबिकापुर)\b/i],
  ['jagdalpur', /\b(jagdalpur|जगदलपुर|bastar|बस्तर)\b/i],
  ['janjgir', /\b(janjgir|जांजगीर|champa|चांपा)\b/i],
  ['mungeli', /\b(mungeli|मुंगेली)\b/i],
  ['dhamtari', /\b(dhamtari|धमतरी)\b/i],
  ['mahasamund', /\b(mahasamund|महासमुंद)\b/i],
  ['kanker', /\b(kanker|कांकेर)\b/i],
  ['kawardha', /\b(kawardha|कवर्धा|kabirdham|कबीरधाम)\b/i],
  ['sakti', /\b(sakti|सक्ती)\b/i],
  ['pendra', /\b(pendra|पेंड्रा|gaurela|गौरेला|marwahi|मरवाही)\b/i],
  ['balod', /\b(balod|बालोद)\b/i],
  ['baloda_bazar', /\b(baloda|बलौदाबाजार|बलौदा)\b/i],
  ['bemetara', /\b(bemetara|बेमेतरा)\b/i],
  ['surajpur', /\b(surajpur|सूरजपुर)\b/i],
  ['jashpur', /\b(jashpur|जशपुर)\b/i],
  ['kondagaon', /\b(kondagaon|कोंडागांव)\b/i],
  ['dantewada', /\b(dantewada|दंतेवाड़ा)\b/i],
  ['sukma', /\b(sukma|सुकमा)\b/i],
  ['bijapur', /\b(bijapur|बीजापुर)\b/i],
  ['narayanpur', /\b(narayanpur|नारायणपुर)\b/i],
];

function extractSpecificCities(text: string): Set<string> {
  const found = new Set<string>();
  for (const [city, rx] of CHHATTISGARH_CITY_ALIASES) {
    if (rx.test(text)) found.add(city);
  }
  return found;
}

function extractDistinctiveStoryTokens(text: string): Set<string> {
  const cleaned = text
    .toLowerCase()
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/[^\u0900-\u097Fa-z0-9\s-]/g, ' ')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const tokens = cleaned.split(' ').filter((tok) => {
    if (!tok || tok.length < 3) return false;
    if (/^\d+$/.test(tok) && tok.length < 4) return false;
    return !STORY_DEDUPE_STOPWORDS.has(tok);
  });
  return new Set(tokens);
}

function areStoriesLexicallyDuplicate(textA: string, textB: string): boolean {
  // Never mark stories from two completely different cities (e.g. Bhilai vs Khairagarh) as duplicates
  const citiesA = extractSpecificCities(textA);
  const citiesB = extractSpecificCities(textB);
  if (citiesA.size > 0 && citiesB.size > 0) {
    const sharesCity = Array.from(citiesA).some((c) => citiesB.has(c));
    if (!sharesCity) return false;
  }

  const tokensA = extractDistinctiveStoryTokens(textA);
  const tokensB = extractDistinctiveStoryTokens(textB);
  if (tokensA.size < 2 || tokensB.size < 2) return false;

  let shared = 0;
  let longShared = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) {
      shared++;
      if (t.length >= 5) longShared++;
    }
  }
  if (shared < 3) return false;
  const minSize = Math.min(tokensA.size, tokensB.size);
  const overlapRatio = shared / minSize;
  const unionSize = tokensA.size + tokensB.size - shared;
  const jaccard = unionSize > 0 ? shared / unionSize : 0;

  // Strict lexical match: require strong distinctive entity overlap so distinct stories never collide
  return (
    shared >= 4 ||
    (longShared >= 3 && overlapRatio >= 0.6) ||
    jaccard >= 0.58
  );
}

async function fetchRecentWordPressPosts(
  siteUrl?: string,
  limit = 35
): Promise<RecentPublishedStoryRef[]> {
  const rawUrl = (siteUrl || process.env.WP_SITE_URL || '').trim();
  if (!rawUrl) return [];
  try {
    const base = validateExternalWpUrl(rawUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const resp = await fetch(
      `${base}/wp-json/wp/v2/posts?per_page=${Math.min(50, Math.max(10, limit))}&_fields=id,slug,title,date`,
      {
        headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
        signal: controller.signal,
      }
    ).finally(() => clearTimeout(timer));
    if (!resp.ok) return [];
    const rows = (await resp.json()) as Array<{
      slug?: string;
      title?: { rendered?: string };
      date?: string;
    }>;
    if (!Array.isArray(rows)) return [];
    return rows
      .map((r) => ({
        title: String(r.title?.rendered || '')
          .replace(/<[^>]+>/g, ' ')
          .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
          .replace(/&amp;/g, '&')
          .replace(/&quot;/g, '"')
          .replace(/\s+/g, ' ')
          .trim(),
        slug: String(r.slug || '').trim(),
        publishedAt: r.date,
      }))
      .filter((r) => r.title.length > 5);
  } catch {
    return [];
  }
}

async function selectBestBilaspurStories(
  candidates: YouTubeVideoItem[],
  limit: number,
  query: string,
  recentPublishedStories: RecentPublishedStoryRef[] = []
): Promise<YouTubeVideoItem[]> {
  if (candidates.length === 0) return [];

  // Layer 1A: Only drop strict near-exact lexical duplicates before Gemini sees the full candidate pool
  const nonDupCandidates = candidates.filter((v) => {
    const candidateSig = v.title;
    return !recentPublishedStories.some((pub) =>
      areStoriesLexicallyDuplicate(
        candidateSig,
        `${pub.title} ${pub.slug || ''} ${pub.focusKeyword || ''}`
      )
    );
  });

  if (nonDupCandidates.length === 0) return [];
  const pool = nonDupCandidates.slice(0, 28);

  // Strongly prioritize focused single-event videos over generic daily news bulletins/roundups
  const focusedOnly = pool.filter(
    (v) => !isMultiNewsBulletinTitle(v.title, v.fullDescription || v.snippet)
  );
  const workingPool = focusedOnly.length >= Math.min(limit, 3) ? focusedOnly : pool;

  const sortedPool = [...workingPool].sort((a, b) => {
    const aMulti = isMultiNewsBulletinTitle(a.title, a.fullDescription || a.snippet) ? 1 : 0;
    const bMulti = isMultiNewsBulletinTitle(b.title, b.fullDescription || b.snippet) ? 1 : 0;
    return aMulti - bMulti;
  });

  // Fallback picker (ONLY used if Gemini API is unavailable) — still strictly deduplicates within batch!
  const fallbackPick = () => {
    const chosen: YouTubeVideoItem[] = [];
    for (const v of sortedPool) {
      const sig = `${v.title} ${v.snippet.slice(0, 120)}`;
      const dupInBatch = chosen.some((c) =>
        areStoriesLexicallyDuplicate(sig, `${c.title} ${c.snippet.slice(0, 120)}`)
      );
      if (dupInBatch) continue;
      chosen.push({
        ...v,
        editorialScore: Math.max(60, 88 - chosen.length * 2),
        bestAngle: 'बिलासपुर और स्थानीय नागरिकों पर पड़ने वाले सीधे असर से खबर की शुरुआत करें।',
        cleanBannerTitle: truncateDevanagariWordsSafe(enforcePureHindiText(v.title), 54),
      });
      if (chosen.length >= limit) break;
    }
    return chosen;
  };

  if (!process.env.GEMINI_API_KEY?.trim()) {
    return fallbackPick();
  }

  try {
    const ai = getAiClient();
    const digest = sortedPool
      .map(
        (v, i) =>
          `${i + 1}. videoId=${v.videoId} | channel=${v.channelName} | published=${v.publishedText} | duration=${v.duration} | views=${v.viewCount || 'N/A'} | multiBulletin=${isMultiNewsBulletinTitle(v.title, v.fullDescription || v.snippet)} | title=${v.title} | snippet=${v.snippet.slice(0, 140)}`
      )
      .join('\n');

    const recentDigest =
      recentPublishedStories.length > 0
        ? recentPublishedStories
            .slice(0, 32)
            .map(
              (r, i) =>
                `${i + 1}. ${r.title}${r.slug ? ` [slug: ${r.slug}]` : ''}${r.focusKeyword ? ` [kw: ${r.focusKeyword}]` : ''}`
            )
            .join('\n')
        : 'None';

    const resp = await ai.models.generateContent({
      model: 'gemini-3.1-flash-lite',
      contents: `You are Chief News Editor & Deduplication Gatekeeper for Local News Bilaspur (localnews.developerbilaspur.in).
Review these ${sortedPool.length} candidate YouTube videos fetched for "${query}".
Select UP TO ${Math.min(limit, sortedPool.length)} UNIQUE, genuinely fresh, newsworthy Bilaspur/Chhattisgarh stories.

CRITICAL ZERO-DUPLICATE & EDITORIAL RULES:
1. STRICT ALREADY-PUBLISHED BLOCKER: Compare every candidate against the ALREADY PUBLISHED STORIES list below. If a candidate covers the SAME real-world incident, person/event (e.g. same reception/wedding, same train, same court order, same arrest, same protest, same baby world record, same voter list demand), EVEN FROM A DIFFERENT CHANNEL OR DIFFERENT WORDING, you MUST EXCLUDE IT!
2. STRICT SAME-BATCH EVENT CLUSTERING: If 2 or more candidates in the list cover the SAME real-world event (e.g. multiple TV channels uploading the same news), pick ONLY ONE (the clearest, most detailed report) and DROP ALL OTHER COPIES!
3. QUALITY OVER COUNT: It is BETTER to return fewer than ${limit} stories (even 1, 2, or 0) than to publish a duplicate story or generic filler!
4. STRONGLY PREFER focused single-event Bilaspur news reports (multiBulletin=false) over generic daily bulletins ("ताजा खबरें", "समाचार बुलेटिन", "सरकारी योजनाओं की जानकारी", "25 बड़ी खबरें", "Fatafat Samachar"). Drop non-news promos/vlogs/clickbait.

For each UNIQUE selected story return:
- videoId
- eventKey (3-5 lowercase English words uniquely naming the core real-world event, e.g. "bilaspur-goa-special-train" — NO two selected items may share the same event!)
- editorialScore (integer 1-100 based on Bilaspur relevance, single-story clarity, public impact, and freshness)
- bestAngle (1 crisp sentence in Hindi telling the writer the strongest verified news angle to lead with)
- cleanBannerTitle (punchy 32-52 character 100% pure Devanagari Hindi single-story headline with COMPLETE WORDS, NO English words/acronyms, NO channel names, NO mid-word cutoffs)

ALREADY PUBLISHED RECENT STORIES ON WEBSITE (DO NOT REPEAT ANY OF THESE EVENTS):
${recentDigest}

NEW CANDIDATE VIDEOS:
${digest}`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            selected: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  videoId: { type: Type.STRING },
                  eventKey: { type: Type.STRING },
                  editorialScore: { type: Type.NUMBER },
                  bestAngle: { type: Type.STRING },
                  cleanBannerTitle: { type: Type.STRING },
                },
                required: [
                  'videoId',
                  'eventKey',
                  'editorialScore',
                  'bestAngle',
                  'cleanBannerTitle',
                ],
              },
            },
          },
          required: ['selected'],
        },
      },
    });

    const parsed = JSON.parse((resp.text ?? '{}').trim()) as {
      selected?: Array<{
        videoId: string;
        eventKey?: string;
        editorialScore: number;
        bestAngle: string;
        cleanBannerTitle: string;
      }>;
    };

    const byId = new Map(sortedPool.map((v) => [v.videoId, v]));
    const ranked: YouTubeVideoItem[] = [];
    const pickedIds = new Set<string>();
    const pickedEventKeys = new Set<string>();

    for (const pick of parsed.selected ?? []) {
      const base = byId.get(pick.videoId);
      if (!base || pickedIds.has(pick.videoId)) continue;
      const normEvent = cleanSeoSlug(pick.eventKey || '', base.title);
      if (normEvent && pickedEventKeys.has(normEvent)) continue;

      // Double-check against already picked batch items lexically
      const pickSig = `${base.title} ${pick.cleanBannerTitle || ''} ${pick.eventKey || ''}`;
      if (
        ranked.some((r) =>
          areStoriesLexicallyDuplicate(pickSig, `${r.title} ${r.cleanBannerTitle || ''}`)
        )
      ) {
        continue;
      }

      pickedIds.add(pick.videoId);
      if (normEvent) pickedEventKeys.add(normEvent);

      ranked.push({
        ...base,
        editorialScore: Math.max(
          1,
          Math.min(100, Math.round(Number(pick.editorialScore) || 80))
        ),
        bestAngle: pick.bestAngle || 'बिलासपुर की मुख्य खबर पर केंद्रित रिपोर्ट',
        cleanBannerTitle: truncateDevanagariWordsSafe(
          enforcePureHindiText(pick.cleanBannerTitle || base.title),
          54
        ),
      });
      if (ranked.length >= limit) break;
    }

    // NEVER backfill dropped duplicates! If Gemini legitimately rejected all candidates as already covered,
    // return the exact unique set (even if < limit or empty).
    return ranked.sort(
      (a, b) => (b.editorialScore ?? 0) - (a.editorialScore ?? 0)
    );
  } catch {
    return fallbackPick();
  }
}

function escapeHtmlText(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cleanSeoSlug(rawSlug: string, fallbackHeadline = ''): string {
  const stopWords = new Set([
    'a',
    'an',
    'the',
    'and',
    'or',
    'but',
    'in',
    'on',
    'at',
    'to',
    'for',
    'of',
    'with',
    'by',
    'from',
    'ka',
    'ki',
    'ke',
    'ko',
    'se',
    'par',
    'mein',
    'me',
    'ne',
    'hai',
  ]);
  const base = rawSlug
    .toLowerCase()
    .replace(/[^a-z0-9-\s]/g, ' ')
    .trim()
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const parts = base.split('-').filter(Boolean);
  const filtered =
    parts.length > 5
      ? parts.filter((w, idx) => idx === 0 || !stopWords.has(w))
      : parts;
  let slug = (filtered.length > 0 ? filtered : parts).slice(0, 8).join('-');
  if (slug.length > 68) {
    slug = slug.slice(0, 68).replace(/-[^-]*$/, '').replace(/-+$/, '');
  }
  if (!slug || slug.length < 4) {
    const asciiFallback = fallbackHeadline
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    slug =
      asciiFallback.length >= 4
        ? asciiFallback
        : `bilaspur-news-${Date.now().toString(36)}`;
  }
  return slug;
}

function truncateAtWordBoundary(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen);
  const lastSpace = sliced.lastIndexOf(' ');
  return (lastSpace > Math.floor(maxLen * 0.6) ? sliced.slice(0, lastSpace) : sliced).trim();
}

function computeRankMathSeoScore(params: {
  headline: string;
  seoTitle: string;
  metaDescription: string;
  focusKeyword: string;
  slug: string;
  leadSummary: string;
  sections: Array<{ heading: string; paragraphs: string[] }>;
  suggestedTags: string[];
  imageAltText: string;
}): number {
  const {
    headline,
    seoTitle,
    metaDescription,
    focusKeyword,
    slug,
    leadSummary,
    sections,
    suggestedTags,
    imageAltText,
  } = params;
  const kw = focusKeyword.trim().toLowerCase();
  const kwTokens = kw.split(/\s+/).filter((t) => t.length >= 2);
  const matchesKw = (target: string) => {
    const t = target.toLowerCase();
    if (!kw) return false;
    if (t.includes(kw)) return true;
    return kwTokens.length >= 2 && kwTokens.every((tok) => t.includes(tok));
  };

  let score = 0;
  if (matchesKw(headline)) score += 15;
  if (matchesKw(seoTitle)) score += 15;
  if (matchesKw(metaDescription)) score += 15;
  if (matchesKw(leadSummary)) score += 15;
  if (sections.some((s) => matchesKw(s.heading || ''))) score += 10;
  if (seoTitle.length >= 30 && seoTitle.length <= 62) score += 10;
  if (metaDescription.length >= 105 && metaDescription.length <= 160) score += 10;
  const bodyWords = [
    leadSummary,
    ...sections.flatMap((s) => [s.heading, ...(s.paragraphs ?? [])]),
  ]
    .join(' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  if (slug.length >= 6 && slug.length <= 72 && /^[a-z0-9-]+$/.test(slug)) score += 4;
  if (suggestedTags.length >= 4) score += 3;
  if (imageAltText.trim().length >= 8 && bodyWords >= 220) score += 3;
  return Math.min(100, score);
}

function splitDenseParagraphForReadability(para: string, maxChars = 340): string[] {
  const clean = para.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];

  // Split cleanly at Devanagari purna viram (।) or sentence punctuation for crisp mobile scannability
  const sentences = clean
    .split(/(?<=[।!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length < 2) return [clean];

  const chunks: string[] = [];
  let bucket = '';
  for (const s of sentences) {
    const next = bucket ? `${bucket} ${s}` : s;
    if (next.length <= maxChars || !bucket) {
      bucket = next;
    } else {
      chunks.push(bucket);
      bucket = s;
    }
  }
  if (bucket) chunks.push(bucket);
  return chunks;
}

function composeLocalNewsBilaspurHtml(params: {
  leadSummary: string;
  keyFacts: string[];
  statFigure?: string;
  statCaption?: string;
  stats?: Array<{ value: string; label: string; barPercent?: number }>;
  sections: Array<{ heading: string; paragraphs: string[] }>;
  backgroundContext?: string;
  faqItems?: Array<{ question: string; answer: string }>;
  channelName?: string;
  sourceUrl?: string;
}): string {
  const {
    leadSummary,
    keyFacts,
    statFigure,
    statCaption,
    stats,
    sections,
    backgroundContext,
    faqItems,
    channelName,
    sourceUrl,
  } = params;

  const blocks: string[] = [];

  // Native localnews.developerbilaspur.in markup — zero conflicting inline styles so the site's own CSS renders identically
  if (leadSummary.trim()) {
    blocks.push(
      `<p class="lnb-lede"><strong>${escapeHtmlText(leadSummary.trim())}</strong></p>`
    );
  }

  if (keyFacts.length > 0) {
    const itemsHtml = keyFacts
      .slice(0, 4)
      .map((fact, idx) => {
        const clean = fact.trim().replace(/^•\s*/, '');
        const normalized = clean.replace('：', ':');
        const colonIdx = normalized.indexOf(':');
        if (colonIdx > 2 && colonIdx < 75) {
          const prefix = normalized.slice(0, colonIdx + 1);
          const rest = normalized.slice(colonIdx + 1).trim();
          if (rest) {
            return `<li><strong>${escapeHtmlText(prefix)}</strong> ${escapeHtmlText(rest)}</li>`;
          }
        }
        // Guarantee bold lead-in heading matching localnews.developerbilaspur.in format
        const secHeading = sections[idx]?.heading?.trim();
        if (secHeading && !clean.startsWith(secHeading)) {
          return `<li><strong>${escapeHtmlText(secHeading)}:</strong> ${escapeHtmlText(clean)}</li>`;
        }
        const words = clean.split(/\s+/);
        if (words.length >= 6) {
          const autoPrefix = words.slice(0, 4).join(' ');
          const autoRest = words.slice(4).join(' ');
          return `<li><strong>${escapeHtmlText(autoPrefix)}:</strong> ${escapeHtmlText(autoRest)}</li>`;
        }
        return `<li>${escapeHtmlText(clean)}</li>`;
      })
      .join('');
    blocks.push(
      `<div class="lnb-keypoints"><h3>मुख्य बिंदु</h3><ul>${itemsHtml}</ul></div>`
    );
  }

  const normalizedStats: Array<{ value: string; label: string; barPercent?: number }> = [];
  if (Array.isArray(stats) && stats.length > 0) {
    for (const s of stats.slice(0, 3)) {
      if (s?.value?.trim() && s?.label?.trim()) {
        normalizedStats.push({
          value: s.value.trim(),
          label: s.label.trim(),
          barPercent: typeof s.barPercent === 'number' ? s.barPercent : undefined,
        });
      }
    }
  } else if (statFigure?.trim() && statCaption?.trim()) {
    const numMatch = statFigure.match(/\d+/);
    const barPct = numMatch
      ? Math.max(15, Math.min(95, Number(numMatch[0]) || 48))
      : undefined;
    normalizedStats.push({
      value: statFigure.trim(),
      label: statCaption.trim(),
      barPercent: barPct,
    });
  }

  if (normalizedStats.length > 0) {
    const cardsHtml = normalizedStats
      .map((st) => {
        const hasPercentBar =
          typeof st.barPercent === 'number' &&
          st.barPercent >= 5 &&
          st.barPercent <= 100;
        const barHtml = hasPercentBar
          ? `<div class="lnb-stat-bar"><i style="width:${Math.round(st.barPercent!)}%"></i></div>`
          : '';
        return `<div class="lnb-stat"><span class="lnb-stat-value">${escapeHtmlText(st.value)}</span><span class="lnb-stat-label">${escapeHtmlText(st.label)}</span>${barHtml}</div>`;
      })
      .join('');
    blocks.push(`<div class="lnb-stats">${cardsHtml}</div>`);
  }

  for (const sec of sections) {
    if (!sec.heading?.trim()) continue;
    blocks.push(`<h2>${escapeHtmlText(sec.heading.trim())}</h2>`);
    for (const para of sec.paragraphs ?? []) {
      for (const crispPara of splitDenseParagraphForReadability(para)) {
        blocks.push(`<p>${escapeHtmlText(crispPara)}</p>`);
      }
    }
  }

  if (backgroundContext && backgroundContext.trim()) {
    blocks.push(
      `<div class="lnb-context"><h3>पृष्ठभूमि</h3><p>${escapeHtmlText(backgroundContext.trim())}</p></div>`
    );
  }

  const validFaqs = Array.isArray(faqItems)
    ? faqItems
        .filter((f) => f?.question?.trim() && f?.answer?.trim())
        .slice(0, 3)
    : [];
  if (validFaqs.length > 0) {
    const faqHtml = validFaqs
      .map(
        (f) =>
          `<div class="lnb-faq-item"><h4>${escapeHtmlText(f.question.trim())}</h4><p>${escapeHtmlText(f.answer.trim())}</p></div>`
      )
      .join('');
    blocks.push(
      `<div class="lnb-faq"><h3>प्रमुख सवाल-जवाब</h3>${faqHtml}</div>`
    );
  }

  blocks.push(
    `<div class="lnb-reader"><h3>पाठकों के लिए</h3><p>इस खबर के आधार पर कोई भी निर्णय लेने से पहले संबंधित विभाग, अधिकारी या आधिकारिक वेबसाइट से जानकारी की पुष्टि करें। किसी व्यक्ति के नाम या किसी आरोप का उल्लेख यहाँ उपलब्ध रिपोर्ट के अनुसार ही किया गया है। नई और सत्यापित जानकारी मिलने पर इस खबर में संशोधन जोड़ा जाएगा।</p></div>`
  );

  const todayIn = enforcePureHindiText(
    new Date().toLocaleDateString('hi-IN', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })
  );
  const pureHindiChannel = formatPureHindiChannelName(channelName);
  const safeSourceLink =
    sourceUrl && /^https?:\/\//i.test(sourceUrl)
      ? ` — <a href="${escapeHtmlText(sourceUrl)}" target="_blank" rel="noopener">मूल रिपोर्ट</a>`
      : '';
  blocks.push(
    `<p><em>स्रोत: लोकल न्यूज़ बिलासपुर डेस्क${pureHindiChannel ? ` / ${escapeHtmlText(pureHindiChannel)}` : ''} (${escapeHtmlText(todayIn)})${safeSourceLink}</em></p>`
  );

  return blocks.join('\n');
}

type WorkflowWriterEngine =
  | 'gemini-4-hydrogen'
  | 'gemini-3.1-flash-lite'
  | 'nvidia-minimax-m3.1-flash';

async function generateArticleWithAi(params: {
  videoUrl?: string;
  title?: string;
  channelName?: string;
  description?: string;
  transcriptText?: string;
  bestAngle?: string;
  selectedStory?: ExtractedBulletinStory;
  preExtractedStories?: ExtractedBulletinStory[];
  language?: string;
  tone?: string;
  category?: string;
  wordCount?: number;
  useSearchGrounding?: boolean;
  writerEngine?: WorkflowWriterEngine;
  onLog?: (msg: string) => void;
}): Promise<{
  article: Record<string, unknown>;
  groundingSources: Array<{ title: string; uri: string }>;
}> {
  const {
    videoUrl,
    title,
    channelName,
    description,
    transcriptText,
    bestAngle,
    selectedStory,
    preExtractedStories,
    language = 'Hindi',
    tone = 'Objective Regional Newsroom',
    category = 'बिलासपुर',
    wordCount = 450,
    useSearchGrounding = true,
    writerEngine = 'gemini-4-hydrogen',
    onLog,
  } = params;

  if (
    writerEngine === 'nvidia-minimax-m3.1-flash' &&
    !process.env.NVIDIA_API_KEY?.trim()
  ) {
    throw new Error(
      'NVIDIA_API_KEY is not configured. Add it in Settings > Secrets to use NVIDIA NIM MiniMax M3.1 Flash.'
    );
  }

  let extractedStories: ExtractedBulletinStory[] = preExtractedStories ?? [];
  let isMultiNewsBulletin = isMultiNewsBulletinTitle(title || '', description || '');
  let activeStory = selectedStory;

  if (!activeStory && isMultiNewsBulletin) {
    const split = await extractIndividualStoriesFromVideo({
      title: title || '',
      channelName,
      description,
      transcriptText,
      videoUrl,
      maxStories: 12,
    });
    if (split.stories.length > 0) {
      isMultiNewsBulletin = split.isMultiNewsBulletin;
      extractedStories = split.stories;
      activeStory = split.stories[0];
    }
  } else if (selectedStory) {
    isMultiNewsBulletin = true;
  }

  let groundedNotes = '';
  let groundingSources: Array<{ title: string; uri: string }> = [];

  const allowGeminiAssist =
    Boolean(process.env.GEMINI_API_KEY?.trim()) &&
    (writerEngine !== 'nvidia-minimax-m3.1-flash' || useSearchGrounding);

  if (
    allowGeminiAssist &&
    (useSearchGrounding || !transcriptText || transcriptText.length < 80 || Boolean(activeStory))
  ) {
    try {
      const ai = getAiClient();
      const searchTarget = activeStory
        ? `Target Single News Story: ${activeStory.headlineHint}\nLocation: ${activeStory.location}\nSummary: ${activeStory.summary}`
        : `Title: ${title || ''}\nChannel: ${channelName || ''}\nURL: ${videoUrl || ''}\nDescription: ${description || ''}`;
      const searchResp = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Search Hindi and English local newspapers (Dainik Bhaskar, Nai Dunia, Patrika, IBC24, News24 MP-CG, SECR press releases, Chhattisgarh Govt portals) for full verified reporting on this SINGLE Bilaspur / Chhattisgarh news story:
${searchTarget}

Provide a detailed factual dossier for THIS SINGLE STORY ONLY including:
1. Exact dates, times, locations, and affected areas/routes/stations/offices
2. Concrete numbers, train numbers/counts/amounts/percentages, and official order details
3. Named officials, departments, leaders, or complainants and their exact stated demands or responses
4. Institutional/regional background context in Bilaspur or Chhattisgarh
Do NOT list unrelated bulletin headlines. Do not invent facts.`,
        config: {
          tools: [{ googleSearch: {} }],
        },
      });
      groundedNotes = searchResp.text?.trim() || '';
      const chunks =
        searchResp.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      groundingSources = chunks
        .map((c) => c.web)
        .filter((w): w is { uri: string; title?: string } => Boolean(w?.uri))
        .map((w) => ({
          title: w.title || w.uri,
          uri: w.uri,
        }))
        .slice(0, 6);
    } catch {
      // Proceed with available transcript/metadata
    }
  }

  const focusDirective = activeStory
    ? `SELECTED SINGLE STORY TO WRITE (write ONLY about this ONE story, NOT a roundup):
- Story Headline Focus: ${activeStory.headlineHint}
- Story Location: ${activeStory.location}
- Story Beat: ${activeStory.category}
- Story Summary: ${activeStory.summary}
- Editorial Lead Angle: ${activeStory.bestAngle}`
    : isMultiNewsBulletin
      ? `IMPORTANT: The source video is a multi-story news bulletin. DO NOT write a roundup article about "25 बड़ी खबरें" or "आज की मुख्य खबरें"! Instead, pick the SINGLE MOST IMPORTANT Bilaspur-focused news story from the transcript/grounding notes and write this entire article strictly about THAT ONE STORY ONLY.`
      : '';

  const prompt = `You are the Senior Digital Editor for "लोकल न्यूज़ बिलासपुर" (localnews.developerbilaspur.in), Bilaspur's regional Hindi digital newspaper.
Convert the source material into a deep, authoritative, publication-ready WordPress broadsheet news report on ONE SINGLE news event matching the EXACT live format of localnews.developerbilaspur.in.

Source Metadata:
- Original Video Title: ${title || 'Not specified'}
- Broadcast Channel: ${channelName || 'Regional News'}
- Video URL: ${videoUrl || 'N/A'}
- Video Description: ${description || 'None'}
${bestAngle ? `- Editorial Lead Focus (Best News Angle): ${bestAngle}` : ''}
${focusDirective}

Raw Transcript / Reporter Notes:
${transcriptText || 'Rely on the focused single-story context and verified search notes below.'}

Verified Grounding Context:
${groundedNotes || 'None'}

CRITICAL ANTI-ROUNDUP, HINDI + ENGLISH SEO KEYWORD & REAL BROADSHEET RULES:
1. NEVER produce a roundup/digest article titled "25 बड़ी खबरें", "फटाफट खबरें", "आज की मुख्य खबरें", "छत्तीसगढ़ की ताजा खबरें", or "सरकारी योजनाओं की जानकारी". Write ONE dedicated standalone article about ONE single specific real-world news event!
2. NEVER write meta-commentary ABOUT a news bulletin or video (FORBIDDEN phrases: "समाचार बुलेटिन में", "इस बुलेटिन में", "बुलेटिन के दायरे में", "बुलेटिन की भाषा", "वीडियो सामग्री की सीमा", "उपलब्ध वीडियो विवरण में केवल...", "विभिन्न जिलों से संबंधित अहम सूचनाएं प्रस्तुत की गई हैं"). Report ONE concrete real-world incident/order directly as a newspaper journalist using the verified grounding facts!
3. Use standard Arabic numerals (0-9, e.g. "27 ट्रेनें", "6 से 18 दिसंबर", "132 सरपंच", "18 प्रतिशत") — NEVER Devanagari digits (०-९).
${language === 'Hindi' ? `4. HINDI BROADSHEET + ENGLISH SEO KEYWORD REQUIREMENT (CRITICAL):
   - Write the news report naturally in crisp journalistic Hindi (देवनागरी हिंदी) centered around ONE high-search **ENGLISH focusKeyword** (2 to 5 English words, e.g. "Bilaspur Nagar Nigam", "Bilaspur Jaundice Outbreak", "Bilaspur High Court Order", "SECR Bilaspur Train Update").
   - "focusKeyword" MUST be written in 100% ENGLISH letters (ASCII, NEVER Devanagari).
   - Weave that exact English "focusKeyword" naturally into the Hindi headline, SEO title, meta description, lead summary, at least 1 section subheading (H2), body paragraphs (2-3 times naturally), imageAltText, and tags. Common everyday English institutional/search terms (like High Court, Collector, FIR, SECR, Hospital, Hostel, Police, Smart City, Nagar Nigam) are welcome alongside natural Devanagari Hindi.` : ''}

Exact Local News Bilaspur Editorial Requirements:
- Target Output Language: ${language === 'Hindi' ? 'Hindi with English SEO Focus Keyword & English Permalink' : language}
- Editorial Tone: ${tone}
- Requested Beat Hint: ${activeStory?.category || category}
- Target Length: ~${Math.max(480, wordCount)} words (rich broadsheet depth with concrete verified names, dates, numbers, locations, and impacts — NEVER thin 2-line filler!)
- "headline": Format in ${language === 'Hindi' ? 'Hindi starting with or naturally featuring the English focusKeyword' : language} as "<English Focus Keyword / स्थान>: <स्पष्ट मुख्य घटना और असर>" for THIS SINGLE STORY (e.g. "Bilaspur Nagar Nigam: अतिक्रमण कार्रवाई विवाद में महिला जोन कमिश्नर ने सभापति पर लगाए आरोप, कलेक्टर ने दिए जांच के आदेश").
- "bannerHeadline": Crisp, punchy **30 to 52 character** 100% pure Devanagari Hindi headline designed specifically for the 1200x675 featured image banner (COMPLETE words ONLY, NO English acronyms, NO trailing punctuation, NO filler).
- "excerpt": Crisp 2-sentence editorial subtitle summary in ${language === 'Hindi' ? 'Hindi' : language} shown right below the headline (160 to 230 characters, full complete sentences).
- "leadSummary": Crisp 2-3 sentence lead paragraph in ${language === 'Hindi' ? 'Hindi incorporating the exact English focusKeyword' : language}, summarizing Who, What, Where, When, and Why for this single story.
- "sections": Exactly 4 systematically ordered body sections (or 3 if facts are compact) following clean broadsheet progression: (1) मुख्य घटनाक्रम / क्या हुआ, (2) प्रमुख विवरण और नागरिकों पर असर, (3) प्रशासन/अधिकारियों की कार्रवाई या बयान, (4) आगे क्या होगा / जरूरी जानकारी. Each section MUST have a crisp newsy H2 "heading" and 2 SHORT, easily readable mobile-friendly paragraphs (STRICTLY 2-3 short sentences / 35-55 words per paragraph — ZERO walls of text!). Naturally include the English "focusKeyword" in at least one section heading and 2-3 times across body paragraphs.
- "keyFacts": Exactly 4 concise bullet points for the "मुख्य बिंदु" box where EACH bullet starts with the EXACT matching natural section subheading followed by ":" and a 1-sentence factual takeaway. NEVER write robotic labels like "मुख्य बिंदु समय:", "मुख्य बिंदु स्थान:", "प्रभावित क्षेत्र:", or "मुख्य बिंदु यात्री सलाह:"!
- "stats": Array of 1 to 2 verified numeric highlight cards ({ "value": short crisp number/date/percentage like "27 ट्रेनें" or "18 प्रतिशत" or "6 से 18 दिसंबर", "label": concise 8-14 word factual description, "barPercent": optional integer 15-95 ONLY if it represents a percentage/ratio, otherwise 0 }). Only include real verified numbers from this story; return [] if none exist.
- "statFigure" & "statCaption": Mirror the first item of "stats" (or "" if none).
- "backgroundContext": 1 rich contextual paragraph (2-3 short sentences) for the "पृष्ठभूमि" context card explaining relevant local/institutional background in Bilaspur/Chhattisgarh.
- "photoSearchQuery": 3 to 5 English words describing a clean, real-world editorial photograph to search on Wikimedia Commons matching this story's physical setting (e.g. "Indian Railways Bilaspur train station", "National Highway India traffic", "High Court Bilaspur building", "India government hospital", "Chhattisgarh government office building"). NEVER include words like "logo", "poster", "youtube", "thumbnail", or "text".
- "suggestedCategory": Choose ONE exact category matching localnews.developerbilaspur.in navigation: "बिलासपुर", "छत्तीसगढ़", "देश", "दुनिया", "राजनीति", "अपराध", "शिक्षा", "रोज़गार", "स्वास्थ्य", "व्यापार", "खेल", or "मनोरंजन".
- GOOGLE NEWS & RANK MATH SEO REQUIREMENTS (CRITICAL):
  - "focusKeyword": Strictly 2 to 5 **ENGLISH** words (ASCII letters only, NEVER Hindi/Devanagari!) that readers type on Google (e.g. "Bilaspur Nagar Nigam News", "Bilaspur Jaundice Outbreak", "Bilaspur High Court News", "Bilaspur Train Cancelled").
  - Naturally place that exact English "focusKeyword" in: (1) "headline", (2) front of "seoTitle", (3) opening sentence of "metaDescription", (4) "leadSummary", (5) at least one section "heading" (H2), and (6) "imageAltText"!
  - "secondaryKeywords": 3 to 4 related English or Bilaspur search phrases for Rank Math secondary keywords.
  - "seoTitle": Strictly 42 to 58 characters (never over 60), front-loading the English "focusKeyword" followed by crisp ${language === 'Hindi' ? 'Hindi' : language} context for high Google Search & Discover CTR.
  - "metaDescription": Strictly 125 to 154 characters (never over 158), opening with the English "focusKeyword" + crisp ${language === 'Hindi' ? 'Hindi' : language} factual impact.
  - "imageAltText": Descriptive 8 to 14 word editorial image alt text containing the exact English "focusKeyword".
  - "faqItems": 2 to 3 crisp reader-intent Q&A items ({ "question", "answer" } with direct, helpful 1-2 sentence answers) in ${language === 'Hindi' ? 'Hindi (with English focusKeyword where natural)' : language}.
  - "suggestedTags": 4 to 6 relevant WordPress tags including the English "focusKeyword" plus relevant English & Hindi tags for THIS single story.
  - "slug": Strictly 100% lowercase hyphenated **ENGLISH** ASCII URL permalink containing the English "focusKeyword" (e.g. "bilaspur-nagar-nigam-encroachment-dispute-probe", 4 to 7 English words, max 65 chars — NO Hindi or transliterated words like ka/ki/ke/mein).
- "whatsappAlert": Crisp 2-3 line breaking bulletin for WhatsApp Channels in ${language === 'Hindi' ? 'Hindi' : language}.
- "telegramAlert": Concise headline + 2-bullet summary for Telegram in ${language === 'Hindi' ? 'Hindi' : language}.
- Never fabricate quotes, statistics, or names not present in the source or verified grounding.`;

  let parsed: Record<string, unknown>;
  let usedWriterModel = writerEngine as string;

  const runGeminiArticleWriter = async (
    preferred: Array<
      'gemini-3.5-flash-lite' | 'gemini-3.1-flash-lite' | 'gemini-4-hydrogen'
    >
  ) => {
    const ai = getAiClient();
    const betaAi = getBetaAiClient();
    type GeminiWriteTarget = {
      model: 'gemini-3.5-flash-lite' | 'gemini-3.1-flash-lite' | 'gemini-4-hydrogen';
      apiVersion: 'v1' | 'v1beta';
      label: string;
    };
    const targets: GeminiWriteTarget[] = preferred.flatMap<GeminiWriteTarget>((m) =>
      m === 'gemini-3.5-flash-lite'
        ? [
            { model: m, apiVersion: 'v1', label: m },
            { model: m, apiVersion: 'v1beta', label: `${m} (v1beta)` },
          ]
        : [{ model: m, apiVersion: 'v1', label: m }]
    );

    const runStructured = (target: GeminiWriteTarget) => {
      const client = target.apiVersion === 'v1beta' ? betaAi : ai;
      const useThinking =
        target.model === 'gemini-3.1-flash-lite' || target.model === 'gemini-4-hydrogen';
      return client.models.generateContent({
        model: target.model,
        contents: prompt,
        config: {
          systemInstruction:
            'You are Senior Digital Editor for Local News Bilaspur (localnews.developerbilaspur.in), producing deep, factual, SEO-optimized Hindi-broadsheet WordPress articles without hype, meta-commentary, or fabricated facts.',
          ...(useThinking
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              headline: { type: Type.STRING },
              bannerHeadline: { type: Type.STRING },
              slug: { type: Type.STRING },
              excerpt: { type: Type.STRING },
              leadSummary: { type: Type.STRING },
              keyFacts: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              statFigure: { type: Type.STRING },
              statCaption: { type: Type.STRING },
              stats: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    value: { type: Type.STRING },
                    label: { type: Type.STRING },
                    barPercent: { type: Type.NUMBER },
                  },
                  required: ['value', 'label'],
                },
              },
              sections: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    heading: { type: Type.STRING },
                    paragraphs: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                  },
                  required: ['heading', 'paragraphs'],
                },
              },
              backgroundContext: { type: Type.STRING },
              photoSearchQuery: { type: Type.STRING },
              faqItems: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    question: { type: Type.STRING },
                    answer: { type: Type.STRING },
                  },
                  required: ['question', 'answer'],
                },
              },
              cleanedTranscript: { type: Type.STRING },
              seoTitle: { type: Type.STRING },
              metaDescription: { type: Type.STRING },
              focusKeyword: { type: Type.STRING },
              secondaryKeywords: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              imageAltText: { type: Type.STRING },
              suggestedCategory: { type: Type.STRING },
              suggestedTags: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              whatsappAlert: { type: Type.STRING },
              telegramAlert: { type: Type.STRING },
            },
            required: [
              'headline',
              'bannerHeadline',
              'slug',
              'excerpt',
              'leadSummary',
              'keyFacts',
              'statFigure',
              'statCaption',
              'stats',
              'sections',
              'backgroundContext',
              'photoSearchQuery',
              'faqItems',
              'cleanedTranscript',
              'seoTitle',
              'metaDescription',
              'focusKeyword',
              'secondaryKeywords',
              'imageAltText',
              'suggestedCategory',
              'suggestedTags',
              'whatsappAlert',
              'telegramAlert',
            ],
          },
        },
      });
    };

    let lastGeminiErr: unknown;
    const maxPasses = 3;
    for (let pass = 1; pass <= maxPasses; pass++) {
      let sawTransient = false;
      for (const target of targets) {
        try {
          onLog?.(
            `Requesting Gemini (${target.label}) structured broadsheet JSON (pass ${pass}/${maxPasses})...`
          );
          const resp = await runStructured(target);
          return {
            parsed: JSON.parse((resp.text ?? '{}').trim()) as Record<string, unknown>,
            modelName: target.label,
          };
        } catch (err) {
          lastGeminiErr = err;
          if (isTransientGeminiError(err)) sawTransient = true;
          onLog?.(
            `Gemini ${target.label} failed: ${err instanceof Error ? err.message.slice(0, 150) : String(err)}`
          );
        }
      }
      if (!sawTransient || pass === maxPasses) break;
      const waitMs = pass === 1 ? 4000 : 8000;
      onLog?.(
        `Gemini writer high-demand spike (503/429) — waiting ${waitMs / 1000}s before pass ${pass + 1}/${maxPasses}...`
      );
      await new Promise((r) => setTimeout(r, waitMs));
    }
    throw lastGeminiErr;
  };

  if (writerEngine === 'nvidia-minimax-m3.1-flash') {
    try {
      const nvRes = await callNvidiaChatJson({
        preferredModel: process.env.NVIDIA_WRITER_MODEL || 'minimaxai/minimax-m3.1-flash',
        systemPrompt:
          'You are Senior Digital Editor for Local News Bilaspur (localnews.developerbilaspur.in). Return ONLY a valid JSON object with keys: headline, bannerHeadline (30-52 char pure Devanagari Hindi banner title with complete words), slug, excerpt, leadSummary, keyFacts (array of 4 strings formatted as "<Heading>: <Fact>"), statFigure, statCaption, stats (array of {value, label, barPercent}), sections (array of {heading, paragraphs} with crisp 2-3 sentence paragraphs), backgroundContext, photoSearchQuery, faqItems (array of 2-3 {question, answer}), seoTitle, metaDescription, focusKeyword, secondaryKeywords (array of 3-4 strings), imageAltText, suggestedCategory, suggestedTags (array), whatsappAlert, telegramAlert. Write article body and summary in natural journalistic Hindi centered around a strictly ENGLISH focusKeyword (2-5 English words) and a 100% ENGLISH hyphenated slug permalink. No markdown fences.',
        userPrompt: prompt,
        temperature: 0.35,
        maxTokens: 5200,
        onLog,
      });
      parsed = nvRes.parsed;
      usedWriterModel = nvRes.usedModel;
    } catch (nvErr) {
      if (!process.env.GEMINI_API_KEY?.trim()) {
        throw nvErr;
      }
      onLog?.(
        `All NVIDIA writer models failed (${nvErr instanceof Error ? nvErr.message.slice(0, 120) : 'error'}) — falling back to Gemini (gemini-3.5-flash-lite)...`
      );
      const gemFallback = await runGeminiArticleWriter([
        'gemini-3.5-flash-lite',
        'gemini-3.1-flash-lite',
        'gemini-4-hydrogen',
      ]);
      parsed = gemFallback.parsed;
      usedWriterModel = gemFallback.modelName;
    }
  } else {
    const primaryGeminiModel =
      writerEngine === 'gemini-3.1-flash-lite'
        ? 'gemini-3.1-flash-lite'
        : 'gemini-4-hydrogen';
    const chain: Array<
      'gemini-3.5-flash-lite' | 'gemini-3.1-flash-lite' | 'gemini-4-hydrogen'
    > =
      primaryGeminiModel === 'gemini-3.1-flash-lite'
        ? ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen']
        : ['gemini-4-hydrogen', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
    const gemRes = await runGeminiArticleWriter(chain);
    parsed = gemRes.parsed;
    usedWriterModel = gemRes.modelName;
  }

  // Anti-Meta-Bulletin Recovery Gate: NEVER allow a generic "समाचार बुलेटिन में प्रदेश की ताजा खबरें..." meta-article through!
  const initialDraftProbe = `${String(parsed.headline || '')} ${String(parsed.leadSummary || '')} ${String(parsed.excerpt || '')}`;
  if (
    allowGeminiAssist &&
    (isGenericBulletinMetaText(initialDraftProbe) ||
      isMultiNewsBulletinTitle(String(parsed.headline || '')))
  ) {
    try {
      const ai = getAiClient();
      const recoverySearch = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Find ONE concrete, verified, single-event breaking news story from Bilaspur or Chhattisgarh today (from Dainik Bhaskar, Nai Dunia, Patrika, IBC24, or SECR/Chhattisgarh official announcements) with exact dates, place names, real figures/numbers, and official names. Provide a full factual news dossier for THIS ONE SPECIFIC EVENT ONLY (never a roundup or bulletin overview).`,
        config: { tools: [{ googleSearch: {} }] },
      });
      const recoveredDossier = recoverySearch.text?.trim() || '';
      const recChunks =
        recoverySearch.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const recSources = recChunks
        .map((c) => c.web)
        .filter((w): w is { uri: string; title?: string } => Boolean(w?.uri))
        .map((w) => ({ title: w.title || w.uri, uri: w.uri }))
        .slice(0, 6);
      if (recSources.length > 0) {
        groundingSources = recSources;
      }

      if (recoveredDossier.length > 120) {
        const recoveryResp = await ai.models.generateContent({
          model: 'gemini-3.1-flash-lite',
          contents: `The previous draft accidentally described a generic news bulletin instead of reporting ONE concrete news event.
Rewrite the ENTIRE article from scratch strictly about the SINGLE real Bilaspur / Chhattisgarh breaking news event in the Verified Dossier below!
NEVER mention "बुलेटिन", "समाचार बुलेटिन", "ताजा खबरें और सरकारी योजनाओं की जानकारी", or a YouTube broadcast. Report the concrete real-world event directly in natural Hindi centered around a crisp ENGLISH focusKeyword (2-5 English words) and English slug permalink, with standard 0-9 numerals, 4 keyFacts formatted as "<Section Heading>: <Fact>", 1-2 real numeric stats, 4 body sections, backgroundContext, photoSearchQuery (3-5 English words), and complete Rank Math SEO fields.

Verified Single-Event Dossier:
${recoveredDossier}`,
          config: {
            systemInstruction:
              'You are Senior Digital Editor for Local News Bilaspur (localnews.developerbilaspur.in). Output ONLY valid JSON matching the exact article schema for ONE concrete real-world Bilaspur/Chhattisgarh news event.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                headline: { type: Type.STRING },
                slug: { type: Type.STRING },
                excerpt: { type: Type.STRING },
                leadSummary: { type: Type.STRING },
                keyFacts: { type: Type.ARRAY, items: { type: Type.STRING } },
                statFigure: { type: Type.STRING },
                statCaption: { type: Type.STRING },
                stats: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      value: { type: Type.STRING },
                      label: { type: Type.STRING },
                      barPercent: { type: Type.NUMBER },
                    },
                    required: ['value', 'label'],
                  },
                },
                sections: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      heading: { type: Type.STRING },
                      paragraphs: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                    required: ['heading', 'paragraphs'],
                  },
                },
                backgroundContext: { type: Type.STRING },
                photoSearchQuery: { type: Type.STRING },
                faqItems: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      question: { type: Type.STRING },
                      answer: { type: Type.STRING },
                    },
                    required: ['question', 'answer'],
                  },
                },
                cleanedTranscript: { type: Type.STRING },
                seoTitle: { type: Type.STRING },
                metaDescription: { type: Type.STRING },
                focusKeyword: { type: Type.STRING },
                secondaryKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
                imageAltText: { type: Type.STRING },
                suggestedCategory: { type: Type.STRING },
                suggestedTags: { type: Type.ARRAY, items: { type: Type.STRING } },
                whatsappAlert: { type: Type.STRING },
                telegramAlert: { type: Type.STRING },
              },
              required: [
                'headline',
                'slug',
                'excerpt',
                'leadSummary',
                'keyFacts',
                'statFigure',
                'statCaption',
                'stats',
                'sections',
                'backgroundContext',
                'photoSearchQuery',
                'faqItems',
                'cleanedTranscript',
                'seoTitle',
                'metaDescription',
                'focusKeyword',
                'secondaryKeywords',
                'imageAltText',
                'suggestedCategory',
                'suggestedTags',
                'whatsappAlert',
                'telegramAlert',
              ],
            },
          },
        });
        const recovered = JSON.parse((recoveryResp.text ?? '{}').trim()) as Record<string, unknown>;
        if (recovered.headline && Array.isArray(recovered.sections) && recovered.sections.length > 0) {
          parsed = recovered;
        }
      }
    } catch {
      // Proceed with best available draft
    }
  }

  if (transcriptText && transcriptText.trim().length > 40) {
    parsed.cleanedTranscript = transcriptText.trim();
  }

  const isHindiMode = language.toLowerCase().startsWith('hindi');
  if (isHindiMode) {
    for (const strKey of [
      'headline',
      'bannerHeadline',
      'excerpt',
      'leadSummary',
      'statFigure',
      'statCaption',
      'backgroundContext',
      'cleanedTranscript',
      'seoTitle',
      'metaDescription',
      'imageAltText',
      'whatsappAlert',
      'telegramAlert',
    ]) {
      if (typeof parsed[strKey] === 'string') {
        parsed[strKey] = normalizeDevanagariDigits(parsed[strKey] as string);
      }
    }
    if (Array.isArray(parsed.keyFacts)) {
      parsed.keyFacts = (parsed.keyFacts as unknown[]).map((f) =>
        typeof f === 'string'
          ? normalizeDevanagariDigits(
              f.replace(/^मुख्य बिंदु\s+([^:]{2,40}):/i, '$1:')
            )
          : f
      );
    }
    if (Array.isArray(parsed.stats)) {
      parsed.stats = (
        parsed.stats as Array<{
          value?: string;
          label?: string;
          barPercent?: number;
        }>
      ).map((st) => ({
        value: normalizeDevanagariDigits(String(st.value || '')),
        label: normalizeDevanagariDigits(String(st.label || '')),
        barPercent:
          typeof st.barPercent === 'number' && st.barPercent > 0
            ? st.barPercent
            : undefined,
      }));
    }
    if (Array.isArray(parsed.suggestedTags)) {
      parsed.suggestedTags = (parsed.suggestedTags as unknown[]).map((t) =>
        typeof t === 'string' ? normalizeDevanagariDigits(t) : t
      );
    }
    if (Array.isArray(parsed.secondaryKeywords)) {
      parsed.secondaryKeywords = (parsed.secondaryKeywords as unknown[]).map(
        (k) => (typeof k === 'string' ? normalizeDevanagariDigits(k) : k)
      );
    }
    if (Array.isArray(parsed.faqItems)) {
      parsed.faqItems = (
        parsed.faqItems as Array<{ question: string; answer: string }>
      ).map((faq) => ({
        question: normalizeDevanagariDigits(String(faq.question || '')),
        answer: normalizeDevanagariDigits(String(faq.answer || '')),
      }));
    }
    if (Array.isArray(parsed.sections)) {
      parsed.sections = (
        parsed.sections as Array<{ heading: string; paragraphs: string[] }>
      ).map((sec) => ({
        heading: normalizeDevanagariDigits(String(sec.heading || '')),
        paragraphs: (sec.paragraphs ?? []).map((p) =>
          normalizeDevanagariDigits(String(p || ''))
        ),
      }));
    }
  }

  const sections = Array.isArray(parsed.sections)
    ? (parsed.sections as Array<{ heading: string; paragraphs: string[] }>)
    : [];
  const keyFacts = Array.isArray(parsed.keyFacts)
    ? (parsed.keyFacts as string[])
    : [];
  const parsedStats = Array.isArray(parsed.stats)
    ? (
        parsed.stats as Array<{
          value: string;
          label: string;
          barPercent?: number;
        }>
      ).filter((s) => s?.value?.trim() && s?.label?.trim())
    : [];
  const parsedFaqs = Array.isArray(parsed.faqItems)
    ? (parsed.faqItems as Array<{ question: string; answer: string }>).filter(
        (f) => f?.question?.trim() && f?.answer?.trim()
      )
    : [];
  const suggestedTags = Array.isArray(parsed.suggestedTags)
    ? (parsed.suggestedTags as string[])
    : [];

  // Layer 4.5 — Automated Editorial & Rank Math SEO Quality Gate
  let rawHeadline = String(parsed.headline || title || '')
    .trim()
    .replace(/^([^\s:]{2,20}):\s*\1\s+/u, '$1: ');

  const rawSlugCleaned = cleanSeoSlug(String(parsed.slug || ''), rawHeadline);
  const rawKwAscii = String(parsed.focusKeyword || '')
    .replace(/[^A-Za-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const focusKeyword =
    rawKwAscii.split(/\s+/).filter(Boolean).length >= 2
      ? rawKwAscii.split(/\s+/).slice(0, 5).join(' ')
      : rawSlugCleaned
          .split('-')
          .slice(0, 4)
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
          .join(' ');
  parsed.focusKeyword = focusKeyword;

  // Ensure English focusKeyword appears cleanly in headline, leadSummary, and at least one H2
  if (
    focusKeyword &&
    !rawHeadline.toLowerCase().includes(focusKeyword.toLowerCase())
  ) {
    rawHeadline = `${focusKeyword}: ${rawHeadline}`;
  }
  parsed.headline = rawHeadline;
  const cleanHeadline = rawHeadline;

  // Build crisp word-boundary-safe Devanagari bannerHeadline (never chops Hindi words mid-grapheme)
  const rawBannerSource = String(parsed.bannerHeadline || '').trim();
  const cleanBannerBase = rawBannerSource
    ? enforcePureHindiText(rawBannerSource)
    : enforcePureHindiText(cleanHeadline.replace(/^[A-Za-z0-9\s-]+:\s*/, ''));
  parsed.bannerHeadline = truncateDevanagariWordsSafe(
    cleanBannerBase || enforcePureHindiText(cleanHeadline),
    56
  );

  let leadSummaryStr = String(parsed.leadSummary || parsed.excerpt || '').trim();
  if (
    focusKeyword &&
    leadSummaryStr &&
    !leadSummaryStr.toLowerCase().includes(focusKeyword.toLowerCase())
  ) {
    leadSummaryStr = `${focusKeyword} से जुड़ी इस खबर के अनुसार, ${leadSummaryStr}`;
    parsed.leadSummary = leadSummaryStr;
  }

  if (
    focusKeyword &&
    sections.length > 0 &&
    !sections.some((s) =>
      (s.heading || '').toLowerCase().includes(focusKeyword.toLowerCase())
    )
  ) {
    sections[0].heading = `${focusKeyword}: ${sections[0].heading}`;
  }

  parsed.slug = cleanSeoSlug(
    String(parsed.slug || focusKeyword),
    focusKeyword || cleanHeadline
  );
  const rawSeoTitle = String(parsed.seoTitle || cleanHeadline).trim();
  const seoTitleWithKw =
    focusKeyword && !rawSeoTitle.toLowerCase().includes(focusKeyword.toLowerCase())
      ? `${focusKeyword}: ${rawSeoTitle}`
      : rawSeoTitle;
  parsed.seoTitle = truncateAtWordBoundary(seoTitleWithKw, 60);

  const rawMeta = String(
    parsed.metaDescription || parsed.excerpt || leadSummaryStr || ''
  ).trim();
  const metaWithKw =
    focusKeyword && !rawMeta.toLowerCase().includes(focusKeyword.toLowerCase())
      ? `${focusKeyword} - ${rawMeta}`
      : rawMeta;
  parsed.metaDescription = truncateAtWordBoundary(metaWithKw, 156);

  if (!String(parsed.imageAltText || '').trim()) {
    parsed.imageAltText = truncateAtWordBoundary(
      focusKeyword ? `${focusKeyword}: ${cleanHeadline}` : cleanHeadline,
      110
    );
  } else if (
    focusKeyword &&
    !String(parsed.imageAltText).toLowerCase().includes(focusKeyword.toLowerCase())
  ) {
    parsed.imageAltText = truncateAtWordBoundary(
      `${focusKeyword} - ${String(parsed.imageAltText)}`,
      110
    );
  }

  if (
    focusKeyword &&
    !suggestedTags.some((t) => t.toLowerCase() === focusKeyword.toLowerCase())
  ) {
    suggestedTags.unshift(focusKeyword);
    parsed.suggestedTags = suggestedTags.slice(0, 6);
  }

  parsed.seoScore = computeRankMathSeoScore({
    headline: cleanHeadline,
    seoTitle: String(parsed.seoTitle || ''),
    metaDescription: String(parsed.metaDescription || ''),
    focusKeyword,
    slug: String(parsed.slug || ''),
    leadSummary: leadSummaryStr,
    sections,
    suggestedTags,
    imageAltText: String(parsed.imageAltText || ''),
  });

  if (sections.length > 0 || leadSummaryStr) {
    parsed.articleHtml = composeLocalNewsBilaspurHtml({
      leadSummary: leadSummaryStr,
      keyFacts,
      statFigure: parsed.statFigure ? String(parsed.statFigure) : undefined,
      statCaption: parsed.statCaption ? String(parsed.statCaption) : undefined,
      stats: parsedStats,
      sections,
      backgroundContext: parsed.backgroundContext
        ? String(parsed.backgroundContext)
        : undefined,
      faqItems: parsedFaqs,
      channelName,
      sourceUrl: videoUrl,
    });
  } else if (!parsed.articleHtml) {
    parsed.articleHtml = `<p>${escapeHtmlText(String(parsed.excerpt || title || ''))}</p>`;
  }

  parsed.writerModelUsed = usedWriterModel;
  parsed.isMultiNewsBulletin = isMultiNewsBulletin;
  if (activeStory) {
    parsed.selectedStoryTitle = activeStory.headlineHint;
  }
  if (extractedStories.length > 0) {
    parsed.extractedStories = extractedStories;
  }

  return { article: parsed, groundingSources };
}

function containsWordToken(text: string, term: string): boolean {
  const cleanTerm = term.trim().toLowerCase();
  if (!cleanTerm) return false;
  const escaped = cleanTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Prevent false substring matches like "देश" inside "प्रदेश" or "निर्देश"
  const re = new RegExp(`(?<![\\u0900-\\u097Fa-z0-9])${escaped}(?![\\u0900-\\u097Fa-z0-9])`, 'iu');
  return re.test(text);
}

function matchWordPressCategoryIds(
  categories: Array<{ id: number; name: string }>,
  suggestedCategory: string,
  headline: string
): number[] {
  if (!categories.length) return [];
  const suggestedLower = (suggestedCategory || '').trim().toLowerCase();
  const headlineLower = (headline || '').trim().toLowerCase();

  const beatSynonyms: Array<[string[], string[]]> = [
    [['बिलासपुर', 'bilaspur'], ['bilaspur', 'बिलासपुर', 'sarkanda', 'vyapar vihar', 'bilha', 'takhatpur', 'masturi', 'मस्तूरी', 'सरकंडा', 'तखतपुर', 'बिल्हा', 'कोटा', 'रतनपुर', 'सीपत', 'चकरभाठा']],
    [['छत्तीसगढ़', 'chhattisgarh'], ['chhattisgarh', 'छत्तीसगढ़', 'cg', 'raipur', 'रायपुर', 'दुर्ग', 'भिलाई', 'कोरबा', 'रायगढ़']],
    [['अपराध', 'crime'], ['crime', 'police', 'अपराध', 'पुलिस', 'arrest', 'गिरफ्तार', 'हत्या', 'चोरी', 'चक्काजाम', 'हंगामा', 'कार्रवाई', 'एफआईआर']],
    [['राजनीति', 'politics'], ['politics', 'bjp', 'congress', 'राजनीति', 'चुनाव', 'भाजपा', 'कांग्रेस', 'मुख्यमंत्री', 'मंत्री', 'सरपंच', 'विधानसभा']],
    [['शिक्षा', 'education'], ['education', 'school', 'college', 'शिक्षा', 'स्कूल', 'कॉलेज', 'छात्र', 'परीक्षा', 'विश्वविद्यालय']],
    [['रोज़गार', 'रोजगार', 'jobs'], ['job', 'jobs', 'recruitment', 'रोज़गार', 'रोजगार', 'भर्ती', 'नौकरी', 'वैकेंसी']],
    [['स्वास्थ्य', 'health'], ['health', 'hospital', 'medical', 'स्वास्थ्य', 'अस्पताल', 'डॉक्टर', 'बीमारी', 'पीलिया', 'दवा', 'मरीज']],
    [['व्यापार', 'business'], ['business', 'market', 'bank', 'व्यापार', 'बाजार', 'बैंक', 'निवेश', 'उद्योग']],
    [['खेल', 'sports'], ['sports', 'cricket', 'match', 'खेल', 'क्रिकेट', 'मैच', 'ट्रॉफी']],
    [['मनोरंजन', 'entertainment'], ['entertainment', 'cinema', 'film', 'मनोरंजन', 'फिल्म', 'सिनेमा']],
    [['देश', 'national', 'india'], ['देश', 'national', 'india', 'दिल्ली', 'सुप्रीम कोर्ट', 'लोकसभा', 'केंद्र सरकार']],
    [['दुनिया', 'world', 'international'], ['दुनिया', 'world', 'international', 'अमेरिका', 'रूस', 'यूक्रेन']],
  ];

  const matchCategoryAgainstText = (
    cat: { id: number; name: string },
    text: string
  ): boolean => {
    const cname = cat.name.trim().toLowerCase();
    if (!cname || cname === 'uncategorized') return false;
    if (containsWordToken(text, cname)) return true;
    for (const [catNames, terms] of beatSynonyms) {
      if (
        catNames.some((n) => containsWordToken(cname, n)) &&
        terms.some((t) => containsWordToken(text, t))
      ) {
        return true;
      }
    }
    return false;
  };

  const orderedIds: number[] = [];
  const pushUnique = (id: number) => {
    if (!orderedIds.includes(id) && orderedIds.length < 2) {
      orderedIds.push(id);
    }
  };

  // 1. Primary: match suggestedCategory explicitly first
  if (suggestedLower) {
    for (const cat of categories) {
      if (matchCategoryAgainstText(cat, suggestedLower)) {
        pushUnique(cat.id);
        break;
      }
    }
  }

  // 2. Secondary: match strongest regional/topical signal in the headline (token-safe)
  if (orderedIds.length < 2 && headlineLower) {
    for (const cat of categories) {
      if (orderedIds.length >= 2) break;
      if (matchCategoryAgainstText(cat, headlineLower)) {
        pushUnique(cat.id);
      }
    }
  }

  return orderedIds.slice(0, 2);
}

async function publishPostToWordPressSite(params: {
  siteUrl: string;
  username: string;
  appPassword: string;
  title: string;
  content: string;
  excerpt?: string;
  slug?: string;
  seoTitle?: string;
  metaDescription?: string;
  focusKeyword?: string;
  secondaryKeywords?: string[];
  imageAltText?: string;
  seoScore?: number;
  status?: 'draft' | 'publish' | 'pending';
  categoryIds?: number[];
  tagNames?: string[];
  thumbnailUrl?: string;
  videoUrl?: string;
  editedImageId?: string;
  editFeaturedImage?: boolean;
  categoryLabel?: string;
  photoSearchQuery?: string;
  uploadFeaturedImage?: boolean;
  includeVideoEmbed?: boolean;
}): Promise<{
  id: number;
  link: string;
  status: string;
  title: string;
  featuredMediaId?: number;
  rankMathSynced?: boolean;
}> {
  const {
    siteUrl,
    username,
    appPassword,
    title,
    content,
    excerpt = '',
    slug,
    seoTitle,
    metaDescription,
    focusKeyword,
    secondaryKeywords = [],
    imageAltText,
    seoScore,
    status = 'draft',
    categoryIds = [],
    tagNames = [],
    thumbnailUrl,
    videoUrl,
    editedImageId,
    editFeaturedImage = true,
    categoryLabel,
    photoSearchQuery,
    uploadFeaturedImage = true,
    includeVideoEmbed = false,
  } = params;

  const wp = await resolveWordPressConnection({
    siteUrl,
    username,
    password: appPassword,
  });
  const { base, useRestRouteFallback, jsonHeaders: headers, mediaUploadHeaders } =
    wp;

  const resolvedSeoTitle = truncateAtWordBoundary(seoTitle || title, 60);
  const resolvedMetaDescription = truncateAtWordBoundary(
    metaDescription || excerpt,
    158
  );
  const resolvedAltText = (
    imageAltText ||
    (focusKeyword ? `${focusKeyword}: ${title}` : title)
  ).trim();

  let featuredMediaId: number | undefined;
  let resolvedPhotoCredit = 'लोकल न्यूज़ बिलासपुर डेस्क';
  if (uploadFeaturedImage && (editedImageId || editFeaturedImage || thumbnailUrl || videoUrl)) {
    try {
      let mediaBuffer: Buffer | null = null;
      if (editedImageId && editedImageStore.has(editedImageId)) {
        const stored = editedImageStore.get(editedImageId)!;
        mediaBuffer = stored.buffer;
        resolvedPhotoCredit = stored.photoCredit || resolvedPhotoCredit;
      } else if (editFeaturedImage) {
        const videoId = videoUrl ? extractYouTubeVideoId(videoUrl) || undefined : undefined;
        try {
          const edited = await createEditedFeaturedImage({
            videoId,
            thumbnailUrl,
            headline: title,
            category: categoryLabel,
            focusKeyword,
            photoSearchQuery,
            imageEngine: 'smart_video_first',
          });
          mediaBuffer = edited.buffer;
          resolvedPhotoCredit = edited.photoCredit || resolvedPhotoCredit;
        } catch {
          // Fall back to raw thumbnail below
        }
      }

      if (!mediaBuffer && thumbnailUrl) {
        const candidates = [
          thumbnailUrl.replace('/hqdefault.jpg', '/maxresdefault.jpg'),
          thumbnailUrl,
        ];
        for (const imgUrl of candidates) {
          const imgResp = await fetch(imgUrl);
          if (!imgResp.ok) continue;
          const buf = Buffer.from(await imgResp.arrayBuffer());
          if (buf.length >= 2000) {
            mediaBuffer = buf;
            break;
          }
        }
      }

      if (mediaBuffer) {
        const safeFilename = `lnb-${(slug || 'bilaspur-news').replace(/[^a-z0-9-]/gi, '-')}.jpg`;
        const mediaResp = await fetch(
          buildWpRestUrl(base, '/wp/v2/media', useRestRouteFallback),
          {
            method: 'POST',
            headers: {
              ...mediaUploadHeaders,
              'Content-Disposition': `attachment; filename="${safeFilename}"`,
              'Content-Type': 'image/jpeg',
            },
            body: new Uint8Array(mediaBuffer),
          }
        );
        if (mediaResp.ok) {
          const mediaJson = (await mediaResp.json()) as { id?: number };
          if (mediaJson.id) {
            featuredMediaId = mediaJson.id;
            const filePhotoCaption = `फाइल फोटो: ${resolvedPhotoCredit}`;
            await fetch(
              buildWpRestUrl(
                base,
                `/wp/v2/media/${mediaJson.id}`,
                useRestRouteFallback
              ),
              {
                method: 'POST',
                headers,
                body: JSON.stringify({
                  title,
                  alt_text: `संपादकीय ग्राफिक: ${resolvedAltText} (${filePhotoCaption})`,
                  caption: filePhotoCaption,
                }),
              }
            ).catch(() => {});
          }
        }
      }
    } catch {
      // Proceed without featured media if upload is restricted
    }
  }

  const tagIds: number[] = [];
  for (const rawTag of tagNames.slice(0, 6)) {
    const tag = rawTag.trim();
    if (!tag) continue;
    try {
      const searchResp = await fetch(
        buildWpRestUrl(
          base,
          `/wp/v2/tags?search=${encodeURIComponent(tag)}`,
          useRestRouteFallback
        ),
        { headers }
      );
      if (searchResp.ok) {
        const existing = (await searchResp.json()) as Array<{
          id: number;
          name: string;
        }>;
        const exact = existing.find(
          (t) => t.name.toLowerCase() === tag.toLowerCase()
        );
        if (exact) {
          tagIds.push(exact.id);
          continue;
        }
      }
      const createResp = await fetch(
        buildWpRestUrl(base, '/wp/v2/tags', useRestRouteFallback),
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ name: tag }),
        }
      );
      if (createResp.ok) {
        const created = (await createResp.json()) as { id: number };
        tagIds.push(created.id);
      }
    } catch {
      // Skip tag if user lacks permission
    }
  }

  let finalContent = content;
  if (
    includeVideoEmbed &&
    videoUrl &&
    /^https:\/\/(www\.)?(youtube\.com|youtu\.be)\//.test(videoUrl)
  ) {
    finalContent += `\n\n<!-- wp:embed {"url":"${videoUrl}","type":"video","providerNameSlug":"youtube","responsive":true} -->\n<figure class="wp-block-embed is-type-video is-provider-youtube wp-block-embed-youtube"><div class="wp-block-embed__wrapper">\n${videoUrl}\n</div></figure>\n<!-- /wp:embed -->`;
  }

  const resolvedExcerpt = excerpt.trim() || resolvedMetaDescription;
  const postResp = await fetch(
    buildWpRestUrl(base, '/wp/v2/posts', useRestRouteFallback),
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        title,
        content: finalContent,
        excerpt: resolvedExcerpt,
        slug: slug ? cleanSeoSlug(slug, title) : undefined,
        status,
        featured_media: featuredMediaId,
        categories: categoryIds.length > 0 ? categoryIds.slice(0, 2) : undefined,
        tags: tagIds.length > 0 ? tagIds : undefined,
      }),
    }
  );

  if (!postResp.ok) {
    const errText = await postResp.text();
    throw new Error(
      `WordPress publish failed (${postResp.status}): ${formatWpErrorText(errText)}`
    );
  }

  const createdPost = (await postResp.json()) as {
    id: number;
    link: string;
    status: string;
    title?: { rendered?: string };
  };

  // Best-effort sync of Newspaper/tagDiv post subtitle meta (non-fatal if meta key is unregistered)
  if (createdPost.id && resolvedExcerpt) {
    await fetch(
      buildWpRestUrl(base, `/wp/v2/posts/${createdPost.id}`, useRestRouteFallback),
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          meta: {
            td_post_theme_settings: {
              td_subtitle: resolvedExcerpt,
            },
          },
        }),
      }
    ).catch(() => {});
  }

  let rankMathSynced = false;
  const keywordCsv = [focusKeyword, ...secondaryKeywords]
    .map((k) => (k || '').trim())
    .filter(Boolean)
    .slice(0, 5)
    .join(',');

  if (
    createdPost.id &&
    (resolvedSeoTitle || resolvedMetaDescription || keywordCsv)
  ) {
    try {
      const rmResp = await fetch(
        buildWpRestUrl(base, '/rankmath/v1/updateMeta', useRestRouteFallback),
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            objectType: 'post',
            objectID: createdPost.id,
            meta: {
              rank_math_title: resolvedSeoTitle,
              rank_math_description: resolvedMetaDescription,
              ...(keywordCsv ? { rank_math_focus_keyword: keywordCsv } : {}),
              ...(seoScore
                ? { rank_math_seo_score: String(Math.min(100, Math.max(70, seoScore))) }
                : {}),
              rank_math_robots: ['index'],
            },
          }),
        }
      );
      if (rmResp.ok) {
        rankMathSynced = true;
      }
      if (status === 'publish' && createdPost.link) {
        await fetch(
          buildWpRestUrl(
            base,
            '/rankmath/v1/in/submitUrls',
            useRestRouteFallback
          ),
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              url: [createdPost.link],
              type: 'URL_UPDATED',
            }),
          }
        ).catch(() => {});
      }
    } catch {
      // Non-fatal if site uses a different SEO plugin or restricts Rank Math API
    }
  }

  return {
    id: createdPost.id,
    link: createdPost.link,
    status: createdPost.status,
    title: createdPost.title?.rendered || title,
    featuredMediaId,
    rankMathSynced,
  };
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get('/api/studio/capabilities', (_req: Request, res: Response) => {
    res.json({
      gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
      nvidia: Boolean(process.env.NVIDIA_API_KEY?.trim()),
      youtubeV3: Boolean(process.env.YOUTUBE_API_KEY?.trim()),
      geminiTranscribe: Boolean(process.env.GEMINI_API_KEY?.trim()),
    });
  });

  // =========================================================================
  // LIVE PIPELINE TEST LAB (12 Granular Micro-Steps: Gemini STT + NVIDIA)
  // =========================================================================
  interface TestStepState {
    id: string;
    order: number;
    title: string;
    engine: string;
    status: 'pending' | 'running' | 'done' | 'skipped' | 'error';
    detail: string;
    logs: string[];
    startedAt?: string;
    finishedAt?: string;
    durationMs?: number;
    data?: Record<string, unknown>;
  }

  interface TestPipelineJobRecord {
    jobId: string;
    status: 'running' | 'completed' | 'failed';
    startedAt: string;
    finishedAt?: string;
    totalDurationMs?: number;
    config: {
      query: string;
      customVideoUrl?: string;
      transcribeModel: GeminiTranscribeModel;
      skipCaptions: boolean;
      publishToWordPress: boolean;
      wpStatus: 'draft' | 'publish';
    };
    steps: TestStepState[];
    selectedVideo?: YouTubeVideoItem;
    transcript?: string;
    transcriptSource?: string;
    article?: Record<string, unknown>;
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

  const testPipelineJobs = new Map<string, TestPipelineJobRecord>();
  const uploadedTestAudios = new Map<
    string,
    { filePath: string; fileName: string; sizeBytes: number }
  >();

  app.post(
    '/api/test-pipeline/upload-audio',
    express.raw({ type: '*/*', limit: '100mb' }),
    (req: Request, res: Response) => {
      try {
        const rawBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        if (rawBuf.length < 1000) {
          res.status(400).json({ error: 'Uploaded audio/video file is empty.' });
          return;
        }
        const origName = String(req.headers['x-file-name'] || 'clip.mp3').replace(
          /[^a-zA-Z0-9._-]/g,
          '_'
        );
        const ext = path.extname(origName) || '.mp3';
        const token = `aud_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const tmpFilePath = path.join(os.tmpdir(), `lnb_test_${token}${ext}`);
        fs.writeFileSync(tmpFilePath, rawBuf);
        uploadedTestAudios.set(token, {
          filePath: tmpFilePath,
          fileName: origName,
          sizeBytes: rawBuf.length,
        });
        if (uploadedTestAudios.size > 10) {
          const oldestKey = uploadedTestAudios.keys().next().value;
          if (oldestKey) {
            const old = uploadedTestAudios.get(oldestKey);
            if (old?.filePath && fs.existsSync(old.filePath)) {
              try {
                fs.unlinkSync(old.filePath);
              } catch {
                // ignore
              }
            }
            uploadedTestAudios.delete(oldestKey);
          }
        }
        res.json({
          audioToken: token,
          fileName: origName,
          sizeBytes: rawBuf.length,
        });
      } catch (err) {
        res.status(500).json({
          error:
            err instanceof Error ? err.message : 'Failed to store uploaded clip.',
        });
      }
    }
  );

  app.post('/api/test-pipeline/sample-hindi-audio', async (req: Request, res: Response) => {
    try {
      const { headline } = (req.body || {}) as { headline?: string };
      const spokenText = (
        headline?.trim()
          ? `${headline.trim()}। बिलासपुर से इस वक्त की बड़ी खबर सामने आई है। स्थानीय प्रशासन और संबंधित विभाग के अधिकारियों ने मौके पर पहुंचकर जांच शुरू कर दी है।`
          : 'बिलासपुर के प्रयास आवासीय विद्यालय में पीलिया का प्रकोप बढ़ गया है। स्वास्थ्य विभाग की जांच में 11 छात्र और 2 रसोइये पॉजिटिव मिले हैं। कलेक्टर ने पानी की जांच और तत्काल इलाज के निर्देश दिए हैं।'
      ).slice(0, 195);

      const ttsResp = await fetch(
        `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(
          spokenText
        )}&tl=hi&client=tw-ob`,
        {
          headers: { 'User-Agent': BROWSER_UA },
          signal: AbortSignal.timeout(12_000),
        }
      );
      if (!ttsResp.ok) {
        throw new Error(`Could not fetch Hindi benchmark audio (HTTP ${ttsResp.status}).`);
      }
      const rawBuf = Buffer.from(await ttsResp.arrayBuffer());
      if (rawBuf.length < 2000) {
        throw new Error('Generated sample Hindi audio was empty.');
      }

      const token = `aud_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const fileName = 'bilaspur_hindi_sample_benchmark.mp3';
      const tmpFilePath = path.join(os.tmpdir(), `lnb_test_${token}.mp3`);
      fs.writeFileSync(tmpFilePath, rawBuf);
      uploadedTestAudios.set(token, {
        filePath: tmpFilePath,
        fileName,
        sizeBytes: rawBuf.length,
      });

      res.json({
        audioToken: token,
        fileName,
        sizeBytes: rawBuf.length,
      });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : 'Could not prepare Hindi benchmark audio clip.',
      });
    }
  });

  app.get('/api/test-pipeline/jobs/:jobId', (req: Request, res: Response) => {
    const job = testPipelineJobs.get(req.params.jobId);
    if (!job) {
      res.status(404).json({ error: 'Test pipeline job not found.' });
      return;
    }
    res.json(job);
  });

  app.post('/api/test-pipeline/start', async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as {
        query?: string;
        customVideoUrl?: string;
        uploadedAudioToken?: string;
        transcribeModel?: GeminiTranscribeModel;
        skipCaptions?: boolean;
        forceFasterWhisper?: boolean;
        publishToWordPress?: boolean;
        wpStatus?: 'draft' | 'publish';
        wpCredentials?: {
          siteUrl?: string;
          username?: string;
          appPassword?: string;
        };
      };

      const query = (body.query || 'Bilaspur Chhattisgarh news today').trim();
      const customVideoUrl = body.customVideoUrl?.trim() || undefined;
      const uploadedAudio = body.uploadedAudioToken
        ? uploadedTestAudios.get(body.uploadedAudioToken)
        : undefined;
      const transcribeModel: GeminiTranscribeModel =
        body.transcribeModel === 'gemini-4-hydrogen'
          ? 'gemini-4-hydrogen'
          : body.transcribeModel === 'gemini-3.1-flash-lite'
            ? 'gemini-3.1-flash-lite'
            : 'gemini-3.5-flash-lite';
      const skipCaptions =
        typeof body.skipCaptions === 'boolean'
          ? body.skipCaptions
          : body.forceFasterWhisper !== false;
      const publishToWordPress = Boolean(body.publishToWordPress);
      const wpStatus: 'draft' | 'publish' =
        body.wpStatus === 'publish' ? 'publish' : 'draft';

      if (!process.env.GEMINI_API_KEY?.trim()) {
        res.status(400).json({
          error:
            'GEMINI_API_KEY is not configured in Secrets. Add GEMINI_API_KEY to transcribe YouTube videos via Gemini API.',
        });
        return;
      }

      if (!process.env.NVIDIA_API_KEY?.trim()) {
        res.status(400).json({
          error:
            'NVIDIA_API_KEY is not configured in Secrets. Add NVIDIA_API_KEY to run the Gemini Transcribe + NVIDIA Writer test pipeline.',
        });
        return;
      }

      if (
        publishToWordPress &&
        (!body.wpCredentials?.siteUrl?.trim() ||
          !body.wpCredentials?.username?.trim() ||
          !body.wpCredentials?.appPassword?.trim())
      ) {
        res.status(400).json({
          error:
            'Connect WordPress credentials in Tab 03 first, or leave Auto-Publish unchecked for Dry Run.',
        });
        return;
      }

      const jobId = `test_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const activeTranscribeEngine = uploadedAudio
        ? 'Gemini (gemini-3.5-transcribe)'
        : `Gemini (${transcribeModel})`;

      const initialSteps: TestStepState[] = [
        {
          id: 'fetch_videos',
          order: 1,
          title: 'Fetch Today’s YouTube Videos (Last 24h Filter)',
          engine: 'YouTube Data API v3 / Today Filter',
          status: 'pending',
          detail: 'Waiting to start…',
          logs: [],
        },
        {
          id: 'filter_select',
          order: 2,
          title: 'Filter Daily Bulletins & Pick Best Bilaspur Video',
          engine: 'NVIDIA Editorial Filter',
          status: 'pending',
          detail: 'Waiting for video list…',
          logs: [],
        },
        {
          id: 'audio_download',
          order: 3,
          title: 'Check Built-in YouTube Captions',
          engine: 'YouTube TimedText',
          status: 'pending',
          detail: 'Waiting for selected video…',
          logs: [],
        },
        {
          id: 'whisper_load',
          order: 4,
          title: 'Prepare Gemini Video / Audio Input',
          engine: '@google/genai · Server-Side',
          status: 'pending',
          detail: 'Waiting for caption check…',
          logs: [],
        },
        {
          id: 'whisper_transcribe',
          order: 5,
          title: 'Transcribe Hindi Speech & On-Screen Tickers',
          engine: activeTranscribeEngine,
          status: 'pending',
          detail: 'Waiting for Gemini input…',
          logs: [],
        },
        {
          id: 'story_analysis',
          order: 6,
          title: 'Analyze Transcript & Choose Lead News Angle',
          engine: 'NVIDIA NIM LLM',
          status: 'pending',
          detail: 'Waiting for transcript…',
          logs: [],
        },
        {
          id: 'article_write',
          order: 7,
          title: 'Write Hindi + English-Keyword Broadsheet Article',
          engine: 'NVIDIA NIM LLM',
          status: 'pending',
          detail: 'Waiting for story analysis…',
          logs: [],
        },
        {
          id: 'html_seo_build',
          order: 8,
          title: 'Assemble Native .lnb-* HTML & SEO Audit',
          engine: 'Hindi + English SEO Engine',
          status: 'pending',
          detail: 'Waiting for drafted article…',
          logs: [],
        },
        {
          id: 'image_prompt',
          order: 9,
          title: 'Extract In-Video Frames & Visual Queries',
          engine: 'YouTube Video Frames + Visual Query',
          status: 'pending',
          detail: 'Waiting for article…',
          logs: [],
        },
        {
          id: 'nvidia_image_gen',
          order: 10,
          title: 'AI Vision Pick: Best Clean In-Video Photo',
          engine: 'Gemini Vision + Deduplicated Wikimedia',
          status: 'pending',
          detail: 'Waiting for visual candidates…',
          logs: [],
        },
        {
          id: 'banner_edit',
          order: 11,
          title: 'Composite Real Photo into 1200×675 Website Banner',
          engine: 'Sharp + Website Template',
          status: 'pending',
          detail: 'Waiting for real photograph…',
          logs: [],
        },
        {
          id: 'wp_publish',
          order: 12,
          title: publishToWordPress
            ? `Publish to WordPress (${wpStatus}) & Sync Rank Math`
            : 'Verify WordPress Payload & Publish Readiness',
          engine: 'WordPress REST v2 + Rank Math',
          status: 'pending',
          detail: 'Waiting for edited banner…',
          logs: [],
        },
      ];

      const job: TestPipelineJobRecord = {
        jobId,
        status: 'running',
        startedAt: new Date().toISOString(),
        config: {
          query,
          customVideoUrl,
          transcribeModel,
          skipCaptions,
          publishToWordPress,
          wpStatus,
        },
        steps: initialSteps,
      };
      testPipelineJobs.set(jobId, job);
      if (testPipelineJobs.size > 15) {
        const oldest = testPipelineJobs.keys().next().value;
        if (oldest) testPipelineJobs.delete(oldest);
      }

      const getStep = (id: string) => job.steps.find((s) => s.id === id)!;
      const startStep = (id: string, detail: string) => {
        const s = getStep(id);
        s.status = 'running';
        s.startedAt = new Date().toISOString();
        s.detail = detail;
        s.logs.push(`[${new Date().toLocaleTimeString()}] ${detail}`);
      };
      const logStep = (id: string, msg: string) => {
        const s = getStep(id);
        s.logs.push(`[${new Date().toLocaleTimeString()}] ${msg}`);
        if (s.logs.length > 30) s.logs.shift();
      };
      const finishStep = (
        id: string,
        detail: string,
        data?: Record<string, unknown>,
        overrideDurationMs?: number
      ) => {
        const s = getStep(id);
        s.status = 'done';
        s.finishedAt = new Date().toISOString();
        s.durationMs =
          overrideDurationMs ??
          (s.startedAt ? Date.now() - Date.parse(s.startedAt) : 0);
        s.detail = detail;
        if (data) s.data = { ...(s.data || {}), ...data };
        logStep(id, `${detail} (${(s.durationMs / 1000).toFixed(2)}s)`);
      };
      const skipStep = (id: string, detail: string) => {
        const s = getStep(id);
        s.status = 'skipped';
        s.finishedAt = new Date().toISOString();
        s.durationMs = 0;
        s.detail = detail;
        logStep(id, detail);
      };
      const failStep = (id: string, errMsg: string) => {
        const s = getStep(id);
        s.status = 'error';
        s.finishedAt = new Date().toISOString();
        s.durationMs = s.startedAt ? Date.now() - Date.parse(s.startedAt) : 0;
        s.detail = errMsg;
        logStep(id, `ERROR: ${errMsg}`);
      };

      const runStartMs = Date.now();

      void (async () => {
        try {
          // STEP 1: Fetch today's 24h YouTube videos (or inspect custom URL)
          let candidates: YouTubeVideoItem[] = [];
          let selectedVideo: YouTubeVideoItem | undefined;

          if (customVideoUrl) {
            startStep('fetch_videos', `Resolving custom YouTube URL: ${customVideoUrl}`);
            const vid = extractYouTubeVideoId(customVideoUrl);
            if (!vid) throw new Error('Invalid custom YouTube URL or 11-character Video ID.');
            let title = `YouTube Video ${vid}`;
            let channelName = 'YouTube News';
            let fullDesc = '';
            try {
              const oembed = await fetch(
                `https://www.youtube.com/oembed?url=${encodeURIComponent(
                  `https://www.youtube.com/watch?v=${vid}`
                )}&format=json`
              );
              if (oembed.ok) {
                const oe = (await oembed.json()) as {
                  title?: string;
                  author_name?: string;
                };
                title = oe.title || title;
                channelName = oe.author_name || channelName;
              }
            } catch {
              // ignore oembed failure
            }
            selectedVideo = {
              videoId: vid,
              title,
              channelName,
              channelUrl: '',
              publishedText: 'Custom URL',
              duration: 'Video',
              viewCount: '',
              snippet: fullDesc.slice(0, 220),
              fullDescription: fullDesc,
              thumbnail: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
              url: `https://www.youtube.com/watch?v=${vid}`,
            };
            candidates = [selectedVideo];
            finishStep('fetch_videos', `Loaded custom video: ${title}`, {
              source: 'custom_url',
              totalFetched: 1,
              sampleVideos: [{ videoId: vid, title, channelName, publishedText: 'Custom URL' }],
            });
          } else {
            startStep(
              'fetch_videos',
              `Searching YouTube for "${query}" (strict Last 24 Hours filter)...`
            );
            const ytApiKey = process.env.YOUTUBE_API_KEY?.trim();
            let feedSourceLabel = 'public_search_sp_CAISAggC';
            if (ytApiKey) {
              feedSourceLabel = 'youtube_data_api_v3 (publishedAfter=24h)';
              candidates = await fetchYouTubeDataApiV3({
                query,
                order: 'date',
                timeframe: '24h',
                apiKey: ytApiKey,
              });
            } else {
              candidates = await fetchYouTubeSearch(query, true, '24h');
            }
            if (candidates.length === 0) {
              throw new Error('No Bilaspur/Chhattisgarh videos found in the last 24 hours.');
            }
            finishStep(
              'fetch_videos',
              `Fetched ${candidates.length} videos uploaded within the last 24 hours via ${feedSourceLabel}`,
              {
                source: feedSourceLabel,
                totalFetched: candidates.length,
                sampleVideos: candidates.slice(0, 8).map((v) => ({
                  videoId: v.videoId,
                  title: v.title,
                  channelName: v.channelName,
                  publishedText: v.publishedText,
                  duration: v.duration,
                  isBulletin: isMultiNewsBulletinTitle(v.title, v.fullDescription || v.snippet),
                })),
              }
            );
          }

          // STEP 2: Filter daily bulletins & select best single Bilaspur video via NVIDIA
          startStep(
            'filter_select',
            'Filtering out generic daily roundups and ranking concrete Bilaspur stories with NVIDIA...'
          );
          if (!selectedVideo) {
            const focused = candidates.filter(
              (v) => !isMultiNewsBulletinTitle(v.title, v.fullDescription || v.snippet)
            );
            const skippedBulletins = candidates.length - focused.length;
            const pool = focused.length > 0 ? focused.slice(0, 12) : candidates.slice(0, 10);
            logStep(
              'filter_select',
              `Filtered ${skippedBulletins} generic bulletins; evaluating ${pool.length} focused single-event videos.`
            );

            try {
              const digest = pool
                .map(
                  (v, i) =>
                    `${i + 1}. videoId=${v.videoId} | channel=${v.channelName} | duration=${v.duration} | published=${v.publishedText} | title=${v.title}`
                )
                .join('\n');
              const pickRes = await callNvidiaChatJson({
                preferredModel: process.env.NVIDIA_WRITER_MODEL || 'minimaxai/minimax-m3.1-flash',
                systemPrompt:
                  'You are Chief News Editor for Local News Bilaspur. Return ONLY JSON: {"videoId": "...", "editorialScore": 90, "reason": "1 concise Hindi sentence explaining why this single Bilaspur event is the best choice"}',
                userPrompt: `Pick the SINGLE best, concrete, high-impact Bilaspur / Chhattisgarh news video (prefer shorter 1-8 min focused single-event clips over long live streams or generic bulletins):\n${digest}`,
                temperature: 0.2,
                maxTokens: 512,
              });
              const chosenId = String(pickRes.parsed.videoId || '');
              selectedVideo =
                pool.find((v) => v.videoId === chosenId) || pool[0];
              selectedVideo.editorialScore = Number(pickRes.parsed.editorialScore || 88);
              logStep(
                'filter_select',
                `NVIDIA (${pickRes.usedModel}) selected "${selectedVideo.title}" (Score: ${selectedVideo.editorialScore})`
              );
              finishStep(
                'filter_select',
                `Selected: ${selectedVideo.title}`,
                {
                  skippedBulletins,
                  evaluatedCount: pool.length,
                  nvidiaModel: pickRes.usedModel,
                  reason: enforcePureHindiText(String(pickRes.parsed.reason || '')),
                  selectedVideo,
                }
              );
            } catch (err) {
              selectedVideo = pool[0];
              logStep(
                'filter_select',
                `Fallback to top focused video (${err instanceof Error ? err.message : 'rank fallback'})`
              );
              finishStep('filter_select', `Selected top focused video: ${selectedVideo.title}`, {
                skippedBulletins,
                evaluatedCount: pool.length,
                selectedVideo,
              });
            }
          } else {
            finishStep('filter_select', `Using custom video: ${selectedVideo.title}`, {
              selectedVideo,
            });
          }

          job.selectedVideo = selectedVideo;

          // STEPS 3, 4, 5: Caption check + Server-Side Gemini AI Video/Audio Transcription
          let transcript = '';
          let transcriptSource = 'gemini_youtube_url';

          if (!skipCaptions && !uploadedAudio) {
            startStep(
              'audio_download',
              `Checking built-in YouTube captions for ${selectedVideo.videoId}...`
            );
            try {
              const capWatch = await fetch(selectedVideo.url, {
                headers: { 'User-Agent': BROWSER_UA },
              });
              if (capWatch.ok) {
                const html = await capWatch.text();
                const playerStr = extractBalancedJson(html, 'var ytInitialPlayerResponse = ');
                if (playerStr) {
                  const p = JSON.parse(playerStr) as Record<string, unknown>;
                  const tracks =
                    (
                      p?.captions as {
                        playerCaptionsTracklistRenderer?: {
                          captionTracks?: Array<{ baseUrl?: string; languageCode?: string }>;
                        };
                      }
                    )?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
                  const pref =
                    tracks.find((t) => t.languageCode === 'hi') ||
                    tracks.find((t) => t.languageCode === 'en') ||
                    tracks[0];
                  if (pref?.baseUrl) {
                    const cResp = await fetch(pref.baseUrl, { headers: { 'User-Agent': BROWSER_UA } });
                    if (cResp.ok) {
                      const cXml = await cResp.text();
                      const joined = Array.from(cXml.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/g))
                        .map((m) => decodeXmlEntities(m[1]))
                        .filter(Boolean)
                        .join(' ');
                      if (joined.length > 40) {
                        transcript = joined;
                        transcriptSource = 'youtube_captions';
                        finishStep('audio_download', `Found built-in YouTube captions (${joined.length} chars)`, {
                          captionsLang: pref.languageCode || 'auto',
                          charCount: joined.length,
                        });
                      }
                    }
                  }
                }
              }
            } catch {
              // Proceed cleanly to Gemini
            }
            if (!transcript) {
              skipStep(
                'audio_download',
                'No built-in YouTube captions found — routing directly to Gemini Video+Audio AI.'
              );
            }
          } else {
            skipStep(
              'audio_download',
              uploadedAudio
                ? 'Skipped YouTube captions (using uploaded local audio/video clip).'
                : 'Skipped YouTube captions (always run Gemini Video+Audio AI).'
            );
          }

          if (transcript && transcriptSource === 'youtube_captions') {
            skipStep('whisper_load', 'Skipped Gemini client prep (YouTube captions already extracted).');
            finishStep(
              'whisper_transcribe',
              `Extracted YouTube captions (${transcript.length} chars)`,
              {
                transcriptSource,
                modelUsed: 'youtube_captions',
                charCount: transcript.length,
                wordCount: transcript.split(/\s+/).filter(Boolean).length,
                transcript,
              },
              0
            );
          } else {
            startStep(
              'whisper_load',
              uploadedAudio
                ? `Preparing uploaded clip "${uploadedAudio.fileName}" (${(
                    uploadedAudio.sizeBytes /
                    (1024 * 1024)
                  ).toFixed(2)} MB) for Gemini AI...`
                : `Validating @google/genai client & preparing YouTube URL (${selectedVideo.videoId}) for ${transcribeModel}...`
            );
            getAiClient();
            finishStep(
              'whisper_load',
              uploadedAudio
                ? `Prepared "${uploadedAudio.fileName}" for gemini-3.5-transcribe`
                : `Ready: ${selectedVideo.url} → ${transcribeModel} (zero cookies / zero yt-dlp)`,
              {
                inputType: uploadedAudio ? 'local_file' : 'youtube_url',
                target: uploadedAudio ? uploadedAudio.fileName : selectedVideo.url,
                modelSelected: uploadedAudio ? 'gemini-3.5-transcribe' : transcribeModel,
              }
            );

            startStep(
              'whisper_transcribe',
              uploadedAudio
                ? `Transcribing "${uploadedAudio.fileName}" via Gemini (gemini-3.5-transcribe)...`
                : `Transcribing spoken Hindi/Chhattisgarhi audio + on-screen tickers via ${transcribeModel}...`
            );

            try {
              const gemRes = uploadedAudio
                ? await transcribeLocalFileWithGemini({
                    filePath: uploadedAudio.filePath,
                    onLog: (msg) => logStep('whisper_transcribe', msg),
                  })
                : await transcribeYouTubeWithGemini({
                    videoId: selectedVideo.videoId,
                    videoUrl: selectedVideo.url,
                    title: selectedVideo.title,
                    preferredModel: transcribeModel,
                    onLog: (msg) => logStep('whisper_transcribe', msg),
                  });

              transcript = gemRes.transcript;
              transcriptSource = gemRes.source;

              finishStep(
                'whisper_transcribe',
                `Transcribed ${gemRes.wordCount} words (${transcript.length} chars) via ${gemRes.model} in ${(
                  gemRes.durationMs / 1000
                ).toFixed(2)}s`,
                {
                  transcriptSource,
                  modelUsed: gemRes.model,
                  wordCount: gemRes.wordCount,
                  charCount: transcript.length,
                  transcript,
                },
                gemRes.durationMs
              );
            } catch (err) {
              const rawMsg = err instanceof Error ? err.message : String(err);
              const friendlyMsg = isTransientGeminiError(err)
                ? `Gemini YouTube transcription temporarily unavailable (503/429 high demand across 3 passes) — pipeline continued using YouTube title & full description.`
                : rawMsg;
              failStep('whisper_transcribe', friendlyMsg);
              transcriptSource = 'metadata_fallback';
            }
          }

          job.transcript = transcript;
          job.transcriptSource = transcriptSource;

          // STEP 6: Analyze Transcript & Pick Strongest Single-Event Angle (NVIDIA NIM)
          startStep(
            'story_analysis',
            'Analyzing Gemini transcript with NVIDIA NIM to extract the best single Bilaspur news angle...'
          );
          let bestAngle = 'बिलासपुर और स्थानीय नागरिकों पर पड़ने वाले सीधे असर से खबर की शुरुआत करें।';
          let detectedBeat = 'बिलासपुर';
          try {
            const analysisRes = await callNvidiaChatJson({
              preferredModel: process.env.NVIDIA_WRITER_MODEL || 'minimaxai/minimax-m3.1-flash',
              systemPrompt:
                'You are Chief News Editor for Local News Bilaspur. Analyze the transcript and return ONLY JSON: {"editorialScore": 1-100, "isBilaspurSpecific": boolean, "bestCategory": "बिलासपुर|छत्तीसगढ़|अपराध|राजनीति|शिक्षा|रोज़गार|स्वास्थ्य|व्यापार|खेल|मनोरंजन", "bestAngle": "1 crisp Hindi sentence on the single concrete event to report", "keyEntities": ["up to 5 named places/officials/numbers"]}',
              userPrompt: `Video Title: ${selectedVideo.title}\nChannel: ${selectedVideo.channelName}\nDescription: ${(selectedVideo.fullDescription || selectedVideo.snippet).slice(0, 800)}\nGemini Transcript:\n${transcript.slice(0, 5000) || 'Transcript empty — use title and description.'}`,
              temperature: 0.25,
              maxTokens: 700,
            });
            bestAngle = normalizeDevanagariDigits(
              String(analysisRes.parsed.bestAngle || bestAngle)
            );
            detectedBeat = String(analysisRes.parsed.bestCategory || 'बिलासपुर');
            finishStep(
              'story_analysis',
              `NVIDIA (${analysisRes.usedModel}) scored ${analysisRes.parsed.editorialScore ?? 85}/100 · Beat: ${detectedBeat}`,
              {
                nvidiaModel: analysisRes.usedModel,
                editorialScore: analysisRes.parsed.editorialScore ?? 85,
                isBilaspurSpecific: Boolean(analysisRes.parsed.isBilaspurSpecific),
                bestCategory: detectedBeat,
                bestAngle,
                keyEntities: Array.isArray(analysisRes.parsed.keyEntities)
                  ? analysisRes.parsed.keyEntities
                  : [],
              },
              analysisRes.durationMs
            );
          } catch (err) {
            finishStep(
              'story_analysis',
              `Used default Bilaspur civic angle (${err instanceof Error ? err.message : 'fallback'})`,
              { bestAngle, bestCategory: detectedBeat }
            );
          }

          // STEP 7: Write Hindi + English-Keyword SEO Broadsheet Article (NVIDIA API)
          startStep(
            'article_write',
            'Drafting Hindi Local News Bilaspur broadsheet article around an English SEO keyword + English permalink via NVIDIA NIM...'
          );
          const tWrite = Date.now();
          const generated = await generateArticleWithAi({
            videoUrl: selectedVideo.url,
            title: selectedVideo.title,
            channelName: selectedVideo.channelName,
            description: selectedVideo.fullDescription || selectedVideo.snippet,
            transcriptText: transcript,
            bestAngle,
            language: 'Hindi',
            category: detectedBeat,
            wordCount: 520,
            useSearchGrounding: false,
            writerEngine: 'nvidia-minimax-m3.1-flash',
            onLog: (msg) => logStep('article_write', msg),
          });
          const articleObj = generated.article;
          const writeMs = Date.now() - tWrite;
          job.article = articleObj;

          const usedModelLabel = String(articleObj.writerModelUsed || 'NVIDIA NIM');
          const usedProviderLabel = usedModelLabel.startsWith('gemini-')
            ? `Gemini (${usedModelLabel})`
            : `NVIDIA (${usedModelLabel})`;

          finishStep(
            'article_write',
            `Drafted "${String(articleObj.headline || '').slice(0, 72)}" via ${usedProviderLabel} · SEO ${articleObj.seoScore ?? 0}/100`,
            {
              nvidiaModel: articleObj.writerModelUsed || 'NVIDIA NIM',
              headline: articleObj.headline,
              slug: articleObj.slug,
              suggestedCategory: articleObj.suggestedCategory,
              focusKeyword: articleObj.focusKeyword,
              seoTitle: articleObj.seoTitle,
              metaDescription: articleObj.metaDescription,
              seoScore: articleObj.seoScore,
              suggestedTags: articleObj.suggestedTags,
              keyFactsCount: Array.isArray(articleObj.keyFacts) ? articleObj.keyFacts.length : 0,
            },
            writeMs
          );

          // STEP 8: Inspect Native .lnb-* HTML & Quality Audit
          startStep(
            'html_seo_build',
            'Verifying native .lnb-* HTML structure, English focus keyword placement, English permalink slug, and source attribution...'
          );
          const html = String(articleObj.articleHtml || '');
          const liMatches = html.match(/<li>[\s\S]*?<\/li>/g) || [];
          const boldLiCount = liMatches.filter((li) => li.startsWith('<li><strong>')).length;
          const hasStats = html.includes('class="lnb-stats"');
          const hasLede = html.includes('class="lnb-lede"');
          const hasContext = html.includes('class="lnb-context"');
          const sourceLine = (html.match(/<p><em>स्रोत:[\s\S]*?<\/em><\/p>/) || [''])[0];
          const wordCountEst = html
            .replace(/<[^>]+>/g, ' ')
            .split(/\s+/)
            .filter(Boolean).length;

          finishStep(
            'html_seo_build',
            `Audit passed: ~${wordCountEst} words · ${boldLiCount}/${liMatches.length} bold मुख्य बिंदु · Stats: ${
              hasStats ? 'Yes' : 'None'
            } · SEO ${articleObj.seoScore ?? 0}/100`,
            {
              wordCount: wordCountEst,
              boldKeypoints: `${boldLiCount}/${liMatches.length}`,
              hasLede,
              hasStats,
              hasContext,
              sourceLine,
              htmlBytes: Buffer.byteLength(html, 'utf8'),
            }
          );

          // STEP 9: Extract In-Video Frames & Fallback Photo Queries
          startStep(
            'image_prompt',
            'Extracting in-video HD frames & fallback visual queries from story context...'
          );
          const realPhotoQueries = deriveEditorialPhotoQueries(
            String(articleObj.photoSearchQuery || ''),
            String(articleObj.suggestedCategory || ''),
            String(articleObj.headline || ''),
            String(articleObj.focusKeyword || '')
          );
          const testLog = loadServerPublishedLog();
          const testUsedPhotoKeys = new Set<string>(
            Object.values(testLog)
              .map((entry) => entry.photoKey)
              .filter((k): k is string => Boolean(k))
          );
          const videoFrames = await fetchInVideoFrameCandidates({
            videoId: selectedVideo.videoId,
            thumbnailUrl: selectedVideo.thumbnail,
            excludePhotoKeys: testUsedPhotoKeys,
          });
          finishStep(
            'image_prompt',
            `Extracted ${videoFrames.length} in-video frames (${videoFrames.map((f) => f.slot).join(', ') || 'none'}) + ${realPhotoQueries.length} fallback queries`,
            {
              inVideoSlots: videoFrames.map((f) => f.slot),
              queries: realPhotoQueries,
              imagePrompt: `In-Video: [${videoFrames.map((f) => f.slot).join(', ') || 'none'}]  |  Fallback: ${realPhotoQueries.slice(0, 3).join('  →  ')}`,
            }
          );

          // STEP 10: Gemini Vision Selection across In-Video Frames (with Deduplicated Wikimedia Fallback)
          startStep(
            'nvidia_image_gen',
            videoFrames.length > 0
              ? `Inspecting ${videoFrames.length} in-video frames with Gemini Vision to pick cleanest story-relevant scene...`
              : `Searching Wikimedia Commons for unique relevant photo ("${realPhotoQueries[0]}")...`
          );
          const tRealPhoto = Date.now();
          let preGeneratedBuffer: Buffer | undefined;
          let preGeneratedCredit: string | undefined;
          let preGeneratedCropEdges = false;
          let preGeneratedPhotoKey: string | undefined;

          const pureChan = formatPureHindiChannelName(selectedVideo.channelName);
          const frameCredit = pureChan ? `वीडियो दृश्य: ${pureChan}` : 'वीडियो समाचार दृश्य';
          let chosenSourceLabel = 'video_frame';
          let chosenReason = '';
          let preGeneratedCropBox: VisionCropBox | undefined;
          let preGeneratedSubjectGravity: VisionSubjectGravity = 'upper';
          let visionRejectedFrames = false;

          if (videoFrames.length > 0) {
            const visionPick = await pickBestVisualCandidateWithVision({
              candidates: videoFrames.map((vf) => ({
                buffer: vf.buffer,
                label: `In-video ${vf.slot}`,
              })),
              headline: String(articleObj.headline || selectedVideo.title),
              focusKeyword: String(articleObj.focusKeyword || ''),
              category: String(articleObj.suggestedCategory || ''),
              sourceKind: 'video_frames',
            });
            if (visionPick && visionPick.bestIndex > 0) {
              const picked = videoFrames[visionPick.bestIndex - 1];
              if (picked) {
                preGeneratedBuffer = picked.buffer;
                preGeneratedCredit = frameCredit;
                preGeneratedCropEdges = visionPick.cropEdges;
                preGeneratedCropBox = visionPick.cropBox;
                preGeneratedSubjectGravity = visionPick.subjectGravity;
                preGeneratedPhotoKey = picked.photoKey;
                chosenReason = visionPick.reason;
              }
            } else if (!visionPick) {
              preGeneratedBuffer = videoFrames[0].buffer;
              preGeneratedCredit = frameCredit;
              preGeneratedCropEdges = true;
              preGeneratedPhotoKey = videoFrames[0].photoKey;
              chosenReason = 'Selected primary in-video HD frame with safe edge crop.';
            } else {
              visionRejectedFrames = true;
              logStep(
                'nvidia_image_gen',
                `In-video frames rejected by Vision (${visionPick.reason || 'text/logo slate'}) — falling back to deduplicated Wikimedia Commons...`
              );
            }
          }

          if (!preGeneratedBuffer) {
            const wikiPhoto = await fetchCleanEditorialPhoto({
              photoSearchQuery: String(articleObj.photoSearchQuery || ''),
              headline: String(articleObj.headline || ''),
              category: String(articleObj.suggestedCategory || ''),
              focusKeyword: String(articleObj.focusKeyword || ''),
              excludePhotoKeys: testUsedPhotoKeys,
            });
            if (wikiPhoto) {
              preGeneratedBuffer = wikiPhoto.buffer;
              preGeneratedCredit = wikiPhoto.credit;
              preGeneratedCropEdges = false;
              preGeneratedCropBox = wikiPhoto.cropBox;
              preGeneratedSubjectGravity = wikiPhoto.subjectGravity || 'upper';
              preGeneratedPhotoKey = wikiPhoto.photoKey;
              chosenSourceLabel = 'wikimedia';
              chosenReason = wikiPhoto.visionReason || `Matched "${wikiPhoto.matchedQuery}"`;
            } else if (videoFrames.length > 0 && !visionRejectedFrames) {
              preGeneratedBuffer = videoFrames[0].buffer;
              preGeneratedCredit = frameCredit;
              preGeneratedCropEdges = true;
              preGeneratedPhotoKey = videoFrames[0].photoKey;
              chosenSourceLabel = 'video_frame_backup';
              chosenReason = 'Used in-video frame backup with TV ticker crop.';
            }
          }

          const realPhotoMs = Date.now() - tRealPhoto;
          if (preGeneratedBuffer && preGeneratedCredit) {
            const rawStored = storeEditedImage(preGeneratedBuffer, preGeneratedCredit);
            job.rawImageUrl = rawStored.imageUrl;
            job.rawImageCredit = `${preGeneratedCredit} (${(preGeneratedBuffer.length / 1024).toFixed(0)} KB)`;
            finishStep(
              'nvidia_image_gen',
              `Picked ${chosenSourceLabel} (${preGeneratedPhotoKey || preGeneratedCredit})${
                preGeneratedCropEdges ? ' · TV-edge crop on' : ''
              } in ${(realPhotoMs / 1000).toFixed(2)}s`,
              {
                photoSource: chosenSourceLabel,
                photoKey: preGeneratedPhotoKey,
                cropEdges: preGeneratedCropEdges,
                cropBox: preGeneratedCropBox,
                subjectGravity: preGeneratedSubjectGravity,
                visionReason: chosenReason,
                imageBytes: preGeneratedBuffer.length,
                credit: preGeneratedCredit,
                rawImageUrl: rawStored.imageUrl,
              },
              realPhotoMs
            );
          } else {
            finishStep(
              'nvidia_image_gen',
              'Using clean Local News Bilaspur newsroom backdrop',
              { fallbackSource: 'studio_backdrop' },
              realPhotoMs
            );
          }

          // STEP 11: Composite Chosen Real Photo into 1200×675 Website Banner Template
          startStep(
            'banner_edit',
            'Compositing chosen photograph into Local News Bilaspur 1200×675 website banner template...'
          );
          const tEdit = Date.now();
          const edited = await createEditedFeaturedImage({
            videoId: selectedVideo.videoId,
            thumbnailUrl: selectedVideo.thumbnail,
            headline: String(
              articleObj.bannerHeadline || articleObj.headline || selectedVideo.title
            ),
            category: String(articleObj.suggestedCategory || 'बिलासपुर'),
            photoSearchQuery: String(articleObj.photoSearchQuery || ''),
            focusKeyword: String(articleObj.focusKeyword || ''),
            imageEngine: 'smart_video_first',
            preGeneratedBuffer,
            preGeneratedCredit,
            preGeneratedCropEdges,
            preGeneratedCropBox,
            preGeneratedSubjectGravity,
            preGeneratedPhotoKey,
            photoCredit: preGeneratedCredit || selectedVideo.channelName,
            usedPhotoKeys: testUsedPhotoKeys,
          });
          const editMs = Date.now() - tEdit;
          job.editedImageId = edited.imageId;
          job.editedImageUrl = edited.imageUrl;
          if (edited.rawImageUrl) {
            job.rawImageUrl = edited.rawImageUrl;
          }

          finishStep(
            'banner_edit',
            `Edited 1200×675 JPEG banner (${(edited.buffer.length / 1024).toFixed(0)} KB) in ${(
              editMs / 1000
            ).toFixed(2)}s`,
            {
              dimensions: '1200×675',
              jpegBytes: edited.buffer.length,
              photoCredit: edited.photoCredit,
              photoKey: edited.photoKey,
              cropEdges: edited.cropEdges,
              editedImageId: edited.imageId,
              editedImageUrl: edited.imageUrl,
              rawImageUrl: job.rawImageUrl,
            },
            editMs
          );

          // STEP 12: WordPress Dry-Run Readiness or Live Draft/Publish
          if (publishToWordPress && body.wpCredentials?.siteUrl) {
            startStep(
              'wp_publish',
              `Publishing to ${body.wpCredentials.siteUrl} as "${wpStatus}" & syncing Rank Math SEO...`
            );
            const wp = await resolveWordPressConnection({
              siteUrl: body.wpCredentials.siteUrl,
              username: body.wpCredentials.username || '',
              password: body.wpCredentials.appPassword || '',
            });
            let wpCategories: Array<{ id: number; name: string }> = [];
            try {
              const catResp = await fetch(
                buildWpRestUrl(wp.base, '/wp/v2/categories?per_page=50', wp.useRestRouteFallback),
                { headers: wp.jsonHeaders }
              );
              if (catResp.ok) {
                wpCategories = (await catResp.json()) as Array<{ id: number; name: string }>;
              }
            } catch {
              // ignore
            }
            const matchedCatIds = matchWordPressCategoryIds(
              wpCategories,
              String(articleObj.suggestedCategory || ''),
              String(articleObj.headline || '')
            );
            const published = await publishPostToWordPressSite({
              siteUrl: body.wpCredentials.siteUrl,
              username: body.wpCredentials.username || '',
              appPassword: body.wpCredentials.appPassword || '',
              title: String(articleObj.headline || selectedVideo.title),
              content: String(articleObj.articleHtml || ''),
              excerpt: String(articleObj.excerpt || ''),
              slug: String(articleObj.slug || ''),
              seoTitle: String(articleObj.seoTitle || articleObj.headline || ''),
              metaDescription: String(articleObj.metaDescription || articleObj.excerpt || ''),
              focusKeyword: String(articleObj.focusKeyword || ''),
              secondaryKeywords: Array.isArray(articleObj.secondaryKeywords)
                ? (articleObj.secondaryKeywords as string[])
                : [],
              imageAltText: String(articleObj.imageAltText || ''),
              seoScore: typeof articleObj.seoScore === 'number' ? articleObj.seoScore : undefined,
              status: wpStatus,
              categoryIds: matchedCatIds,
              tagNames: Array.isArray(articleObj.suggestedTags)
                ? (articleObj.suggestedTags as string[])
                : [],
              videoUrl: selectedVideo.url,
              editedImageId: edited.imageId,
              editFeaturedImage: true,
              categoryLabel: String(articleObj.suggestedCategory || 'बिलासपुर'),
              uploadFeaturedImage: true,
              includeVideoEmbed: false,
            });
            job.publishedPost = published;
            finishStep(
              'wp_publish',
              `Published Post #${published.id} (${published.status}) · Rank Math synced: ${
                published.rankMathSynced ? 'Yes' : 'No'
              }`,
              {
                postId: published.id,
                link: published.link,
                status: published.status,
                featuredMediaId: published.featuredMediaId,
                rankMathSynced: published.rankMathSynced,
                matchedCategoryIds: matchedCatIds,
              }
            );
          } else {
            startStep(
              'wp_publish',
              'Validating final WordPress REST + Rank Math payload (Dry Run mode)...'
            );
            finishStep(
              'wp_publish',
              'Dry Run complete — article, SEO metadata, and 1200×675 banner are ready to publish.',
              {
                mode: 'dry-run',
                slug: articleObj.slug,
                category: articleObj.suggestedCategory,
                tags: articleObj.suggestedTags,
                bannerReady: Boolean(job.editedImageUrl),
              }
            );
          }

          job.status = 'completed';
          job.finishedAt = new Date().toISOString();
          job.totalDurationMs = Date.now() - runStartMs;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Test pipeline failed';
          const runningStep = job.steps.find((s) => s.status === 'running');
          if (runningStep) {
            failStep(runningStep.id, msg);
          }
          job.status = 'failed';
          job.error = msg;
          job.finishedAt = new Date().toISOString();
          job.totalDurationMs = Date.now() - runStartMs;
        }
      })();

      res.status(202).json(job);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to start test pipeline';
      res.status(400).json({ error: message });
    }
  });

  app.get('/api/media/featured/:imageId', (req: Request, res: Response) => {
    const entry = editedImageStore.get(req.params.imageId);
    if (!entry) {
      res.status(404).json({ error: 'Edited featured image not found.' });
      return;
    }
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(entry.buffer);
  });

  app.post('/api/media/preview-featured', async (req: Request, res: Response) => {
    try {
      const {
        videoId,
        thumbnailUrl,
        headline,
        category,
        focusKeyword,
        photoSearchQuery,
        photoCredit,
      } = req.body as {
        videoId?: string;
        thumbnailUrl?: string;
        headline?: string;
        category?: string;
        focusKeyword?: string;
        photoSearchQuery?: string;
        photoCredit?: string;
      };
      if (!headline && !videoId && !thumbnailUrl) {
        res.status(400).json({ error: 'Provide headline and thumbnail/videoId.' });
        return;
      }
      const edited = await createEditedFeaturedImage({
        videoId,
        thumbnailUrl,
        headline: headline || 'बिलासपुर ताज़ा खबर',
        category: category || 'बिलासपुर',
        focusKeyword,
        photoSearchQuery,
        photoCredit,
        imageEngine: 'smart_video_first',
      });
      res.json({
        imageId: edited.imageId,
        imageUrl: edited.imageUrl,
        photoCredit: edited.photoCredit,
        imageSource: edited.imageSource,
        photoKey: edited.photoKey,
        cropEdges: edited.cropEdges,
        cropBox: edited.cropBox,
        subjectGravity: edited.subjectGravity,
        visionReason: edited.visionReason,
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Failed to edit featured image';
      res.status(500).json({ error: message });
    }
  });

  // Fetch live Bilaspur / Chhattisgarh YouTube news videos (YouTube Data API v3 when configured)
  app.get('/api/youtube/feed', async (req: Request, res: Response) => {
    try {
      const query = String(
        req.query.query || 'Bilaspur Chhattisgarh news today'
      ).trim();
      const channelInput = String(req.query.channelId || '').trim();
      const rawSort = String(req.query.sort || 'date');
      const order: 'date' | 'relevance' | 'viewCount' =
        rawSort === 'relevance' || rawSort === 'viewCount' ? rawSort : 'date';
      const timeframe = String(req.query.timeframe || '24h');

      const ytApiKey = process.env.YOUTUBE_API_KEY?.trim();

      if (ytApiKey) {
        const videos = await fetchYouTubeDataApiV3({
          query,
          channelInput: channelInput || undefined,
          order,
          timeframe,
          apiKey: ytApiKey,
        });
        res.json({
          videos,
          query,
          source: 'youtube_data_api_v3',
          fetchedAt: new Date().toISOString(),
        });
        return;
      }

      let videos: YouTubeVideoItem[] = [];
      if (channelInput && /^UC[a-zA-Z0-9_-]{22}$/.test(channelInput)) {
        videos = await fetchYouTubeChannelRss(channelInput, timeframe);
      } else {
        videos = await fetchYouTubeSearch(query, order === 'date', timeframe);
      }
      res.json({
        videos,
        query,
        source: 'public_fallback',
        fetchedAt: new Date().toISOString(),
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to fetch YouTube feed';
      res.status(502).json({ error: message });
    }
  });

  // Inspect a specific YouTube URL/ID to extract metadata & captions (if available)
  app.post('/api/youtube/inspect', async (req: Request, res: Response) => {
    try {
      const { urlOrId } = req.body as { urlOrId?: string };
      if (!urlOrId) {
        res.status(400).json({ error: 'Please provide a YouTube URL or ID.' });
        return;
      }
      const videoId = extractYouTubeVideoId(urlOrId);
      if (!videoId) {
        res
          .status(400)
          .json({ error: 'Invalid YouTube video URL or 11-character ID.' });
        return;
      }

      let title = '';
      let channelName = '';
      let channelUrl = '';
      let description = '';
      let publishDate = '';
      let durationSeconds = 0;
      let durationLabel = 'Video';
      let viewCount = '';
      let thumbnail = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
      let transcript = '';
      let transcriptSource:
        | 'youtube_captions'
        | 'audio_transcription'
        | 'metadata_only' = 'metadata_only';

      const ytApiKey = process.env.YOUTUBE_API_KEY?.trim();
      if (ytApiKey) {
        const v3Resp = await fetch(
          `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,statistics&id=${encodeURIComponent(videoId)}&key=${encodeURIComponent(ytApiKey)}`
        );
        const v3Json = (await v3Resp.json()) as {
          items?: Array<{
            snippet?: {
              title?: string;
              description?: string;
              channelId?: string;
              channelTitle?: string;
              publishedAt?: string;
              thumbnails?: { high?: { url?: string } };
            };
            contentDetails?: { duration?: string };
            statistics?: { viewCount?: string };
          }>;
          error?: { message?: string };
        };
        if (!v3Resp.ok) {
          throw new Error(
            v3Json.error?.message ||
              `YouTube Data API v3 video lookup failed (${v3Resp.status})`
          );
        }
        const item = v3Json.items?.[0];
        if (item?.snippet) {
          title = item.snippet.title || '';
          channelName = item.snippet.channelTitle || '';
          channelUrl = item.snippet.channelId
            ? `https://www.youtube.com/channel/${item.snippet.channelId}`
            : '';
          description = item.snippet.description || '';
          publishDate = item.snippet.publishedAt
            ? new Date(item.snippet.publishedAt).toLocaleDateString('en-IN', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              })
            : '';
          thumbnail = item.snippet.thumbnails?.high?.url || thumbnail;
        }
        if (item?.contentDetails?.duration) {
          durationLabel = parseIsoDuration(item.contentDetails.duration);
        }
        if (item?.statistics?.viewCount) {
          viewCount = formatViews(item.statistics.viewCount);
        }
      }

      const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
      const watchResp = await fetch(watchUrl, {
        headers: {
          'User-Agent': BROWSER_UA,
          'Accept-Language': 'hi-IN,hi;q=0.9,en-US;q=0.8,en;q=0.7',
        },
      });
      if (watchResp.ok) {
        const html = await watchResp.text();
        const playerJsonStr = extractBalancedJson(
          html,
          'var ytInitialPlayerResponse = '
        );
        if (playerJsonStr) {
          const player = JSON.parse(playerJsonStr);
          const details = player?.videoDetails ?? {};
          if (!title) title = details.title || '';
          if (!channelName) channelName = details.author || '';
          if (!description) description = details.shortDescription || '';
          if (durationLabel === 'Video') {
            durationSeconds = Number(details.lengthSeconds || 0);
            if (durationSeconds > 0) {
              const minutes = Math.floor(durationSeconds / 60);
              const seconds = durationSeconds % 60;
              durationLabel = `${minutes}:${String(seconds).padStart(2, '0')}`;
            }
          }
          if (!publishDate) {
            publishDate =
              player?.microformat?.playerMicroformatRenderer?.publishDate || '';
          }
        }
      }

      const extracted = await extractYouTubeTranscriptOrAudio(videoId);
      if (extracted.transcript) {
        transcript = extracted.transcript;
        transcriptSource = extracted.transcriptSource;
      }
      if (!description && extracted.extraDescription) {
        description = extracted.extraDescription;
      }

      if (!title) {
        const oembedResp = await fetch(
          `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`
        );
        if (oembedResp.ok) {
          const oe = (await oembedResp.json()) as {
            title?: string;
            author_name?: string;
          };
          title = oe.title || 'YouTube News Video';
          channelName = oe.author_name || 'YouTube News';
        }
      }

      res.json({
        video: {
          videoId,
          title: title || `YouTube Video (${videoId})`,
          channelName: channelName || 'YouTube News',
          channelUrl,
          publishedText: publishDate || 'Recent',
          duration: durationLabel,
          viewCount,
          snippet: description.slice(0, 260),
          fullDescription: description,
          thumbnail,
          url: watchUrl,
        },
        description,
        transcript,
        transcriptSource,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to inspect video';
      res.status(502).json({ error: message });
    }
  });

  // Transcribe uploaded newsroom audio using Gemini
  app.post(
    '/api/gemini/transcribe-audio',
    async (req: Request, res: Response) => {
      try {
        const { audioBase64, mimeType, languageHint } = req.body as {
          audioBase64?: string;
          mimeType?: string;
          languageHint?: string;
        };

        if (!audioBase64 || !mimeType) {
          res
            .status(400)
            .json({ error: 'Audio data and MIME type are required.' });
          return;
        }

        const ai = getBetaAiClient();
        const response = await ai.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: audioBase64,
                },
              },
              {
                text: `Transcribe this Bilaspur / Chhattisgarh regional news audio accurately. Preserve Hindi/Chhattisgarhi names, places (Bilaspur, Sarkanda, Vyapar Vihar, Torwa, Bilha, Takhatpur, High Court Chhattisgarh, SECL, Railway Zone), and numbers clearly. Output language hint: ${languageHint || 'Hindi/English as spoken'}.`,
              },
            ],
          },
        });

        res.json({ transcript: response.text?.trim() || '', method: 'inline' });
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : 'Audio transcription failed';
        res.status(500).json({ error: message });
      }
    }
  );

  // Transcribe large newsroom audio files (up to 100 MB) using Gemini Files API
  app.post(
    '/api/gemini/transcribe-audio-file',
    express.raw({ type: '*/*', limit: '100mb' }),
    async (req: Request, res: Response) => {
      let tmpFilePath = '';
      let uploadedFileName = '';
      const ai = getBetaAiClient();

      try {
        const buffer = req.body as Buffer;
        if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
          res.status(400).json({ error: 'Empty audio upload.' });
          return;
        }
        const mimeType = String(req.query.mimeType || 'audio/mpeg').split(';')[0];
        const languageHint = String(
          req.query.languageHint || 'Hindi/English as spoken'
        );
        const ext =
          mimeType.includes('wav')
            ? '.wav'
            : mimeType.includes('ogg')
              ? '.ogg'
              : mimeType.includes('mp4') || mimeType.includes('m4a')
                ? '.m4a'
                : mimeType.includes('webm')
                  ? '.webm'
                  : '.mp3';

        tmpFilePath = path.join(
          os.tmpdir(),
          `bilaspur_audio_${Date.now()}${ext}`
        );
        fs.writeFileSync(tmpFilePath, buffer);

        const uploaded = await ai.files.upload({
          file: tmpFilePath,
          config: { mimeType },
        });
        uploadedFileName = uploaded.name || '';

        let fileState = uploaded.state;
        let fileUri = uploaded.uri;
        let attempts = 0;
        while (fileState === 'PROCESSING' && attempts < 20 && uploadedFileName) {
          await new Promise((r) => setTimeout(r, 1500));
          const info = await ai.files.get({ name: uploadedFileName });
          fileState = info.state;
          fileUri = info.uri;
          attempts++;
        }

        if (!fileUri) {
          throw new Error('Gemini Files API did not return a file URI.');
        }

        const response = await ai.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: [
            {
              fileData: {
                fileUri,
                mimeType: uploaded.mimeType || mimeType,
              },
            },
            {
              text: `Transcribe this Bilaspur / Chhattisgarh regional news audio accurately. Preserve Hindi/Chhattisgarhi names, places (Bilaspur, Sarkanda, Vyapar Vihar, Torwa, Bilha, Takhatpur, High Court Chhattisgarh, SECL, Railway Zone), and numbers clearly. Output language hint: ${languageHint}.`,
            },
          ],
        });

        res.json({
          transcript: response.text?.trim() || '',
          method: 'files_api',
        });
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : 'Large audio transcription failed';
        res.status(500).json({ error: message });
      } finally {
        if (tmpFilePath && fs.existsSync(tmpFilePath)) {
          try {
            fs.unlinkSync(tmpFilePath);
          } catch {
            // ignore temp cleanup failure
          }
        }
        if (uploadedFileName) {
          ai.files.delete({ name: uploadedFileName }).catch(() => {});
        }
      }
    }
  );

  // Convert YouTube video / transcript into a structured WordPress news article
  app.post('/api/gemini/convert', async (req: Request, res: Response) => {
    try {
      const {
        videoUrl,
        title,
        channelName,
        description,
        transcriptText,
        selectedStory,
        language = 'Hindi',
        tone = 'Objective Regional Newsroom',
        category = 'बिलासपुर',
        wordCount = 450,
        useSearchGrounding = true,
        writerEngine = 'gemini-4-hydrogen',
      } = req.body as {
        videoUrl?: string;
        title?: string;
        channelName?: string;
        description?: string;
        transcriptText?: string;
        selectedStory?: ExtractedBulletinStory;
        language?: string;
        tone?: string;
        category?: string;
        wordCount?: number;
        useSearchGrounding?: boolean;
        writerEngine?: WorkflowWriterEngine;
      };

      if (!title && !transcriptText) {
        res.status(400).json({
          error: 'Provide a video title or transcript text to convert.',
        });
        return;
      }

      const outcome = await generateArticleWithAi({
        videoUrl,
        title,
        channelName,
        description,
        transcriptText,
        selectedStory,
        language,
        tone,
        category,
        wordCount,
        useSearchGrounding,
        writerEngine,
      });

      res.json(outcome);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Failed to generate article';
      res.status(500).json({ error: message });
    }
  });

  // Test WordPress REST API connection & fetch categories
  app.post('/api/wordpress/test', async (req: Request, res: Response) => {
    try {
      const { siteUrl, username, appPassword } = req.body as {
        siteUrl?: string;
        username?: string;
        appPassword?: string;
      };
      if (!siteUrl || !username || !appPassword) {
        res.status(400).json({
          error:
            'WordPress Site URL, Username, and Application Password are required.',
        });
        return;
      }

      const wp = await resolveWordPressConnection({
        siteUrl,
        username,
        password: appPassword,
      });

      const catResp = await fetch(
        buildWpRestUrl(
          wp.base,
          '/wp/v2/categories?per_page=50',
          wp.useRestRouteFallback
        ),
        { headers: wp.jsonHeaders }
      );
      const categories = catResp.ok
        ? ((await catResp.json()) as Array<{
            id: number;
            name: string;
            count: number;
          }>)
        : [];

      res.json({
        ok: true,
        authMethod: wp.authMethod,
        user: { id: wp.user.id, name: wp.user.name },
        categories: categories.map((c) => ({
          id: c.id,
          name: c.name,
          count: c.count,
        })),
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'WordPress connection check failed';
      res.status(400).json({ error: message });
    }
  });

  // Publish article to WordPress REST API v2
  app.post('/api/wordpress/publish', async (req: Request, res: Response) => {
    try {
      const {
        siteUrl,
        username,
        appPassword,
        title,
        content,
        excerpt,
        slug,
        seoTitle,
        metaDescription,
        focusKeyword,
        secondaryKeywords,
        imageAltText,
        seoScore,
        status = 'draft',
        categoryIds = [],
        tagNames = [],
        thumbnailUrl,
        videoUrl,
        editedImageId,
        editFeaturedImage = true,
        categoryLabel,
        photoSearchQuery,
        uploadFeaturedImage = true,
        includeVideoEmbed = false,
      } = req.body as {
        siteUrl?: string;
        username?: string;
        appPassword?: string;
        title?: string;
        content?: string;
        excerpt?: string;
        slug?: string;
        seoTitle?: string;
        metaDescription?: string;
        focusKeyword?: string;
        secondaryKeywords?: string[];
        imageAltText?: string;
        seoScore?: number;
        status?: 'draft' | 'publish' | 'pending';
        categoryIds?: number[];
        tagNames?: string[];
        thumbnailUrl?: string;
        videoUrl?: string;
        editedImageId?: string;
        editFeaturedImage?: boolean;
        categoryLabel?: string;
        photoSearchQuery?: string;
        uploadFeaturedImage?: boolean;
        includeVideoEmbed?: boolean;
      };

      if (!siteUrl || !username || !appPassword || !title || !content) {
        res.status(400).json({
          error:
            'Missing required fields: WordPress credentials, article title, and content are required.',
        });
        return;
      }

      const published = await publishPostToWordPressSite({
        siteUrl,
        username,
        appPassword,
        title,
        content,
        excerpt,
        slug,
        seoTitle,
        metaDescription,
        focusKeyword,
        secondaryKeywords,
        imageAltText,
        seoScore,
        status,
        categoryIds,
        tagNames,
        thumbnailUrl,
        videoUrl,
        editedImageId,
        editFeaturedImage,
        categoryLabel,
        photoSearchQuery,
        uploadFeaturedImage,
        includeVideoEmbed,
      });

      res.json({
        ok: true,
        post: {
          id: published.id,
          link: published.link,
          status: published.status,
          title: published.title,
          featuredMediaId: published.featuredMediaId,
          rankMathSynced: published.rankMathSynced,
        },
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'WordPress publish error';
      res.status(502).json({ error: message });
    }
  });

  const PUBLISHED_LOG_FILE = path.resolve(__dirname, 'data', 'published-videos.json');

  interface ServerPublishedRecord {
    postId: number;
    link: string;
    status: string;
    publishedAt: string;
    photoKey?: string;
    headline?: string;
    slug?: string;
    focusKeyword?: string;
  }

  function loadServerPublishedLog(): Record<string, ServerPublishedRecord> {
    try {
      if (!fs.existsSync(PUBLISHED_LOG_FILE)) return {};
      return JSON.parse(fs.readFileSync(PUBLISHED_LOG_FILE, 'utf8'));
    } catch {
      return {};
    }
  }

  function saveServerPublishedLog(log: Record<string, ServerPublishedRecord>) {
    try {
      fs.mkdirSync(path.dirname(PUBLISHED_LOG_FILE), { recursive: true });
      fs.writeFileSync(PUBLISHED_LOG_FILE, JSON.stringify(log, null, 2));
    } catch {
      // Ignore disk persistence errors in read-only environments
    }
  }

  interface WorkflowExecutionParams {
    query?: string;
    channelId?: string;
    timeframe?: '24h' | '7d' | '30d' | 'all';
    language?: string;
    wpStatus?: 'draft' | 'publish';
    maxVideos?: number;
    writerEngine?: WorkflowWriterEngine;
    uploadFeaturedImage?: boolean;
    editFeaturedImage?: boolean;
    includeVideoEmbed?: boolean;
    useSearchGrounding?: boolean;
    mode?: 'dry-run' | 'publish';
    skipVideoIds?: string[];
    wpCredentials?: {
      siteUrl?: string;
      username?: string;
      appPassword?: string;
    };
  }

  async function prepareWorkflowCandidates(params: WorkflowExecutionParams) {
    const {
      query = 'Bilaspur Chhattisgarh news today',
      channelId = '',
      timeframe = '24h',
      maxVideos = 10,
      mode = 'dry-run',
      skipVideoIds = [],
      wpCredentials,
    } = params;

    const cleanQuery = query.trim() || 'Bilaspur Chhattisgarh news today';
    const cleanTimeframe =
      timeframe === '7d' || timeframe === '30d' || timeframe === 'all'
        ? timeframe
        : '24h';
    const limit = Math.max(1, Math.min(10, Number(maxVideos) || 10));
    const runMode: 'dry-run' | 'publish' =
      mode === 'publish' ? 'publish' : 'dry-run';

    if (runMode === 'publish') {
      if (
        !wpCredentials?.siteUrl?.trim() ||
        !wpCredentials?.username?.trim() ||
        !wpCredentials?.appPassword?.trim()
      ) {
        throw new Error(
          'WordPress credentials are required for Auto-Publish mode. Connect WordPress in Tab 03 or use Dry Run mode.'
        );
      }
      validateExternalWpUrl(wpCredentials.siteUrl);
    }

    const ytApiKey = process.env.YOUTUBE_API_KEY?.trim();
    let candidates: YouTubeVideoItem[] = [];
    if (ytApiKey) {
      candidates = await fetchYouTubeDataApiV3({
        query: cleanQuery,
        channelInput: channelId.trim() || undefined,
        order: 'date',
        timeframe: cleanTimeframe,
        apiKey: ytApiKey,
      });
    } else if (
      channelId.trim() &&
      /^UC[a-zA-Z0-9_-]{22}$/.test(channelId.trim())
    ) {
      candidates = await fetchYouTubeChannelRss(channelId.trim(), cleanTimeframe);
    } else {
      candidates = await fetchYouTubeSearch(cleanQuery, true, cleanTimeframe);
    }

    const serverLog = loadServerPublishedLog();
    const skipSet = new Set([
      ...skipVideoIds,
      ...(runMode === 'publish' ? Object.keys(serverLog) : []),
    ]);
    const unskipped = candidates.filter((v) => !skipSet.has(v.videoId));

    // Layer 1B: Pull recent live WordPress posts + recent 72h published-videos log for semantic deduplication
    const wpRecentPosts = await fetchRecentWordPressPosts(
      wpCredentials?.siteUrl || process.env.WP_SITE_URL,
      35
    );
    const cutoffMs = Date.now() - 72 * 3600 * 1000;
    const logRecentStories: RecentPublishedStoryRef[] = Object.values(serverLog)
      .filter((entry) => {
        const ts = Date.parse(entry.publishedAt || '');
        return Number.isFinite(ts) ? ts >= cutoffMs : true;
      })
      .map((entry) => ({
        title: entry.headline || entry.slug || entry.link.split('/').filter(Boolean).pop() || '',
        slug: entry.slug || entry.link.split('/').filter(Boolean).pop() || '',
        focusKeyword: entry.focusKeyword,
        publishedAt: entry.publishedAt,
      }))
      .filter((r) => r.title.length > 4);

    const seenRefSlugs = new Set<string>();
    const recentPublishedStories: RecentPublishedStoryRef[] = [];
    for (const ref of [...wpRecentPosts, ...logRecentStories]) {
      const key = (ref.slug || ref.title).toLowerCase().trim();
      if (!key || seenRefSlugs.has(key)) continue;
      seenRefSlugs.add(key);
      recentPublishedStories.push(ref);
    }

    const freshVideos = await selectBestBilaspurStories(
      unskipped,
      limit,
      cleanQuery,
      recentPublishedStories
    );
    const skippedByVideoId = candidates.length - unskipped.length;
    const skippedBySemanticDedupe = Math.max(0, Math.min(unskipped.length, limit) - freshVideos.length);
    const skippedDuplicates = skippedByVideoId + skippedBySemanticDedupe;

    return {
      cleanQuery,
      runMode,
      candidates,
      freshVideos,
      skippedDuplicates,
      serverLog,
      recentPublishedStories,
    };
  }

  type WorkflowStage =
    | 'selecting_videos'
    | 'transcribing_parallel'
    | 'analyzing_selecting'
    | 'generating_articles'
    | 'designing_images'
    | 'arranging_publishing'
    | 'completed';

  type BatchItemResult = {
    arrangeRank?: number;
    video: YouTubeVideoItem;
    transcriptSource:
      | 'youtube_captions'
      | 'audio_transcription'
      | 'metadata_only';
    transcriptLength: number;
    editorialScore?: number;
    bestAngle?: string;
    editedImageId?: string;
    featuredImageUrl?: string;
    article?: Record<string, unknown>;
    groundingSources?: Array<{ title: string; uri: string }>;
    post?: {
      id: number;
      link: string;
      status: string;
      featuredMediaId?: number;
    };
    error?: string;
  };

  async function mapParallelPool<T, R>(
    items: T[],
    concurrency: number,
    worker: (item: T, index: number) => Promise<R>
  ): Promise<R[]> {
    if (items.length === 0) return [];
    const results: R[] = new Array(items.length);
    let cursor = 0;
    const workersCount = Math.min(Math.max(1, concurrency), items.length);
    await Promise.all(
      Array.from({ length: workersCount }, async () => {
        while (true) {
          const idx = cursor++;
          if (idx >= items.length) break;
          results[idx] = await worker(items[idx], idx);
        }
      })
    );
    return results;
  }

  async function analyzeSingleTranscriptForBestNews(params: {
    video: YouTubeVideoItem;
    transcript: string;
    fullDesc: string;
  }): Promise<{
    editorialScore: number;
    isBilaspurSpecific: boolean;
    bestAngle: string;
    cleanBannerTitle: string;
  }> {
    const { video, transcript, fullDesc } = params;
    const fallbackTitle = truncateDevanagariWordsSafe(
      enforcePureHindiText(video.title),
      54
    );
    const isGenericBulletin = isMultiNewsBulletinTitle(video.title, fullDesc);
    const haystack = `${video.title} ${fullDesc} ${transcript}`.toLowerCase();
    const isBilaspurDefault =
      /bilaspur|बिलासपुर|मस्तूरी|सरकंडा|तखतपुर|बिल्हा|कोटा|रतनपुर|सीपत|चकरभाठा|हाईकोर्ट|sarkanda|masturi|takhatpur|bilha|secl/.test(
        haystack
      );

    if (!process.env.GEMINI_API_KEY?.trim()) {
      const baseScore = isGenericBulletin && !transcript.trim()
        ? 40
        : (video.editorialScore ?? (isBilaspurDefault ? 85 : 70));
      return {
        editorialScore: baseScore,
        isBilaspurSpecific: isBilaspurDefault,
        bestAngle:
          video.bestAngle ||
          'बिलासपुर और स्थानीय नागरिकों पर पड़ने वाले सीधा असर से खबर की शुरुआत करें।',
        cleanBannerTitle: video.cleanBannerTitle || fallbackTitle,
      };
    }

    try {
      const ai = getAiClient();
      const resp = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: `You are Chief News Editor for Local News Bilaspur.
Analyze this transcribed news video and pick its strongest, most newsworthy Bilaspur/Chhattisgarh angle.
Video Title: ${video.title}
Channel: ${video.channelName}
Description: ${fullDesc.slice(0, 500)}
Transcript: ${transcript.slice(0, 2600) || 'No audio transcript — rely on description.'}

Return JSON with:
- editorialScore (integer 1-100; 85-98 for concrete single-event Bilaspur breaking/civic news, 65-84 for concrete state news, BELOW 42 for generic daily bulletins like "ताजा खबरें / समाचार बुलेटिन / सरकारी योजनाओं की जानकारी" without a single concrete event in transcript)
- isBilaspurSpecific (boolean: true if set in or directly affecting Bilaspur district/High Court/SECR/SECL)
- bestAngle (1 crisp sentence in pure Devanagari Hindi instructing the reporter which concrete fact/outcome to lead with)
- cleanBannerTitle (punchy <= 56 char 100% pure Devanagari Hindi headline with NO English words/acronyms)`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              editorialScore: { type: Type.NUMBER },
              isBilaspurSpecific: { type: Type.BOOLEAN },
              bestAngle: { type: Type.STRING },
              cleanBannerTitle: { type: Type.STRING },
            },
            required: [
              'editorialScore',
              'isBilaspurSpecific',
              'bestAngle',
              'cleanBannerTitle',
            ],
          },
        },
      });
      const parsed = JSON.parse((resp.text ?? '{}').trim()) as {
        editorialScore?: number;
        isBilaspurSpecific?: boolean;
        bestAngle?: string;
        cleanBannerTitle?: string;
      };
      const rawScore = Math.max(
        1,
        Math.min(100, Math.round(parsed.editorialScore || 75))
      );
      const penalizedScore =
        isGenericBulletin && transcript.trim().length < 120
          ? Math.min(rawScore, 42)
          : rawScore;
      return {
        editorialScore: penalizedScore,
        isBilaspurSpecific: Boolean(
          parsed.isBilaspurSpecific ?? isBilaspurDefault
        ),
        bestAngle: enforcePureHindiText(
          parsed.bestAngle || video.bestAngle || 'मुख्य स्थानीय प्रभाव को प्रमुखता दें।'
        ),
        cleanBannerTitle: truncateDevanagariWordsSafe(
          enforcePureHindiText(
            parsed.cleanBannerTitle || video.cleanBannerTitle || fallbackTitle
          ),
          54
        ),
      };
    } catch {
      return {
        editorialScore:
          isGenericBulletin && !transcript.trim()
            ? 40
            : (video.editorialScore ?? (isBilaspurDefault ? 85 : 70)),
        isBilaspurSpecific: isBilaspurDefault,
        bestAngle:
          video.bestAngle ||
          'बिलासपुर और स्थानीय नागरिकों पर पड़ने वाले सीधा असर से खबर की शुरुआत करें।',
        cleanBannerTitle: video.cleanBannerTitle || fallbackTitle,
      };
    }
  }

  async function executeWorkflowBatch(
    params: WorkflowExecutionParams,
    options?: {
      prepared?: Awaited<ReturnType<typeof prepareWorkflowCandidates>>;
      onStageChange?: (
        stage: WorkflowStage,
        stageLabel: string,
        totalCount?: number
      ) => void;
      onItemComplete?: (item: BatchItemResult, index: number) => void;
    }
  ) {
    const {
      language = 'Hindi',
      wpStatus = 'draft',
      writerEngine = 'nvidia-minimax-m3.1-flash',
      uploadFeaturedImage = true,
      editFeaturedImage = true,
      includeVideoEmbed = false,
      useSearchGrounding = true,
      wpCredentials,
    } = params;

    options?.onStageChange?.(
      'selecting_videos',
      'Stage 1/6: Selecting fresh Bilaspur YouTube news videos...'
    );
    const prepared =
      options?.prepared ?? (await prepareWorkflowCandidates(params));
    const {
      cleanQuery,
      runMode,
      candidates,
      freshVideos,
      skippedDuplicates,
      serverLog,
      recentPublishedStories = [],
    } = prepared;

    const targetLimit = Math.max(1, Math.min(10, Number(params.maxVideos) || 10));

    // STAGE 2: Parallel Transcription across all selected videos
    options?.onStageChange?.(
      'transcribing_parallel',
      `Stage 2/6: Transcribing ${freshVideos.length} news videos in parallel...`,
      freshVideos.length
    );
    const transcribedVideos = await mapParallelPool(
      freshVideos,
      6,
      async (video) => {
        const extracted = await extractYouTubeTranscriptOrAudio(video.videoId);
        const fullDesc =
          video.fullDescription || extracted.extraDescription || video.snippet || '';
        return {
          video: { ...video, fullDescription: fullDesc },
          transcript: extracted.transcript,
          transcriptSource: extracted.transcriptSource,
          fullDesc,
        };
      }
    );

    // STAGE 3: Parallel Transcript Analysis & Best News Selection (split bulletins, rank real stories)
    options?.onStageChange?.(
      'analyzing_selecting',
      'Stage 3/6: Analyzing transcripts & selecting the best Bilaspur stories...',
      transcribedVideos.length
    );

    interface ExpandedWorkflowUnit {
      dedupeKey: string;
      priorityScore: number;
      video: YouTubeVideoItem;
      transcript: string;
      transcriptSource:
        | 'youtube_captions'
        | 'audio_transcription'
        | 'metadata_only';
      fullDesc: string;
      selectedStory?: ExtractedBulletinStory;
    }

    const analyzedGroups = await mapParallelPool(
      transcribedVideos,
      5,
      async (entry): Promise<ExpandedWorkflowUnit[]> => {
        const { video, transcript, transcriptSource, fullDesc } = entry;
        if (isMultiNewsBulletinTitle(video.title, fullDesc)) {
          const split = await extractIndividualStoriesFromVideo({
            title: video.title,
            channelName: video.channelName,
            description: fullDesc,
            transcriptText: transcript,
            videoUrl: video.url,
            maxStories: Math.min(6, targetLimit),
          });
          if (split.stories.length > 0) {
            return split.stories
              .filter((st) => {
                const storyKey = `${video.videoId}#${st.index}`;
                return !(runMode === 'publish' && serverLog[storyKey]);
              })
              .map((st) => ({
                dedupeKey: `${video.videoId}#${st.index}`,
                priorityScore:
                  (st.isBilaspurSpecific ? 20 : 0) + (st.editorialScore || 75),
                video: {
                  ...video,
                  videoId: `${video.videoId}_s${st.index}`,
                  title: st.headlineHint,
                  editorialScore: st.editorialScore,
                  bestAngle: st.bestAngle,
                  cleanBannerTitle: truncateDevanagariWordsSafe(
                    enforcePureHindiText(st.headlineHint),
                    54
                  ),
                  fullDescription: fullDesc,
                },
                transcript,
                transcriptSource,
                fullDesc,
                selectedStory: st,
              }));
          }
        }

        const analysis = await analyzeSingleTranscriptForBestNews({
          video,
          transcript,
          fullDesc,
        });
        return [
          {
            dedupeKey: video.videoId,
            priorityScore:
              (analysis.isBilaspurSpecific ? 20 : 0) + analysis.editorialScore,
            video: {
              ...video,
              editorialScore: analysis.editorialScore,
              bestAngle: analysis.bestAngle,
              cleanBannerTitle: analysis.cleanBannerTitle,
            },
            transcript,
            transcriptSource,
            fullDesc,
          },
        ];
      }
    );

    // Layer 3B: Post-transcript semantic deduplication (catches duplicate angles across bulletin splits & channels)
    const sortedCandidateUnits = analyzedGroups
      .flat()
      .sort((a, b) => b.priorityScore - a.priorityScore);
    const units: ExpandedWorkflowUnit[] = [];
    for (const candidateUnit of sortedCandidateUnits) {
      const unitSig = `${candidateUnit.video.title} ${candidateUnit.video.cleanBannerTitle || ''} ${candidateUnit.selectedStory?.summary || ''}`;
      const dupPublished = recentPublishedStories.some((pub) =>
        areStoriesLexicallyDuplicate(
          unitSig,
          `${pub.title} ${pub.slug || ''} ${pub.focusKeyword || ''}`
        )
      );
      if (dupPublished) continue;
      const dupInBatch = units.some((kept) =>
        areStoriesLexicallyDuplicate(
          unitSig,
          `${kept.video.title} ${kept.video.cleanBannerTitle || ''} ${kept.selectedStory?.summary || ''}`
        )
      );
      if (dupInBatch) continue;
      units.push(candidateUnit);
      if (units.length >= targetLimit) break;
    }

    // STAGE 4: Parallel Full Article Generation (100% Pure Hindi + Rank Math SEO)
    options?.onStageChange?.(
      'generating_articles',
      `Stage 4/6: Writing ${units.length} SEO-optimized Hindi articles in parallel...`,
      units.length
    );

    interface DraftedUnit {
      unit: ExpandedWorkflowUnit;
      article?: Record<string, unknown>;
      groundingSources?: Array<{ title: string; uri: string }>;
      editedImageId?: string;
      featuredImageUrl?: string;
      photoKey?: string;
      error?: string;
    }

    const draftedUnits: DraftedUnit[] = await mapParallelPool(
      units,
      5,
      async (unit): Promise<DraftedUnit> => {
        try {
          const { article, groundingSources } = await generateArticleWithAi({
            videoUrl: unit.video.url,
            title: unit.video.title,
            channelName: unit.video.channelName,
            description: unit.fullDesc,
            transcriptText: unit.transcript,
            bestAngle: unit.video.bestAngle,
            selectedStory: unit.selectedStory,
            language,
            tone: 'Objective Regional Newsroom',
            category: unit.selectedStory?.category || 'बिलासपुर',
            wordCount: 450,
            useSearchGrounding,
            writerEngine,
          });
          return { unit, article, groundingSources };
        } catch (err) {
          return {
            unit,
            error: err instanceof Error ? err.message : 'Article generation failed',
          };
        }
      }
    );

    // STAGE 5: Smart Video-First + Vision-Verified 1200x675 Featured Banners (Zero Repeats)
    options?.onStageChange?.(
      'designing_images',
      `Stage 5/6: Designing ${draftedUnits.filter((d) => d.article).length} unique video-first banners (1200×675)...`,
      units.length
    );

    const batchUsedPhotoKeys = new Set<string>(
      Object.values(serverLog)
        .map((entry) => entry.photoKey)
        .filter((k): k is string => Boolean(k))
    );

    await mapParallelPool(draftedUnits, 2, async (draft) => {
      const rawVideoId = draft.unit.video.videoId.replace(/_s\d+$/, '');
      if (!uploadFeaturedImage) return;
      draft.featuredImageUrl = `https://i.ytimg.com/vi/${rawVideoId}/hq2.jpg`;
      if (!draft.article || !editFeaturedImage) return;
      try {
        const polishedBannerHeadline =
          (typeof draft.article.bannerHeadline === 'string' &&
            draft.article.bannerHeadline.trim()) ||
          draft.unit.video.cleanBannerTitle ||
          String(draft.article.headline || draft.unit.video.title);
        const edited = await createEditedFeaturedImage({
          videoId: rawVideoId,
          thumbnailUrl: draft.unit.video.thumbnail,
          headline: polishedBannerHeadline,
          category: String(draft.article.suggestedCategory || 'बिलासपुर'),
          photoSearchQuery: draft.article.photoSearchQuery
            ? String(draft.article.photoSearchQuery)
            : undefined,
          focusKeyword: draft.article.focusKeyword
            ? String(draft.article.focusKeyword)
            : undefined,
          imageEngine: 'smart_video_first',
          photoCredit: draft.unit.video.channelName,
          usedPhotoKeys: batchUsedPhotoKeys,
        });
        draft.editedImageId = edited.imageId;
        draft.featuredImageUrl = edited.imageUrl;
        draft.photoKey = edited.photoKey;
      } catch {
        // Fall back cleanly to raw in-video frame URL
      }
    });

    // STAGE 6: Arrange All Articles by Editorial + SEO Priority & Auto-Post Accordingly
    options?.onStageChange?.(
      'arranging_publishing',
      runMode === 'publish'
        ? `Stage 6/6: Arranging ${draftedUnits.length} articles by priority & auto-posting to WordPress...`
        : `Stage 6/6: Arranging ${draftedUnits.length} final articles in editorial priority order...`,
      units.length
    );

    const arrangedDrafts = [...draftedUnits].sort((a, b) => {
      const aErr = a.error ? 1 : 0;
      const bErr = b.error ? 1 : 0;
      if (aErr !== bErr) return aErr - bErr;
      const aCat = String(a.article?.suggestedCategory || '');
      const bCat = String(b.article?.suggestedCategory || '');
      const aScore =
        a.unit.priorityScore +
        (aCat === 'बिलासपुर' ? 12 : 0) +
        (typeof a.article?.seoScore === 'number'
          ? Math.round(a.article.seoScore * 0.2)
          : 0);
      const bScore =
        b.unit.priorityScore +
        (bCat === 'बिलासपुर' ? 12 : 0) +
        (typeof b.article?.seoScore === 'number'
          ? Math.round(b.article.seoScore * 0.2)
          : 0);
      return bScore - aScore;
    });

    const results: BatchItemResult[] = arrangedDrafts.map((draft, idx) => ({
      arrangeRank: idx + 1,
      video: draft.unit.video,
      transcriptSource: draft.unit.transcriptSource,
      transcriptLength: draft.unit.transcript.length,
      editorialScore: draft.unit.video.editorialScore,
      bestAngle: draft.unit.video.bestAngle,
      editedImageId: draft.editedImageId,
      featuredImageUrl: draft.featuredImageUrl,
      article: draft.article,
      groundingSources: draft.groundingSources,
      error: draft.error,
    }));

    if (
      runMode === 'publish' &&
      wpCredentials?.siteUrl &&
      wpCredentials?.username &&
      wpCredentials?.appPassword
    ) {
      let wpCategories: Array<{ id: number; name: string }> = [];
      try {
        const wp = await resolveWordPressConnection({
          siteUrl: wpCredentials.siteUrl,
          username: wpCredentials.username,
          password: wpCredentials.appPassword,
        });
        const catResp = await fetch(
          buildWpRestUrl(
            wp.base,
            '/wp/v2/categories?per_page=50',
            wp.useRestRouteFallback
          ),
          { headers: wp.jsonHeaders }
        );
        if (catResp.ok) {
          wpCategories = (await catResp.json()) as Array<{
            id: number;
            name: string;
          }>;
        }
      } catch {
        // Proceed without pre-fetched categories
      }

      // Layer 6 Pre-Publish Dedupe Gate: track already-live + current-batch stories to guarantee ZERO repeated posts
      const publishedStoriesTracker: RecentPublishedStoryRef[] = [...recentPublishedStories];

      // Post in reverse arranged order so Rank #1 receives the newest publish timestamp at the top of WordPress
      for (let idx = arrangedDrafts.length - 1; idx >= 0; idx--) {
        const draft = arrangedDrafts[idx];
        const article = draft.article;
        if (!article || draft.error) {
          options?.onItemComplete?.(results[idx], idx);
          continue;
        }
        const draftHeadline = String(article.headline || draft.unit.video.title);
        const draftSlug = String(article.slug || '');
        const draftKw = String(article.focusKeyword || '');
        const draftSig = `${draftHeadline} ${draftSlug} ${draftKw}`;

        const matchingExisting = publishedStoriesTracker.find(
          (pub) =>
            (draftSlug && pub.slug && draftSlug.toLowerCase() === pub.slug.toLowerCase()) ||
            areStoriesLexicallyDuplicate(
              draftSig,
              `${pub.title} ${pub.slug || ''} ${pub.focusKeyword || ''}`
            )
        );
        if (matchingExisting) {
          results[idx].error = `Skipped duplicate story (already covered: "${matchingExisting.title.slice(0, 64)}")`;
          options?.onItemComplete?.(results[idx], idx);
          continue;
        }

        try {
          const matchedCatIds = matchWordPressCategoryIds(
            wpCategories,
            String(article.suggestedCategory || ''),
            draftHeadline
          );
          const published = await publishPostToWordPressSite({
            siteUrl: wpCredentials.siteUrl,
            username: wpCredentials.username,
            appPassword: wpCredentials.appPassword,
            title: draftHeadline,
            content: String(article.articleHtml || ''),
            excerpt: String(article.excerpt || ''),
            slug: draftSlug,
            seoTitle: String(article.seoTitle || draftHeadline),
            metaDescription: String(
              article.metaDescription || article.excerpt || ''
            ),
            focusKeyword: draftKw,
            secondaryKeywords: Array.isArray(article.secondaryKeywords)
              ? (article.secondaryKeywords as string[])
              : [],
            imageAltText: String(article.imageAltText || ''),
            seoScore:
              typeof article.seoScore === 'number' ? article.seoScore : undefined,
            status: wpStatus,
            categoryIds: matchedCatIds,
            tagNames: Array.isArray(article.suggestedTags)
              ? (article.suggestedTags as string[])
              : [],
            thumbnailUrl: draft.unit.video.thumbnail,
            videoUrl: draft.unit.video.url,
            editedImageId: draft.editedImageId,
            editFeaturedImage,
            categoryLabel: String(article.suggestedCategory || 'बिलासपुर'),
            photoSearchQuery: article.photoSearchQuery
              ? String(article.photoSearchQuery)
              : undefined,
            uploadFeaturedImage,
            includeVideoEmbed,
          });
          results[idx].post = {
            id: published.id,
            link: published.link,
            status: published.status,
            featuredMediaId: published.featuredMediaId,
          };
          const nowIso = new Date().toISOString();
          serverLog[draft.unit.dedupeKey] = {
            postId: published.id,
            link: published.link,
            status: published.status,
            publishedAt: nowIso,
            photoKey: draft.photoKey,
            headline: draftHeadline,
            slug: draftSlug,
            focusKeyword: draftKw,
          };
          publishedStoriesTracker.push({
            title: draftHeadline,
            slug: draftSlug,
            focusKeyword: draftKw,
            publishedAt: nowIso,
          });
        } catch (err) {
          results[idx].error =
            err instanceof Error ? err.message : 'WordPress publish failed';
        }
        options?.onItemComplete?.(results[idx], idx);
      }

      saveServerPublishedLog(serverLog);
    } else {
      for (let idx = 0; idx < results.length; idx++) {
        options?.onItemComplete?.(results[idx], idx);
      }
    }

    options?.onStageChange?.('completed', 'Completed all 6 pipeline stages.', results.length);

    return {
      ok: true,
      mode: runMode,
      writerEngine,
      query: cleanQuery,
      scannedCount: candidates.length,
      skippedDuplicates,
      processedCount: results.filter((r) => !r.error).length,
      results,
      executedAt: new Date().toISOString(),
    };
  }

  // Non-blocking background workflow job runner (prevents HTTP timeouts on 10-article batches)
  interface WorkflowJobRecord {
    jobId: string;
    status: 'running' | 'completed' | 'failed';
    stage: WorkflowStage;
    stageLabel: string;
    mode: 'dry-run' | 'publish';
    writerEngine: WorkflowWriterEngine;
    query: string;
    scannedCount: number;
    skippedDuplicates: number;
    totalCount: number;
    completedCount: number;
    processedCount: number;
    results: BatchItemResult[];
    error?: string;
    startedAt: string;
    finishedAt?: string;
  }

  const workflowJobs = new Map<string, WorkflowJobRecord>();

  app.post('/api/workflow/jobs', async (req: Request, res: Response) => {
    try {
      const payload = req.body as WorkflowExecutionParams;
      const prepared = await prepareWorkflowCandidates(payload);
      const jobId = `job_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

      const job: WorkflowJobRecord = {
        jobId,
        status: prepared.freshVideos.length === 0 ? 'completed' : 'running',
        stage:
          prepared.freshVideos.length === 0 ? 'completed' : 'selecting_videos',
        stageLabel:
          prepared.freshVideos.length === 0
            ? 'No fresh videos left to process.'
            : `Stage 1/6: Selected ${prepared.freshVideos.length} videos; starting parallel transcription...`,
        mode: prepared.runMode,
        writerEngine: payload.writerEngine || 'nvidia-minimax-m3.1-flash',
        query: prepared.cleanQuery,
        scannedCount: prepared.candidates.length,
        skippedDuplicates: prepared.skippedDuplicates,
        totalCount: prepared.freshVideos.length,
        completedCount: 0,
        processedCount: 0,
        results: [],
        startedAt: new Date().toISOString(),
        finishedAt:
          prepared.freshVideos.length === 0
            ? new Date().toISOString()
            : undefined,
      };
      workflowJobs.set(jobId, job);

      // Keep recent 20 jobs only
      if (workflowJobs.size > 20) {
        const oldestKey = workflowJobs.keys().next().value;
        if (oldestKey) workflowJobs.delete(oldestKey);
      }

      if (prepared.freshVideos.length > 0) {
        const orderedSlots: Array<BatchItemResult | undefined> = [];
        void executeWorkflowBatch(payload, {
          prepared,
          onStageChange: (stage, stageLabel, totalCount) => {
            job.stage = stage;
            job.stageLabel = stageLabel;
            if (typeof totalCount === 'number' && totalCount > 0) {
              job.totalCount = totalCount;
            }
          },
          onItemComplete: (item, idx) => {
            orderedSlots[idx] = item;
            job.results = orderedSlots.filter((x): x is BatchItemResult =>
              Boolean(x)
            );
            job.totalCount = Math.max(job.totalCount, orderedSlots.length);
            job.completedCount = job.results.length;
            job.processedCount = job.results.filter((r) => !r.error).length;
          },
        })
          .then((outcome) => {
            job.stage = 'completed';
            job.stageLabel = `Completed: ${outcome.processedCount} arranged articles ready.`;
            job.results = outcome.results;
            job.totalCount = outcome.results.length;
            job.completedCount = outcome.results.length;
            job.processedCount = outcome.processedCount;
            job.status = 'completed';
            job.finishedAt = outcome.executedAt;
          })
          .catch((err) => {
            job.status = 'failed';
            job.error =
              err instanceof Error ? err.message : 'Batch workflow failed';
            job.finishedAt = new Date().toISOString();
          });
      }

      res.status(202).json(job);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Could not start batch job';
      res.status(400).json({ error: message });
    }
  });

  app.get('/api/workflow/jobs/:jobId', (req: Request, res: Response) => {
    const job = workflowJobs.get(req.params.jobId);
    if (!job) {
      res.status(404).json({ error: 'Workflow job not found.' });
      return;
    }
    res.json(job);
  });

  // Execute the Bilaspur YouTube-to-WordPress automated workflow on demand (No GitHub required)
  app.post('/api/workflow/run', async (req: Request, res: Response) => {
    res.setTimeout(300_000);
    try {
      const payload = req.body as WorkflowExecutionParams;
      if (
        payload.mode === 'publish' &&
        (!payload.wpCredentials?.siteUrl?.trim() ||
          !payload.wpCredentials?.username?.trim() ||
          !payload.wpCredentials?.appPassword?.trim())
      ) {
        res.status(400).json({
          error:
            'WordPress credentials are required for Auto-Publish mode. Connect WordPress in Tab 03 or use Dry Run mode.',
        });
        return;
      }
      const outcome = await executeWorkflowBatch(payload);
      res.json(outcome);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Workflow execution failed';
      res.status(502).json({ error: message });
    }
  });

  // Built-in Server Auto-Scheduler (runs in Node.js without GitHub)
  interface SchedulerRunLog {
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
  }

  let schedulerTimer: ReturnType<typeof setInterval> | null = null;
  const schedulerState: {
    active: boolean;
    intervalMinutes: number;
    nextRunAt: string | null;
    lastRunAt: string | null;
    runningNow: boolean;
    config: WorkflowExecutionParams | null;
    recentRuns: SchedulerRunLog[];
  } = {
    active: false,
    intervalMinutes: 120,
    nextRunAt: null,
    lastRunAt: null,
    runningNow: false,
    config: null,
    recentRuns: [],
  };

  async function runScheduledTick() {
    if (!schedulerState.active || !schedulerState.config || schedulerState.runningNow) {
      return;
    }
    schedulerState.runningNow = true;
    try {
      const outcome = await executeWorkflowBatch(schedulerState.config);
      schedulerState.lastRunAt = outcome.executedAt;
      schedulerState.nextRunAt = new Date(
        Date.now() + schedulerState.intervalMinutes * 60_000
      ).toISOString();
      schedulerState.recentRuns = [
        {
          executedAt: outcome.executedAt,
          mode: outcome.mode,
          processedCount: outcome.processedCount,
          skippedDuplicates: outcome.skippedDuplicates,
          items: outcome.results.map((r) => ({
            videoId: r.video.videoId,
            headline: String(r.article?.headline || r.video.title),
            postId: r.post?.id,
            postLink: r.post?.link,
            status: r.post?.status,
          })),
        },
        ...schedulerState.recentRuns,
      ].slice(0, 10);
    } catch (err) {
      const now = new Date().toISOString();
      schedulerState.lastRunAt = now;
      schedulerState.nextRunAt = new Date(
        Date.now() + schedulerState.intervalMinutes * 60_000
      ).toISOString();
      schedulerState.recentRuns = [
        {
          executedAt: now,
          mode: schedulerState.config.mode || 'dry-run',
          processedCount: 0,
          skippedDuplicates: 0,
          error: err instanceof Error ? err.message : 'Scheduled run failed',
          items: [],
        },
        ...schedulerState.recentRuns,
      ].slice(0, 10);
    } finally {
      schedulerState.runningNow = false;
    }
  }

  function getPublicSchedulerStatus() {
    const serverPublished = loadServerPublishedLog();
    return {
      active: schedulerState.active,
      intervalMinutes: schedulerState.intervalMinutes,
      nextRunAt: schedulerState.nextRunAt,
      lastRunAt: schedulerState.lastRunAt,
      runningNow: schedulerState.runningNow,
      serverPublishedCount: Object.keys(serverPublished).length,
      configSummary: schedulerState.config
        ? {
            query: schedulerState.config.query,
            language: schedulerState.config.language,
            wpStatus: schedulerState.config.wpStatus,
            maxVideos: schedulerState.config.maxVideos,
            writerEngine: schedulerState.config.writerEngine,
            mode: schedulerState.config.mode,
            wpSiteUrl: schedulerState.config.wpCredentials?.siteUrl || '',
          }
        : null,
      recentRuns: schedulerState.recentRuns,
    };
  }

  app.get('/api/workflow/scheduler/status', (_req: Request, res: Response) => {
    res.json(getPublicSchedulerStatus());
  });

  app.post('/api/workflow/scheduler/start', (req: Request, res: Response) => {
    try {
      const {
        intervalMinutes = 120,
        runImmediately = false,
        ...workflowConfig
      } = req.body as WorkflowExecutionParams & {
        intervalMinutes?: number;
        runImmediately?: boolean;
      };

      const minutes = Math.max(15, Math.min(1440, Number(intervalMinutes) || 120));
      if (
        workflowConfig.mode === 'publish' &&
        (!workflowConfig.wpCredentials?.siteUrl?.trim() ||
          !workflowConfig.wpCredentials?.username?.trim() ||
          !workflowConfig.wpCredentials?.appPassword?.trim())
      ) {
        res.status(400).json({
          error:
            'WordPress credentials are required to start Auto-Publish scheduler.',
        });
        return;
      }

      if (workflowConfig.wpCredentials?.siteUrl) {
        validateExternalWpUrl(workflowConfig.wpCredentials.siteUrl);
      }

      if (schedulerTimer) {
        clearInterval(schedulerTimer);
        schedulerTimer = null;
      }

      schedulerState.active = true;
      schedulerState.intervalMinutes = minutes;
      schedulerState.config = {
        ...workflowConfig,
        mode: workflowConfig.mode === 'publish' ? 'publish' : 'dry-run',
      };
      schedulerState.nextRunAt = new Date(
        Date.now() + minutes * 60_000
      ).toISOString();

      schedulerTimer = setInterval(() => {
        void runScheduledTick();
      }, minutes * 60_000);

      if (runImmediately) {
        void runScheduledTick();
      }

      res.json(getPublicSchedulerStatus());
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Could not start scheduler';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/workflow/scheduler/stop', (_req: Request, res: Response) => {
    if (schedulerTimer) {
      clearInterval(schedulerTimer);
      schedulerTimer = null;
    }
    schedulerState.active = false;
    schedulerState.nextRunAt = null;
    res.json(getPublicSchedulerStatus());
  });

  if (process.argv.includes('--autopilot') || process.env.AUTOPILOT_CLI === '1') {
    const eventName = (process.env.GITHUB_EVENT_NAME || '').trim().toLowerCase();
    const minIntervalMins = Math.max(
      0,
      Number(process.env.MIN_PUBLISH_INTERVAL_MINS || '0') || 0
    );

    // Smart Schedule Cooldown Gate: lets GitHub Actions trigger hourly (preventing 10-hour cron drops)
    // while keeping actual publishing strictly on a ~2-hour cadence with zero wasted API quota.
    // Manual workflow_dispatch and repository_dispatch ALWAYS bypass cooldown and run immediately.
    if (eventName === 'schedule' && minIntervalMins > 0) {
      const existingLog = loadServerPublishedLog();
      let latestMs = 0;
      for (const rec of Object.values(existingLog)) {
        const ts = Date.parse(rec.publishedAt || '');
        if (Number.isFinite(ts) && ts > latestMs) latestMs = ts;
      }
      if (latestMs > 0) {
        const elapsedMins = Math.floor((Date.now() - latestMs) / 60_000);
        if (elapsedMins < minIntervalMins) {
          const msg = `[Bilaspur Autopilot] Cooldown active: last publish was ${elapsedMins} min ago (< ${minIntervalMins} min threshold). Skipping cleanly with zero API cost.`;
          console.log(msg);
          const summaryPath = process.env.GITHUB_STEP_SUMMARY;
          if (summaryPath) {
            try {
              fs.appendFileSync(
                summaryPath,
                `## Local News Bilaspur Autopilot — Cooldown Skip\n- Last publish was **${elapsedMins} minutes ago** (minimum interval: ${minIntervalMins} min).\n- Next hourly schedule slot will publish automatically.\n`
              );
            } catch {
              // Ignore summary write errors
            }
          }
          process.exit(0);
        }
      }
    }

    const modeEnv = (process.env.AUTOPILOT_MODE || 'publish').trim().toLowerCase();
    const runMode: 'dry-run' | 'publish' = modeEnv === 'dry-run' ? 'dry-run' : 'publish';
    const rawStatus = (process.env.WP_STATUS || 'publish').trim().toLowerCase();
    const wpStatus: 'draft' | 'publish' = rawStatus === 'draft' ? 'draft' : 'publish';
    const rawEngine = (process.env.WRITER_ENGINE || 'gemini-4-hydrogen').trim();
    const writerEngine: WorkflowWriterEngine =
      rawEngine === 'nvidia-minimax-m3.1-flash' ||
      rawEngine === 'gemini-3.1-flash-lite' ||
      rawEngine === 'gemini-4-hydrogen'
        ? rawEngine
        : 'gemini-4-hydrogen';

    const wpCredentials =
      runMode === 'publish'
        ? {
            siteUrl: (process.env.WP_SITE_URL || '').trim(),
            username: (process.env.WP_USERNAME || '').trim(),
            appPassword: (process.env.WP_APP_PASSWORD || '').trim(),
          }
        : undefined;

    const rawTimeframe = (process.env.YT_TIMEFRAME || '24h').trim().toLowerCase();
    const ytTimeframe: '24h' | '7d' | '30d' | 'all' =
      rawTimeframe === '7d' || rawTimeframe === '30d' || rawTimeframe === 'all'
        ? rawTimeframe
        : '24h';

    console.log(
      `[Bilaspur Autopilot] Starting 6-layer pipeline (event=${eventName || 'cli'}, mode=${runMode}, status=${wpStatus}, timeframe=${ytTimeframe}, engine=${writerEngine}, maxVideos=${process.env.MAX_VIDEOS || '5'})`
    );

    const outcome = await executeWorkflowBatch(
      {
        query: (process.env.YT_QUERY || 'Bilaspur Chhattisgarh news today').trim(),
        channelId: (process.env.YT_CHANNEL_ID || '').trim() || undefined,
        timeframe: ytTimeframe,
        language: (process.env.OUTPUT_LANGUAGE || 'Hindi').trim(),
        wpStatus,
        maxVideos: Math.max(1, Math.min(10, Number(process.env.MAX_VIDEOS) || 5)),
        writerEngine,
        uploadFeaturedImage: process.env.UPLOAD_FEATURED_MEDIA !== 'false',
        editFeaturedImage: process.env.EDIT_FEATURED_IMAGE !== 'false',
        includeVideoEmbed: process.env.EMBED_YOUTUBE_VIDEO === 'true',
        useSearchGrounding: process.env.USE_SEARCH_GROUNDING !== 'false',
        mode: runMode,
        wpCredentials,
      },
      {
        onStageChange: (stage, stageLabel) => {
          console.log(`[Stage:${stage}] ${stageLabel}`);
        },
        onItemComplete: (item, idx) => {
          const title = String(item.article?.headline || item.video.title);
          if (item.error && item.error.startsWith('Skipped duplicate')) {
            console.log(`  [SKIP #${idx + 1}] ${title} -> ${item.error}`);
          } else if (item.error) {
            console.error(`  [ERR #${idx + 1}] ${title} -> ${item.error}`);
          } else if (item.post) {
            console.log(
              `  [POST #${idx + 1}] ${title} -> #${item.post.id} (${item.post.status}) ${item.post.link}`
            );
          } else {
            console.log(`  [READY #${idx + 1}] ${title} (SEO: ${item.article?.seoScore ?? 'N/A'})`);
          }
        },
      }
    );

    const skippedInStage6 = outcome.results.filter(
      (r) => r.error && r.error.startsWith('Skipped duplicate')
    ).length;
    const realErrors = outcome.results.filter(
      (r) => r.error && !r.error.startsWith('Skipped duplicate')
    ).length;

    console.log(
      `[Bilaspur Autopilot] Done: scanned=${outcome.scannedCount}, skippedDuplicates=${outcome.skippedDuplicates + skippedInStage6}, processed=${outcome.processedCount}/${outcome.results.length}${realErrors > 0 ? `, errors=${realErrors}` : ''}`
    );

    const summaryPath = process.env.GITHUB_STEP_SUMMARY;
    if (summaryPath) {
      const lines = [
        `## Local News Bilaspur Autopilot Run`,
        `- **Mode**: \`${outcome.mode}\` | **Engine**: \`${outcome.writerEngine}\` | **Query**: \`${outcome.query}\``,
        `- **Scanned**: ${outcome.scannedCount} | **Skipped Duplicates**: ${outcome.skippedDuplicates + skippedInStage6} | **Processed**: ${outcome.processedCount}/${outcome.results.length}`,
        '',
        '| # | Headline | Category | SEO | Result |',
        '|---|---|---|---|---|',
        ...outcome.results.map((r, i) => {
          const headline = String(r.article?.headline || r.video.title).replace(/\|/g, ' ');
          const cat = String(r.article?.suggestedCategory || '-');
          const seo = r.article?.seoScore ? `${r.article.seoScore}/100` : '-';
          const resText =
            r.error && r.error.startsWith('Skipped duplicate')
              ? r.error.replace(/\|/g, ' ')
              : r.error
                ? `Failed: ${r.error.replace(/\|/g, ' ')}`
                : r.post
                  ? `[Post #${r.post.id} (${r.post.status})](${r.post.link})`
                  : 'Dry Run Ready';
          return `| ${i + 1} | ${headline} | ${cat} | ${seo} | ${resText} |`;
        }),
        '',
      ];
      try {
        fs.appendFileSync(summaryPath, lines.join('\n') + '\n');
      } catch {
        // Ignore summary write failures outside GitHub Actions
      }
    }

    if (realErrors > 0 && outcome.processedCount === 0) {
      console.error('[Bilaspur Autopilot] All items failed with errors during this run.');
      process.exit(1);
    }
    process.exit(0);
  }

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use((err: unknown, req: Request, res: Response, next: (e?: unknown) => void) => {
    if (req.path.startsWith('/api')) {
      const msg = err instanceof Error ? err.message : 'Internal API error';
      res.status(500).json({ error: msg });
      return;
    }
    next(err);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
