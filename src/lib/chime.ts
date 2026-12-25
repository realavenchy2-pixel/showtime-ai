// The ding when something the artist is waiting on comes back. The web app plays it and can put it in
// the system's notifications; the phone app only shows the banner for now. Same exports as chime.web.ts.

export function chime(): void {}

/** This device can also notify them outside the app, and hasn't been asked yet. */
export function canAskToNotify(): boolean {
  return false;
}

export async function askToNotify(): Promise<boolean> {
  return false;
}

/** Tells them outside the app, when they said that's okay and they're not looking at it. */
export function notifyOutside(_title: string, _onOpen: () => void): void {}
