import { describe, expect, it } from 'vitest';

import { CaptionClock, captionPages, CHARS_PER_SEC, stripCues } from '../captions';

describe('captions on a call', () => {
  it('never shows the acting cues', () => {
    expect(stripCues('[surprised] Wait, hold on. [laughter] That lamp?').trim()).toBe('Wait, hold on. That lamp?');
    // Something that isn't a cue stays.
    expect(stripCues('Scene [2]')).toBe('Scene [2]');
  });

  it('keeps pages short and breaks where a person would', () => {
    const line = "Nah, hold on. That wall behind you is doing nothing for us, so take two steps left and give me the window.";
    const pages = captionPages(line);
    expect(pages[0].text).toBe('Nah, hold on.');
    for (const p of pages) {
      expect(p.text.length).toBeLessThanOrEqual(34);
      expect(line).toContain(p.text);
    }
    // Every word is there, once, in order.
    expect(pages.map((p) => p.text).join(' ')).toBe(line);
    expect(pages[1].from).toBe(pages[0].to + 1);
  });

  it('follows the voice, not the clock, and knows about how much was said when cut off', () => {
    const clock = new CaptionClock();
    expect(clock.now()).toBeUndefined();
    clock.add('[playful] First thing. ');
    clock.add('Then we go outside and shoot the hook.');
    expect(clock.now()).toBe('First thing.');
    // A pause moves nothing; more voice does.
    clock.heard(20 / CHARS_PER_SEC);
    expect(clock.now()).toContain('Then we go');
    expect(clock.said()).toBe('First thing. Then we');
    clock.heard(60);
    expect(clock.said()).toBe('First thing. Then we go outside and shoot the hook.');
    expect(clock.now()).toBe(captionPages(clock.whole()).at(-1)!.text);
    clock.clear();
    expect(clock.empty).toBe(true);
  });
});
