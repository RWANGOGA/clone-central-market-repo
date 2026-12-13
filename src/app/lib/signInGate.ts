/**
 * What a shopper was doing when they were asked to sign in.
 *
 * Only account holders can use the basket, so tapping "add" while signed out
 * sends the shopper to sign in. This remembers where they were and what they
 * tapped, so signing in (or creating an account) brings them straight back with
 * the item in their basket instead of dropping them on their profile.
 *
 * sessionStorage: it belongs to this tab and is gone when the tab closes.
 */
const KEY = 'mk_sign_in_intent';

export type SignInIntent = {
  /** Path to return to after signing in, e.g. "/product/6". */
  returnTo: string;
  /** The item they were adding, added for them once they are signed in. */
  add?: { productId: number; quantity: number; name?: string };
  /** Shown on the sign-in page, e.g. why the last session ended. */
  note?: string;
};

export function rememberIntent(intent: SignInIntent): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(intent));
  } catch {
    // Storage disabled: they sign in and carry on from the profile page.
  }
}

export function peekIntent(): SignInIntent | null {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SignInIntent;
    // Only ever a path inside this site, never an absolute URL.
    if (typeof parsed.returnTo !== 'string' || !parsed.returnTo.startsWith('/') || parsed.returnTo.startsWith('//')) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** Where to go after signing in; the pending item stays for the cart to add. */
export function takeReturnPath(): string | null {
  const intent = peekIntent();
  if (!intent) return null;
  if (intent.add) rememberIntent({ returnTo: intent.returnTo, add: intent.add });
  else clearIntent();
  return intent.returnTo;
}

/** The item to add now that the shopper is signed in, removed once read. */
export function takePendingAdd(): SignInIntent['add'] | null {
  const intent = peekIntent();
  if (!intent?.add) return null;
  clearIntent();
  return intent.add;
}

export function clearIntent(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}
