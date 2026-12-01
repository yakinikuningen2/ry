import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAppLink, scheduleWebFallback } from '../app-links.js';
import { buildShareUrl } from '../generator.js';

const androidChrome = { userAgent: 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/142.0.0.0 Mobile Safari/537.36' };
const xUrl = buildShareUrl({ word: '東京&大阪#Intent;end', result: '東阪' }, 'https://example.com/?secret=private');

test('Android Chrome links target the correct apps and preserve their web fallback', () => {
  for (const [app, web, packageName] of [['x', xUrl, 'com.twitter.android'], ['discord', 'https://discord.com/app', 'com.discord']]) {
    const link = buildAppLink(app, web, androidChrome);
    assert.equal(link.target, '_self');
    assert.ok(link.href.startsWith(`intent://${new URL(web).host}`));
    assert.ok(link.href.includes(`;scheme=https;package=${packageName};`));
    assert.equal(decodeURIComponent(link.href.match(/S.browser_fallback_url=([^;]+);end$/)[1]), web);
  }
  const dataUrl = new URL(buildAppLink('x', xUrl, androidChrome).href.split('#Intent;')[0].replace('intent:', 'https:'));
  assert.equal(dataUrl.searchParams.get('text'), new URL(xUrl).searchParams.get('text'));
  assert.equal(dataUrl.searchParams.get('url'), 'https://example.com/');
});

test('iPhone and iPad use direct universal links with their built-in web fallback', () => {
  for (const device of [{ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }, { userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)' }, { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)', maxTouchPoints: 5 }]) {
    assert.deepEqual(buildAppLink('x', xUrl, device), { href: xUrl, target: '_self' });
    assert.deepEqual(buildAppLink('discord', 'https://discord.com/app', device), { href: 'https://discord.com/app', target: '_self' });
  }
});

test('desktop X keeps web links, Discord uses its app protocol, and other Android browsers keep HTTPS links', () => {
  assert.deepEqual(buildAppLink('x', xUrl, { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }), { href: xUrl, target: '_blank' });
  for (const userAgent of ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Mozilla/5.0 (Macintosh; Intel Mac OS X)', 'Mozilla/5.0 (X11; Linux x86_64)']) {
    assert.deepEqual(buildAppLink('discord', 'https://discord.com/app', { userAgent, maxTouchPoints: 0 }), { href: 'discord://-/channels/@me', target: '_self', fallback: 'https://discord.com/app' });
  }
  for (const userAgent of ['Mozilla/5.0 (Android 15; Mobile) Firefox/140.0', 'Mozilla/5.0 (Linux; Android 15; wv) Chrome/142.0.0.0 Mobile Safari/537.36']) {
    assert.deepEqual(buildAppLink('x', xUrl, { userAgent }), { href: xUrl, target: '_self' });
  }
});

test('app links reject unexpected origins and unsupported app names', () => {
  for (const url of ['javascript:alert(1)', 'https://example.com/app', 'https://discord.com.evil.example/app']) assert.throws(() => buildAppLink('discord', url, androidChrome), TypeError);
  assert.throws(() => buildAppLink('unknown', 'https://example.com/'), TypeError);
});

function fallbackEnvironment() {
  const navigations = [];
  let pending = null;
  const win = new EventTarget();
  const doc = new EventTarget();
  Object.assign(win, { location: { assign: url => navigations.push(url) }, setTimeout: callback => { pending = callback; return 1; }, clearTimeout: () => { pending = null; } });
  Object.assign(doc, { hidden: false, visibilityState: 'visible', hasFocus: () => true });
  return { window: win, document: doc, navigations, fire() { pending?.(); } };
}

test('desktop fallback navigates only if the browser stays visible and focused', () => {
  const env = fallbackEnvironment();
  scheduleWebFallback('https://discord.com/app', env);
  assert.equal(env.navigations.length, 0);
  env.fire();
  assert.deepEqual(env.navigations, ['https://discord.com/app']);
  env.fire();
  assert.equal(env.navigations.length, 1);
});

test('app switching, navigation or a new user action cancels the desktop fallback', () => {
  for (const name of ['blur', 'pagehide', 'pointerdown', 'keydown', 'hidden']) {
    const env = fallbackEnvironment();
    scheduleWebFallback('https://discord.com/app', env);
    if (name === 'hidden') { env.document.hidden = true; env.document.dispatchEvent(new Event('visibilitychange')); }
    else env.window.dispatchEvent(new Event(name));
    env.fire();
    assert.equal(env.navigations.length, 0);
  }
});

test('fallback can be cancelled and never navigates from a nonfocused page', () => {
  const env = fallbackEnvironment();
  const cancel = scheduleWebFallback('https://discord.com/app', env);
  cancel(); env.fire();
  assert.equal(env.navigations.length, 0);
  env.document.hasFocus = () => false;
  scheduleWebFallback('https://discord.com/app', env);
  env.fire();
  assert.equal(env.navigations.length, 0);
  assert.throws(() => scheduleWebFallback('https://example.com/', env), TypeError);
});
