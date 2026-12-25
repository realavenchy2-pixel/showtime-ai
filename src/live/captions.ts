// What's being said on a call, as captions: short pages that follow the voice. The words arrive
// before they're said, so the page on screen follows how much voice has actually been heard.

/** Performance cues ("[laughter]") are acted out, never shown or kept. */
export function stripCues(text: string): string {
  return text
    .replace(/\[[a-z ]{2,24}\]/gi, '')
    .replace(/\s+([,.!?;:])/g, '$1')
    .replace(/[ \t]+/g, ' ');
}

export interface CaptionPage {
  text: string;
  /** Characters of the whole line said before this page, and by the end of it. */
  from: number;
  to: number;
}

const MAX_WORDS = 7;
const MAX_CHARS = 34;

/** Splits a line into pages, breaking at the end of a thought where it can. */
export function captionPages(line: string): CaptionPage[] {
  const words = line.trim().split(/\s+/).filter(Boolean);
  const pages: CaptionPage[] = [];
  let now: string[] = [];
  let at = 0;
  const flush = () => {
    if (!now.length) return;
    const text = now.join(' ');
    pages.push({ text, from: at, to: at + text.length });
    at += text.length + 1;
    now = [];
  };
  for (const [i, word] of words.entries()) {
    const long = now.length >= MAX_WORDS || [...now, word].join(' ').length > MAX_CHARS;
    if (now.length && long) flush();
    now.push(word);
    // A sentence ends the page; a comma does when there's enough on it already.
    const left = words.length - i - 1;
    if (/[.!?\u2026]["')]?$/.test(word) || (/[,;:]$/.test(word) && now.length >= 4 && left > 1)) flush();
  }
  flush();
  return pages;
}

/** People say about this many characters a second, not counting the pauses. */
export const CHARS_PER_SEC = 16;

/** Follows one line as it's said. */
export class CaptionClock {
  private line = '';
  private pages: CaptionPage[] = [];
  /** Seconds of voice heard on this line. */
  private voiced = 0;

  /** More of the line came in. */
  add(text: string): void {
    this.line = `${this.line}${stripCues(text)}`;
    this.pages = captionPages(this.line);
  }

  clear(): void {
    this.line = '';
    this.pages = [];
    this.voiced = 0;
  }

  /** Voice was heard for `sec` more. */
  heard(sec: number): void {
    this.voiced += sec;
  }

  get empty(): boolean {
    return this.pages.length === 0;
  }

  /** The page being said right now. */
  now(): string | undefined {
    if (!this.pages.length) return undefined;
    const at = this.voiced * CHARS_PER_SEC;
    // A page that stops at a comma reads better without it.
    return (this.pages.find((x) => at < x.to + 1) ?? this.pages[this.pages.length - 1]).text.replace(/[,;:]$/, '');
  }

  /** About how much of the line has been said, for when the director gets cut off. */
  said(): string {
    const text = this.line.trim();
    const at = this.voiced * CHARS_PER_SEC;
    if (at >= text.length) return text;
    const n = Math.max(0, Math.round(at));
    const cut = text.slice(0, n);
    // Only whole words count as said.
    return /\s/.test(text[n] ?? '') ? cut : cut.slice(0, Math.max(0, cut.lastIndexOf(' '))).trim();
  }

  /** How much of the line is still to be said, 0 to 1. */
  left(): number {
    const n = this.line.trim().length;
    return n ? Math.max(0, 1 - (this.voiced * CHARS_PER_SEC) / n) : 0;
  }

  whole(): string {
    return this.line.replace(/\s+/g, ' ').trim();
  }
}
