/**
 * Sends the plan to someone. On the web this saves a self-contained HTML page
 * (opens anywhere, even offline); in Expo Go it opens the phone's share sheet
 * with the plan as text. Nothing is uploaded to any server.
 */
import { Platform, Share } from 'react-native';

import { planToHtml, planToText, type ShareInput } from '../core/share';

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
