import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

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

  it('goes to the finished side while the clip still has most of its time left', () => {
    const { rawSec } = /rawSec: (?<rawSec>[\d.]+),/.exec(read('src/lib/examples.ts'))!.groups!;
    expect(Number(rawSec)).toBeGreaterThan(1);
    expect(Number(rawSec)).toBeLessThan(2.5);
    expect(statSync(join(root, 'assets/hero/flash.mp4')).size).toBeLessThan(800_000);
  });
});
