import { cashAt, chance, counted, dollars, farTo, GAME_MODES, momentAt, MOST_HEAT, whereAt, type GameMap, type GameMoment, type GameScreen, type GameText } from '@/engine/game';
import type { GameMode } from '@/engine/types';
import { color } from '@/theme/tokens';

// Draws the screen of a game snippet over the finished picture. The way a new game does it, that's mostly nothing: a
// see-through map in the corner with the way there on it, and everything else only while it has something to say. A
// text comes in, the name of the place they just got to, money when there's money, heat when it changes, the song on
// the radio once. The picture is drawn without any of it, so the words are always sharp and spelled right, they land
// on the beat, and turning it off or changing a word costs nothing.
//
// It's ours: our own city and names on the map, our lettering, Showtime's pink for the way there, and nothing in it is
// copied from a game that exists. Upright, all of it stays above the hero, clear of the lyrics and of where TikTok and
// Reels put their own buttons and words.

type G = CanvasRenderingContext2D;
type Box = { x: number; y: number; w: number; h: number };

const dark = (a: number) => `rgba(7,7,10,${a.toFixed(3)})`;
const light = (a: number) => `rgba(255,255,255,${a.toFixed(3)})`;
const pink = (a: number) => `rgba(250,26,85,${a.toFixed(3)})`;
/** What the city's drawn in on the map, and a phone's own page. It's part of the picture, like the streets are: worn, pale and see-through, not the app's colors. */
const PAPER = {
  land: 'rgba(208,209,202,0.78)',
  built: 'rgba(88,96,104,0.2)',
  park: 'rgba(116,154,124,0.42)',
  water: 'rgba(98,140,156,0.62)',
  street: 'rgba(251,249,243,0.7)',
  avenue: 'rgba(251,249,243,0.88)',
  line: 'rgba(212,186,128,0.9)',
  text: 'rgba(244,241,233,0.96)',
};
/** Whoever's texting has a color of their own. */
const FACES = ['#6F8A78', '#7D7399', '#A07C54', '#56798C', '#94626B'];

const sora = (weight: 600 | 700, px: number) => `${weight} ${px.toFixed(1)}px ${weight === 700 ? 'Sora_700Bold' : 'Sora_600SemiBold'}, Sora, sans-serif`;
const inter = (weight: 500 | 600, px: number) => `${weight} ${px.toFixed(1)}px ${weight === 600 ? 'Inter_600SemiBold' : 'Inter_500Medium'}, Inter, system-ui, sans-serif`;
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const easeOut = (u: number) => 1 - (1 - clamp(u)) ** 3;
/** How much of something is up at `t`, coming in and going out. */
const shown = (t: number, at: number, until: number, into = 0.22, out = 0.18) => Math.min(easeOut((t - at) / into), clamp((until - t) / out));

const upright = (w: number, h: number) => w / h < 0.7;
/** The top of the frame the screen sits in, as a share of its height. Only this much gets drawn for every frame. */
export const hudShare = (w: number, h: number): number => (upright(w, h) ? 0.4 : 0.64);

/** Where everything sits. The apps put their own words across the very top. */
function places(w: number, h: number) {
  const s = Math.min(w, h);
  const [left, top] = upright(w, h) ? [w * 0.055, h * 0.1] : [w * 0.035, h * 0.055];
  const tab = s * 0.054;
  const map: Box = { x: left, y: top + tab, w: s * 0.42, h: s * 0.236 };
  return { s, left, right: w - left, tab, map, under: map.y + map.h };
}

/** Words that read over any picture: an edge you don't notice, and a little shade behind them. */
function say(g: G, text: string, x: number, y: number, font: string, px: number, fill: string, align: CanvasTextAlign = 'left'): void {
  g.font = font;
  g.textAlign = align;
  g.textBaseline = 'alphabetic';
  g.fillStyle = fill;
  g.shadowColor = dark(0.6);
  g.shadowOffsetY = px * 0.03;
  g.shadowBlur = px * 0.42;
  g.fillText(text, x, y);
  g.shadowBlur = px * 0.1;
  g.fillText(text, x, y);
  g.shadowColor = dark(0);
  g.shadowBlur = 0;
  g.shadowOffsetY = 0;
}

/** Two lines about as long as each other, so no word's left standing by itself. One line when it fits. */
function pair(g: G, text: string, wide: number): string[] {
  const words = text.split(' ');
  if (words.length < 2 || g.measureText(text).width <= wide) return [text];
  const ways = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')]);
  const long = (lines: string[]) => Math.max(...lines.map((l) => g.measureText(l).width));
  return ways.reduce((best, way) => (long(way) < long(best) ? way : best));
}

/** Words in as few lines as fit, `most` at the outside. */
function wrap(g: G, text: string, wide: number, most: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(' ')) {
    const last = lines[lines.length - 1];
    if (last !== undefined && g.measureText(`${last} ${word}`).width <= wide) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines.length > most ? [...lines.slice(0, most - 1), lines.slice(most - 1).join(' ')] : lines;
}

function cut(g: G, text: string, wide: number): string {
  if (g.measureText(text).width <= wide) return text;
  let n = text.length;
  while (n > 1 && g.measureText(`${text.slice(0, n)}…`).width > wide) n -= 1;
  return `${text.slice(0, n).trimEnd()}…`;
}

/** `r`: one for every corner, or each one from the top left around. */
function rounded(g: G, { x, y, w, h }: Box, r: number | [number, number, number, number]): void {
  const [a, b, c, d] = Array.isArray(r) ? r : [r, r, r, r];
  g.beginPath();
  g.moveTo(x + a, y);
  g.arcTo(x + w, y, x + w, y + h, b);
  g.arcTo(x + w, y + h, x, y + h, c);
  g.arcTo(x, y + h, x, y, d);
  g.arcTo(x, y, x + w, y, a);
  g.closePath();
}

function disc(g: G, x: number, y: number, r: number, fill: string): void {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fillStyle = fill;
  g.fill();
}

function diamond(g: G, x: number, y: number, r: number, fill: string): void {
  g.beginPath();
  g.moveTo(x, y - r);
  g.lineTo(x + r, y);
  g.lineTo(x, y + r);
  g.lineTo(x - r, y);
  g.closePath();
  g.fillStyle = fill;
  g.fill();
}

// ---------- The map ----------

/** Blocks across where they are: the faster they go, the farther it sees. */
const VIEW: Record<GameMode, number> = { scene: 3.6, foot: 3.4, drive: 4.2, stunt: 4.5, chase: 4.7, sky: 5, fight: 3.2 };
/** How far out there's anything to draw, in blocks: the far corners of the widest map, whichever way it's turned. */
const REACH = 6;
/** It lies back like a page on a dashboard: how much smaller it gets with every block, and how flat it lies. */
const LEAN = 0.17;
const FLAT = 0.8;
/** Streets bend a little: nobody lives on graph paper. */
const BEND = [0.24, 0.9, 0.22, 0.8] as const;

type Point = [number, number];

/** The page they're on: from a corner of the city to a spot on the map, with them in the middle and ahead at the top. */
function pageOf(game: GameScreen, map: GameMap, t: number, box: Box) {
  const here = whereAt(game, map, t);
  const [a, b] = [(game.seed % 97) / 15, (game.seed % 89) / 14];
  const [wideX, oftenX, wideY, oftenY] = BEND;
  const bent = (x: number, y: number): Point => [x + wideX * Math.sin(oftenX * y + a), y + wideY * Math.sin(oftenY * x + b)];
  // A street that bends turns them with it.
  const facing = (here.turn * Math.PI) / 2;
  const [ax, ay] = [Math.sin(facing), -Math.cos(facing)];
  const bentX = ax + wideX * oftenX * Math.cos(oftenX * here.y + a) * ay;
  const bentY = ay + wideY * oftenY * Math.cos(oftenY * here.x + b) * ax;
  const turned = -Math.atan2(bentX, -bentY);
  const [sin, cos] = [Math.sin(turned), Math.cos(turned)];
  const [hx, hy] = bent(here.x, here.y);
  const px = box.w / VIEW[momentAt(game, t).mode];
  const at = { x: box.x + box.w / 2, y: box.y + box.h * 0.74 };
  const spot = ([x, y]: Point): Point => {
    const [dx, dy] = [x - hx, y - hy];
    const back = dx * sin + dy * cos;
    const deep = Math.max(0.3, 1 - back * LEAN);
    return [at.x + ((dx * cos - dy * sin) * px) / deep, at.y + (back * px * FLAT) / deep];
  };
  return { here, at, bent, spot, north: Math.atan2(sin, cos) };
}
type Page = ReturnType<typeof pageOf>;

/** A strip of road from one corner to another, as wide as `half` each side, lying on the page. */
function strip(path: Path2D | G, page: Page, a: Point, b: Point, half: number, pieces: number): void {
  let from = page.bent(...a);
  for (let i = 1; i <= pieces; i++) {
    const to = page.bent(a[0] + ((b[0] - a[0]) * i) / pieces, a[1] + ((b[1] - a[1]) * i) / pieces);
    const long = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
    const [ux, uy] = [((to[0] - from[0]) / long) * half, ((to[1] - from[1]) / long) * half];
    // A little past both ends, so corners are filled in.
    const around: Point[] = [
      [from[0] - ux - uy, from[1] - uy + ux],
      [to[0] + ux - uy, to[1] + uy + ux],
      [to[0] + ux + uy, to[1] + uy - ux],
      [from[0] - ux + uy, from[1] - uy - ux],
    ];
    around.forEach((p, n) => (n ? path.lineTo(...page.spot(p)) : path.moveTo(...page.spot(p))));
    path.closePath();
    from = to;
  }
}

/** The way there, with its corners rounded off the way they'd be driven. */
function drawWay(page: Page, way: Point[], half: number): Path2D {
  const line: Point[] = [];
  way.forEach((p, i) => {
    const [was, next] = [way[i - 1], way[i + 1]];
    const [far, on] = [was ? Math.hypot(p[0] - was[0], p[1] - was[1]) : 0, next ? Math.hypot(next[0] - p[0], next[1] - p[1]) : 0];
    const turns = was && next && Math.abs((p[0] - was[0]) * (next[1] - p[1]) - (p[1] - was[1]) * (next[0] - p[0])) > 1e-3;
    const round = turns ? Math.min(0.3, far / 2, on / 2) : 0;
    const back = (u: number): Point => (was && far ? [p[0] - ((p[0] - was[0]) * u) / far, p[1] - ((p[1] - was[1]) * u) / far] : p);
    const ahead = (u: number): Point => (next && on ? [p[0] + ((next[0] - p[0]) * u) / on, p[1] + ((next[1] - p[1]) * u) / on] : p);
    // Along the straight, often enough to follow a street that bends.
    for (let u = far / 2; was && u > round + 0.2; u -= 0.3) line.push(back(u));
    if (!round) line.push(p);
    else {
      const [a, b] = [back(round), ahead(round)];
      for (const u of [0, 0.25, 0.5, 0.75, 1]) line.push([0, 1].map((k) => (1 - u) ** 2 * a[k] + 2 * u * (1 - u) * p[k] + u * u * b[k]) as Point);
    }
    for (let u = round + 0.3; next && u < on / 2; u += 0.3) line.push(ahead(u));
  });
  const bent = line.map((p) => page.bent(...p));
  const [left, right]: Point[][] = [[], []];
  bent.forEach((p, i) => {
    const [a, b] = [bent[Math.max(0, i - 1)], bent[Math.min(bent.length - 1, i + 1)]];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (long < 1e-6) return;
    const [nx, ny] = [(-(b[1] - a[1]) / long) * half, ((b[0] - a[0]) / long) * half];
    left.push(page.spot([p[0] + nx, p[1] + ny]));
    right.push(page.spot([p[0] - nx, p[1] - ny]));
  });
  const path = new Path2D();
  [...left, ...right.reverse()].forEach((p, i) => (i ? path.lineTo(...p) : path.moveTo(...p)));
  path.closePath();
  return path;
}

/** The streets, their blocks and the water. */
function drawCity(g: G, game: GameScreen, map: GameMap, page: Page, box: Box): void {
  const { seed } = game;
  const { x, y } = page.here;
  const [left, right, top, bottom] = [Math.floor(x - REACH), Math.ceil(x + REACH), Math.floor(y - REACH), Math.ceil(y + REACH)];
  /** Close enough to the map to be on it. */
  const near = (wx: number, wy: number) => {
    const [px, py] = page.spot(page.bent(wx, wy));
    const room = box.w * 0.34;
    return px > box.x - room && px < box.x + box.w + room && py > box.y - room && py < box.y + box.h + room;
  };
  const [built, park, small, big, middle] = Array.from({ length: 5 }, () => new Path2D());
  for (let bx = left; bx < right; bx++) {
    for (let by = top; by < bottom; by++) {
      if (bx + 0.5 > map.shore || !near(bx + 0.5, by + 0.5)) continue;
      const kind = chance(seed, bx * 3 + 1, by * 5 + 2);
      if (kind < 0.34) continue;
      const green = kind > 0.84;
      const [inX, inY] = green ? [0.1, 0.1] : [0.17 + 0.2 * chance(seed, bx, by * 7), 0.17 + 0.2 * chance(seed, bx * 7, by)];
      const around: Point[] = [[bx + inX, by + inY], [bx + 1 - inX, by + inY], [bx + 1 - inX, by + 1 - inY], [bx + inX, by + 1 - inY]];
      const path = green ? park : built;
      around.forEach((p, n) => (n ? path.lineTo(...page.spot(page.bent(...p))) : path.moveTo(...page.spot(page.bent(...p)))));
      path.closePath();
    }
  }
  const avenue = (n: number) => ((n % 4) + 4) % 4 === seed % 4;
  for (let sx = left; sx <= right; sx++) {
    for (let sy = top; sy <= bottom; sy++) {
      for (const [way, dx, dy] of [['h', 1, 0], ['v', 0, 1]] as const) {
        if (sx + dx > map.shore + 0.3 || !near(sx + dx / 2, sy + dy / 2)) continue;
        const main = way === 'h' ? avenue(sy) : avenue(sx);
        if (!main && !map.streets.has(`${way}:${sx}:${sy}`) && chance(seed, sx * 2 + dx, sy * 2 + dy + 40) < 0.3) continue;
        strip(main ? big : small, page, [sx, sy], [sx + dx, sy + dy], main ? 0.13 : 0.06, 2);
        if (main) strip(middle, page, [sx, sy], [sx + dx, sy + dy], 0.028, 2);
      }
    }
  }
  // The water, with a shoreline that isn't ruled.
  if (map.shore < right) {
    g.beginPath();
    g.moveTo(...page.spot([right + 2, top - 1]));
    for (let wy = top - 1; wy <= bottom + 1; wy += 0.5) g.lineTo(...page.spot(page.bent(map.shore + 0.3 + Math.sin(wy * 1.3 + seed) * 0.22, wy)));
    g.lineTo(...page.spot([right + 2, bottom + 1]));
    g.closePath();
    g.fillStyle = PAPER.water;
    g.fill();
  }
  for (const [path, fill] of [[built, PAPER.built], [park, PAPER.park], [small, PAPER.street], [big, PAPER.avenue], [middle, PAPER.line]] as const) {
    g.fillStyle = fill;
    g.fill(path);
  }
}

/** Where they are, the way to where they're going and how far that is, and who's after them. It turns with them, and up is ahead. */
function drawMap(g: G, game: GameScreen, map: GameMap, t: number, box: Box): void {
  const page = pageOf(game, map, t, box);
  const { here, at } = page;
  const m = momentAt(game, t);
  const beat = game.bar / 4;
  const along = (t - game.moments[0].start) / beat;
  const pulse = Math.max(0, 1 - (along % 1) / 0.55);
  const one = box.w * 0.01;
  const r = one * 3.6;

  g.save();
  rounded(g, box, r);
  g.clip();
  g.fillStyle = PAPER.land;
  g.fillRect(box.x, box.y, box.w, box.h);
  drawCity(g, game, map, page, box);

  // The way there. It starts a little ahead of them, so they're never standing on it.
  const way: Point[] = [[here.x, here.y]];
  for (let i = here.i + 1; i <= Math.max(here.i + 1, m.goal) && i < map.way.length; i++) {
    const [was, { x, y }] = [way[way.length - 1], map.way[i]];
    if (Math.abs(x - was[0]) + Math.abs(y - was[1]) > 0.001) way.push([x, y]);
  }
  const fade = g.createRadialGradient(at.x, at.y, one * 6, at.x, at.y, one * 15);
  fade.addColorStop(0, pink(0));
  fade.addColorStop(1, pink(1));
  g.fillStyle = fade;
  if (way.length > 1) g.fill(drawWay(page, way, 0.048));

  // Everybody who's after them: some behind, some cutting in from the side.
  const flash = Math.floor(along * 4) % 2 === 0;
  for (let k = 0; k < m.heat; k++) {
    const late = whereAt(game, map, t - game.bar * (0.16 + 0.13 * k));
    const next = map.way[Math.min(map.way.length - 1, here.i + 1 + (k % 2))];
    const off = (k % 4 < 2 ? 1 : -1) * (2.1 - 1.5 * ((along / 4) % 1));
    const sideways = Math.abs(Math.round(next.turn)) % 2 === 1;
    const [x, y] = page.spot(page.bent(...(k % 2 ? ([next.x + (sideways ? 0 : off), next.y + (sideways ? off : 0)] as Point) : ([late.x, late.y] as Point))));
    disc(g, x, y, one * 2.3, dark(0.5));
    disc(g, x, y, one * 1.8, flash === (k % 2 === 0) ? color.accent : color.chalk);
  }
  g.restore();

  // Where it ends. Past the edge, it waits on the edge.
  const goal = map.way[Math.min(map.way.length - 1, m.goal)];
  const [gx, gy] = page.spot(page.bent(goal.x, goal.y));
  const inset = one * 2;
  const [x, y] = [Math.max(box.x + inset, Math.min(box.x + box.w - inset, gx)), Math.max(box.y + inset, Math.min(box.y + box.h - inset, gy))];

  // Which way is north, on the edge, unless that's where they're going.
  const [mx, my] = [box.x + box.w / 2, box.y + box.h / 2];
  const [nx, ny] = [Math.sin(page.north), -Math.cos(page.north)];
  const edge = Math.min(box.w / 2 / Math.max(1e-6, Math.abs(nx)), box.h / 2 / Math.max(1e-6, Math.abs(ny)));
  if (Math.hypot(mx + nx * edge - x, my + ny * edge - y) > one * 8) {
    disc(g, mx + nx * edge, my + ny * edge, one * 2.7, dark(0.78));
    g.font = inter(600, one * 3.5);
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.fillStyle = color.chalk;
    g.fillText('N', mx + nx * edge, my + ny * edge + one * 1.25);
  }
  disc(g, x, y, one * (4.6 + 2.2 * pulse), pink(0.3 * pulse));
  disc(g, x, y, one * 4.6, color.chalk);
  disc(g, x, y, one * 3.9, color.accent);
  diamond(g, x, y, one * 1.9, color.chalk);

  // Them.
  disc(g, at.x, at.y, one * 4.5, dark(0.28));
  disc(g, at.x, at.y, one * 4.1, color.chalk);
  g.beginPath();
  g.moveTo(at.x, at.y - one * 2.5);
  g.lineTo(at.x + one * 1.9, at.y + one * 1.9);
  g.lineTo(at.x, at.y + one * 0.9);
  g.lineTo(at.x - one * 1.9, at.y + one * 1.9);
  g.closePath();
  g.fillStyle = dark(0.92);
  g.fill();

  const px = one * 6.6;
  say(g, farTo(game, map, t), box.x + one * 3.6, box.y + one * 3 + px * 0.8, inter(500, px), px, color.chalk);
}

/** The part of the city they just got to, over the map. */
function drawArea(g: G, game: GameScreen, t: number, map: Box, tab: number, s: number): void {
  const area = game.areas.find((a) => t >= a.at && t < a.until);
  if (!area) return;
  const px = s * 0.031;
  g.save();
  g.globalAlpha = shown(t, area.at, area.until);
  rounded(g, { x: map.x, y: map.y - tab, w: map.w, h: tab - s * 0.005 }, s * 0.013);
  g.fillStyle = dark(0.62);
  g.fill();
  g.font = inter(500, px);
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.fillStyle = color.chalk;
  g.fillText(cut(g, area.name, map.w - px * 1.4), map.x + map.w / 2, map.y - tab * 0.5 + px * 0.3);
  g.restore();
}

// ---------- What comes in and goes ----------

/** A text on their phone: who, and what they said. It comes in from the side. */
function drawText(g: G, text: GameText, t: number, right: number, y: number, s: number): void {
  const u = shown(t, text.at, text.until, 0.26);
  const [px, pad, face] = [s * 0.0315, s * 0.026, s * 0.023];
  const who = text.from ?? 'Mission';
  g.save();
  g.globalAlpha = u;
  g.translate((1 - easeOut((t - text.at) / 0.26)) * s * 0.07, 0);
  g.font = inter(500, px);
  const lines = pair(g, text.says, s * 0.46);
  const inside = Math.max(...lines.map((l) => g.measureText(l).width));
  g.font = inter(600, px);
  const head = face * 2 + s * 0.016 + g.measureText(who).width;
  const w = Math.max(s * 0.34, Math.min(s * 0.66, Math.max(inside, head) + pad * 2));
  const box = { x: right - w, y, w, h: pad * 1.75 + face * 2 + s * 0.012 + lines.length * px * 1.3 };
  g.shadowColor = dark(0.32);
  g.shadowBlur = s * 0.022;
  g.shadowOffsetY = s * 0.005;
  rounded(g, box, [s * 0.026, s * 0.007, s * 0.026, s * 0.026]);
  g.fillStyle = PAPER.text;
  g.fill();
  g.shadowColor = dark(0);
  g.shadowBlur = 0;
  g.shadowOffsetY = 0;
  // Their picture: the first letter of their name, the way a phone does it. The mission has its own mark.
  const [fx, fy] = [box.x + pad + face, box.y + pad * 0.85 + face];
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  if (text.from) {
    disc(g, fx, fy, face, FACES[[...who].reduce((n, c) => n + c.charCodeAt(0), 0) % FACES.length]);
    g.font = inter(600, px * 0.86);
    g.fillStyle = color.chalk;
    g.fillText(who[0].toUpperCase(), fx, fy + px * 0.31);
  } else {
    disc(g, fx, fy, face, color.accent);
    diamond(g, fx, fy, face * 0.46, color.chalk);
  }
  g.textAlign = 'left';
  g.font = inter(600, px);
  g.fillStyle = dark(0.94);
  g.fillText(who, fx + face + s * 0.016, fy + px * 0.35);
  g.font = inter(500, px);
  g.fillStyle = dark(0.76);
  lines.forEach((line, i) => g.fillText(line, box.x + pad, fy + face + s * 0.012 + px * (0.95 + i * 1.3)));
  g.restore();
}

/** Money, while it comes in: what's in hand, counting up on the beat, and what this paid. Digits are all as wide as each other, so it doesn't jump. */
function drawMoney(g: G, m: GameMoment, t: number, beat: number, right: number, y: number, s: number): void {
  if (m.cashTo <= m.cashFrom) return;
  const u = shown(t, m.start + beat * 0.7, Math.min(m.end, m.start + beat * 6), 0.14, 0.2);
  if (u <= 0) return;
  const px = s * 0.052;
  g.save();
  g.globalAlpha = u;
  g.font = inter(600, px);
  const wide = Math.max(...'0123456789'.split('').map((d) => g.measureText(d).width));
  let x = right;
  for (const c of dollars(cashAt(m, t, beat)).split('').reverse()) {
    const cell = /\d/.test(c) ? wide : g.measureText(c).width;
    say(g, c, x - cell / 2, y, inter(600, px), px, color.chalk, 'center');
    x -= cell;
  }
  say(g, `+${dollars(m.cashTo - m.cashFrom)}`, right, y + s * 0.041, inter(600, s * 0.032), s * 0.032, color.success, 'right');
  g.restore();
}

/** Five marks, lit one for each step of trouble, up while it changes. */
function drawHeat(g: G, m: GameMoment, t: number, beat: number, right: number, y: number, s: number): void {
  if (m.heat === m.heatWas) return;
  const since = t - m.start;
  const u = shown(t, m.start, Math.min(m.end, m.start + Math.max(2.4, beat * 6)), 0.12, 0.25);
  const [bw, bh, gap] = [s * 0.032, s * 0.0135, s * 0.0085];
  const left = right - MOST_HEAT * (bw + gap) + gap;
  g.save();
  g.globalAlpha = u;
  for (let i = 0; i < MOST_HEAT; i++) {
    const isNew = i >= m.heatWas && i < m.heat;
    // Losing them: the ones on their way out blink first.
    const lit = i < m.heat || (i < m.heatWas && since < beat * 2 && Math.floor(since / (beat / 2)) % 2 === 0);
    const x = left + i * (bw + gap);
    const grow = isNew ? 0.6 * (1 - easeOut((since - i * 0.05) / 0.28)) * bh : 0;
    rounded(g, { x: x - 1.5, y: y - bh - 1.5 - grow, w: bw + 3, h: bh + 3 + grow * 2 }, bh * 0.36);
    g.fillStyle = dark(0.34);
    g.fill();
    rounded(g, { x, y: y - bh - grow, w: bw, h: bh + grow * 2 }, bh * 0.3);
    g.fillStyle = lit ? color.accent : light(0.42);
    g.fill();
  }
  const px = s * 0.029;
  say(g, 'Heat', left - s * 0.014, y - bh / 2 + px * 0.35, inter(600, px), px, color.chalk, 'right');
  g.restore();
}

const RADIO_TALL = 0.092;
const radioUp = ({ radio }: GameScreen, t: number) => (t < radio.at || t >= radio.until ? 0 : shown(t, radio.at, radio.until, 0.3));

function drawRadio(g: G, game: GameScreen, t: number, right: number, y: number, s: number, wide: number): void {
  const u = radioUp(game, t);
  if (!u) return;
  const beat = game.bar / 4;
  const [small, px] = [s * 0.025, s * 0.033];
  const [padX, tall] = [s * 0.026, s * RADIO_TALL];
  g.save();
  g.globalAlpha = u;
  g.translate((1 - u) * s * 0.06, 0);
  const bars = s * 0.06;
  const room = wide - padX * 2 - bars;
  g.font = inter(600, px);
  const title = cut(g, game.song, room);
  const titleWide = g.measureText(title).width;
  // The way a player writes it: the song, then who. Without a who, it says what this is.
  g.font = inter(500, small);
  const under = cut(g, game.artist ?? (game.radio.car ? 'On the radio' : 'Playing now'), room);
  const inside = Math.max(titleWide, g.measureText(under).width);
  const full = inside + bars + padX * 2;
  const x = right - full;
  rounded(g, { x, y, w: full, h: tall }, s * 0.022);
  g.fillStyle = dark(0.62);
  g.fill();
  // Four bars that move with the beat.
  const hit = Math.max(0, 1 - (((t - game.moments[0].start) / beat) % 1));
  for (let i = 0; i < 4; i++) {
    const high = tall * (0.16 + 0.34 * Math.abs(Math.sin(t * (7 + i * 2.3) + i)) * (0.45 + 0.55 * hit) + 0.1 * hit);
    g.fillStyle = color.accent;
    g.fillRect(x + padX + i * s * 0.011, y + tall / 2 - high / 2, s * 0.007, high);
  }
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.font = inter(600, px);
  g.fillStyle = color.chalk;
  g.fillText(title, x + padX + bars, y + tall * 0.47);
  g.font = inter(500, small);
  g.fillStyle = light(0.72);
  g.fillText(under, x + padX + bars, y + tall * 0.79);
  g.restore();
}

/** How much of the screen is up: none in a cutscene or once it's over. It flickers back on the way a screen does. */
export function hudUp(game: GameScreen, t: number): number {
  const m = momentAt(game, t);
  if (!GAME_MODES[m.mode].played || t >= game.done.at) return 0;
  const before = game.moments[game.moments.indexOf(m) - 1];
  if (!before || GAME_MODES[before.mode].played) return 1;
  const since = t - m.start;
  return since >= 0.16 ? 1 : since < 0.05 ? 0.3 : since < 0.09 ? 0.9 : since < 0.12 ? 0.45 : 1;
}

/** Everything that's up while it's played, on a page as wide as the frame and `hudShare` of its height. */
export function drawHud(g: G, game: GameScreen, map: GameMap, t: number, w: number, h: number): void {
  const { s, right, tab, map: box, under } = places(w, h);
  const beat = game.bar / 4;
  const m = momentAt(game, t);
  g.clearRect(0, 0, w, Math.ceil(h * hudShare(w, h)));
  drawMap(g, game, map, t, box);
  drawArea(g, game, t, box, tab, s);

  // Across from the map: the radio, and what just changed under it.
  drawRadio(g, game, t, right, box.y, s, Math.min(s * 0.62, right - box.x - box.w - s * 0.04));
  const down = box.y + radioUp(game, t) * s * (RADIO_TALL + 0.022);
  drawMoney(g, m, t, beat, right, down + s * 0.042, s);
  drawHeat(g, m, t, beat, right, down + s * (m.cashTo > m.cashFrom ? 0.118 : 0.028), s);

  const text = game.texts.find((x) => t >= x.at && t < x.until);
  if (text) drawText(g, text, t, right, under + s * 0.03, s);
}

// ---------- The start and the end ----------

/** What's on the big page right now, by name: it only gets drawn again when this changes. */
export function gameCard(game: GameScreen, t: number, credit?: { at: number }): string {
  const start = game.moments[0].start;
  if (t < game.openUntil) return `open:${Math.min(8, Math.floor((t - start) * 44))}:${Math.min(6, Math.floor((game.openUntil - t) * 40))}`;
  if (t < game.done.at) return '';
  const beat = game.bar / 4;
  const signed = credit ? Math.round(clamp((t - credit.at) / 0.28) * 10) : 0;
  return `done:${Math.min(12, Math.floor((t - game.done.at) * 44))}:${counted(t - game.done.at - beat / 2, beat)}:${signed}`;
}

/** The mission's name, under the map, from the very first frame. */
export function drawOpening(g: G, game: GameScreen, t: number, w: number, h: number): void {
  const { s, left, under } = places(w, h);
  const since = t - game.moments[0].start;
  const leaving = clamp((game.openUntil - t) / 0.14);
  const grow = 1 + 0.06 * (1 - easeOut(since / 0.18));
  const wide = upright(w, h) ? w * 0.88 : w * 0.56;
  let px = s * 0.094;
  g.save();
  g.globalAlpha = leaving;
  g.translate(-(1 - leaving) * s * 0.06, 0);
  g.translate(left, under + s * 0.072);
  g.scale(grow, grow);
  g.fillStyle = color.accent;
  g.fillRect(0, -s * 0.027, s * 0.007, s * 0.033);
  say(g, 'Mission', s * 0.022, 0, inter(500, s * 0.034), s * 0.034, color.chalk);
  g.font = sora(700, px);
  let lines = wrap(g, game.title, wide, 2);
  const longest = Math.max(...lines.map((l) => g.measureText(l).width));
  if (longest > wide) {
    px *= wide / longest;
    g.font = sora(700, px);
    lines = wrap(g, game.title, wide, 2);
  }
  lines.forEach((line, i) => say(g, line, 0, s * 0.026 + px * (0.92 + i * 1.06), sora(700, px), px, color.chalk));
  g.restore();
}

/** Mission complete, what it paid, and who directed it: one card, so the end of the video isn't two of them. */
export function drawDone(g: G, game: GameScreen, t: number, w: number, h: number, credit?: { at: number; by: string; where: string }): void {
  const s = Math.min(w, h);
  const tall = upright(w, h);
  const since = t - game.done.at;
  const beat = game.bar / 4;
  const signed = credit ? clamp((t - credit.at) / 0.28) : 0;
  const u = easeOut(since / 0.24);
  const wide = w * 0.86;
  const mid = w / 2;
  // Under their face, which is the picture to screenshot, and over the lyrics.
  const y = h * (tall ? 0.54 : 0.46);

  // A little dark behind the words, and all over once it's signed.
  const band = g.createLinearGradient(0, y - s * 0.34, 0, y + s * 0.4);
  band.addColorStop(0, dark(0));
  band.addColorStop(0.4, dark(0.46 * u));
  band.addColorStop(0.62, dark(0.46 * u));
  band.addColorStop(1, dark(0));
  g.fillStyle = band;
  g.fillRect(0, y - s * 0.34, w, s * 0.74);
  if (signed) {
    g.fillStyle = `rgba(0,0,0,${(0.5 * signed).toFixed(3)})`;
    g.fillRect(0, 0, w, h);
  }

  g.save();
  g.globalAlpha = u;
  g.font = inter(500, s * 0.036);
  say(g, cut(g, game.title, wide), mid, y - s * 0.105, inter(500, s * 0.036), s * 0.036, light(0.88), 'center');
  let px = s * 0.088;
  g.font = sora(700, px);
  const long = g.measureText('Mission complete').width;
  if (long > wide) px *= wide / long;
  const grow = 1 + 0.08 * (1 - easeOut(since / 0.2));
  g.save();
  g.translate(mid, y);
  g.scale(grow, grow);
  say(g, 'Mission complete', 0, 0, sora(700, px), px, color.chalk, 'center');
  g.restore();
  // The line under it draws itself out from the middle.
  const line = s * 0.24 * easeOut((since - 0.12) / 0.4);
  g.fillStyle = color.accent;
  g.fillRect(mid - line / 2, y + s * 0.034, line, Math.max(2, s * 0.006));
  const paid = Math.round(game.done.paid * counted(since - beat / 2, beat));
  if (paid) say(g, `+${dollars(paid)}`, mid, y + s * 0.122, inter(600, s * 0.066), s * 0.066, color.chalk, 'center');
  g.restore();

  if (credit && signed) {
    g.save();
    g.globalAlpha = signed;
    say(g, `Directed by ${credit.by}`, mid, y + s * 0.262, sora(600, s * 0.05), s * 0.05, color.chalk, 'center');
    say(g, credit.where, mid, y + s * 0.32, inter(500, s * 0.034), s * 0.034, light(0.8), 'center');
    g.restore();
  }
}
