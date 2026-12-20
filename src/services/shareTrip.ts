/**
 * Sends the plan to someone. On the web this saves a self-contained HTML page
 * (opens anywhere, even offline); in Expo Go it opens the phone's share sheet
 * with the plan as text. Nothing is uploaded to any server.
 */
import { Platform, Share } from 'react-native';

import { planToHtml, planToText, type ShareInput } from '../core/share';
import { sharedDayFromPlan, sharedDayUrl } from '../core/sharedDay';
import { config } from './config';

export type ShareResult = { ok: true; how: 'file' | 'sheet' | 'copied' } | { ok: false; reason: string };

export async function shareTrip(input: ShareInput): Promise<ShareResult> {
  try {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const html = planToHtml(input);
      const blob = new Blob([html], { type: 'text/html' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${input.cityName.replace(/[^\w-]+/g, '-')}-${input.plan.settings.date}.html`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      return { ok: true, how: 'file' };
    }
    const r = await Share.share({ message: planToText(input), title: `${input.cityName} plan` });
    return r.action === Share.dismissedAction ? { ok: false, reason: 'Sharing was cancelled.' } : { ok: true, how: 'sheet' };
  } catch (e) {
    return { ok: false, reason: `Couldn't open sharing (${(e as Error).message}).` };
  }
}

export type LinkResult =
  | { ok: true; url: string; how: 'copied' | 'sheet'; localOnly: boolean }
  | { ok: false; reason: string; url?: string };

/** Where share links point: the configured public address, or on the web the page's own. */
export function shareBase(): string | undefined {
  if (config.shareBaseUrl) return config.shareBaseUrl;
  if (Platform.OS === 'web' && typeof window !== 'undefined' && /^https?:/.test(window.location.origin)) return window.location.origin;
  return undefined;
}

/** True for addresses only this computer (or this home network) can open. */
export function isLocalAddress(url: string): boolean {
  return /^https?:\/\/(localhost|127\.|0\.0\.0\.0|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])/i.test(url);
}

/**
 * Sends a link that opens this day for anyone, with no sign-in. The day rides in
 * the link itself (after the #), so no server stores it. On phones without a
 * public web address configured, falls back to sharing the day as text.
 */
export async function shareDayLink(input: ShareInput): Promise<LinkResult | ShareResult> {
  const base = shareBase();
  if (!base) return shareTrip({ ...input, includeMoney: false });
  const day = sharedDayFromPlan(input.plan, input.byId, input.cityName, input.extras);
  const url = sharedDayUrl(base, day);
  const localOnly = isLocalAddress(url);
  const title = `My day in ${input.cityName}`;
  try {
    if (Platform.OS === 'web') {
      const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { share?: (d: ShareData) => Promise<void> }) : undefined;
      // Phones' browsers have a share sheet; desktops copy the link.
      if (nav?.share && /Android|iPhone|iPad|Mobile/i.test(nav.userAgent)) {
        try {
          await nav.share({ title, url });
          return { ok: true, url, how: 'sheet', localOnly };
        } catch (e) {
          if ((e as Error).name === 'AbortError') return { ok: false, reason: 'Sharing was cancelled.' };
        }
      }
      if (nav?.clipboard?.writeText) {
        await nav.clipboard.writeText(url);
        return { ok: true, url, how: 'copied', localOnly };
      }
      return { ok: false, reason: "Couldn't copy the link. Copy it from below.", url };
    }
    const r = await Share.share({ message: `${title}\n${url}`, url, title });
    return r.action === Share.dismissedAction ? { ok: false, reason: 'Sharing was cancelled.' } : { ok: true, url, how: 'sheet', localOnly };
  } catch (e) {
    return { ok: false, reason: `Couldn't share the link (${(e as Error).message}).`, url };
  }
}
