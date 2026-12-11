// Stage: a Playwright page plus the on-screen helpers a screencast needs
// (captions, a visible cursor, a title card, slow typing, readable pauses).
const OVERLAY_INIT = () => {
  const KEY = '__jgd_caption';
  const build = () => {
    if (document.getElementById('__jgd_overlay') || !document.body) return;
    const root = document.createElement('div');
    root.id = '__jgd_overlay';
    root.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;font-family:Inter,Helvetica,Arial,sans-serif';
    root.innerHTML = `
      <div id="__jgd_cap" style="position:absolute;left:50%;bottom:28px;transform:translateX(-50%);min-width:760px;max-width:1500px;background:rgba(24,20,12,.92);color:#fff;border-left:8px solid #d4a017;border-radius:10px;padding:14px 28px;box-shadow:0 6px 24px rgba(0,0,0,.35);display:none">
        <div id="__jgd_cap_title" style="font-size:15px;letter-spacing:.08em;text-transform:uppercase;color:#e8c25a;font-weight:700"></div>
        <div id="__jgd_cap_step" style="font-size:26px;font-weight:600;margin-top:4px;line-height:1.25"></div>
      </div>
      <div id="__jgd_card" style="position:absolute;inset:0;background:#18140c;color:#fff;display:none;flex-direction:column;align-items:center;justify-content:center;text-align:center">
        <div id="__jgd_card_kicker" style="font-size:22px;letter-spacing:.2em;text-transform:uppercase;color:#e8c25a"></div>
        <div id="__jgd_card_title" style="font-size:64px;font-weight:700;margin:22px 60px 0;max-width:1500px"></div>
        <div id="__jgd_card_sub" style="font-size:28px;color:#cfc7b4;margin-top:22px;max-width:1300px"></div>
      </div>
      <div id="__jgd_cursor" style="position:absolute;left:-50px;top:-50px;width:26px;height:26px;border-radius:50%;background:rgba(212,160,23,.55);border:3px solid #d4a017;transform:translate(-50%,-50%);transition:transform .08s"></div>`;
    document.body.appendChild(root);
    window.addEventListener('mousemove', (e) => {
      const c = document.getElementById('__jgd_cursor');
      if (c) { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; }
    }, true);
    window.addEventListener('mousedown', () => { const c = document.getElementById('__jgd_cursor'); if (c) c.style.transform = 'translate(-50%,-50%) scale(.6)'; }, true);
    window.addEventListener('mouseup', () => { const c = document.getElementById('__jgd_cursor'); if (c) c.style.transform = 'translate(-50%,-50%)'; }, true);
    window.__jgdRender();
  };
  window.__jgdRender = () => {
    const cap = document.getElementById('__jgd_cap');
    if (!cap) return;
    let s = null;
    try { s = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { s = null; }
    cap.style.display = s ? 'block' : 'none';
    if (s) {
      document.getElementById('__jgd_cap_title').textContent = s.title;
      document.getElementById('__jgd_cap_step').textContent = s.step;
    }
  };
  // The cursor position survives page loads poorly; it simply reappears on the next mouse move.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();
  // The SPA may replace body children; re-attach if needed.
  setInterval(() => { build(); window.__jgdRender && window.__jgdRender(); }, 400);
};

import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
export class Stage {
  constructor(page, { pace = 1, narrate = null } = {}) {
    this.page = page;
    this.pace = pace;
    // narrate: { voice, dir, t0 }. Each caption is spoken; the hold waits for the speech to finish.
    this.narrate = narrate;
    this.speech = [];
    this.title = '';
    this.mouse = { x: 960, y: 540 };
  }
  static async attach(context, opts) {
    await context.addInitScript(OVERLAY_INIT);
    if (opts?.narrate) opts.narrate.t0 = Date.now();
    const page = await context.newPage();
    return new Stage(page, opts);
  }
  /** Make the speech file for a sentence, note when it starts in the video, return its length in ms. */
  prepare(text) {
    const n = this.narrate;
    if (!n) return null;
    mkdirSync(n.dir, { recursive: true });
    const file = join(n.dir, `${String(this.speech.length + 1).padStart(3, '0')}.aiff`);
    const r = spawnSync('say', ['-v', n.voice, '-r', String(n.rate), '-o', file, text.replace(/\s+/g, ' ')]);
    if (r.status !== 0) throw new Error(`say failed for: ${text}`);
    const p = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
    return { file, ms: Math.round(parseFloat(p.stdout) * 1000), text };
  }
  /** Call right after the caption is on screen: the sentence starts now. Returns its length in ms. */
  mark(item) {
    if (!item) return 0;
    this.speech.push({ file: item.file, at: Math.max(0, Date.now() - this.narrate.t0 - 250), ms: item.ms, text: item.text });
    return item.ms;
  }
  /** Wait so a viewer can read; ms is scaled by --pace. */
  async hold(ms = 1500) { await this.page.waitForTimeout(ms * this.pace); }
  /** Set the caption: the use case name (fixed per clip) and the current step sentence. */
  async say(step, { hold = 1800 } = {}) {
    const wait = hold * this.pace;
    const item = this.prepare(step);
    await this.page.evaluate(([title, step]) => {
      sessionStorage.setItem('__jgd_caption', JSON.stringify({ title, step }));
      window.__jgdRender && window.__jgdRender();
    }, [this.title, step]);
    const ms = this.mark(item);
    await this.page.waitForTimeout(Math.max(wait, ms ? ms + 600 : 0));
  }
  /** Full-screen title card shown for a few seconds (page must already be loaded). */
  async card(kicker, title, sub = '', ms = 3500) {
    const item = this.prepare(`${title}. ${sub}`);
    await this.page.evaluate(([k, t, s]) => {
      const el = document.getElementById('__jgd_card');
      document.getElementById('__jgd_card_kicker').textContent = k;
      document.getElementById('__jgd_card_title').textContent = t;
      document.getElementById('__jgd_card_sub').textContent = s;
      el.style.display = 'flex';
    }, [kicker, title, sub]);
    const spoken = this.mark(item);
    await this.page.waitForTimeout(Math.max(ms * this.pace, spoken ? spoken + 600 : 0));
    await this.page.evaluate(() => { document.getElementById('__jgd_card').style.display = 'none'; });
  }
  async goto(path) {
    await this.page.goto(path);
    await this.page.waitForLoadState('networkidle').catch(() => {});
    await this.hold(900);
  }
  async moveTo(locator) {
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    if (!box) return;
    const x = box.x + Math.min(box.width / 2, 120);
    const y = box.y + box.height / 2;
    await this.page.mouse.move(x, y, { steps: 28 });
    this.mouse = { x, y };
    await this.hold(350);
  }
  async click(locator, { after = 900 } = {}) {
    await this.moveTo(locator);
    await locator.click();
    await this.hold(after);
  }
  async fill(locator, text, { after = 500 } = {}) {
    await this.moveTo(locator);
    await locator.click();
    await locator.fill('');
    await locator.pressSequentially(text, { delay: 55 });
    await this.hold(after);
  }
  /** Date inputs take a whole YYYY-MM-DD value; typing key by key does not work. */
  async fillDate(locator, iso, { after = 600 } = {}) {
    await this.moveTo(locator);
    await locator.fill(iso);
    await this.hold(after);
  }
  async select(locator, option, { after = 700 } = {}) {
    await this.moveTo(locator);
    await locator.selectOption(option);
    await this.hold(after);
  }
  async check(locator, { after = 600 } = {}) {
    await this.moveTo(locator);
    await locator.check();
    await this.hold(after);
  }
  /** Mouse hover then scroll the page slowly so a long screen can be read. */
  async scroll(px = 500, ms = 1200) {
    await this.page.mouse.wheel(0, px);
    await this.hold(ms);
  }
}
