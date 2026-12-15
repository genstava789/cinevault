import { describe, expect, it, vi } from 'vitest';
import app from '../worker/index';
import { signJwt } from '../worker/lib/crypto';
import {
  buildS3ImageProxyUrl,
  buildS3ObjectUrl,
  buildS3VideoStreamUrl,
  DEFAULT_S3_CHUNK_SIZE_BYTES,
  DEFAULT_S3_UPLOAD_CUTOFF_BYTES,
  extractS3ImageInfoFromUrl,
  extractS3InfoFromStreamUrl,
  isValidS3BucketName,
  parseByteSize,
  parseListBucketsXml,
  parseListObjectsXml,
  parseRcloneS3Config,
  S3_SETTINGS_KEYS,
  sanitizeS3Key,
  sanitizeS3Prefix,
} from '../worker/lib/s3';
import type { Env } from '../worker/types';

const SAMPLE_RCLONE_INI = `[hf]
type = s3
provider = Ceph
access_key_id = HFAKExampleAccessKey123456
endpoint = https://demo.s3.hf.co
secret_access_key = deadbeef0123456789abcdef0123456789abcdef0123456789abcdef01234567
region = us-east-1
force_path_style = true
list_version = 2
upload_cutoff = 2Gi
chunk_size = 2Gi`;

describe('S3 Helper Validation & Parsing', () => {
  it('parses rclone S3 INI blocks accurately and rejects invalid configs', () => {
    const parsed = parseRcloneS3Config(SAMPLE_RCLONE_INI);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.parsed).toMatchObject({
        sectionName: 'hf',
        provider: 'Ceph',
        endpoint: 'https://demo.s3.hf.co',
        region: 'us-east-1',
        access_key_id: 'HFAKExampleAccessKey123456',
        force_path_style: true,
        list_version: 2,
        upload_cutoff: '2Gi',
        chunk_size: '2Gi',
      });
    }

    expect(parseRcloneS3Config('[drive]\ntype = drive\n').ok).toBe(false);
    expect(parseRcloneS3Config('[s3]\ntype = s3\nendpoint = ftp://bad.example.com\n').ok).toBe(
      false
    );
  });

  it('parses byte size labels and validates bucket/prefix/key safely', () => {
    expect(parseByteSize('2Gi', DEFAULT_S3_UPLOAD_CUTOFF_BYTES)).toBe(2 * 1024 * 1024 * 1024);
    expect(parseByteSize('256Mi', DEFAULT_S3_CHUNK_SIZE_BYTES)).toBe(256 * 1024 * 1024);
    expect(parseByteSize('1Mi', DEFAULT_S3_CHUNK_SIZE_BYTES)).toBe(5 * 1024 * 1024); // clamped min 5 MiB

    expect(isValidS3BucketName('cloud')).toBe(true);
    expect(isValidS3BucketName('my.bucket-01')).toBe(true);
    expect(isValidS3BucketName('../etc')).toBe(false);
    expect(isValidS3BucketName('a/b')).toBe(false);

    expect(sanitizeS3Prefix('movies/2026')).toBe('movies/2026/');
    expect(sanitizeS3Prefix('')).toBe('');
    expect(sanitizeS3Prefix('../secret')).toBeNull();

    expect(sanitizeS3Key('/movies/Film (2025).mkv')).toBe('movies/Film (2025).mkv');
    expect(sanitizeS3Key('movies/../../etc/passwd')).toBeNull();
  });

  it('builds path-style/virtual-hosted URLs and roundtrips /api/s3/stream URLs', () => {
    expect(
      buildS3ObjectUrl(
        { endpoint: 'https://demo.s3.hf.co', forcePathStyle: true },
        'cloud',
        'movies/Film (2026) [1080p].mkv'
      )
    ).toBe('https://demo.s3.hf.co/cloud/movies/Film%20%282026%29%20%5B1080p%5D.mkv');

    expect(
      buildS3ObjectUrl(
        { endpoint: 'https://s3.us-east-1.amazonaws.com', forcePathStyle: false },
        'my-bucket',
        'clip.mp4'
      )
    ).toBe('https://my-bucket.s3.us-east-1.amazonaws.com/clip.mp4');

    const streamUrl = buildS3VideoStreamUrl(
      { publicUrl: '' },
      'https://cinevault.example.com',
      'cloud',
      'anime/JoJo S06E10 [1080p].mkv'
    );
    expect(streamUrl).toBe(
      'https://cinevault.example.com/api/s3/stream/cloud/anime/JoJo%20S06E10%20%5B1080p%5D.mkv'
    );

    expect(extractS3InfoFromStreamUrl(streamUrl)).toEqual({
      bucket: 'cloud',
      key: 'anime/JoJo S06E10 [1080p].mkv',
      fileName: 'JoJo S06E10 [1080p].mkv',
      extension: 'mkv',
    });

    // Rejects non-mp4/mkv and traversal
    expect(
      extractS3InfoFromStreamUrl('https://cinevault.example.com/api/s3/stream/cloud/secret.pdf')
    ).toBeNull();
    expect(
      extractS3InfoFromStreamUrl(
        'https://cinevault.example.com/api/s3/stream/cloud/%2e%2e/movie.mp4'
      )
    ).toBeNull();

    const imageProxyUrl = buildS3ImageProxyUrl(
      { publicUrl: '' },
      'https://cinevault.example.com',
      'cloud',
      'backdrops/2026/12/hero-01.webp'
    );
    expect(imageProxyUrl).toBe(
      'https://cinevault.example.com/api/s3/image/cloud/backdrops/2026/12/hero-01.webp'
    );
    expect(extractS3ImageInfoFromUrl(imageProxyUrl)).toEqual({
      bucket: 'cloud',
      key: 'backdrops/2026/12/hero-01.webp',
      fileName: 'hero-01.webp',
      extension: 'webp',
    });
    expect(
      extractS3ImageInfoFromUrl('https://cinevault.example.com/api/s3/image/cloud/movie.mp4')
    ).toBeNull();
    expect(
      extractS3ImageInfoFromUrl(
        'https://cinevault.example.com/api/s3/image/cloud/%2e%2e/secret.jpg'
      )
    ).toBeNull();
  });

  it('parses Ceph/S3 ListBuckets and ListObjectsV2 XML including CommonPrefixes and entities', () => {
    const bucketsXml = `<?xml version="1.0" encoding="UTF-8"?>
      <ListAllMyBucketsResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
        <Buckets>
          <Bucket><CreationDate>2026-11-03T10:43:58.000Z</CreationDate><Name>cloud</Name></Bucket>
        </Buckets>
      </ListAllMyBucketsResult>`;
    expect(parseListBucketsXml(bucketsXml)).toEqual([
      { name: 'cloud', creationDate: '2026-11-03T10:43:58.000Z' },
    ]);

    const objectsXml = `<?xml version="1.0" encoding="UTF-8"?>
      <ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
        <Name>cloud</Name>
        <Prefix>movies/</Prefix>
        <IsTruncated>true</IsTruncated>
        <NextContinuationToken>tok_123</NextContinuationToken>
        <CommonPrefixes><Prefix>movies/2026/</Prefix></CommonPrefixes>
        <Contents>
          <Key>movies/Tom &amp; Jerry.2026.mp4</Key>
          <Size>1532777283</Size>
          <LastModified>2026-12-03T03:59:21.106Z</LastModified>
          <ETag>"abc123"</ETag>
        </Contents>
      </ListBucketResult>`;
    const parsed = parseListObjectsXml(objectsXml);
    expect(parsed.prefixes).toEqual(['movies/2026/']);
    expect(parsed.isTruncated).toBe(true);
    expect(parsed.nextContinuationToken).toBe('tok_123');
    expect(parsed.objects).toEqual([
      {
        key: 'movies/Tom & Jerry.2026.mp4',
        sizeBytes: 1532777283,
        lastModified: '2026-12-03T03:59:21.106Z',
        etag: 'abc123',
      },
    ]);
  });
});

describe('Worker S3 Admin & Stream API Integration', () => {
  const baseEnv: Env = {
    ADMIN_USERNAME: 'admin',
    ADMIN_PASSWORD: 'demo-admin-password',
    JWT_SECRET: 'demo-jwt-secret-32-characters-minimum',
  };

  function createMockDb() {
    const store = new Map<string, string>();
    const db = {
      prepare(sql: string) {
        let bound: unknown[] = [];
        return {
          bind(...args: unknown[]) {
            bound = args;
            return this;
          },
          async first<T>() {
            if (sql.includes('SELECT value FROM settings')) {
              const val = store.get(String(bound[0] ?? ''));
              return (val !== undefined ? { value: val } : null) as T | null;
            }
            return null;
          },
          async run() {
            if (sql.includes('INSERT INTO settings')) {
              store.set(String(bound[0] ?? ''), String(bound[1] ?? ''));
            } else if (sql.includes('DELETE FROM settings')) {
              store.delete(String(bound[0] ?? ''));
            }
            return { success: true };
          },
        };
      },
      async batch(stmts: { run: () => Promise<unknown> }[]) {
        return Promise.all(stmts.map((s) => s.run()));
      },
    } as unknown as D1Database;
    return { db, store };
  }

  it('requires admin auth on S3 endpoints and blocks SSRF endpoints & unsafe stream extensions', async () => {
    expect((await app.request('/api/admin/s3/status', {}, baseEnv)).status).toBe(401);
    expect((await app.request('/api/admin/s3/files', {}, baseEnv)).status).toBe(401);
    expect(
      (await app.request('/api/admin/vps/import/s3', { method: 'POST' }, baseEnv)).status
    ).toBe(401);

    // Rejects non-mp4/mkv stream extensions and non-image extensions immediately
    expect((await app.request('/api/s3/stream/cloud/notes.txt', {}, baseEnv)).status).toBe(400);
    expect((await app.request('/api/s3/image/cloud/video.mp4', {}, baseEnv)).status).toBe(400);

    const { db } = createMockDb();
    const env: Env = { ...baseEnv, DB: db };
    const { token } = await signJwt('admin', baseEnv.JWT_SECRET!, 3600, {
      role: 'admin',
      username: 'admin',
    });

    // Unconfigured S3 status returns clean response
    const statusRes = await app.request(
      '/api/admin/s3/status',
      { headers: { Authorization: `Bearer ${token}` } },
      env
    );
    expect(statusRes.status).toBe(200);
    expect(await statusRes.json()).toMatchObject({ configured: false, reachable: false });

    // Blocks SSRF endpoint in PUT /api/admin/s3/config
    const ssrfRes = await app.request(
      '/api/admin/s3/config',
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          endpoint: 'http://127.0.0.1:9000',
          access_key_id: 'AKIA123456',
          secret_access_key: 'secret123456',
        }),
      },
      env
    );
    expect(ssrfRes.status).toBe(403);

    // Rejects encode outputDestination='s3' when S3 is not configured
    const encodeNoS3 = await app.request(
      '/api/admin/vps/process/encode',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          source: { type: 'vps', relPath: 'library/test.mp4' },
          outputDestination: 's3',
          optimizeStream: true,
        }),
      },
      env
    );
    expect(encodeNoS3.status).toBe(503);
    expect(await encodeNoS3.json()).toMatchObject({ code: 'S3_NOT_CONFIGURED' });
  });

  it('saves rclone S3 config into D1, auto-detects bucket, never leaks secret, and lists videos', async () => {
    const { db, store } = createMockDb();
    const env: Env = { ...baseEnv, DB: db };
    const { token } = await signJwt('admin', baseEnv.JWT_SECRET!, 3600, {
      role: 'admin',
      username: 'admin',
    });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const urlStr =
        typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (urlStr === 'https://demo.s3.hf.co/') {
        return new Response(
          `<?xml version="1.0" encoding="UTF-8"?><ListAllMyBucketsResult><Buckets><Bucket><Name>cloud</Name><CreationDate>2026-11-03T10:43:58.000Z</CreationDate></Bucket></Buckets></ListAllMyBucketsResult>`,
          { status: 200, headers: { 'Content-Type': 'application/xml' } }
        );
      }
      if (urlStr.startsWith('https://demo.s3.hf.co/cloud?')) {
        return new Response(
          `<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><Name>cloud</Name><IsTruncated>false</IsTruncated><CommonPrefixes><Prefix>movies/</Prefix></CommonPrefixes><Contents><Key>Oldboy.2003.mp4</Key><Size>2051411500</Size><LastModified>2026-12-01T14:15:15Z</LastModified><ETag>"e1"</ETag></Contents><Contents><Key>ignore.srt</Key><Size>12000</Size></Contents></ListBucketResult>`,
          { status: 200, headers: { 'Content-Type': 'application/xml' } }
        );
      }
      return new Response('Not Found', { status: 404 });
    });

    try {
      const saveRes = await app.request(
        'https://cinevault.example.com/api/admin/s3/config',
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ rclone_config: SAMPLE_RCLONE_INI }),
        },
        env
      );
      expect(saveRes.status).toBe(200);
      const saveText = await saveRes.text();
      expect(saveText).not.toContain('deadbeef0123456789');
      const saveJson = JSON.parse(saveText) as {
        ok: boolean;
        reachable: boolean;
        bucket: string;
        buckets: { name: string }[];
      };
      expect(saveJson).toMatchObject({
        ok: true,
        reachable: true,
        bucket: 'cloud',
        buckets: [{ name: 'cloud' }],
      });
      expect(store.has(S3_SETTINGS_KEYS.CONFIG)).toBe(true);

      // Browse files -> filters out .srt, returns folders + mp4 with Worker streamUrl
      const browseRes = await app.request(
        'https://cinevault.example.com/api/admin/s3/files?bucket=cloud',
        { headers: { Authorization: `Bearer ${token}` } },
        env
      );
      expect(browseRes.status).toBe(200);
      const browseJson = (await browseRes.json()) as {
        ok: boolean;
        bucket: string;
        folders: { name: string; prefix: string }[];
        videos: { name: string; extension: string; streamUrl: string }[];
      };
      expect(browseJson.ok).toBe(true);
      expect(browseJson.folders).toEqual([{ name: 'movies', prefix: 'movies/' }]);
      expect(browseJson.videos).toHaveLength(1);
      expect(browseJson.videos[0]).toMatchObject({
        name: 'Oldboy.2003.mp4',
        extension: 'mp4',
        streamUrl: 'https://cinevault.example.com/api/s3/stream/cloud/Oldboy.2003.mp4',
      });

      // Delete config cleans up D1
      const delRes = await app.request(
        '/api/admin/s3/config',
        { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } },
        env
      );
      expect(delRes.status).toBe(200);
      expect(store.has(S3_SETTINGS_KEYS.CONFIG)).toBe(false);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('uploads poster and hero backdrop images to private S3 with SHA-256 signature and serves them via /api/s3/image proxy', async () => {
    const { db, store } = createMockDb();
    store.set(
      S3_SETTINGS_KEYS.CONFIG,
      JSON.stringify({
        provider: 'Ceph',
        endpoint: 'https://demo.s3.hf.co',
        region: 'us-east-1',
        bucket: 'cloud',
        access_key_id: 'HFAKExampleAccessKey123456',
        secret_access_key: 'deadbeef0123456789abcdef0123456789abcdef0123456789abcdef01234567',
        public_url: '',
        force_path_style: true,
        list_version: 2,
        upload_cutoff: '2Gi',
        chunk_size: '2Gi',
        upload_prefix: '',
      })
    );
    const env: Env = { ...baseEnv, DB: db };
    const { token } = await signJwt('admin', baseEnv.JWT_SECRET!, 3600, {
      role: 'admin',
      username: 'admin',
    });

    const uploadedObjects = new Map<string, { bytes: Uint8Array; contentType: string }>();
    const putHeadersSeen: { auth: string | null; sha256: string | null }[] = [];

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const req = input instanceof Request ? input : new Request(String(input));
      if (req.method === 'PUT' && req.url.startsWith('https://demo.s3.hf.co/cloud/')) {
        putHeadersSeen.push({
          auth: req.headers.get('Authorization'),
          sha256: req.headers.get('x-amz-content-sha256'),
        });
        const buf = new Uint8Array(await req.arrayBuffer());
        uploadedObjects.set(req.url, {
          bytes: buf,
          contentType: req.headers.get('Content-Type') || 'image/jpeg',
        });
        return new Response(null, { status: 200, headers: { ETag: '"img-etag-1"' } });
      }
      if (req.method === 'GET' && uploadedObjects.has(req.url)) {
        // Require AWS SigV4 Authorization header just like private Ceph S3
        if (!req.headers.get('Authorization')?.startsWith('AWS4-HMAC-SHA256 ')) {
          return new Response(
            '<Error><Code>AccessDenied</Code><Message>Signature is required</Message></Error>',
            { status: 403 }
          );
        }
        const obj = uploadedObjects.get(req.url)!;
        return new Response(obj.bytes, {
          status: 200,
          headers: { 'Content-Type': obj.contentType, ETag: '"img-etag-1"' },
        });
      }
      return new Response('Not Found', { status: 404 });
    });

    try {
      const heroForm = new FormData();
      heroForm.append(
        'file',
        new File([new Uint8Array([1, 2, 3, 4])], 'hero.webp', { type: 'image/webp' })
      );
      heroForm.append('kind', 'backdrop');

      const uploadRes = await app.request(
        'https://cinevault.example.com/api/upload',
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: heroForm,
        },
        env
      );
      expect(uploadRes.status).toBe(200);
      const uploadJson = (await uploadRes.json()) as { url: string; key: string };
      expect(uploadJson.key).toMatch(/^backdrops\/\d{4}\/\d{2}\/[a-f0-9-]+\.webp$/);
      expect(uploadJson.url).toBe(
        `https://cinevault.example.com/api/s3/image/cloud/${uploadJson.key}`
      );
      expect(putHeadersSeen[0]?.auth).toMatch(/^AWS4-HMAC-SHA256 /);
      expect(putHeadersSeen[0]?.sha256).toMatch(/^[a-f0-9]{64}$/);

      // Public browser request to the returned proxy URL works without AccessDenied
      const imgRes = await app.request(uploadJson.url, {}, env);
      expect(imgRes.status).toBe(200);
      expect(imgRes.headers.get('Content-Type')).toBe('image/webp');
      expect(new Uint8Array(await imgRes.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('falls back to 1-byte Range GET when upstream S3 rejects HEAD on /api/s3/stream', async () => {
    const { db, store } = createMockDb();
    store.set(
      's3_config',
      JSON.stringify({
        provider: 'Ceph',
        endpoint: 'https://demo.s3.hf.co',
        region: 'us-east-1',
        bucket: 'cloud',
        access_key_id: 'HFAKExampleAccessKey123456',
        secret_access_key: 'deadbeef0123456789abcdef0123456789abcdef0123456789abcdef01234567',
        public_url: '',
        force_path_style: true,
        list_version: 2,
        upload_cutoff: '2Gi',
        chunk_size: '2Gi',
        upload_prefix: '',
      })
    );
    const env: Env = { ...baseEnv, DB: db };

    const seenRequests: { method: string; range: string | null }[] = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const req = input instanceof Request ? input : new Request(String(input));
      seenRequests.push({ method: req.method, range: req.headers.get('Range') });
      if (req.method === 'HEAD') {
        return new Response(null, { status: 403 });
      }
      if (req.method === 'GET' && req.headers.get('Range') === 'bytes=0-0') {
        return new Response(new Uint8Array([0x1a]), {
          status: 206,
          headers: {
            'Content-Type': 'video/x-matroska',
            'Content-Range': 'bytes 0-0/1261051867',
            'Content-Length': '1',
            ETag: '"mkv-etag-1"',
          },
        });
      }
      return new Response('Not Found', { status: 404 });
    });

    try {
      const headRes = await app.request(
        'https://cinevault.example.com/api/s3/stream/cloud/The.Rules/S01E01.mkv',
        { method: 'HEAD' },
        env
      );
      expect(headRes.status).toBe(200);
      expect(headRes.headers.get('Content-Type')).toBe('video/x-matroska');
      expect(headRes.headers.get('Content-Length')).toBe('1261051867');
      expect(headRes.headers.get('Accept-Ranges')).toBe('bytes');
      expect(headRes.headers.get('Content-Range')).toBeNull();
      expect(headRes.headers.get('ETag')).toBe('"mkv-etag-1"');
      expect(await headRes.text()).toBe('');
      expect(seenRequests).toEqual([
        { method: 'HEAD', range: null },
        { method: 'GET', range: 'bytes=0-0' },
      ]);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
