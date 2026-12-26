'use strict';

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../app.js');

function setState(partial) {
  const s = app.normalize(partial);
  app._setState(s);
  return s;
}

describe('parseMixes', () => {
  it('parses numbers from mixed separators, deduplicates, and sorts', () => {
    assert.deepEqual(app.parseMixes('4, 1 2;4/0'), [1, 2, 4]);
    assert.deepEqual(app.parseMixes([3, 1, 3]), [1, 3]);
    assert.deepEqual(app.parseMixes(''), []);
    assert.deepEqual(app.parseMixes(null), []);
    assert.deepEqual(app.parseMixes('abc'), []);
  });
});

describe('parseTsv', () => {
  it('handles CRLF, strips trailing blank lines, preserves internal blank lines', () => {
    assert.deepEqual(
      app.parseTsv('Kick\tmic\r\n\r\nSnare\tmic\r\n\r\n'),
      [['Kick', 'mic'], [''], ['Snare', 'mic']],
    );
    assert.deepEqual(app.parseTsv(''), []);
    assert.deepEqual(app.parseTsv('\n\n'), []);
  });
});

describe('coerce', () => {
  it('coerces boolean tokens including 48V and stand', () => {
    const boolCol = { type: 'bool' };
    for (const v of ['1', 'true', 'X', '✓', 'y', 'Yes', 'on', 'stand', '48V', '+48v', 'phantom']) {
      assert.equal(app.coerce(boolCol, v), true, `expected true for ${v}`);
    }
    for (const v of ['', '0', 'false', 'no', 'off', '-']) {
      assert.equal(app.coerce(boolCol, v), false, `expected false for ${v}`);
    }
  });

  it('matches select options case-insensitively and falls back safely', () => {
    const srcCol = app.INPUT_COLS.find(c => c.key === 'sourceType');
    assert.equal(app.coerce(srcCol, 'di'), 'DI');
    assert.equal(app.coerce(srcCol, 'MIC'), 'mic');
    assert.equal(app.coerce(srcCol, 'UnknownSource'), '');

    const kindCol = app.GROUP_COLS.find(c => c.key === 'kind');
    assert.equal(app.coerce(kindCol, 'mute'), 'Mute');
    assert.equal(app.coerce(kindCol, 'bogus'), 'DCA');
  });
});

describe('normalize', () => {
  it('survives null, primitives, arrays, and corrupt nested entries', () => {
    for (const bad of [null, undefined, 42, 'hello', []]) {
      const s = app.normalize(bad);
      assert.equal(s.schemaVersion, app.SCHEMA);
      assert.ok(Array.isArray(s.channels));
      assert.ok(Array.isArray(s.mixes));
    }

    const messy = app.normalize({
      system: 'not-an-object',
      main: null,
      channels: [
        null,
        'garbage',
        { name: 'Kick', sourceType: 'MIC', stageSocket: 'DL32 01', mixes: '2, 1', phantom: 1 },
        { name: 'BadSrc', sourceType: 'wireless-magic', mixes: null },
      ],
      mixes: [
        null,
        { name: 'Vox 1', destinationType: 'WEDGE' },
        { number: 99, name: 'Drums', destinationType: 'badtype' },
      ],
      matrix: [{ number: 5, name: 'Delay L', source: 'Main LR' }],
      groups: [null, { kind: 'mute', name: 'Vox', members: '3, 1' }],
    });

    assert.equal(messy.channels.length, 2);
    assert.equal(messy.channels[0].sourceType, 'mic');
    assert.equal(messy.channels[0].phantom, true);
    assert.deepEqual(messy.channels[0].mixes, [1, 2]);
    assert.equal(messy.channels[1].sourceType, '');
    assert.deepEqual(messy.channels[1].mixes, []);

    assert.equal(messy.mixes.length, 2);
    assert.equal(messy.mixes[0].number, 1);
    assert.equal(messy.mixes[0].destinationType, 'wedge');
    assert.equal(messy.mixes[1].number, 2);
    assert.equal(messy.mixes[1].destinationType, '');

    assert.equal(messy.matrix[0].number, 1);
    assert.equal(messy.groups.length, 1);
    assert.equal(messy.groups[0].kind, 'Mute');
    assert.deepEqual(messy.groups[0].members, [1, 3]);
  });
});

describe('SPARE channels', () => {
  it('does not flag SPARE channels for missing source or stage end, and counts spares separately', () => {
    setState({
      channels: [
        { name: 'Kick', sourceType: 'mic', stageSocket: 'DL32 01', mixes: [] },
        { name: '  spare ', sourceType: '', stageSocket: '', mixes: [] },
      ],
      mixes: [],
    });

    assert.equal(app.isSpare(app._getState().channels[1]), true);
    const c = app.counts();
    assert.equal(c.channels, 1);
    assert.equal(c.spares, 1);
    assert.equal(c.stageSockets, 1);

    const fl = app.flags();
    assert.equal(fl.length, 1);
    assert.equal(fl[0].level, 'ok');
  });

  it('still flags duplicate stage sockets if a SPARE channel reuses one', () => {
    setState({
      channels: [
        { name: 'Kick', sourceType: 'mic', stageSocket: 'DL32 01', mixes: [] },
        { name: 'SPARE', sourceType: '', stageSocket: 'dl32  01', mixes: [] },
      ],
      mixes: [],
    });

    const fl = app.flags();
    assert.ok(fl.some(f => f.level === 'err' && f.text.includes('Duplicate stage socket')));
  });
});

describe('mixUsed, outputs, and flags', () => {
  beforeEach(() => setState(app.defaultState()));

  it('treats a mix with only destinationType set as used', () => {
    const m = { number: 1, name: '', destinationType: 'wedge', outSocket: '', destination: '' };
    assert.equal(app.mixUsed(m), true);
  });

  it('includes named matrix rows in outputs and flags missing sockets', () => {
    setState({
      channels: [{ name: 'Kick', sourceType: 'mic', stageSocket: 'DL32 01', mixes: [1] }],
      mixes: [{ name: 'Vox 1', destinationType: 'wedge', outSocket: 'Out 1', destination: 'Stage C' }],
      matrix: [{ name: 'Delay L', source: 'Main LR', outSocket: '', destination: '' }],
      main: { name: 'Main LR', outSocket: '', destination: 'PA amps' },
      groups: [{ kind: 'DCA', name: 'Drums', members: [1, 5] }],
    });

    const outs = app.outputs();
    assert.equal(outs.length, 3);
    assert.ok(outs.some(o => o.source.includes('Mtx 1 (Delay L)')));

    const fl = app.flags();
    assert.ok(fl.some(f => f.level === 'warn' && f.text.includes('Matrix 1 (Delay L) has no output socket')));
    assert.ok(fl.some(f => f.level === 'warn' && f.text.includes('Main LR has a destination but no output socket')));
    assert.ok(fl.some(f => f.level === 'warn' && f.text.includes('DCA 1 (Drums) references channel 5')));
  });

  it('flags duplicate output sockets across mix, matrix, and main ignoring case/whitespace', () => {
    setState({
      channels: [{ name: 'Kick', sourceType: 'mic', stageSocket: 'DL32 01', mixes: [1] }],
      mixes: [{ name: 'Wedge 1', destinationType: 'wedge', outSocket: 'Out  1', destination: 'SL' }],
      main: { name: 'Main LR', outSocket: 'out 1', destination: 'PA' },
    });

    const fl = app.flags();
    assert.ok(fl.some(f => f.level === 'err' && f.text.includes('Duplicate output socket')));
  });
});

describe('positional remapping on reorder/delete/insert', () => {
  it('swaps mix numbers on channels when mixes are reordered', () => {
    const channels = [
      { mixes: [1, 3] },
      { mixes: [2] },
      { mixes: [1, 2, 4] },
    ];
    app.remapAfterMixSwap(channels, 1, 2);
    assert.deepEqual(channels[0].mixes, [2, 3]);
    assert.deepEqual(channels[1].mixes, [1]);
    assert.deepEqual(channels[2].mixes, [1, 2, 4]);
  });

  it('drops deleted mix and decrements higher mix numbers', () => {
    const channels = [{ mixes: [1, 2, 4] }, { mixes: [2] }];
    app.remapAfterMixDelete(channels, 2);
    assert.deepEqual(channels[0].mixes, [1, 3]);
    assert.deepEqual(channels[1].mixes, []);
  });

  it('remaps DCA/Mute group members on channel swap, delete, and duplicate', () => {
    const groups = [{ kind: 'DCA', name: 'Vox', members: [1, 3, 5] }];
    app.remapGroupMembersOnSwap(groups, 3, 4);
    assert.deepEqual(groups[0].members, [1, 4, 5]);

    app.remapGroupMembersOnInsert(groups, 2);
    assert.deepEqual(groups[0].members, [1, 5, 6]);

    app.remapGroupMembersOnDelete(groups, 5);
    assert.deepEqual(groups[0].members, [1, 5]);
  });
});

describe('packLabel and sanitizeFilename', () => {
  it('formats 5-char uppercase scribble-strip labels', () => {
    assert.equal(app.packLabel({ name: 'Snare top' }, 2), 'SNARE');
    assert.equal(app.packLabel({ name: '  vox 2 ' }, 13), 'VOX 2');
    assert.equal(app.packLabel({ name: '' }, 7), '7');
  });

  it('produces clean download filenames', () => {
    assert.equal(app.sanitizeFilename('Sunday — main rig'), 'Sunday-main-rig');
    assert.equal(app.sanitizeFilename('!!!'), 'system');
    assert.equal(app.sanitizeFilename('..draft..'), 'draft');
    assert.equal(app.sanitizeFilename(''), 'system');
  });
});

describe('templates integrity', () => {
  it('all built-in templates have unique stage sockets and valid source types', () => {
    for (const [name, tpl] of Object.entries(app.TEMPLATES)) {
      const s = setState({ channels: tpl.channels, mixes: tpl.mixes });
      const errs = app.flags().filter(f => f.level === 'err');
      assert.equal(errs.length, 0, `${name} should have no errors: ${JSON.stringify(errs)}`);
      assert.ok(s.channels.every(c => app.SOURCE_TYPES.includes(c.sourceType)), `${name} source types valid`);
    }
  });
});
