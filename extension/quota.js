function number(value) {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function readWindow(raw, now) {
  if (!raw) return null;
  let used = number(raw.used_percent);
  if (used === null) {
    const remaining = number(raw.remaining_percent);
    if (remaining !== null) used = 100 - remaining;
  }
  if (used === null || used < 0 || used > 100) return null;
  const stamp = number(raw.reset_at);
  const delay = number(raw.reset_after_seconds);
  const reset = stamp > 0 ? stamp * 1000 : delay !== null && delay >= 0 ? now + delay * 1000 : null;
  return {used, reset, duration: number(raw.limit_window_seconds)};
}

export function readQuota(data, now = Date.now()) {
  const limits = data?.rate_limit;
  const windows = [limits?.primary_window, limits?.secondary_window]
    .map(raw => readWindow(raw, now)).filter(Boolean);
  windows.sort((a, b) => (a.duration ?? Infinity) - (b.duration ?? Infinity));
  const balance = data?.credits?.unlimited ? 'Unlimited' : number(data?.credits?.balance);
  if (!windows.length && balance === null) return null;
  return {windows, balance, plan: typeof data.plan_type === 'string' ? data.plan_type : '', at: now};
}

export function windowName(window, index) {
  if (window.duration === 18000) return 'Current session · 5 hours';
  if (window.duration === 604800) return 'Weekly · 7 days';
  if (window.duration > 0 && window.duration % 86400 === 0) return (window.duration / 86400) + '-day window';
  if (window.duration > 0 && window.duration % 3600 === 0) return (window.duration / 3600) + '-hour window';
  return 'Usage window ' + (index + 1);
}

export function percentage(value) {
  return new Intl.NumberFormat(undefined, {maximumFractionDigits: 2}).format(value) + '%';
}

export function resetLabel(stamp, now = Date.now()) {
  if (stamp === null) return 'Reset time unavailable';
  if (stamp <= now) return 'Awaiting new window';
  const minutes = Math.ceil((stamp - now) / 60000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes / 60) % 24;
  const parts = [days && days + 'd', hours && hours + 'h', minutes % 60 && minutes % 60 + 'm'];
  return 'Resets in ' + parts.filter(Boolean).join(' ');
}
