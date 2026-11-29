# Optional study settings and geometry

These APIs are additive: existing positional `in0`, `in1`, ... keys, flat settings, plots and verbose legends retain their defaults.

```js
indicator('Sessions', {overlay:true, shortName:'S', inputsInLegend:false});
const enabled = input('ASIA', true, {key:'asia_on', group:'SESSIONS', inline:'asia'});
const color = input('ASIA Color', '#5897ff', {key:'asia_color', type:'color', group:'SESSIONS', inline:'asia', hideLabel:true});
const start = input('ASIA Start', '20:00', {key:'asia_start', type:'time', group:'SESSIONS', inline:'asia', hideLabel:true});
const end = input('ASIA End', '00:00', {key:'asia_end', type:'time', group:'SESSIONS', inline:'asia', hideLabel:true});
const rows = input('Opening prices', '0930, blue, NY Open\n// 0000, yellow, Midnight', {key:'opening_rows', type:'textarea', group:'OPENING PRICES'});
```

- `group` headings and `inline` rows follow declaration order. Reusing an inline id in another group never joins groups. Opted-in rows wrap on narrow windows; ungrouped built-ins/scripts keep their existing layout.
- `hideLabel` hides only the visual label, not its accessible name. `tooltip` adds bounded plain-text help. Use descriptive titles even on hidden color/time labels.
- Explicit keys must match `/^[A-Za-z][A-Za-z0-9_]{0,47}$/`, be unique, and not be `constructor` or `prototype`. They persist independently of input ordering. Old saved positional values do not map onto newly keyed settings.
- Native `color` requires six hex digits; `time` requires `00:00`–`23:59`; `textarea` preserves newlines. Text and textarea are limited to 1000 characters. The 100-input limit is unchanged.
- `inputsInLegend:false` opts out of listing input values in the chart legend. `plot(values,{editable:false})` removes only that plot's color row from settings; all old plots remain editable by default.

## Bounded geometry

```js
draw.box(firstIndex, high, lastIndex, low, {color:'#5897ff', opacity:15, borderWidth:1});
draw.line(firstIndex, high, endIndex, high, {color:'#5897ff', width:1, style:'dashed'});
draw.text(endIndex, high, {text:'ASIA.H', color:'#5897ff', fontSize:10, position:'below', align:'left'});
draw.vline(index, {color:'#5897ff', width:1, style:'dotted', text:'09:30'});
draw.table([['Session','Range'],['ASIA','12.00']], {position:'topRight', fontSize:10});
```

All anchors are observed bar indices, not future bars. Invalid/noninteger/out-of-range indices and nonfinite prices are skipped. Width is 1–4; box border width 0–4; opacity 0–100; font size 8–24; text 40 characters. Line styles are `solid`, `dashed`, `dotted`. Text positions are `right` (middle baseline), `above` (bottom baseline at price y−4 CSS px), `below` (top baseline at price y+4). Alignment is `left` (x+6), `right` (x−6), or `center` (exact x).

There are at most 512 geometry objects and one table per run. A table has at most 24 rows ×8 cells, with 40 characters per cell, and supports the four `topRight`, `topLeft`, `bottomRight`, `bottomLeft` corners. Table foreground/background default to the current chart theme. Worker over-budget calls fail explicitly; the page independently bounds and validates untrusted results.

Geometry-only overlays attach directly to the main price series. Boxes draw below candles; lines/text/table above them. They reproject through the real chart time/price transforms on every repaint, are clipped to the pane, and add **no series, OHLC points, price-axis labels or autoscale provider**. Text whose anchor leaves the visible pane is skipped rather than pinned to an edge. Hidden entries, rebuilds, errors, symbol/timeframe resets and removal clear or hide their geometry. Without an overlay or a first plot, a pane-only drawing script has no series to attach to.

## Local notices

`notify(key,text)` requests a local in-app toast only (not an OS, network or trading alert). At most 20 notices per run; keys 80 characters and messages 200. Use stable unique event keys and emit only events on the current last bar. The host suppresses the first result, configuration/source/symbol/timeframe/history/restart changes, replay and hidden entries; repeated bar/key pairs are deduplicated with bounded memory. `ctx.noPlots` runs suppress geometry and notices. No browser permission is requested.
