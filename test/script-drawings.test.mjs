// Direct Node tests of the actual worker/result boundary/primitive/chart lifecycle. No packages installed.
import assert from 'node:assert/strict';
import { sanitizeResult, coerceParam, validInputKey, normalizeTimeInput } from '../public/js/script-sanitize.js';
import { createDrawingApi, collectScriptNotices } from '../public/js/script-drawings-data.js';
import { ScriptDrawings } from '../public/js/script-drawings.js';
import { applyEntryVisibility } from '../public/js/entry-visibility.js';
let count = 0;
const ok = (name, fn) => { fn(); count++; console.log('  ok ' + name); };
let reply;
globalThis.self = { postMessage: (m) => { reply = m; } };
await import('../public/js/script-worker.js');
function run(code, inputs = {}, ctx = {}) {
  const data = Object.fromEntries(['time', 'open', 'high', 'low', 'close', 'volume'].map((k) => [k, Float64Array.from([0, 1, 2, 3].map((i) => k === 'time' ? 1700000000 + i * 300 : 100 + i))]));
  self.onmessage({ data: { id: 1, code, data, inputs, ctx: { tfSec: 300, ...ctx } } });
  if (reply.ok) reply.result = sanitizeResult(reply.result, { bars: 4 });
  return reply;
}
const source = `indicator('Geometry', {overlay:true, shortName:'G', inputsInLegend:false});
const color=input('Color','#abCDEF',{key:'asia_color',type:'color',group:'SESSIONS',inline:'asia',hideLabel:true,tooltip:'Session color'});
const start=input('Start','09:30',{key:'asia_start',type:'time',group:'SESSIONS',inline:'asia'});
const rows=input('Rows','// comment\\n0930, blue, NY Open',{key:'open_rows',type:'textarea',group:'OPEN'});
draw.box(0,104,1,99,{color,opacity:15});
draw.line(1,104,3,104,{color,width:2,style:'dashed'});
draw.text(3,104,{text:'ASIA.H',color,position:'below',fontSize:10});
draw.vline(2,{color,text:start,style:'dotted'});
draw.table([['Session','Range'],['ASIA','5.00']],{position:'bottomRight'});
notify('test','A local message');`;
let result;
ok('worker and page carry the complete bounded drawing API', () => {
  const r = run(source); assert.equal(r.ok, true, r.error); result = r.result;
  assert.deepEqual(result.drawings.map((d) => d.type), ['box','line','text','vline','table']);
  assert.equal(result.drawings[2].position, 'below'); assert.equal(result.plots.length, 0);
  assert.equal(result.meta.inputsInLegend, false); assert.equal(result.notices[0].key, 'test');
});
ok('metadata, stable keys and native input types survive actual worker sanitation', () => {
  assert.deepEqual(result.inputs.map((p) => p.key), ['asia_color','asia_start','open_rows']);
  assert.deepEqual(result.inputs.map((p) => p.type), ['color','time','textarea']);
  assert.equal(result.inputs[0].group, 'SESSIONS'); assert.equal(result.inputs[0].inline, 'asia');
  assert.equal(result.inputs[0].hideLabel, true); assert.equal(result.inputs[0].tooltip, 'Session color');
});
ok('old positional input values cannot contaminate explicitly keyed inputs', () => {
  const r = run(source, { in0: false, in1: 'bad', in2: 900 });
  assert.equal(r.result.drawings[0].color, '#abcdef'); assert.equal(r.result.drawings[3].text, '09:30');
});
ok('keyed native overrides are normalized without losing newlines', () => {
  const r = run(source, { asia_color: '#FF0000', asia_start: '23:59', open_rows: 'x\ny' });
  assert.equal(r.result.drawings[0].color, '#ff0000'); assert.equal(r.result.drawings[3].text, '23:59');
  assert.equal(coerceParam('x\ny', r.result.inputs[2]), 'x\ny');
});
ok('bad native overrides fall back to safe declared defaults', () => {
  const r = run(source, { asia_color: 'red;background:url(x)', asia_start: '24:00' });
  assert.equal(r.result.drawings[0].color, '#abcdef'); assert.equal(r.result.drawings[3].text, '09:30');
});
ok('legacy key names and boolean/text/number defaults remain backward compatible', () => {
  const r = run(`indicator('Old'); input('Length',14); input('On',true); input('Mode','EMA',{options:['EMA','SMA']}); input('Text','notes'); plot(close);`);
  assert.deepEqual(r.result.inputs.map((p) => p.key), ['in0','in1','in2','in3']);
  assert.equal(r.result.meta.inputsInLegend, undefined); assert.equal(r.result.plots[0].editable, undefined);
});
ok('explicit editable:false plots survive the boundary, defaults opt out of nothing', () => {
  assert.equal(run('plot(close,{editable:false});').result.plots[0].editable, false);
});
ok('stable keys reject duplicate, reserved, non-ASCII and overlong identifiers', () => {
  for (const key of ['bad.key', '__proto__', 'constructor', '中', 'A'.repeat(49)]) {
    assert.equal(validInputKey(key), false);
    assert.equal(run(`input('X',1,{key:${JSON.stringify(key)}});`).ok, false);
  }
  assert.equal(run(`input('A',1,{key:'same'});input('B',2,{key:'same'});`).ok, false);
  assert.equal(run(`input('A',1,{key:'in1'});input('B',2);`).ok, false);
});
ok('time input defaults and coercion enforce a full 24-hour HH:MM grammar', () => {
  for (const v of ['24:00', '12:60', '1:00', '09:3', '', 930]) assert.equal(normalizeTimeInput(v), null);
  assert.equal(normalizeTimeInput('00:00'), '00:00');
  assert.equal(run(`input('Time','24:00',{type:'time'});`).ok, false);
  assert.equal(coerceParam('x', {type:'time',def:'09:30'}), '09:30');
});
ok('textarea 1000-character declaration bound enforced, saved strings clipped', () => {
  assert.equal(run(`input('Text',${JSON.stringify('x'.repeat(1001))},{type:'textarea'});`).ok, false);
  assert.equal(coerceParam('x'.repeat(1001), {type:'textarea',def:''}).length, 1000);
});
ok('metadata strings are bounded plain text; duplicate untrusted keys get safe unique keys', () => {
  const r = sanitizeResult({ inputs:[{key:'same',type:'text',def:'x',group:'<img>'.repeat(100),tooltip:'x'.repeat(1000)}, {key:'same'}, {key:'__proto__'}] }, {bars:4});
  assert.equal(r.inputs[0].group.length, 60); assert.equal(r.inputs[0].tooltip.length, 240);
  assert.equal(new Set(r.inputs.map((p) => p.key)).size, 3); assert.ok(r.inputs.every((p) => validInputKey(p.key)));
});
ok('draw skips noninteger/out-of-range anchors and nonfinite prices', () => {
  const r = run(`draw.line(-1,1,2,1);draw.line(0,NaN,2,1);draw.text(4,1,{text:'X'});draw.text(1.5,2,{text:'X'});draw.box(3,2,1,1);`);
  assert.equal(r.ok, true); assert.equal(r.result.drawings.length, 0);
});
ok('all drawing objects share one 512 budget, no silent over-budget worker output', () => {
  assert.equal(run(`for(let i=0;i<512;i++)draw.line(0,1,3,1);`).result.drawings.length, 512);
  const r = run(`for(let i=0;i<513;i++)draw.line(0,1,3,1);`); assert.equal(r.ok, false); assert.match(r.error, /512/);
});
ok('table bounds and one-table limit enforced in worker and rechecked on page', () => {
  assert.equal(run(`draw.table(Array.from({length:25},()=>['x']));`).ok, false);
  assert.equal(run(`draw.table([Array(9).fill('x')]);`).ok, false);
  assert.equal(run(`draw.table([['x']]);draw.table([['y']]);`).ok, false);
  const r = sanitizeResult({drawings:[{type:'table',rows:[['x']]},{type:'table',rows:[['y']]},{type:'table',rows:[Array(9).fill('x')]}]}, {bars:4});
  assert.equal(r.drawings.length, 1);
});
ok('untrusted geometry is flat, colors/strokes/fonts/text/opacity independently sanitized', () => {
  const r = sanitizeResult({drawings:[{type:'text',i1:0,p1:1,text:'x'.repeat(100),fontSize:900,color:'url(x)',position:'<x>',align:'bad',extra:{}}, {type:'box',i1:0,i2:1,p1:2,p2:1,opacity:500,borderWidth:-5}]}, {bars:4});
  assert.equal(r.drawings[0].text.length, 40); assert.equal(r.drawings[0].fontSize, 24);
  assert.equal(r.drawings[0].color, '#4FA3F7'); assert.equal(r.drawings[0].position, 'right'); assert.ok(!('extra' in r.drawings[0]));
  assert.equal(r.drawings[1].opacity, 100); assert.equal(r.drawings[1].borderWidth, 0);
});
ok('noPlots suppresses new drawings/notices even when their normal budget would overflow', () => {
  const r = run(source+`for(let i=0;i<1000;i++){draw.line(0,1,3,1);notify('x','y');}`, {}, {noPlots:true});
  assert.equal(r.ok, true); assert.equal(r.result.drawings.length, 0); assert.equal(r.result.notices.length, 0);
});
ok('initial notices and same-bar reruns are suppressed; next live break emits once', () => {
  let state = collectScriptNotices(null, 'A', 1, [{key:'initial',text:'Past'}]); assert.equal(state.pending.length, 0);
  state = collectScriptNotices(state, 'A', 1, [{key:'initial',text:'Past'},{key:'new',text:'Live'}]); assert.equal(state.pending.length, 1);
  state = collectScriptNotices(state, 'A', 1, [{key:'new',text:'Live'}]); assert.equal(state.pending.length, 0);
  state = collectScriptNotices(state, 'A', 2, [{key:'new',text:'New bar'}]); assert.equal(state.pending.length, 1);
});
ok('symbol/TF/settings/source/history/restart scopes and hidden/replay do not replay notices', () => {
  let state = collectScriptNotices(null, 'A', 1, []);
  state = collectScriptNotices(state, 'A', 1, [{key:'hidden',text:'Hidden'}], true); assert.equal(state.pending.length, 0);
  state = collectScriptNotices(state, 'A', 1, [{key:'hidden',text:'Hidden'}]); assert.equal(state.pending.length, 0);
  state = collectScriptNotices(state, 'B', 1, [{key:'new',text:'New scope'}]); assert.equal(state.pending.length, 0);
});
ok('notice strings/counts and dedupe memory are bounded', () => {
  let state = collectScriptNotices(null, 'A', 1, []);
  for(let i=0;i<500;i++) state = collectScriptNotices(state, 'A', i, [{key:'x'.repeat(100),text:'y'.repeat(500)}]);
  assert.equal(state.seen.size, 256); assert.equal(state.pending[0].key.length, 80); assert.equal(state.pending[0].text.length, 200);
});

const calls = [], stack = [];
const ctx = { save(){ stack.push({font:this.font,textBaseline:this.textBaseline,textAlign:this.textAlign}); }, restore(){Object.assign(this, stack.pop());},
  beginPath(){}, rect(...args){calls.push(['rect',...args]);}, clip(){}, moveTo(...a){calls.push(['move',...a]);},lineTo(...a){calls.push(['line',...a]);},stroke(){},setLineDash(){},
  fillRect(...a){calls.push(['box',...a]);},strokeRect(){},measureText(t){return {width:t.length*6};},
  fillText(t,x,y){calls.push(['text',t,x,y,this.font,this.textBaseline,this.textAlign]);} };
const target = {useMediaCoordinateSpace(fn){fn({context:ctx,mediaSize:{width:600,height:400}});}};
let dx=0,dy=0, requests=0;
const chart = { timeScale: () => ({timeToCoordinate:(t)=>t+dx,options:()=>({barSpacing:10})}) };
const series = {priceToCoordinate:(p)=>400-p+dy};
let data = [
 {type:'box',t1:10,t2:20,p1:300,p2:250,color:'#f00',opacity:15,borderWidth:1},
 {type:'line',t1:10,t2:20,p1:300,p2:300,color:'#f00',width:1,style:'solid'},
 {type:'text',t1:20,p1:300,text:'Broken.H',color:'#f00',fontSize:10,position:'below',align:'left'},
 {type:'text',t1:20,p1:250,text:'Live.L',color:'#f00',fontSize:10,position:'above',align:'right'},
];
const prim = new ScriptDrawings(()=>data);
prim.attached({chart,series,requestUpdate:()=>requests++});
ok('two real pane views split boxes below candles and lines/text above', () => {
  assert.deepEqual(prim.paneViews().map(v=>v.zOrder()), ['bottom','top']);
  prim.paneViews()[0].renderer().draw(target); assert.equal(calls.filter(c=>c[0]==='box').length,1); assert.equal(calls.filter(c=>c[0]==='text').length,0);
  assert.deepEqual(calls.find(c=>c[0]==='box').slice(1), [5,100,20,50]);
});
ok('broken endpoint text has TOP baseline exactly price-coordinate +4px and tiny10 font', () => {
  calls.length=0; prim.paneViews()[1].renderer().draw(target);
  assert.deepEqual(calls.find(c=>c[1]==='Broken.H'), ['text','Broken.H',26,104,'10px sans-serif','top','left']);
  assert.deepEqual(calls.find(c=>c[1]==='Live.L'), ['text','Live.L',14,146,'10px sans-serif','bottom','right']);
});
ok('pan/price-scale movement reprojects anchors rather than caching pixels', () => {
  dx=30;dy=20;calls.length=0;prim.draw(target,'top');
  assert.deepEqual(calls.find(c=>c[1]==='Broken.H').slice(2,4),[56,124]);
});
ok('off-screen time/price text is skipped, never pinned to top/right/bottom edges', () => {
  dx=600;calls.length=0;prim.draw(target,'top');assert.equal(calls.filter(c=>c[0]==='text').length,0);
  dx=0;dy=900;calls.length=0;prim.draw(target,'top');assert.equal(calls.filter(c=>c[0]==='text').length,0);dy=0;
});
ok('hidden primitive requests an update and draws nothing, detach severs chart references', () => {
  prim.setHidden(true);calls.length=0;prim.draw(target,'top');assert.equal(calls.length,0);assert.ok(requests>0);
  prim.setHidden(false);prim.detached();assert.equal(prim.chart,null);assert.equal(prim.series,null);
});
ok('table and geometry provide no autoscale/axis/series interfaces or synthetic OHLC', () => {
  assert.equal(typeof prim.autoscaleInfo, 'undefined');assert.equal(typeof prim.priceAxisViews,'undefined');
  assert.equal(typeof prim.timeAxisViews,'undefined');
});

globalThis.window = new EventTarget();
const { ChartView } = await import('../public/js/chart-view.js');
const view = Object.create(ChartView.prototype);
let attached=0,detached=0;
view.main={attachPrimitive(p){attached++;p.attached({chart,series,requestUpdate:()=>{}});},detachPrimitive(p){detached++;p.detached();}};
const entry={def:{overlay:true},inst:{},series:[]};
ok('chart binds index geometry to actual run times and only to main series, reuses one primitive', () => {
  view.applyScriptDrawings(entry,result.drawings,[10,20,30,40]);
  assert.equal(attached,1);assert.equal(entry.drawData[1].t1,20);assert.equal(entry.drawData[1].t2,40);
  view.applyScriptDrawings(entry,result.drawings,[100,200,300,400]);assert.equal(attached,1);assert.equal(entry.drawData[1].t2,400);
});
ok('eye/focus visibility includes drawing-only entries with no plots', () => {
  entry.inst.hidden=true;applyEntryVisibility(entry);assert.equal(entry.drawPrim.hidden,true);
  delete entry.inst.hidden;applyEntryVisibility(entry);assert.equal(entry.drawPrim.hidden,false);
  entry.offChart=true;applyEntryVisibility(entry);assert.equal(entry.drawPrim.hidden,true);entry.offChart=false;
});
ok('empty worker result detaches all old geometry; missing subplot never attaches to wrong pane', () => {
  view.applyScriptDrawings(entry,[],[1,2,3,4]);assert.equal(detached,1);assert.equal(entry.drawPrim,null);assert.deepEqual(entry.drawData,[]);
  entry.def.overlay=false;view.applyScriptDrawings(entry,result.drawings,[1,2,3,4]);assert.equal(attached,1);
});
ok('removal/rebuild clears drawing primitives and dedupe state without touching main series', () => {
  entry.def.overlay=true;view.applyScriptDrawings(entry,result.drawings,[1,2,3,4]);entry.noticeState={seen:new Set(['x'])};
  view.removeEntrySeries(entry);assert.equal(entry.drawPrim,null);assert.equal(entry.noticeState,null);assert.equal(detached,2);
});
console.log(`\n${count} script drawing checks passed`);
