import { create } from 'zustand';

// Talking to the director, on or off. On by default. Off is for anyone who can't talk or doesn't want
// to: nothing rings, nothing speaks, and the director writes everything in the chat instead.

const KEY = 'showtime:talking';

function saved(): boolean {
  try {
    return typeof localStorage === 'undefined' || localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
}

const useStore = create<{ on: boolean }>(() => ({ on: saved() }));

export function useTalking(): boolean {
  return useStore((s) => s.on);
}

export function isTalking(): boolean {
  return useStore.getState().on;
}

export function setTalking(on: boolean): void {
  useStore.setState({ on });
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    // Kept for this visit only.
  }
}
