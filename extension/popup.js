import {percentage} from './quota.js';
const $ = id => document.getElementById(id);
let state;
let busy = false;
const t = key => I18N.t(key);
const scheme = matchMedia('(prefers-color-scheme:dark)');
function applyTheme() {
  const dark = localStorage.getItem('theme') ?? (scheme.matches ? 'dark' : 'light');
  document.documentElement.dataset.theme = dark;
}
applyTheme();
scheme.addEventListener('change', applyTheme);
$('theme-btn').onclick = () => {
  localStorage.setItem('theme', document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  applyTheme();
};
const notices = {
  'Open the usage dashboard, check your sign-in, then refresh.': 'n_signin',
  'No supported quota data was reported for this account.': 'n_nodata',
  'Usage is unavailable. Try refreshing in a moment.': 'n_unavail',
  'Refresh failed. Try again.': 'n_failed',
  'Refresh failed. Reopen Codex Quota Monitor Neo to try again.': 'n_failed'
};

// Popup markup, styles and setBar adapted from claudequotamonitor/claude-quota-monitor.
// See LICENSE for the upstream copyright notice.
function setBar(barEl, pct) {
  barEl.style.width = `${pct}%`;
  // Preserva todos os modificadores bar--* e reaplica warn/crit conforme o %
  const modifiers = Array.from(barEl.classList).filter(c => c.startsWith('bar--'));
  barEl.className = ['bar', ...modifiers,
    (pct >= 90 ? 'crit' : pct >= 70 ? 'warn' : '')].filter(Boolean).join(' ');
}


function labelFor(row, index) {
  const d = row.duration;
  if (d === 18000) return t('session_label');
  if (d === 604800) return t('weekly_label');
  if (d > 0 && d % 86400 === 0) return t('day_window').replace('{n}', d / 86400);
  if (d > 0 && d % 3600 === 0) return t('hour_window').replace('{n}', d / 3600);
  return t('usage_window').replace('{n}', index + 1);
}

function duration(reset) {
  const minutes = Math.ceil((reset - Date.now()) / 60000);
  const parts = [[Math.floor(minutes / 1440), 'time_days'], [Math.floor(minutes / 60) % 24, 'time_hours'], [minutes % 60, 'time_mins']];
  return parts.filter(([n]) => n).map(([n, key]) => n + t(key)).join(' ');
}

function drawRow(row, index, weekly, loading) {
  const container = $(weekly ? 'weekly-row' : 'primary-row');
  container.hidden = !row && !loading;
  if (container.hidden) return;
  const title = row ? labelFor(row, index) : t(weekly ? 'weekly_label' : 'session_label');
  $(weekly ? 'weekly-label' : 'primary-label').textContent = title;
  const bar = $(weekly ? 'bar-weekly' : 'bar');
  const expired = row?.reset != null && row.reset <= Date.now();
  const used = row && !expired ? row.used : null;
  const percent = used == null ? '—' : percentage(used);
  const percentUsed = used == null ? '—' : I18N.percentUsed(percent);
  const amount = weekly ? percentUsed : percent;
  setBar(bar, used ?? 0);
  bar.setAttribute('role','progressbar');
  bar.setAttribute('aria-label', title);
  bar.setAttribute('aria-valuetext', percentUsed);
  if (used == null) bar.removeAttribute('aria-valuenow');
  else bar.setAttribute('aria-valuenow',String(used));
  $(weekly ? 'weekly-pct-text' : 'pct-text').textContent = amount;
  const reset = $(weekly ? 'weekly-reset-text' : 'reset-text');
  const hasTime = row?.reset != null && !expired;
  const display = !row ? '—' : expired ? t('awaiting_reset') : hasTime ? duration(row.reset) : t('reset_unavailable');
  if (!weekly) {
    $('reset-label').hidden = !hasTime;
    $('reset-label').textContent = t('resets_in');
  }
  reset.textContent = weekly && hasTime ? t('resets_in') + ' ' + display : display;
  reset.title = row?.reset ? new Date(row.reset).toLocaleString() : '';
}

function render() {
  const data = state?.snapshot;
  const rows = data?.windows || [];
  // A weekly-only account uses the weekly card, even when it is the first window returned.
  const weeklyOnly = rows.length === 1 && rows[0].duration === 604800;
  const loading = !data && !state?.notice;
  drawRow(weeklyOnly ? null : rows[0], 0, false, loading);
  drawRow(weeklyOnly ? rows[0] : rows[1], weeklyOnly ? 0 : 1, true, loading);
  $('scope').textContent = t('plan_usage');
  $('theme-btn').title = t(document.documentElement.dataset.theme === 'dark' ? 'theme_to_light' : 'theme_to_dark');
  $('theme-btn').setAttribute('aria-label', $('theme-btn').title);
  $('plan').textContent = data?.plan || '—';
  $('credits').hidden = data?.balance == null;
  $('credit-label').textContent = t('balance_label');
  $('balance').textContent = data?.balance === 'Unlimited' ? t('unlimited') : data?.balance?.toLocaleString() ?? '';
  $('refresh-btn').textContent = t('view_usage') + ' ↗';
  $('sync-btn').disabled = busy;
  $('sync-btn').title = t('refresh_title');
  $('sync-btn').setAttribute('aria-label',$('sync-btn').title);
  $('sync-btn').classList.toggle('spinning',busy);
  const notice = notices[state?.notice] ? t(notices[state.notice]) : state?.notice;
  const updated = data && t('updated_ago') + ' ' + new Date(data.at).toLocaleString(I18N.code.replace('_','-'), {
    ...(new Date(data.at).toDateString() === new Date().toDateString() ? {} : {month:'short', day:'numeric'}),
    hour:'2-digit', minute:'2-digit'
  });
  $('last-update').textContent = updated || (notice ? '' : t('checking'));
  $('refresh-feedback').textContent = notice || '';
  $('refresh-feedback').hidden = !notice;
}
async function refresh() {
  if (busy) return;
  busy = true;
  render();
  try {
    state = await chrome.runtime.sendMessage('refresh');
  } catch {
    state = {snapshot:state?.snapshot, notice:'Refresh failed. Reopen Codex Quota Monitor Neo to try again.'};
  } finally {
    busy = false;
    render();
  }
}
$('sync-btn').addEventListener('click', refresh);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.state) { state = changes.state.newValue; render(); }
});
setInterval(() => {
  if (!busy && state?.snapshot?.windows.some(w => w.reset && w.reset <= Date.now() && w.reset > state.snapshot.at)) refresh();
  else render();
}, 30000);
async function openPopup() {
  try {
    const saved = await chrome.storage.local.get('state');
    // A worker update may have arrived while the storage read was in flight.
    if (!state) state = saved.state;
  } catch {
    // A live refresh can still recover when the cached value is unavailable.
  }
  if (!state?.snapshot || state.snapshot.windows.some(w => w.reset != null && w.reset <= Date.now() && w.reset > state.snapshot.at)) {
    refresh();
  } else {
    render();
  }
}
// Carry over the old EN/DE choice, then draw in the selected language.
(async () => {
  if (localStorage.getItem('language') === 'de') {
    await chrome.storage.local.set({language: 'de'});
  }
  localStorage.removeItem('language');
  await I18N.load();
  I18N.bindSelect($('language'));
  await openPopup();
})();

