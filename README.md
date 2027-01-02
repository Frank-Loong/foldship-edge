# foldship-edge

English | [简体中文](README-zh_CN.md)

A small Cloudflare Worker for [Foldship](https://github.com/Frank-Loong/Foldship), the WordPress plugin that publishes Notion content. Foldship works without it. It helps in four cases:

- **Several sites use the same Notion connection.** The Worker receives each change notification once and passes it on to all of them.
- **Syncs start late on a quiet site.** WordPress only runs scheduled tasks when someone visits. The Worker calls `wp-cron.php` of every site every five minutes.
- **You edit a page many times in a row.** The Worker can wait until a page has been quiet for a minute, and then tell your sites once.
- **Images take up space on your server.** The Worker can keep them in Cloudflare R2 and deliver them from there.

The last two are off until you turn them on. The Worker needs no Notion key. Each site still checks the signature of a notification and reads the content from Notion itself. The free plan of Cloudflare is enough for up to 50 sites.

## Set up

1. In every WordPress site, open **Foldship → Sync**, turn on **Receive change notifications from Notion**, and copy the address. It has to start with `https://`.
2. Deploy the Worker:

   [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Frank-Loong/foldship-edge)

   It asks for two values:

   | Name    | Value                                                                                                 |
   | ------- | ----------------------------------------------------------------------------------------------------- |
   | `KEY`   | The secret part of the Worker address: at least 16 letters and digits, such as `openssl rand -hex 24` |
   | `SITES` | The addresses from step 1, separated by spaces                                                        |

3. In Notion, open **Developer connections → your connection → Webhooks** and create a webhook subscription with the address `https://foldship-edge.<your subdomain>.workers.dev/<KEY>`.
4. Notion sends a verification token, which appears in Foldship on every site. Paste it back into Notion.

To add a site later, add its address to `SITES`, create a new subscription in Notion, and delete the old one. Before that, click **Receive a new one** in Foldship on the sites that already have a token.

<details>
<summary>Deploy from the command line</summary>

```bash
git clone https://github.com/Frank-Loong/foldship-edge && cd foldship-edge && npm install
```

```bash
npx wrangler secret put KEY
```

```bash
npx wrangler secret put SITES
```

```bash
npm run deploy
```

</details>

## Wait until an edit is finished

Set `WAIT_SECONDS` to a number of seconds such as `60` in `wrangler.jsonc`, and deploy again. Every change starts the wait again, but never for more than five times as long, so a page that is edited all day is still updated. If a site is down, the Worker keeps the notification and tries again for about a day.

## Keep images and files in R2

R2 has to be enabled in your Cloudflare account. Create a bucket:

```bash
npx wrangler r2 bucket create foldship-files
```

Remove the slashes in front of `r2_buckets` in `wrangler.jsonc`, deploy again, and enter this address in Foldship 2.12 or later, under **Content → Store new files in Cloudflare R2**:

```text
https://foldship-edge.<your subdomain>.workers.dev/<KEY>/files
```

From then on, new files go to the bucket. They still appear in the media library, and deleting them there deletes them in R2. WordPress makes no smaller sizes of these images, so turn on **Reduce the size of new images** as well. Existing files stay where they are.

Files get the address `https://foldship-edge.<your subdomain>.workers.dev/files/…`. If you connect a domain to the Worker and enter that one in Foldship, they use it instead. If the bucket has its own domain, add `"FILES_URL": "https://img.example.com"` to `vars`. Decide this early: posts keep the addresses they were saved with.

## Good to know

- If a site is down and `WAIT_SECONDS` is off, the Worker answers Notion with an error, and Notion sends the notification again for about a day. A site that gets one twice reads the page once more, which does no harm.
- If a site refuses a notification, Foldship shows the reason under **Sync**. The Worker logs it too: `npx wrangler tail`.
- Leave **Allow only these IPs** empty in Foldship, because notifications now come from Cloudflare.
- A firewall in front of a site has to let requests to `/wp-json/foldship/` and `/wp-cron.php` through.
- For another interval, change `crons` in `wrangler.jsonc`.

## Development

```bash
npm run check
```

This checks formatting and types, runs the tests, and builds the Worker. For `npm run dev`, copy `.dev.vars.example` to `.dev.vars` and fill it in.

## License

[GPL-3.0-or-later](LICENSE)
