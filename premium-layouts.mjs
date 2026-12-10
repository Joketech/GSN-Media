// Premium layouts for the Design studio. Each layout is an art-directed poster or editorial composition written in code,
// so the lettering is precise, never garbled, and stays editable in the normal editor. The cinematic picture comes from
// the picture maker; brand colours are used only as accents. Used by the server (checks, tests) and by the browser (previews).

export const LAYOUTS = [
  { id: 'cover', name: 'Magazine cover', note: 'Huge masthead title, the person in front of it, cover lines.' },
  { id: 'giant', name: 'Giant poster', note: 'Full picture, giant condensed headline across the bottom.' },
  { id: 'behind', name: 'Title behind the person', note: 'Huge title in the middle with the person standing in front of it.' },
  { id: 'editorial', name: 'Editorial split', note: 'Picture and an elegant serif story side by side, like a magazine page.' },
  { id: 'luxury', name: 'Luxury centre', note: 'Dark cinematic picture, fine frame, centred letter-spaced title.' },
  { id: 'corner', name: 'Quiet corner', note: 'Lots of picture and calm space, a small precise text block in a corner.' },
  { id: 'lesson', name: 'Teaching post', note: 'Big lesson headline with up to three numbered points.' },
  { id: 'thumbnail', name: 'Bold thumbnail', note: 'Person large on one side, 2 to 4 punchy words on the other.' },
];

// Headline font + text font pairs that look premium together.
export const FONT_PAIRS = [
  { id: 'bodoni', head: 'bodoni', body: 'manrope', upper: true, name: 'Bodoni and Manrope (fashion magazine)' },
  { id: 'italiana', head: 'italiana', body: 'jost', upper: true, name: 'Italiana and Jost (luxury, airy)' },
  { id: 'cinzel', head: 'cinzel', body: 'cormorant', upper: true, name: 'Cinzel and Cormorant (classic luxury)' },
  { id: 'playfair', head: 'playfair', body: 'dmsans', upper: false, name: 'Playfair and DM Sans (editorial)' },
  { id: 'fraunces', head: 'fraunces', body: 'outfit', upper: false, name: 'Fraunces and Outfit (warm modern)' },
  { id: 'league', head: 'leaguegothic', body: 'inter', upper: true, name: 'League Gothic and Inter (poster)' },
  { id: 'anton', head: 'anton', body: 'manrope', upper: true, name: 'Anton and Manrope (bold)' },
  { id: 'shoulders', head: 'bigshoulders', body: 'spacegrotesk', upper: true, name: 'Big Shoulders and Space Grotesk (urban)' },
  { id: 'syne', head: 'syne', body: 'dmsans', upper: false, name: 'Syne and DM Sans (creative studio)' },
  { id: 'gloock', head: 'gloock', body: 'figtree', upper: false, name: 'Gloock and Figtree (premium serif)' },
];

// Sizes the studio offers (all are normal editor sizes).
export const SIZES = [
  { id: 'instagram-post', name: 'Post 4:5', w: 1080, h: 1350, picture: 'portrait' },
  { id: 'instagram-square', name: 'Square 1:1', w: 1080, h: 1080, picture: 'square' },
  { id: 'instagram-story', name: 'Story, Reel or TikTok 9:16', w: 1080, h: 1920, picture: 'portrait' },
  { id: 'youtube-thumbnail', name: 'YouTube thumbnail 16:9', w: 1280, h: 720, picture: 'landscape' },
  { id: 'linkedin-post', name: 'LinkedIn post', w: 1200, h: 627, picture: 'landscape' },
  { id: 'print-a4', name: 'A4 poster', w: 1240, h: 1754, picture: 'portrait' },
];

// Where the subject should sit in the picture for each layout, so the lettering has calm space.
export const COMPOSITION = {
  cover: 'Subject centred, head in the upper middle, with sky or plain background behind the top third for a masthead.',
  giant: 'Subject in the upper two thirds, the lower third calm and darker for large lettering.',
  behind: 'Subject centred and facing the camera, plain uncluttered background so a title can sit behind them.',
  editorial: 'Subject framed tightly, beautiful natural light, works when cropped to a tall panel.',
  luxury: 'Moody low-key light, deep shadows, rich textures, calm centre for a title.',
  corner: 'Wide calm scene with lots of negative space, subject small and off to one side.',
  lesson: 'Atmospheric scene related to the topic, softly lit, darker on the left side for text.',
  thumbnail: 'Subject on one side looking towards the camera with a strong expression, the other side plain.',
};

const FONT_W = { anton: 0.8, bebas: 0.7, leaguegothic: 0.6, bigshoulders: 0.72, oswald: 0.82, bodoni: 0.98, italiana: 0.95, cinzel: 1.18, cormorant: 0.86, prata: 1.02, gloock: 0.98, syne: 1.16, fraunces: 1.0, playfair: 1.0, dmserif: 0.98, lora: 0.98, manrope: 1.06, jost: 0.96, outfit: 1.0, spacegrotesk: 1.06, figtree: 1.0, dmsans: 1.0, montserrat: 1.12, poppins: 1.1, inter: 1, sans: 1, serif: 0.95 };
const charEm = ch => (/[A-Z]/.test(ch) ? 0.68 : /[a-z]/.test(ch) ? 0.52 : /[0-9]/.test(ch) ? 0.56 : ch === ' ' ? 0.28 : /[ilI|.,:;'!]/.test(ch) ? 0.3 : /[mwMW@]/.test(ch) ? 0.8 : 0.55);
const clean = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && v !== null));
const HEX = /^#[0-9a-f]{6}$/i;
const r2 = v => +(+v).toFixed(2);

export const sizeOf = id => SIZES.find(s => s.id === id) || SIZES[0];
export const pairOf = id => FONT_PAIRS.find(p => p.id === id) || FONT_PAIRS[0];
export const layoutOf = id => LAYOUTS.find(l => l.id === id) || LAYOUTS[0];

/* A drawing board in page widths: the page is 100 wide and 100*ar high. Text and shapes are stored the editor's way
   (text top and shape y/h in % of the page height), and every element is remembered in paint order. */
function board(W, H, k = 1, bake = false) {
  const ar = H / W, Hu = 100 * ar, texts = [], shapes = [], paint = [], ends = [], fades = [];
  const wordEm = (word, font, upper, bold) => { let e = 0; for (const ch of upper ? word.toUpperCase() : word) e += charEm(ch); return e * (FONT_W[font] ?? 1) * (bold ? 1.07 : 1) * 1.05; };
  const lines = (t, s, w, font = 'inter', upper = false, bold = false, sp = 0) => {
    const max = w / (s * k), space = 0.28 * (FONT_W[font] ?? 1), extra = (sp || 0) / 100;
    let n = 0;
    for (const raw of String(t).split('\n')) {
      let cur = 0, row = 1;
      for (const word of raw.split(/\s+/).filter(Boolean)) {
        const e = wordEm(word, font, upper, bold) + word.length * extra;
        if (e > max) { row += Math.ceil(e / max) - (cur ? 0 : 1); cur = e % max; }
        else if (cur && cur + space + e > max) { row++; cur = e; }
        else cur += (cur ? space : 0) + e;
      }
      n += raw.trim() ? row : 1;
    }
    return Math.max(1, n);
  };
  const longest = (t, font, upper, bold, sp = 0) => Math.max(0.1, ...String(t).split(/\s+/).map(x => wordEm(x, font, upper, bold) + x.length * (sp || 0) / 100));
  // Biggest size (in % of page width) that keeps the text within maxLines lines and every word inside the box.
  const fit = (t, w, max, min, maxLines, font, upper = true, bold = true, sp = 0) => {
    for (let s = max; s >= min; s -= 0.25) if (lines(t, s, w, font, upper, bold, sp) <= maxLines && longest(t, font, upper, bold, sp) * s * k <= w) return s;
    return min;
  };
  const text = (t, o) => {
    if (t === undefined || t === null || String(t).trim() === '') return o.y;
    const s = Math.max(1, Math.min(30, (o.s ?? 3.6) * k)), w = o.w ?? 84, font = o.f ?? 'inter', lh = o.lh ?? 118, n = lines(t, s / k, w, font, o.u, o.b, o.sp);
    ends.push({ text: String(t), top: o.y, end: o.y + (s * lh / 100) * n, x: o.x, w });
    paint.push('text:' + texts.length);
    texts.push(clean({ text: String(t), left: r2(o.x), top: r2(o.y / ar), boxWidth: r2(Math.max(8, w)), size: r2(s), color: o.c ?? '#FFFFFF', font, bold: !!o.b, italic: !!o.i, uppercase: o.u ? true : undefined, align: o.a ?? 'left', lineHeight: lh, spacing: o.sp, opacity: o.op, effect: o.fx }));
    return o.y + (s * lh / 100) * n;
  };
  const shape = (kind, x, y, w, h, fill, extra = {}) => {
    paint.push('shape:' + shapes.length);
    shapes.push(clean({ kind, x: r2(x), y: r2(y / ar), w: r2(Math.max(1, w)), h: r2(Math.max(1, h / ar)), fill, ...extra }));
  };
  // A soft gradient made of stacked see-through bands (the editor has no gradient fill): darkest at `from`.
  const fade = (from, to, colour, steps = 8, each = 12) => {
    // In the browser the fade is painted smoothly into the picture itself (no visible bands); elsewhere it is made of see-through bands.
    if (bake) { fades.push({ from: r2(from / Hu * 100), to: r2(to / Hu * 100), colour, alpha: r2(Math.min(0.9, 1 - Math.pow(1 - Math.max(10, each) / 100, steps))) }); return; }
    // Band i reaches from the dark edge `from` part of the way towards `to`, so the overlap is darkest at `from`.
    for (let i = 0; i < steps; i++) {
      const p = from + ((to - from) * (i + 1)) / steps, top = Math.min(from, p), h = Math.abs(p - from);
      shape('rect', 0, top, 100, Math.max(1, h), colour, { opacity: Math.max(10, each) });
    }
  };
  return { k, ar, Hu, texts, shapes, paint, ends, fades, lines, fit, text, shape, fade, wordEm };
}

const darken = (hex, k = 0.55) => { const n = parseInt(hex.slice(1), 16); const c = [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.round(v * (1 - k))); return '#' + c.map(v => v.toString(16).padStart(2, '0')).join(''); };
const pointsOf = t => String(t || '').split(/\s*(?:\||\n|;)\s*/).map(x => x.trim()).filter(Boolean).slice(0, 3);

/**
 * Builds one design page.
 * o = { layout, fonts, size, copy:{kicker, headline, support, cta, handle}, accent, accent2,
 *       picture: data URL or null, person: {src, w, h} or null, overlay: 'light'|'medium'|'strong', side: 'left'|'right'|'center' }
 * Returns { title, platform, template_id, status, pages:[page] } ready for the editor.
 */
export function compose(o) {
  // If any line would run off the page (very long words), the whole layout steps its lettering down until it fits.
  let last;
  for (const k of [1, 0.92, 0.84, 0.76, 0.68, 0.6]) { last = build(o, k); if (!issues(last.b).length) break; }
  return last.design;
}
// A layout is only accepted when no line runs off the page and no two blocks of text overlap.
const issues = b => b.ends.filter((e, i) => e.top < -0.2 || e.end > b.Hu + 0.5 || b.ends.some((f, j) => j !== i && e.top < f.end - 0.3 && f.top < e.end - 0.3 && e.x < f.x + f.w - 0.3 && f.x < e.x + e.w - 0.3));

/** Lines of text that would run off the page (used by the tests and the quality check). */
export function overflow(o) {
  let b;
  for (const k of [1, 0.92, 0.84, 0.76, 0.68, 0.6]) { b = build(o, k).b; if (!issues(b).length) break; }
  return issues(b).map(e => ({ ...e, page: b.Hu }));
}

function build(o, k = 1) {
  const size = sizeOf(o.size), L = layoutOf(o.layout).id, F = pairOf(o.fonts);
  const b = board(size.w, size.h, k, !!o.bake && !!o.picture), { Hu, ar } = b, wide = ar < 0.8;
  const accent = HEX.test(o.accent || '') ? o.accent : '#FA754E', accent2 = HEX.test(o.accent2 || '') ? o.accent2 : '#54B77D';
  const dark = '#0B0A0A', light = '#FFFFFF', paper = '#F6F1EA';
  const c = o.copy || {}, head = String(c.headline || '').trim() || 'Your headline', kicker = String(c.kicker || '').trim(), support = String(c.support || '').trim(), cta = String(c.cta || '').trim(), handle = String(c.handle || '').trim();
  const shade = { light: 9, medium: 13, strong: 17 }[o.overlay] ?? 13;
  const side = ['left', 'right', 'center'].includes(o.side) ? o.side : 'right';
  const person = o.person && o.person.src && o.person.w > 0 && o.person.h > 0 ? o.person : null;
  let pageImage = o.picture || undefined, background = dark, ink = light;
  const m = wide ? 6 : 8;
  const placePerson = (heightU, anchor = 'center', bottomU = Hu) => {
    if (!person) return;
    // A cut-out of the page's own picture lines up exactly when it covers the whole page, so the person steps in front of the title.
    if (person.fullPage) { b.shape('rect', 0, 0, 100, Hu, undefined, { src: person.src, px: 50, py: 50, z: 100 }); return; }
    const hh = Math.min(heightU, Hu), ww = Math.min(100, (person.w / person.h) * hh * (1));
    const x = anchor === 'left' ? -2 : anchor === 'right' ? 102 - ww : (100 - ww) / 2;
    b.shape('rect', x, bottomU - hh, ww, hh, undefined, { src: person.src, px: 50, py: 50, z: 100 });
  };
  const button = (t, x, y, s, fill, color, font) => {
    if (!t) return y;
    const w = Math.min(90, b.wordEm(t, font, true, true) * s + s * 4.4), h = s * 2.6;
    b.shape('pill', x, y, w, h, fill);
    b.text(t, { x, y: y + (h - s * 1.15) / 2, w, s, c: color, a: 'center', b: true, f: font, u: true, lh: 100, sp: 6 });
    return y + h;
  };

  if (L === 'cover') {
    b.fade(0, Hu * 0.42, dark, 7, shade);
    b.fade(Hu, Hu * 0.6, dark, 7, shade);
    const ts = b.fit(head, 96, wide ? 16 : 24, 7, 2, F.head, true, false, 2);
    const mastY = wide ? 4 : 5;
    b.text(kicker, { x: m, y: mastY, w: 60, s: wide ? 1.8 : 2.4, c: accent, b: true, u: true, sp: 18, f: F.body });
    const end = b.text(head, { x: 2, y: mastY + (wide ? 3 : 4), w: 96, s: ts, f: F.head, u: true, a: 'center', lh: 92, sp: 2 });
    placePerson(Hu - (mastY + ts * 0.55), 'center');
    let y = Math.max(end + 4, Hu * 0.66);
    if (support) { b.shape('rect', m, y, 0.9, wide ? 8 : 10, accent); y = b.text(support, { x: m + 3, y, w: wide ? 40 : 46, s: wide ? 2.2 : 3.1, c: light, b: true, f: F.body, lh: 122 }) + 3; }
    const cy = Math.max(Hu - (wide ? 9 : 12), y);
    button(cta, m, cy, wide ? 1.8 : 2.4, accent, light, F.body);
    b.text(handle, { x: 55, y: cy + (wide ? 1.5 : 2), w: 100 - m - 55, s: wide ? 1.6 : 2.1, c: light, a: 'right', f: F.body, op: 85, sp: 8, u: true });
  }

  if (L === 'giant') {
    if (person && !person.fullPage) placePerson(Hu * 0.85, wide ? 'right' : 'center', Hu);
    b.fade(Hu, Hu * (wide ? 0.25 : 0.4), dark, 8, shade + 1);
    // The whole block (headline, line, button) is measured first and sits on the bottom edge.
    const w = 100 - m * 2, ts = b.fit(head, w, wide ? 14 : 22, 6, wide ? 2 : 3, F.head, true, true, 1);
    const n = b.lines(head, ts, w, F.head, true, true, 1);
    const sS = wide ? 1.9 : 2.8, sW = wide ? 60 : w, sN = support ? b.lines(support, sS, sW, F.body) : 0;
    const bS = wide ? 1.7 : 2.3, gap = wide ? 2.5 : 3.5, bH = cta ? bS * b.k * 2.6 + gap : 0;
    let y = Hu - (wide ? 6 : 9) - bH - (support ? sN * sS * b.k * 1.25 + 1.5 : 0) - ts * b.k * 0.92 * n;
    y = Math.max(y, kicker ? (wide ? 8 : 10) : 4);
    if (kicker) { b.shape('rect', m, y - (wide ? 3.6 : 5), 8, 0.5, accent); b.text(kicker, { x: m + 10, y: y - (wide ? 4.6 : 6.4), w: w - 10, s: wide ? 1.7 : 2.3, c: accent, b: true, u: true, sp: 16, f: F.body }); }
    y = b.text(head, { x: m, y, w, s: ts, f: F.head, u: true, b: true, lh: 92, sp: 1 });
    if (support) y = b.text(support, { x: m, y: y + 1.5, w: sW, s: sS, c: light, f: F.body, op: 92, lh: 125 });
    if (cta) button(cta, m, y + gap, bS, accent, light, F.body);
    b.text(handle, { x: 50, y: wide ? 4 : 5, w: 100 - m - 50, s: wide ? 1.5 : 2, c: light, a: 'right', f: F.body, op: 80, u: true, sp: 8 });
  }

  if (L === 'behind') {
    b.fade(Hu, Hu * 0.55, dark, 6, shade);
    if (!person) b.shape('rect', 0, 0, 100, Hu, dark, { opacity: 18 });
    const ts = b.fit(head, 98, wide ? 20 : 30, 8, 2, F.head, true, true, 0);
    const n = b.lines(head, ts, 98, F.head, true, true, 0), y0 = Math.max(wide ? 8 : 11, Hu * (wide ? 0.3 : 0.32) - (ts * k * 0.9 * n) / 2);
    b.text(kicker, { x: m, y: wide ? 4 : 6, w: 100 - m * 2, s: wide ? 1.7 : 2.3, c: light, b: true, u: true, sp: 22, a: 'center', f: F.body, op: 90 });
    b.text(head, { x: 1, y: y0, w: 98, s: ts, f: F.head, u: true, b: true, a: 'center', lh: 88, c: person ? accent : light, fx: person ? undefined : 'shadow' });
    placePerson(Hu * (wide ? 0.92 : 0.8), 'center');
    let y = Hu - (wide ? 16 : 22);
    if (support) y = b.text(support, { x: 12, y, w: 76, s: wide ? 1.9 : 2.7, c: light, a: 'center', f: F.body, b: true, lh: 122 }) + 2;
    if (cta) { const s = wide ? 1.7 : 2.3, w = Math.min(90, b.wordEm(cta, F.body, true, true) * s + s * 4.4); button(cta, (100 - w) / 2, Math.min(y, Hu - (wide ? 8 : 10)), s, accent, light, F.body); }
  }

  if (L === 'editorial') {
    background = paper; ink = '#1B1714';
    const picShape = (x, y, w, h) => b.shape('rect', x, y, w, h, '#2A2522', o.picture ? { src: o.picture, px: 50, py: 40, z: 100 } : {});
    pageImage = undefined;
    if (wide) {
      picShape(46, 0, 54, Hu);
      const w = 38, x = 5;
      let y = Hu * 0.14;
      if (kicker) { b.shape('rect', x, y, 6, 0.45, accent); y = b.text(kicker, { x, y: y + 2, w, s: 1.6, c: accent, b: true, u: true, sp: 14, f: F.body }) + 2; }
      const ts = b.fit(head, w, 7, 3.4, 4, F.head, F.upper, false, 0);
      y = b.text(head, { x, y, w, s: ts, f: F.head, c: ink, u: F.upper || undefined, lh: 104 }) + 2.5;
      if (support) y = b.text(support, { x, y, w, s: 1.75, c: '#4A413B', f: F.body, lh: 140 }) + 3;
      if (cta) b.text(cta + '  →', { x, y: Math.min(y, Hu - 9), w, s: 1.7, c: accent, b: true, u: true, sp: 10, f: F.body });
    } else {
      const ph = Hu * (ar < 1.1 ? 0.48 : 0.6);
      picShape(0, 0, 100, ph);
      let y = ph + (Hu - ph) * 0.12;
      b.text(handle, { x: m, y: ph - 6, w: 84, s: 1.9, c: light, u: true, sp: 14, f: F.body, op: 90 });
      if (kicker) { b.shape('rect', m, y, 7, 0.5, accent); y = b.text(kicker, { x: m + 9, y: y - 1.1, w: 70, s: 2.2, c: accent, b: true, u: true, sp: 14, f: F.body }) + 2.6; }
      const ts = b.fit(head, 100 - m * 2, 10, 4.6, 3, F.head, F.upper, false, 0);
      y = b.text(head, { x: m, y, w: 100 - m * 2, s: ts, f: F.head, c: ink, u: F.upper || undefined, lh: 102 }) + 2.4;
      if (support) y = b.text(support, { x: m, y, w: 100 - m * 2, s: 2.7, c: '#4A413B', f: F.body, lh: 138 }) + 2;
      if (cta) b.text(cta + '  →', { x: m, y: Math.min(y + 1, Hu - 8), w: 84, s: 2.3, c: accent, b: true, u: true, sp: 10, f: F.body });
    }
  }

  if (L === 'luxury') {
    b.shape('rect', 0, 0, 100, Hu, dark, { opacity: Math.min(60, 24 + shade * 1.4) });
    const inset = wide ? 3 : 4;
    b.shape('rect', inset, inset, 100 - inset * 2, Hu - inset * 2, undefined, { line: '#E9D6A8', lineW: 2 });
    const w = 76, ts = b.fit(head, w, wide ? 7.5 : 9.5, 4, 3, F.head, true, false, 14);
    const n = b.lines(head, ts, w, F.head, true, false, 14), mid = Hu / 2;
    let y = mid - (ts * 1.12 * n) / 2 - (kicker ? (wide ? 5 : 7) : 0);
    if (kicker) y = b.text(kicker, { x: 12, y, w: 76, s: wide ? 1.5 : 2, c: '#E9D6A8', u: true, sp: 30, a: 'center', f: F.body }) + (wide ? 2.5 : 3.5);
    y = b.text(head, { x: 12, y, w, s: ts, f: F.head, u: true, a: 'center', sp: 14, lh: 112 }) + (wide ? 2 : 3);
    b.shape('rect', 44, y, 12, 0.35, '#E9D6A8'); y += wide ? 3 : 4.5;
    if (support) y = b.text(support, { x: 15, y, w: 70, s: wide ? 1.9 : 2.8, a: 'center', f: F.body === 'cormorant' ? 'cormorant' : F.body, i: true, c: '#F3EBDD', lh: 130 }) + 2;
    if (cta) b.text(cta, { x: 15, y: Math.max(Hu - (wide ? 10 : 13), y + 2), w: 70, s: wide ? 1.5 : 2, a: 'center', c: '#E9D6A8', u: true, sp: 26, f: F.body, b: true });
  }

  if (L === 'corner') {
    const left = side !== 'left';
    if (person && !person.fullPage) placePerson(Hu * 0.78, left ? 'right' : 'left');
    b.fade(Hu, Hu * 0.5, dark, 7, Math.max(9, shade - 2));
    const w = wide ? 40 : 62, x = left ? m : 100 - m - w;
    const ts = b.fit(head, w, wide ? 5.5 : 7.5, 3, 3, F.head, F.upper, true, 0);
    const n = b.lines(head, ts, w, F.head, F.upper, true, 0);
    let y = Hu - (wide ? 8 : 12) - ts * 1.04 * n - (support ? (wide ? 6 : 8) : 0) - (kicker ? 4 : 0);
    if (kicker) y = b.text(kicker, { x, y, w, s: wide ? 1.5 : 2, c: accent, b: true, u: true, sp: 16, f: F.body, a: left ? 'left' : 'right' }) + 1.6;
    y = b.text(head, { x, y, w, s: ts, f: F.head, u: F.upper || undefined, b: true, lh: 104, a: left ? 'left' : 'right' }) + 1.5;
    if (support) b.text(support, { x, y, w, s: wide ? 1.6 : 2.3, f: F.body, op: 90, lh: 132, a: left ? 'left' : 'right' });
    b.text([handle, cta].filter(Boolean).join('   ·   '), { x: m, y: wide ? 4 : 5, w: 100 - m * 2, s: wide ? 1.4 : 1.9, u: true, sp: 14, f: F.body, op: 85, a: left ? 'right' : 'left' });
  }

  if (L === 'lesson') {
    b.shape('rect', 0, 0, 100, Hu, dark, { opacity: Math.min(55, 20 + shade * 1.6) });
    b.fade(0, Hu, darken(accent, 0.7), 6, 10);
    const w = wide ? 56 : 84, pts = pointsOf(support);
    let y = wide ? 7 : 9;
    y = b.text(kicker || 'Lesson', { x: m, y, w, s: wide ? 1.7 : 2.4, c: accent, b: true, u: true, sp: 16, f: F.body }) + (wide ? 2 : 3);
    const ts = b.fit(head, w, wide ? 7 : 9.5, 4, 4, F.head, F.upper, true, 0);
    const headEnd = b.text(head, { x: m, y, w: wide ? 46 : w, s: wide ? Math.min(ts, b.fit(head, 46, 7, 3.4, 4, F.head, F.upper, true, 0)) : ts, f: F.head, u: F.upper || undefined, b: true, lh: 102 });
    // On wide pages the points sit in a right-hand column so nothing runs off the bottom.
    const px = wide ? 56 : m, pw = wide ? 100 - 56 - m : w;
    y = wide ? (pts.length ? Hu * 0.2 : headEnd + 3) : headEnd + 5;
    pts.forEach((p, i) => {
      const s = wide ? 1.9 : 2.8;
      b.text(String(i + 1).padStart(2, '0'), { x: px, y, w: wide ? 5.5 : 10, s: s * 1.6, c: accent, b: true, f: F.head, lh: 100 });
      y = Math.max(y + s * 1.7, b.text(p, { x: px + (wide ? 6 : 11), y: y + s * 0.2, w: pw - (wide ? 6 : 11), s, f: F.body, lh: 128 })) + (wide ? 2.4 : 2.6);
    });
    if (wide) y = headEnd + 3;
    if (!pts.length && support) y = b.text(support, { x: m, y, w, s: wide ? 2 : 2.9, f: F.body, lh: 130 }) + 3;
    button(cta, m, Math.max(y + 2, Hu * (wide ? 0.72 : 0.7)), wide ? 1.7 : 2.3, accent, light, F.body);
    b.text(handle, { x: 50, y: Hu - (wide ? 6.5 : 9), w: 100 - m - 50, s: wide ? 1.4 : 1.9, a: 'right', u: true, sp: 10, f: F.body, op: 80 });
  }

  if (L === 'thumbnail') {
    const textLeft = side !== 'left';
    b.shape('rect', textLeft ? 0 : 42, 0, 58, Hu, dark, { opacity: Math.min(55, 20 + shade * 1.4) });
    const w = wide ? 50 : 84, x = textLeft ? m : 100 - m - w;
    const words = head;
    const ts = b.fit(words, w, wide ? 13 : 18, 5, 3, F.head, true, true, 0);
    const n = b.lines(words, ts, w, F.head, true, true, 0);
    let y = (Hu - ts * 0.95 * n) / 2 - (kicker ? 3 : 0);
    if (kicker) { const s = wide ? 2.2 : 3, kw = Math.min(w, b.wordEm(kicker, F.body, true, true) * s + 3); b.shape('rect', x - 1, y - s * 1.6, kw + 2, s * 1.5, accent); b.text(kicker, { x, y: y - s * 1.45, w: kw, s, c: light, b: true, u: true, f: F.body, lh: 100 }); }
    b.text(words, { x, y, w, s: ts, f: F.head, u: true, b: true, lh: 92, fx: 'outline', a: textLeft ? 'left' : 'right' });
    placePerson(Hu * 0.98, textLeft ? 'right' : 'left');
  }

  // Shrink text the same way the editor's first page expects (it has an 8% inset), exactly like the rest of the studio.
  for (const t of b.texts) { t.size = r2(Math.min(30, t.size / 0.84)); t.boxWidth = r2(Math.min(150, t.boxWidth / 0.84)); }
  const page = clean({
    title: head.slice(0, 120), deckLayout: 'blank', hideDeco: true, hideArt: true, numbering: 'off',
    background, ink, accent, pageFill: background, pageImage,
    textLayers: Object.fromEntries(['title', 'body', 'kicker', 'brandText', 'footerText'].map(k => [k, { hide: true }])),
    texts: b.texts, shapes: b.shapes, layerOrder: b.paint.slice(0, 60),
  });
  const design = { title: head.slice(0, 120), platform: size.id, template_id: 0, status: 'draft', pages: [page] };
  if (b.fades.length) Object.defineProperty(design, 'fades', { value: b.fades, enumerable: false });
  return { b, design };
}

/* ---------- Carousels: the cover above, then one page per point, then a call-to-action page. ----------
   Inner pages reuse pictures you already have (this run's pictures and any kept ones), cropped differently on each page,
   so a 5-page carousel costs the same as a single post. */
export const PAGE_COUNTS = [1, 3, 5, 7];
const POSTERS = ['cover', 'giant', 'behind', 'corner', 'luxury', 'thumbnail'];

function fitted(make) {
  let last;
  for (const k of [1, 0.92, 0.84, 0.76, 0.68, 0.6]) { last = make(k); if (!issues(last).length) break; }
  return last;
}

function innerPage(o, i, n, k) {
  const size = sizeOf(o.size), F = pairOf(o.fonts), b = board(size.w, size.h, k), { Hu, ar } = b, wide = ar < 0.8;
  const accent = HEX.test(o.accent || '') ? o.accent : '#FA754E', dark = '#0B0A0A', paper = '#F6F1EA';
  const s = o.slides[i - 1] || {}, title = String(s.title || '').trim() || `Point ${i}`, body = String(s.body || '').trim();
  const pool = (o.pool || []).filter(p => p && p.src), pic = pool.length ? pool[(i - 1 + (o.poolOffset || 0)) % pool.length] : null;
  const crop = [[50, 30, 120], [25, 50, 135], [75, 45, 130], [50, 70, 125], [35, 35, 140], [65, 60, 128]][(i - 1) % 6];
  const handle = String(o.copy?.handle || '').trim(), m = wide ? 6 : 8;
  const light = !POSTERS.includes(o.layout);  // editorial and lesson carousels use a light paper page; posters stay cinematic
  const ink = light ? '#1B1714' : '#FFFFFF', soft = light ? '#4A413B' : '#EDE6DD';
  let background = light ? paper : dark;
  if (light) {
    // Picture panel on top (or on the right on wide pages), the lesson on paper underneath.
    const ph = wide ? Hu : Hu * (ar < 1.1 ? 0.42 : 0.46);
    if (wide) b.shape('rect', 52, 0, 48, Hu, '#2A2522', pic ? { src: pic.src, px: crop[0], py: crop[1], z: crop[2] } : {});
    else b.shape('rect', 0, 0, 100, ph, '#2A2522', pic ? { src: pic.src, px: crop[0], py: crop[1], z: crop[2] } : {});
    const x = m, w = wide ? 40 : 100 - m * 2;
    let y = wide ? Hu * 0.14 : ph + (wide ? 4 : 6);
    y = b.text(String(i + 1).padStart(2, '0'), { x, y, w: 20, s: wide ? 4.5 : 7, c: accent, f: F.head, lh: 100 }) + (wide ? 1.5 : 2);
    const ts = b.fit(title, w, wide ? 4.8 : 7.2, 3, 3, F.head, F.upper, false, 0);
    y = b.text(title, { x, y, w, s: ts, f: F.head, c: ink, u: F.upper || undefined, lh: 104 }) + (wide ? 2 : 3);
    if (body) b.text(body, { x, y, w, s: wide ? 1.8 : 3, f: F.body, c: soft, lh: 140 });
  } else {
    // Full cinematic picture, deeply shaded, the lesson set large on top of it.
    if (pic) b.shape('rect', 0, 0, 100, Hu, dark, { src: pic.src, px: crop[0], py: crop[1], z: crop[2] });
    b.shape('rect', 0, 0, 100, Hu, dark, { opacity: 62 });
    b.shape('rect', 0, Hu * 0.55, 100, Hu * 0.45, dark, { opacity: 30 });
    const w = wide ? 70 : 100 - m * 2;
    let y = wide ? Hu * 0.2 : Hu * 0.3;
    b.shape('rect', m, y, 8, 0.5, accent);
    y = b.text(String(i + 1).padStart(2, '0'), { x: m + 10, y: y - (wide ? 1.6 : 2.4), w: 20, s: wide ? 2.6 : 3.6, c: accent, b: true, f: F.body, lh: 100, sp: 10 }) + (wide ? 4 : 6);
    const ts = b.fit(title, w, wide ? 6 : 10, 4, 3, F.head, F.upper, true, 0);
    y = b.text(title, { x: m, y, w, s: ts, f: F.head, c: ink, u: F.upper || undefined, b: true, lh: 100 }) + (wide ? 2.5 : 4);
    if (body) b.text(body, { x: m, y, w: wide ? 62 : w, s: wide ? 1.9 : 3, f: F.body, c: soft, lh: 138 });
  }
  // Footer: handle, page number and a thin progress line.
  const fy = Hu - (wide ? 5 : 6.5), fs = wide ? 1.3 : 1.8;
  b.text(handle, { x: m, y: fy, w: 50, s: fs, c: light ? '#7A6E66' : '#CFC6BC', u: true, sp: 12, f: F.body, op: 90 });
  b.text(`${i + 1} / ${n}`, { x: 70, y: fy, w: 100 - m - 70, s: fs, c: light ? '#7A6E66' : '#CFC6BC', a: 'right', f: F.body, b: true, sp: 8 });
  b.shape('rect', 0, Hu - 0.8, 100, 0.8, light ? '#E4DACF' : '#2A2522');
  b.shape('rect', 0, Hu - 0.8, 100 * (i + 1) / n, 0.8, accent);
  b.page = clean({ title: title.slice(0, 120), deckLayout: 'blank', hideDeco: true, hideArt: true, numbering: 'off', background, ink, accent, pageFill: background,
    textLayers: Object.fromEntries(['title', 'body', 'kicker', 'brandText', 'footerText'].map(x => [x, { hide: true }])), texts: b.texts, shapes: b.shapes, layerOrder: b.paint.slice(0, 60) });
  return b;
}

function ctaPage(o, n, k) {
  const size = sizeOf(o.size), F = pairOf(o.fonts), b = board(size.w, size.h, k), { Hu, ar } = b, wide = ar < 0.8;
  const accent = HEX.test(o.accent || '') ? o.accent : '#FA754E', dark = '#0B0A0A';
  const pool = (o.pool || []).filter(p => p && p.src), pic = pool[0] || null;
  if (pic) b.shape('rect', 0, 0, 100, Hu, dark, { src: pic.src, px: 50, py: 50, z: 110 });
  b.shape('rect', 0, 0, 100, Hu, dark, { opacity: 66 });
  const title = String(o.ctaTitle || '').trim() || 'Ready for the next step?', cta = String(o.copy?.cta || '').trim() || 'Follow for more', handle = String(o.copy?.handle || '').trim();
  const w = 76, ts = b.fit(title, w, wide ? 7 : 10, 4, 3, F.head, F.upper, true, 0), nl = b.lines(title, ts, w, F.head, F.upper, true, 0);
  let y = Hu / 2 - (ts * k * 1.02 * nl) / 2 - (wide ? 4 : 6);
  y = b.text('Your next step', { x: 12, y, w: 76, s: wide ? 1.5 : 2.1, c: accent, a: 'center', b: true, u: true, sp: 20, f: F.body }) + (wide ? 2 : 3);
  y = b.text(title, { x: 12, y, w, s: ts, f: F.head, c: '#FFFFFF', u: F.upper || undefined, b: true, a: 'center', lh: 102 }) + (wide ? 3 : 5);
  const s = wide ? 1.8 : 2.5, bw = Math.min(80, b.wordEm(cta, F.body, true, true) * s * k + s * 4.4), bh = s * k * 2.6;
  b.shape('pill', (100 - bw) / 2, y, bw, bh, accent);
  b.text(cta, { x: (100 - bw) / 2, y: y + (bh - s * k * 1.15) / 2, w: bw, s, c: '#FFFFFF', a: 'center', b: true, f: F.body, u: true, lh: 100, sp: 6 });
  b.text(handle, { x: 12, y: Hu - (wide ? 7 : 9), w: 76, s: wide ? 1.5 : 2, c: '#E9E2DA', a: 'center', u: true, sp: 14, f: F.body });
  b.shape('rect', 0, Hu - 0.8, 100, 0.8, accent);
  b.page = clean({ title: title.slice(0, 120), deckLayout: 'blank', hideDeco: true, hideArt: true, numbering: 'off', background: dark, ink: '#FFFFFF', accent, pageFill: dark,
    textLayers: Object.fromEntries(['title', 'body', 'kicker', 'brandText', 'footerText'].map(x => [x, { hide: true }])), texts: b.texts, shapes: b.shapes, layerOrder: b.paint.slice(0, 60) });
  return b;
}

/**
 * A whole carousel: o is the same as compose(o) plus pages (1, 3, 5 or 7), slides [{title, body}] for the middle pages,
 * ctaTitle for the last page, and pool [{src}] of pictures to reuse inside.
 */
export function composeCarousel(o) {
  const design = compose(o);
  const n = PAGE_COUNTS.includes(Number(o.pages)) ? Number(o.pages) : 1;
  if (n === 1 || o.size === 'youtube-thumbnail') return design;
  for (let i = 1; i <= n - 2; i++) design.pages.push(fitted(k => innerPage(o, i, n, k)).page);
  design.pages.push(fitted(k => ctaPage(o, n, k)).page);
  return design;
}

/** Text that would run off or overlap on any carousel page (for tests). */
export function carouselIssues(o) {
  const n = Number(o.pages) || 1, out = [];
  for (let i = 1; i <= n - 2; i++) out.push(...issues(fitted(k => innerPage(o, i, n, k))).map(e => ({ ...e, page: i + 1 })));
  if (n > 1) out.push(...issues(fitted(k => ctaPage(o, n, k))).map(e => ({ ...e, page: n })));
  return out;
}
