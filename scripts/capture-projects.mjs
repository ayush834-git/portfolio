import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'public', 'projects');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const CDP_PORT = 9236;

const TARGETS = [
  { slug: 'vaaniledger', url: 'https://vaaniledger.vercel.app' },
  { slug: 'preroll', url: 'https://preroll-zciu.vercel.app' },
  { slug: 'velora', url: 'https://velora-web-pink.vercel.app' },
  { slug: 'agriflow', url: 'https://agriflowv1.vercel.app' },
  { slug: 'anispin', url: 'https://anispin.vercel.app' },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForHttp(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {}
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 1;
    this.pending = new Map();
    this.inflight = 0;
    this.lastNetChange = Date.now();
    this.ready = new Promise((res, rej) => {
      this.ws.addEventListener('open', res);
      this.ws.addEventListener('error', rej);
    });
    this.ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) {
        const { resolve, reject } = this.pending.get(m.id);
        this.pending.delete(m.id);
        m.error ? reject(new Error(m.error.message)) : resolve(m.result);
      } else if (m.method === 'Network.requestWillBeSent') {
        this.inflight += 1;
        this.lastNetChange = Date.now();
      } else if (m.method === 'Network.loadingFinished' || m.method === 'Network.loadingFailed') {
        this.inflight = Math.max(0, this.inflight - 1);
        this.lastNetChange = Date.now();
      }
    });
  }

  send(method, params = {}) {
    const id = this.id++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const r = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails) return null;
    return r.result?.value;
  }

  async waitNetworkIdle(idleMs = 600, maxWaitMs = 18000) {
    const start = Date.now();
    while (Date.now() - start < maxWaitMs) {
      if (this.inflight === 0 && Date.now() - this.lastNetChange >= idleMs) {
        return;
      }
      await sleep(150);
    }
  }

  close() {
    try {
      this.ws.close();
    } catch {}
  }
}

async function run() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const profileDir = path.join(ROOT, '.tmp-capture-profile');
  await fs.mkdir(profileDir, { recursive: true });

  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${profileDir}`,
      '--window-size=1280,800',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--hide-scrollbars',
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  let cdp;
  try {
    await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/version`);
    const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
    const page = targets.find((t) => t.type === 'page') ?? targets[0];
    cdp = new CdpClient(page.webSocketDebuggerUrl);
    await cdp.ready;

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1.5,
      mobile: false,
    });

    const onlyArg = process.argv.find((a) => a.startsWith('--only='));
    const onlySet = onlyArg
      ? new Set(
          onlyArg
            .slice('--only='.length)
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        )
      : null;

    for (const target of TARGETS) {
      if (onlySet && !onlySet.has(target.slug)) continue;
      console.log(`[capture] Navigating ${target.slug} -> ${target.url}`);
      cdp.inflight = 0;
      cdp.lastNetChange = Date.now();
      await cdp.send('Page.navigate', { url: target.url });
      await sleep(1200);
      await cdp.waitNetworkIdle(700, 18000);
      await cdp.eval(`document.fonts && document.fonts.ready`).catch(() => {});

      if (target.slug === 'vaaniledger') {
        // Click "Continue as Guest" to capture the real Dashboard UI instead of the /auth gate
        const clicked = await cdp.eval(`(() => {
          const btn = Array.from(document.querySelectorAll('button, a')).find((el) =>
            /continue as guest|guest/i.test(el.textContent || '')
          );
          if (btn) { btn.click(); return btn.textContent?.trim(); }
          return null;
        })()`);
        console.log(`[vaaniledger] clicked guest button:`, clicked);
        if (clicked) {
          await sleep(1500);
          await cdp.waitNetworkIdle(800, 16000);
          await cdp.eval(`(() => {
            const h = Array.from(document.querySelectorAll('a, button')).find((el) => (el.textContent || '').trim() === 'Home');
            if (h) h.click();
          })()`);
          await sleep(1500);
          await cdp.waitNetworkIdle(800, 12000);
          await sleep(1500);
        }
      } else if (target.slug === 'velora') {
        // Wait for any intro/curtain transition overlay to finish cleanly
        for (let i = 0; i < 20; i++) {
          const ready = await cdp.eval(`(() => {
            const h1 = document.querySelector('h1');
            if (!h1) return false;
            const r = h1.getBoundingClientRect();
            const topEl = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            const txt = (topEl?.textContent || '').trim();
            return topEl === h1 || h1.contains(topEl) || topEl?.contains(h1) || txt.length > 10;
          })()`);
          if (ready) break;
          await sleep(600);
        }
        await sleep(1800);
        // If still covered by a smooth scroll curtain, inspect overlays
        const domDiag = await cdp.eval(`(() => {
          const h1 = document.querySelector('h1');
          const r = h1?.getBoundingClientRect();
          const cx = r ? Math.max(10, Math.min(1270, r.left + r.width / 2)) : 640;
          const cy = r ? Math.max(10, Math.min(790, r.top + r.height / 2)) : 400;
          const topEl = document.elementFromPoint(cx, cy);
          return {
            scrollY: window.scrollY,
            h1Rect: r ? { top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height) } : null,
            topTag: topEl?.tagName,
            topClass: topEl?.className?.toString?.().slice(0, 120),
            topBg: topEl ? getComputedStyle(topEl).backgroundColor : null,
            topPos: topEl ? getComputedStyle(topEl).position : null,
          };
        })()`);
        console.log(`[velora-diag]`, JSON.stringify(domDiag));
      } else {
        await sleep(2200);
      }

      const info = await cdp.eval(`({
        href: location.href,
        title: document.title,
        textPreview: (document.body?.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 160),
      })`);

      const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
      const rawBuf = Buffer.from(shot.data, 'base64');
      const outPath = path.join(OUT_DIR, `${target.slug}.webp`);
      await sharp(rawBuf)
        .resize(1200, 750, { fit: 'cover', position: 'top' })
        .webp({ quality: 85 })
        .toFile(outPath);
      const st = await fs.stat(outPath);
      console.log(
        `[saved] ${target.slug}.webp (${Math.round(st.size / 1024)} KB) | ${JSON.stringify(info)}`
      );
    }
  } finally {
    cdp?.close();
    try {
      chrome.kill();
    } catch {}
    await sleep(300);
    await fs.rm(profileDir, { recursive: true, force: true }).catch(() => {});
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
