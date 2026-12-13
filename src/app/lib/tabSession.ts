import { apiUrl } from './apiBase';

/**
 * Closing the last tab signs you out.
 *
 * Browsers do not say when a tab closes, and an unload request is dropped as
 * often as it is sent (and also fires on every reload). So this works the
 * other way round: when the app starts, it decides whether this is a reload of
 * a tab that was already open, another tab opened beside a live one, or a
 * fresh visit after every tab was closed. Only the last one ends the session.
 *
 *  - sessionStorage survives a reload but dies with its tab, so a marker in it
 *    means "this tab was already open".
 *  - Without the marker, the tab asks the others over a BroadcastChannel. Any
 *    open tab of the app answers, and this tab joins the session.
 *  - Nobody answers: every tab was closed. If this browser was signed in, the
 *    leftover session is ended on the server before anything is shown.
 *
 * The cookies are browser-session cookies and the server ends idle sessions as
 * well (api/src/lib/sessionPolicy.ts); this covers closing the tab while the
 * browser keeps running, which neither of those catches.
 */

const TAB_MARK = 'mk_tab_open';
const SIGNED_IN = 'mk_signed_in';
const CHANNEL = 'mk-tabs';
const ASK_MS = 250;

export type SignedInKind = 'customer' | 'staff';

function readKinds(): SignedInKind[] {
  try {
    const raw = window.localStorage.getItem(SIGNED_IN);
    return raw ? (JSON.parse(raw) as SignedInKind[]).filter((k) => k === 'customer' || k === 'staff') : [];
  } catch {
    return [];
  }
}

function writeKinds(kinds: SignedInKind[]) {
  try {
    if (kinds.length) window.localStorage.setItem(SIGNED_IN, JSON.stringify([...new Set(kinds)]));
    else window.localStorage.removeItem(SIGNED_IN);
  } catch {
    /* storage disabled: the server-side rules still apply */
  }
}

/** Call on every successful sign-in, so a later fresh visit knows to end it. */
export function markSignedIn(kind: SignedInKind) {
  writeKinds([...readKinds(), kind]);
}

/** Call on sign-out, so a fresh visit does not send a pointless request. */
export function markSignedOut(kind: SignedInKind) {
  writeKinds(readKinds().filter((k) => k !== kind));
}

let channel: BroadcastChannel | null = null;

/** Answer other tabs asking whether the app is still open somewhere. */
function listen() {
  if (channel || typeof BroadcastChannel === 'undefined') return;
  channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (event) => {
    if (event.data === 'anyone-open?') channel?.postMessage('open');
  };
}

function askOtherTabs(): Promise<boolean> {
  if (typeof BroadcastChannel === 'undefined') return Promise.resolve(true);
  return new Promise((resolve) => {
    const asker = new BroadcastChannel(CHANNEL);
    const timer = window.setTimeout(() => {
      asker.close();
      resolve(false);
    }, ASK_MS);
    asker.onmessage = (event) => {
      if (event.data !== 'open') return;
      window.clearTimeout(timer);
      asker.close();
      resolve(true);
    };
    asker.postMessage('anyone-open?');
  });
}

async function endLeftoverSessions(kinds: SignedInKind[]) {
  const calls: Promise<unknown>[] = [];
  const post = (path: string) =>
    fetch(apiUrl(path), { method: 'POST', credentials: 'include' }).catch(() => undefined);
  if (kinds.includes('customer')) calls.push(post('/api/customers/session'));
  if (kinds.includes('staff')) calls.push(post('/api/admin/logout'));
  await Promise.all(calls);
  writeKinds([]);
}

let ready: Promise<void> | null = null;

/**
 * Resolves once any session left behind by closed tabs has been ended. Every
 * "who is signed in?" check waits for this, so a fresh visit never flashes the
 * previous person's account.
 */
export function tabSessionReady(): Promise<void> {
  if (ready) return ready;
  ready = (async () => {
    if (typeof window === 'undefined') return;
    let reopened = false;
    try {
      reopened = window.sessionStorage.getItem(TAB_MARK) === '1';
    } catch {
      reopened = true; // storage disabled: leave sessions to the server rules
    }

    if (!reopened) {
      const kinds = readKinds();
      if (kinds.length && !(await askOtherTabs())) await endLeftoverSessions(kinds);
    }

    try {
      window.sessionStorage.setItem(TAB_MARK, '1');
    } catch {
      /* ignore */
    }
    listen();
  })();
  return ready;
}
