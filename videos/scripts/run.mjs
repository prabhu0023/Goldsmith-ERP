#!/usr/bin/env node
// Records one clip per scenario file in scenarios/<role>/, converts each to MP4 and joins them.
//   node run.mjs --role staff [--base-url http://127.0.0.1:3022] [--only 07] [--pace 1] [--headed]
// Output: ../<role>/<scenario-id>.mp4 and ../<role>/<role>-full.mp4
import { chromium } from 'playwright';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Stage } from './lib/stage.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const role = opt('role', 'staff');
const baseURL = opt('base-url', process.env.JGD_BASE_URL ?? 'http://127.0.0.1:3000');
const only = opt('only', '');
const pace = Number(opt('pace', '1'));
const headed = args.includes('--headed');
const narrate = args.includes('--narrate');
const voice = opt('voice', 'Rishi');
const rate = Number(opt('rate', '165'));
const sfx = narrate ? '-narrated' : '';

const roles = JSON.parse(readFileSync(join(here, 'roles.json'), 'utf8'));
const cfg = roles[role];
if (!cfg) throw new Error(`Unknown role "${role}". Known: ${Object.keys(roles).join(', ')} (see roles.json)`);
const user = { name: cfg.name, phone: cfg.phone, password: process.env[cfg.passwordEnv] ?? cfg.defaultPassword };

const outDir = resolve(here, '..', role);
const rawDir = join(here, '.raw', role);
mkdirSync(outDir, { recursive: true });
if (!only) rmSync(rawDir, { recursive: true, force: true });
mkdirSync(rawDir, { recursive: true });

const ff = (a) => {
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...a], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${a.join(' ')}`);
};

const dir = join(here, 'scenarios', role);
const files = readdirSync(dir).filter((f) => f.endsWith('.mjs')).sort().filter((f) => !only || f.includes(only));
if (!files.length) throw new Error(`No scenarios in ${dir}${only ? ` matching "${only}"` : ''}`);

const browser = await chromium.launch({ channel: 'chrome', headless: !headed });
const VIEW = { width: 1920, height: 1080 };

// Sign in once, without recording, and keep the session cookie for the clips that do not show sign-in.
const authCtx = await browser.newContext({ viewport: VIEW, baseURL });
const authPage = await authCtx.newPage();
await authPage.goto('/');
await authPage.getByLabel('Phone number').fill(user.phone);
await authPage.getByLabel('Password').fill(user.password);
await authPage.getByRole('button', { name: 'Sign in' }).click();
await authPage.getByRole('heading', { name: 'Sign in' }).waitFor({ state: 'hidden', timeout: 15000 });
const storageState = await authCtx.storageState();
await authCtx.close();

const made = [];
for (const file of files) {
  const scenario = (await import(pathToFileURL(join(dir, file)).href)).default;
  const id = file.replace(/\.mjs$/, '');
  console.log(`\n== ${id}: ${scenario.title}`);
  const ctx = await browser.newContext({
    viewport: VIEW,
    baseURL,
    storageState: scenario.freshLogin ? undefined : storageState,
    recordVideo: { dir: rawDir, size: VIEW },
  });
  const stage = await Stage.attach(ctx, { pace, narrate: narrate ? { voice, rate, dir: join(rawDir, `${id}-audio`) } : null });
  stage.title = scenario.title;
  const video = stage.page.video();
  let failed = null;
  try {
    await scenario.run(stage, { user, role });
  } catch (e) {
    failed = e;
    await stage.page.screenshot({ path: join(rawDir, `${id}-FAILED.png`) }).catch(() => {});
  }
  await ctx.close();
  const webm = await video.path();
  if (failed) {
    console.error(`FAILED ${id}: ${failed.message.split('\n')[0]} (screenshot in ${rawDir})`);
    process.exitCode = 1;
    continue;
  }
  const mp4 = join(outDir, `${id}${sfx}.mp4`);
  const venc = ['-r', '25', '-vf', 'scale=1920:1080', '-c:v', 'libx264', '-crf', '20', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];
  if (narrate && stage.speech.length) {
    // Each sentence starts when its caption appears; the clip ends a moment after the last one stops.
    const ins = stage.speech.flatMap((x) => ['-i', x.file]);
    const delays = stage.speech.map((x, i) => `[${i + 1}:a]adelay=${x.at}|${x.at}[a${i}]`).join(';');
    const mix = stage.speech.map((_, i) => `[a${i}]`).join('') + `amix=inputs=${stage.speech.length}:normalize=0,aresample=44100[aout]`;
    ff(['-i', webm, ...ins, '-filter_complex', `${delays};${mix}`, '-map', '0:v', '-map', '[aout]', ...venc, '-c:a', 'aac', '-b:a', '128k', mp4]);
  } else {
    ff(['-i', webm, '-an', ...venc, mp4]);
  }
  made.push(mp4);
  console.log(`   -> ${mp4}`);
}
await browser.close();

if (!only && made.length === files.length) {
  const list = join(rawDir, 'concat.txt');
  writeFileSync(list, made.map((f) => `file '${f}'`).join('\n'));
  ff(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', join(outDir, `${role}-full${sfx}.mp4`)]);
  console.log(`\nCombined: ${join(outDir, `${role}-full${sfx}.mp4`)}`);
} else if (!only) {
  console.error('Some scenarios failed; the combined video was not written.');
}
