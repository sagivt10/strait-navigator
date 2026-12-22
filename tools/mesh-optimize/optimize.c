// Offline mesh optimizer for GLB files with one mesh and one material. Uses only what macOS ships: clang and ImageIO.
//   clang -O3 -o <temp>/optimize tools/mesh-optimize/optimize.c -framework ImageIO -framework CoreGraphics -framework CoreFoundation -framework CoreServices
//   <temp>/optimize in.glb <texture px> <triangles> out.glb [<texture px> <triangles> out.glb ...]     (largest first)
// 1. Edge collapse with quadric error (shape, plus how far the texture would slide). Vertices keep their original
//    place and UV, and seams only collapse along themselves, so the original UV layout stays valid.
// 2. The full model's normals are baked into the original UV layout, expressed in the small model's tangent frame.
// The source is opened read-only, and an existing output file is never overwritten.
#include <CoreFoundation/CoreFoundation.h>
#include <CoreGraphics/CoreGraphics.h>
#include <ImageIO/ImageIO.h>
#include <fcntl.h>
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>

typedef double D;
typedef uint32_t U;
typedef struct { float x, y, z; } V3;
typedef struct { float u, v; } V2;
#define NONE 0xffffffffu
#define DIE(...) do { fprintf(stderr, __VA_ARGS__); fputc('\n', stderr); exit(1); } while (0)
static V3 sub(V3 a, V3 b) { return (V3){a.x - b.x, a.y - b.y, a.z - b.z}; }
static V3 add(V3 a, V3 b) { return (V3){a.x + b.x, a.y + b.y, a.z + b.z}; }
static V3 mul(V3 a, float s) { return (V3){a.x * s, a.y * s, a.z * s}; }
static V3 cross(V3 a, V3 b) { return (V3){a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
static float dot(V3 a, V3 b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static float len(V3 a) { return sqrtf(dot(a, a)); }
static V3 unit(V3 a) { float l = len(a); return l > 1e-20f ? mul(a, 1 / l) : (V3){0, 1, 0}; }

// ---- Reading ---------------------------------------------------------------------------
static uint8_t *file, *bin;
static CFTypeRef json;
static CFTypeRef key(CFTypeRef d, const char *k) {
  if (!d) return NULL;
  CFStringRef s = CFStringCreateWithCString(NULL, k, kCFStringEncodingUTF8);
  CFTypeRef v = CFDictionaryGetValue(d, s); CFRelease(s); return v;
}
static CFTypeRef at(CFTypeRef a, long i) { return CFArrayGetValueAtIndex(a, i); }
static long num(CFTypeRef n, long other) { long v = other; if (n) CFNumberGetValue(n, kCFNumberLongType, &v); return v; }
static void skip(const char **p) { while (**p && strchr(" \n\r\t,:", **p)) (*p)++; }
// A tiny JSON reader is enough for glTF: objects, arrays, numbers, strings.
static CFTypeRef parse(const char **p) {
  skip(p);
  if (**p == '{') {
    CFMutableDictionaryRef d = CFDictionaryCreateMutable(NULL, 0, &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
    for ((*p)++;;) { skip(p); if (**p == '}') { (*p)++; return d; } CFTypeRef k = parse(p), v = parse(p); CFDictionarySetValue(d, k, v); }
  }
  if (**p == '[') {
    CFMutableArrayRef a = CFArrayCreateMutable(NULL, 0, &kCFTypeArrayCallBacks);
    for ((*p)++;;) { skip(p); if (**p == ']') { (*p)++; return a; } CFArrayAppendValue(a, parse(p)); }
  }
  if (**p == '"') {
    const char *s = ++*p;
    while (**p && **p != '"') { if (**p == '\\') (*p)++; (*p)++; }
    CFStringRef r = CFStringCreateWithBytes(NULL, (const UInt8 *)s, *p - s, kCFStringEncodingUTF8, false); (*p)++;
    return r ? r : CFSTR("?");
  }
  if (**p == 't') { *p += 4; return kCFBooleanTrue; }
  if (**p == 'f') { *p += 5; return kCFBooleanFalse; }
  if (**p == 'n') { *p += 4; return kCFNull; }
  char *e; double v = strtod(*p, &e);
  if (e == *p) DIE("bad JSON");
  *p = e; return CFNumberCreate(NULL, kCFNumberDoubleType, &v);
}
static void *accessor(long i, long *count, long *type) {
  CFTypeRef a = at(key(json, "accessors"), i), v = at(key(json, "bufferViews"), num(key(a, "bufferView"), 0));
  if (num(key(v, "byteStride"), 0) > 12) DIE("interleaved input is not supported");
  *count = num(key(a, "count"), 0); *type = num(key(a, "componentType"), 0);
  return bin + num(key(v, "byteOffset"), 0) + num(key(a, "byteOffset"), 0);
}
typedef struct { int n; uint8_t *px; } Image; // square RGBA
static Image image(CFTypeRef ref) {
  CFTypeRef im = at(key(json, "images"), num(key(at(key(json, "textures"), num(key(ref, "index"), 0)), "source"), 0));
  CFTypeRef v = at(key(json, "bufferViews"), num(key(im, "bufferView"), 0));
  CFDataRef data = CFDataCreate(NULL, bin + num(key(v, "byteOffset"), 0), num(key(v, "byteLength"), 0));
  CGImageSourceRef src = CGImageSourceCreateWithData(data, NULL);
  CGImageRef g = CGImageSourceCreateImageAtIndex(src, 0, NULL);
  if (!g) DIE("unreadable image");
  int n = (int)CGImageGetWidth(g), c = (int)CGImageGetBitsPerPixel(g) / 8; size_t row = CGImageGetBytesPerRow(g);
  if ((int)CGImageGetHeight(g) != n || CGImageGetBitsPerComponent(g) != 8) DIE("square 8-bit textures only");
  // Raw samples, never colour-managed: these are data, not a picture on this screen.
  CFDataRef raw = CGDataProviderCopyData(CGImageGetDataProvider(g));
  const uint8_t *s = CFDataGetBytePtr(raw); Image out = {n, malloc(4l * n * n)};
  for (int y = 0; y < n; y++) for (int x = 0; x < n; x++) {
    const uint8_t *q = s + y * row + x * c; uint8_t *t = out.px + 4l * (y * (long)n + x);
    t[0] = q[0]; t[1] = c > 1 ? q[1] : q[0]; t[2] = c > 2 ? q[2] : q[0]; t[3] = 255;
  }
  CFRelease(raw); CGImageRelease(g); CFRelease(src); CFRelease(data); return out;
}

// ---- The mesh: positions, wedges (position + UV) and corners -----------------------------
static long nv, nt, np;
static V3 *pos, *nrm, *pp;
static V2 *uv;
static U *wp, *tri, *head, *tail, *next_;
static uint8_t *dead;
typedef struct { D a00, a01, a02, a11, a12, a22, b0, b1, b2, c; } Q;
typedef struct { Q q; D g[2][4], w; } A; // 19 numbers
static Q *qp;
static A *qa;
static U *stamp, *mark, marker;

static void sum(void *a, const void *b, int n) { for (int i = 0; i < n; i++) ((D *)a)[i] += ((const D *)b)[i]; }
static void plane(Q *q, D x, D y, D z, D d, D w) {
  q->a00 += w * x * x; q->a01 += w * x * y; q->a02 += w * x * z; q->a11 += w * y * y; q->a12 += w * y * z; q->a22 += w * z * z;
  q->b0 += w * x * d; q->b1 += w * y * d; q->b2 += w * z * d; q->c += w * d * d;
}
static D qeval(const Q *q, V3 p) {
  D x = p.x, y = p.y, z = p.z;
  return q->a00 * x * x + q->a11 * y * y + q->a22 * z * z + 2 * (q->a01 * x * y + q->a02 * x * z + q->a12 * y * z + q->b0 * x + q->b1 * y + q->b2 * z) + q->c;
}
static D aeval(const A *a, V3 p, V2 t) {
  D e = qeval(&a->q, p), s[2] = {t.u, t.v};
  for (int k = 0; k < 2; k++) e += a->w * s[k] * s[k] - 2 * s[k] * (a->g[k][0] * p.x + a->g[k][1] * p.y + a->g[k][2] * p.z + a->g[k][3]);
  return e;
}
static int order(const void *a, const void *b) { int c = memcmp(&pos[*(U *)a], &pos[*(U *)b], 12); return c ? c : memcmp(&uv[*(U *)a], &uv[*(U *)b], 8); }
static V3 P(U w) { return pp[wp[w]]; }
static float uvarea(V2 a, V2 b, V2 c) { return (b.u - a.u) * (c.v - a.v) - (b.v - a.v) * (c.u - a.u); }

typedef struct { float c; U a, s; } H;
static H *heap;
static long hn, hc;
static void push(H h) {
  if (hn == hc) heap = realloc(heap, (hc = hc ? hc * 2 : 1 << 20) * sizeof(H));
  long i = hn++;
  while (i && heap[(i - 1) / 2].c > h.c) { heap[i] = heap[(i - 1) / 2]; i = (i - 1) / 2; }
  heap[i] = h;
}
static H pop(void) {
  H top = heap[0], h = heap[--hn]; long i = 0;
  for (;;) { long c = 2 * i + 1; if (c >= hn) break; if (c + 1 < hn && heap[c + 1].c < heap[c].c) c++; if (heap[c].c >= h.c) break; heap[i] = heap[c]; i = c; }
  heap[i] = h; return top;
}

#define EACH(a, c) for (U c = head[a]; c != NONE; c = next_[c]) if (!dead[c / 3])
static U turn(U c, int k) { return c / 3 * 3 + (c + k) % 3; }
static void prune(U a) {
  U *link = &head[a], last = NONE;
  while (*link != NONE) { if (dead[*link / 3]) *link = next_[*link]; else { last = *link; link = &next_[*link]; } }
  tail[a] = last;
}
static int around(U a, U *out, int max) {
  int n = 0;
  EACH(a, c) for (int k = 1; k < 3; k++) { U p = wp[tri[turn(c, k)]]; int i = 0; while (i < n && out[i] != p) i++; if (i == n && n < max) out[n++] = p; }
  return n;
}
typedef struct { U from, to; } Map;
/** Which wedge of b each wedge of a becomes; -1 if a texture seam would be torn. */
static int wedges(U a, U b, Map *m, int *shared) {
  int n = 0; *shared = 0;
  EACH(a, c) {
    U wa = tri[c], wb = NONE; for (int k = 1; k < 3; k++) if (wp[tri[turn(c, k)]] == b) wb = tri[turn(c, k)];
    if (wb == NONE) continue;
    (*shared)++; int i = 0; while (i < n && m[i].from != wa) i++;
    if (i < n) { if (m[i].to != wb) return -1; } else { if (n == 8) return -1; m[n++] = (Map){wa, wb}; }
  }
  EACH(a, c) { int i = 0; while (i < n && m[i].from != tri[c]) i++; if (i == n) return -1; }
  return n;
}
static D price(U a, U b, const Map *m, int n) {
  Q q = qp[a]; sum(&q, &qp[b], 10); D e = fmax(0, qeval(&q, pp[b]));
  for (int i = 0; i < n; i++) e += fmax(0, aeval(&qa[m[i].from], pp[b], uv[m[i].to])) + fmax(0, aeval(&qa[m[i].to], pp[b], uv[m[i].to]));
  return e;
}
static int allowed(U a, U b, const Map *m, int n, int shared) {
  if (!shared || shared > 2) return 0;
  // Link condition: the two fans may only meet at the triangles on the edge itself, or the surface would pinch.
  U ring[256]; int both = 0, r = around(a, ring, 256); marker++;
  for (int i = 0; i < r; i++) mark[ring[i]] = marker;
  r = around(b, ring, 256); for (int i = 0; i < r; i++) both += mark[ring[i]] == marker;
  if (both != shared) return 0;
  EACH(a, c) {
    U w1 = tri[turn(c, 1)], w2 = tri[turn(c, 2)]; if (wp[w1] == b || wp[w2] == b) continue;
    V3 p1 = P(w1), p2 = P(w2), n0 = cross(sub(p1, pp[a]), sub(p2, pp[a])), n1 = cross(sub(p1, pp[b]), sub(p2, pp[b])), s1 = sub(p1, pp[b]), s2 = sub(p2, pp[b]), s3 = sub(p2, p1);
    float l0 = len(n0), l1 = len(n1), longest = fmaxf(dot(s1, s1), fmaxf(dot(s2, s2), dot(s3, s3)));
    if (l1 < 1e-3f * longest) return 0; // sliver
    if (l0 > 1e-14f && dot(n0, n1) < .25f * l0 * l1) return 0; // folded over
    V2 to = {0, 0}; for (int i = 0; i < n; i++) if (m[i].from == tri[c]) to = uv[m[i].to];
    float u0 = uvarea(uv[tri[c]], uv[w1], uv[w2]), u1 = uvarea(to, uv[w1], uv[w2]);
    if (u0 * u1 < 0 || (u0 != 0 && fabsf(u1) < 1e-12f)) return 0; // folded over in the texture
  }
  return 1;
}
static U best(U a, int check, D *out, Map *keep, int *kn) {
  U ring[128], found = NONE; int r = around(a, ring, 128); *out = 1e300;
  for (int i = 0; i < r; i++) {
    Map m[8]; int shared, n = wedges(a, ring[i], m, &shared); if (n < 0) continue;
    D e = price(a, ring[i], m, n); if (e >= *out || (check && !allowed(a, ring[i], m, n, shared))) continue;
    *out = e; found = ring[i]; if (keep) { memcpy(keep, m, sizeof m); *kn = n; }
  }
  return found;
}
static void queue(U a) { D e; stamp[a]++; if (best(a, 0, &e, NULL, NULL) != NONE) push((H){(float)e, a, stamp[a]}); }

static void prepare(void) {
  U *o = malloc(nv * 4), *same = malloc(nv * 4);
  for (long i = 0; i < nv; i++) o[i] = (U)i;
  qsort(o, nv, 4, order); wp = malloc(nv * 4); pp = malloc(nv * sizeof(V3));
  long joined = 0;
  for (long i = 0; i < nv; i++) { // wedges that differ only in their normal become one
    int p = !i || memcmp(&pos[o[i]], &pos[o[i - 1]], 12); if (p) pp[np++] = pos[o[i]];
    wp[o[i]] = (U)(np - 1); int s = !p && !memcmp(&uv[o[i]], &uv[o[i - 1]], 8); same[o[i]] = s ? same[o[i - 1]] : o[i]; joined += s;
  }
  for (long i = 0; i < nt * 3; i++) tri[i] = same[tri[i]];
  free(o); free(same);
  dead = calloc(nt, 1); head = malloc(np * 4); tail = malloc(np * 4); next_ = malloc(nt * 12); memset(head, 255, np * 4); memset(tail, 255, np * 4);
  qp = calloc(np, sizeof(Q)); qa = calloc(nv, sizeof(A)); stamp = calloc(np, 4); mark = calloc(np, 4);
  long gone = 0;
  for (long t = 0; t < nt; t++) {
    U a = wp[tri[3 * t]], b = wp[tri[3 * t + 1]], c = wp[tri[3 * t + 2]];
    if (a == b || b == c || a == c) { dead[t] = 1; gone++; continue; }
    for (int k = 0; k < 3; k++) { U p = wp[tri[3 * t + k]]; next_[3 * t + k] = head[p]; head[p] = (U)(3 * t + k); }
  }
  fprintf(stderr, "%ld positions, %ld wedges, %ld triangles (%ld degenerate)\n", np, nv - joined, nt, gone);
}
static void quadrics(D slide) {
  long border = 0, seam = 0;
  for (long t = 0; t < nt; t++) if (!dead[t]) {
    U *w = tri + 3 * t; V3 a = P(w[0]), e1 = sub(P(w[1]), a), e2 = sub(P(w[2]), a), n = cross(e1, e2); D l = len(n); if (l < 1e-16) continue;
    V3 u = mul(n, 1 / l); D area = l / 2; Q q = {0}; plane(&q, u.x, u.y, u.z, -dot(u, a), area); for (int k = 0; k < 3; k++) sum(&qp[wp[w[k]]], &q, 10);
    // Gradient of the texture coordinates over the triangle, then the same least-squares form, scaled to world units.
    D d11 = dot(e1, e1), d12 = dot(e1, e2), d22 = dot(e2, e2), det = d11 * d22 - d12 * d12, ua = fabs(uvarea(uv[w[0]], uv[w[1]], uv[w[2]])) / 2;
    if (det > 1e-30 && ua > 1e-16) {
      A s = {0}; s.w = area * slide * fmin(area / ua, 400); const float *f = (const float *)uv;
      for (int k = 0; k < 2; k++) {
        D s0 = f[2l * w[0] + k], s1 = f[2l * w[1] + k] - s0, s2 = f[2l * w[2] + k] - s0, x = (d22 * s1 - d12 * s2) / det, y = (d11 * s2 - d12 * s1) / det;
        D g[4] = {x * e1.x + y * e2.x, x * e1.y + y * e2.y, x * e1.z + y * e2.z}; g[3] = s0 - g[0] * a.x - g[1] * a.y - g[2] * a.z;
        plane(&s.q, g[0], g[1], g[2], g[3], s.w); for (int i = 0; i < 4; i++) s.g[k][i] = s.w * g[i];
      }
      for (int k = 0; k < 3; k++) sum(&qa[w[k]], &s, 19);
    }
    for (int k = 0; k < 3; k++) { // open borders and texture seams hold their line
      U p = wp[w[k]], o = wp[w[(k + 1) % 3]]; int twin = 0;
      EACH(p, c) { if (c / 3 == t) continue; for (int j = 1; j < 3; j++) if (wp[tri[turn(c, j)]] == o) twin |= tri[c] == w[k] && tri[turn(c, j)] == w[(k + 1) % 3] ? 2 : 1; }
      if (twin & 2) continue;
      V3 e = sub(pp[o], pp[p]), m = unit(cross(e, u)); Q b = {0}; plane(&b, m.x, m.y, m.z, -dot(m, pp[p]), dot(e, e) * (twin ? .25 : 4)); sum(&qp[p], &b, 10); sum(&qp[o], &b, 10);
      if (twin) seam++; else border++;
    }
  }
  fprintf(stderr, "open border edges %ld, seam edges %ld\n", border, seam / 2);
}
static long live(void) { long n = 0; for (long t = 0; t < nt; t++) n += !dead[t]; return n; }
static long shrink(long n, long target) {
  while (n > target && hn) {
    H h = pop(); U a = h.a; if (h.s != stamp[a] || head[a] == NONE) continue;
    Map m[8]; int k = 0; D e; U b = best(a, 1, &e, m, &k);
    if (b == NONE) { stamp[a]++; continue; }
    if ((float)e > h.c * 1.001f + 1e-30f) { push((H){(float)e, a, ++stamp[a]}); continue; }
    EACH(a, c) if (wp[tri[turn(c, 1)]] == b || wp[tri[turn(c, 2)]] == b) { dead[c / 3] = 1; n--; }
    prune(a); for (U c = head[a]; c != NONE; c = next_[c]) for (int i = 0; i < k; i++) if (tri[c] == m[i].from) { tri[c] = m[i].to; break; }
    prune(b); if (head[a] != NONE) { if (tail[b] == NONE) head[b] = head[a]; else next_[tail[b]] = head[a]; tail[b] = tail[a]; }
    head[a] = tail[a] = NONE; stamp[a]++; sum(&qp[b], &qp[a], 10); for (int i = 0; i < k; i++) sum(&qa[m[i].to], &qa[m[i].from], 19);
    U ring[256]; int r = around(b, ring, 256); queue(b); for (int i = 0; i < r; i++) { prune(ring[i]); if (head[ring[i]] != NONE) queue(ring[i]); }
  }
  return n;
}

// ---- Baking ------------------------------------------------------------------------------
typedef void (*Plot)(long index, float a, float b, float c, void *data);
static void raster(V2 a, V2 b, V2 c, int n, Plot plot, void *data) {
  float ax = a.u * n - .5f, ay = a.v * n - .5f, bx = b.u * n - .5f, by = b.v * n - .5f, cx = c.u * n - .5f, cy = c.v * n - .5f, area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (area == 0) return;
  int x0 = (int)fmaxf(0, ceilf(fminf(ax, fminf(bx, cx)))), x1 = (int)fminf(n - 1, floorf(fmaxf(ax, fmaxf(bx, cx))));
  int y0 = (int)fmaxf(0, ceilf(fminf(ay, fminf(by, cy)))), y1 = (int)fminf(n - 1, floorf(fmaxf(ay, fmaxf(by, cy))));
  for (int y = y0; y <= y1; y++) for (int x = x0; x <= x1; x++) {
    float u = ((bx - x) * (cy - y) - (by - y) * (cx - x)) / area, v = ((cx - x) * (ay - y) - (cy - y) * (ax - x)) / area, w = 1 - u - v;
    if (u >= -1e-5f && v >= -1e-5f && w >= -1e-5f) plot((long)y * n + x, u, v, w, data);
  }
}
static int W;
static V3 *world, *flat;
static Image nmap;
typedef struct { V3 n[3], t, b; } Hi;
static void plothi(long i, float u, float v, float w, void *d) {
  Hi *h = d; V3 n = unit(add(add(mul(h->n[0], u), mul(h->n[1], v)), mul(h->n[2], w))), t = unit(sub(h->t, mul(n, dot(n, h->t)))), b = cross(n, t);
  if (dot(b, h->b) < 0) b = mul(b, -1);
  uint8_t *q = nmap.px + 4 * i; world[i] = unit(add(add(mul(t, q[0] / 127.5f - 1), mul(b, q[1] / 127.5f - 1)), mul(n, q[2] / 127.5f - 1)));
}
static V3 full(U w) { return pos[w]; }
/** Directions of +u, and of "up" in the normal map (which is -v in glTF). */
static void frame(const U *w, V3 (*where)(U), V3 *t, V3 *b) {
  V3 e1 = sub(where(w[1]), where(w[0])), e2 = sub(where(w[2]), where(w[0]));
  float u1 = uv[w[1]].u - uv[w[0]].u, v1 = uv[w[1]].v - uv[w[0]].v, u2 = uv[w[2]].u - uv[w[0]].u, v2 = uv[w[2]].v - uv[w[0]].v, r = u1 * v2 - u2 * v1;
  if (fabsf(r) < 1e-20f) { *t = *b = (V3){0, 0, 0}; return; }
  r = r > 0 ? 1 : -1; *t = mul(sub(mul(e1, v2), mul(e2, v1)), r); *b = mul(sub(mul(e1, u2), mul(e2, u1)), r);
}
static void bakefull(void) {
  world = calloc((long)W * W, sizeof(V3));
  for (long t = 0; t < nt; t++) { const U *w = tri + 3 * t; Hi h; for (int k = 0; k < 3; k++) h.n[k] = nrm[w[k]]; frame(w, full, &h.t, &h.b); raster(uv[w[0]], uv[w[1]], uv[w[2]], W, plothi, &h); }
}
typedef struct { V3 n, t; float s; U w; } Vtx;
static void plotlo(long i, float u, float v, float w, void *d) {
  Vtx **q = d; V3 o = world[i]; if (o.x == 0 && o.y == 0 && o.z == 0) return;
  V3 n = unit(add(add(mul(q[0]->n, u), mul(q[1]->n, v)), mul(q[2]->n, w))), t = unit(add(add(mul(q[0]->t, u), mul(q[1]->t, v)), mul(q[2]->t, w))), b = mul(cross(n, t), q[0]->s);
  V3 r = {dot(t, o), dot(b, o), dot(n, o)}; if (r.z < .05f) r.z = .05f; flat[i] = unit(r);
}
/** Grows the charts a little, so mipmaps do not pull in the background. */
static void spread(uint8_t *px, uint8_t *has, int n, int steps) {
  uint8_t *now = malloc((long)n * n);
  for (int s = 0; s < steps; s++) {
    memcpy(now, has, (long)n * n);
    for (int y = 0; y < n; y++) for (int x = 0; x < n; x++) {
      long i = (long)y * n + x; if (now[i]) continue; int c = 0, r[3] = {0};
      for (int Y = y - 1; Y <= y + 1; Y++) for (int X = x - 1; X <= x + 1; X++) { if (X < 0 || Y < 0 || X >= n || Y >= n || !now[(long)Y * n + X]) continue; c++; for (int k = 0; k < 3; k++) r[k] += px[4 * ((long)Y * n + X) + k]; }
      if (c) { has[i] = 1; for (int k = 0; k < 3; k++) px[4 * i + k] = (uint8_t)(r[k] / c); }
    }
  }
  free(now);
}
static CFDataRef encode(uint8_t *px, int n, double quality) {
  CGColorSpaceRef cs = CGColorSpaceCreateWithName(kCGColorSpaceSRGB); CGContextRef g = CGBitmapContextCreate(px, n, n, 8, 4l * n, cs, kCGImageAlphaNoneSkipLast); CGImageRef im = CGBitmapContextCreateImage(g);
  CFMutableDataRef out = CFDataCreateMutable(NULL, 0); CGImageDestinationRef d = CGImageDestinationCreateWithData(out, CFSTR("public.jpeg"), 1, NULL); CFNumberRef q = CFNumberCreate(NULL, kCFNumberDoubleType, &quality);
  const void *k[1] = {kCGImageDestinationLossyCompressionQuality}, *v[1] = {q}; CFDictionaryRef o = CFDictionaryCreate(NULL, k, v, 1, &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
  CGImageDestinationAddImage(d, im, o); if (!CGImageDestinationFinalize(d)) DIE("JPEG failed");
  return out;
}
static CFDataRef reduced(Image im, int n, double quality) {
  int f = im.n / n; uint8_t *px = malloc(4l * n * n); if (f < 1) DIE("texture is smaller than asked");
  for (int y = 0; y < n; y++) for (int x = 0; x < n; x++) for (int k = 0; k < 4; k++) { int s = 0; for (int j = 0; j < f; j++) for (int i = 0; i < f; i++) s += im.px[4l * ((y * f + j) * (long)im.n + x * f + i) + k]; px[4l * (y * (long)n + x) + k] = (uint8_t)((s + f * f / 2) / (f * f)); }
  CFDataRef d = encode(px, n, quality); free(px); return d;
}

// ---- Writing -----------------------------------------------------------------------------
static void write_glb(const char *path, int size, Image base, Image rm) {
  // Smooth normals weighted by angle, shared across texture seams; tangents belong to one side of a seam.
  V3 *sn = calloc(np, sizeof(V3)); U *slot = malloc(nv * 4); Vtx *v = malloc(nv * sizeof(Vtx)); long n = 0, m = live(); memset(slot, 255, nv * 4);
  for (long t = 0; t < nt; t++) if (!dead[t]) for (int k = 0; k < 3; k++) { U *w = tri + 3 * t; V3 a = P(w[k]), e1 = unit(sub(P(w[(k + 1) % 3]), a)), e2 = unit(sub(P(w[(k + 2) % 3]), a)), f = unit(cross(e1, e2)); U p = wp[w[k]]; sn[p] = add(sn[p], mul(f, acosf(fmaxf(-1, fminf(1, dot(e1, e2)))))); }
  for (long t = 0; t < nt; t++) if (!dead[t]) {
    V3 T, B; frame(tri + 3 * t, P, &T, &B);
    for (int k = 0; k < 3; k++) { U w = tri[3 * t + k]; if (slot[w] == NONE) { slot[w] = (U)n; v[n++] = (Vtx){unit(sn[wp[w]]), {0, 0, 0}, 0, w}; } Vtx *q = &v[slot[w]]; q->t = add(q->t, T); if (!q->s) q->s = dot(cross(q->n, T), B) < 0 ? -1 : 1; }
  }
  for (long i = 0; i < n; i++) v[i].t = unit(sub(v[i].t, mul(v[i].n, dot(v[i].n, v[i].t))));
  flat = calloc((long)W * W, sizeof(V3));
  for (long t = 0; t < nt; t++) if (!dead[t]) { U *w = tri + 3 * t; Vtx *q[3] = {&v[slot[w[0]]], &v[slot[w[1]]], &v[slot[w[2]]]}; raster(uv[w[0]], uv[w[1]], uv[w[2]], W, plotlo, q); }
  int f = W / size; uint8_t *px = malloc(4l * size * size), *has = calloc((long)size * size, 1);
  for (int y = 0; y < size; y++) for (int x = 0; x < size; x++) {
    V3 s = {0, 0, 0}; for (int j = 0; j < f; j++) for (int i = 0; i < f; i++) s = add(s, flat[(y * f + j) * (long)W + x * f + i]);
    long i = (long)y * size + x; has[i] = dot(s, s) > 1e-8f; V3 o = has[i] ? unit(s) : (V3){0, 0, 1};
    px[4 * i] = (uint8_t)lrintf((o.x + 1) * 127.5f); px[4 * i + 1] = (uint8_t)lrintf((o.y + 1) * 127.5f); px[4 * i + 2] = (uint8_t)lrintf((o.z + 1) * 127.5f); px[4 * i + 3] = 255;
  }
  spread(px, has, size, 6); CFDataRef img[3] = {reduced(base, size, .86), reduced(rm, size, .8), encode(px, size, .9)};
  long idx = n > 65535 ? 4 : 2, bytes[8] = {n * 12, n * 12, n * 16, n * 8, m * 3 * idx}, off[9] = {0};
  for (int i = 0; i < 3; i++) bytes[5 + i] = CFDataGetLength(img[i]);
  for (int i = 0; i < 8; i++) off[i + 1] = off[i] + ((bytes[i] + 3) & ~3l);
  uint8_t *b = calloc(off[8], 1); V3 lo = {1e9, 1e9, 1e9}, hi = {-1e9, -1e9, -1e9};
  for (long i = 0; i < n; i++) {
    V3 p = P(v[i].w); lo = (V3){fminf(lo.x, p.x), fminf(lo.y, p.y), fminf(lo.z, p.z)}; hi = (V3){fmaxf(hi.x, p.x), fmaxf(hi.y, p.y), fmaxf(hi.z, p.z)};
    memcpy(b + off[0] + i * 12, &p, 12); memcpy(b + off[1] + i * 12, &v[i].n, 12); memcpy(b + off[2] + i * 16, &v[i].t, 12); memcpy(b + off[2] + i * 16 + 12, &v[i].s, 4); memcpy(b + off[3] + i * 8, &uv[v[i].w], 8);
  }
  long c = 0; for (long t = 0; t < nt; t++) if (!dead[t]) for (int k = 0; k < 3; k++, c++) { U s = slot[tri[3 * t + k]]; uint16_t q = (uint16_t)s; memcpy(b + off[4] + c * idx, idx == 2 ? (void *)&q : (void *)&s, idx); }
  for (int i = 0; i < 3; i++) memcpy(b + off[5 + i], CFDataGetBytePtr(img[i]), bytes[5 + i]);
  char *j = malloc(16384);
  long z = sprintf(j, "{\"asset\":{\"version\":\"2.0\",\"generator\":\"strait-navigator mesh-optimize (source: Tripo)\"},\"scene\":0,\"scenes\":[{\"nodes\":[0]}],\"nodes\":[{\"name\":\"body\",\"mesh\":0}],"
    "\"meshes\":[{\"primitives\":[{\"attributes\":{\"POSITION\":0,\"NORMAL\":1,\"TANGENT\":2,\"TEXCOORD_0\":3},\"indices\":4,\"material\":0}]}],"
    "\"materials\":[{\"name\":\"body\",\"pbrMetallicRoughness\":{\"baseColorTexture\":{\"index\":0},\"metallicRoughnessTexture\":{\"index\":1}},\"normalTexture\":{\"index\":2}}],"
    "\"textures\":[{\"source\":0,\"sampler\":0},{\"source\":1,\"sampler\":0},{\"source\":2,\"sampler\":0}],\"samplers\":[{\"magFilter\":9729,\"minFilter\":9987}],"
    "\"images\":[{\"mimeType\":\"image/jpeg\",\"bufferView\":5},{\"mimeType\":\"image/jpeg\",\"bufferView\":6},{\"mimeType\":\"image/jpeg\",\"bufferView\":7}],\"buffers\":[{\"byteLength\":%ld}],"
    "\"accessors\":[{\"bufferView\":0,\"componentType\":5126,\"count\":%ld,\"type\":\"VEC3\",\"min\":[%.9g,%.9g,%.9g],\"max\":[%.9g,%.9g,%.9g]},{\"bufferView\":1,\"componentType\":5126,\"count\":%ld,\"type\":\"VEC3\"},"
    "{\"bufferView\":2,\"componentType\":5126,\"count\":%ld,\"type\":\"VEC4\"},{\"bufferView\":3,\"componentType\":5126,\"count\":%ld,\"type\":\"VEC2\"},{\"bufferView\":4,\"componentType\":%d,\"count\":%ld,\"type\":\"SCALAR\"}],\"bufferViews\":[",
    off[8], n, lo.x, lo.y, lo.z, hi.x, hi.y, hi.z, n, n, n, idx == 2 ? 5123 : 5125, m * 3);
  for (int i = 0; i < 8; i++) z += sprintf(j + z, "%s{\"buffer\":0,\"byteOffset\":%ld,\"byteLength\":%ld%s}", i ? "," : "", off[i], bytes[i], i < 4 ? ",\"target\":34962" : i == 4 ? ",\"target\":34963" : "");
  z += sprintf(j + z, "]}"); while (z & 3) j[z++] = ' ';
  U hd[5] = {0x46546c67, 2, (U)(28 + z + off[8]), (U)z, 0x4e4f534a}, bh[2] = {(U)off[8], 0x004e4942};
  FILE *o = fopen(path, "wbx"); if (!o) DIE("%s exists or cannot be written", path);
  fwrite(hd, 4, 5, o); fwrite(j, 1, z, o); fwrite(bh, 4, 2, o); fwrite(b, 1, off[8], o); fclose(o);
  fprintf(stderr, "%s: %ld triangles, %ld vertices, %d px, %.2f MB (geometry %.2f, colour %.2f, roughness/metal %.2f, normal %.2f)\n", path, m, n, size, (28 + z + off[8]) / 1e6, off[5] / 1e6, bytes[5] / 1e6, bytes[6] / 1e6, bytes[7] / 1e6);
  free(sn); free(slot); free(v); free(flat); free(px); free(has); free(b); free(j);
}

int main(int argc, char **argv) {
  if (argc < 5 || (argc - 2) % 3) DIE("usage: optimize in.glb <texture px> <triangles> out.glb ...");
  int fd = open(argv[1], O_RDONLY); struct stat st; if (fd < 0 || fstat(fd, &st)) DIE("cannot read %s", argv[1]);
  file = mmap(NULL, st.st_size, PROT_READ, MAP_PRIVATE, fd, 0); U *h = (U *)file; if (h[0] != 0x46546c67 || h[1] != 2) DIE("not a GLB");
  const char *p = strndup((char *)file + 20, h[3]); json = parse(&p); bin = file + 20 + h[3] + 8;
  CFTypeRef prim = at(key(at(key(json, "meshes"), 0), "primitives"), 0), attr = key(prim, "attributes"), mat = at(key(json, "materials"), 0), pbr = key(mat, "pbrMetallicRoughness"); long c, type;
  pos = accessor(num(key(attr, "POSITION"), 0), &nv, &type); nrm = accessor(num(key(attr, "NORMAL"), 0), &c, &type); uv = accessor(num(key(attr, "TEXCOORD_0"), 0), &c, &type);
  void *index = accessor(num(key(prim, "indices"), 0), &c, &type); nt = c / 3; tri = malloc(nt * 12); for (long i = 0; i < nt * 3; i++) tri[i] = type == 5125 ? ((U *)index)[i] : ((uint16_t *)index)[i];
  Image base = image(key(pbr, "baseColorTexture")), rm = image(key(pbr, "metallicRoughnessTexture")); nmap = image(key(mat, "normalTexture")); W = nmap.n;
  bakefull(); prepare(); quadrics(.12); for (long a = 0; a < np; a++) if (head[a] != NONE) queue((U)a);
  long n = live(); for (int i = 2; i < argc; i += 3) { n = shrink(n, atol(argv[i + 1])); write_glb(argv[i + 2], atoi(argv[i]), base, rm); }
  return 0;
}
