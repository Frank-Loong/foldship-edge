import type { Site } from './sites';

const WEBHOOK_TIMEOUT_MS = 10_000;

/**
 * Passes a notification on as it is. The site checks the signature, because it has the key for it.
 *
 * @returns Whether the site has answered. A refusal is an answer, sending it again would not help.
 */
export async function forward(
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
