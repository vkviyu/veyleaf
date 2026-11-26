// Actual network smoke test. Never writes to the application's personal database.
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import https from 'node:https';
import assert from 'node:assert/strict';

const dataDir = await mkdtemp(path.join(tmpdir(), 'veyleaf-smoke-'));
let child;
let agent;
async function start() {
  child = spawn(path.resolve('dist/veyleaf-service'), ['--data-dir', dataDir, '--parent-pipe'], {
    stdio: 'pipe',
  });
  child.stderr.pipe(process.stderr);
  const bootstrap = await new Promise((resolve, reject) => {
    const lines = createInterface({ input: child.stdout });
    const timer = setTimeout(() => reject(new Error('startup timeout')), 15000);
    lines.once('line', (line) => {
      clearTimeout(timer);
      lines.close();
      resolve(JSON.parse(line));
    });
    child.once('error', reject);
  });
  agent = new https.Agent({ ca: bootstrap.ca });
  return function request(endpoint, method = 'GET', body, authenticated = true) {
    return new Promise((resolve, reject) => {
      const req = https.request(
        new URL(endpoint, bootstrap.url),
        {
          agent,
          method,
          headers: {
            ...(authenticated ? { Authorization: `Bearer ${bootstrap.token}` } : {}),
            'Content-Type': 'application/json',
          },
        },
        (res) => {
          const chunks = [];
          res.on('data', (b) => {
            chunks.push(b);
          });
          res.on('error', reject);
          res.on('end', () => {
            try {
              // Larger multi-source responses can split Chinese UTF-8 bytes
              // across chunks. Decode only after joining the complete payload.
              resolve({
                status: res.statusCode,
                data: JSON.parse(Buffer.concat(chunks).toString('utf8')),
              });
            } catch (error) {
              reject(error);
            }
          });
        },
      );
      req.setTimeout(45000, () => req.destroy(new Error('request timeout')));
      req.on('error', reject);
      req.end(body ? JSON.stringify(body) : undefined);
    });
  };
}
async function stop() {
  agent?.destroy();
  if (!child || child.exitCode !== null) return;
  const exited = new Promise((resolve) => child.once('exit', resolve));
  child.stdin.end();
  await exited;
}
try {
  let request = await start();
  assert.equal((await request('/api/snapshot', 'GET', undefined, false)).status, 401);
  const refreshed = await request('/api/refresh', 'POST');
  assert.equal(refreshed.status, 200);
  const { articles, sources } = refreshed.data;
  console.log(
    JSON.stringify(
      {
        sources: sources.map((s) => ({ name: s.name, count: s.articleCount, error: s.error })),
        sample: articles.slice(0, 3).map((a) => ({
          title: a.title,
          publishedAt: a.publishedAt,
          contentKind: a.contentKind,
          characters: a.characterCount,
        })),
      },
      null,
      2,
    ),
  );
  assert.ok(articles.length > 0, 'no real articles fetched');
  // The newest item may legitimately be a short, imageless summary. Keep the
  // image/persistence probe on the existing photo-rich weekly source, while
  // reporting the outcome of every catalog source above.
  const sample = articles.find((a) => a.sourceId === 'tw93');
  assert.ok(sample, 'photo-rich weekly source unavailable for the image probe');
  const article = (await request(`/api/articles/${sample.id}`)).data;
  assert.ok(article.html.length > 100);
  assert.ok(article.images.length > 0, 'real article has no usable image');
  const imagePath = `/api/articles/${article.id}/images/${article.images[0].id}`;
  assert.equal((await request(`${imagePath}?cache_only=true`)).status, 404);
  const fetchedImage = await request(imagePath);
  assert.equal(fetchedImage.status, 200, JSON.stringify(fetchedImage.data));
  console.log(
    JSON.stringify({
      image: {
        mime: fetchedImage.data.mime,
        width: fetchedImage.data.width,
        height: fetchedImage.data.height,
        bytes: Buffer.from(fetchedImage.data.data, 'base64').length,
      },
    }),
  );
  assert.equal(
    (
      await request(`/api/articles/${article.id}/reading`, 'PATCH', {
        saved: true,
        note: 'Veyleaf smoke — 临时验证笔记',
        progress: 0.42,
        positionRevision: article.revision,
        opened: true,
        anchor: { blockId: 'title', textOffset: 3, offset: 2, quote: article.title.slice(0, 80) },
      })
    ).status,
    200,
  );
  await stop();
  request = await start(); // Reopen without refreshing: cached content needs no internet.
  const reopened = (await request(`/api/articles/${article.id}`)).data;
  assert.equal(reopened.html, article.html);
  assert.equal(reopened.state.saved, true);
  assert.equal(reopened.state.progress, 0.42);
  assert.equal(reopened.state.anchor.blockId, 'title');
  assert.deepEqual((await request(`${imagePath}?cache_only=true`)).data, fetchedImage.data);
  assert.equal(reopened.state.note, 'Veyleaf smoke — 临时验证笔记');
  assert.equal((await request('/api/articles?q=临时验证')).data.length, 1);
  console.log(
    'PASS: real feeds and image → HTTPS → SQLite → restart without refresh → cached body/image, note, bookmark, reading anchor and Chinese search.',
  );
} finally {
  await stop();
  await rm(dataDir, { recursive: true, force: true });
}
