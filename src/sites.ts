export interface Site {
  /** For the log. The webhook address itself is secret. */
  name: string;
  webhook: string;
  cron: string;
}

/** "https://example.com/blog/wp-json/foldship/v1/webhook/…", or with "?rest_route=" when permalinks are plain. */
const WEBHOOK =
  /^(https?:\/\/[^?#]*?)(?:(?:\/index\.php)?\/[^/?#]+\/|\/(?:index\.php)?\?rest_route=(?:\/|%2F))foldship(?:\/|%2F)v1(?:\/|%2F)webhook(?:\/|%2F)[A-Za-z0-9]+$/i;

/** Skips what is not a webhook address of Foldship, and says so in the log. */
export function parseSites(list: string | undefined): Site[] {
  const sites = new Map<string, Site>();
  (list ?? '')
    .split(/[\s,]+/)
    .filter(Boolean)
    .forEach((webhook, index) => {
      const home = WEBHOOK.exec(webhook)?.[1];
      if (!home) {
        console.error(
          `SITES: entry ${index + 1} is not a valid Foldship webhook URL`
        );
        return;
      }
      sites.set(webhook, {
        name: home.replace(/^https?:\/\//, ''),
        webhook,
        cron: `${home}/wp-cron.php?doing_wp_cron`,
      });
    });
  return [...sites.values()];
}
