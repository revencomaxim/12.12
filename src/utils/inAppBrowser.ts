export type InAppBrowserAppName = 'Instagram' | 'Facebook' | 'TikTok';
export type InAppBrowserAttributionValue = 'instagram' | 'facebook' | 'tiktok' | 'false';

export interface InAppBrowserInfo {
  isInApp: boolean;
  appName: InAppBrowserAppName | null;
}

const INSTAGRAM_UA_RE = /Instagram/i;
const TIKTOK_UA_RE = /musical_ly|BytedanceWebview|TikTok/i;
const FACEBOOK_UA_RE = /FBAN|FBAV|FB_IAB/i;

/**
 * Detects major social in-app WebViews (Instagram, TikTok, Facebook) where Google OAuth
 * popups/redirects and Apple Pay are frequently restricted. SSR & test friendly via optional UA.
 */
export function detectInAppBrowser(userAgent?: string): InAppBrowserInfo {
  const ua =
    typeof userAgent === 'string'
      ? userAgent
      : typeof navigator !== 'undefined'
        ? navigator.userAgent || ''
        : '';

  if (!ua) {
    return { isInApp: false, appName: null };
  }
  if (INSTAGRAM_UA_RE.test(ua)) {
    return { isInApp: true, appName: 'Instagram' };
  }
  if (TIKTOK_UA_RE.test(ua)) {
    return { isInApp: true, appName: 'TikTok' };
  }
  if (FACEBOOK_UA_RE.test(ua)) {
    return { isInApp: true, appName: 'Facebook' };
  }
  return { isInApp: false, appName: null };
}

export function getInAppBrowserAttributionValue(
  userAgent?: string
): InAppBrowserAttributionValue {
  const { appName } = detectInAppBrowser(userAgent);
  if (appName === 'Instagram') return 'instagram';
  if (appName === 'TikTok') return 'tiktok';
  if (appName === 'Facebook') return 'facebook';
  return 'false';
}
