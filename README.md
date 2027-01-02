<div align="center">

<img src="https://raw.githubusercontent.com/Frank-Loong/Foldship/main/assets/icon.svg" width="84" height="84" alt="Foldship">

# foldship-edge

**Optional Cloudflare Worker companion for [Foldship](https://github.com/Frank-Loong/Foldship).**

Multi-site Notion webhook fan-out, edit debouncing, reliable 5-minute cron triggers, and Cloudflare R2 media hosting — running on Cloudflare's free tier for up to 50 WordPress sites.

[![Checks](https://img.shields.io/github/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Frank-Loong/foldship-edge/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/Frank-Loong/foldship-edge)](LICENSE)

[One-Click Deploy](#setup) · [Edit Debouncing](#debounce-rapid-edits) · [Cloudflare R2 Media](#store-images-and-files-in-cloudflare-r2) · [Foldship Family](#the-foldship-family) · [简体中文](README-zh_CN.md)

</div>

> [!NOTE]
> The [Foldship](https://github.com/Frank-Loong/Foldship) WordPress plugin works completely on its own with zero external services. Add `foldship-edge` only when you want one of the four upgrades below.

## When to use foldship-edge

- **Multiple WordPress sites share one Notion connection**: Receive each Notion webhook once at the edge and fan it out to every connected site.
- **Delayed scheduled syncs on low-traffic sites**: WordPress's built-in `WP-Cron` only fires when visitors arrive. The Worker pings `wp-cron.php` on every configured site every 5 minutes.
- **Rapid back-to-back edits in Notion** _(optional)_: Wait until a page stays quiet for a minute (e.g., `WAIT_SECONDS = 60`), then notify your sites once instead of firing a sync on every keystroke.
- **Offloading media off your server** _(optional)_: Upload synced Notion images and attachments straight to a **Cloudflare R2** bucket and serve them from the edge.

The last two features stay off until you opt in. The Worker never needs your Notion API token — every WordPress site still verifies Notion's HMAC-SHA256 webhook signature itself and fetches content directly from Notion.

## Setup

1. On each WordPress site, open **Foldship → Sync**, toggle on **Receive change notifications from Notion**, and copy its webhook URL (must use `https://`).
2. Deploy the Worker to your own Cloudflare account:

   [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Frank-Loong/foldship-edge)

   Provide two secrets when prompted:

   | Secret  | Value                                                                                         |
   | ------- | --------------------------------------------------------------------------------------------- |
   | `KEY`   | Random secret path segment (at least 16 alphanumeric characters, e.g. `openssl rand -hex 24`) |
   | `SITES` | Space-separated list of the Foldship webhook URLs from step 1                                 |

3. In Notion, open **Developer connections → your connection → Webhooks** and create a subscription pointing to `https://foldship-edge.<your-subdomain>.workers.dev/<KEY>`.
4. Notion immediately sends a verification token, which Foldship captures and displays on every site. Paste it back into Notion to complete verification.

To add another WordPress site later: append its webhook URL to `SITES`, click **Receive a new one** on existing sites in Foldship, create a new webhook subscription in Notion, and delete the old one.

<details>
<summary>Deploy with Wrangler CLI</summary>

```bash
git clone https://github.com/Frank-Loong/foldship-edge && cd foldship-edge && npm install
npx wrangler secret put KEY
npx wrangler secret put SITES
npm run deploy
```

</details>

## Debounce rapid edits

Set `WAIT_SECONDS` (for example, `60`) in `wrangler.jsonc` and redeploy. Each incoming edit resets the timer up to a maximum cap of `5 × WAIT_SECONDS`, so a page edited continuously throughout the day still syncs regularly. If a WordPress site is temporarily unreachable, the Worker holds the notification and retries for roughly 24 hours.

## Store images and files in Cloudflare R2

Enable R2 in your Cloudflare dashboard and create a bucket:

```bash
npx wrangler r2 bucket create foldship-files
```

Uncomment the `r2_buckets` block in `wrangler.jsonc`, redeploy, and paste this endpoint into Foldship (**2.12 or later**) under **Content → Store new files in Cloudflare R2**:

```text
https://foldship-edge.<your-subdomain>.workers.dev/<KEY>/files
```

From that point on, newly synced uploads are written to R2. They still appear in the WordPress Media Library, and deleting an item there removes it from R2 as well. Because WordPress does not generate resized thumbnails for offloaded images, enable **Reduce the size of new images** in Foldship too. Existing uploads remain where they are.

By default, offloaded files are served at `https://foldship-edge.<your-subdomain>.workers.dev/files/…`. If you attach a custom domain to the Worker and enter that domain in Foldship, files automatically use it instead. If your R2 bucket has its own custom domain, set `"FILES_URL": "https://img.example.com"` under `vars` in `wrangler.jsonc`. Pick your domain early, as published posts keep the URLs saved at import time.

## Operational notes

- When `WAIT_SECONDS` is disabled and a target site is down, the Worker returns an error to Notion so Notion retries delivery for ~24 hours. Other healthy sites may receive the duplicate delivery and simply re-check the page safely.
- Rejected webhooks show their exact reason under **Foldship → Sync** and in live Worker logs (`npx wrangler tail`).
- Leave **Allow only these IPs** blank in Foldship since webhook requests now arrive from Cloudflare's edge IPs.
- Make sure any WAF or security plugin in front of WordPress allows requests to `/wp-json/foldship/` and `/wp-cron.php`.
- To adjust the cron frequency, edit `crons` in `wrangler.jsonc`.

## The Foldship family

| Project                                                               | Best for                                                          | What it does                                                                                                                                    |
| --------------------------------------------------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| [**Foldship**](https://github.com/Frank-Loong/Foldship)               | WordPress sites                                                   | Primary zero-ops WordPress plugin: install one ZIP for Gutenberg/HTML output, WooCommerce, 5 SEO plugins, Polylang/WPML, and MCP AI publishing. |
| [**foldship-engine**](https://github.com/Frank-Loong/foldship-engine) | Hugo, Astro, VitePress, Ghost — or WP servers blocked from Notion | Standalone Go binary with the exact same 10-view renderer. Runs in GitHub Actions, cron, or locally.                                            |
| **foldship-edge** _(this repo)_                                       | Multi-site WordPress setups, quiet sites, or R2 media             | Optional Cloudflare Worker for multi-site webhook fan-out, edit debouncing, 5-minute cron, and Cloudflare R2 media hosting.                     |

## Development

```bash
npm run check
```

Runs Prettier, TypeScript type checks, unit tests, and the Worker build. For local development with `npm run dev`, copy `.dev.vars.example` to `.dev.vars` and fill in your values.

## License

[GPL-3.0-or-later](LICENSE) © Frank-Loong.
