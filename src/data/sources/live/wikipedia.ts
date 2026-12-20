/**
 * Descriptions and photos from Wikipedia for places that OpenStreetMap links
 * to Wikipedia or Wikidata. Keyless MediaWiki APIs, batched (20 titles or 50
 * ids per request). English first; otherwise the article in the tag's language.
 */
import type { WikiRef } from './overpass';
import { fetchJson } from '../../../services/http';
import { sentences } from '../../../core/describe';

export interface WikiSummary {
  extract: string;
  thumbnail?: string;
  /** Article URL, for credit. */
  url: string;
  /** Wikipedia language the text is in. */
  lang: string;
}

/** "pt:Torre de Belém" -> { lang: 'pt', title: 'Torre de Belém' } */
export function splitWikipediaTag(tag: string | undefined): { lang: string; title: string } | undefined {
  if (!tag) return undefined;
  const m = tag.match(/^([a-z-]{2,12}):(.+)$/);
  return m ? { lang: m[1], title: m[2].trim() } : { lang: 'en', title: tag.trim() };
}

/** Pure: drop pronunciation/translation brackets and cap length at a sentence end. */
export function cleanExtract(text: string, max = 280): string {
  let t = text.replace(/\s+/g, ' ').trim();
  // "Belém Tower (Portuguese: Torre de Belém, pronounced [...]) is..." -> "Belém Tower is..."
  // Only brackets that look like translations or pronunciations (they contain ":" or ";").
  t = t.replace(/^([^()]{0,120}?)\s*\(((?:[^()]|\([^()]*\))*)\)/, (m, head: string, inner: string) => (/[:;]|pronounc/i.test(inner) ? head : m));
  if (t.length <= max) return t;
  // Whole sentences only ("in the U.S. state of …" is not a sentence end). A
  // long first sentence is kept whole up to twice the cap.
  const parts = sentences(t);
  let out = parts[0];
  for (const s of parts.slice(1)) {
    if (out.length + 1 + s.length > max) break;
    out = `${out} ${s}`;
  }
  return out.length <= max * 2 ? out : out.slice(0, max).replace(/\s+\S*$/, '') + '…';
}

const chunk = <T,>(xs: T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

export function extractsUrl(lang: string, titles: string[]): string {
  const q = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    origin: '*',
    redirects: '1',
    prop: 'extracts|pageimages',
    exintro: '1',
    explaintext: '1',
    exsentences: '3',
    exlimit: '20',
    piprop: 'thumbnail',
    pithumbsize: '640',
    titles: titles.join('|'),
  });
  return `https://${lang}.wikipedia.org/w/api.php?${q.toString()}`;
}

interface QueryJson {
  query?: {
    normalized?: { from: string; to: string }[];
    redirects?: { from: string; to: string }[];
    pages?: { title: string; extract?: string; missing?: boolean; thumbnail?: { source: string } }[];
  };
}

/** Pure: one MediaWiki query response -> requested title -> summary. */
export function parseExtracts(json: QueryJson, lang: string, requested: string[]): Map<string, WikiSummary> {
  const q = json.query ?? {};
  const follow = new Map<string, string>();
  for (const n of q.normalized ?? []) follow.set(n.from, n.to);
  for (const r of q.redirects ?? []) follow.set(r.from, r.to);
  const byTitle = new Map((q.pages ?? []).filter((p) => !p.missing && p.extract).map((p) => [p.title, p]));
  const out = new Map<string, WikiSummary>();
  for (const t of requested) {
    let cur = t;
    for (let i = 0; i < 3 && follow.has(cur); i++) cur = follow.get(cur)!;
    const page = byTitle.get(cur);
    if (!page?.extract) continue;
    out.set(t, {
      extract: cleanExtract(page.extract),
      thumbnail: page.thumbnail?.source,
      url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}`,
      lang,
    });
  }
  return out;
}

interface WikidataBasics {
  /** English Wikipedia title. */
  enTitle?: string;
  /** Wikidata's one-line English description. */
  description?: string;
}

/** English article title and English one-line description per Wikidata item (one small request per 50 items). */
export async function wikidataBasics(qids: string[]): Promise<Map<string, WikidataBasics>> {
  const out = new Map<string, WikidataBasics>();
  // Batches go out together: one slow answer no longer holds up the rest.
  await Promise.all(
    chunk(qids, 50).map(async (ids) => {
      const q = new URLSearchParams({ action: 'wbgetentities', format: 'json', origin: '*', ids: ids.join('|'), props: 'sitelinks|descriptions', languages: 'en', sitefilter: 'enwiki' });
      try {
        const json = await fetchJson<{ entities?: Record<string, { sitelinks?: { enwiki?: { title: string } }; descriptions?: { en?: { value: string } } }> }>(
          `https://www.wikidata.org/w/api.php?${q.toString()}`,
        );
        for (const [id, e] of Object.entries(json.entities ?? {})) out.set(id, { enTitle: e.sitelinks?.enwiki?.title, description: e.descriptions?.en?.value });
      } catch {
        /* fine: fall back to the tag's own language */
      }
    }),
  );
  return out;
}

async function fetchExtracts(lang: string, titles: string[]): Promise<Map<string, WikiSummary>> {
  const out = new Map<string, WikiSummary>();
  const parts = await Promise.all(
    chunk([...new Set(titles)], 20).map((batch) =>
      fetchJson<QueryJson>(extractsUrl(lang, batch)).then(
        (json) => parseExtracts(json, lang, batch),
        () => undefined, // skip this batch
      ),
    ),
  );
  for (const part of parts) part?.forEach((v, k) => out.set(k, v));
  return out;
}

/**
 * Look up summaries for many places. Never throws; places without a match are left out.
 * Pass `descriptions` to also collect Wikidata's English one-line description per item id.
 */
export async function wikiSummaries(refs: Map<string, WikiRef>, descriptions?: Map<string, string>): Promise<Map<string, WikiSummary>> {
  const want = new Map<string, { lang: string; title: string }[]>(); // item id -> candidates, best first
  const needEn: string[] = [];
  refs.forEach((r, id) => {
    const tag = splitWikipediaTag(r.wikipedia);
    want.set(id, tag ? [tag] : []);
    if (r.wikidata && (descriptions || !tag || tag.lang !== 'en')) needEn.push(r.wikidata);
  });
  const basics = await wikidataBasics([...new Set(needEn)]);
  refs.forEach((r, id) => {
    const b = r.wikidata ? basics.get(r.wikidata) : undefined;
    if (b?.description) descriptions?.set(id, b.description);
    const tag = want.get(id)![0];
    const t = tag?.lang === 'en' ? undefined : b?.enTitle;
    if (t) want.get(id)!.unshift({ lang: 'en', title: t });
  });

  const byLang = new Map<string, string[]>();
  want.forEach((cands) => cands.forEach((c) => byLang.set(c.lang, [...(byLang.get(c.lang) ?? []), c.title])));
  const results = new Map<string, Map<string, WikiSummary>>();
  // Every language at once (each is its own Wikipedia server).
  await Promise.all([...byLang].map(async ([lang, titles]) => results.set(lang, await fetchExtracts(lang, titles))));

  const out = new Map<string, WikiSummary>();
  want.forEach((cands, id) => {
    for (const c of cands) {
      const hit = results.get(c.lang)?.get(c.title);
      if (hit) {
        out.set(id, hit);
        break;
      }
    }
  });
  return out;
}
