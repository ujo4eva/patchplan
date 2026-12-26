'use strict';

/* ══════════════════════════════════════════════════════════════════
   patchplan — design a sound system, print a handoff.
   No build step, no dependencies, no network.
   ══════════════════════════════════════════════════════════════════ */

/* ── helpers ─────────────────────────────────────────────────────── */

const $  = (s, r = document) => r.querySelector(s);

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v === true) n.setAttribute(k, '');
    else if (v !== false) n.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined) n.append(kid);
  return n;
}

const todayISO = () => {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const trim = v => String(v == null ? '' : v).trim();
const low = v => trim(v).toLowerCase();
const normKey = v => low(v).replace(/\s+/g, ' ');
const isPlainObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isSpare = c => low(c && c.name) === 'spare';

function parseMixes(v) {
  const nums = String(v == null ? '' : v)
    .split(/[^0-9]+/)
    .map(s => parseInt(s, 10))
    .filter(n => Number.isFinite(n) && n > 0);
  return [...new Set(nums)].sort((a, b) => a - b);
}

function parseTsv(text) {
  if (!text) return [];
  const cleaned = String(text).replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  if (!cleaned) return [];
  return cleaned.split('\n').map(l => l.split('\t'));
}

function sanitizeFilename(name) {
  const cleaned = trim(name).replace(/[^\w.-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '');
  return cleaned || 'system';
}

function remapAfterMixSwap(channels, numA, numB) {
  for (const c of channels) {
    c.mixes = (c.mixes || [])
      .map(n => (n === numA ? numB : n === numB ? numA : n))
      .sort((x, y) => x - y);
  }
}

function remapAfterMixDelete(channels, gone) {
  for (const c of channels) {
    c.mixes = (c.mixes || [])
      .filter(n => n !== gone)
      .map(n => (n > gone ? n - 1 : n));
  }
}

function remapGroupMembersOnSwap(groups, numA, numB) {
  for (const g of groups) {
    g.members = (g.members || [])
      .map(n => (n === numA ? numB : n === numB ? numA : n))
      .sort((x, y) => x - y);
  }
}

function remapGroupMembersOnDelete(groups, gone) {
  for (const g of groups) {
    g.members = (g.members || [])
      .filter(n => n !== gone)
      .map(n => (n > gone ? n - 1 : n));
  }
}

function remapGroupMembersOnInsert(groups, afterNum) {
  for (const g of groups) {
    g.members = (g.members || [])
      .map(n => (n > afterNum ? n + 1 : n));
  }
}

/* ── state ───────────────────────────────────────────────────────── */

const LS_KEY = 'patchplan.v1';
const SCHEMA = 1;

const emptyChannel = () => ({ name: '', sourceType: '', sourceModel: '', position: '', standRequired: false, phantom: false, stageSocket: '', mixes: [] });
const emptyMix = number => ({ number, name: '', destinationType: '', outSocket: '', destination: '' });
const emptyMatrix = number => ({ number, name: '', source: '', outSocket: '', destination: '' });
const emptyFx = () => ({ type: '', purpose: '', source: '', ret: '' });
const emptyGroup = (kind = 'DCA') => ({ kind, name: '', members: [] });

function defaultState() {
  return {
    schemaVersion: SCHEMA,
    system: {
      name: '', venue: '', designedBy: '', date: todayISO(),
      desk: 'Midas M32', firmware: '', powerDrops: '', notes: '',
    },
    channels: [emptyChannel()],
    mixes: Array.from({ length: 8 }, (_, i) => emptyMix(i + 1)),
    matrix: [],
    main: { name: 'Main LR', outSocket: '', destination: '' },
    fx: [],
    groups: [],
  };
}

let state = defaultState();

function renumberState(s) {
  s.mixes.forEach((m, i) => { m.number = i + 1; });
  s.matrix.forEach((x, i) => { x.number = i + 1; });
}

function pickOption(val, options, fallback = '') {
  const hit = options.find(o => low(o) === low(val));
  return hit === undefined ? fallback : hit;
}

const SOURCE_TYPES = ['', 'mic', 'DI', 'playback', 'talkback'];
const MIX_TYPES = ['', 'wedge', 'IEM', 'sidefill', 'subs', 'other'];
const GROUP_KINDS = ['DCA', 'Mute'];

function normalize(s) {
  const d = defaultState();
  const src = isPlainObject(s) ? s : {};
  const sysSrc = isPlainObject(src.system) ? src.system : {};
  const mainSrc = isPlainObject(src.main) ? src.main : {};

  const out = {
    schemaVersion: SCHEMA,
    system: {
      name: sysSrc.name != null ? String(sysSrc.name) : d.system.name,
      venue: sysSrc.venue != null ? String(sysSrc.venue) : d.system.venue,
      designedBy: sysSrc.designedBy != null ? String(sysSrc.designedBy) : d.system.designedBy,
      date: sysSrc.date != null ? String(sysSrc.date) : d.system.date,
      desk: sysSrc.desk != null ? String(sysSrc.desk) : d.system.desk,
      firmware: sysSrc.firmware != null ? String(sysSrc.firmware) : d.system.firmware,
      powerDrops: sysSrc.powerDrops != null ? String(sysSrc.powerDrops) : d.system.powerDrops,
      notes: sysSrc.notes != null ? String(sysSrc.notes) : d.system.notes,
    },
    channels: Array.isArray(src.channels)
      ? src.channels.filter(isPlainObject).map(c => ({
          name: c.name != null ? String(c.name) : '',
          sourceType: pickOption(c.sourceType, SOURCE_TYPES, ''),
          sourceModel: c.sourceModel != null ? String(c.sourceModel) : '',
          position: c.position != null ? String(c.position) : '',
          standRequired: !!c.standRequired,
          phantom: !!c.phantom,
          stageSocket: c.stageSocket != null ? String(c.stageSocket) : '',
          mixes: parseMixes(c.mixes),
        }))
      : d.channels.slice(),
    mixes: Array.isArray(src.mixes)
      ? src.mixes.filter(isPlainObject).map((m, i) => ({
          number: i + 1,
          name: m.name != null ? String(m.name) : '',
          destinationType: pickOption(m.destinationType, MIX_TYPES, ''),
          outSocket: m.outSocket != null ? String(m.outSocket) : '',
          destination: m.destination != null ? String(m.destination) : '',
        }))
      : d.mixes.slice(),
    matrix: Array.isArray(src.matrix)
      ? src.matrix.filter(isPlainObject).map((x, i) => ({
          number: i + 1,
          name: x.name != null ? String(x.name) : '',
          source: x.source != null ? String(x.source) : '',
          outSocket: x.outSocket != null ? String(x.outSocket) : '',
          destination: x.destination != null ? String(x.destination) : '',
        }))
      : [],
    main: {
      name: mainSrc.name != null ? String(mainSrc.name) : d.main.name,
      outSocket: mainSrc.outSocket != null ? String(mainSrc.outSocket) : d.main.outSocket,
      destination: mainSrc.destination != null ? String(mainSrc.destination) : d.main.destination,
    },
    fx: Array.isArray(src.fx)
      ? src.fx.filter(isPlainObject).map(f => ({
          type: f.type != null ? String(f.type) : '',
          purpose: f.purpose != null ? String(f.purpose) : '',
          source: f.source != null ? String(f.source) : '',
          ret: f.ret != null ? String(f.ret) : '',
        }))
      : [],
    groups: Array.isArray(src.groups)
      ? src.groups.filter(isPlainObject).map(g => ({
          kind: pickOption(g.kind, GROUP_KINDS, 'DCA'),
          name: g.name != null ? String(g.name) : '',
          members: parseMixes(g.members),
        }))
      : [],
  };

  renumberState(out);
  return out;
}

/* ── templates ───────────────────────────────────────────────────── */

function ch(name, sourceType, sourceModel, position, standRequired, phantom, stageSocket, mixes) {
  return { name, sourceType, sourceModel, position, standRequired, phantom, stageSocket, mixes: parseMixes(mixes) };
}
function mx(name, destinationType) {
  return { name, destinationType, outSocket: '', destination: '' };
}

const TEMPLATES = {
  '4-piece band': {
    mixes: [mx('Vox 1 wedge', 'wedge'), mx('Vox 2 wedge', 'wedge'), mx('Drums wedge', 'wedge'), mx('Gtr/Bass wedge', 'wedge')],
    channels: [
      ch('Kick',        'mic',      'Beta91A',    'Downstage centre', false, true,  'DL32 01', '1'),
      ch('Snare top',   'mic',      'SM57',       'Downstage centre', false, false, 'DL32 02', '1'),
      ch('Snare bottom','mic',      'SM57',       'Downstage centre', false, false, 'DL32 03', '1'),
      ch('Hi-hat',      'mic',      'SM81',       'Downstage centre', false, true,  'DL32 04', '1'),
      ch('Rack tom',    'mic',      'e604',       'Downstage centre', false, false, 'DL32 05', '1'),
      ch('Floor tom',   'mic',      'e604',       'Downstage centre', false, false, 'DL32 06', '1'),
      ch('Bass DI',     'DI',       'Radial J48', 'Stage left',       false, false, 'DL32 07', '2,4'),
      ch('Guitar 1',    'mic',      'e906',       'Stage left',       false, false, 'DL32 08', '4'),
      ch('Guitar 2',    'mic',      'e906',       'Stage right',      false, false, 'DL32 09', '4'),
      ch('Keys L',      'DI',       'Radial J48', 'Stage right',      false, false, 'DL32 10', '4'),
      ch('Keys R',      'DI',       'Radial J48', 'Stage right',      false, false, 'DL32 11', '4'),
      ch('Lead vox',    'mic',      'SM58',       'Centre',           true,  false, 'DL32 12', '1,2'),
      ch('Vox 2',       'mic',      'SM58',       'Stage right',      true,  false, 'DL32 13', '1,2'),
      ch('Vox 3',       'mic',      'SM58',       'Stage left',       true,  false, 'DL32 14', '1,2'),
      ch('Playback L',  'playback', '',           'Rack',             false, false, 'DL32 15', '3'),
      ch('Playback R',  'playback', '',           'Rack',             false, false, 'DL32 16', '3'),
    ],
  },

  'Sunday worship': {
    mixes: [mx('Leader IEM', 'IEM'), mx('Band IEM', 'IEM'), mx('Wedge SL', 'wedge'), mx('Wedge SR', 'wedge')],
    channels: [
      ch('Kick',        'mic',      'Beta91A',    'Downstage centre', false, true,  'DL32 01', '1,2'),
      ch('Snare',       'mic',      'SM57',       'Downstage centre', false, false, 'DL32 02', '1,2'),
      ch('OH L',        'mic',      'MC930',      'Overhead',         true,  true,  'DL32 03', '1,2'),
      ch('OH R',        'mic',      'MC930',      'Overhead',         true,  true,  'DL32 04', '1,2'),
      ch('Bass',        'DI',       'Radial J48', 'Stage left',       false, false, 'DL32 05', '2,4'),
      ch('Electric gtr', 'mic',     'e906',       'Stage right',      false, false, 'DL32 06', '2,4'),
      ch('Acoustic gtr', 'DI',      'Radial J48', 'Stage left',       false, false, 'DL32 07', '2,4'),
      ch('Keys',        'DI',       'Radial J48', 'Stage right',      false, false, 'DL32 08', '2,3'),
      ch('Pads',        'playback', '',           'Rack',             false, false, 'DL32 09', '2'),
      ch('Worship leader', 'mic',   'e935',       'Centre',           true,  false, 'DL32 10', '1,2'),
      ch('Vox 2',       'mic',      'e935',       'Stage right',      true,  false, 'DL32 11', '1,2'),
      ch('Vox 3',       'mic',      'e935',       'Stage left',       true,  false, 'DL32 12', '1,2'),
      ch('Lectern',     'mic',      'MX412',      'Pulpit',           false, false, 'DL32 13', ''),
      ch('Ambience L',  'mic',      'NT5',        'Room',             true,  true,  'DL32 14', ''),
      ch('Ambience R',  'mic',      'NT5',        'Room',             true,  true,  'DL32 15', ''),
      ch('Talkback',    'talkback', '',           'Monitor world',    false, false, 'Local 1', ''),
    ],
  },

  'Conference': {
    mixes: [mx('Hearing assist', 'IEM'), mx('Stream / broadcast', 'IEM'), mx('Green room', 'IEM'), mx('Wedge', 'wedge')],
    channels: [
      ch('Lectern',     'mic',      'MX412',   'Pulpit',            false, false, 'DL32 01', ''),
      ch('Panel 1',     'mic',      'MX418',   'Panel table',       false, false, 'DL32 02', ''),
      ch('Panel 2',     'mic',      'MX418',   'Panel table',       false, false, 'DL32 03', ''),
      ch('Panel 3',     'mic',      'MX418',   'Panel table',       false, false, 'DL32 04', ''),
      ch('Panel 4',     'mic',      'MX418',   'Panel table',       false, false, 'DL32 05', ''),
      ch('Roving 1',    'mic',      'SM58',    'Roving',            false, false, 'DL32 06', ''),
      ch('Roving 2',    'mic',      'SM58',    'Roving',            false, false, 'DL32 07', ''),
      ch('Playback L',  'playback', '',        'Rack',              false, false, 'DL32 08', '2'),
      ch('Playback R',  'playback', '',        'Rack',              false, false, 'DL32 09', '2'),
      ch('Room mic',    'mic',      'NT5',     'Room',              true,  true,  'DL32 10', '1,2'),
      ch('Video feed',  'playback', '',        'Rack',              false, false, 'DL32 11', '2'),
      ch('Talkback',    'talkback', '',        'FOH',               false, false, 'Local 1', ''),
    ],
  },
};

/* ── persistence ─────────────────────────────────────────────────── */

let editsSinceSave = 0;
let bannerShown = false;
let packDirty = true;

function persist() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) { /* private mode */ }
}

function showBanner(msg) {
  bannerShown = true;
  $('.banner-text').textContent = msg;
  $('#banner').hidden = false;
}

function bumpEdits() {
  editsSinceSave++;
  if (editsSinceSave >= 10 && !bannerShown) {
    showBanner('Autosave only lives in this browser. Download your file so it survives.');
  }
}

/** Mixes and matrix are numbered by position, so renumber on every commit.
 *  Channel→mix assignments are positional too (see delMix), which keeps the
 *  two in step without ever silently repointing a channel at a different bus. */
function renumber() {
  renumberState(state);
}

/** Commit a change: persist, refresh derived views, mark the pack stale. */
function commit() {
  renumber();
  persist();
  bumpEdits();
  packDirty = true;
  refreshDerived();
}

/* ── derivation: touched / counts / outputs / flags ──────────────── */

function touched(c) {
  return !!(trim(c.name) || trim(c.sourceType) || trim(c.sourceModel) || trim(c.position) ||
            trim(c.stageSocket) || c.standRequired || c.phantom || (c.mixes && c.mixes.length));
}

function usedChannels() {
  return state.channels.map((c, i) => ({ c, n: i + 1 })).filter(x => touched(x.c));
}

function counts() {
  const used = usedChannels();
  const active = used.filter(x => !isSpare(x.c));
  const by = t => active.filter(x => x.c.sourceType === t).length;
  return {
    channels: active.length,
    spares: used.length - active.length,
    mics: by('mic'),
    dis: by('DI'),
    playback: by('playback'),
    talkback: by('talkback'),
    stands: active.filter(x => x.c.standRequired).length,
    phantom: active.filter(x => x.c.phantom).length,
    stageSockets: used.filter(x => trim(x.c.stageSocket)).length,
    mixes: state.mixes.filter(mixUsed).length,
    outputs: outputs().length,
  };
}

function mixUsed(m) {
  if (trim(m.name) || trim(m.destinationType) || trim(m.outSocket) || trim(m.destination)) return true;
  return state.channels.some(c => (c.mixes || []).includes(m.number));
}

function matrixUsed(x) {
  return !!(trim(x.name) || trim(x.source) || trim(x.outSocket) || trim(x.destination));
}

/** Outputs are derived from mixes + matrix + main — never typed. */
function outputs() {
  const rows = [];
  for (const m of state.mixes) {
    if (!mixUsed(m)) continue;
    rows.push({
      socket: trim(m.outSocket),
      source: 'Mix ' + m.number + (trim(m.name) ? ' (' + trim(m.name) + ')' : ''),
      destination: trim(m.destination) || trim(m.destinationType),
    });
  }
  for (const x of state.matrix) {
    if (!matrixUsed(x)) continue;
    rows.push({
      socket: trim(x.outSocket),
      source: 'Mtx ' + x.number + (trim(x.name) ? ' (' + trim(x.name) + ')' : '') + (trim(x.source) ? ' ← ' + trim(x.source) : ''),
      destination: trim(x.destination),
    });
  }
  if (trim(state.main.outSocket) || trim(state.main.destination)) {
    rows.push({ socket: trim(state.main.outSocket), source: trim(state.main.name) || 'Main', destination: trim(state.main.destination) });
  }
  return rows;
}

function flags() {
  const out = [];
  const used = usedChannels();

  if (!used.length) {
    out.push({ level: 'ok', text: 'Nothing designed yet. Add channels on the Inputs tab, or start from a template.' });
    return out;
  }

  for (const { c, n } of used) {
    if (isSpare(c)) continue;
    const miss = [];
    if (!trim(c.name)) miss.push('name');
    if (!trim(c.sourceType)) miss.push('source');
    if (!trim(c.stageSocket)) miss.push('stage end');
    if (miss.length) out.push({ level: 'warn', text: `Channel ${n}: missing ${miss.join(', ')}.` });
  }

  const dupes = (pairs, what) => {
    const map = new Map();
    for (const [key, label] of pairs) {
      if (!trim(key)) continue;
      const k = normKey(key);
      if (!map.has(k)) map.set(k, { original: trim(key), who: [] });
      map.get(k).who.push(label);
    }
    for (const { original, who } of map.values()) {
      if (who.length > 1) out.push({ level: 'err', text: `Duplicate ${what} "${original}" — used by ${who.join(' and ')}. A socket can only carry one thing.` });
    }
  };

  dupes(used.filter(x => trim(x.c.stageSocket)).map(x => [x.c.stageSocket, 'ch ' + x.n]), 'stage socket');
  dupes(outputs().map(o => [o.socket, o.source]), 'output socket');

  const maxMix = state.mixes.length;
  for (const { c, n } of used) {
    for (const num of c.mixes || []) {
      if (num > maxMix) out.push({ level: 'warn', text: `Channel ${n} is assigned to mix ${num}, which does not exist.` });
    }
  }

  for (const m of state.mixes) {
    if (!mixUsed(m)) continue;
    const assigned = state.channels.filter(c => (c.mixes || []).includes(m.number)).length;
    if (!assigned) continue;
    if (!trim(m.outSocket)) {
      out.push({ level: 'warn', text: `Mix ${m.number} has ${assigned} channel(s) but no output socket — which XLR does it come out of?` });
    }
    if (!trim(m.destination) && !trim(m.destinationType)) {
      out.push({ level: 'warn', text: `Mix ${m.number} has no destination — is it a wedge, an IEM, something else?` });
    }
  }

  for (const x of state.matrix) {
    if (!matrixUsed(x)) continue;
    if (!trim(x.outSocket)) {
      out.push({ level: 'warn', text: `Matrix ${x.number}${trim(x.name) ? ' (' + trim(x.name) + ')' : ''} has no output socket.` });
    }
  }

  if (trim(state.main.destination) && !trim(state.main.outSocket)) {
    out.push({ level: 'warn', text: `${trim(state.main.name) || 'Main'} has a destination but no output socket.` });
  }

  const maxCh = state.channels.length;
  state.groups.forEach((g, i) => {
    const label = `${g.kind || 'DCA'} ${i + 1}${trim(g.name) ? ' (' + trim(g.name) + ')' : ''}`;
    for (const num of g.members || []) {
      if (num > maxCh) out.push({ level: 'warn', text: `${label} references channel ${num}, which does not exist.` });
    }
  });

  if (!out.length) out.push({ level: 'ok', text: 'No problems found.' });
  return out;
}

/* ── generic table builders ──────────────────────────────────────── */

/**
 * Editable grid. cols: {key,label,type,options,width,get,set,readonly}.
 * opts: {onEdit(ri,key,val), actions:[{label,title,run}], id}
 */
function buildGrid(container, cols, rows, opts) {
  const table = el('table', { class: 'grid' });
  const head = el('tr');
  for (const c of cols) head.append(el('th', { text: c.label }));
  if (opts.actions) head.append(el('th', { text: '' }));
  table.append(el('thead', {}, head));

  const tbody = el('tbody', { id: opts.id || '' });
  tbody.dataset.grid = opts.id || '';

  rows.forEach((row, ri) => {
    const tr = el('tr');
    tr.dataset.row = ri;
    cols.forEach((c, ci) => {
      const td = el('td');
      td.dataset.col = ci;
      if (c.readonly) {
        td.className = 'ro';
        td.textContent = c.readonly(row, ri);
      } else {
        const value = c.get ? c.get(row, ri) : row[c.key];
        const rowLabel = opts.rowLabel ? opts.rowLabel(row, ri) : String(ri + 1);
        const control = editor(c, value, v => opts.onEdit(ri, c.key, v), rowLabel);
        if (c.key === 'mixes') control.dataset.mixfield = String(ri);
        td.append(control);
      }
      tr.append(td);
    });
    if (opts.actions) {
      const td = el('td', { class: 'row-actions' });
      for (const a of opts.actions) {
        td.append(el('button', { type: 'button', class: 'mini', title: a.title, text: a.label, onclick: () => a.run(ri) }));
      }
      tr.append(td);
    }
    tbody.append(tr);
  });

  table.append(tbody);
  container.replaceChildren(table);

  attachKeyNav(tbody);
  attachPaste(tbody, cols, opts);
  if (opts.onEnterLast) attachEnterLast(tbody, opts.onEnterLast);
  return table;
}

function editor(col, value, onChange, rowLabel) {
  const control = buildControl(col, value, onChange);
  control.name = col.key + '-' + (rowLabel == null ? 'x' : rowLabel);
  control.setAttribute('aria-label', col.label + ' ' + (rowLabel == null ? '' : rowLabel));
  return control;
}

function buildControl(col, value, onChange) {
  if (col.type === 'bool') {
    const i = el('input', { type: 'checkbox' });
    i.checked = !!value;
    i.addEventListener('change', () => onChange(i.checked));
    return i;
  }
  if (col.type === 'select') {
    const s = el('select');
    for (const o of col.options) s.append(el('option', { value: o, text: o || '—' }));
    s.value = value == null ? '' : value;
    s.addEventListener('change', () => onChange(s.value));
    return s;
  }
  const i = el('input', { type: 'text', value: value == null ? '' : value });
  if (col.width) i.style.width = col.width;
  i.addEventListener('input', () => onChange(i.value));
  return i;
}

function attachKeyNav(tbody) {
  tbody.addEventListener('keydown', ev => {
    const t = ev.target;
    if (!(t instanceof HTMLInputElement)) return;
    const isText = t.type === 'text';
    const isCheck = t.type === 'checkbox';
    if (!isText && !isCheck) return;

    const tr = t.closest('tr'), td = t.closest('td');
    const siblings = Array.from(tbody.children);
    const i = siblings.indexOf(tr), j = Array.from(tr.children).indexOf(td);

    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      const next = siblings[i + (ev.key === 'ArrowDown' ? 1 : -1)];
      if (!next) return;
      const control = next.children[j] && next.children[j].querySelector('input, select');
      if (control) { ev.preventDefault(); control.focus(); if (control.type === 'text') control.select(); }
      return;
    }

    if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
      if (isText) {
        const atStart = t.selectionStart === 0 && t.selectionEnd === 0;
        const atEnd = t.selectionStart === t.value.length && t.selectionEnd === t.value.length;
        if (ev.key === 'ArrowLeft' && !atStart) return;
        if (ev.key === 'ArrowRight' && !atEnd) return;
      }
      const dir = ev.key === 'ArrowRight' ? 1 : -1;
      for (let col = j + dir; col >= 0 && col < tr.children.length; col += dir) {
        const cell = tr.children[col];
        if (cell.classList.contains('row-actions')) continue;
        const control = cell.querySelector('input, select');
        if (control) { ev.preventDefault(); control.focus(); if (control.type === 'text') control.select(); return; }
      }
    }
  });
}

function attachEnterLast(tbody, onEnterLast) {
  tbody.addEventListener('keydown', ev => {
    if (ev.key !== 'Enter' || ev.shiftKey) return;
    const t = ev.target;
    if (!(t instanceof HTMLInputElement) || t.type !== 'text') return;
    const tr = t.closest('tr');
    const rows = Array.from(tbody.children);
    if (rows.indexOf(tr) === rows.length - 1) {
      ev.preventDefault();
      onEnterLast();
    }
  });
}

function attachPaste(tbody, cols, opts) {
  tbody.addEventListener('paste', ev => {
    const t = ev.target;
    if (!(t instanceof HTMLInputElement) || t.type !== 'text') return;
    const text = ev.clipboardData && ev.clipboardData.getData('text/plain');
    if (!text || (!text.includes('\t') && !text.includes('\n'))) return;

    ev.preventDefault();
    const startTr = t.closest('tr'), startTd = t.closest('td');
    const startRow = Number(startTr.dataset.row);
    const startCol = Number(startTd.dataset.col);

    const editable = [];
    cols.forEach((c, i) => { if (!c.readonly) editable.push({ c, i }); });
    const startEdit = editable.findIndex(e => e.i === startCol);
    if (startEdit < 0) return;

    const matrix = parseTsv(text);
    let lastRow = startRow;
    matrix.forEach((cells, r) => {
      const ri = startRow + r;
      if (opts.maxRows && ri >= opts.maxRows) return;
      cells.forEach((raw, c) => {
        const target = editable[startEdit + c];
        if (!target) return;
        opts.onEdit(ri, target.c.key, coerce(target.c, trim(raw)), true);
        lastRow = Math.max(lastRow, ri);
      });
    });
    if (opts.afterPaste) opts.afterPaste(lastRow);
  });
}

function coerce(col, val) {
  if (col.type === 'bool') return /^(1|true|x|✓|y|yes|on|stand|48v|\+48v|phantom)$/i.test(val);
  if (col.type === 'select') {
    const fallback = col.options.includes('') ? '' : col.options[0];
    return pickOption(val, col.options, fallback);
  }
  return val;
}

/** Read-only document table (headers: string[], rows: (string|Node)[][]). */
function docTable(headers, rows, opts = {}) {
  const table = el('table', { class: 'doc' });
  const head = el('tr');
  for (const h of headers) head.append(el('th', { text: h }));
  table.append(el('thead', {}, head));
  const tbody = el('tbody');
  rows.forEach((row, ri) => {
    const tr = el('tr');
    const rc = typeof opts.rowClass === 'function' ? opts.rowClass(row, ri) : (opts.blank ? 'blank' : '');
    if (rc) tr.className = rc;
    row.forEach((cell, ci) => {
      const td = el('td');
      if (opts.colClasses && opts.colClasses[ci]) td.className = opts.colClasses[ci];
      if (cell && cell.nodeType) td.append(cell);
      else td.textContent = cell == null ? '' : String(cell);
      tr.append(td);
    });
    tbody.append(tr);
  });
  table.append(tbody);
  return table;
}

function readOnlyGrid(container, headers, rows, opts) {
  container.replaceChildren(docTable(headers, rows, opts));
}

/* ── column specs ────────────────────────────────────────────────── */

const INPUT_COLS = [
  { key: '_n', label: 'Ch', readonly: (row, i) => String(i + 1) },
  { key: 'name', label: 'Name', width: '9rem' },
  { key: 'sourceType', label: 'Source', type: 'select', options: SOURCE_TYPES },
  { key: 'sourceModel', label: 'Model', width: '8rem' },
  { key: 'position', label: 'Position', width: '10rem' },
  { key: 'standRequired', label: 'Stand', type: 'bool' },
  { key: 'phantom', label: '48V', type: 'bool' },
  { key: 'stageSocket', label: 'Stage end', width: '7rem' },
  { key: 'mixes', label: 'Mixes', width: '5rem', get: c => (c.mixes || []).join(','), set: v => parseMixes(v) },
];

const MIX_COLS = [
  { key: '_n', label: 'Mix', readonly: (row, i) => String(i + 1) },
  { key: 'name', label: 'Name', width: '11rem' },
  { key: 'destinationType', label: 'Type', type: 'select', options: MIX_TYPES },
  { key: 'outSocket', label: 'Output socket', width: '8rem' },
  { key: 'destination', label: 'Destination', width: '14rem' },
];

const MATRIX_COLS = [
  { key: '_n', label: 'Mtx', readonly: (row, i) => String(i + 1) },
  { key: 'name', label: 'Name', width: '11rem' },
  { key: 'source', label: 'Fed from', width: '10rem' },
  { key: 'outSocket', label: 'Output socket', width: '8rem' },
  { key: 'destination', label: 'Destination', width: '14rem' },
];

const MAIN_COLS = [
  { key: 'name', label: 'Name', width: '11rem' },
  { key: 'outSocket', label: 'Output socket', width: '8rem' },
  { key: 'destination', label: 'Destination', width: '16rem' },
];

const FX_COLS = [
  { key: '_n', label: 'Slot', readonly: (row, i) => String(i + 1) },
  { key: 'type', label: 'Type', width: '12rem' },
  { key: 'purpose', label: 'Purpose', width: '14rem' },
  { key: 'source', label: 'Fed from', width: '10rem' },
  { key: 'ret', label: 'Return', width: '8rem' },
];

const GROUP_COLS = [
  { key: '_n', label: '#', readonly: (row, i) => String(i + 1) },
  { key: 'kind', label: 'Kind', type: 'select', options: GROUP_KINDS },
  { key: 'name', label: 'Name', width: '12rem' },
  { key: 'members', label: 'Members (ch numbers)', width: '16rem', get: g => (g.members || []).join(','), set: parseMixes },
];

/* ── renderers ───────────────────────────────────────────────────── */

const ROW_ACTIONS = (mover, dup, del) => [
  { label: '↑', title: 'Move up', run: i => mover(i, -1) },
  { label: '↓', title: 'Move down', run: i => mover(i, 1) },
  { label: '⧉', title: 'Duplicate row', run: i => dup(i) },
  { label: '✕', title: 'Delete row', run: i => del(i) },
];

function renderInputs() {
  buildGrid($('#inputs-table'), INPUT_COLS, state.channels, {
    id: 'inputs',
    rowLabel: (row, ri) => 'channel ' + (ri + 1),
    onEdit: editChannel,
    actions: ROW_ACTIONS(moveChannel, dupChannel, delChannel),
    onEnterLast: () => { addChannel(true); },
    afterPaste: lastRow => {
      while (state.channels.length <= lastRow) addChannelRaw();
      commit();
      renderAll();
      focusCell(lastRow, 0);
    },
  });
  $('#input-count').textContent = state.channels.length + ' channel ' + (state.channels.length === 1 ? 'row' : 'rows');
}

function editChannel(ri, key, val, isPaste) {
  while (state.channels.length <= ri) addChannelRaw();
  const c = state.channels[ri];
  const col = INPUT_COLS.find(x => x.key === key);
  if (col && col.set) c[key] = col.set(val);
  else c[key] = val;
  if (!isPaste) commit();
}

function addChannelRaw() {
  state.channels.push(emptyChannel());
}

function addChannel(focus) {
  addChannelRaw();
  commit();
  renderInputs();
  renderMixesAndOutputs();
  if (focus) focusCell(state.channels.length - 1, 0);
}

function dupChannel(i) {
  const copy = JSON.parse(JSON.stringify(state.channels[i]));
  state.channels.splice(i + 1, 0, copy);
  remapGroupMembersOnInsert(state.groups, i + 1);
  commit(); renderInputs(); renderMixesAndOutputs(); renderGroups();
}

function delChannel(i) {
  state.channels.splice(i, 1);
  remapGroupMembersOnDelete(state.groups, i + 1);
  commit(); renderInputs(); renderMixesAndOutputs(); renderGroups();
}

function moveChannel(i, dir) {
  const j = i + dir;
  if (j < 0 || j >= state.channels.length) return;
  [state.channels[i], state.channels[j]] = [state.channels[j], state.channels[i]];
  remapGroupMembersOnSwap(state.groups, i + 1, j + 1);
  commit(); renderInputs(); renderGroups();
  focusCell(j, 0);
}

function focusCell(ri, editColIndex) {
  const tr = $(`#inputs-table tbody tr[data-row="${ri}"]`);
  if (!tr) return;
  const cells = Array.from(tr.querySelectorAll('td')).filter(td => td.querySelector('input, select'));
  const td = cells[editColIndex];
  const control = td && td.querySelector('input[type=text]');
  if (control) control.focus();
}

function editRow(arr, makeEmpty, cols, ri, key, val, isPaste) {
  while (arr.length <= ri) arr.push(makeEmpty(arr.length + 1));
  const row = arr[ri];
  const col = cols.find(x => x.key === key);
  row[key] = col && col.set ? col.set(val) : val;
  if (!isPaste) commit();
}

function renderMixes() {
  buildGrid($('#mixes-table'), MIX_COLS, state.mixes, {
    id: 'mixes',
    rowLabel: (row, ri) => 'mix ' + (ri + 1),
    onEdit: (ri, key, val, isPaste) => editRow(state.mixes, emptyMix, MIX_COLS, ri, key, val, isPaste),
    afterPaste: () => { commit(); renderMixes(); },
    // no duplicate: inserting a mix would shift every later bus number, and with it
    // every channel assignment. Up/down/delete only.
    actions: [
      { label: '↑', title: 'Move up', run: i => moveMix(i, -1) },
      { label: '↓', title: 'Move down', run: i => moveMix(i, 1) },
      { label: '✕', title: 'Delete mix', run: i => delMix(i) },
    ],
  });
}

function renderMatrix() {
  buildGrid($('#matrix-table'), MATRIX_COLS, state.matrix, {
    id: 'matrix',
    rowLabel: (row, ri) => 'matrix ' + (ri + 1),
    onEdit: (ri, key, val, isPaste) => editRow(state.matrix, emptyMatrix, MATRIX_COLS, ri, key, val, isPaste),
    afterPaste: () => { commit(); renderMatrix(); },
    actions: ROW_ACTIONS(
      (i, d) => moveIn(state.matrix, i, d, renderMatrix),
      i => { const c = JSON.parse(JSON.stringify(state.matrix[i])); state.matrix.splice(i + 1, 0, c); commit(); renderMatrix(); },
      i => { state.matrix.splice(i, 1); commit(); renderMatrix(); },
    ),
  });
}

function renderMain() {
  buildGrid($('#main-table'), MAIN_COLS, [state.main], {
    id: 'main',
    rowLabel: () => 'main',
    maxRows: 1,
    onEdit: (ri, key, val, isPaste) => { state.main[key] = val; if (!isPaste) commit(); },
    afterPaste: () => { commit(); renderMain(); },
    actions: null,
  });
}

function renderFx() {
  buildGrid($('#fx-table'), FX_COLS, state.fx, {
    id: 'fx',
    rowLabel: (row, ri) => 'FX slot ' + (ri + 1),
    onEdit: (ri, key, val, isPaste) => editRow(state.fx, emptyFx, FX_COLS, ri, key, val, isPaste),
    afterPaste: () => { commit(); renderFx(); },
    actions: ROW_ACTIONS(
      (i, d) => moveIn(state.fx, i, d, renderFx),
      i => { const c = JSON.parse(JSON.stringify(state.fx[i])); state.fx.splice(i + 1, 0, c); commit(); renderFx(); },
      i => { state.fx.splice(i, 1); commit(); renderFx(); },
    ),
  });
}

function renderGroups() {
  buildGrid($('#groups-table'), GROUP_COLS, state.groups, {
    id: 'groups',
    rowLabel: (row, ri) => 'group ' + (ri + 1),
    onEdit: (ri, key, val, isPaste) => editRow(state.groups, emptyGroup, GROUP_COLS, ri, key, val, isPaste),
    afterPaste: () => { commit(); renderGroups(); },
    actions: ROW_ACTIONS(
      (i, d) => moveIn(state.groups, i, d, renderGroups),
      i => { const c = JSON.parse(JSON.stringify(state.groups[i])); state.groups.splice(i + 1, 0, c); commit(); renderGroups(); },
      i => { state.groups.splice(i, 1); commit(); renderGroups(); },
    ),
  });
}

function moveIn(arr, i, dir, rerender) {
  const j = i + dir;
  if (j < 0 || j >= arr.length) return;
  [arr[i], arr[j]] = [arr[j], arr[i]];
  commit(); rerender();
}

/** Reordering mixes swaps the two bus numbers on every channel so assignments
 *  follow the logical mix instead of silently repointing to a neighbour. */
function moveMix(i, dir) {
  const j = i + dir;
  if (j < 0 || j >= state.mixes.length) return;
  [state.mixes[i], state.mixes[j]] = [state.mixes[j], state.mixes[i]];
  remapAfterMixSwap(state.channels, i + 1, j + 1);
  commit();
  renderInputs();
  renderMixes();
}

/** Deleting a mix has to shift every channel assignment above it down by one,
 *  otherwise removing mix 2 would silently move everyone on mix 5 onto mix 4. */
function delMix(i) {
  remapAfterMixDelete(state.channels, i + 1);
  state.mixes.splice(i, 1);
  commit(); renderAll();
}

function renderMixesAndOutputs() {
  renderMixes();
  renderMixGrid();
  renderMatrix();
  renderMain();
  renderOutputs();
}

function renderMixGrid(focusTarget) {
  const container = $('#mix-grid');
  const used = usedChannels();
  if (!used.length) {
    container.replaceChildren(el('div', { class: 'hint', text: 'Add some channels first — then this becomes a channels × mixes grid you can click.' }));
    return;
  }
  const table = el('table', { class: 'grid mixgrid' });
  const head = el('tr');
  head.append(el('th', { text: 'Ch / Mix' }));
  for (const m of state.mixes) {
    head.append(el('th', { class: 'rot', title: m.name || ('Mix ' + m.number), text: String(m.number) }));
  }
  table.append(el('thead', {}, head));

  const tbody = el('tbody');
  for (const { c, n } of used) {
    const chIdx = state.channels.indexOf(c);
    const chLabel = String(n) + ' ' + (trim(c.name) || '(unnamed)');
    const tr = el('tr');
    tr.append(el('td', { class: 'mixname', text: chLabel }));
    for (const m of state.mixes) {
      const on = (c.mixes || []).includes(m.number);
      const mixLabel = 'Mix ' + m.number + (trim(m.name) ? ' ' + trim(m.name) : '');
      const btn = el('button', {
        type: 'button',
        class: 'mix-toggle' + (on ? ' on' : ''),
        text: on ? '✓' : '·',
        title: 'Ch ' + n + ' → ' + mixLabel,
        'aria-label': 'Ch ' + chLabel + ' to ' + mixLabel,
        'aria-pressed': on ? 'true' : 'false',
        'data-mg-ch': String(chIdx),
        'data-mg-mix': String(m.number),
        onclick: () => {
          c.mixes = on ? c.mixes.filter(x => x !== m.number) : [...(c.mixes || []), m.number].sort((a, b) => a - b);
          const field = $(`#inputs-table input[data-mixfield="${chIdx}"]`);
          if (field) field.value = c.mixes.join(',');
          commit();
          renderMixGrid({ chIdx, mixNum: m.number });
        },
      });
      tr.append(el('td', { class: 'cell' }, btn));
    }
    tbody.append(tr);
  }
  table.append(tbody);
  container.replaceChildren(table);
  if (focusTarget) {
    const restored = container.querySelector(`button[data-mg-ch="${focusTarget.chIdx}"][data-mg-mix="${focusTarget.mixNum}"]`);
    if (restored) restored.focus();
  }
}

function renderOutputs() {
  const rows = outputs();
  if (!rows.length) {
    readOnlyGrid($('#outputs-table'), ['Output socket', 'Fed from', 'Destination'], [['—', 'nothing yet', 'set a mix destination or output socket']]);
    return;
  }
  readOnlyGrid($('#outputs-table'), ['Output socket', 'Fed from', 'Destination'],
    rows.map(o => [o.socket || '??', o.source, o.destination || '??']),
    { colClasses: ['mono'] });
}

function renderFlags() {
  const list = flags();
  for (const id of ['#input-flags', '#mix-flags']) {
    const host = $(id);
    if (!host) continue;
    const ul = el('ul');
    for (const f of list) ul.append(el('li', { class: f.level, text: f.text }));
    host.replaceChildren(ul);
  }
}

function markPackDirty() { packDirty = true; }

function refreshDerived() {
  renderMixGrid();
  renderOutputs();
  renderFlags();
  markPackDirty();
}

function renderAll() {
  renderSetup();
  renderInputs();
  renderMixes();
  renderMixGrid();
  renderMatrix();
  renderMain();
  renderFx();
  renderGroups();
  renderOutputs();
  renderFlags();
  markPackDirty();
}

/* ── setup form ──────────────────────────────────────────────────── */

const SYS_FIELDS = ['name', 'venue', 'designedBy', 'date', 'desk', 'firmware', 'powerDrops', 'notes'];

function syncTitle() {
  // the page title becomes the filename when you print to PDF
  document.title = (trim(state.system.name) || 'Untitled system') + ' — patchplan';
}

function renderSetup() {
  for (const k of SYS_FIELDS) {
    const node = $('#sys-' + k);
    if (node) node.value = state.system[k] || '';
  }
  syncTitle();
}

function bindSetup() {
  for (const k of SYS_FIELDS) {
    const node = $('#sys-' + k);
    if (!node) continue;
    node.addEventListener('input', () => { state.system[k] = node.value; syncTitle(); commit(); });
  }
}

/* ── the printed pack ────────────────────────────────────────────── */

const packLabel = (c, n) => (trim(c.name) || String(n)).slice(0, 5).toUpperCase();

function buildPack() {
  const root = $('#pack');
  root.replaceChildren();

  const used = usedChannels();
  const c = counts();
  const liveMixes = state.mixes.filter(mixUsed);

  /* head */
  const head = el('div', { class: 'pack-head' },
    el('h1', { text: trim(state.system.name) || 'Untitled system' }),
    el('div', { class: 'pack-meta' },
      meta('Designed by', state.system.designedBy),
      meta('Date', state.system.date),
      meta('Venue', state.system.venue),
      meta('Desk', [state.system.desk, state.system.firmware && 'fw ' + state.system.firmware].filter(Boolean).join(' ')),
      meta('Schema', 'v' + SCHEMA),
    ),
  );
  root.append(head);

  if (!used.length) {
    root.append(el('p', { class: 'doc-note', text: 'No channels designed yet.' }));
    return;
  }

  /* counts */
  root.append(el('div', { class: 'sheet keep' },
    el('div', { class: 'counts' },
      count('Channels', c.channels),
      c.spares ? count('Spares', c.spares) : null,
      count('Mics', c.mics), count('DI boxes', c.dis),
      count('Stands', c.stands), count('48V', c.phantom), count('Mixes', c.mixes),
      count('Outputs', c.outputs),
      state.system.powerDrops ? count('Power drops', state.system.powerDrops) : null,
    ),
  ));

  /* 1 — input list: one line per cable, both ends on the line */
  const inputRows = used.map(({ c: chn, n }) => [
    n, trim(chn.name), trim(chn.sourceType), trim(chn.sourceModel), trim(chn.position),
    trim(chn.stageSocket) || (isSpare(chn) ? '—' : '??'), chn.standRequired ? '✓' : '', chn.phantom ? '✓' : '',
    (chn.mixes || []).join(','),
  ]);
  root.append(el('div', { class: 'sheet' },
    el('h2', { text: 'Input list — one line per cable' }),
    docTable(
      ['Ch', 'Name', 'Source', 'Model', 'Position', 'Stage end', 'Stand', '48V', 'Mix'],
      inputRows,
      {
        colClasses: ['n', '', '', '', '', 'mono', 'tick', 'tick', 'mono'],
        rowClass: (_, ri) => (isSpare(used[ri].c) ? 'blank' : ''),
      },
    ),
    el('p', { class: 'doc-note', text: `Channel numbers not listed are unused. ${c.stageSockets} stage socket(s) used.` }),
  ));

  /* 2 — mix assignment matrix */
  if (liveMixes.length) {
    const head2 = el('tr');
    head2.append(el('th', { text: 'Ch' }), el('th', { text: 'Name' }));
    for (const m of liveMixes) head2.append(el('th', { text: 'M' + m.number }));
    const bodyRows = used.map(({ c: chn, n }) => {
      const tr = el('tr', { class: isSpare(chn) ? 'blank' : '' });
      tr.append(el('td', { class: 'n', text: String(n) }), el('td', { text: trim(chn.name) }));
      for (const m of liveMixes) {
        tr.append(el('td', { class: 'tick', text: (chn.mixes || []).includes(m.number) ? '✓' : '·' }));
      }
      return tr;
    });
    const table = el('table', { class: 'doc mixassign' }, el('thead', {}, head2), el('tbody', {}, bodyRows));
    const foot = el('tfoot');
    const ftr = el('tr');
    ftr.append(el('td', {}), el('td', { text: 'Destination' }));
    for (const m of liveMixes) {
      ftr.append(el('td', { text: trim(m.destination) || trim(m.destinationType) || trim(m.outSocket) || '??' }));
    }
    foot.append(ftr);
    table.append(foot);

    root.append(el('div', { class: used.length <= 24 ? 'sheet keep' : 'sheet' },
      el('h2', { text: 'Mix assignment' }),
      table,
      el('p', { class: 'doc-note', text: 'Destination row is where each mix comes out. M = mix number.' }),
    ));
  }

  /* 3 — outputs */
  const outRows = outputs();
  if (outRows.length) {
    root.append(el('div', { class: 'sheet keep' },
      el('h2', { text: 'Outputs' }),
      docTable(
        ['Output socket', 'Fed from', 'Destination'],
        outRows.map(o => [o.socket || '??', o.source, o.destination || '??']),
        { colClasses: ['mono'] },
      ),
    ));
  }

  /* 4 — FX, groups */
  const fxRows = state.fx
    .map((f, i) => [i + 1, trim(f.type), trim(f.purpose), trim(f.source), trim(f.ret)])
    .filter(r => r[1] || r[2] || r[3] || r[4]);
  if (fxRows.length) {
    root.append(el('div', { class: 'sheet keep' },
      el('h2', { text: 'FX — planned, not wired' }),
      docTable(['Slot', 'Type', 'Purpose', 'Fed from', 'Return'], fxRows, { colClasses: ['n'] }),
    ));
  }
  const groupRows = state.groups
    .map((g, i) => [i + 1, g.kind || 'DCA', trim(g.name), (g.members || []).join(',')])
    .filter(r => r[2] || r[3]);
  if (groupRows.length) {
    root.append(el('div', { class: 'sheet keep' },
      el('h2', { text: 'DCAs & mute groups' }),
      docTable(['#', 'Kind', 'Name', 'Members'], groupRows, { colClasses: ['n', '', '', 'mono'] }),
    ));
  }

  /* 5 — notes */
  if (trim(state.system.notes)) {
    root.append(el('div', { class: 'sheet keep' },
      el('h2', { text: 'Notes for the implementer' }),
      el('div', { class: 'prose', text: state.system.notes }),
    ));
  }

  /* 6 — unresolved */
  const problems = flags().filter(f => f.level !== 'ok');
  if (problems.length) {
    root.append(el('div', { class: 'sheet keep' },
      el('h2', { text: 'Unresolved before build' }),
      el('ul', { class: 'prose' }, problems.map(p => el('li', { text: p.text }))),
    ));
  }

  /* 7 — label sheet (last, on its own page for cutting) */
  const labels = el('div', { class: 'labels' });
  for (const { c: chn, n } of used) {
    labels.append(el('div', { class: 'label' },
      el('span', { class: 'ln', text: String(n) }),
      el('span', { class: 'lt', text: packLabel(chn, n) }),
    ));
  }
  root.append(el('div', { class: 'sheet page-break' },
    el('h2', { text: 'Scribble-strip labels — cut out, 5 characters' }),
    labels,
    el('p', { class: 'doc-note', text: 'Matches the input list exactly. Number is the channel; label is the first 5 characters of the name.' }),
  ));
}

function meta(label, value) {
  return el('span', {}, el('b', { text: label + ': ' }), el('span', { text: trim(value) || '—' }));
}
function count(label, value) {
  if (value === null) return null;
  return el('span', {}, el('b', { text: String(value) }), ' ' + label);
}

function renderPackIfStale() {
  if (packDirty) { buildPack(); packDirty = false; }
}

/* ── save / load ─────────────────────────────────────────────────── */

function resetSaveBanner() {
  editsSinceSave = 0;
  bannerShown = false;
  $('#banner').hidden = true;
}

function downloadJSON() {
  state.schemaVersion = SCHEMA;
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: sanitizeFilename(state.system.name) + '.patchplan.json' });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  resetSaveBanner();
}

function openJSON(file) {
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const parsed = JSON.parse(e.target.result);
      if (!isPlainObject(parsed)) throw new Error('Expected a JSON object at top level.');
      state = normalize(parsed);
      persist();
      resetSaveBanner();
      renderAll();
    } catch (err) {
      alert('That file could not be read as a patchplan JSON file.\n\n' + err.message);
    }
  };
  reader.readAsText(file);
}

/* ── tabs ────────────────────────────────────────────────────────── */

function showTab(name) {
  for (const btn of document.querySelectorAll('#tabs button')) {
    const active = btn.dataset.tab === name;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  }
  for (const section of document.querySelectorAll('main > .tab')) {
    section.hidden = section.id !== 'tab-' + name;
  }
  if (name === 'handoff') renderPackIfStale();
}

/* ── init ────────────────────────────────────────────────────────── */

function applyTemplate(key) {
  const t = TEMPLATES[key];
  if (!t) return;
  const hasWork = usedChannels().length || state.matrix.length || state.fx.length ||
    state.groups.length || state.mixes.some(mixUsed);
  if (hasWork && !confirm('Replace the current design with the "' + key + '" template?')) return;

  state.channels = JSON.parse(JSON.stringify(t.channels));
  state.mixes = t.mixes.map((m, i) => Object.assign({ number: i + 1, outSocket: '', destination: '' }, m));
  state.matrix = [];
  state.fx = [];
  state.groups = [];
  if (!trim(state.system.name)) state.system.name = key;
  commit();
  renderAll();
}

/**
 * Make the M32-shaped sections available without hard-coding counts:
 * the mix list grows, matrix and FX are added on demand.
 */
function init() {
  let corruptAutosave = false;
  const saved = (() => {
    // localStorage can throw outright on file:// in some configurations.
    try { return localStorage.getItem(LS_KEY); } catch (e) { return null; }
  })();
  if (saved) {
    try {
      const parsed = JSON.parse(saved);
      if (!isPlainObject(parsed)) throw new Error('Invalid autosave');
      state = normalize(parsed);
    } catch (e) {
      corruptAutosave = true;
      state = defaultState();
    }
  } else {
    state = defaultState();
  }

  const tplSelect = $('#tpl-select');
  for (const key of Object.keys(TEMPLATES)) tplSelect.append(el('option', { value: key, text: key }));
  tplSelect.addEventListener('change', () => {
    if (tplSelect.value) applyTemplate(tplSelect.value);
    tplSelect.value = '';
  });

  bindSetup();

  for (const btn of document.querySelectorAll('#tabs button')) {
    btn.addEventListener('click', () => showTab(btn.dataset.tab));
  }

  $('#btn-add-ch').addEventListener('click', () => addChannel(true));
  $('#btn-dup-last').addEventListener('click', () => {
    if (!state.channels.length) return;
    dupChannel(state.channels.length - 1);
  });
  $('#btn-add-mix').addEventListener('click', () => {
    state.mixes.push(emptyMix(state.mixes.length + 1));
    commit(); renderMixes(); renderMixGrid();
  });
  $('#btn-add-mtx').addEventListener('click', () => {
    state.matrix.push(emptyMatrix(state.matrix.length + 1));
    commit(); renderMatrix();
  });
  $('#btn-add-fx').addEventListener('click', () => {
    state.fx.push(emptyFx());
    commit(); renderFx();
  });
  $('#btn-add-dca').addEventListener('click', () => {
    state.groups.push(emptyGroup('DCA'));
    commit(); renderGroups();
  });
  $('#btn-add-mute').addEventListener('click', () => {
    state.groups.push(emptyGroup('Mute'));
    commit(); renderGroups();
  });

  $('#btn-save').addEventListener('click', downloadJSON);
  $('#banner-save').addEventListener('click', downloadJSON);
  $('#banner-dismiss').addEventListener('click', () => { $('#banner').hidden = true; });

  $('#btn-open').addEventListener('click', () => $('#file-open').click());
  $('#file-open').addEventListener('change', ev => {
    const f = ev.target.files[0];
    if (f) openJSON(f);
    ev.target.value = '';
  });

  const doPrint = () => { renderPackIfStale(); showTab('handoff'); setTimeout(() => window.print(), 50); };
  $('#btn-print').addEventListener('click', doPrint);
  $('#btn-print2').addEventListener('click', () => { renderPackIfStale(); window.print(); });
  window.addEventListener('beforeprint', renderPackIfStale);

  $('#btn-new').addEventListener('click', () => {
    if (!confirm('Start a new empty system? Anything not downloaded will be lost.')) return;
    state = defaultState();
    renumber();
    persist();
    resetSaveBanner();
    renderAll();
  });

  document.addEventListener('keydown', ev => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
      ev.preventDefault();
      downloadJSON();
    }
  });

  renderAll();
  if (corruptAutosave) {
    showBanner('Saved browser data was unreadable, so patchplan started fresh. Open a JSON backup if you have one.');
  } else if (usedChannels().length) {
    $('#banner').hidden = true;
  }
}

if (typeof document !== 'undefined') {
  init();
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    SCHEMA,
    TEMPLATES,
    SOURCE_TYPES,
    MIX_TYPES,
    GROUP_KINDS,
    INPUT_COLS,
    MIX_COLS,
    MATRIX_COLS,
    MAIN_COLS,
    FX_COLS,
    GROUP_COLS,
    defaultState,
    normalize,
    renumberState,
    parseMixes,
    parseTsv,
    sanitizeFilename,
    coerce,
    isSpare,
    touched,
    usedChannels,
    counts,
    mixUsed,
    matrixUsed,
    outputs,
    flags,
    packLabel,
    remapAfterMixSwap,
    remapAfterMixDelete,
    remapGroupMembersOnSwap,
    remapGroupMembersOnDelete,
    remapGroupMembersOnInsert,
    _setState: s => { state = s; },
    _getState: () => state,
  };
}
