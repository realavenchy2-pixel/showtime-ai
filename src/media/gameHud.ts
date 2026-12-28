import { cashAt, chance, comboAt, counted, dollars, GAME_MODES, momentAt, MOST_HEAT, whereAt, type GameMap, type GameMoment, type GameScreen } from '@/engine/game';
import type { GameMode } from '@/engine/types';
import { color } from '@/theme/tokens';

// Draws the screen of a game snippet over the finished picture: the map in one corner, the money and the heat in
// the other, what to do under the map, the song on the radio, the mission's name at the start and what it paid at
// the end. The picture is drawn without any of it, so the words are always sharp and spelled right, they land on the
// beat, and turning it off or changing a task costs nothing.
//
// It's ours: rounded, in Showtime's own colors and lettering, and nothing in it is copied from a game that exists. Upright, all of it stays above the hero, clear of
// the lyrics and of where TikTok and Reels put their own buttons and words.

type G = CanvasRenderingContext2D;

const dark = (a: number) => `rgba(7,7,10,${a})`;
const light = (a: number) => `rgba(255,255,255,${a})`;
const pink = (a: number) => `rgba(250,26,85,${a})`;
const sora = (weight: 600 | 700 | 800, px: number) => `${weight} ${px.toFixed(1)}px ${weight === 800 ? 'Sora_800ExtraBold' : weight === 700 ? 'Sora_700Bold' : 'Sora_600SemiBold'}, Sora, sans-serif`;
const inter = (weight: 500 | 600, px: number) => `${weight} ${px.toFixed(1)}px ${weight === 600 ? 'Inter_600SemiBold' : 'Inter_500Medium'}, Inter, system-ui, sans-serif`;
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const easeOut = (u: number) => 1 - (1 - clamp(u)) ** 3;

const upright = (w: number, h: number) => w / h < 0.7;
/** The top of the frame the screen sits in, as a share of its height. Only this much gets drawn for every frame. */
export const hudShare = (w: number, h: number): number => (upright(w, h) ? 0.36 : 0.64);
/** Where its corners are. The apps put their own words across the very top. */
const corner = (w: number, h: number) => (upright(w, h) ? { x: w * 0.055, y: h * 0.115 } : { x: w * 0.035, y: h * 0.07 });
const MAP = 0.27;

/** Words that read over any picture. */
function say(g: G, text: string, x: number, y: number, font: string, px: number, fill: string, align: CanvasTextAlign = 'left'): void {
  g.font = font;
  g.textAlign = align;
  g.textBaseline = 'alphabetic';
  g.lineJoin = 'round';
  g.lineWidth = Math.max(2, px * 0.11);
  g.strokeStyle = dark(0.74);
  g.strokeText(text, x, y);
  g.fillStyle = fill;
  g.fillText(text, x, y);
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

function rounded(g: G, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function diamond(g: G, x: number, y: number, r: number): void {
  g.beginPath();
  g.moveTo(x, y - r);
  g.lineTo(x + r, y);
  g.lineTo(x, y + r);
  g.lineTo(x - r, y);
  g.closePath();
}

// ---------- The map ----------

/** Blocks across: the faster they go, the farther it sees. */
const VIEW: Record<GameMode, number> = { scene: 3.8, foot: 3.6, drive: 4.4, stunt: 4.8, chase: 5, sky: 5.4, fight: 3.2 };
/** How far out there's anything to draw, in blocks: the corner of the widest map, whichever way it's turned. */
const REACH = 4.4;

/** The streets, their blocks and the water, with one block one unit. */
function drawStreets(g: G, game: GameScreen, map: GameMap, x: number, y: number): void {
  const { seed } = game;
  const [left, right, top, bottom] = [Math.floor(x - REACH), Math.ceil(x + REACH), Math.floor(y - REACH), Math.ceil(y + REACH)];
  // Blocks: a few built up, a few open.
  for (let bx = left; bx < right; bx++) {
    for (let by = top; by < bottom; by++) {
      if (bx + 0.5 > map.shore) continue;
      const kind = chance(seed, bx * 3 + 1, by * 5 + 2);
      g.fillStyle = kind > 0.9 ? light(0.15) : light(0.045 + kind * 0.04);
      g.fillRect(bx + 0.16, by + 0.16, 0.68, 0.68);
    }
  }
  const small = new Path2D();
  const big = new Path2D();
  const avenue = (n: number) => ((n % 4) + 4) % 4 === seed % 4;
  for (let sx = left; sx <= right; sx++) {
    for (let sy = top; sy <= bottom; sy++) {
      for (const [way, dx, dy] of [['h', 1, 0], ['v', 0, 1]] as const) {
        if (sx + dx > map.shore + 0.3) continue;
        const main = way === 'h' ? avenue(sy) : avenue(sx);
        if (!main && !map.streets.has(`${way}:${sx}:${sy}`) && chance(seed, sx * 2 + dx, sy * 2 + dy + 40) < 0.24) continue;
        const path = main ? big : small;
        path.moveTo(sx, sy);
        path.lineTo(sx + dx, sy + dy);
      }
    }
  }
  g.lineCap = 'round';
  g.strokeStyle = light(0.26);
  g.lineWidth = 0.11;
  g.stroke(small);
  g.strokeStyle = light(0.42);
  g.lineWidth = 0.2;
  g.stroke(big);
  // The water, with a shoreline that isn't ruled.
  if (map.shore < right) {
    g.beginPath();
    g.moveTo(right + 1, top - 1);
    for (let wy = top - 1; wy <= bottom + 1; wy += 0.5) g.lineTo(map.shore + 0.3 + Math.sin(wy * 1.3 + seed) * 0.22, wy);
    g.lineTo(right + 1, bottom + 1);
    g.closePath();
    g.fillStyle = 'rgba(60,60,75,0.85)';
    g.fill();
  }
}

/** Where they are, the line to where they're going, and who's after them. It turns with them, and up is ahead. */
function drawMap(g: G, game: GameScreen, map: GameMap, t: number, x: number, y: number, size: number): void {
  const here = whereAt(game, map, t);
  const m = momentAt(game, t);
  const beat = game.bar / 4;
  const pulse = Math.max(0, 1 - (((t - game.moments[0].start) / beat) % 1) / 0.55);
  const px = size / VIEW[m.mode];
  const [cx, cy] = [x + size / 2, y + size * 0.62];
  const angle = (-here.turn * Math.PI) / 2;
  const onScreen = (wx: number, wy: number) => {
    const [dx, dy] = [(wx - here.x) * px, (wy - here.y) * px];
    return { x: cx + dx * Math.cos(angle) - dy * Math.sin(angle), y: cy + dx * Math.sin(angle) + dy * Math.cos(angle) };
  };
  const r = size * 0.2;

  g.save();
  rounded(g, x, y, size, size, r);
  g.clip();
  g.fillStyle = dark(0.82);
  g.fillRect(x, y, size, size);
  g.save();
  g.translate(cx, cy);
  g.rotate(angle);
  g.scale(px, px);
  g.translate(-here.x, -here.y);
  drawStreets(g, game, map, here.x, here.y);
  // The way there: from them to the corner where this one's done.
  g.beginPath();
  g.moveTo(here.x, here.y);
  for (let i = here.i + 1; i <= Math.max(here.i + 1, m.goal) && i < map.way.length; i++) g.lineTo(map.way[i].x, map.way[i].y);
  g.lineJoin = 'round';
  g.strokeStyle = dark(0.7);
  g.lineWidth = 0.3;
  g.stroke();
  g.strokeStyle = color.accent;
  g.lineWidth = 0.17;
  g.stroke();
  g.restore();

  // Everybody who's after them: some behind, some cutting in from the side.
  const flash = Math.floor(((t - game.moments[0].start) / beat) * 4) % 2 === 0;
  for (let k = 0; k < m.heat; k++) {
    const late = whereAt(game, map, t - game.bar * (0.16 + 0.13 * k));
    const corner = map.way[Math.min(map.way.length - 1, here.i + 1 + (k % 2))];
    const along = ((t - game.moments[0].start) / game.bar) % 1;
    const off = (k % 4 < 2 ? 1 : -1) * (2.1 - 1.5 * along);
    const sideways = Math.abs(Math.round(corner.turn)) % 2 === 1;
    const at = k % 2 ? onScreen(corner.x + (sideways ? 0 : off), corner.y + (sideways ? off : 0)) : onScreen(late.x, late.y);
    g.beginPath();
    g.arc(at.x, at.y, size * 0.032, 0, Math.PI * 2);
    g.fillStyle = flash === (k % 2 === 0) ? color.accent : color.chalk;
    g.fill();
    g.lineWidth = size * 0.012;
    g.strokeStyle = dark(0.9);
    g.stroke();
  }

  // Where it ends. Past the edge, it waits on the edge.
  const goal = map.way[Math.min(map.way.length - 1, m.goal)];
  const spot = onScreen(goal.x, goal.y);
  const inset = size * 0.1;
  const [gx, gy] = [Math.max(x + inset, Math.min(x + size - inset, spot.x)), Math.max(y + inset, Math.min(y + size - inset, spot.y))];
  diamond(g, gx, gy, size * (0.062 + 0.03 * pulse));
  g.fillStyle = pink(0.35 * pulse);
  g.fill();
  diamond(g, gx, gy, size * 0.056);
  g.fillStyle = color.accent;
  g.fill();
  g.lineWidth = size * 0.018;
  g.strokeStyle = color.chalk;
  g.stroke();

  // Them.
  const a = size * 0.075;
  g.beginPath();
  g.moveTo(cx, cy - a * 1.15);
  g.lineTo(cx + a * 0.82, cy + a);
  g.lineTo(cx, cy + a * 0.5);
  g.lineTo(cx - a * 0.82, cy + a);
  g.closePath();
  g.lineJoin = 'round';
  g.lineWidth = size * 0.035;
  g.strokeStyle = dark(0.9);
  g.stroke();
  g.fillStyle = color.chalk;
  g.fill();
  g.restore();

  // The frame, with the beat in it once there's trouble.
  rounded(g, x, y, size, size, r);
  g.lineWidth = Math.max(2, size * 0.022);
  g.strokeStyle = light(0.94);
  g.stroke();
  if (m.heat) {
    g.lineWidth = size * (0.022 + 0.03 * pulse);
    g.strokeStyle = pink(0.9 * pulse);
    g.stroke();
  }
}

// ---------- The rest of it ----------

function drawTask(g: G, m: GameMoment, since: number, x: number, y: number, s: number, wide: number): void {
  if (!m.task) return;
  const u = easeOut(since / 0.26);
  const px = s * 0.046;
  g.save();
  g.globalAlpha = u;
  g.translate(-(1 - u) * s * 0.05, 0);
  g.font = sora(700, px);
  const lines = wrap(g, m.task, wide - px * 1.1, 2);
  diamond(g, x + px * 0.34, y - px * 0.34, px * (0.3 + 0.24 * (1 - clamp(since / 0.4))));
  g.fillStyle = color.accent;
  g.fill();
  g.lineWidth = Math.max(1.5, px * 0.07);
  g.strokeStyle = color.chalk;
  g.stroke();
  lines.forEach((line, i) => {
    const at = y + i * px * 1.16;
    say(g, line, x + px * 1.05, at, sora(700, px), px, color.chalk);
    // It lands lit, and settles.
    const lit = 1 - clamp((since - 0.1) / 0.5);
    if (lit > 0) {
      g.fillStyle = pink(lit);
      g.fillText(line, x + px * 1.05, at);
    }
  });
  g.restore();
}

/** Digits all as wide as each other, so the number doesn't jump around while it counts. */
function drawCash(g: G, amount: string, right: number, y: number, px: number): number {
  g.font = sora(800, px);
  const wide = Math.max(...'0123456789'.split('').map((d) => g.measureText(d).width));
  let x = right;
  for (const c of amount.split('').reverse()) {
    const own = g.measureText(c).width;
    const cell = /\d/.test(c) ? wide : own;
    say(g, c, x - cell / 2, y, sora(800, px), px, color.chalk, 'center');
    x -= cell;
  }
  return x;
}

function drawMoney(g: G, m: GameMoment, t: number, beat: number, right: number, y: number, s: number): void {
  const px = s * 0.064;
  drawCash(g, dollars(cashAt(m, t, beat)), right, y, px);
}

/** What just came in, next to the money it's going to. */
function drawPlus(g: G, m: GameMoment, t: number, beat: number, right: number, y: number, s: number): void {
  const since = t - m.start - beat;
  const left = beat * 3 - since;
  if (m.cashTo <= m.cashFrom || since < 0 || left <= 0) return;
  g.save();
  g.globalAlpha = Math.min(easeOut(since / 0.16), clamp(left / 0.25));
  say(g, `+${dollars(m.cashTo - m.cashFrom)}`, right, y, sora(700, s * 0.038), s * 0.038, color.success, 'right');
  g.restore();
}

/** Five bars, lit one for each step of trouble. Returns where they start. */
function drawHeat(g: G, m: GameMoment, t: number, beat: number, right: number, y: number, s: number): number {
  const since = t - m.start;
  const cooling = m.heat < m.heatWas && since < beat * 2;
  if (!m.heat && !cooling) return right;
  const [bw, bh, skew, gap] = [s * 0.03, s * 0.044, s * 0.012, s * 0.011];
  const eighth = Math.floor((t / beat) * 2) % 2;
  for (let i = 0; i < MOST_HEAT; i++) {
    const x = right - (MOST_HEAT - i) * (bw + gap) + gap - skew;
    const isNew = i >= m.heatWas && i < m.heat;
    // Losing them: the ones on their way out blink first.
    const lit = i < m.heat || (cooling && i < m.heatWas && Math.floor(since / (beat / 2)) % 2 === 0);
    const grow = isNew ? 1 + 0.5 * (1 - easeOut((since - i * 0.04) / 0.3)) : 1;
    const [mx, my] = [x + (bw + skew) / 2, y + bh / 2];
    g.save();
    g.translate(mx, my);
    g.scale(grow, grow);
    g.translate(-mx, -my);
    g.beginPath();
    g.moveTo(x + skew, y);
    g.lineTo(x + skew + bw, y);
    g.lineTo(x + bw, y + bh);
    g.lineTo(x, y + bh);
    g.closePath();
    g.lineWidth = s * 0.007;
    g.strokeStyle = dark(0.55);
    g.stroke();
    g.fillStyle = !lit ? light(0.26) : isNew && since < 0.12 ? color.chalk : m.heat > 1 && i % 2 === eighth ? color.accentText : color.accent;
    g.fill();
    g.restore();
  }
  const start = right - MOST_HEAT * (bw + gap) - skew;
  const px = s * 0.03;
  say(g, 'Heat', start - s * 0.012, y + bh * 0.76, sora(700, px), px, color.chalk, 'right');
  return start - s * 0.012 - g.measureText('Heat').width;
}

/** Every beat it doesn't let up, counted out loud: the number jumps with the song, and it's the first thing people read. */
function drawCombo(g: G, game: GameScreen, t: number, right: number, y: number, s: number): void {
  const { count, since } = comboAt(game, t);
  const hit = 1 - easeOut(since / 0.2);
  const px = s * 0.092;
  g.save();
  g.translate(right, y);
  // It leans the way the heat does, and lands on the beat.
  g.scale(1 + 0.16 * hit, 1 + 0.16 * hit);
  say(g, `x${count}`, 0, 0, sora(800, px), px, hit > 0.35 ? color.accentText : color.chalk, 'right');
  say(g, 'Combo', 0, s * 0.036, sora(700, s * 0.028), s * 0.028, light(0.86), 'right');
  g.restore();
}

function drawRadio(g: G, game: GameScreen, t: number, right: number, y: number, s: number, wide: number): void {
  const { at, until, car } = game.radio;
  if (t < at || t >= until) return;
  const u = Math.min(easeOut((t - at) / 0.3), clamp((until - t) / 0.2));
  const beat = game.bar / 4;
  const [small, px] = [s * 0.025, s * 0.036];
  const [padX, tall] = [s * 0.026, s * 0.098];
  g.save();
  g.globalAlpha = u;
  g.translate((1 - u) * s * 0.06, 0);
  const bars = s * 0.06;
  const room = wide - padX * 2 - bars;
  g.font = sora(700, px);
  const title = cut(g, game.song, room);
  const titleWide = g.measureText(title).width;
  // The way a player writes it: the song, then who. Without a who, it says what this is.
  g.font = inter(600, small);
  const under = cut(g, game.artist ?? (car ? 'On the radio' : 'Playing now'), room);
  const inside = Math.max(titleWide, g.measureText(under).width);
  const full = inside + bars + padX * 2;
  const x = right - full;
  rounded(g, x, y, full, tall, tall * 0.3);
  g.fillStyle = dark(0.72);
  g.fill();
  g.lineWidth = Math.max(1.5, s * 0.0028);
  g.strokeStyle = light(0.22);
  g.stroke();
  // Four bars that move with the beat.
  const hit = Math.max(0, 1 - (((t - game.moments[0].start) / beat) % 1));
  for (let i = 0; i < 4; i++) {
    const high = tall * (0.16 + 0.34 * Math.abs(Math.sin(t * (7 + i * 2.3) + i)) * (0.45 + 0.55 * hit) + 0.1 * hit);
    g.fillStyle = color.accent;
    g.fillRect(x + padX + i * s * 0.011, y + tall / 2 - high / 2, s * 0.007, high);
  }
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.font = sora(700, px);
  g.fillStyle = color.chalk;
  g.fillText(title, x + padX + bars, y + tall * 0.47);
  g.font = inter(600, small);
  g.fillStyle = light(0.72);
  g.fillText(under, x + padX + bars, y + tall * 0.8);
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
  const s = Math.min(w, h);
  const tall = upright(w, h);
  const at = corner(w, h);
  const deep = h * hudShare(w, h);
  const beat = game.bar / 4;
  const size = s * MAP;
  const right = w - at.x;
  const m = momentAt(game, t);
  g.clearRect(0, 0, w, Math.ceil(deep));
  // Just enough shade to read it over a bright sky. The words have their own edge, and more than this turns day into evening.
  const shade = g.createLinearGradient(0, 0, 0, deep);
  shade.addColorStop(0, dark(0.24));
  shade.addColorStop(0.6, dark(0.14));
  shade.addColorStop(1, dark(0));
  g.fillStyle = shade;
  g.fillRect(0, 0, w, deep);

  drawMap(g, game, map, t, at.x, at.y, size);
  // What to do waits for the mission's name to go.
  const from = m.fresh ? Math.max(m.start, game.openUntil) : game.openUntil > m.start ? game.openUntil : -Infinity;
  if (t >= game.openUntil) drawTask(g, m, t - from, at.x, at.y + size + s * 0.068, s, tall ? w * (game.combo ? 0.6 : 0.86) : w * 0.4);

  drawMoney(g, m, t, beat, right, at.y + s * 0.05, s);
  const heat = drawHeat(g, m, t, beat, right, at.y + s * 0.084, s);
  drawPlus(g, m, t, beat, heat === right ? right : heat - s * 0.03, at.y + s * 0.116, s);
  drawRadio(g, game, t, right, at.y + s * 0.152, s, Math.min(s * 0.62, w - at.x * 2 - size - s * 0.05));
  if (game.combo && t >= game.openUntil) drawCombo(g, game, t, right, at.y + s * 0.345, s);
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
  const s = Math.min(w, h);
  const at = corner(w, h);
  const since = t - game.moments[0].start;
  const leaving = clamp((game.openUntil - t) / 0.14);
  const grow = 1 + 0.1 * (1 - easeOut(since / 0.18));
  const top = at.y + s * MAP + s * 0.072;
  const wide = upright(w, h) ? w * 0.88 : w * 0.56;
  let px = s * 0.108;
  g.save();
  g.globalAlpha = leaving;
  g.translate(-(1 - leaving) * s * 0.06, 0);
  g.translate(at.x, top);
  g.scale(grow, grow);
  g.fillStyle = color.accent;
  g.fillRect(0, -s * 0.029, s * 0.008, s * 0.036);
  say(g, 'Mission', s * 0.024, 0, inter(600, s * 0.036), s * 0.036, color.chalk);
  g.font = sora(800, px);
  let lines = wrap(g, game.title, wide, 2);
  const longest = Math.max(...lines.map((l) => g.measureText(l).width));
  if (longest > wide) {
    px *= wide / longest;
    g.font = sora(800, px);
    lines = wrap(g, game.title, wide, 2);
  }
  lines.forEach((line, i) => say(g, line, 0, s * 0.03 + px * (0.92 + i * 1.04), sora(800, px), px, color.chalk));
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

  // Dark behind the words, and all over once it's signed.
  const band = g.createLinearGradient(0, y - s * 0.34, 0, y + s * 0.4);
  band.addColorStop(0, dark(0));
  band.addColorStop(0.4, dark(0.62 * u));
  band.addColorStop(0.62, dark(0.62 * u));
  band.addColorStop(1, dark(0));
  g.fillStyle = band;
  g.fillRect(0, y - s * 0.34, w, s * 0.74);
  if (signed) {
    g.fillStyle = `rgba(0,0,0,${(0.5 * signed).toFixed(3)})`;
    g.fillRect(0, 0, w, h);
  }

  g.save();
  g.globalAlpha = u;
  g.font = inter(600, s * 0.037);
  say(g, cut(g, game.title, wide), mid, y - s * 0.115, inter(600, s * 0.037), s * 0.037, light(0.86), 'center');
  let px = s * 0.1;
  g.font = sora(800, px);
  const long = g.measureText('Mission complete').width;
  if (long > wide) px *= wide / long;
  const grow = 1 + 0.16 * (1 - easeOut(since / 0.2));
  g.save();
  g.translate(mid, y);
  g.scale(grow, grow);
  say(g, 'Mission complete', 0, 0, sora(800, px), px, color.chalk, 'center');
  g.restore();
  // The line under it draws itself out from the middle.
  const line = s * 0.3 * easeOut((since - 0.12) / 0.4);
  g.fillStyle = color.accent;
  g.fillRect(mid - line / 2, y + s * 0.034, line, Math.max(2, s * 0.008));
  const paid = Math.round(game.done.paid * counted(since - beat / 2, beat));
  if (paid) say(g, `+${dollars(paid)}`, mid, y + s * 0.128, sora(800, s * 0.074), s * 0.074, color.chalk, 'center');
  g.restore();

  if (credit && signed) {
    g.save();
    g.globalAlpha = signed;
    say(g, `Directed by ${credit.by}`, mid, y + s * 0.262, sora(600, s * 0.05), s * 0.05, color.chalk, 'center');
    say(g, credit.where, mid, y + s * 0.32, inter(500, s * 0.034), s * 0.034, light(0.8), 'center');
    g.restore();
  }
}
