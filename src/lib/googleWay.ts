// Signing in with Google without leaving the tab. On a computer Google opens a little window and hands the sign-in
// back to the page that opened it. On a phone that window is another tab, the app's own tab goes to sleep behind it,
// and Google's page sits there white with nobody to hand it to. So phones go to Google and come back in one tab.

const LEFT = 'showtime:google';
/** Long enough to type a password and find the other phone with the code on it. */
const AWAY_MS = 20 * 60 * 1000;

/** A phone or a tablet, whatever it says it is. */
export const onPhone = (): boolean => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

/** This device is off to Google. */
export function leaveForGoogle(): void {
  try {
    localStorage.setItem(LEFT, String(Date.now()));
  } catch {
    // Nothing's kept here, and then neither is a sign-in.
  }
}

/** Whether it was this device that left for Google, so nobody can be signed in to somebody else's account with a link. */
export function cameFromGoogle(): boolean {
  try {
    const at = Number(localStorage.getItem(LEFT));
    localStorage.removeItem(LEFT);
    return at > 0 && Date.now() - at < AWAY_MS;
  } catch {
    return false;
  }
}
