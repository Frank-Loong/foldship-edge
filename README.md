# foldship-edge

English | [简体中文](README-zh_CN.md)

A small Cloudflare Worker for [Foldship](https://github.com/Frank-Loong/Foldship), the WordPress plugin that publishes Notion content. Foldship works without it. It helps in two cases:

- **Several sites use the same Notion integration.** The Worker receives each change notification once and passes it on to all of them.
- **Syncs start late on a quiet site.** WordPress only runs scheduled tasks when someone visits. The Worker calls `wp-cron.php` of every site every five minutes.

It stores nothing and needs no Notion key. Each site still checks the signature of a notification and reads the content from Notion itself. The free plan of Cloudflare is enough for up to 50 sites.

## Set up

1. In every WordPress site, open **Foldship → Sync**, turn on **Receive change notifications from Notion**, and copy the address. It has to start with `https://`.
2. Deploy the Worker:

   [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Frank-Loong/foldship-edge)

   It asks for two values:

   | Name    | Value                                                                                                 |
   | ------- | ----------------------------------------------------------------------------------------------------- |
   | `KEY`   | The secret part of the Worker address: at least 16 letters and digits, such as `openssl rand -hex 24` |
   | `SITES` | The addresses from step 1, separated by spaces                                                        |

3. In the settings of your Notion integration, create a webhook subscription with the address `https://foldship-edge.<your subdomain>.workers.dev/<KEY>`.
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

## Good to know

- If a site is down, the Worker answers Notion with an error, and Notion sends the notification again for about a day. A site that gets one twice reads the page once more, which does no harm.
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
