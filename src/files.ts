/** Files of Foldship in an R2 bucket. */

const PUBLIC = /^files\/([0-9a-f-]{36}\/[^/]+)$/;

const json = (status: number, answer: object) =>
  Response.json(answer, { status });

/** "PUT <KEY>/files/photo.png" stores a file, "DELETE <KEY>/files/<id>/photo.png" removes it. */
export async function manage(
  request: Request,
  bucket: R2Bucket | undefined,
  name: string,
  publicUrl: string
): Promise<Response> {
  if (!bucket) {
    return json(501, { error: 'R2 bucket binding (FILES) is not configured' });
  }
  if (request.method === 'DELETE') {
    await bucket.delete(name);
    return json(200, {});
  }
  if (request.method !== 'PUT' || !request.body || /^$|\//.test(name)) {
    return json(400, {
      error: 'Expected a PUT request with a file body and filename',
    });
  }
  // A new folder for every file, so that nothing is ever replaced and browsers can keep it.
  const key = `${crypto.randomUUID()}/${name}`;
  await bucket.put(key, request.body, {
    httpMetadata: {
      contentType:
        request.headers.get('Content-Type') ?? 'application/octet-stream',
      cacheControl: 'public, max-age=31536000, immutable',
    },
  });
  const path = key.split('/').map(encodeURIComponent).join('/');
  return json(200, { url: `${publicUrl}/${path}` });
}

/** Key of the file behind a public address, if it is one. */
export const fileKey = (path: string) => PUBLIC.exec(path)?.[1];

export async function serve(
  request: Request,
  bucket: R2Bucket | undefined,
  key: string
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', {
      status: 405,
      headers: { Allow: 'GET, HEAD' },
    });
  }
  const file =
    request.method === 'HEAD'
      ? await bucket?.head(key)
      : await bucket?.get(key, {
          onlyIf: request.headers,
          range: request.headers,
        });
  if (!file) return new Response('Not found', { status: 404 });

  const headers = new Headers({
    ETag: file.httpEtag,
    'Accept-Ranges': 'bytes',
    'Access-Control-Allow-Origin': '*',
    'X-Content-Type-Options': 'nosniff',
  });
  file.writeHttpMetadata(headers);
  if (/html|xml/.test(headers.get('Content-Type') ?? '')) {
    // An SVG image that is opened by itself must not run scripts.
    headers.set(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'unsafe-inline'; sandbox"
    );
  }
  if (request.method === 'HEAD') {
    headers.set('Content-Length', String(file.size));
    return new Response(null, { headers });
  }
  if (!('body' in file)) return new Response(null, { status: 304, headers });

  const range = request.headers.has('Range') ? file.range : undefined;
  if (range && 'offset' in range) {
    const start = range.offset ?? 0;
    const end = start + (range.length ?? file.size - start) - 1;
    headers.set('Content-Range', `bytes ${start}-${end}/${file.size}`);
    return new Response((file as R2ObjectBody).body, { status: 206, headers });
  }
  return new Response((file as R2ObjectBody).body, { headers });
}
