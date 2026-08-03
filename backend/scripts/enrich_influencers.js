/**
 * One-off script: enrich influencer profiles from their platform_link.
 *
 * For YouTube creators:
 *   - Fetches subscribers, avg_views, country, topic/category via YouTube Data API
 *   - Derives category tier (nano/micro/macro/mega) from subscriber count
 *   - Sets domain from YouTube topic categories
 *   - Sets region from channel country code
 *   - Sets platform to 'YT' if currently blank
 *
 * For Instagram / LinkedIn / other creators:
 *   - Skips auto-fill; prints them to the console for manual editing
 *
 * Only overwrites fields that are currently NULL/empty to preserve manual edits.
 *
 * Usage:
 *   cd backend
 *   DATABASE_URL=... YOUTUBE_API_KEY=... node scripts/enrich_influencers.js
 *   # or with dotenv:
 *   node -r dotenv/config scripts/enrich_influencers.js
 */

require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const db = require('../db');

// ── helpers ─────────────────────────────────────────────────────────────────

function parseYouTubeUrl(url) {
  if (!url) return null;
  try {
    const u = new URL(url.startsWith('http') ? url : `https://${url}`);
    const path = u.pathname.replace(/\/$/, '');
    if (path.startsWith('/@')) return { type: 'handle', value: `@${path.slice(2)}` };
    const channelMatch = path.match(/^\/channel\/(UC[\w-]+)/);
    if (channelMatch) return { type: 'id', value: channelMatch[1] };
    const cMatch = path.match(/^\/(?:c|user)\/(.+)/);
    if (cMatch) return { type: 'username', value: cMatch[1] };
    const last = path.split('/').filter(Boolean).pop();
    if (last) return { type: 'handle', value: last.startsWith('@') ? last : `@${last}` };
  } catch {}
  return null;
}

function categoryTier(subscribers) {
  if (subscribers >= 1_000_000) return 'mega';
  if (subscribers >= 100_000)   return 'macro';
  if (subscribers >= 10_000)    return 'micro';
  return 'nano';
}

// Maps ISO 3166-1 alpha-2 → plain country name
const COUNTRY_MAP = {
  IN: 'India', US: 'United States', GB: 'United Kingdom', AU: 'Australia',
  CA: 'Canada', SG: 'Singapore', AE: 'UAE', PK: 'Pakistan', BD: 'Bangladesh',
  NP: 'Nepal', ZA: 'South Africa', NG: 'Nigeria', PH: 'Philippines',
  MY: 'Malaysia', ID: 'Indonesia', NZ: 'New Zealand', DE: 'Germany',
  FR: 'France', JP: 'Japan', KR: 'South Korea', BR: 'Brazil',
};

// Maps Wikipedia URL tail → clean domain label
function domainFromTopics(topicCategories) {
  if (!Array.isArray(topicCategories) || !topicCategories.length) return null;
  const DOMAIN_MAP = {
    'Entertainment': 'Entertainment', 'Music': 'Music', 'Gaming': 'Gaming',
    'Lifestyle_(sociology)': 'Lifestyle', 'Society': 'Lifestyle',
    'Fashion': 'Fashion', 'Beauty': 'Beauty',
    'Technology': 'Technology', 'Knowledge': 'Education',
    'Education': 'Education', 'Film': 'Entertainment',
    'Sports': 'Sports', 'Fitness': 'Fitness', 'Travel': 'Travel',
    'Food': 'Food & Cooking', 'Cooking': 'Food & Cooking',
    'Finance': 'Finance', 'Business': 'Business',
    'Health': 'Health', 'Science': 'Science', 'Politics': 'News & Politics',
    'News': 'News & Politics', 'Automotive': 'Automotive',
    'Comedy': 'Comedy', 'Animation': 'Entertainment',
  };
  for (const url of topicCategories) {
    const tail = decodeURIComponent(url.split('/').pop());
    for (const [key, label] of Object.entries(DOMAIN_MAP)) {
      if (tail.toLowerCase().includes(key.toLowerCase())) return label;
    }
  }
  // Fallback: use cleaned tail of first topic
  const tail = decodeURIComponent(topicCategories[0].split('/').pop()).replace(/_/g, ' ');
  return tail || null;
}

function detectPlatform(link) {
  if (!link) return null;
  const l = link.toLowerCase();
  if (l.includes('youtube.com') || l.includes('youtu.be')) return 'YT';
  if (l.includes('instagram.com')) return 'Instagram';
  if (l.includes('linkedin.com')) return 'LinkedIn';
  return null;
}

// ── main ─────────────────────────────────────────────────────────────────────

async function main() {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) {
    console.warn('⚠  YOUTUBE_API_KEY not set — YouTube creators will be skipped.\n   Set it and re-run to enrich YouTube profiles.');
  }

  const { rows: influencers } = await db.query(
    `SELECT id, name, platform, platform_link, followers, category, domain, region, avg_views FROM influencers ORDER BY name`
  );

  if (!influencers.length) {
    console.log('No influencers found in the database.');
    process.exit(0);
  }

  console.log(`Found ${influencers.length} influencer(s).\n`);
  const manualList = [];

  for (const inf of influencers) {
    // Determine platform from link if blank
    const platform = inf.platform || detectPlatform(inf.platform_link);
    const isYT = platform === 'YT';

    if (!isYT || !apiKey) {
      manualList.push({ name: inf.name, platform: platform || 'unknown', link: inf.platform_link });
      continue;
    }

    const parsed = parseYouTubeUrl(inf.platform_link);
    if (!parsed) {
      console.log(`  ✗ ${inf.name} — could not parse YouTube URL: ${inf.platform_link}`);
      manualList.push({ name: inf.name, platform: 'YT', link: inf.platform_link });
      continue;
    }

    try {
      const base = 'https://www.googleapis.com/youtube/v3/channels';
      let ytUrl;
      const parts = 'part=statistics,snippet,topicDetails';
      if (parsed.type === 'handle')   ytUrl = `${base}?${parts}&forHandle=${encodeURIComponent(parsed.value)}&key=${apiKey}`;
      else if (parsed.type === 'id')  ytUrl = `${base}?${parts}&id=${encodeURIComponent(parsed.value)}&key=${apiKey}`;
      else                            ytUrl = `${base}?${parts}&forUsername=${encodeURIComponent(parsed.value)}&key=${apiKey}`;

      const res = await fetch(ytUrl);
      if (!res.ok) { console.log(`  ✗ ${inf.name} — YouTube API ${res.status}`); continue; }
      const data = await res.json();

      if (!data.items?.length) {
        console.log(`  ✗ ${inf.name} — channel not found (link: ${inf.platform_link})`);
        manualList.push({ name: inf.name, platform: 'YT', link: inf.platform_link });
        continue;
      }

      const item = data.items[0];
      const stats   = item.statistics   || {};
      const snippet = item.snippet       || {};
      const topics  = item.topicDetails  || {};

      const subscribers = parseInt(stats.subscriberCount || 0);
      const totalViews  = parseInt(stats.viewCount || 0);
      const videoCount  = parseInt(stats.videoCount || 1);
      const avgViews    = videoCount > 0 ? Math.round(totalViews / videoCount) : 0;
      const tier        = categoryTier(subscribers);
      const country     = snippet.country ? (COUNTRY_MAP[snippet.country] || snippet.country) : null;
      const domain      = domainFromTopics(topics.topicCategories);

      // Build update: only set fields that are currently blank
      const updates = {};
      if (!inf.platform)   updates.platform  = 'YT';
      if (!inf.followers)  updates.followers  = subscribers;
      if (!inf.avg_views)  updates.avg_views  = avgViews;
      if (!inf.category)   updates.category   = tier;
      if (!inf.domain && domain)   updates.domain  = domain;
      if (!inf.region && country)  updates.region  = country;

      if (Object.keys(updates).length === 0) {
        console.log(`  ○ ${inf.name} — already filled, skipped`);
        continue;
      }

      const keys   = Object.keys(updates);
      const values = Object.values(updates);
      const setClauses = keys.map((k, i) => `${k}=$${i + 1}`).join(', ');
      await db.query(
        `UPDATE influencers SET ${setClauses} WHERE id=$${keys.length + 1}`,
        [...values, inf.id]
      );

      console.log(`  ✓ ${inf.name} — ${tier}, ${subscribers.toLocaleString()} subs, ${avgViews.toLocaleString()} avg views, ${domain || '—'}, ${country || '—'}`);

      // small delay to avoid hitting YouTube quota rate limit
      await new Promise(r => setTimeout(r, 300));

    } catch (err) {
      console.log(`  ✗ ${inf.name} — error: ${err.message}`);
    }
  }

  if (manualList.length) {
    console.log('\n── Needs manual editing (non-YouTube or no API key) ──');
    for (const m of manualList) {
      console.log(`  • ${m.name}  [${m.platform}]  ${m.link || '(no link)'}`);
    }
    console.log('\nEdit these via the Influencers page → click the row → Edit.');
  }

  console.log('\nDone.');
  process.exit(0);
}

main().catch(err => { console.error(err); process.exit(1); });
