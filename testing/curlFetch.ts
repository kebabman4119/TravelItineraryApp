/**
 * fetch() for network scripts run under Node: goes through curl (so it works
 * behind an HTTPS proxy, which Node's own fetch ignores), spaces Wikimedia
 * requests out and waits when a server says 429 "too many requests".
 */
import { execFile } from 'node:child_process';

/** Wikimedia limits busy shared addresses: space requests out and wait on 429. */
let lastWiki = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function politeFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const wiki = /wiki(pedia|data|voyage|media)\.org/.test(String(input));
  for (let attempt = 0; ; attempt++) {
    if (wiki) {
      const wait = lastWiki + 350 - Date.now();
      lastWiki = Math.max(Date.now(), lastWiki + 350);
      if (wait > 0) await sleep(wait);
    }
    const r = await curlFetch(input, init);
    if (r.status !== 429 || attempt >= 4) return r;
    await sleep(5_000 * (attempt + 1));
  }
}

export function curlFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const args = ['-s', '-L', '-m', '60', '-w', '\n%{http_code}', '-X', init.method ?? 'GET'];
  for (const [k, v] of Object.entries((init.headers as Record<string, string>) ?? {})) args.push('-H', `${k}: ${v}`);
  if (typeof init.body === 'string') args.push('--data-binary', init.body);
  args.push(String(input));
  return new Promise((resolve, reject) => {
    const child = execFile('curl', args, { maxBuffer: 64 * 1024 * 1024 }, (err, stdout) => {
      if (err && !stdout) return reject(err);
      const cut = stdout.lastIndexOf('\n');
      const status = Number(stdout.slice(cut + 1)) || 0;
      const body = stdout.slice(0, cut);
      if (!status) return reject(new Error('no answer'));
      resolve({ ok: status < 400, status, text: async () => body, json: async () => JSON.parse(body) } as Response);
    });
    init.signal?.addEventListener('abort', () => child.kill());
  });
}
