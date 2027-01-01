import { expect, test } from 'vitest';
import worker, { type Env } from './index';

const KEY = 'k'.repeat(24);

/** As much of R2 as the Worker uses. */
function bucket() {
  const files = new Map<string, { body: ArrayBuffer; type: string }>();
  const describe = (key: string) => {
    const file = files.get(key)!;
    return {
      httpEtag: '"tag"',
      size: file.body.byteLength,
      writeHttpMetadata: (headers: Headers) =>
        headers.set('Content-Type', file.type),
    };
  };
  const r2 = {
    put: async (key: string, body: ReadableStream, options: any) => {
      files.set(key, {
        body: await new Response(body).arrayBuffer(),
        type: options.httpMetadata.contentType,
      });
    },
    head: async (key: string) => (files.has(key) ? describe(key) : null),
    get: async (key: string, options: { onlyIf: Headers; range: Headers }) => {
      if (!files.has(key)) return null;
      if (options.onlyIf.get('If-None-Match') === '"tag"') return describe(key);
      const wanted = /bytes=(\d+)-(\d+)/.exec(options.range.get('Range') ?? '');
      const offset = Number(wanted?.[1] ?? 0);
      const end = wanted ? Number(wanted[2]) + 1 : undefined;
      const body = files.get(key)!.body.slice(offset, end);
      const range = { offset, length: body.byteLength };
      return { ...describe(key), range, body };
    },
    delete: async (key: string) => void files.delete(key),
  };
  return { files, r2: r2 as unknown as R2Bucket };
}

const ask = (settings: Partial<Env>, url: string, init?: RequestInit) =>
  worker.fetch(
    new Request(url, init) as never,
    { KEY, SITES: '', ...settings } as Env
  );
const put = (settings: Partial<Env>, name: string, type = 'image/png') =>
  ask(settings, `https://edge.test/${KEY}/files/${encodeURIComponent(name)}`, {
    method: 'PUT',
    body: '0123456789',
    headers: { 'Content-Type': type },
  });

test('a file gets an address, and stays until it is deleted', async () => {
  const { files, r2 } = bucket();
  const env = { FILES: r2 };
  const { url } = await (await put(env, '照片 1.png')).json<{ url: string }>();
  expect(url).toMatch(
    /^https:\/\/edge\.test\/files\/[0-9a-f-]{36}\/%E7%85%A7%E7%89%87%201\.png$/
  );
  const file = await ask(env, url);
  expect(await file.text()).toBe('0123456789');
  expect(file.headers.get('Content-Type')).toBe('image/png');
  expect(file.headers.get('Content-Security-Policy')).toBeNull();
  const part = await ask(env, url, { headers: { Range: 'bytes=2-4' } });
  expect([part.status, await part.text()]).toEqual([206, '234']);
  expect(part.headers.get('Content-Range')).toBe('bytes 2-4/10');
  const known = await ask(env, url, { headers: { 'If-None-Match': '"tag"' } });
  expect(known.status).toBe(304);
  const head = await ask(env, url, { method: 'HEAD' });
  expect(head.headers.get('Content-Length')).toBe('10');

  // The public address does not let anybody change something.
  expect((await ask(env, url, { method: 'DELETE' })).status).toBe(405);
  const path = url.slice('https://edge.test/files/'.length);
  await ask(env, `https://edge.test/${KEY}/files/${path}`, {
    method: 'DELETE',
  });
  expect(files.size).toBe(0);
  expect((await ask(env, url)).status).toBe(404);
});

test('images with code cannot run it', async () => {
  const env = { FILES: bucket().r2 };
  const stored = await put(env, 'a.svg', 'image/svg+xml');
  const file = await ask(env, (await stored.json<{ url: string }>()).url);
  expect(file.headers.get('Content-Security-Policy')).toContain('sandbox');
});

test('the bucket can have its own domain', async () => {
  const env = { FILES: bucket().r2, FILES_URL: 'https://img.test/' };
  const { url } = await (await put(env, 'a.png')).json<{ url: string }>();
  expect(url).toMatch(/^https:\/\/img\.test\/[0-9a-f-]{36}\/a\.png$/);
});

test('without a bucket, or without the key, nothing is stored', async () => {
  expect((await put({}, 'a.png')).status).toBe(501);
  const env = { FILES: bucket().r2, KEY: 'x'.repeat(24) };
  expect((await put(env, 'a.png')).status).toBe(404);
  const empty = `https://edge.test/${KEY}/files/`;
  expect(
    (await ask({ FILES: env.FILES }, empty, { method: 'PUT', body: 'x' }))
      .status
  ).toBe(400);
});
