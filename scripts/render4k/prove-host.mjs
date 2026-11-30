#!/usr/bin/env node
/**
 * Prove the Cycles host path against a loopback serve.mjs.
 *
 *   # 480×270 integration (RENDER_TEST_MODE):
 *   RENDER_TEST_MODE=1 … node scripts/render4k/prove-host.mjs out/meharry street
 *
 *   # Competitive resolution bring-up (RENDER_LOCAL_PROOF) — still not product G4:
 *   RENDER_LOCAL_PROOF=1 RENDER_DEVICE=CPU RENDER_SAMPLES=32 …
 *     node scripts/render4k/prove-host.mjs out/meharry street
 *
 * Expects scene.glb + render-job.json in the job directory (from export-job.cjs).
 * Does not set production VITE_RENDER_SERVICE_URL and must not be claimed as Gate G4.
 */
import { spawn } from 'node:child_process';
import { readFileSync, existsSync, mkdirSync, writeFileSync, openSync, readSync, closeSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const jobDir = resolve(process.argv[2] ?? '');
const camera = process.argv[3] ?? 'street';
if (!jobDir || !existsSync(join(jobDir, 'render-job.json')) || !existsSync(join(jobDir, 'scene.glb'))) {
  console.error('usage: prove-host.mjs <jobDir> [camera]\n  jobDir must contain render-job.json and scene.glb');
  process.exit(2);
}

const test = process.env.RENDER_TEST_MODE === '1';
const localProof = process.env.RENDER_LOCAL_PROOF === '1';
if (!test && !localProof) {
  console.error('Set RENDER_TEST_MODE=1 or RENDER_LOCAL_PROOF=1 (loopback-only).');
  process.exit(2);
}
const port = Number(process.env.RENDER_PORT ?? 8787);
const base = `http://127.0.0.1:${port}`;
const token = localProof ? 'local-proof' : 'local-test';
const expectedScale = test ? 0.125 : 1;
const expectedW = Math.round(3840 * expectedScale);
const expectedH = Math.round(2160 * expectedScale);
const dataDir = resolve(process.env.RENDER_DATA_DIR ?? join(jobDir, 'render-service-proof'));
mkdirSync(dataDir, { recursive: true });

const env = {
  ...process.env,
  RENDER_HOST: '127.0.0.1',
  RENDER_PORT: String(port),
  RENDER_DATA_DIR: dataDir,
  RENDER_APP_ORIGINS: process.env.RENDER_APP_ORIGINS ?? 'http://127.0.0.1:5199',
  SUPABASE_URL: process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321',
  SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY ?? 'local-proof-anon',
  BLENDER_BIN: process.env.BLENDER_BIN ?? 'blender',
  BLENDER_VERSION: process.env.BLENDER_VERSION,
  RENDER_DEVICE: process.env.RENDER_DEVICE ?? (localProof ? 'CPU' : 'CPU'),
  RENDER_DRIVER_VERSION: process.env.RENDER_DRIVER_VERSION ?? 'local-test',
  RENDER_SAMPLES: process.env.RENDER_SAMPLES ?? (test ? '4' : '32'),
  RENDER_THREADS: process.env.RENDER_THREADS ?? '4',
  RENDER_TIMEOUT_SECONDS: process.env.RENDER_TIMEOUT_SECONDS ?? (localProof ? '3600' : '600'),
};
if (!env.BLENDER_VERSION) {
  console.error('Set BLENDER_VERSION to the installed Blender patch (e.g. 4.5.9).');
  process.exit(2);
}

function pngSize(path) {
  const header = Buffer.alloc(24);
  const fd = openSync(path, 'r');
  try {
    if (readSync(fd, header) !== 24) throw new Error('PNG incomplete');
  } finally {
    closeSync(fd);
  }
  if (header.subarray(0, 8).toString('binary') !== '\x89PNG\r\n\x1a\n') throw new Error('Not a PNG');
  return { width: header.readUInt32BE(16), height: header.readUInt32BE(20) };
}

async function waitHealth(ms = 60_000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    try {
      const res = await fetch(`${base}/health`);
      if (res.ok) return res.json();
    } catch { /* retry */ }
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('Worker /health did not become ready.');
}

const child = spawn(process.execPath, [join(here, 'serve.mjs')], {
  env, stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
for (const channel of [child.stdout, child.stderr]) {
  channel.on('data', buf => { log = (log + buf.toString('utf8')).slice(-32_768); process.stderr.write(buf); });
}

const stop = () => {
  child.kill('SIGTERM');
};
process.once('SIGINT', () => { stop(); process.exit(130); });
process.once('SIGTERM', stop);

try {
  const health = await waitHealth();
  if (!health.ok || health.product_g4 !== false) {
    throw new Error(`Unexpected /health payload: ${JSON.stringify(health)}`);
  }
  console.log(JSON.stringify({ event: 'health', ...health }));

  const job = JSON.parse(readFileSync(join(jobDir, 'render-job.json'), 'utf8'));
  const glb = readFileSync(join(jobDir, 'scene.glb'));
  const cameras = job.cameras.map(c => c.id);
  if (!cameras.includes(camera)) {
    throw new Error(`Camera ${camera} is not in the job (${cameras.join(', ')})`);
  }

  const form = new FormData();
  form.set('manifest', JSON.stringify(job));
  form.set('cameras', JSON.stringify([camera]));
  form.set('scene', new File([glb], 'scene.glb', { type: 'model/gltf-binary' }));

  const queued = await fetch(`${base}/v1/jobs`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const body = await queued.json();
  if (!queued.ok) throw new Error(body.error ?? `POST /v1/jobs failed (${queued.status})`);
  console.log(JSON.stringify({ event: 'queued', id: body.id, status: body.status, reused: body.reused }));

  let status = body;
  const deadline = Date.now() + Number(env.RENDER_TIMEOUT_SECONDS) * 1000;
  while (status.status === 'queued' || status.status === 'running') {
    if (Date.now() > deadline) throw new Error('Timed out waiting for the render job.');
    await new Promise(r => setTimeout(r, 2000));
    const poll = await fetch(`${base}/v1/jobs/${status.id}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    status = await poll.json();
    if (!poll.ok) throw new Error(status.error ?? `GET job failed (${poll.status})`);
    console.log(JSON.stringify({ event: 'poll', status: status.status, render_seconds: status.render_seconds }));
  }
  if (status.status !== 'completed') {
    throw new Error(status.error ?? `Job ended as ${status.status}`);
  }

  const outDir = resolve(process.env.PROVE_OUT ?? join(jobDir, 'host-proof'));
  mkdirSync(outDir, { recursive: true });
  for (const file of status.files) {
    const res = await fetch(`${base}/v1/jobs/${status.id}/files/${file}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error(`Download ${file} failed (${res.status})`);
    const buf = Buffer.from(await res.arrayBuffer());
    writeFileSync(join(outDir, file), buf);
  }

  const pngPath = join(outDir, `${camera}.png`);
  const size = pngSize(pngPath);
  if (size.width !== expectedW || size.height !== expectedH) {
    throw new Error(`Expected ${expectedW}×${expectedH}, got ${size.width}×${size.height}`);
  }
  const report = JSON.parse(readFileSync(join(outDir, 'render-report.json'), 'utf8'));
  const proof = {
    event: 'host_path_proven',
    mode: health.mode,
    product_g4: false,
    note: localProof
      ? 'Competitive-resolution still via loopback serve.mjs. Gate G4 remains blocked until a hosted HTTPS worker is set as VITE_RENDER_SERVICE_URL.'
      : 'Test-mode (scaled) still via loopback serve.mjs. Not product G4.',
    camera,
    width: size.width,
    height: size.height,
    scheme_sha256: job.scheme_sha256,
    appearance_sha256: job.appearance.sha256,
    glb_sha256: job.glb.sha256,
    report_revision: report.site?.revision,
    render_seconds: status.render_seconds,
    out: outDir,
  };
  writeFileSync(join(outDir, 'host-proof.json'), `${JSON.stringify(proof, null, 2)}\n`);
  console.log(JSON.stringify(proof));
  stop();
  await new Promise(r => child.once('exit', r));
  process.exit(0);
} catch (error) {
  console.error(error.message);
  if (log) console.error('--- worker log ---\n' + log.slice(-4000));
  stop();
  process.exit(1);
}
