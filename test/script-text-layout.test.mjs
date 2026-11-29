// Direct Node tests of real cleaners, worker and Canvas primitive. No GUI, server or packages.
// The Canvas stand-in measures variable advances, signed ink overhangs and baseline-dependent
// ascent/descent using the CURRENT ctx font/align/baseline, rather than a fixed empty rectangle.
import assert from 'node:assert/strict';
import { cleanDrawing, createDrawingApi } from '../public/js/script-drawings-data.js';
import { safeColor, sanitizeResult } from '../public/js/script-sanitize.js';
import { ScriptDrawings } from '../public/js/script-drawings.js';
import { layoutScriptText, measureTextBounds, intersectsText, textLeaderSegments } from '../public/js/script-text-layout.js';

let count = 0;
const ok = (name, fn) => { fn(); count++; console.log(`  ok ${name}`); };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
class CanvasContext {
  constructor() {
    Object.assign(this, { font: '10px sans-serif', textAlign: 'left', textBaseline: 'middle', fillStyle: '#fff', strokeStyle: '#fff', lineWidth: 1, globalAlpha: 1, dash: [] });
    this.stack = []; this.text = []; this.strokes = []; this.fills = []; this.measures = []; this.path = [];
  }
  save() { this.stack.push(Object.fromEntries(['font', 'textAlign', 'textBaseline', 'fillStyle', 'strokeStyle', 'lineWidth', 'globalAlpha', 'dash'].map((k) => [k, this[k]]))); }
  restore() { Object.assign(this, this.stack.pop()); }
  beginPath() { this.path = []; }
  rect() {} clip() {}
  moveTo(x, y) { this.path.push(['M', x, y]); }
  lineTo(x, y) { this.path.push(['L', x, y]); }
  setLineDash(v) { this.dash = [...v]; }
  stroke() { this.strokes.push({ path: this.path.slice(), color: this.strokeStyle, width: this.lineWidth, alpha: this.globalAlpha, dash: this.dash }); }
  strokeRect(x, y, w, h) { this.strokes.push({ rect: [x, y, w, h], color: this.strokeStyle }); }
  fillRect(x, y, w, h) { this.fills.push({ x, y, w, h, color: this.fillStyle }); }
  measureText(text) {
    const size = Number.parseFloat(this.font);
    const width = [...text].reduce((sum, c) => sum + size * (/\s/.test(c) ? .32 : /[il1.,:]/.test(c) ? .28 : /[WM]/.test(c) ? .94 : c.charCodeAt(0) > 255 ? 1 : .58), 0);
    const start = this.textAlign === 'right' ? -width : this.textAlign === 'center' ? -width / 2 : 0;
    const shift = this.textBaseline === 'top' ? .8 : this.textBaseline === 'bottom' ? -.2 : .3;
    const metrics = { width, actualBoundingBoxLeft: -(start - (text.startsWith('j') ? .12 * size : 0)),
      actualBoundingBoxRight: start + width + (text.endsWith('W') ? .08 * size : 0),
      actualBoundingBoxAscent: (.72 - shift) * size, actualBoundingBoxDescent: (.18 + shift) * size };
    this.measures.push({ text, font: this.font, align: this.textAlign, baseline: this.textBaseline, metrics });
    return metrics;
  }
  fillText(text, x, y, maxWidth) {
    this.text.push({ text, x, y, font: this.font, align: this.textAlign, baseline: this.textBaseline, color: this.fillStyle, maxWidth,
      bounds: measureTextBounds(this, text, x, y, Number.parseFloat(this.font)) });
  }
}
const baseline = (position) => position === 'below' ? 'top' : position === 'above' ? 'bottom' : 'middle';
function label(id, options = {}) {
  const item = { id, text: id, color: '#ab2345', anchorX: 100, anchorY: 100, fontSize: 10, position: 'below', align: 'left', ...options };
  item.x = item.anchorX + (item.align === 'right' ? -6 : item.align === 'center' ? 0 : 6);
  item.y = item.anchorY + (item.position === 'below' ? 4 : item.position === 'above' ? -4 : 0);
  const ctx = new CanvasContext(); ctx.font = `${item.fontSize}px sans-serif`; ctx.textAlign = item.align; ctx.textBaseline = baseline(item.position);
  item.bounds = measureTextBounds(ctx, item.text, item.x, item.y, item.fontSize);
  return item;
}
function disjoint(result, width, height, obstacles = []) {
  const placed = result.filter((p) => p.status === 'placed');
  for (const [i, item] of placed.entries()) {
    assert.ok(item.bounds.left >= -1e-6 && item.bounds.right <= width + 1e-6);
    assert.ok(item.bounds.top >= -1e-6 && item.bounds.bottom <= height + 1e-6);
    for (const other of [...obstacles, ...placed.slice(0, i).map((p) => p.bounds)]) assert.equal(intersectsText(item.bounds, other, 2), false, `${item.id} overlaps ${JSON.stringify(other)}`);
    if (item.position === 'below') assert.ok(item.bounds.top > item.anchorY);
    if (item.position === 'above') assert.ok(item.bounds.bottom < item.anchorY);
  }
}
const drawText = (text, p1 = 100, options = {}) => ({ type: 'text', t1: 100, p1, fontSize: 10, position: 'below', align: 'left', color: '#e8a333', text, avoidOverlap: true, ...options });

// A small native-details DOM stand-in. It retains textContent safely, real parent ownership,
// open/toggle state and measured rectangles; no global document is needed by the Canvas path.
class Element {
  constructor(tag, doc) { this.tagName = tag; this.ownerDocument = doc; this.style = {}; this.dataset = {}; this.children = []; this.attributes = {}; this.listeners = {}; this.parentElement = null; this.open = false; this._text = ''; }
  append(...nodes) { for (const node of nodes) { node.remove(); node.parentElement = this; this.children.push(node); } }
  remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter((c) => c !== this); this.parentElement = null; }
  replaceChildren(...nodes) { for (const node of this.children) node.parentElement = null; this.children = []; this.append(...nodes); }
  set textContent(text) { this._text = String(text); this.replaceChildren(); }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  addEventListener(event, fn) { (this.listeners[event] ||= []).push(fn); }
  dispatch(event) { for (const fn of this.listeners[event.type] || []) fn(event); }
  closest(selector) { return selector === '.cell' ? this.ownerDocument.cell : null; }
  querySelector(selector) { return selector === '.legend' ? this.ownerDocument.legend : null; }
  getBoundingClientRect() {
    if (this.rect) return { ...this.rect, right: this.rect.left + this.rect.width, bottom: this.rect.top + this.rect.height };
    const parent = this.parentElement?.getBoundingClientRect() || { left: 0, top: 0 };
    const left = parent.left + (Number.parseFloat(this.style.left) || 0), top = parent.top + (Number.parseFloat(this.style.top) || 0);
    const width = Number.parseFloat(this.style.width) || 0, height = Number.parseFloat(this.style.height) || 0;
    return { left, top, right: left + width, bottom: top + height, width, height };
  }
}
function dom(width, height) {
  const doc = { createElement: (tag) => new Element(tag, doc) };
  doc.cell = new Element('cell', doc); doc.legend = new Element('legend', doc);
  doc.cell.rect = { left: 100, top: 80, width, height };
  doc.legend.rect = { left: 100, top: 80, width: 100, height: 0 };
  const host = new Element('chart', doc), pane = new Element('pane', doc);
  host.rect = pane.rect = { left: 100, top: 80, width, height }; doc.cell.append(host, doc.legend);
  return { doc, host, pane };
}
function fixture(items, width = 640, height = 320, withDOM = false) {
  const state = { width, height, xScale: 1, xShift: 0, yScale: 1, yShift: 0, theme: { bg: '#17191d', text: '#ddd', border: '#555' }, updates: 0 };
  const elements = withDOM ? dom(width, height) : null;
  const chart = { timeScale: () => ({ timeToCoordinate: (t) => typeof t === 'number' ? t * state.xScale + state.xShift : null, options: () => ({ barSpacing: 6 }) }),
    ...(elements ? { chartElement: () => elements.host, priceScale: () => ({ width: () => 0 }) } : {}) };
  const series = { priceToCoordinate: (p) => typeof p === 'number' ? p * state.yScale + state.yShift : null,
    ...(elements ? { getPane: () => ({ getHTMLElement: () => elements.pane }) } : {}) };
  const primitive = new ScriptDrawings(() => items, () => state.theme);
  primitive.attached({ chart, series, requestUpdate: () => state.updates++ });
  const paint = (layer = 'top') => {
    const ctx = new CanvasContext();
    if (elements) elements.host.rect = elements.pane.rect = { left: 100, top: 80, width: state.width, height: state.height };
    primitive.draw({ useMediaCoordinateSpace: (fn) => fn({ context: ctx, mediaSize: { width: state.width, height: state.height } }) }, layer);
    assert.equal(ctx.stack.length, 0); return ctx;
  };
  return { state, chart, series, primitive, paint, elements };
}

ok('only strict true opts into layout; legacy serialized shape is unchanged', () => {
  const base = { type: 'text', i1: 0, p1: 123, text: 'PDL' };
  const plain = cleanDrawing(base, 3, safeColor);
  for (const v of [undefined, false, null, 0, 1, 'true', [], {}]) assert.deepEqual(cleanDrawing({ ...base, avoidOverlap: v }, 3, safeColor), plain);
  assert.deepEqual(cleanDrawing({ ...base, avoidOverlap: true }, 3, safeColor), { ...plain, avoidOverlap: true });
});
ok('non-text drawings cannot smuggle layout or arbitrary nested metadata', () => {
  const line = cleanDrawing({ type: 'line', i1: 0, i2: 1, p1: 1, p2: 1, avoidOverlap: true, bounds: {} }, 3, safeColor);
  assert.equal('avoidOverlap' in line, false); assert.equal('bounds' in line, false);
});
ok('draw API preserves only safe opt-in on text and leaves price/time indices exact', () => {
  const items = []; const draw = createDrawingApi(3, items, safeColor);
  draw.text(2, 123.456789, { text: 'PDL', avoidOverlap: true, color: '#123456', fontSize: 10 });
  draw.text(2, 123.456789, { text: 'NYAM Low' });
  assert.equal(items[0].avoidOverlap, true); assert.equal('avoidOverlap' in items[1], false);
  assert.equal(items[0].p1, 123.456789); assert.equal(items[0].i1, 2);
});

let reply;
globalThis.self = { postMessage: (m) => { reply = m; } };
await import('../public/js/script-worker.js');
function run(code, ctx = {}) {
  const data = Object.fromEntries(['time', 'open', 'high', 'low', 'close', 'volume'].map((k) => [k, Float64Array.from([0, 1, 2, 3].map((i) => k === 'time' ? 1700000000 + i * 300 : 100 + i))]));
  self.onmessage({ data: { id: 1, code, data, inputs: {}, ctx: { tfSec: 300, ...ctx } } });
  return reply;
}
ok('actual worker AND page independently preserve strict opt-in without plots', () => {
  const r = run(`indicator('Names',{overlay:true}); draw.text(3,101,{text:'PDL',avoidOverlap:true}); draw.text(3,101,{text:'NYAM Low',avoidOverlap:'true'});`);
  assert.equal(r.ok, true, r.error); assert.equal(r.result.drawings[0].avoidOverlap, true);
  assert.equal('avoidOverlap' in r.result.drawings[1], false);
  const page = sanitizeResult(r.result, { bars: 4 });
  assert.equal(page.drawings[0].avoidOverlap, true); assert.equal('avoidOverlap' in page.drawings[1], false);
  assert.deepEqual(page.plots, []); assert.deepEqual(page.markers, []);
});
ok('page distrusts forged flag strings/objects even if they bypass the worker', () => {
  const r = run(`draw.text(0,100,{text:'PDL',avoidOverlap:true});`);
  for (const avoidOverlap of ['true', 1, {}]) {
    const page = sanitizeResult({ ...r.result, drawings: [{ ...r.result.drawings[0], avoidOverlap }] }, { bars: 4 });
    assert.equal('avoidOverlap' in page.drawings[0], false);
  }
});
ok('noPlots still suppresses opted-in geometry entirely', () => {
  const r = run(`draw.text(0,100,{text:'PDL',avoidOverlap:true});`, { noPlots: true });
  assert.equal(r.ok, true); assert.deepEqual(r.result.drawings, []);
});

ok('signed ink overhangs and current font are measured, not guessed from character count', () => {
  const ctx = new CanvasContext(); ctx.font = '20px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  const b = measureTextBounds(ctx, 'jW', 100, 50, 20);
  near(b.left, 97.6); assert.ok(b.right > 130); assert.ok(b.top > 50);
  assert.ok(ctx.measures[0].metrics.actualBoundingBoxAscent < 0);
  const small = label('small', { text: 'WWWW', fontSize: 8 });
  const large = label('large', { text: 'iiii', fontSize: 24 });
  assert.notEqual(small.bounds.right - small.bounds.left, large.bounds.right - large.bounds.left);
});
ok('negative bottom-baseline descent is retained, not clamped into a wrong box', () => {
  const item = label('bottom', { position: 'above', fontSize: 20 });
  assert.ok(item.bounds.bottom < item.y); near(item.bounds.bottom, item.y - .4);
});
ok('width-only and zero-ink whitespace contexts use honest nonzero conservative bounds', () => {
  const ctx = { textAlign: 'right', textBaseline: 'bottom', measureText: () => ({ width: 30 }) };
  assert.deepEqual(measureTextBounds(ctx, 'PDL', 100, 50, 12), { left: 70, right: 100, top: 38, bottom: 50 });
  ctx.measureText = () => ({ width: 15, actualBoundingBoxLeft: 0, actualBoundingBoxRight: 0, actualBoundingBoxAscent: 0, actualBoundingBoxDescent: 0 });
  assert.equal(measureTextBounds(ctx, '   ', 100, 50, 12).bottom, 50);
});
ok('the fixture really collides before layout: same-price PDL and NYAM Low', () => {
  const labels = [label('PDL'), label('NYAM Low')];
  assert.equal(intersectsText(labels[0].bounds, labels[1].bounds, 2), true);
  const result = layoutScriptText(labels, { width: 640, height: 320 });
  assert.deepEqual(result.map((p) => p.status), ['placed', 'placed']);
  near(result[0].y, labels[0].y); near(result[1].y, labels[1].y);
  assert.ok(result[1].dx !== 0); assert.equal(result[1].dy, 0); disjoint(result, 640, 320);
});
ok('near-price labels also separate using ink height rather than comparing exact prices', () => {
  const labels = Array.from({ length: 12 }, (_, i) => label(`Level ${i}`, { anchorY: 80 + (i % 4) * 1.5 }));
  const result = layoutScriptText(labels, { width: 300, height: 240 });
  assert.ok(result.every((p) => p.status === 'placed')); disjoint(result, 300, 240);
});
for (const position of ['below', 'above', 'right']) for (const align of ['left', 'center', 'right']) {
  ok(`noncolliding ${position}/${align} retains exact legacy fillText origin and baseline`, () => {
    const original = label('PDL', { position, align });
    const [item] = layoutScriptText([original], { width: 640, height: 320 });
    assert.equal(item.status, 'placed'); assert.equal(item.x, original.x); assert.equal(item.y, original.y); assert.equal(item.leader, null);
    disjoint([item], 640, 320);
  });
}
ok('below and above stack on their original side when horizontal space fills', () => {
  for (const position of ['below', 'above']) {
    const labels = Array.from({ length: 18 }, (_, i) => label(`Level ${i}`, { anchorX: 35, anchorY: 180, position }));
    const result = layoutScriptText(labels, { width: 130, height: 360 });
    assert.ok(result.every((p) => p.status === 'placed')); assert.ok(result.some((p) => p.dy !== 0));
    assert.ok(result.every((p) => position === 'below' ? p.dy >= 0 : p.dy <= 0)); disjoint(result, 130, 360);
  }
});
ok('global search beyond 96px is mandatory before declaring overflow', () => {
  const item = label('PDL', { anchorX: 20, anchorY: 90 });
  const obstacles = [{ left: 0, right: 300, top: 0, bottom: 200 }];
  const [result] = layoutScriptText([item], { width: 640, height: 200, obstacles });
  assert.equal(result.status, 'placed'); assert.ok(result.dx > 96); near(result.dy, 0); disjoint([result], 640, 200, obstacles);
});
ok('pane-edge fitting retains every character at original font and does not move the true anchor', () => {
  for (const align of ['left', 'center', 'right']) {
    const item = label('Long visible name', { anchorX: align === 'right' ? 2 : 199, align });
    const [result] = layoutScriptText([item], { width: 200, height: 200 });
    assert.equal(result.status, 'placed'); assert.equal(result.text, item.text); assert.equal(result.fontSize, 10);
    assert.equal(result.anchorX, item.anchorX); assert.equal(result.anchorY, item.anchorY); assert.ok(result.leader); disjoint([result], 200, 200);
  }
});
ok('obstacles declared after labels are still avoided; existing obstacles are not mutated', () => {
  const obstacles = [{ left: 100, right: 230, top: 90, bottom: 140 }, { left: 0, right: 80, top: 150, bottom: 190 }];
  const before = structuredClone(obstacles);
  const result = layoutScriptText([label('PDL'), label('NYAM Low')], { width: 320, height: 240, obstacles });
  assert.ok(result.every((p) => p.status === 'placed')); disjoint(result, 320, 240, obstacles); assert.deepEqual(obstacles, before);
});
ok('identical repeated PDL names are never deduplicated or merged', () => {
  const input = [label('previous-day', { text: 'PDL', p1: 123.4, t1: 10 }), label('older-day', { text: 'PDL', p1: 123.4, t1: 5 })];
  const result = layoutScriptText(input, { width: 320, height: 200 });
  assert.equal(result.length, 2); assert.deepEqual(result.map((p) => [p.id, p.text, p.p1, p.t1]), input.map((p) => [p.id, p.text, p.p1, p.t1])); disjoint(result, 320, 200);
});
ok('layout is deterministic and pure across repeated draws and obstacle permutations', () => {
  const input = Array.from({ length: 36 }, (_, i) => label(`PDL ${i}`, { anchorX: 70 + i % 3, anchorY: 100 + i % 6 }));
  const before = structuredClone(input), obstacles = [{ left: 0, right: 50, top: 0, bottom: 200 }, { left: 250, right: 310, top: 140, bottom: 220 }];
  const result = layoutScriptText(input, { width: 640, height: 320, obstacles });
  assert.deepEqual(layoutScriptText(input, { width: 640, height: 320, obstacles: obstacles.toReversed() }), result);
  assert.deepEqual(input, before); disjoint(result, 640, 320, obstacles);
});
ok('offscreen/null/nonfinite real anchors are skipped, never pinned or counted as overflow', () => {
  const input = [-1, 640, NaN, null].map((anchorX, i) => label(String(i), { anchorX }));
  input.push(label('too-low', { anchorY: 320 }));
  const result = layoutScriptText(input, { width: 640, height: 320 });
  assert.ok(result.every((p) => p.status === 'offscreen'));
});
ok('genuine one-side or too-wide capacity failures are explicit, not intersecting fake placements', () => {
  const input = [label('below', { anchorY: 99 }), label('above', { anchorY: 0, position: 'above' }), label('wide', { text: 'W'.repeat(40), fontSize: 24, anchorY: 50 })];
  const result = layoutScriptText(input, { width: 120, height: 100 });
  assert.ok(result.every((p) => p.status === 'overflow'));
  assert.deepEqual(result.map((p) => p.reason), ['no-room-on-required-side', 'no-room-on-required-side', 'text-larger-than-pane']);
});
ok('bounded 512-object density keeps every identity and paints only nonintersecting names', () => {
  const input = Array.from({ length: 512 }, (_, i) => label(`Level ${i}`, { anchorX: 40, anchorY: 20 }));
  const started = performance.now(); const result = layoutScriptText(input, { width: 240, height: 160 });
  assert.equal(result.length, 512); assert.ok(result.some((p) => p.status === 'overflow'));
  assert.equal(new Set(result.map((p) => p.id)).size, 512); disjoint(result, 240, 160);
  assert.ok(performance.now() - started < 5000, '512 bounded objects should not stall for seconds');
});
ok('thin leader segments cannot overprint text or table rectangles', () => {
  const leader = { from: { x: 0, y: 20 }, to: { x: 100, y: 20 } };
  const parts = textLeaderSegments(leader, [{ left: 30, right: 60, top: 10, bottom: 30 }]);
  assert.equal(parts.length, 2); near(parts[0].to.x, 29); near(parts[1].from.x, 61);
  assert.deepEqual(textLeaderSegments({ from: { x: 20, y: 0 }, to: { x: 20, y: 100 } }, [{ left: 10, right: 30, top: 0, bottom: 100 }]), []);
});

ok('real renderer measures actual font before layout and preserves all opted text/color/size', () => {
  const items = [drawText('PDL'), drawText('NYAM Low', 100, { color: '#83ccfa' })];
  const f = fixture(items), ctx = f.paint();
  assert.deepEqual(ctx.text.map((t) => [t.text, t.color, t.font]), items.map((i) => [i.text, i.color, '10px sans-serif']));
  assert.ok(ctx.measures.every((m) => m.font === '10px sans-serif' && m.baseline === 'top'));
  assert.ok(ctx.text.every((t) => t.maxWidth === undefined)); disjoint(f.primitive.textLayout, 640, 320);
  assert.ok(ctx.strokes.some((s) => s.width === 1 && s.dash?.join() === '2,3'));
});
ok('legacy text remains exact even when overlapping; no opt-in means no layout/UI work', () => {
  const f = fixture([drawText('PDL', 100, { avoidOverlap: undefined, fontSize: 12 }), drawText('NYAM Low', 100, { avoidOverlap: false, fontSize: 12 })], 640, 320, true);
  const ctx = f.paint(); assert.deepEqual(ctx.text.map((t) => [t.x, t.y, t.font, t.baseline]), [[106, 104, '12px sans-serif', 'top'], [106, 104, '12px sans-serif', 'top']]);
  assert.deepEqual(f.primitive.textLayout, []); assert.equal(f.primitive.textOverflow.element, null); assert.equal(ctx.strokes.length, 0);
});
ok('real renderer treats later legacy text, timestamps and stats table as immutable obstacles', () => {
  const f = fixture([drawText('PDL'), drawText('NYAM Low', 299), drawText('legacy', 100, { avoidOverlap: undefined }),
    { type: 'vline', t1: 100, width: 1, color: '#555', style: 'dotted', text: '09:30' },
    { type: 'table', rows: [['Statistics', 'Range'], ['ASIA', '12.34']], fontSize: 10, position: 'bottomRight', color: null, background: null }]);
  const ctx = f.paint(); assert.deepEqual(f.primitive.textObstacles.map((p) => p.kind), ['text', 'vline', 'table']);
  assert.equal(ctx.text.find((t) => t.text === 'legacy').x, 106); assert.equal(ctx.text.find((t) => t.text === '09:30').y, 315);
  disjoint(f.primitive.textLayout, 640, 320, f.primitive.textObstacles); assert.ok(f.primitive.textLayout.every((p) => p.status === 'placed'));
});
ok('line endpoints and box anchor geometry remain byte-for-byte equivalent with layout enabled', () => {
  const geometry = [{ type: 'line', t1: 20, p1: 100, t2: 220, p2: 100, width: 2, color: '#cc5588', style: 'dashed' },
    { type: 'box', t1: 20, p1: 80, t2: 220, p2: 120, color: '#cc5588', opacity: 15, borderWidth: 1 }];
  const plain = fixture(geometry), opted = fixture([...geometry, drawText('PDL'), drawText('NYAM Low')]);
  assert.deepEqual(opted.paint('bottom').fills, plain.paint('bottom').fills);
  assert.deepEqual(opted.paint().strokes.filter((s) => s.width === 2), plain.paint().strokes);
  assert.equal('autoscaleInfo' in opted.primitive, false); assert.equal('priceAxisViews' in opted.primitive, false);
});
ok('pan, zoom, price transform and resize remeasure and reproject on EVERY actual draw', () => {
  const f = fixture([drawText('PDL'), drawText('NYAM Low')]); f.paint();
  f.state.xScale = 1.5; f.state.xShift = 35; f.state.yScale = .7; f.state.yShift = 20; f.state.width = 260;
  const ctx = f.paint(); assert.ok(ctx.measures.length >= 2);
  assert.ok(f.primitive.textLayout.every((p) => p.anchorX === 185 && p.anchorY === 90)); disjoint(f.primitive.textLayout, 260, 320);
  const snapshot = structuredClone(f.primitive.textLayout); f.paint(); assert.deepEqual(f.primitive.textLayout, snapshot);
});
ok('dark/light themes and 240/280/320px panes retain all ordinary fixture names with zero overflow', () => {
  const names = ['PDL', 'NYAM Low', 'PDH', 'NYAM High', 'PWL', 'PWH', 'ASIA.H', 'LONDON.L'];
  for (const width of [240, 280, 320]) for (const theme of [{ bg: '#fff', text: '#222', border: '#ddd' }, { bg: '#16191d', text: '#ddd', border: '#555' }]) {
    const f = fixture(names.map((name, i) => drawText(name, 100 + (i % 2) * 2, { t1: 120 })), width, 320, true); f.state.theme = theme;
    const ctx = f.paint(); assert.equal(ctx.text.length, names.length); assert.ok(f.primitive.textLayout.every((p) => p.status === 'placed'));
    assert.equal(f.primitive.textOverflow.element, null); disjoint(f.primitive.textLayout, width, 320);
  }
});
ok('offscreen renderer anchors produce no name, no edge pin and no overflow disclosure', () => {
  const f = fixture([drawText('left', 100, { t1: -1 }), drawText('right', 100, { t1: 640 }), drawText('high', -1), drawText('low', 320)], 640, 320, true);
  assert.deepEqual(f.paint().text, []); assert.ok(f.primitive.textLayout.every((p) => p.status === 'offscreen')); assert.equal(f.primitive.textOverflow.element, null);
});
ok('extreme density exposes every overflow identity in native accessible details, never draws them overlapped', () => {
  const items = Array.from({ length: 80 }, (_, i) => drawText(`PDL ${i}`, 30, { p1: 30.123456789, t1: 60, color: i % 2 ? '#ff1122' : '#44aaff' }));
  const f = fixture(items, 160, 100, true), ctx = f.paint(), { primitive: p } = f;
  const over = p.textLayout.filter((r) => r.status === 'overflow'), placed = p.textLayout.filter((r) => r.status === 'placed');
  assert.ok(over.length > 0); assert.equal(ctx.text.length, placed.length); disjoint(p.textLayout, 160, 100, p.textObstacles);
  const details = p.textOverflow.element, [summary, list] = details.children;
  assert.equal(details.tagName, 'details'); assert.ok('scriptTextOverflow' in details.dataset); assert.equal(list.children.length, over.length);
  assert.equal(summary.textContent, `+${over.length}`); assert.match(summary.attributes['aria-label'], /expand.*zoom in/);
  for (const record of over) {
    const row = list.children.find((r) => r.dataset.scriptTextIndex === String(record.id));
    assert.ok(row); assert.equal(row.dataset.text, record.text); assert.equal(row.dataset.price, String(record.p1)); assert.equal(row.dataset.time, String(record.t1)); assert.equal(row.dataset.color, record.color);
    assert.ok(row.textContent.includes(record.text)); assert.ok(row.textContent.includes(String(record.p1))); assert.equal(row.children[0].style.background, record.color);
  }
});
ok('expanded overflow is scrollable and its entire measured region becomes a layout obstacle', () => {
  const f = fixture(Array.from({ length: 80 }, (_, i) => drawText(`Level ${i}`, 20, { t1: 60 })), 240, 160, true); f.paint();
  const panel = f.primitive.textOverflow.element; panel.open = true; panel.dispatch({ type: 'toggle' }); assert.equal(f.state.updates, 1);
  f.paint(); assert.equal(f.primitive.textOverflow.element, panel); assert.equal(panel.children[1].style.overflowY, 'auto');
  assert.ok(Number.parseFloat(panel.children[1].style.height) > 0); assert.equal(f.primitive.textOverflow.mode, 'pane');
  assert.ok(f.primitive.textObstacles.some((p) => p.kind === 'overflow')); disjoint(f.primitive.textLayout, 240, 160, f.primitive.textObstacles);
});
ok('disclosure interactions stop chart handlers without cancelling native keyboard/toggle/scroll', () => {
  const f = fixture(Array.from({ length: 40 }, (_, i) => drawText(`Name ${i}`, 20, { t1: 40 })), 120, 80, true); f.paint();
  const panel = f.primitive.textOverflow.element; let stopped = 0;
  for (const type of ['pointerdown', 'mousedown', 'click', 'dblclick', 'wheel', 'keydown']) panel.dispatch({ type, stopPropagation: () => stopped++, preventDefault: () => assert.fail('native action must remain enabled') });
  assert.equal(stopped, 6);
  // App drawing click/pointer handlers use capture on chart-host. The panel must be a sibling,
  // not just rely on stopPropagation after an ancestor has already begun a drawing gesture.
  assert.equal(panel.parentElement, f.elements.doc.cell); assert.notEqual(panel.parentElement, f.elements.host);
});
ok('overflow plain text is not HTML and identical redraws preserve disclosure/scroll nodes', () => {
  const f = fixture([drawText('<img src=x onerror=alert(1)>', 1, { position: 'above' })], 160, 100, true); f.paint();
  const panel = f.primitive.textOverflow.element, list = panel.children[1], row = list.children[0];
  assert.equal(row.children[1].textContent, '<img src=x onerror=alert(1)>'); assert.equal('innerHTML' in row, false);
  f.paint(); assert.equal(f.primitive.textOverflow.element, panel); assert.equal(list.children[0], row);
});
ok('when even a badge cannot fit, diagnosed normal-flow legend fallback retains all full identities', () => {
  const f = fixture([drawText('Complete name', 1, { t1: 1, position: 'above' })], 40, 20, true); f.paint();
  const p = f.primitive; assert.equal(p.textOverflow.mode, 'legend-flow'); assert.equal(p.textOverflow.element.parentElement, f.elements.doc.legend);
  assert.equal(p.textOverflow.element.children[1].children[0].dataset.text, 'Complete name');
  assert.equal(p.textLayout[0].status, 'overflow');
});
ok('hidden/detach/empty/new legacy results remove overflow immediately with no stale identities', () => {
  const items = [drawText('Full name', 1, { position: 'above' })], f = fixture(items, 160, 100, true); f.paint();
  const panel = f.primitive.textOverflow.element; f.primitive.setHidden(true);
  assert.equal(panel.parentElement, null); assert.equal(f.primitive.textOverflow.element, null); assert.deepEqual(f.primitive.textLayout, []);
  f.primitive.setHidden(false); f.paint(); assert.ok(f.primitive.textOverflow.element);
  items[0] = drawText('Legacy', 40, { avoidOverlap: undefined }); f.paint(); assert.equal(f.primitive.textOverflow.element, null);
  items[0] = drawText('Full name', 1, { position: 'above' }); f.paint(); f.primitive.detached(); assert.equal(f.primitive.textOverflow.element, null);
  f.primitive.attached({ chart: f.chart, series: f.series }); f.paint(); items.length = 0; f.paint(); assert.equal(f.primitive.textOverflow.element, null);
});
ok('restoring adequate pane space unfolds overflow names back to canvas and removes details', () => {
  const items = Array.from({ length: 40 }, (_, i) => drawText(`Level ${i}`, 10, { t1: 30 }));
  const f = fixture(items, 120, 60, true); f.paint(); assert.ok(f.primitive.textOverflow.element);
  f.state.width = 1000; f.state.height = 600; const ctx = f.paint(); assert.equal(ctx.text.length, 40);
  assert.ok(f.primitive.textLayout.every((p) => p.status === 'placed')); assert.equal(f.primitive.textOverflow.element, null); disjoint(f.primitive.textLayout, 1000, 600);
});
ok('unplaced diagnostics retain natural measurements separately, never fake final paint rectangles', () => {
  const input = label('too wide', { text: 'W'.repeat(40), anchorX: 20, anchorY: 20 });
  const [result] = layoutScriptText([input], { width: 40, height: 40 });
  assert.equal(result.status, 'overflow'); assert.equal('x' in result, false); assert.equal('y' in result, false); assert.equal('bounds' in result, false);
  assert.deepEqual(result.preferred, { x: input.x, y: input.y, bounds: input.bounds });
});
ok('unusual glyph ink crossing a natural baseline still stays strictly on the price-line side', () => {
  for (const position of ['below', 'above']) {
    const input = label('accent', { position });
    input.bounds = { left: 100, right: 130, top: 97, bottom: 110 };
    const [result] = layoutScriptText([input], { width: 300, height: 300 });
    assert.equal(result.status, 'placed'); disjoint([result], 300, 300);
    assert.ok(position === 'below' ? result.dy >= 0 : result.dy <= 0);
  }
});
ok('dense final overflow list survives preview/reservation redraws and is keyboard scrollable', () => {
  const f = fixture(Array.from({ length: 80 }, (_, i) => drawText(`Level ${i}`, 20, { t1: 60 })), 240, 160, true); f.paint();
  const panel = f.primitive.textOverflow.element; panel.open = true; f.paint();
  const list = panel.children[1], rows = [...list.children];
  assert.equal(list.attributes.tabindex, '0'); assert.match(list.attributes['aria-label'], /names, prices/);
  f.paint(); assert.equal(f.primitive.textOverflow.element, panel); assert.deepEqual(list.children, rows);
  for (let i = 0; i < rows.length; i++) assert.equal(list.children[i], rows[i]);
});
ok('overflow overlay uses its own pane left scale and pane offset rather than pane-zero geometry', () => {
  const f = fixture(Array.from({ length: 120 }, (_, i) => drawText(`Level ${i}`, 20, { t1: 60 })), 240, 160, true);
  f.series.getPane = () => ({ getHTMLElement: () => f.elements.pane, priceScale: (id) => { assert.equal(id, 'left'); return { width: () => 36 }; } });
  f.paint(); const panel = f.primitive.textOverflow;
  assert.equal(panel.mode, 'pane'); near(panel.element.getBoundingClientRect().left, f.elements.pane.rect.left + 36 + panel.bounds.left);
});
// Frozen Chromium native metrics from source-Gnvfqo/table-clipping-diagnostic.json.
// These are real ink overhangs, not an assumption that measureText.width contains the glyphs.
const nativeTableMetrics = Object.fromEntries([
  ['N/20', 22.249969482421875, 0, 22.699981689453125, 5.796875],
  ['Last Range', 50.50830078125, 0, 50.96830749511719, 6.796875],
  ['Average', 36.8740234375, 1, 37.33403015136719, 6.796875],
  ['ASIA', 21.049957275390625, 1, 21.969970703125, 4.796875],
  ...['299.1186', '276.8573', '200.2699', '252.1942'].map((text) => [text, 41.629913330078125, 0, 42.079925537109375, 4.796875]),
].map(([text, width, left, right, descent]) => [text, { width, actualBoundingBoxLeft: left, actualBoundingBoxRight: right,
  actualBoundingBoxAscent: 4.203125, actualBoundingBoxDescent: descent }]));
class TableInkContext extends CanvasContext {
  constructor(metrics = nativeTableMetrics) { super(); this.metrics = metrics; this.clipBounds = null; this.clipStack = []; this.rectPath = null; this.painted = []; }
  save() { super.save(); this.clipStack.push(this.clipBounds && { ...this.clipBounds }); }
  restore() { super.restore(); this.clipBounds = this.clipStack.pop(); }
  beginPath() { super.beginPath(); this.rectPath = null; }
  rect(x, y, width, height) { this.rectPath = { left: x, top: y, right: x + width, bottom: y + height }; }
  clip() {
    if (!this.rectPath) return;
    const r = this.rectPath, previous = this.clipBounds;
    this.clipBounds = previous ? { left: Math.max(previous.left, r.left), top: Math.max(previous.top, r.top),
      right: Math.min(previous.right, r.right), bottom: Math.min(previous.bottom, r.bottom) } : { ...r };
  }
  measureText(text) {
    if (!this.metrics[text]) return super.measureText(text);
    const size = Number.parseFloat(this.font), scale = size / 10;
    const metrics = Object.fromEntries(Object.entries(this.metrics[text]).map(([key, value]) => [key, value * scale]));
    const start = this.textAlign === 'right' ? -metrics.width : this.textAlign === 'center' ? -metrics.width / 2 : 0;
    if (Number.isFinite(metrics.actualBoundingBoxLeft)) metrics.actualBoundingBoxLeft -= start;
    if (Number.isFinite(metrics.actualBoundingBoxRight)) metrics.actualBoundingBoxRight += start;
    this.measures.push({ text, font: this.font, align: this.textAlign, baseline: this.textBaseline, metrics }); return metrics;
  }
  fillText(text, x, y, maxWidth) {
    const m = this.measureText(text), size = Number.parseFloat(this.font);
    // Independent raw ink oracle: deliberately NOT production measureTextBounds.
    const ink = { left: x - (m.actualBoundingBoxLeft ?? 0), right: x + (m.actualBoundingBoxRight ?? m.width),
      top: y - (m.actualBoundingBoxAscent ?? size / 2), bottom: y + (m.actualBoundingBoxDescent ?? size / 2) };
    this.painted.push({ text, x, y, ink, advance: m.width, clip: this.clipBounds && { ...this.clipBounds } });
    super.fillText(text, x, y, maxWidth);
  }
}
const tableItem = (rows, options = {}) => ({ type: 'table', rows, fontSize: 10, position: 'topRight', color: '#739abc', background: '#17191d', ...options });
function tableInkFits(ctx) {
  for (const p of ctx.painted) {
    assert.ok(p.clip, `${p.text} must have a real cell clip`);
    assert.ok(p.ink.left >= p.clip.left + 1 - 1e-7 && p.ink.right <= p.clip.right - 1 + 1e-7,
      `${p.text} ink ${JSON.stringify(p.ink)} escaped buffered cell ${JSON.stringify(p.clip)}`);
    assert.ok(p.x >= p.clip.left + 1 - 1e-7 && p.x + p.advance <= p.clip.right - 1 + 1e-7, `${p.text} advance escaped buffered cell`);
    assert.ok(p.ink.top >= p.clip.top - 1e-7 && p.ink.bottom <= p.clip.bottom + 1e-7);
  }
  assert.equal(ctx.stack.length, 0); assert.equal(ctx.clipStack.length, 0); assert.equal(ctx.clipBounds, null);
}
ok('native N/20 and Last Range right ink beyond advance is not cropped by the actual cell clip', () => {
  near(nativeTableMetrics['N/20'].actualBoundingBoxRight - nativeTableMetrics['N/20'].width, .45001220703125);
  assert.ok(nativeTableMetrics['Last Range'].actualBoundingBoxRight > nativeTableMetrics['Last Range'].width);
  const ctx = new TableInkContext(), primitive = new ScriptDrawings(() => []);
  primitive.drawTable(ctx, tableItem([['N/20', 'Last Range']]), 640, 320, {}); tableInkFits(ctx);
  assert.deepEqual(ctx.painted.map((p) => p.text), ['N/20', 'Last Range']);
});
ok('native ASIA and Average left ink get a paint inset without clipping the opposite edge', () => {
  const ctx = new TableInkContext(), primitive = new ScriptDrawings(() => []), item = tableItem([['Average', 'ASIA']]);
  primitive.drawTable(ctx, item, 640, 320, {}); tableInkFits(ctx);
  for (const p of ctx.painted) near(p.x - p.clip.left, 2); // 1px native left overhang + 1 CSS px safety.
  assert.ok(ctx.text.every((p) => p.font === '10px sans-serif' && p.color === item.color && p.maxWidth === undefined));
});
ok('cross-row left and right maxima reserve their combined column extent in both row orders', () => {
  for (const rows of [[['Average'], ['299.1186']], [['299.1186'], ['Average']]]) {
    const ctx = new TableInkContext(), primitive = new ScriptDrawings(() => []), item = tableItem(rows);
    const layout = primitive.tableLayout(ctx, item, 640, 320);
    // max(single-cell union width) is 42.0799; the common 1px overhang inset plus both
    // 1 CSS px safety edges requires 45.0799, regardless of which row appears first.
    near(layout.cols[0], 3 + nativeTableMetrics['299.1186'].actualBoundingBoxRight);
    primitive.drawTable(ctx, item, 640, 320, {}); tableInkFits(ctx);
    near(ctx.painted[0].x, ctx.painted[1].x);
  }
});
ok('signed left bearings do not erase advance-only space or add a false left overhang', () => {
  const ctx = new TableInkContext({
    inset: { width: 18, actualBoundingBoxLeft: -3, actualBoundingBoxRight: 11 },
    overhang: { width: 9, actualBoundingBoxLeft: 4, actualBoundingBoxRight: 8 },
  });
  const primitive = new ScriptDrawings(() => []), item = tableItem([['inset'], ['overhang']]);
  const layout = primitive.tableLayout(ctx, item, 640, 320);
  near(layout.cols[0], 24); near(layout.colInsets[0], 5); // [-4,18] + 1px per side.
  primitive.drawTable(ctx, item, 640, 320, {}); tableInkFits(ctx);
});
ok('table measurement uses its paint font/left/middle state and restores arbitrary incoming state', () => {
  const primitive = new ScriptDrawings(() => []);
  for (const fontSize of [8, 10, 12, 24]) for (const position of ['topLeft', 'topRight', 'bottomLeft', 'bottomRight']) {
    // Captured native metrics are for 10px only; other fonts use the variable-size mock,
    // rather than pretending hinted Chromium ink is linearly scalable between font sizes.
    const ctx = new TableInkContext(fontSize === 10 ? nativeTableMetrics : {}), item = tableItem([['N/20', 'Average'], ['ASIA', '299.1186']], { fontSize, position });
    Object.assign(ctx, { font: '22px serif', textAlign: 'right', textBaseline: 'top' });
    const layout = primitive.tableLayout(ctx, item, 640, 320);
    assert.equal(ctx.font, '22px serif'); assert.equal(ctx.textAlign, 'right'); assert.equal(ctx.textBaseline, 'top');
    primitive.drawTable(ctx, item, 640, 320, {}); tableInkFits(ctx);
    assert.ok(ctx.measures.every((m) => m.font === `${fontSize}px sans-serif` && m.align === 'left' && m.baseline === 'middle'));
    assert.equal(ctx.font, '22px serif'); assert.equal(ctx.textAlign, 'right'); assert.equal(ctx.textBaseline, 'top');
    near(position.endsWith('Right') ? layout.x + layout.w : layout.x, position.endsWith('Right') ? 630 : 10);
    near(position.startsWith('bottom') ? layout.y + layout.h : layout.y, position.startsWith('bottom') ? 310 : 54);
  }
});
ok('width-only table metrics reserve advance plus safety insets and bounded plain text', () => {
  const ctx = new TableInkContext({ 'N/20': { width: 22.249969482421875 }, Average: { width: 36.8740234375 } });
  const primitive = new ScriptDrawings(() => []), item = tableItem([['N/20', 'Average']]);
  const layout = primitive.tableLayout(ctx, item, 640, 320);
  assert.deepEqual(layout.cols, [24.249969482421875, 38.8740234375]);
  primitive.drawTable(ctx, item, 640, 320, {}); tableInkFits(ctx);
  near(ctx.painted[0].x, layout.x + 8 + 1); near(ctx.painted[1].x, layout.x + 8 + layout.cols[0] + 14 + 1);
});
ok('table obstacle and actually painted outer rectangle use exactly the same ink-aware layout', () => {
  const table = tableItem([['N/20', 'Last Range', 'Average'], ['ASIA', '276.8573', '299.1186'], ['ASIA', '200.2699', '252.1942']]);
  const f = fixture([drawText('PDL', 50, { t1: 230 }), table], 400, 200), ctx = new TableInkContext();
  f.primitive.draw({ useMediaCoordinateSpace: (fn) => fn({ context: ctx, mediaSize: { width: 400, height: 200 } }) }, 'top');
  const obstacle = f.primitive.textObstacles.find((r) => r.kind === 'table'), painted = ctx.fills[0];
  assert.deepEqual({ left: obstacle.left, top: obstacle.top, right: obstacle.right, bottom: obstacle.bottom },
    { left: painted.x, top: painted.y, right: painted.x + painted.w, bottom: painted.y + painted.h });
  disjoint(f.primitive.textLayout, 400, 200, [obstacle]);
  // Only table cells have cell clips; opt-in labels retain the enclosing pane clip instead.
  tableInkFits({ ...ctx, painted: ctx.painted.filter((p) => p.text !== 'PDL') });
});
ok('narrow ink-aware tables retain pane bounds and nonoverlapping cell clips without changing text/font', () => {
  const primitive = new ScriptDrawings(() => []), rows = [['Average', 'N/20', 'Last Range'], ['299.1186', 'ASIA', '276.8573']];
  for (const width of [80, 120, 240]) {
    const ctx = new TableInkContext(), item = tableItem(rows), layout = primitive.tableLayout(ctx, item, width, 160);
    primitive.drawTable(ctx, item, width, 160, {});
    near(layout.w, Math.min(width - 20, layout.natural)); near(layout.x + layout.w, width - 10);
    for (const [i, p] of ctx.painted.entries()) {
      assert.ok(p.clip.left >= layout.x && p.clip.right <= layout.x + layout.w);
      if (i % 3) assert.ok(ctx.painted[i - 1].clip.right <= p.clip.left);
    }
    assert.deepEqual(ctx.text.map((p) => p.text), rows.flat());
    assert.ok(ctx.text.every((p) => p.font === '10px sans-serif' && p.maxWidth === undefined && p.color === item.color));
  }
});
console.log(`\n${count} script text layout checks passed`);
