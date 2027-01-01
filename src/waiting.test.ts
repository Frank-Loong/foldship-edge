import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import worker, { Waiting, type Env } from './index';

const KEY = 'k'.repeat(24);
const ONE = 'https://one.test/wp-json/foldship/v1/webhook/abc';
const TWO = 'https://two.test/wp-json/foldship/v1/webhook/def';

let down: string[] = [];
const site = vi.fn(
  async (url: string, _init: RequestInit) =>
    new Response('{}', { status: down.includes(url) ? 503 : 200 })
);
const received = () =>
  site.mock.calls.map(([url, { body }]) => [
    url === ONE ? 1 : 2,
    JSON.parse(new TextDecoder().decode(body as ArrayBuffer)).n,
  ]);

function setup() {
  const data = new Map<string, unknown>();
  let alarm: number | undefined;
  const storage = {
    get: async (key: string) => data.get(key),
    put: async (key: string, value: unknown) => void data.set(key, value),
    delete: async (key: string) => data.delete(key),
    list: async () => new Map(data),
    setAlarm: async (time: number) => void (alarm = time),
  };
  const env = { KEY, SITES: `${ONE} ${TWO}`, WAIT_SECONDS: '60' } as Env;
  const waiting = new Waiting({ storage } as never, env);
  env.WAITING = {
    idFromName: () => 'id',
    get: () => ({
      fetch: (url: string, init: RequestInit) =>
        waiting.fetch(new Request(url, init)),
    }),
  } as never;
  const send = (body: object) =>
    worker.fetch(
      new Request(`https://edge.test/${KEY}`, {
        method: 'POST',
        body: JSON.stringify(body),
        headers: { 'X-Notion-Signature': 'sha256=1' },
      }) as never,
      env
    );
  /** Let time pass as the alarms of Cloudflare do. */
  const pass = async (seconds: number) => {
    const end = Date.now() + seconds * 1000;
    while (alarm !== undefined && alarm <= end) {
      vi.setSystemTime(Math.max(alarm, Date.now()));
      alarm = undefined;
      await waiting.alarm();
    }
    vi.setSystemTime(end);
  };
  return { data, send, pass };
}
const edit = (n: number, id = 'page') => ({
  type: 'page.content_updated',
  entity: { id, type: 'page' },
  n,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: 0 });
  vi.stubGlobal('fetch', site);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  down = [];
  site.mockClear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test('only the last of several edits is passed on', async () => {
  const { data, send, pass } = setup();
  expect((await send(edit(1))).status).toBe(202);
  await pass(40);
  await send(edit(2));
  await send(edit(3, 'other'));
  await pass(40);
  expect(received()).toEqual([]);
  await pass(20);
  expect(received()).toEqual([
    [1, 2],
    [2, 2],
    [1, 3],
    [2, 3],
  ]);
  expect(data.size).toBe(0);
});

test('a page that is edited all the time is published, too', async () => {
  const { send, pass } = setup();
  for (let n = 1; n <= 9; n++) {
    await send(edit(n));
    await pass(40);
  }
  expect(received()).toEqual([
    [1, 8],
    [2, 8],
  ]);
});

test('a site that is down gets it later', async () => {
  const { data, send, pass } = setup();
  down = [TWO];
  await send(edit(1));
  await pass(60);
  expect(received()).toEqual([
    [1, 1],
    [2, 1],
  ]);
  site.mockClear();
  down = [];
  await pass(60);
  expect(received()).toEqual([[2, 1]]);
  expect(data.size).toBe(0);
});

test('a site that stays down is given up after about a day', async () => {
  const { data, send, pass } = setup();
  down = [ONE, TWO];
  await send(edit(1));
  await pass(20 * 3600);
  expect(data.size).toBe(1);
  await pass(10 * 3600);
  expect(data.size).toBe(0);
});

test('tokens and buttons do not wait', async () => {
  const { send } = setup();
  await send({ verification_token: 'secret', n: 1 });
  await send({ data: { object: 'page', id: 'page' }, n: 2 });
  expect(received()).toHaveLength(4);
});
