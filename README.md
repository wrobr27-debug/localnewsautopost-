# Local News Bilaspur — YouTube to WordPress Automation Studio

Automated 6-stage regional Hindi journalism pipeline for `localnews.developerbilaspur.in`:
1. Select fresh Bilaspur & Chhattisgarh YouTube news videos (skipping already-published IDs and generic daily roundups).
2. Extract captions or transcribe audio in parallel.
3. Rank and pick concrete single-event local stories.
4. Draft pure Devanagari Hindi broadsheet articles (`.lnb-lede`, bold `मुख्य बिंदु`, `.lnb-stats`, `<h2>`, `.lnb-context`, `.lnb-reader`, pure-Hindi `स्रोत:`, and Rank Math SEO metadata).
5. Build `1200×675` branded featured banners from clean Wikimedia Commons photography.
6. Arrange by priority and auto-publish to WordPress with Rank Math SEO sync and max-2 categories.

---

## GitHub Actions Setup (2-Hour Auto-Publish)

### 1. Push to GitHub
```bash
git init
git add .
git commit -m "Initial commit: Bilaspur News Autopilot"
git branch -M main
git remote add origin https://github.com/<YOUR_USERNAME>/<YOUR_REPO>.git
git push -u origin main
```

### 2. Add Repository Secrets
Open **GitHub Repo → Settings → Secrets and variables → Actions → New repository secret** and add:

| Secret Name | Required | Value |
|---|---|---|
| `GEMINI_API_KEY` | Yes | Your Gemini API key |
| `WP_SITE_URL` | Yes | `https://localnews.developerbilaspur.in` |
| `WP_USERNAME` | Yes | Your WordPress username |
| `WP_APP_PASSWORD` | Yes | Your WordPress Application Password or login password |
| `YOUTUBE_API_KEY` | Optional | YouTube Data API v3 key (uses public feed fallback if omitted) |
| `NVIDIA_API_KEY` | Optional | Only if selecting `nvidia-minimax-m3.1-flash` |

### 3. Enable Write Permission & Trigger Actions
1. Go to **Settings → Actions → General → Workflow permissions**, select **Read and write permissions**, and save (needed so the workflow commits `data/published-videos.json` to prevent duplicate posts).
2. Open the **Actions** tab → **Bilaspur News YouTube to WordPress Autopilot** → click **Run workflow** (start with `mode: dry-run` or `wp_status: draft` for your first test, then switch to `publish`).
3. Once enabled, the workflow automatically runs every 2 hours (`0 */2 * * *`).

---

## Local Commands
- **Start Web Studio**: `npm run dev`
- **Run Headless Autopilot (Dry Run)**: `AUTOPILOT_MODE=dry-run MAX_VIDEOS=2 npm run autopilot`
- **Run Headless Autopilot (Publish)**: `npm run autopilot`
- **Production Build**: `npm run build`
