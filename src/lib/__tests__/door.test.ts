import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { MADE_BY } from '../founder';

const root = join(__dirname, '../../..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');

/** The first word of every address the app has a page for. */
function pages(dir = join(root, 'src/app')): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name.startsWith('(')) return pages(join(dir, name));
    if (/^[_+[]/.test(name) || name.startsWith('index')) return [];
    return [statSync(join(dir, name)).isDirectory() ? `${name}/` : name.replace(/(\.web)?\.tsx$/, '')];
  });
}

describe('the front door', () => {
  const build = read('scripts/postbuild-web.mjs');

  it('shows its picture while the app loads only on the pages that are it', () => {
    const rooms = JSON.parse(/const rooms = (\[.*?\]);/.exec(build)![1].replace(/'/g, '"')) as string[];
    // A word that isn't a page is a director's name, and that's the front door too. A page with more after it
    // (/project/...) never gets the picture.
    const elsewhere = pages().filter((p) => !p.endsWith('/') && p !== 'welcome' && p !== 'preview');
    expect([...rooms].sort()).toEqual([...new Set(elsewhere)].sort());
  });

  it('loads the picture where the clip is going to be, under the same shade, so nothing moves or gets darker when the app takes over', () => {
    const { keep } = /keep: '(?<keep>[^']+)',/.exec(read('src/lib/examples.ts'))!.groups!;
    expect(build).toContain(`object-position: ${keep};`);
    // The shade over the whole phone screen is the first one after the clip that fills it.
    const [, door] = read('src/components/FrontDoor.tsx').split('<Flash style={StyleSheet.absoluteFill} onSide={setSide} />\n          {/*');
    const [, colors, stops] = /<LinearGradient colors=\{\[([^\]]+)\]\} locations=\{\[([^\]]+)\]\}/.exec(door)!;
    const shades = [...colors.matchAll(/rgba\([^)]+\)/g)].map(([shade]) => shade);
    const at = stops.split(',').map((stop) => Math.round(Number(stop) * 100));
    const [, loading] = /background: linear-gradient\((.+)\); \}/.exec(build)!;
    // The first and the last stop are the edges, so the page leaves them out.
    expect(loading).toBe(shades.map((shade, i) => (at[i] === 0 || at[i] === 100 ? shade : `${shade} ${at[i]}%`)).join(', '));
  });

  it('says what it is and what it costs to anything that reads it without running it, at the prices that are charged', () => {
    const [, plain] = /const plain = `([\s\S]+?)`;/.exec(build)!;
    for (const said of ['${PRICES.hook}', '${PRICES.video}', 'is free', 'No subscription']) expect(plain).toContain(said);
    // No number typed by hand: they come from where the server charges from.
    expect(plain.replace(/\$\$\{/g, '')).not.toMatch(/\$\d/);
    // The same first line somebody sees when the app opens.
    expect(read('src/components/FrontDoor.tsx').replace(/\s+/g, ' ')).toContain('Drop your song. Do one take.');
    expect(plain).toContain('Drop your song. Do one take. Post a music video.');
    expect(plain).toContain(MADE_BY);
  });

  it("knows somebody new by the same key the app saves under", () => {
    const key = /const KEY = '([^']+)'/;
    expect(key.exec(build)![1]).toBe(key.exec(read('src/engine/store.ts'))![1]);
  });

  it('has every font the phone app has, small enough to come with the page', () => {
    const names = (code: string) => [...new Set(code.match(/\b(Sora|Inter)_\d{3}\w+/g))].sort();
    const web = names(read('src/theme/fonts.web.ts'));
    expect(web).toEqual(names(read('src/theme/fonts.ts')));
    for (const name of web) expect(statSync(join(root, `assets/fonts/${name}.woff2`)).size).toBeLessThan(45_000);
  });

  it('goes to the finished side while the clip still has half of its time left', () => {
    const { rawSec } = /rawSec: (?<rawSec>[\d.]+),/.exec(read('src/lib/examples.ts'))!.groups!;
    expect(Number(rawSec)).toBeGreaterThan(1);
    expect(Number(rawSec)).toBeLessThan(2.5);
    expect(statSync(join(root, 'assets/hero/flash.mp4')).size).toBeLessThan(800_000);
  });
});
