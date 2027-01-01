import { parseSites, type Site } from './sites';

export interface Env {
  /** Secret part of the address of this Worker. */
  KEY: string;
  /** Webhook addresses from the settings of Foldship, separated by white space. */
  SITES: string;
}

const MIN_KEY_LENGTH = 16;
const MAX_BODY_BYTES = 1024 * 1024;
const WEBHOOK_TIMEOUT_MS = 10_000;
const CRON_TIMEOUT_MS = 30_000;

/** Compares in constant time, so that the key cannot be guessed piece by piece. */
async function isSame(a: string, b: string): Promise<boolean> {
  const hash = (text: string) =>
    crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  const [left, right] = (await Promise.all([hash(a), hash(b)])).map(
    buffer => new Uint8Array(buffer)
  );
  return left.reduce((diff, byte, i) => diff | (byte ^ right[i]), 0) === 0;
}

/**
 * Passes a notification on as it is. The site checks the signature, because it has the key for it.
 *
 * @returns Whether the site has answered. A refusal is an answer, sending it again would not help.
 */
async function forward(
  site: Site,
  body: ArrayBuffer,
  signature: string | null
): Promise<boolean> {
  const headers = new Headers({
    'Content-Type': 'application/json',
    'User-Agent': 'foldship-edge',
  });
  if (signature) headers.set('X-Notion-Signature', signature);
  try {
    const { ok, status } = await fetch(site.webhook, {
      method: 'POST',
      headers,
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
    });
    if (!ok) console.error(`${site.name}: webhook answered with ${status}`);
    return status < 500 && status !== 429;
  } catch (error) {
    console.error(`${site.name}: webhook failed, ${error}`);
    return false;
  }
}

async function runCron(site: Site): Promise<void> {
  try {
    const { ok, status } = await fetch(site.cron, {
      headers: { 'User-Agent': 'foldship-edge' },
      redirect: 'manual',
      signal: AbortSignal.timeout(CRON_TIMEOUT_MS),
    });
    if (!ok) console.error(`${site.name}: wp-cron.php answered with ${status}`);
  } catch (error) {
    // WordPress finishes its tasks even when nobody waits for the answer.
    if ((error as Error).name !== 'TimeoutError') {
      console.error(`${site.name}: wp-cron.php failed, ${error}`);
    }
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const path = new URL(request.url).pathname.slice(1);
    const key = env.KEY ?? '';
    if (key.length < MIN_KEY_LENGTH || !(await isSame(path, key))) {
      return new Response('Not found', { status: 404 });
    }
    if (request.method !== 'POST') {
      return new Response('Method not allowed', {
        status: 405,
        headers: { Allow: 'POST' },
      });
    }
    const body = await request.arrayBuffer();
    if (body.byteLength > MAX_BODY_BYTES) {
      return new Response('Too large', { status: 413 });
    }
    const signature = request.headers.get('X-Notion-Signature');
    const answered = await Promise.all(
      parseSites(env.SITES).map(site => forward(site, body, signature))
    );
    // Notion sends a notification again after an error. Foldship does not mind getting one twice.
    const failed = answered.filter(ok => !ok).length;
    return Response.json(
      { sites: answered.length, failed },
      { status: failed ? 502 : 200 }
    );
  },

  async scheduled(_controller, env): Promise<void> {
    await Promise.all(parseSites(env.SITES).map(runCron));
  },
} satisfies ExportedHandler<Env>;
