const APPS = {
  x: { origin: 'https://x.com', package: 'com.twitter.android' },
  discord: { origin: 'https://discord.com', package: 'com.discord' }
};

export function isMobileDevice({ userAgent = '', maxTouchPoints = 0 } = {}) {
  return /Android|iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh|MacIntel/i.test(userAgent) && maxTouchPoints > 1);
}

// This is a fallback heuristic, not an installed-app detector. Stop watching
// when the user leaves, loses focus or interacts again, so returning from the
// app or a launch prompt does not cause a delayed, unexpected navigation.
export function scheduleWebFallback(webUrl, { window: win = window, document: doc = document } = {}) {
  const url = new URL(webUrl);
  if (url.origin !== APPS.discord.origin) throw new TypeError('Unexpected fallback origin');
  let active = true;
  let timer;
  function cancel() {
    if (!active) return;
    active = false;
    win.clearTimeout(timer);
    for (const name of ['blur', 'pagehide', 'pointerdown', 'keydown']) win.removeEventListener(name, cancel);
    doc.removeEventListener('visibilitychange', onVisibility);
  }
  function onVisibility() {
    if (doc.hidden || doc.visibilityState === 'hidden') cancel();
  }
  for (const name of ['blur', 'pagehide', 'pointerdown', 'keydown']) win.addEventListener(name, cancel);
  doc.addEventListener('visibilitychange', onVisibility);
  timer = win.setTimeout(() => {
    if (!active) return;
    const foreground = !doc.hidden && doc.visibilityState !== 'hidden' && doc.hasFocus();
    cancel();
    if (foreground) win.location.assign(url.href);
  }, 2000);
  return cancel;
}

// iOS uses the services' HTTPS universal links, which also work without the
// app installed. Android Chrome can explicitly target the app with a web fallback.
export function buildAppLink(app, webUrl, { userAgent = '', maxTouchPoints = 0 } = {}) {
  const config = APPS[app];
  if (!config) throw new TypeError('Unknown sharing app');
  const url = new URL(webUrl);
  if (url.origin !== config.origin) throw new TypeError('Unexpected sharing origin');
  url.hash = '';
  const android = /Android/i.test(userAgent);
  const ios = /iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh|MacIntel/i.test(userAgent) && maxTouchPoints > 1);
  const target = android || ios ? '_self' : '_blank';
  if (app === 'discord' && !android && !ios) {
    return { href: 'discord://-/channels/@me', target: '_self', fallback: url.href };
  }
  if (android && /Chrome\/|Chromium\/|EdgA\//i.test(userAgent) && !/\bwv\b/i.test(userAgent)) {
    const href = `intent://${url.host}${url.pathname}${url.search}#Intent;scheme=https;package=${config.package};S.browser_fallback_url=${encodeURIComponent(url.href)};end`;
    return { href, target };
  }
  return { href: url.href, target };
}
