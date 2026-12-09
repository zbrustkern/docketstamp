/** Serialized into the initial HTML. Keep this function self-contained and dependency-free. */
export function installIgEarly(words: string[], paths: string[]) {
  const w = window as typeof window & { __dsIg?: { stop: () => void; wake?: () => void; display?: string } };
  const old = w.__dsIg;
  old?.stop();
  const key = 'docketstamp_ig_v1', sessionKey = 'docketstamp_telemetry_session_v1', activityKey = 'docketstamp_session_activity_v2';
  let display = old?.display;
  const id = (prefix: string) => prefix + '_' + crypto.randomUUID();
  const allowed = () => {
    try { return !(navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl &&
      localStorage.getItem('docketstamp_marketing_consent_v1') !== 'denied' && localStorage.getItem('docketstamp_google_measurement_denied_v1') !== '1'; }
    catch { return false; }
  };
  const read = () => { try { return JSON.parse(sessionStorage.getItem(key) || 'null'); } catch { return null; } };
  const save = (state: any) => sessionStorage.setItem(key, JSON.stringify(state));
  const placement = (s: string) => {
    if (['bio_hub_deposit', 'bio_hub_letters'].includes(s)) return true;
    if (!/^[a-z][a-z0-9_-]{0,47}$/.test(s) || /^(https?|www|pi|ch|sess|ord|order|cs|cus|evt|tok)[_-]|[a-f0-9]{24}/.test(s)) return false;
    let dates = 0;
    const rest = s.replace(/(^|[_-])(20\d{2})(-?)(\d\d)\3(\d\d)(?=$|[_-])/g, (raw, prefix, y, _sep, m, d) => {
      const iso = [y,m,d].join('-');
      if (!Number.isFinite(Date.parse(iso)) || new Date(iso).toISOString().slice(0,10) !== iso) return raw;
      dates++; return prefix + 'date';
    });
    const parts = rest.split(/[_-]/);
    if (['ds','re'].includes(parts[0])) {
      parts.shift();
      if (!words.includes(parts[0])) return false;
    }
    return dates <= 1 && !/\d(?:[_-]*\d){6}/.test(rest) && parts.length > 0 &&
      parts.every(p => words.includes(p) || p === 'date' || /^(?:v|cta)?\d{1,4}$/.test(p));
  };
  const clean = (url: URL, content: string) => {
    const q = url.searchParams;
    return [...q].length === 4 && q.getAll('utm_source').length === 1 && q.get('utm_source') === 'instagram' &&
      q.get('utm_medium') === 'organic_social' && q.get('utm_campaign') === 'docketstamp_launch' && q.get('utm_content') === content;
  };
  const observe = () => {
    if (location.pathname !== '/ig' || !allowed()) return null;
    const wrapper = document.querySelector('[data-ig-revision]');
    const revision = wrapper?.getAttribute('data-ig-revision') || '';
    if (!/^r(?:0|[1-9][0-9]{0,9})$/.test(revision)) return null;
    const now = Date.now();
    let state = read();
    const last = Number(sessionStorage.getItem(activityKey));
    let sessionId = sessionStorage.getItem(sessionKey);
    const arrival = clean(new URL(location.href), 'bio_hub') ? 'eligible' : !location.search ? 'bare' : 'other';
    if (!sessionId || now - last >= 1800000) { sessionId = id('sess'); state = null; }
    // Decide the hub session before observations are queued, including a pre-hydration exit.
    const current = JSON.parse(sessionStorage.getItem('docketstamp_current_touch_v2') || 'null')?.snapshot?.currentSession;
    const navigation = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined;
    const restoration = navigation?.type === 'reload' || navigation?.type === 'back_forward';
    const continuity = state?.sessionId === sessionId && state.arrival === arrival && (restoration ||
      arrival === 'eligible' && current?.social?.content === 'bio_hub');
    if (!display && current?.sessionId === sessionId && !continuity) {
      sessionId = id('sess'); state = null;
    }
    sessionStorage.setItem(sessionKey, sessionId);
    sessionStorage.setItem(activityKey, String(now));
    if (!state || state.sessionId !== sessionId) {
      state = { sessionId, arrival: display ? 'other' : arrival, sequence: 0, lastAt: now, startedAt: now, queue: [], accepted: [],
        ...(display ? { displayId: display, revision } : {}) };
    }
    if (!display) {
      display = id('display');
      state.displayId = display; state.revision = revision;
      state.queue.push({ eventId: id('evt'), occurredAt: new Date(now).toISOString(), sessionId,
        eventName: 'ig_hub_viewed', safeProperties: { displayId: display, revision, sequence: 0, arrival: state.arrival } });
      state.queue = state.queue.slice(-100);
      save(state);
      if (w.__dsIg) w.__dsIg.display = display;
    }
    state.lastAt = now; save(state);
    return state;
  };
  const wake = () => w.__dsIg?.wake?.();
  const shown = (event?: PageTransitionEvent) => {
    try {
      if (event?.persisted) { display = undefined; if (w.__dsIg) w.__dsIg.display = undefined; }
      observe(); wake();
    } catch { /* Plain anchors remain functional with storage blocked. */ }
  };
  const click = (event: MouseEvent) => {
    if (event.defaultPrevented || (event.type === 'auxclick' ? event.button !== 1 : event.button !== 0)) return;
    try {
      if (!allowed()) return;
      const anchor = (event.target as Element)?.closest?.('a[data-ig-kind][data-ig-content]') as HTMLAnchorElement | null;
      if (!anchor || !anchor.closest('[data-ig-revision]')) return;
      const kind = anchor.getAttribute('data-ig-kind'), content = anchor.getAttribute('data-ig-content') || '';
      const url = new URL(anchor.href, location.origin);
      if (!['tile','button'].includes(kind || '') || !placement(content) || url.origin !== location.origin || url.hash || !paths.includes(url.pathname) || !clean(url, content)) return;
      if (kind === 'tile' && content.startsWith('bio_hub')) return;
      if (kind === 'button' && !(content === 'bio_hub_letters' && url.pathname === '/letters' || content === 'bio_hub_deposit' && url.pathname === '/send/security-deposit-letter')) return;
      const state = observe();
      if (!state || state.sequence >= 1000000) return;
      const now = Date.now(), revision = anchor.closest('[data-ig-revision]')!.getAttribute('data-ig-revision');
      if (!/^r(?:0|[1-9][0-9]{0,9})$/.test(revision || '')) return;
      const sameTab = !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0 && (!anchor.target || anchor.target === '_self') && !anchor.hasAttribute('download');
      const choice = { navigation: sameTab ? 'same_tab' : 'new_tab', displayId: display, revision, sequence: ++state.sequence, arrival: state.arrival, kind, content, destination: url.pathname };
      state.queue.push({ eventId: id('evt'), occurredAt: new Date(now).toISOString(), sessionId: state.sessionId, eventName: 'ig_hub_selected', safeProperties: choice });
      state.queue = state.queue.slice(-100); state.lastAt = now;
      // Modified and auxiliary activation counts, but never changes this tab's attribution.
      if (sameTab) {
        state.transition = { ...choice, at: now };
        if (!state.pin) state.selection = choice;
      }
      save(state); wake();
    } catch { /* Navigation never depends on observation. */ }
  };
  const consent = () => { try { if (!allowed()) { sessionStorage.removeItem(key); display = undefined; } } catch {} };
  document.addEventListener('click', click, true);
  document.addEventListener('auxclick', click, true);
  document.addEventListener('DOMContentLoaded', shown as EventListener);
  window.addEventListener('pageshow', shown);
  window.addEventListener('docketstamp:marketing-consent-changed', consent);
  const observer = new MutationObserver(() => { if (!display) shown(); });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  w.__dsIg = { display, wake: old?.wake, stop: () => {
    document.removeEventListener('click', click, true); document.removeEventListener('auxclick', click, true);
    document.removeEventListener('DOMContentLoaded', shown as EventListener); window.removeEventListener('pageshow', shown);
    window.removeEventListener('docketstamp:marketing-consent-changed', consent); observer.disconnect();
  } };
  shown();
}
