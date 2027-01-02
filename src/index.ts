import { fileKey, manage, serve } from './files';
import { forward } from './forward';
import { parseSites, type Site } from './sites';
import { canWait, Waiting } from './waiting';

export { Waiting };

export interface Env {
  /** Secret part of the address of this Worker. */
  KEY: string;
  /** Webhook addresses from the settings of Foldship, separated by white space. */
  SITES: string;
  /** Seconds without a change before a notification is passed on. Nothing waits without it. */
  WAIT_SECONDS?: string;
  WAITING?: DurableObjectNamespace;
  /** Bucket for the files of Foldship. */
  FILES?: R2Bucket;
  /** Address of the bucket, if it has a domain of its own. */
  FILES_URL?: string;
}

const MIN_KEY_LENGTH = 16;
const MAX_BODY_BYTES = 1024 * 1024;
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

async function runCron(site: Site): Promise<void> {
  try {
    const { ok, status } = await fetch(site.cron, {
      headers: { 'User-Agent': 'foldship-edge' },
      redirect: 'manual',
      signal: AbortSignal.timeout(CRON_TIMEOUT_MS),
    });
    if (!ok) console.error(`${site.name}: wp-cron.php returned HTTP ${status}`);
  } catch (error) {
    // WordPress finishes its tasks even when nobody waits for the answer.
    if ((error as Error).name !== 'TimeoutError') {
      console.error(`${site.name}: wp-cron.php failed, ${error}`);
    }
  }
}

function decode(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return '';
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const { origin, pathname } = new URL(request.url);
    const file = fileKey(decode(pathname.slice(1)));
    if (file) return serve(request, env.FILES, file);

    const [, secret, folder, ...name] = pathname.split('/');
    const key = env.KEY ?? '';
    if (key.length < MIN_KEY_LENGTH || !(await isSame(secret, key))) {
      return new Response('Not found', { status: 404 });
    }
    if (folder === 'files') {
      const publicUrl = env.FILES_URL?.replace(/\/+$/, '') || `${origin}/files`;
      return manage(request, env.FILES, decode(name.join('/')), publicUrl);
    }
    if (folder !== undefined) return new Response('Not found', { status: 404 });
    if (request.method !== 'POST') {
      return new Response('Method not allowed', {
        status: 405,
        headers: { Allow: 'POST' },
      });
    }
    const body = await request.arrayBuffer();
    if (body.byteLength > MAX_BODY_BYTES) {
      return new Response('Payload too large', { status: 413 });
    }
    const signature = request.headers.get('X-Notion-Signature');
    const wait = Number(env.WAIT_SECONDS) || 0;
    const text = new TextDecoder().decode(body);
    if (wait > 0 && env.WAITING && canWait(text)) {
      const headers = new Headers({ 'X-Wait': String(wait) });
      if (signature) headers.set('X-Notion-Signature', signature);
      const waiting = env.WAITING.get(env.WAITING.idFromName('all'));
      return waiting.fetch('https://waiting/', {
        method: 'POST',
        headers,
        body: text,
      });
    }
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
