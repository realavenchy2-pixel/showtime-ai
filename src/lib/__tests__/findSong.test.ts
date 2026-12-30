import { describe, expect, it } from 'vitest';

import { whereSongsAre } from '../findSong';

describe('when they came back without a song', () => {
  it('says how to get it out of a text, the way their phone does it', () => {
    expect(whereSongsAre('Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1')).toContain('Save to Files');
    // Chrome on an iPhone opens the same files.
    expect(whereSongsAre('Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0 Mobile/15E148 Safari/604.1')).toContain('Save to Files');
    expect(whereSongsAre('Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Mobile Safari/537.36')).toContain('download it first');
    expect(whereSongsAre('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36')).toContain('this computer');
  });
});
