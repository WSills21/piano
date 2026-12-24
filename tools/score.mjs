// Turns the compact text format in music/*.txt into MusicXML. Format: see CLAUDE.md.
const DUR = { w: 16, h: 8, q: 4, e: 2, s: 1 };            // in sixteenths
const TYPE = { w: 'whole', h: 'half', q: 'quarter', e: 'eighth', s: '16th' };
const STEPS = 'CDEFGAB';
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function parse(text, file = 'score') {
  const meta = {}; const hands = { R: [], L: [] };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^([A-Za-z]+):\s*(.*)$/);
    if (!m) throw new Error(`${file}: cannot read line "${line}"`);
    if (m[1] === 'R' || m[1] === 'L') {
      let body = m[2];
      if (body.startsWith('|') && !body.startsWith('|:')) body = body.slice(1);
      hands[m[1]].push(...body.replace(/\|\s*$/, '').split('|').map((s, i, a) => ({ s, i, a })).flatMap(({ s }) => [s.trim()]));
    } else meta[m[1].toLowerCase()] = m[2].trim();
  }
  // "|:" and ":|" leave a leading / trailing colon on the measure text.
  const fix = list => list.filter(s => s !== '').map(s => {
    const o = { start: false, end: false };
    if (s.startsWith(':')) { o.start = true; s = s.slice(1).trim(); }
    if (/\s:$/.test(s)) { o.end = true; s = s.slice(0, -1).trim(); }
    return { ...o, text: s };
  });
  return { meta, R: fix(hands.R), L: fix(hands.L) };
}

function keyAlters(fifths) {
  const a = Object.fromEntries([...STEPS].map(s => [s, 0]));
  const sharps = 'FCGDAEB', flats = 'BEADGCF';
  for (let i = 0; i < Math.abs(fifths); i++) a[(fifths > 0 ? sharps : flats)[i]] = Math.sign(fifths);
  return a;
}

function parseMeasure(text, state, where) {
  const out = [];
  for (let tok of text.split(/\s+(?![^[]*\])/).filter(Boolean)) {
    if (tok[0] === '!') { out.push({ dynamic: tok.slice(1) }); continue; }
    if (tok[0] === '"') { out.push({ words: tok.replace(/"/g, '').replace(/_/g, ' ') }); continue; }
    const m = tok.match(/^(\(?)(r|\[[^\]]+\]|[A-G](?:##|bb|#|b)?\d)(?:([whqes])(\.?))?(~?)('?)(\)?)(?::([\d,]+))?$/);
    if (!m) throw new Error(`${where}: cannot read "${tok}"`);
    if (m[3]) { state.dur = m[3]; state.dot = !!m[4]; }   // length and dot both carry over
    const type = state.dur, dot = !!state.dot;
    const len = DUR[type] * (dot ? 1.5 : 1);
    const pitches = m[2] === 'r' ? [] : m[2].replace(/[[\]]/g, '').trim().split(/\s+/).map(p => {
      const q = p.match(/^([A-G])(##|bb|#|b)?(\d)$/);
      if (!q) throw new Error(`${where}: bad pitch "${p}"`);
      return { step: q[1], alter: { '#': 1, b: -1, '##': 2, bb: -2 }[q[2]] ?? 0, oct: +q[3] };
    });
    out.push({ pitches, type, len, dot, tie: !!m[5], stacc: !!m[6], slurOn: !!m[1], slurOff: !!m[7], fing: m[8]?.split(',') });
  }
  return out;
}

function beamGroups(events, beats, beatType, offset) {
  const group = beatType === 8 && beats % 3 === 0 ? 6 : 4;
  let pos = offset, runs = [], run = [];
  const flush = () => { if (run.length > 1) runs.push(run); run = []; };
  for (const e of events) {
    if (!e.len) continue;
    const ok = e.pitches.length && (e.type === 'e' || e.type === 's');
    if (pos % group === 0 || !ok) flush();
    if (ok) run.push(e);
    pos += e.len;
  }
  flush();
  for (const r of runs) r.forEach((e, i) => {
    e.beam = [i === 0 ? 'begin' : i === r.length - 1 ? 'end' : 'continue'];
    if (e.type === 's') {
      const p = r[i - 1]?.type === 's', n = r[i + 1]?.type === 's';
      e.beam.push(p && n ? 'continue' : n ? 'begin' : p ? 'end' : i ? 'backward hook' : 'forward hook');
    }
  });
}

export function toMusicXML(text, file) {
  const { meta, R, L } = parse(text, file);
  const [beats, beatType] = (meta.time ?? '4/4').split('/').map(Number);
  const fifths = Number(meta.key ?? 0), tempo = Number(meta.tempo ?? 90);
  const full = beats * 16 / beatType;
  const pickup = meta.pickup ? Number(meta.pickup) * 16 / beatType : 0;
  if (R.length !== L.length) throw new Error(`${file}: right hand has ${R.length} measures, left has ${L.length}`);
  const ka = keyAlters(fifths), ties = { 1: new Set(), 2: new Set() }, st = { 1: { dur: 'q' }, 2: { dur: 'q' } };
  let body = '';
  R.forEach((_, i) => {
    const num = pickup ? i : i + 1;
    const want = pickup && i === 0 ? pickup : full;
    const first = i === 0, last = i === R.length - 1;
    body += `<measure number="${num}"${pickup && first ? ' implicit="yes"' : ''}>`;
    if (R[i].start || L[i].start) body += '<barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>';
    if (first) {
      body += `<attributes><divisions>4</divisions><key><fifths>${fifths}</fifths></key><time><beats>${beats}</beats><beat-type>${beatType}</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>`;
      body += `<direction placement="above"><direction-type>${meta.marking ? `<words font-weight="bold">${esc(meta.marking)}</words></direction-type><direction-type>` : ''}<metronome><beat-unit>quarter</beat-unit><per-minute>${tempo}</per-minute></metronome></direction-type><staff>1</staff><sound tempo="${tempo}"/></direction>`;
    }
    for (const [staff, src] of [[1, R[i]], [2, L[i]]]) {
      const where = `${file} measure ${num} ${staff === 1 ? 'R' : 'L'}`;
      const ev = parseMeasure(src.text, st[staff], where);
      const total = ev.reduce((n, e) => n + (e.len || 0), 0);
      if (total !== want && !(last && pickup && total === full - pickup)) throw new Error(`${where}: ${total / 4} quarter-beats, expected ${want / 4}`);
      beamGroups(ev, beats, beatType, pickup && first ? full - pickup : 0);
      if (staff === 2) body += `<backup><duration>${total}</duration></backup>`;
      const acc = {};
      for (const e of ev) {
        if (e.dynamic || e.words) {
          body += `<direction placement="${e.dynamic ? 'below' : 'above'}"><direction-type>${e.dynamic ? `<dynamics><${e.dynamic}/></dynamics>` : `<words font-style="italic">${esc(e.words)}</words>`}</direction-type><staff>${staff}</staff></direction>`;
          continue;
        }
        const tail = `<voice>${staff === 1 ? 1 : 5}</voice><type>${TYPE[e.type]}</type>${e.dot ? '<dot/>' : ''}`;
        if (!e.pitches.length) {
          const whole = total === e.len && ev.filter(x => x.len).length === 1;
          body += `<note><rest${whole ? ' measure="yes"' : ''}/><duration>${e.len}</duration>${whole ? `<voice>${staff === 1 ? 1 : 5}</voice>` : tail}<staff>${staff}</staff></note>`;
          continue;
        }
        const nowTied = new Set();
        e.pitches.forEach((p, k) => {
          const id = p.step + p.oct, tid = id + p.alter;
          const stop = ties[staff].has(tid);
          if (e.tie) nowTied.add(tid);
          let accidental = '';
          if (p.alter !== (acc[id] ?? ka[p.step]) && !stop) {
            accidental = `<accidental>${{ 1: 'sharp', '-1': 'flat', 0: 'natural', 2: 'double-sharp', '-2': 'flat-flat' }[p.alter]}</accidental>`;
            acc[id] = p.alter;
          }
          let nota = (stop ? '<tied type="stop"/>' : '') + (e.tie ? '<tied type="start"/>' : '');
          if (k === 0) nota += (e.slurOff ? '<slur number="1" type="stop"/>' : '') + (e.slurOn ? `<slur number="1" type="start"/>` : '');
          if (e.fing?.[k]) nota += `<technical><fingering placement="${staff === 1 ? 'above' : 'below'}">${e.fing[k]}</fingering></technical>`;
          if (k === 0 && e.stacc) nota += '<articulations><staccato/></articulations>';
          body += `<note>${k ? '<chord/>' : ''}<pitch><step>${p.step}</step>${p.alter ? `<alter>${p.alter}</alter>` : ''}<octave>${p.oct}</octave></pitch><duration>${e.len}</duration>`
            + (stop ? '<tie type="stop"/>' : '') + (e.tie ? '<tie type="start"/>' : '')
            + `<voice>${staff === 1 ? 1 : 5}</voice><type>${TYPE[e.type]}</type>${e.dot ? '<dot/>' : ''}${accidental}<staff>${staff}</staff>`
            + (k === 0 && e.beam ? e.beam.map((b, n) => `<beam number="${n + 1}">${b}</beam>`).join('') : '')
            + (nota ? `<notations>${nota}</notations>` : '') + '</note>';
        });
        ties[staff] = nowTied;
      }
    }
    if (R[i].end || L[i].end) body += '<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>';
    else if (last) body += '<barline location="right"><bar-style>light-heavy</bar-style></barline>';
    body += '</measure>\n';
  });
  return {
    meta,
    xml: `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0"><work><work-title>${esc(meta.title)}</work-title></work><identification><creator type="composer">${esc(meta.composer)}</creator></identification>
<part-list><score-part id="P1"><part-name print-object="no">Piano</part-name></score-part></part-list>
<part id="P1">
${body}</part></score-partwise>
`,
  };
}
