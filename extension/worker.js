import {readQuota, percentage} from './quota.js';
import './i18n.js';

const origin = 'https://chatgpt.com';
const usageURL = origin + '/backend-api/wham/usage';
const poll = 'read-quota';
let pending;

function request(url, headers = {}) {
  return fetch(url, {
    credentials: 'include', cache: 'no-store', redirect: 'error',
    headers: {Accept: 'application/json', ...headers},
    signal: AbortSignal.timeout(10000)
  });
}

async function load() {
  let response = await request(usageURL);
  if (response.status === 401 || response.status === 403) {
    const session = await request(origin + '/api/auth/session');
    if (session.ok) {
      const account = await session.json();
      if (account.accessToken) response = await request(usageURL, {Authorization: 'Bearer ' + account.accessToken});
    }
  }
  if (response.status === 401 || response.status === 403) return {notice: 'Open the usage dashboard, check your sign-in, then refresh.'};
  if (!response.ok) throw new Error('Usage request failed');
  const snapshot = readQuota(await response.json());
  return snapshot ? {snapshot} : {notice: 'No supported quota data was reported for this account.'};
}

async function update() {
  let state;
  try {
    state = await load();
  } catch {
    const {state: previous} = await chrome.storage.local.get('state');
    state = {notice: 'Usage is unavailable. Try refreshing in a moment.'};
    if (previous?.snapshot) state.snapshot = previous.snapshot;
  }
  await chrome.storage.local.set({state});
  await updateBadge(state);
  return state;
}

async function updateBadge(state) {
  await I18N.load();
  const first = state?.snapshot?.windows[0];
  const current = first && (first.reset === null || first.reset > Date.now());
  const pct = current ? first.used : 0;
  await Promise.all([
    chrome.action.setBadgeText({text: current ? Math.round(first.used) + '%' : ''}),
    chrome.action.setBadgeBackgroundColor({color: pct >= 90 ? '#ef4444' : pct >= 70 ? '#f59e0b' : '#22c55e'}),
    chrome.action.setTitle({title: current ? badgeLabel(first) + ' · ' + I18N.percentUsed(percentage(first.used)) : 'Codex Quota Monitor Neo'})
  ]);
}

function badgeLabel(window) {
  return I18N.t(window.duration === 604800 ? 'weekly_label' : 'session_label');
}

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area === 'local' && changes.language) await updateBadge((await chrome.storage.local.get('state')).state);
});

function refresh() {
  if (!pending) pending = update().finally(() => { pending = undefined; });
  return pending;
}

async function start() {
  if (!await chrome.alarms.get(poll)) await chrome.alarms.create(poll, {periodInMinutes: 10});
  const {state} = await chrome.storage.local.get('state');
  await updateBadge(state);
  await refresh();
}
chrome.runtime.onInstalled.addListener(start);
chrome.runtime.onStartup.addListener(start);
chrome.alarms.onAlarm.addListener(alarm => { if (alarm.name === poll) return refresh(); });
// Keep quota requests in the service worker so every page and the popup share one in-flight request.
let lastPageRefresh = 0;
const PAGE_REFRESH_GAP_MS = 10000;

function isCodexPage(url) {
  try {
    const page = new URL(url);
    return page.origin === origin && (page.pathname === '/codex' || page.pathname.startsWith('/codex/'));
  } catch {
    return false;
  }
}

async function refreshFromPage(message) {
  if (pending) return pending;
  if (message === 'page-poll') {
    const {state} = await chrome.storage.local.get('state');
    const data = state?.snapshot;
    if (data && !state.notice && Date.now() - data.at < 3 * 60 * 1000 &&
        !data.windows.some(window => window.reset != null && window.reset <= Date.now())) {
      return state;
    }
  }
  if (pending) return pending;
  if (Date.now() - lastPageRefresh < PAGE_REFRESH_GAP_MS) {
    return {retryAfter: PAGE_REFRESH_GAP_MS - (Date.now() - lastPageRefresh)};
  }
  lastPageRefresh = Date.now();
  return refresh();
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return;
  let result;
  if (message === 'refresh') {
    result = refresh();
  } else if ((message === 'page-poll' || message === 'page-response') && isCodexPage(sender.url)) {
    result = refreshFromPage(message);
  } else {
    return;
  }
  result.then(respond, () => respond({notice: 'Refresh failed. Try again.'}));
  return true;
});
