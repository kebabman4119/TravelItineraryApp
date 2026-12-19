/**
 * Turns a plan (plus notes, reservations and expenses) into something to send:
 * plain text for messages, and one self-contained HTML page that opens in any
 * browser, even offline. Pure functions; no accounts or servers.
 */
import { buildTimeline, formatMoney, noteIsEmpty, settle, type TripExtras } from './tripExtras';
import { formatDuration, fromMinutes } from './time';
import type { Attraction, Itinerary } from './types';

export interface ShareInput {
  plan: Itinerary;
  byId: ReadonlyMap<string, Attraction>;
  cityName: string;
  extras: TripExtras;
  /** Include who owes whom. Off by default for a link going to friends outside the trip. */
  includeMoney?: boolean;
}

interface Line {
  time: string;
  title: string;
  detail: string;
  lines: string[];
}

function lines(input: ShareInput): Line[] {
  const { plan, byId, extras } = input;
  const nameOf = (id: string) => byId.get(id)?.name ?? id;
  return buildTimeline(plan, extras.reservations).map((e): Line => {
    if (e.kind === 'stop') {
      const st = plan.stops.find((s) => s.attractionId === e.attractionId)!;
      const note = extras.notes[e.attractionId];
      const extra: string[] = [];
      if (!noteIsEmpty(note)) {
        if (note!.text.trim()) extra.push(note!.text.trim());
        for (const l of note!.links) extra.push(l);
        for (const c of note!.checklist) extra.push(`${c.done ? '[x]' : '[ ]'} ${c.text}`);
      }
      return { time: st.arrive, title: nameOf(e.attractionId), detail: `stay ${formatDuration(st.visitMinutes)}${st.spareMinutes ? ` + ${st.spareMinutes} min spare` : ''}, leave ${st.depart}`, lines: extra };
    }
    const r = e.reservation;
    const extra = [r.confirmation ? `Confirmation: ${r.confirmation}` : '', r.notes ?? ''].filter(Boolean);
    const clash = e.conflictsWith.length ? [`Overlaps with ${e.conflictsWith.map(nameOf).join(', ')}`] : [];
    return { time: r.time, title: `Reservation: ${r.title}`, detail: `${formatDuration(r.durationMinutes)}`, lines: [...extra, ...clash] };
  });
}

function moneyLines(input: ShareInput): string[] {
  const { extras } = input;
  if (!input.includeMoney || !extras.expenses.length) return [];
  const s = settle(extras.expenses, extras.people);
  const name = (id: string) => extras.people.find((p) => p.id === id)?.name ?? id;
  const out = [`Spent so far: ${formatMoney(s.totalCents, extras.currency)}`];
  for (const t of s.transfers) out.push(`${name(t.from)} pays ${name(t.to)} ${formatMoney(t.cents, extras.currency)}`);
  return out;
}

export function planToText(input: ShareInput): string {
  const { plan, cityName } = input;
  const out = [`${cityName} on ${plan.settings.date}`, `${plan.settings.startTime} to ${plan.endsAt}, starting at ${plan.settings.startPointName}`, ''];
  for (const l of lines(input)) {
    out.push(`${l.time}  ${l.title} (${l.detail})`);
    for (const x of l.lines) out.push(`        ${x}`);
  }
  const money = moneyLines(input);
  if (money.length) out.push('', ...money);
  if (plan.didNotFit.length) out.push('', `Didn't fit: ${plan.didNotFit.map((d) => input.byId.get(d.attractionId)?.name ?? d.attractionId).join(', ')}`);
  out.push('', 'Times are estimates. Hours and conditions change, so check before you go.');
  return out.join('\n');
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const linkify = (s: string) => (/^https?:\/\//.test(s) ? `<a href="${esc(s)}" rel="noopener noreferrer">${esc(s)}</a>` : esc(s));

/** A single read-only page: no scripts, no external files. */
export function planToHtml(input: ShareInput): string {
  const { plan, cityName } = input;
  const rows = lines(input)
    .map(
      (l) =>
        `<li><b>${esc(l.time)}</b> ${esc(l.title)} <span class="d">(${esc(l.detail)})</span>${l.lines.map((x) => `<div class="n">${linkify(x)}</div>`).join('')}</li>`,
    )
    .join('');
  const money = moneyLines(input).map((m) => `<div>${esc(m)}</div>`).join('');
  const dnf = plan.didNotFit.length
    ? `<h2>Didn't fit</h2><p>${plan.didNotFit.map((d) => esc(input.byId.get(d.attractionId)?.name ?? d.attractionId)).join(', ')}</p>`
    : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(cityName)} plan</title>
<style>body{font:16px/1.45 system-ui,sans-serif;max-width:640px;margin:0 auto;padding:16px;color:#1d2a26}h1{font-size:22px;margin:0}ol{padding-left:20px}li{margin:10px 0}.d{color:#667}.n{color:#445;font-size:14px;margin-left:4px;white-space:pre-wrap;word-break:break-word}footer{margin-top:24px;color:#667;font-size:13px}</style></head>
<body><h1>${esc(cityName)}, ${esc(plan.settings.date)}</h1><p>${esc(plan.settings.startTime)} to ${esc(plan.endsAt)}, starting at ${esc(plan.settings.startPointName)}</p><ol>${rows}</ol>${money}${dnf}
<footer>Times are estimates. Hours and conditions change, so check before you go. Planned with a free, on-device trip planner; nothing here was uploaded anywhere.</footer></body></html>`;
}

/** Format minutes helper re-exported for UI use. */
export const clock = fromMinutes;
