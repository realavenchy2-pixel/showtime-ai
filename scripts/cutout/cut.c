// Cuts a person out of a picture, on their own phone. make.py turns this into public/cut.bin with the net's numbers, and
// src/media/cutNet.ts runs it. First, the few sums a small picture net is made of, eight numbers at a time. Everything's
// laid out a pixel at a time, all of its channels together, and every count of channels is a multiple of eight.
#include <wasm_simd128.h>
typedef v128_t V;
#define L(p) wasm_v128_load(p)
#define S(p, v) wasm_v128_store(p, v)
#define ADD wasm_f32x4_add
#define MUL wasm_f32x4_mul
#define MA(a, b, c) wasm_f32x4_add(a, wasm_f32x4_mul(b, c))
#define ALL(x) wasm_f32x4_splat(x)
#define OUT __attribute__((visibility("default")))

static inline V expv(V x) {
  // 2^(x/ln2): the whole part goes into the exponent, the rest is a short polynomial.
  x = wasm_f32x4_max(ALL(-80.f), wasm_f32x4_min(ALL(80.f), x));
  V y = MUL(x, ALL(1.44269504f));
  V n = wasm_f32x4_floor(y);
  V f = wasm_f32x4_sub(y, n);
  V p = MA(ALL(0.0096181f), f, ALL(0.0013334f));
  p = MA(ALL(0.0555041f), f, p);
  p = MA(ALL(0.2402265f), f, p);
  p = MA(ALL(0.6931472f), f, p);
  p = MA(ALL(1.f), f, p);
  V e = wasm_i32x4_shl(wasm_i32x4_add(wasm_i32x4_trunc_sat_f32x4(n), wasm_i32x4_splat(127)), 23);
  return MUL(p, e);
}
static inline V act(V x, int kind) {
  if (kind == 1) return wasm_f32x4_max(x, ALL(0.f));
  if (kind == 2) return MUL(MUL(x, wasm_f32x4_max(ALL(0.f), wasm_f32x4_min(ALL(6.f), ADD(x, ALL(3.f))))), ALL(1.f / 6.f));
  if (kind == 3) return wasm_f32x4_div(ALL(1.f), ADD(ALL(1.f), expv(wasm_f32x4_neg(x))));
  return x;
}

// n pixels of I channels in, O out: w is I rows of O.
OUT void pw(const float* in, float* out, int n, int I, int O, const float* w, const float* b, int kind) {
  int p = 0;
  for (; p + 2 <= n; p += 2) {
    const float* x0 = in + p * I; const float* x1 = x0 + I;
    float* y0 = out + p * O; float* y1 = y0 + O;
    for (int o = 0; o < O; o += 8) {
      V a0 = L(b + o), a1 = L(b + o + 4), c0 = a0, c1 = a1;
      const float* k = w + o;
      for (int i = 0; i < I; i++, k += O) {
        V k0 = L(k), k1 = L(k + 4), u = wasm_v128_load32_splat(x0 + i), v = wasm_v128_load32_splat(x1 + i);
        a0 = MA(a0, u, k0); a1 = MA(a1, u, k1); c0 = MA(c0, v, k0); c1 = MA(c1, v, k1);
      }
      S(y0 + o, act(a0, kind)); S(y0 + o + 4, act(a1, kind)); S(y1 + o, act(c0, kind)); S(y1 + o + 4, act(c1, kind));
    }
  }
  for (; p < n; p++) {
    const float* x0 = in + p * I; float* y0 = out + p * O;
    for (int o = 0; o < O; o += 8) {
      V a0 = L(b + o), a1 = L(b + o + 4); const float* k = w + o;
      for (int i = 0; i < I; i++, k += O) { V u = wasm_v128_load32_splat(x0 + i); a0 = MA(a0, u, L(k)); a1 = MA(a1, u, L(k + 4)); }
      S(y0 + o, act(a0, kind)); S(y0 + o + 4, act(a1, kind));
    }
  }
}

// Every channel looks around by itself: k by k, every s pixels, starting p before the edge.
OUT void dw(const float* in, float* out, int H, int W, int C, int k, int s, int p, const float* w, const float* b, int kind) {
  int OH = H / s, OW = W / s;
  for (int y = 0; y < OH; y++) for (int x = 0; x < OW; x++) {
    float* q = out + (y * OW + x) * C;
    int ty = y * s - p, tx = x * s - p;
    int y0 = ty < 0 ? -ty : 0, y1 = ty + k > H ? H - ty : k, x0 = tx < 0 ? -tx : 0, x1 = tx + k > W ? W - tx : k;
    for (int c = 0; c < C; c += 8) {
      V a = L(b + c), d = L(b + c + 4);
      for (int j = y0; j < y1; j++) {
        const float* r = in + ((ty + j) * W + tx + x0) * C + c; const float* m = w + (j * k + x0) * C + c;
        for (int i = x0; i < x1; i++, r += C, m += C) { a = MA(a, L(r), L(m)); d = MA(d, L(r + 4), L(m + 4)); }
      }
      S(q + c, act(a, kind)); S(q + c + 4, act(d, kind));
    }
  }
}

// The first look: three colors a pixel in bytes (four with the clear one), every other pixel.
OUT void first(const unsigned char* in, float* out, int H, int W, int O, const float* w, const float* b, int kind) {
  for (int y = 0; y < H / 2; y++) for (int x = 0; x < W / 2; x++) {
    float* q = out + (y * (W / 2) + x) * O;
    for (int o = 0; o < O; o += 8) {
      V a = L(b + o), d = L(b + o + 4);
      for (int j = 0; j < 3 && y * 2 + j < H; j++) for (int i = 0; i < 3 && x * 2 + i < W; i++) for (int c = 0; c < 3; c++) {
        V u = ALL(in[((y * 2 + j) * W + x * 2 + i) * 4 + c] * (1.f / 255.f)); const float* m = w + ((j * 3 + i) * 3 + c) * O + o;
        a = MA(a, u, L(m)); d = MA(d, u, L(m + 4));
      }
      S(q + o, act(a, kind)); S(q + o + 4, act(d, kind));
    }
  }
}

OUT void gap(const float* in, float* out, int n, int C) {
  for (int c = 0; c < C; c += 4) { V a = ALL(0.f); const float* p = in + c; for (int i = 0; i < n; i++, p += C) a = ADD(a, L(p)); S(out + c, MUL(a, ALL(1.f / n))); }
}
OUT void scale(const float* in, const float* g, float* out, int n, int C) {
  for (int i = 0; i < n; i++) for (int c = 0; c < C; c += 4) S(out + i * C + c, MUL(L(in + i * C + c), L(g + c)));
}
OUT void add(const float* a, const float* b, float* out, int n) { for (int i = 0; i < n; i += 4) S(out + i, ADD(L(a + i), L(b + i))); }

// Twice the size, smooth in between.
OUT void up(const float* in, float* out, int H, int W, int C) {
  for (int y = 0; y < H * 2; y++) {
    float fy = y * 0.5f - 0.25f; if (fy < 0) fy = 0; int y0 = (int)fy; float ty = fy - y0; int y1 = y0 + 1 < H ? y0 + 1 : H - 1;
    for (int x = 0; x < W * 2; x++) {
      float fx = x * 0.5f - 0.25f; if (fx < 0) fx = 0; int x0 = (int)fx; float tx = fx - x0; int x1 = x0 + 1 < W ? x0 + 1 : W - 1;
      const float *a = in + (y0 * W + x0) * C, *b = in + (y0 * W + x1) * C, *c = in + (y1 * W + x0) * C, *d = in + (y1 * W + x1) * C; float* q = out + (y * W * 2 + x) * C;
      V wa = ALL((1 - ty) * (1 - tx)), wb = ALL((1 - ty) * tx), wc = ALL(ty * (1 - tx)), wd = ALL(ty * tx);
      for (int i = 0; i < C; i += 4) S(q + i, ADD(ADD(MUL(L(a + i), wa), MUL(L(b + i), wb)), ADD(MUL(L(c + i), wc), MUL(L(d + i), wd))));
    }
  }
}

// The last step: every pixel becomes four, and each one's how much of it is a person, 0 to 255.
OUT void last(const float* in, unsigned char* out, int H, int W, int C, const float* w, float b) {
  for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) {
    const float* p = in + (y * W + x) * C; float r[4];
    for (int j = 0; j < 4; j++) {
      V a = ALL(0.f); const float* m = w + j * C; for (int c = 0; c < C; c += 4) a = MA(a, L(p + c), L(m + c));
      r[j] = wasm_f32x4_extract_lane(a, 0) + wasm_f32x4_extract_lane(a, 1) + wasm_f32x4_extract_lane(a, 2) + wasm_f32x4_extract_lane(a, 3) + b;
    }
    V s = wasm_i32x4_trunc_sat_f32x4(ADD(MUL(act(L(r), 3), ALL(255.f)), ALL(0.5f)));
    unsigned char* q = out + y * 2 * W * 2 + x * 2;
    q[0] = wasm_i32x4_extract_lane(s, 0); q[1] = wasm_i32x4_extract_lane(s, 1); q[W * 2] = wasm_i32x4_extract_lane(s, 2); q[W * 2 + 1] = wasm_i32x4_extract_lane(s, 3);
  }
}

// ---------- From what the net says to a cutout that holds still ----------

typedef unsigned char u8;

// A piece of a picture, smaller: every pixel's the average of nine spots in what it covers.
OUT void shrink(const u8* in, int W, int H, float x0, float y0, float dx, float dy, u8* out, int w, int h) {
  int xs[256 * 3];
  for (int i = 0; i < w * 3; i++) { int x = (int)(x0 + (i + 0.5f) * dx / 3.f); xs[i] = x < 0 ? 0 : x >= W ? W - 1 : x; }
  for (int y = 0; y < h; y++) {
    const unsigned* r[3];
    for (int j = 0; j < 3; j++) { int v = (int)(y0 + (y * 3 + j + 0.5f) * dy / 3.f); r[j] = (const unsigned*)in + (v < 0 ? 0 : v >= H ? H - 1 : v) * W; }
    for (int x = 0; x < w; x++) {
      V sum = wasm_i16x8_splat(0);
      for (int j = 0; j < 3; j++) for (int i = 0; i < 3; i++) sum = wasm_i16x8_add(sum, wasm_u16x8_load8x8(r[j] + xs[x * 3 + i]));
      // A ninth, and only the first pixel of the two that were read.
      V nine = wasm_i16x8_q15mulr_sat(sum, wasm_i16x8_splat(3641));
      wasm_v128_store32_lane((unsigned*)out + y * w + x, wasm_u8x16_narrow_i16x8(nine, nine), 0);
    }
  }
}

// How bright every pixel is, and then how blue and how red, one page after the other, at half the size.
OUT void colors(const u8* in, int W, int H, u8* light, u8* blue, u8* red) {
  int w = W / 2;
  for (int y = 0; y < H / 2; y++) for (int x = 0; x < w; x++) {
    const u8 *p = in + (y * 2 * W + x * 2) * 4, *q = p + W * 4;
    int r = p[0] + p[4] + q[0] + q[4], g = p[1] + p[5] + q[1] + q[5], b = p[2] + p[6] + q[2] + q[6], l = (r * 77 + g * 151 + b * 28) >> 8, i = y * w + x;
    light[i] = l >> 2; blue[i] = 128 + ((b - l) >> 3); red[i] = 128 + ((r - l) >> 3);
  }
}

static inline int away(int a, int b) { return a > b ? a - b : b - a; }

// Adds up a page over a window around every spot: `up` rows above it to `down` below, `side` to each side.
static void around(const u8* in, unsigned short* out, int W, int H, int up, int down, int side) {
  int sum[W];
  for (int x = 0; x < W; x++) { sum[x] = 0; for (int y = 0; y < down && y < H; y++) sum[x] += in[y * W + x]; }
  for (int y = 0; y < H; y++) {
    if (y + down < H) for (int x = 0; x < W; x++) sum[x] += in[(y + down) * W + x];
    if (y - up - 1 >= 0) for (int x = 0; x < W; x++) sum[x] -= in[(y - up - 1) * W + x];
    int run = 0;
    for (int x = 0; x < side && x < W; x++) run += sum[x];
    for (int x = 0; x < W; x++) {
      if (x + side < W) run += sum[x + side];
      if (x - side - 1 >= 0) run -= sum[x - side - 1];
      out[y * W + x] = run;
    }
  }
}

// With the phone standing still, the room is what's there when they aren't. It's remembered spot by spot, and a spot the
// net isn't sure about that looks just like the room did there, with everything around it, is the room: a flag by their
// elbow, not a sleeve. Nothing's learned right next to them or over their head, where a hat it missed would pass for a
// wall. A phone that moves never sees the same thing twice, so nothing's remembered and nothing's taken away.
OUT void clear(u8* m, const u8* light, const u8* blue, const u8* red, u8* room, int W, int H) {
  enum { R = 3 };
  int n = W * H;
  u8 *L0 = room, *B0 = room + n, *R0 = room + n * 2, *seen = room + n * 3, *page = room + n * 4;
  unsigned short* sum = (unsigned short*)(room + n * 5);
  for (int i = 0; i < n; i++) page[i] = m[i] > 100;
  around(page, sum, W, H, H / 64, H / 8, W / 28);
  for (int i = 0; i < n; i++) {
    int d = away(light[i], L0[i]) + 2 * (away(blue[i], B0[i]) + away(red[i], R0[i])), same = seen[i] && d < 30;
    page[i] = seen[i] < 4 || d > 96 ? 96 : d;
    if (m[i] >= 14 || sum[i]) continue;
    if (same) {
      L0[i] += (light[i] - L0[i]) / 4; B0[i] += (blue[i] - B0[i]) / 4; R0[i] += (red[i] - R0[i]) / 4;
      if (seen[i] < 255) seen[i]++;
    } else { L0[i] = light[i]; B0[i] = blue[i]; R0[i] = red[i]; seen[i] = 1; }
  }
  around(page, sum, W, H, R, R, R);
  for (int i = 0; i < n; i++) {
    int is = m[i];
    if (is <= 12 || is >= 240) continue;
    int d = sum[i] / ((2 * R + 1) * (2 * R + 1));
    if (d >= 16) continue;
    int like = d < 8 ? 256 : (16 - d) * 32, unsure = is < 180 ? 256 : (240 - is) * 256 / 60;
    m[i] = is - ((is * like >> 8) * unsure >> 8);
  }
}

// Lays what the net said (w by h) about a piece of the picture on the page. It only ever adds, and it fades out toward
// a side the picture goes on past.
OUT void lay(const u8* m, int w, int h, float x0, float y0, float wide, float tall, u8* out, int W, int H, float fade) {
  float px = w / wide, py = h / tall;
  int top = y0 > 0.5f, bottom = y0 + tall < H - 0.5f, left = x0 > 0.5f, right = x0 + wide < W - 0.5f;
  for (int Y = 0; Y < H; Y++) {
    float v = (Y + 0.5f - y0) * py - 0.5f;
    if (v < -0.5f || v > h - 0.5f) continue;
    float in = 1.f, d = (v + 0.5f) / (h * fade), e = (h - 0.5f - v) / (h * fade);
    if (top && d < in) in = d;
    if (bottom && e < in) in = e;
    float cv = v < 0 ? 0 : v > h - 1 ? h - 1 : v; int v0 = (int)cv, v1 = v0 + 1 < h ? v0 + 1 : v0; float tv = cv - v0;
    for (int X = 0; X < W; X++) {
      float u = (X + 0.5f - x0) * px - 0.5f;
      if (u < -0.5f || u > w - 0.5f) continue;
      float k = in, l = (u + 0.5f) / (w * fade), q = (w - 0.5f - u) / (w * fade);
      if (left && l < k) k = l;
      if (right && q < k) k = q;
      float cu = u < 0 ? 0 : u > w - 1 ? w - 1 : u; int u0 = (int)cu, u1 = u0 + 1 < w ? u0 + 1 : u0; float tu = cu - u0;
      float a = m[v0 * w + u0] + tu * (m[v0 * w + u1] - m[v0 * w + u0]), b = m[v1 * w + u0] + tu * (m[v1 * w + u1] - m[v1 * w + u0]);
      int is = (int)((a + tv * (b - a)) * k + 0.5f);
      u8* p = out + Y * W + X;
      if (is > *p) *p = is;
    }
  }
}

// This moment, and whatever's there in most of the five around it: a hat doesn't blink, and a hand that's quick stays.
OUT void steady(const u8* a, const u8* b, const u8* c, const u8* d, const u8* e, u8* out, int n) {
  for (int i = 0; i < n; i += 16) {
    V A = L(a + i), B = L(b + i), C = L(c + i), D = L(d + i), E = L(e + i);
    V f = wasm_u8x16_max(wasm_u8x16_min(A, B), wasm_u8x16_min(D, E)), g = wasm_u8x16_min(wasm_u8x16_max(A, B), wasm_u8x16_max(D, E));
    V mid = wasm_u8x16_max(wasm_u8x16_min(f, g), wasm_u8x16_min(wasm_u8x16_max(f, g), C));
    S(out + i, wasm_u8x16_max(C, mid));
  }
}

static inline float step(float x, float a, float b) { float t = (x - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }

// Pulls the edge onto the edge that's in the picture (a guided filter). `room` is two pages of four numbers a pixel.
OUT void tight(const u8* m, const u8* light, u8* out, int W, int H, int R, float eps, V* room) {
  static float to[256];
  if (to[255] == 0.f) for (int i = 0; i < 256; i++) to[i] = step(i / 255.f, 0.12f, 0.7f);
  V *one = room, *two = room + W * H, row[W], sum[W];
  for (int y = 0; y < H; y++) {
    for (int x = 0; x < W; x++) { float I = light[y * W + x] * (1.f / 255.f), p = to[m[y * W + x]]; row[x] = wasm_f32x4_make(I, p, I * p, I * I); }
    V s = ALL(0.f); int n = 0;
    for (int x = 0; x < R && x < W; x++) { s = ADD(s, row[x]); n++; }
    for (int x = 0; x < W; x++) {
      if (x + R < W) { s = ADD(s, row[x + R]); n++; }
      if (x - R - 1 >= 0) { s = wasm_f32x4_sub(s, row[x - R - 1]); n--; }
      one[y * W + x] = MUL(s, ALL(1.f / n));
    }
  }
  for (int pass = 0; pass < 2; pass++) {
    V* from = pass ? two : one; int n = 0;
    for (int x = 0; x < W; x++) sum[x] = ALL(0.f);
    for (int y = 0; y < R && y < H; y++) { for (int x = 0; x < W; x++) sum[x] = ADD(sum[x], from[y * W + x]); n++; }
    for (int y = 0; y < H; y++) {
      if (y + R < H) { for (int x = 0; x < W; x++) sum[x] = ADD(sum[x], from[(y + R) * W + x]); n++; }
      if (y - R - 1 >= 0) { for (int x = 0; x < W; x++) sum[x] = wasm_f32x4_sub(sum[x], from[(y - R - 1) * W + x]); n--; }
      V per = ALL(1.f / n);
      if (pass) {
        for (int x = 0; x < W; x++) {
          V q = MUL(sum[x], per); float is = wasm_f32x4_extract_lane(q, 0) * (light[y * W + x] * (1.f / 255.f)) + wasm_f32x4_extract_lane(q, 1);
          out[y * W + x] = (u8)(step(is, 0.15f, 0.85f) * 255.f + 0.5f);
        }
        continue;
      }
      for (int x = 0; x < W; x++) {
        V q = MUL(sum[x], per); float I = wasm_f32x4_extract_lane(q, 0), p = wasm_f32x4_extract_lane(q, 1);
        float a = (wasm_f32x4_extract_lane(q, 2) - I * p) / (wasm_f32x4_extract_lane(q, 3) - I * I + eps); row[x] = wasm_f32x4_make(a, p - a * I, 0, 0);
      }
      V s = ALL(0.f); int c = 0;
      for (int x = 0; x < R && x < W; x++) { s = ADD(s, row[x]); c++; }
      for (int x = 0; x < W; x++) {
        if (x + R < W) { s = ADD(s, row[x + R]); c++; }
        if (x - R - 1 >= 0) { s = wasm_f32x4_sub(s, row[x - R - 1]); c--; }
        two[y * W + x] = MUL(s, ALL(1.f / c));
      }
    }
  }
}
