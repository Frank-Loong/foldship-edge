import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import worker, { type Env } from './index';
import { parseSites } from './sites';

const KEY = 'k'.repeat(24);
const ONE = 'https://one.test/wp-json/foldship/v1/webhook/abc';
const TWO = 'https://two.test/blog/wp-json/foldship/v1/webhook/def';
const env: Env = { KEY, SITES: `${ONE}\n${TWO}` };

const answers: Record<string, () => Response> = {};
const site = vi.fn(async (url: string, _init: RequestInit) =>
  (answers[url] ?? (() => new Response('{}')))()
);

const send = (path = KEY, init: RequestInit = {}, settings = env) =>
  worker.fetch(
    new Request(`https://edge.test/${path}`, {
      method: 'POST',
      body: '{"type":"page.created"}',
      headers: { 'X-Notion-Signature': 'sha256=1234' },
      ...init,
    }) as never,
    settings
  );

beforeEach(() => {
  vi.stubGlobal('fetch', site);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  Object.keys(answers).forEach(url => delete answers[url]);
  site.mockClear();
  vi.restoreAllMocks();
});

test('every site gets the notification unchanged, with its signature', async () => {
  const response = await send();
  expect(response.status).toBe(200);
  expect(site.mock.calls.map(([url]) => url)).toEqual([ONE, TWO]);
  const { body, headers } = site.mock.calls[0][1];
  expect(new TextDecoder().decode(body as ArrayBuffer)).toBe(
    '{"type":"page.created"}'
  );
  expect(new Headers(headers).get('X-Notion-Signature')).toBe('sha256=1234');
});

test('nobody gets in without the key', async () => {
  expect((await send('wrong')).status).toBe(404);
  expect((await send('')).status).toBe(404);
  expect((await send('', {}, { ...env, KEY: '' })).status).toBe(404);
  expect((await send('short', {}, { ...env, KEY: 'short' })).status).toBe(404);
  expect((await send(KEY, { method: 'GET', body: null })).status).toBe(405);
  expect(site).not.toHaveBeenCalled();
});

test('Notion tries again when a site is down', async () => {
  answers[ONE] = () => new Response('', { status: 503 });
  const response = await send();
  expect(response.status).toBe(502);
  expect(await response.json()).toEqual({ sites: 2, failed: 1 });
  answers[ONE] = () => {
    throw new TypeError('offline');
  };
  expect((await send()).status).toBe(502);
  expect(site).toHaveBeenCalledWith(TWO, expect.anything());
});

test('but not when a site refuses', async () => {
  answers[ONE] = () => new Response('', { status: 403 });
  expect((await send()).status).toBe(200);
});

test('the log does not contain webhook addresses', async () => {
  answers[ONE] = () => new Response('', { status: 403 });
  await send(KEY, {}, { ...env, SITES: `${ONE} https://x.test/hook/secret` });
  const log = vi.mocked(console.error).mock.calls.flat().join('\n');
  expect(log).toContain('one.test');
  expect(log).not.toMatch(/abc|secret/);
});

test('the schedule starts the tasks of every site', async () => {
  answers['https://one.test/wp-cron.php?doing_wp_cron'] = () => {
    throw new TypeError('offline');
  };
  await worker.scheduled({} as never, env);
  expect(site.mock.calls.map(([url]) => url)).toEqual([
    'https://one.test/wp-cron.php?doing_wp_cron',
    'https://two.test/blog/wp-cron.php?doing_wp_cron',
  ]);
});

test('addresses in every form WordPress has', () => {
  const home = (address: string) => parseSites(address)[0]?.cron;
  const cron = 'https://a.test/wp-cron.php?doing_wp_cron';
  expect(home('https://a.test/wp-json/foldship/v1/webhook/x1')).toBe(cron);
  expect(home('https://a.test/index.php/api/foldship/v1/webhook/x1')).toBe(
    cron
  );
  expect(home('https://a.test/?rest_route=/foldship/v1/webhook/x1')).toBe(cron);
  expect(
    home('https://a.test/index.php?rest_route=/foldship/v1/webhook/x1')
  ).toBe(cron);
  expect(home('https://a.test/wp-json/other/v1/webhook/x1')).toBeUndefined();
  expect(parseSites(`${ONE}, ${ONE}`)).toHaveLength(1);
  expect(parseSites(undefined)).toEqual([]);
});
