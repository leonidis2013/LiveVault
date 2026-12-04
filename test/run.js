// Smoke test: start the server on a temp folder and exercise the API end to end
// (sign-in with one account, uploads and 96 kHz conversion, versions, licenses, zip downloads, bus mixes, watch folder, library folders, imports).
'use strict';
const { spawn, spawnSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..'), data = fs.mkdtempSync(path.join(os.tmpdir(), 'lv-')), watch = path.join(data, 'watch'), port = 19000 + Math.floor(Math.random() * 900);
const base = 'http://127.0.0.1:' + port;
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));

function client() {
  let cookie = '';
  const req = async (m, u, b, extra = {}) => {
    const raw = Buffer.isBuffer(b);
    const r = await fetch(base + u, { method: m, headers: { 'x-livevault': '1', ...(cookie ? { Cookie: cookie } : {}), ...(b && !raw ? { 'Content-Type': 'application/json' } : {}), ...extra }, body: b ? (raw ? b : JSON.stringify(b)) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const text = await r.text(); let body = null; try { body = JSON.parse(text); } catch { body = text; }
    return { status: r.status, body };
  };
  req.cookie = () => cookie;
  return req;
}
const tone = (f, rate, ch, d = 1) => { const out = path.join(data, `t${f}-${rate}-${ch}.wav`); assert.strictEqual(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=f=${f}:d=${d}:sample_rate=${rate}`, ...(ch > 2 ? ['-af', `pan=${ch}c|` + [...Array(ch).keys()].map(i => `c${i}=c0`).join('|')] : ['-ac', String(ch)]), out]).status, 0); return fs.readFileSync(out); };
async function untilReady(A, sid) { for (let i = 0; i < 200; i++) { const s = (await A('GET', '/api/sessions/' + sid)).body; const ts = s.draft ? s.draft.tracks : []; if (!ts.some(t => t.status === 'queued' || t.status === 'processing')) return s; await sleep(100); } throw new Error('conversion timed out'); }

(async () => {
  for (const f of ['server.js']) assert.strictEqual(spawnSync(process.execPath, ['--check', path.join(root, f)]).status, 0, f + ' has a syntax error');
  for (const f of fs.readdirSync(path.join(root, 'public/js'))) { const t = path.join(data, f.replace('.js', '.mjs')); fs.writeFileSync(t, fs.readFileSync(path.join(root, 'public/js', f))); assert.strictEqual(spawnSync(process.execPath, ['--check', t]).status, 0, f + ' has a syntax error'); }
  fs.mkdirSync(watch); const lib = path.join(data, 'lib'); fs.mkdirSync(lib); const imp = path.join(data, 'import');
  for (const d of ['mixer/ab', 'mixes/x', 'recordings/x']) fs.mkdirSync(path.join(data, 'd', d), { recursive: true });
  fs.mkdirSync(path.join(lib, '.livevault', 'recordings'), { recursive: true });
  const srv = spawn(process.execPath, [path.join(root, 'server.js')], { env: { ...process.env, DATA_DIR: path.join(data, 'd'), LIBRARY_DIR: lib, IMPORT_DIR: imp, WATCH_DIR: watch, WATCH_SCAN_MS: '300', PORT: port, HTTPS_PORT: '0' }, stdio: 'inherit' });
  try {
    for (let i = 0; i < 50; i++) { try { await fetch(base + '/api/state'); break; } catch { await sleep(100); } }
    const A = client(), T = client(), anon = client();   // T: a second browser that signs in to the same account
    let r = await A('GET', '/api/state'); assert.strictEqual(r.body.needsSetup, true); assert.strictEqual(r.body.watch, true);
    for (let i = 0; i < 30 && fs.existsSync(path.join(data, 'd', 'recordings')); i++) await sleep(100);
    for (const d of ['mixer', 'mixes', 'recordings']) assert.ok(!fs.existsSync(path.join(data, 'd', d)), 'old ' + d + ' folder removed');
    assert.ok(!fs.existsSync(path.join(lib, '.livevault', 'recordings')), 'old recordings on the drive removed');
    assert.strictEqual((await fetch(base + '/')).status, 200);
    assert.strictEqual((await fetch(base + '/../server.js')).status, 404);
    assert.strictEqual((await anon('GET', '/api/sessions')).status, 401);
    assert.strictEqual((await fetch(base + '/api/setup', { method: 'POST', body: '{}' })).status, 403, 'CSRF header required');
    r = await A('POST', '/api/setup', { username: 'jerod', password: 'short' }); assert.strictEqual(r.status, 400);
    r = await A('POST', '/api/setup', { username: 'jerod', password: 'longenough1', display: 'Jerod' }); assert.strictEqual(r.status, 200); assert.strictEqual(r.body.user.username, 'jerod');
    assert.strictEqual((await anon('POST', '/api/setup', { username: 'x', password: 'longenough1' })).status, 400);
    assert.strictEqual((await T('POST', '/api/login', { username: 'jerod', password: 'nope' })).status, 401);
    assert.strictEqual((await T('POST', '/api/login', { username: 'jerod', password: 'longenough1' })).status, 200);
    assert.strictEqual((await A('GET', '/api/users')).status, 404, 'no user management');
    assert.strictEqual((await A('POST', '/api/users', { username: 'x', password: 'longenough1' })).status, 404);

    r = await A('POST', '/api/sessions', { name: 'Goodness of God', source: 'purchased' }); const sid = r.body.id; assert.ok(sid);
    r = await A('PATCH', '/api/sessions/' + sid, { bpm: 63, key: 'Ab', tags: ['Worship', 'worship', 'vocal-heavy'], difficulty: 'beginner', license: { kind: 'purchased', holder: 'RHCC', terms: 'Church use' } });
    assert.deepStrictEqual(r.body.tags, ['worship', 'vocal-heavy']); assert.deepStrictEqual(r.body.license, { kind: 'purchased', holder: 'RHCC', terms: 'Church use' });
    assert.strictEqual((await T('GET', '/api/sessions')).body.sessions.length, 1, 'the other browser sees it');
    assert.strictEqual((await anon('GET', '/api/sessions/' + sid)).status, 401);
    assert.strictEqual((await A('PUT', `/api/sessions/${sid}/upload?name=notes.txt`, Buffer.from('x'))).status, 400);

    if (hasFfmpeg) {
      r = await A('PUT', `/api/sessions/${sid}/upload?name=01_Kick.wav`, tone(60, 48000, 1)); assert.strictEqual(r.status, 200);
      r = await A('PUT', `/api/sessions/${sid}/upload?name=02_Keys.wav&date=2026-03-08`, tone(440, 96000, 2)); assert.strictEqual(r.status, 200); assert.strictEqual(r.body.recorded, '2026-03-08');
      r = await A('PUT', `/api/sessions/${sid}/upload?name=Drums.wav&date=2026-03-01`, tone(200, 48000, 4)); assert.strictEqual(r.body.recorded, '2026-03-01', 'oldest file wins');

      r = await A('PUT', `/api/sessions/${sid}/upload?name=Full Mix.wav`, tone(300, 48000, 2)); assert.strictEqual(r.status, 200);
      let s = await untilReady(A, sid), ts = s.draft.tracks;
      assert.deepStrictEqual(ts.map(t => t.status), Array(7).fill('ready'), JSON.stringify(ts.map(t => t.error)));
      assert.deepStrictEqual(ts.map(t => t.name), ['Kick', 'Keys', 'Drums 1', 'Drums 2', 'Drums 3', 'Drums 4', 'Full Mix']);
      assert.strictEqual(ts[6].kind, 'reference');
      assert.strictEqual(ts[0].channels, 1); assert.strictEqual(ts[1].channels, 2); assert.ok(ts[0].origHash, '48 kHz original kept'); assert.strictEqual(ts[1].origHash, null, '96 kHz WAV needs no original');
      const st = JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=sample_rate,bits_per_sample', '-of', 'json', path.join(lib, '.livevault', 'blobs', ts[0].hash.slice(0, 2), ts[0].hash + '.wav')]).stdout).streams[0];
      assert.strictEqual(+st.sample_rate, 96000); assert.strictEqual(+st.bits_per_sample, 24);
      // same file again: stored once, same hash
      r = await A('PUT', `/api/sessions/${sid}/upload?name=Kick copy.wav&date=2020-01-01`, tone(60, 48000, 1)); s = await untilReady(A, sid);
      assert.strictEqual(s.draft.tracks[7].hash, ts[0].hash);
      r = await A('DELETE', `/api/sessions/${sid}/draft/tracks/${s.draft.tracks[7].id}`); assert.strictEqual(r.body.draft.tracks.length, 7);
      r = await A('POST', `/api/sessions/${sid}/versions`, { message: 'First import' }); assert.strictEqual(r.body.version, '1.0.0');
      r = await A('PATCH', '/api/sessions/' + sid, { recorded: '2025-12-24' }); assert.strictEqual(r.body.recordedAuto, false);
      assert.deepStrictEqual(r.body.versions[0].tracks.map(t => t.group), ['drums', 'keys', 'drums', 'drums', 'drums', 'drums', 'other']);
      // a silent file is flagged and starts as "not used"; auto version numbers: a new track is a minor version, a rename a patch
      { const sil = path.join(data, 'sil.wav'); spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', '1', sil]);
        r = await A('POST', '/api/sessions', { name: 'Auto' }); const aid = r.body.id;
        await A('PUT', `/api/sessions/${aid}/upload?name=Lead Vox.wav`, tone(300, 48000, 1)); await A('PUT', `/api/sessions/${aid}/upload?name=Empty.wav`, fs.readFileSync(sil));
        let a = await untilReady(A, aid); assert.deepStrictEqual(a.draft.tracks.map(t => [t.group, t.silent, t.kind]), [['vocals', false, 'channel'], ['other', true, 'off']]);
        r = await A('POST', `/api/sessions/${aid}/versions`, { bump: 'auto' }); assert.strictEqual(r.body.version, '1.0.0');
        await A('PATCH', `/api/sessions/${aid}/draft/tracks/${a.draft.tracks[0].id}`, { name: 'BGV 1' });
        a = (await A('GET', '/api/sessions/' + aid)).body; assert.strictEqual(a.draft.tracks[0].group, 'vocals');
        await A('PATCH', `/api/sessions/${aid}/draft/tracks/${a.draft.tracks[0].id}`, { group: 'keys' });
        r = await A('POST', `/api/sessions/${aid}/versions`, { bump: 'auto' }); assert.strictEqual(r.body.version, '1.0.1', 'rename + regroup is a patch');
        await A('PUT', `/api/sessions/${aid}/upload?name=Bass.wav`, tone(55, 48000, 1)); await untilReady(A, aid);
        r = await A('POST', `/api/sessions/${aid}/versions`, { bump: 'auto' }); assert.strictEqual(r.body.version, '1.1.0', 'a new track is a minor version');
        await A('DELETE', '/api/sessions/' + aid); }
      // a dropped folder: upload everything, then "finish" saves 1.0.0 once converted; a hand-set date is kept
      r = await A('POST', '/api/sessions', { name: 'Dropped', source: 'daw' }); const did = r.body.id;
      await A('PUT', `/api/sessions/${did}/upload?name=a.wav&date=2024-05-05`, tone(100, 48000, 1));
      await A('PUT', `/api/sessions/${did}/upload?name=b.wav&date=2024-05-04`, tone(120, 48000, 1));
      await A('POST', `/api/sessions/${did}/draft/finish`, {});
      let ds; for (let i = 0; i < 100; i++) { ds = (await A('GET', '/api/sessions/' + did)).body; if (ds.versions.length) break; await sleep(100); }
      assert.strictEqual(ds.versions[0].v, '1.0.0'); assert.strictEqual(ds.versions[0].tracks.length, 2); assert.strictEqual(ds.recorded, '2024-05-04'); assert.strictEqual(ds.draft, null);
      await A('DELETE', '/api/sessions/' + did);
      r = await A('POST', `/api/sessions/${sid}/versions`, {}); assert.strictEqual(r.status, 400, 'nothing to save');
      r = await A('PATCH', `/api/sessions/${sid}/draft/tracks/${ts[1].id}`, { name: 'Piano' }); assert.strictEqual(r.body.draft.tracks[1].name, 'Piano');
      r = await A('PATCH', `/api/sessions/${sid}/draft`, { order: [ts[1].id, ts[0].id] });
      r = await A('GET', `/api/sessions/${sid}/diff?a=1.0.0&b=draft`); assert.deepStrictEqual(r.body.renamed, [['Keys', 'Piano']]); assert.strictEqual(r.body.reordered, true);
      r = await A('PUT', `/api/sessions/${sid}/upload?name=Kick2.wav&replace=${ts[0].id}`, tone(70, 48000, 1)); s = await untilReady(A, sid);
      r = await A('POST', `/api/sessions/${sid}/versions`, { bump: 'patch', message: 'Renamed keys, new kick' }); assert.strictEqual(r.body.version, '1.0.1');
      assert.deepStrictEqual(r.body.session.versions[1].changes.replaced, ['Kick']);
      r = await A('POST', `/api/sessions/${sid}/restore`, { version: '1.0.0' }); assert.strictEqual(r.body.draft.restoredFrom, '1.0.0');
      r = await A('POST', `/api/sessions/${sid}/versions`, { bump: 'major' }); assert.strictEqual(r.body.version, '2.0.0');
      // previews, waveforms, downloads
      const h = ts[0].hash;
      r = await fetch(`${base}/media/peaks/${h}?s=${sid}`, { headers: { Cookie: '' } }); assert.strictEqual(r.status, 401);
      r = await T('GET', `/media/peaks/${h}?s=${sid}`); assert.strictEqual(r.body.p.length, 1000);
      assert.strictEqual((await T('GET', `/media/preview/${h}?s=${sid}`)).status, 200);
      assert.strictEqual((await anon('GET', `/api/sessions/${sid}/files/${h}`)).status, 401);
      assert.strictEqual((await A('GET', `/api/sessions/${sid}/files/${h}`)).status, 200);
      assert.strictEqual((await A('GET', `/api/sessions/${sid}/files/${ts[0].origHash}?orig=1`)).status, 200);

      // several tracks in one zip
      { const vv = (await A('GET', '/api/sessions/' + sid)).body.versions, v101 = vv.find(x => x.v === '1.0.1'), v100 = vv.find(x => x.v === '1.0.0');
        assert.strictEqual((await anon('GET', `/api/sessions/${sid}/zip?v=1.0.1`)).status, 401);
        const z = await fetch(`${base}/api/sessions/${sid}/zip?v=1.0.1&t=${v101.tracks[0].id},${v101.tracks[6].id}`, { headers: { Cookie: A.cookie() } });
        assert.strictEqual(z.status, 200); assert.strictEqual(z.headers.get('content-type'), 'application/zip');
        const zf = path.join(data, 'pick.zip'); fs.writeFileSync(zf, Buffer.from(await z.arrayBuffer()));
        const names = spawnSync('unzip', ['-Z1', zf]).stdout.toString().trim().split('\n');
        assert.deepStrictEqual(names, ['01 Piano.wav', 'REF Full Mix.wav']);
        assert.strictEqual(spawnSync('unzip', ['-tq', zf]).status, 0, 'the zip is valid');
        const zo = await fetch(`${base}/api/sessions/${sid}/zip?v=1.0.0&t=${v100.tracks[0].id}&orig=1`, { headers: { Cookie: A.cookie() } }); assert.strictEqual(zo.status, 200);
        assert.strictEqual((await A('GET', `/api/sessions/${sid}/zip?v=1.0.1&t=ffffffff`)).status, 400, 'nothing picked');
      }

      // bus mixes: upload a mix of a version, play it, review it
      r = await T('PUT', `/api/sessions/${sid}/busmixes?file=Run%201.wav&name=Run%201&version=1.0.1&date=2025-12-28&note=L%2FR%20off%20the%20desk`, tone(500, 48000, 2, 2));
      assert.strictEqual(r.status, 200, JSON.stringify(r.body)); const bm = r.body;
      assert.strictEqual(bm.name, 'Run 1'); assert.strictEqual(bm.version, '1.0.1'); assert.strictEqual(bm.recorded, '2025-12-28'); assert.ok(bm.duration > 1.9); assert.strictEqual(bm.description, 'L/R off the desk');
      assert.strictEqual((await T('GET', `/api/sessions/${sid}/busmixes`)).body.busmixes.length, 1);
      assert.strictEqual((await T('GET', `/media/bus/${sid}/${bm.id}`)).status, 200);
      assert.strictEqual((await T('GET', `/media/bus/${sid}/${bm.id}/peaks`)).status, 200);
      assert.strictEqual((await anon('PATCH', `/api/sessions/${sid}/busmixes/${bm.id}`, { notes: 'x' })).status, 401);
      r = await A('PATCH', `/api/sessions/${sid}/busmixes/${bm.id}`, { notes: 'Vocals sit too low in the chorus' }); assert.strictEqual(r.body.notes, 'Vocals sit too low in the chorus');
      r = await T('PATCH', `/api/sessions/${sid}/busmixes/${bm.id}`, { name: 'Run one' }); assert.strictEqual(r.body.name, 'Run one');
      assert.strictEqual((await T('GET', `/api/sessions/${sid}/busmixes/${bm.id}/download`)).status, 200);
      r = await A('PUT', `/api/sessions/${sid}/busmixes?file=x.wav&name=Temp&version=1.0.1`, tone(300, 48000, 2)); assert.strictEqual(r.status, 200);
      assert.strictEqual((await A('DELETE', `/api/sessions/${sid}/busmixes/${r.body.id}`)).status, 200);
      assert.strictEqual((await A('GET', `/api/sessions/${sid}/busmixes`)).body.busmixes.length, 1);
      assert.strictEqual((await T('POST', '/api/logout')).status, 200);

      // watch folder: a folder of files becomes a session with version 1.0.0
      const wd = path.join(watch, 'Sunday 11-09'); fs.mkdirSync(wd);
      fs.writeFileSync(path.join(wd, 'Ch01 Kick.wav'), tone(80, 96000, 1)); fs.writeFileSync(path.join(wd, 'Ch02 Snare.wav'), tone(180, 96000, 1));
      const old = new Date(Date.now() - 120e3); for (const f of fs.readdirSync(wd)) fs.utimesSync(path.join(wd, f), old, old);
      let ws;
      for (let i = 0; i < 100; i++) { ws = (await A('GET', '/api/sessions')).body.sessions.find(x => x.name === 'Sunday 11-09'); if (ws && ws.version) break; await sleep(150); }
      assert.ok(ws && ws.version === '1.0.0', 'watch import saved a version');
      assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(ws.recorded), 'watch import has a date'); assert.strictEqual(ws.source, 'service'); assert.strictEqual(ws.tracks, 2);
      for (let i = 0; i < 20 && fs.existsSync(wd); i++) await sleep(100);
      assert.ok(!fs.existsSync(wd) && fs.readdirSync(path.join(watch, '_imported')).length === 1, 'imported folder moved aside');

      // readable library folders on the drive: one folder per version, hard links to the single stored copy
      await sleep(1500);
      const sdir = path.join(lib, 'Goodness of God (2025-12-24)');
      assert.ok(fs.existsSync(sdir), 'session folder: ' + fs.readdirSync(lib).join(', '));
      assert.deepStrictEqual(fs.readdirSync(sdir).filter(f => !f.startsWith('.')).sort(), ['Bus mixes', 'v1.0.0', 'v1.0.1', 'v2.0.0']);
      const v100 = fs.readdirSync(path.join(sdir, 'v1.0.0')).sort();
      assert.deepStrictEqual(v100, ['01 Kick.wav', '02 Keys.wav', '03 Drums 1.wav', '04 Drums 2.wav', '05 Drums 3.wav', '06 Drums 4.wav', 'REF Full Mix.wav']);
      assert.strictEqual(fs.statSync(path.join(sdir, 'v1.0.0', '03 Drums 1.wav')).ino, fs.statSync(path.join(sdir, 'v1.0.1', '03 Drums 1.wav')).ino, 'unchanged tracks are the same file');
      assert.ok(fs.existsSync(path.join(sdir, 'v1.0.1', '01 Piano.wav')));
      assert.ok(fs.readdirSync(path.join(sdir, 'Bus mixes'))[0].endsWith('Run one (v1.0.1).wav'), fs.readdirSync(path.join(sdir, 'Bus mixes')).join());
      assert.ok(fs.existsSync(path.join(lib, 'Sunday 11-09 (' + ws.recorded + ')', 'v1.0.0')), 'watch import has a folder');
      await A('PATCH', '/api/sessions/' + sid, { name: 'Goodness of God (Bethel)' }); await sleep(1500);
      assert.ok(!fs.existsSync(sdir) && fs.existsSync(path.join(lib, 'Goodness of God (Bethel) (2025-12-24)', 'v2.0.0')), 'folder follows a rename');
      r = await A('GET', '/api/storage'); assert.ok(r.body.audio > 0); assert.strictEqual(r.body.library.path, lib);

      // import from the master folder (mounted read-only at /import), organized differently in different places
      for (const [f, hz] of [['Band A/Song 1/Stems/Kick.wav', 60], ['Band A/Song 1/Stems/Bass.wav', 55], ['Band A/Song 1/Click/Click.wav', 1000], ['Song 2/Vox.wav', 400], ['Band B/Song 3/Gtr.wav', 200]]) {
        fs.mkdirSync(path.dirname(path.join(imp, f)), { recursive: true }); fs.writeFileSync(path.join(imp, f), tone(hz, 48000, 1)); }
      assert.strictEqual((await A('GET', '/api/state')).body.import, true);
      r = await A('GET', '/api/import/browse?path='); assert.deepStrictEqual(r.body.folders.map(f => f.name), ['Band A', 'Band B', 'Song 2']);
      assert.strictEqual((await A('GET', '/api/import/browse?path=../..')).status, 400, 'cannot leave the import folder');
      r = await A('GET', '/api/import/plan?path=&mode=auto');
      assert.deepStrictEqual(r.body.sessions.map(x => [x.name, x.band, x.files]), [['Song 1', 'Band A', 3], ['Song 3', 'Band B', 1], ['Song 2', '', 1]]);
      r = await A('GET', '/api/import/plan?path=&mode=folder'); assert.deepStrictEqual(r.body.sessions.map(x => x.name), ['Click', 'Stems', 'Song 3', 'Song 2']);
      r = await A('GET', '/api/import/plan?path=Band%20A&mode=auto'); assert.deepStrictEqual(r.body.sessions.map(x => [x.name, x.band]), [['Song 1', '']]);
      assert.strictEqual((await T('POST', '/api/import/run', {})).status, 401);
      r = await A('POST', '/api/import/run', { path: '', mode: 'auto', type: 'purchased', items: [{ folder: 'Band A/Song 1', name: 'Song One', band: 'Band A' }, { folder: 'Song 2', name: 'Song 2', band: '' }] }); assert.strictEqual(r.status, 200);
      let js; for (let i = 0; i < 150; i++) { js = (await A('GET', '/api/import/status')).body; if (!js.job.running && !js.busy) break; await sleep(150); }
      assert.deepStrictEqual(js.job.errors, []); assert.strictEqual(js.job.files, 4);
      let made; for (let i = 0; i < 50; i++) { made = (await A('GET', '/api/sessions')).body.sessions.filter(x => ['Song One', 'Song 2'].includes(x.name)); if (made.every(x => x.version)) break; await sleep(150); }
      assert.deepStrictEqual(made.map(x => [x.name, x.artist, x.source, x.version, x.tracks]).sort(), [['Song 2', '', 'purchased', '1.0.0', 1], ['Song One', 'Band A', 'purchased', '1.0.0', 3]]);
      r = await A('GET', '/api/import/plan?path=&mode=auto'); assert.deepStrictEqual(r.body.sessions.map(x => x.imported), [true, false, true], 'already imported folders are marked');
      assert.ok(fs.existsSync(path.join(imp, 'Song 2', 'Vox.wav')), 'the master folder is left alone');
      for (const x of made) await A('DELETE', '/api/sessions/' + x.id);
      r = await A('POST', '/api/storage/cleanup'); assert.strictEqual(r.status, 200);
      assert.strictEqual((await A('GET', `/api/sessions/${sid}/files/${h}`)).status, 200, 'cleanup keeps audio that versions use');
    } else console.log('ffmpeg not installed here: skipped the audio tests');

    assert.strictEqual((await anon('DELETE', '/api/sessions/' + sid)).status, 401);
    r = await A('DELETE', '/api/sessions/' + sid); assert.strictEqual(r.status, 200);
    await sleep(1200); assert.ok(!fs.readdirSync(lib).some(f => f.startsWith('Goodness')), 'deleting a session removes its folder');
    assert.strictEqual((await A('GET', '/api/sessions/' + sid)).status, 404);

    // 2.1: an older install with several people keeps only the first admin
    { const d2 = path.join(data, 'd2'), p2 = port + 1, crypto = require('crypto'); fs.mkdirSync(d2);
      const mk = (id, username, display, pw, extra) => { const salt = 'ab' + id; return { id, username, display, salt, hash: crypto.scryptSync(pw, salt, 64).toString('hex'), created: 1, ...extra }; };
      fs.writeFileSync(path.join(d2, 'users.json'), JSON.stringify({ users: [mk('a1a1a1a1', 'sam', 'Sam', 'sampass123', { admin: false, perms: { mix: true } }), mk('b2b2b2b2', 'boss', 'Boss', 'bosspass123', { admin: true, perms: {} })] }));
      const s2 = spawn(process.execPath, [path.join(root, 'server.js')], { env: { ...process.env, DATA_DIR: d2, PORT: p2, HTTPS_PORT: '0', LIBRARY_DIR: path.join(d2, 'no-lib'), WATCH_DIR: path.join(d2, 'no-watch'), IMPORT_DIR: path.join(d2, 'no-import') }, stdio: 'inherit' });
      try {
        const b2 = 'http://127.0.0.1:' + p2, post = (u, b) => fetch(b2 + u, { method: 'POST', headers: { 'x-livevault': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
        for (let i = 0; i < 50; i++) { try { await fetch(b2 + '/api/state'); break; } catch { await sleep(100); } }
        assert.strictEqual((await post('/api/login', { username: 'sam', password: 'sampass123' })).status, 401, 'other accounts are removed');
        const lr = await post('/api/login', { username: 'boss', password: 'bosspass123' }); assert.strictEqual(lr.status, 200);
        assert.deepStrictEqual(Object.keys((await lr.json()).user).sort(), ['created', 'display', 'id', 'username']);
        const uj = JSON.parse(fs.readFileSync(path.join(d2, 'users.json'), 'utf8')); assert.strictEqual(uj.users.length, 1); assert.deepStrictEqual(uj.former, { a1a1a1a1: 'Sam' });
      } finally { s2.kill(); }
    }
    console.log('ok');
  } finally { srv.kill(); fs.rmSync(data, { recursive: true, force: true }); }
})().catch(e => { console.error(e); process.exit(1); });
