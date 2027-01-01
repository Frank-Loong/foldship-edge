import { forward } from './forward';
import { parseSites } from './sites';
import type { Env } from './index';

interface Notification {
  body: string;
  signature: string | null;
  /** When the first one about this page arrived. */
  since: number;
  due: number;
  tries: number;
  /** Webhooks that still have to get it. Without a list, all of them. */
  sites?: string[];
}

/** A page that is edited all day is still published from time to time. */
const LONGEST_WAIT = 5;
const RETRY_MS = 60_000;
const LONGEST_RETRY_MS = 3_600_000;
/** About a day, like Notion itself. */
const MAX_TRIES = 28;

/**
 * Keeps notifications until a page has not changed for a while, and passes on only the last one.
 * Notion has its answer by then, so sites that are down are tried again from here.
 */
export class Waiting {
  constructor(
    private state: DurableObjectState,
    private env: Env
  ) {}

  async fetch(request: Request): Promise<Response> {
    const body = await request.text();
    const key = `event:${subject(body)}`;
    const now = Date.now();
    const wait = Number(request.headers.get('X-Wait')) * 1000;
    const earlier = await this.state.storage.get<Notification>(key);
    // One that is being tried again has done its waiting.
    const since = earlier && !earlier.tries ? earlier.since : now;
    await this.state.storage.put<Notification>(key, {
      body,
      signature: request.headers.get('X-Notion-Signature'),
      since,
      due: Math.min(now + wait, since + LONGEST_WAIT * wait),
      tries: 0,
    });
    await this.schedule();
    return new Response(null, { status: 202 });
  }

  async alarm(): Promise<void> {
    const now = Date.now();
    for (const [key, event] of await this.all()) {
      if (event.due > now) continue;
      const sites = parseSites(this.env.SITES).filter(
        ({ webhook }) => event.sites?.includes(webhook) ?? true
      );
      const body = new TextEncoder().encode(event.body).buffer as ArrayBuffer;
      const answered = await Promise.all(
        sites.map(site => forward(site, body, event.signature))
      );
      const left = sites.filter((_, i) => !answered[i]);
      // A newer notification about the page may have arrived meanwhile.
      const current = await this.state.storage.get<Notification>(key);
      if (current?.body !== event.body) continue;
      const tries = event.tries + 1;
      if (!left.length || tries > MAX_TRIES) {
        await this.state.storage.delete(key);
        continue;
      }
      await this.state.storage.put<Notification>(key, {
        ...event,
        tries,
        due:
          Date.now() +
          Math.min(LONGEST_RETRY_MS, RETRY_MS * 2 ** Math.min(tries - 1, 10)),
        sites: left.map(({ webhook }) => webhook),
      });
    }
    await this.schedule();
  }

  private all() {
    return this.state.storage.list<Notification>({ prefix: 'event:' });
  }

  private async schedule(): Promise<void> {
    const due = [...(await this.all()).values()].map(event => event.due);
    if (due.length) await this.state.storage.setAlarm(Math.min(...due));
  }
}

/** What a notification is about. Later ones about the same replace it. */
function subject(body: string): string {
  const { type, entity } = JSON.parse(body);
  return `${type}:${entity.id}`;
}

/** Whether a notification may wait. Verification tokens and buttons are for somebody who is waiting for them. */
export function canWait(body: string): boolean {
  try {
    const { type, entity } = JSON.parse(body);
    return typeof type === 'string' && typeof entity?.id === 'string';
  } catch {
    return false;
  }
}
