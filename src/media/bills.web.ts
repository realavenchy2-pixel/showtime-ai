import { BILL, billAt, money, seen, type Bill, type BillPose, type Money, type Spot } from '@/engine/whiteRoom';

// Draws the money in the white room: every bill bends and turns in the same room the artist's standing in, seen from
// where the phone is. Two pictures come out of it: what's behind them and on the floor, and what's between them and the
// lens. The picture itself is put together in compositor.web.ts.

const VERT = `
attribute vec4 aAt;
attribute vec4 aOn;
varying vec4 vOn;
void main() {
  vOn = aOn;
  gl_Position = aAt;
}`;

const FRAG = `
precision mediump float;
uniform sampler2D uBill;
varying vec4 vOn;
void main() {
  // Further from what's sharp, it's read from a smaller copy, and its edges go soft with it.
  vec4 c = texture2D(uBill, vOn.xy, abs(vOn.z) > 90.0 ? 4.2 : abs(vOn.z));
  // A shadow on the floor is the same bill with no color, soft.
  if (vOn.z > 90.0) gl_FragColor = vec4(0.0, 0.03, 0.02, 1.0) * c.a * vOn.w;
  else gl_FragColor = vec4(c.rgb * vOn.w, c.a);
}`;

/** Numbers for each corner: where it is (4), where that is on the bill (2), how soft, and how lit. */
const EACH = 8;
/** A bill's drawn in this many pieces along its length, so it can bend. */
const PIECES = 5;
const CORNERS = PIECES * 6;

/** The bill's picture: the front on the top half, the back on the bottom. Room around it, for soft edges. */
const PAGE = 512;
const EDGE = 26;

/** What's drawn on a stretch of the footage: where the editor's angle put it. */
export interface Through {
  /** How much of what was shot fits across and up, 0 to 1. */
  cover: readonly [number, number];
  pan: readonly [number, number];
  shake: readonly [number, number];
  zoom: number;
  upright: boolean;
}

type Paint = (g: CanvasRenderingContext2D, w: number, h: number) => void;

const star = (g: CanvasRenderingContext2D, x: number, y: number, r: number) => {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const d = i % 2 ? r * 0.42 : r;
    g[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * d, y + Math.sin(a) * d);
  }
  g.closePath();
};

const PAPER = '#F1F5E8';
const INK = '#4C8264';

/** A picture of somebody the way money has them: one ink, light and dark, and fine lines all the way across. */
function engraved(face: HTMLCanvasElement): HTMLCanvasElement {
  const { width: w, height: h } = face;
  const c = document.createElement('canvas');
  Object.assign(c, { width: w, height: h });
  const g = c.getContext('2d')!;
  g.drawImage(face, 0, 0);
  const pic = g.getImageData(0, 0, w, h);
  const d = pic.data;
  // The darkest and the lightest of them are as far apart as ink and paper, whoever they are and whatever light they're in.
  const light: number[] = [];
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128) light.push(0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]);
  light.sort((a, b) => a - b);
  const [low, high] = [light[Math.floor(light.length * 0.04)] ?? 0, light[Math.floor(light.length * 0.96)] ?? 255];
  for (let i = 0; i < d.length; i += 4) {
    const at = i / 4;
    const [x, y] = [at % w, Math.floor(at / w)];
    const l = Math.max(0, Math.min(1, (0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2] - low) / Math.max(24, high - low)));
    const lines = 0.5 + 0.5 * Math.sin((y + Math.sin(x * 0.09) * 2.2) * 2.1);
    const ink = Math.max(0, Math.min(1, (1 - l) * 1.25 - lines * 0.42 * l - 0.06));
    d[i] = 241 - ink * (241 - 38);
    d[i + 1] = 245 - ink * (245 - 82);
    d[i + 2] = 232 - ink * (232 - 60);
  }
  g.putImageData(pic, 0, 0);
  return c;
}

/** Our own bill, with their face on it, or a star. Nobody could spend it. */
const front = (face?: HTMLCanvasElement): Paint => (g, w, h) => {
  g.fillStyle = PAPER;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = g.fillStyle = INK;
  g.lineWidth = 5;
  g.strokeRect(9, 9, w - 18, h - 18);
  g.lineWidth = 1.6;
  g.strokeRect(17, 17, w - 34, h - 34);
  // Fine lines, the way printed money has them.
  g.globalAlpha = 0.34;
  for (let i = 0; i < 26; i++) {
    g.beginPath();
    for (let x = 18; x <= w - 18; x += 6) g.lineTo(x, 22 + (i * (h - 44)) / 25 + Math.sin(x * 0.045 + i * 0.6) * 4);
    g.stroke();
  }
  g.globalAlpha = 1;
  g.fillStyle = PAPER;
  g.beginPath();
  g.ellipse(w / 2, h / 2, h * 0.36, h * 0.42, 0, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = 4;
  g.stroke();
  if (face) {
    g.save();
    g.beginPath();
    g.ellipse(w / 2, h / 2, h * 0.345, h * 0.405, 0, 0, Math.PI * 2);
    g.clip();
    const side = h * 0.86;
    g.drawImage(face, w / 2 - side / 2, h / 2 - side * 0.46, side, side);
    g.restore();
  } else {
    g.fillStyle = INK;
    star(g, w / 2, h / 2 + 2, h * 0.27);
    g.fill();
  }
  g.fillStyle = INK;
  g.font = `800 ${Math.round(h * 0.27)}px Sora_800ExtraBold, Sora, sans-serif`;
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  for (const [x, y] of [[0.115, 0.25], [0.885, 0.25], [0.115, 0.76], [0.885, 0.76]]) {
    g.fillStyle = PAPER;
    g.fillRect(w * x - h * 0.24, h * y - h * 0.15, h * 0.48, h * 0.3);
    g.fillStyle = INK;
    g.fillText('100', w * x, h * y, h * 0.46);
  }
  g.font = `700 ${Math.round(h * 0.085)}px Sora_800ExtraBold, Sora, sans-serif`;
  g.fillStyle = PAPER;
  g.fillRect(w * 0.27, h * 0.1, w * 0.46, h * 0.1);
  g.fillStyle = INK;
  g.fillText('SHOWTIME MUSIC MONEY', w / 2, h * 0.152, w * 0.44);
};

const back: Paint = (g, w, h) => {
  g.fillStyle = PAPER;
  g.fillRect(0, 0, w, h);
  g.fillStyle = INK;
  g.globalAlpha = 0.72;
  g.fillRect(12, 12, w - 24, h - 24);
  g.globalAlpha = 1;
  g.strokeStyle = g.fillStyle = PAPER;
  g.lineWidth = 2;
  for (let i = 1; i < 9; i++) {
    g.beginPath();
    g.ellipse(w / 2, h / 2, (w * 0.44 * i) / 9, (h * 0.42 * i) / 9, 0, 0, Math.PI * 2);
    g.stroke();
  }
  star(g, w / 2, h / 2 + 2, h * 0.2);
  g.fill();
  g.font = `800 ${Math.round(h * 0.25)}px Sora_800ExtraBold, Sora, sans-serif`;
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  g.fillText('100', w * 0.13, h * 0.27, h * 0.46);
  g.fillText('100', w * 0.87, h * 0.75, h * 0.46);
};

/** Both sides, on one page. */
export function billPage(face?: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = PAGE;
  const g = c.getContext('2d')!;
  [front(face && engraved(face)), back].forEach((paint, i) => {
    g.save();
    g.translate(EDGE, EDGE + (i * PAGE) / 2);
    g.beginPath();
    g.rect(0, 0, PAGE - EDGE * 2, PAGE / 2 - EDGE * 2);
    g.clip();
    paint(g, PAGE - EDGE * 2, PAGE / 2 - EDGE * 2);
    g.restore();
  });
  return c;
}

/** The light comes from up high and a little from the front. */
const LIGHT: Spot = [0.18, 0.86, 0.48];

/** Where in the room the lens is sharp from, and how fast it goes soft on the way to it. */
const SHARP_FROM = 1.15;

/** One of the two pictures. */
interface Sheet {
  tex: WebGLTexture;
  frame: WebGLFramebuffer;
  w: number;
  h: number;
}

export class Bills {
  private readonly program: WebGLProgram;
  private readonly buffer: WebGLBuffer;
  private readonly bill: WebGLTexture;
  private readonly at: number;
  private readonly on: number;
  private readonly uBill: WebGLUniformLocation | null;
  private readonly sheets: [Sheet, Sheet];
  private bills: Bill[] = [];
  private numbers = new Float32Array(0);

  /** `units`: the bill's own, then the one behind them and the one in front. */
  constructor(
    private readonly gl: WebGLRenderingContext,
    private readonly units: readonly [number, number, number],
  ) {
    const program = gl.createProgram()!;
    for (const [type, text] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, text);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader failed');
      gl.attachShader(program, shader);
    }
    // The picture's own corners are the first ones, and they stay where they are.
    gl.bindAttribLocation(program, 1, 'aAt');
    gl.bindAttribLocation(program, 2, 'aOn');
    gl.linkProgram(program);
    this.program = program;
    [this.at, this.on] = [gl.getAttribLocation(program, 'aAt'), gl.getAttribLocation(program, 'aOn')];
    this.uBill = gl.getUniformLocation(program, 'uBill');
    this.buffer = gl.createBuffer()!;
    this.bill = gl.createTexture()!;
    this.print();
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const sheet = (unit: number): Sheet => {
      const tex = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, name, value);
      return { tex, frame: gl.createFramebuffer()!, w: 0, h: 0 };
    };
    this.sheets = [sheet(units[1]), sheet(units[2])];
  }

  /** Prints the money, with somebody's face on it. */
  print(face?: HTMLCanvasElement): void {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + this.units[0]);
    gl.bindTexture(gl.TEXTURE_2D, this.bill);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, billPage(face));
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  /** All the money there is in this video. */
  set({ start, throws }: Money): void {
    this.bills = money(start, throws);
  }

  /** Draws both pictures for a moment of the song, as big as the video. The caller gets its own program back. */
  draw(t: number, through: Through, w: number, h: number): void {
    const { gl } = this;
    const [behind, front] = [[], []] as { pose: BillPose; far: number }[][];
    for (const b of this.bills) {
      const pose = billAt(b, t);
      if (!pose) continue;
      const far = seen(pose.at)[2];
      if (far < 0.12) continue;
      // Past where they stand, or lying on the floor they're standing on.
      (pose.down || pose.at[2] < 0.12 ? behind : front).push({ pose, far });
    }
    gl.useProgram(this.program);
    gl.uniform1i(this.uBill, this.units[0]);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.enableVertexAttribArray(this.at);
    gl.enableVertexAttribArray(this.on);
    gl.vertexAttribPointer(this.at, 4, gl.FLOAT, false, EACH * 4, 0);
    gl.vertexAttribPointer(this.on, 4, gl.FLOAT, false, EACH * 4, 16);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    [behind, front].forEach((list, i) => {
      const sheet = this.sheets[i];
      this.size(sheet, this.units[i + 1], w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, sheet.frame);
      gl.clear(gl.COLOR_BUFFER_BIT);
      // The far ones first, so the near ones cover them. What's on the floor comes before what's in the air.
      list.sort((a, b) => Number(b.pose.down) - Number(a.pose.down) || b.far - a.far);
      const count = this.lay(list.map((x) => x.pose), through);
      if (count) gl.drawArrays(gl.TRIANGLES, 0, count);
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.BLEND);
    gl.disableVertexAttribArray(this.at);
    gl.disableVertexAttribArray(this.on);
  }

  private size(sheet: Sheet, unit: number, w: number, h: number): void {
    if (sheet.w === w && sheet.h === h) return;
    const { gl } = this;
    Object.assign(sheet, { w, h });
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, sheet.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, sheet.frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sheet.tex, 0);
  }

  /** Every corner of every one of these, and a soft shadow under the ones that are close to the floor. */
  private lay(poses: BillPose[], through: Through): number {
    const room = poses.length * CORNERS * 2 * EACH;
    if (this.numbers.length < room) this.numbers = new Float32Array(room);
    const out = this.numbers;
    let n = 0;
    const { cover, pan, shake, zoom, upright } = through;
    const corner = (p: Spot, u: number, v: number, soft: number, lit: number) => {
      const [x, y, far] = seen(p, upright);
      const w = Math.max(0.05, far);
      // The same angle on it as on the footage.
      out[n++] = ((x / 2 - pan[0]) / cover[0] - shake[0]) * zoom * 2 * w;
      out[n++] = ((y / 2 - pan[1]) / cover[1] - shake[1]) * zoom * 2 * w;
      out[n++] = 0;
      out[n++] = w;
      out[n++] = u;
      out[n++] = v;
      out[n++] = soft;
      out[n++] = lit;
    };
    // The page has room around the bill: the piece that's drawn is that much bigger than the bill is.
    const [grow, growTall] = [PAGE / (PAGE - EDGE * 2), PAGE / 2 / (PAGE / 2 - EDGE * 2)];
    for (const shadow of [true, false])
      for (const { at, along, across, out: face, curl, down } of poses) {
        const high = at[1];
        if (shadow && high > 0.5) continue;
        const look: Spot = [at[0], at[1] - 1.6, at[2] - 1.8];
        const shows = face[0] * look[0] + face[1] * look[1] + face[2] * look[2] < 0;
        const lit = 0.8 + 0.22 * Math.abs(face[0] * LIGHT[0] + face[1] * LIGHT[1] + face[2] * LIGHT[2]);
        const near = Math.hypot(look[0], look[1], look[2]);
        const soft = shadow ? 100 : near < SHARP_FROM ? Math.min(3.4, (SHARP_FROM / near - 1) * 5) : Math.min(1.2, Math.max(0, near - 2.6) * 0.6);
        const spot = (s: number, r: number): Spot => {
          const bend = curl * BILL.long * (4 * s * s - (down ? 0 : 0.33)) * 0.5;
          const [l, a] = [s * BILL.long * grow, r * BILL.tall * growTall];
          const p: Spot = [at[0] + along[0] * l + across[0] * a + face[0] * bend, at[1] + along[1] * l + across[1] * a + face[1] * bend, at[2] + along[2] * l + across[2] * a + face[2] * bend];
          return shadow ? [p[0] + 0.004 + high * 0.1, 0.001, p[2] - 0.004 - high * 0.05] : p;
        };
        // From behind it's the other way around, so it reads right from both sides.
        const page = (s: number, r: number): [number, number] => [s + 0.5, shows ? 0.75 - r * 0.5 : 0.25 + r * 0.5];
        const dark = shadow ? 0.17 * Math.max(0, 1 - high / 0.5) : lit;
        for (let i = 0; i < PIECES; i++) {
          const [s0, s1] = [i / PIECES - 0.5, (i + 1) / PIECES - 0.5];
          const quad = [[s0, -0.5], [s1, -0.5], [s0, 0.5], [s0, 0.5], [s1, -0.5], [s1, 0.5]] as const;
          for (const [s, r] of quad) {
            const [u, v] = page(s, r);
            corner(spot(s, r), u, v, soft, dark);
          }
        }
      }
    const { gl } = this;
    if (n) gl.bufferData(gl.ARRAY_BUFFER, out.subarray(0, n), gl.DYNAMIC_DRAW);
    return n / EACH;
  }

  dispose(): void {
    const { gl } = this;
    for (const { tex, frame } of this.sheets) {
      gl.deleteTexture(tex);
      gl.deleteFramebuffer(frame);
    }
    gl.deleteTexture(this.bill);
    gl.deleteBuffer(this.buffer);
    gl.deleteProgram(this.program);
  }
}
