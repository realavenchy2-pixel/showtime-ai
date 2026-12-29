// The camera and the mic, from the browser's side: whether it's about to stop everything and ask, and how somebody
// who said no turns them back on. Every browser hides that in a different place.

/** The one line under the question, before it's asked. */
export const WHY = "Tap Allow: the camera's for your take, and the mic only lines it up with your song.";
/** The same when the director's on the line and hears them too. */
export const whyFor = (name: string): string => `Tap Allow, so ${name} can see your light and hear you.`;
/** Long enough to read why before the browser's own question covers it. */
export const WHY_MS = 1300;

let allowed = false;
/** They said yes on this page already, so it won't ask again while it's open. */
export const cameraAllowed = (): void => void (allowed = true);

/** Whether the browser is about to ask. One that won't say gets the line anyway. */
export async function willAsk(): Promise<boolean> {
  if (allowed) return false;
  try {
    const states = await Promise.all((['camera', 'microphone'] as PermissionName[]).map((name) => navigator.permissions.query({ name })));
    return states.some((s) => s.state === 'prompt');
  } catch {
    return true;
  }
}

/** Says why, when it's going to be asked. `say` puts the line up. Resolves when it's time to ask. */
export async function sayWhy(say: () => void): Promise<void> {
  if (!(await willAsk())) return;
  say();
  await new Promise((resolve) => setTimeout(resolve, WHY_MS));
}

/** They said no: how to turn it back on here, in a line. The button under it asks again. */
export function howToAllow(ua: string): string {
  if (/iPhone|iPad|iPod/i.test(ua)) {
    // On an iPhone every browser but Safari gets the camera from the phone's own settings.
    const other = /CriOS/i.test(ua) ? 'Chrome' : /FxiOS/i.test(ua) ? 'Firefox' : /EdgiOS/i.test(ua) ? 'Edge' : undefined;
    return other
      ? `Open your iPhone's Settings, tap ${other}, turn on Camera and Microphone, then try again.`
      : "Try again and tap Allow. If it doesn't ask, tap the button left of the address, then the website's settings, and allow Camera and Microphone.";
  }
  if (/Android/i.test(ua)) return 'Tap the icon left of the address, then Permissions, turn on Camera and Microphone, and try again.';
  return 'Click the icon left of the address, allow the camera and the microphone, then try again.';
}
