'use strict';
(() => {
const C = window.CONTENT, CFG = window.SPEEDLEAGUE;
const sb = window.supabase.createClient(CFG.url, CFG.key, { auth: { flowType: 'pkce' } });
const main = document.getElementById('main'), top_ = document.getElementById('top');

let D = null;          // everything loaded from the database
let me = null;         // signed-in user's profile, with id
let season = null;     // season being viewed
let cleanup = [];      // timers and observers for the current page

/* ------------------------------------------------------------ helpers */

// Builds elements. User text always goes in as text, never as HTML.
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'game') el.style.setProperty('--game', color(v));
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter(x => x != null && x !== false));
  return el;
}
const NS = 'http://www.w3.org/2000/svg';
function s(tag, attrs, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
  el.append(...kids);
  return el;
}
const color = g => (C.games[g && g.slug] || {}).color || '#ffb52e';
const pad = (n, w = 2) => String(n).padStart(w, '0');
function fmt(ms, short) {
  const hrs = Math.floor(ms / 36e5), m = Math.floor(ms / 6e4) % 60, sec = Math.floor(ms / 1e3) % 60;
  const base = hrs ? `${hrs}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
  return short ? base : `${base}.${pad(ms % 1000, 3)}`;
}
function parseTime(text) {
  const m = /^(?:(\d{1,2}):)?(\d{1,3}):(\d{2})(?:[.,](\d{1,3}))?$/.exec(text.trim());
  if (!m || +m[3] > 59 || (m[1] && +m[2] > 59)) return null;
  return ((+(m[1] || 0) * 60 + +m[2]) * 60 + +m[3]) * 1000 + +(m[4] || '0').padEnd(3, '0') || null;
}
const localISO = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const day = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const fdate = (iso, year = true) => day(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(year && { year: 'numeric' }) });
const ordinal = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const byId = (list, id) => list.find(x => x.id === id);
const gameOf = r => byId(D.games, r.game_id);
const link = (href, text, cls) => h('a', { href, class: cls }, text);
const ext = (href, text) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);

function player(id, name, avatar) {
  const p = byId(D.profiles, id);
  name = name || (p ? p.display_name : 'Removed player');
  avatar = avatar || (p && p.avatar_url);
  const initial = () => h('i', { 'aria-hidden': 'true' }, name[0].toUpperCase());
  let pic = initial();
  if (avatar && /^https:/.test(avatar)) {
    pic = h('img', { src: avatar, alt: '', width: 28, height: 28, loading: 'lazy', referrerpolicy: 'no-referrer' });
    pic.addEventListener('error', () => pic.replaceWith(initial()));
  }
  return h('a', { class: 'player', href: `#/player/${id}` }, pic, name);
}
const table = (heads, rows) => h('div', { class: 'scroll' }, h('table', null,
  h('thead', null, h('tr', null, heads.map(x => h('th', { class: x.num && 'num', scope: 'col' }, x.t ?? x)))),
  h('tbody', null, rows)));
const td = (cls, ...k) => h('td', { class: cls }, ...k);
const note = (cls, ...k) => h('div', { class: `note ${cls}`, role: cls === 'bad' ? 'alert' : 'status' }, k.map(x => typeof x === 'string' ? h('p', null, x) : x));
const title = (text, lead) => [h('h1', null, text), lead && h('p', { class: 'lead' }, lead)];

// Turns ||text|| into a bar that shows the text once it's clicked.
function spoilers(text) {
  return text.split('||').map((part, i) => {
    if (i % 2 === 0) return part;
    const bar = h('button', { type: 'button', class: 'spoiler', 'aria-label': 'Spoiler warning: final boss. Click to reveal.', onclick: () => {
      const shown = h('span', { tabindex: '-1' }, part);
      bar.replaceWith(shown); shown.focus();
    } }, 'Spoiler: click to reveal');
    return bar;
  });
}

function cover(g) {
  // Symmetric pixel sprite seeded by the game's name, shown until cover art exists.
  let seed = 7;
  for (const ch of g.slug) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  let path = '';
  for (let y = 0; y < 9; y++) for (let x = 0; x < 5; x++) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    if ((seed >>> 16) % 100 < 56) for (const cx of new Set([x, 8 - x])) path += `M${cx} ${y}h1v1h-1z`;
  }
  const img = h('img', { src: g.cover_url || `covers/${g.slug}.jpg`, alt: '', draggable: 'false' });
  img.addEventListener('error', () => img.remove());
  return h('span', { class: 'cover', game: g }, s('svg', { viewBox: '0 0 9 9', 'aria-hidden': 'true', 'shape-rendering': 'crispEdges' }, s('path', { d: path })), h('b', null, g.name), img);
}

/* --------------------------------------------------------------- data */

async function all(name, columns, order) {
  const rows = [];
  for (let from = 0; ; from += 1000) {   // Supabase returns at most 1,000 rows at a time
    let q = sb.from(name).select(columns || '*');
    for (const o of order) q = q.order(o);
    const { data, error } = await q.range(from, from + 999);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}
const RUN_COLS = 'id,player_id,game_id,season_id,time_ms,achieved_on,game_version,breaks,video_url,status,review_note,submitted_at,reviewed_at,first_split:splits->0';

async function load() {
  const [games, seasons, profiles, runs, board, standings, records] = await Promise.all([
    all('games', '*', ['sort_order', 'id']), all('seasons', '*', ['starts_on']), all('profiles', '*', ['display_name', 'id']),
    all('runs', RUN_COLS, ['achieved_on', 'submitted_at', 'id']),
    all('leaderboard', '*', ['season_id', 'game_id', 'position', 'player_id']),
    all('standings', '*', ['season_id', 'position', 'player_id']),
    all('record_progression', '*', ['achieved_on', 'run_id'])
  ]);
  D = { games, seasons, profiles, runs, board, standings, records };
  const today = localISO();
  season = (season && byId(seasons, season.id)) || seasons.find(x => x.starts_on <= today && today <= x.ends_on)
    || seasons.find(x => x.starts_on > today) || seasons[seasons.length - 1] || { id: 0, name: 'No season', starts_on: today, ends_on: today };
  const { data } = await sb.auth.getSession();
  const user = data.session && data.session.user;
  me = user ? (byId(profiles, user.id) || { id: user.id, display_name: 'Unknown', missing: true }) : null;
}
// With all six games played, the lowest score doesn't count. Same tie order as the standings view.
function dropped(id) {
  const mine = D.board.filter(b => inSeason(b) && b.player_id === id).sort((a, b) => b.points - a.points || a.game_id - b.game_id);
  return mine[5] || null;
}
const inSeason = r => r.season_id === season.id;
const approvedRuns = () => D.runs.filter(r => r.status === 'approved' && inSeason(r));
const open = () => { const t = localISO(); return D.seasons.find(x => x.starts_on <= t && t <= x.ends_on); };

async function login() {
  try { sessionStorage.setItem('after-login', location.hash); } catch {}
  const { error } = await sb.auth.signInWithOAuth({ provider: 'discord', options: { redirectTo: location.origin + location.pathname } });
  if (error) alert(`Discord login didn’t start: ${error.message}`);
}
const loginBtn = text => h('button', { type: 'button', onclick: login }, text || 'Log in with Discord');

function friendly(e) {
  const m = e.message || String(e);
  if (/row-level security|permission denied/i.test(m)) return 'You don’t have permission to do that. Your account may still be waiting for approval.';
  if (/fetch/i.test(m)) return 'Couldn’t reach the database. Check your connection and try again.';
  return m;
}
// Runs a database action from a button, then reloads the page's data.
async function act(btn, work, slot) {
  btn.disabled = true;
  try {
    const { error } = await work();
    if (error) throw error;
    await load(); render();
  } catch (e) {
    btn.disabled = false;
    if (slot) slot.replaceChildren(note('bad', friendly(e))); else alert(friendly(e));
  }
}

/* -------------------------------------------------------------- chart */

const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 36000].map(x => x * 1000);

// points: [{date, ms, pb, lines}] in order. extend: carry the last value to today.
function stepChart(points, { label, extend } = {}) {
  const box = h('div', { class: 'chart' });
  if (!points.length) return box;
  const DAY = 864e5, seen = {};
  const total = points.reduce((a, p) => (a[p.date] = (a[p.date] || 0) + 1, a), {});
  const pts = points.map(p => {          // spread same-day runs across that day, in order
    const i = seen[p.date] = (seen[p.date] || 0) + 1;
    return { ...p, x: +day(p.date) + DAY * i / (total[p.date] + 1) };
  });
  const end = extend ? Math.max(pts[pts.length - 1].x, Math.min(Date.now(), +day(season.ends_on) + DAY)) : pts[pts.length - 1].x;
  let x0 = pts[0].x, x1 = end;
  if (x1 - x0 < 6 * DAY) { const c = (x0 + x1) / 2; x0 = c - 3 * DAY; x1 = c + 3 * DAY; }
  const lo = Math.min(...pts.map(p => p.ms)), hi = Math.max(...pts.map(p => p.ms));
  const range = Math.max(hi - lo, lo * 0.04, 2000);
  const step = STEPS.find(v => range / v <= 4) || STEPS[STEPS.length - 1];
  const y0 = Math.max(0, Math.floor((lo - range * .08) / step) * step), y1 = Math.ceil((hi + range * .08) / step) * step;

  function draw() {
    const W = box.clientWidth; if (!W) return;
    const H = 260, L = 64, R = 14, T = 14, B = 30;
    const X = v => L + (v - x0) / (x1 - x0) * (W - L - R), Y = v => T + (y1 - v) / (y1 - y0) * (H - T - B);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'group', 'aria-label': label });
    for (let v = y0; v <= y1; v += step) svg.append(
      s('line', { class: 'grid-l', x1: L, x2: W - R, y1: Y(v), y2: Y(v) }),
      s('text', { x: L - 10, y: Y(v) + 4, 'text-anchor': 'end' }, fmt(v, true)));
    const days = Math.round((x1 - x0) / DAY), n = Math.min(Math.max(2, Math.floor((W - L) / 120)), days);
    for (let i = 0; i <= n; i++) {
      const v = x0 + (x1 - x0) * i / n;
      svg.append(s('text', { x: X(v), y: H - 6, 'text-anchor': i === 0 ? 'start' : i === n ? 'end' : 'middle' }, fdate(localISO(new Date(v)), false)));
    }
    let d = `M${X(pts[0].x)} ${Y(pts[0].ms)}`;
    for (const p of pts.slice(1)) d += `H${X(p.x)}V${Y(p.ms)}`;
    if (end > pts[pts.length - 1].x) d += `H${X(end)}`;
    const cross = s('line', { class: 'cross', y1: T, y2: H - B, visibility: 'hidden' });
    svg.append(cross, s('path', { class: `step ${extend ? 'main' : ''}`, d }));
    const tip = h('div', { class: 'tip', hidden: true });
    const show = p => {
      tip.replaceChildren(h('strong', null, fmt(p.ms)), ...p.lines.map(t => h('div', null, t)));
      tip.hidden = false;
      const cx = X(p.x), w = tip.offsetWidth;
      tip.style.left = Math.max(0, Math.min(W - w, cx + 14 + w > W ? cx - w - 14 : cx + 14)) + 'px';
      tip.style.top = Math.max(0, Y(p.ms) - tip.offsetHeight - 10) + 'px';
      cross.setAttribute('x1', cx); cross.setAttribute('x2', cx); cross.setAttribute('visibility', 'visible');
    };
    const hide = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); };
    for (const p of pts) {
      const c = s('circle', { cx: X(p.x), cy: Y(p.ms), r: p.pb ? 6 : 5, class: p.pb ? 'pb' : '', tabindex: 0, role: 'img', 'aria-label': [fmt(p.ms), ...p.lines].join(', ') });
      c.addEventListener('focus', () => show(p)); c.addEventListener('blur', hide);
      svg.append(c);
    }
    svg.addEventListener('pointermove', e => {
      const px = e.clientX - svg.getBoundingClientRect().left;
      show(pts.reduce((a, b) => Math.abs(X(b.x) - px) < Math.abs(X(a.x) - px) ? b : a));
    });
    svg.addEventListener('pointerleave', hide);
    box.replaceChildren(svg, tip);
  }
  let last = 0;
  const ro = new ResizeObserver(() => { if (box.clientWidth !== last) { last = box.clientWidth; draw(); } });
  ro.observe(box); cleanup.push(() => ro.disconnect());
  return box;
}
const pbKey = () => h('div', { class: 'key' }, h('span', null, h('i', { class: 'pb' }), 'New personal best'), h('span', null, h('i'), 'Other approved run'));

/* ------------------------------------------------------------- splits */

function lssTime(text) {              // "00:12:34.5670000" or "1.02:03:04.5"
  const m = /^(?:(\d+)\.)?(\d+):(\d{2}):(\d{2})(?:\.(\d+))?$/.exec((text || '').trim());
  return m ? ((+(m[1] || 0) * 24 + +m[2]) * 3600 + +m[3] * 60 + +m[4]) * 1000 + Math.round(+('0.' + (m[5] || 0)) * 1000) : null;
}
function readLss(xml, timing) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror') || !doc.querySelector('Run > Segments')) throw new Error('That doesn’t look like a LiveSplit .lss file.');
  const want = timing === 'real_time' ? 'RealTime' : 'GameTime';
  const splits = [...doc.querySelectorAll('Run > Segments > Segment')].map(seg => {
    const pb = [...seg.querySelectorAll('SplitTimes > SplitTime')].find(x => x.getAttribute('name') === 'Personal Best');
    const node = pb && pb.querySelector(want);
    const nm = seg.querySelector('Name');
    return { name: ((nm && nm.textContent.trim()) || 'Split').slice(0, 80), ms: node ? lssTime(node.textContent) : null };
  }).slice(0, 200);
  if (!splits.length || splits[splits.length - 1].ms == null) throw new Error(want === 'GameTime'
    ? 'This file has no finished run in Game Time. In LiveSplit, choose Compare Against > Game Time before the run, then Save Splits when you finish.'
    : 'This file has no finished run in Real Time. In LiveSplit, choose Compare Against > Real Time before the run, then Save Splits when you finish.');
  return splits;
}
// Which league game a split file belongs to, or undefined if its name isn't one of ours.
function lssGame(xml) {
  const el = new DOMParser().parseFromString(xml, 'application/xml').querySelector('Run > GameName');
  const plain = t => t.toLowerCase().replace(/^mike tyson.s /, '').replace(/[^a-z0-9]/g, '');
  return el && D.games.find(g => plain(g.name) === plain(el.textContent));
}
// Hidden until asked for. runs: [{id, name}]; the first is the reference order.
function splitCompare(runs) {
  const usable = runs.filter(r => (byId(D.runs, r.id) || {}).first_split);
  if (!usable.length) return h('p', { class: 'muted small' }, 'No splits yet. They appear when a run is submitted with a LiveSplit file.');
  const slot = h('div'), btn = h('button', { type: 'button', class: 'quiet', 'aria-expanded': 'false' }, 'Show split comparison');
  btn.addEventListener('click', async () => {
    if (btn.getAttribute('aria-expanded') === 'true') { slot.replaceChildren(); btn.setAttribute('aria-expanded', 'false'); btn.textContent = 'Show split comparison'; return; }
    btn.disabled = true;
    const { data, error } = await sb.from('runs').select('id,splits').in('id', usable.map(r => r.id));
    btn.disabled = false;
    if (error) { slot.replaceChildren(note('bad', friendly(error))); return; }
    const cols = usable.map(r => ({ ...r, splits: (byId(data, r.id) || {}).splits || [] })).filter(r => r.splits.length);
    if (!cols.length) return;
    const names = [...new Set(cols.flatMap(c => c.splits.map(x => x.name)))];
    slot.replaceChildren(h('p', { class: 'small muted' }, 'Total time at the end of each split. The fastest is highlighted.'),
      table(['Split', ...cols.map(c => ({ t: c.name, num: true }))], names.map(n => {
        const v = cols.map(c => (c.splits.find(x => x.name === n) || {}).ms ?? null), min = Math.min(...v.filter(x => x != null));
        return h('tr', null, td('', n), v.map(x => td(`num ${x === min && cols.length > 1 ? 'best' : ''}`, x == null ? '–' : fmt(x))));
      })));
    btn.setAttribute('aria-expanded', 'true'); btn.textContent = 'Hide split comparison';
  });
  return h('div', { class: 'stack' }, h('div', null, btn), slot);
}

/* -------------------------------------------------------------- pages */

function carousel() {
  const games = D.games, n = games.length;
  if (!n) return null;
  let cur = 0, timer = null, paused = matchMedia('(prefers-reduced-motion: reduce)').matches, held = false, startX = null, dragged = false;
  const slides = games.map((g, i) => h('a', { class: 'slide', game: g, href: `#/game/${g.slug}`, draggable: 'false', 'aria-label': g.name,
    onclick: e => { if (dragged) { e.preventDefault(); return; } if (i !== cur) { e.preventDefault(); go(i); } } }, cover(g)));
  const name = h('span');
  const toggle = h('button', { type: 'button', class: 'quiet', onclick: () => { paused = !paused; sync(); } });
  const box = h('div', { class: 'carousel', role: 'group', 'aria-label': 'League games' }, slides);
  function go(i) {
    cur = (i + n) % n;
    slides.forEach((el, k) => {
      let o = (k - cur + n) % n; if (o > n / 2) o -= n;
      const a = Math.abs(o);
      el.style.transform = `translateX(${Math.sign(o) * (a ? 58 + a * 32 : 0)}%) scale(${1 - a * .19})`;
      el.style.zIndex = 9 - a;
      el.style.setProperty('--dim', 1 - a * .3);
      el.classList.toggle('on', !o); el.classList.toggle('off', a > 2);
      el.tabIndex = o ? -1 : 0; el.setAttribute('aria-hidden', o ? 'true' : 'false');
    });
    name.textContent = games[cur].name;
    sync();
  }
  function sync() {
    clearInterval(timer);
    toggle.textContent = paused ? 'Play' : 'Pause';
    if (!paused && !held) timer = setInterval(() => go(cur + 1), 3000);
  }
  const wrap = h('div', null, box, h('div', { class: 'ctl' },
    h('button', { type: 'button', class: 'quiet', 'aria-label': 'Previous game', onclick: () => go(cur - 1) }, '←'), name,
    h('button', { type: 'button', class: 'quiet', 'aria-label': 'Next game', onclick: () => go(cur + 1) }, '→'), toggle));
  for (const [ev, v] of [['pointerenter', true], ['pointerleave', false], ['focusin', true], ['focusout', false]]) wrap.addEventListener(ev, () => { held = v; sync(); });
  box.addEventListener('keydown', e => { if (e.key === 'ArrowLeft') go(cur - 1); if (e.key === 'ArrowRight') go(cur + 1); });
  box.addEventListener('pointerdown', e => { startX = e.clientX; dragged = false; });
  const up = e => { if (startX == null) return; const dx = e.clientX - startX; startX = null; if (Math.abs(dx) > 40) { dragged = true; go(cur + (dx < 0 ? 1 : -1)); } };
  addEventListener('pointerup', up);
  cleanup.push(() => { clearInterval(timer); removeEventListener('pointerup', up); });
  go(0);
  return wrap;
}

function standingsTable(limit) {
  const rows = D.standings.filter(inSeason).slice(0, limit);
  if (!rows.length) return h('p', { class: 'muted' }, 'No approved runs yet. The first one takes the lead.');
  return table(['Rank', 'Player', { t: 'Games', num: true }, { t: 'Points', num: true }], rows.map(r =>
    h('tr', { class: r.position === 1 && 'first' }, td('rank', ordinal(r.position).toUpperCase()), td('', player(r.player_id, r.display_name, r.avatar_url)), td('num', r.games_played), td('num pts', r.points))));
}
function seasonLine() {
  const t = localISO(), left = Math.round((day(season.ends_on) - day(t)) / 864e5);
  if (t < season.starts_on) return `${season.name} opens ${fdate(season.starts_on)}.`;
  if (left < 0) return `${season.name} ended ${fdate(season.ends_on)}.`;
  return `${season.name} runs through ${fdate(season.ends_on)}. ${left ? plural(left, 'day') + ' left.' : 'Last day!'}`;
}

const pages = {
  home() {
    const recent = D.records.filter(inSeason).slice(-5).reverse();
    return [
      h('div', { class: 'hero' }, h('h1', null, 'Welcome To SpeedLeague!'), h('p', null, C.intro)),
      carousel(),
      h('div', { class: 'two' },
        h('section', null, h('h2', null, 'Standings'), h('p', { class: 'muted' }, seasonLine()), standingsTable(5), h('p', null, h('br'), link('#/standings', 'See full standings'))),
        h('section', null, h('h2', null, 'Latest records'), recent.length
          ? table(['Game', 'Player', { t: 'Time', num: true }], recent.map(r => h('tr', null, td('', link(`#/game/${gameOf(r).slug}`, gameOf(r).name)), td('', player(r.player_id, r.display_name)), td('num', fmt(r.time_ms)))))
          : h('p', { class: 'muted' }, 'Every record is up for grabs. ', link('#/instructions', 'Get set up'), ' and set the first one.')))
    ];
  },

  standings() {
    const st = D.standings.filter(inSeason), pick = D.seasons.length > 1 && h('label', null, 'Season',
      h('select', { onchange: e => { season = byId(D.seasons, +e.target.value); render(); } }, D.seasons.map(x => h('option', { value: x.id, selected: x.id === season.id }, x.name))));
    const pts = (p, g) => D.board.find(b => inSeason(b) && b.player_id === p && b.game_id === g);
    return [title('Standings', seasonLine()), pick, h('br'), standingsTable(),
      st.length > 0 && [h('h2', null, 'Points by game'), table(['Player', ...D.games.map(g => ({ t: g.name, num: true }))], st.map(r =>
        h('tr', null, td('', player(r.player_id, r.display_name, r.avatar_url)), D.games.map(g => { const b = pts(r.player_id, g.id), out = b && b === dropped(r.player_id); return td(`num ${out ? 'dropped' : ''}`, !b ? '–' : out ? `(${b.points})` : b.points); })))),
        st.some(r => dropped(r.player_id)) && h('p', { class: 'small muted' }, h('br'), 'A score in parentheses is a player’s lowest and doesn’t count toward their total.')],
      h('h2', null, 'How points work'),
      h('p', null, 'Your best approved run in each game earns points. The top ten score 15, 12, 10, 8, 6, 5, 4, 3, 2 and 1. Tied players both get the higher points.'),
      h('p', null, 'Your season total adds up your best five games, so if you play all six, your lowest score is left out. You still keep your place on that game’s leaderboard, and nobody else’s points change.'),
      h('p', null, 'If two players tie on points for the season, the higher sixth score wins. If those match too, the player with more 1st places wins.'),
      h('p', null, 'There will be a cash prize at the end of the season.')];
  },

  games() {
    return [title('Games', 'One category per game. Pick one to see its leaderboard and record.'), h('br'),
      h('div', { class: 'grid' }, D.games.map(g => h('a', { class: 'gcard', game: g, href: `#/game/${g.slug}` }, cover(g), h('strong', null, g.name), h('span', { class: 'muted small' }, g.category))))];
  },

  game(slug) {
    const g = D.games.find(x => x.slug === slug);
    if (!g) return pages.missing();
    const board = D.board.filter(b => inSeason(b) && b.game_id === g.id), recs = D.records.filter(r => inSeason(r) && r.game_id === g.id), info = C.games[slug] || {};
    return h('div', { game: g },
      h('div', { class: 'ghead' }, cover(g), h('div', null, h('h1', null, g.name),
        h('dl', { class: 'facts' }, [['Category', g.category], ['Timing', C.timing[g.timing]], ['Record', board[0] ? fmt(board[0].time_ms) : 'Not set yet']].map(([a, b]) => h('div', null, h('dt', null, a), h('dd', null, b)))),
        h('p', null, h('br'), link(`#/submit/${slug}`, 'Submit a run', 'btn')))),
      h('h2', null, 'Leaderboard'),
      board.length ? table(['Rank', 'Player', { t: 'Time', num: true }, 'Date', 'Video', { t: 'Points', num: true }], board.map(b =>
        h('tr', { class: b.position === 1 && 'first' }, td('rank', ordinal(b.position).toUpperCase()), td('', player(b.player_id, b.display_name, b.avatar_url)), td('num', fmt(b.time_ms)), td('', fdate(b.achieved_on)),
          td('', b.video_url ? ext(b.video_url, 'Watch') : '–'), td('num pts', b.points)))) : h('p', { class: 'muted' }, 'Nobody has an approved run yet.'),
      h('h2', null, 'Record progression'),
      recs.length ? stepChart(recs.map(r => ({ date: r.achieved_on, ms: r.time_ms, pb: true, lines: [r.display_name, fdate(r.achieved_on)] })), { label: `${g.name} record over time`, extend: true })
        : h('p', { class: 'muted' }, 'The graph starts with the first approved run.'),
      board.length > 0 && [h('h2', null, 'Splits'), splitCompare(board.slice(0, 8).map(b => ({ id: b.run_id, name: b.display_name })))],
      info.rules && [h('h2', null, 'Rules'), h('ul', null, info.rules.map(r => h('li', null, spoilers(r)))), h('p', null, link('#/instructions', 'Full rules and setup'))]);
  },

  players() {
    const list = D.profiles.filter(p => p.approved);
    return [title('Players', 'Open a player to see how their times are improving.'), h('br'),
      list.length ? table(['Player', { t: 'Approved runs', num: true }, { t: 'Points', num: true }], list.map(p => {
        const st = D.standings.find(x => inSeason(x) && x.player_id === p.id);
        return h('tr', null, td('', player(p.id)), td('num', approvedRuns().filter(r => r.player_id === p.id).length), td('num pts', st ? st.points : 0));
      })) : h('p', { class: 'muted' }, 'No approved players yet.')];
  },

  player(id) {
    const p = byId(D.profiles, id);
    if (!p) return pages.missing();
    const mine = approvedRuns().filter(r => r.player_id === id), st = D.standings.find(x => inSeason(x) && x.player_id === id);
    const played = D.games.filter(g => mine.some(r => r.game_id === g.id));
    return [title(p.display_name, st ? `${ordinal(st.position)} place with ${plural(st.points, 'point')} from ${plural(st.games_played, 'game')}.` : 'No approved runs yet.'),
      played.map(g => {
        let best = Infinity;
        const runs = mine.filter(r => r.game_id === g.id).map(r => { const pb = r.time_ms < best; if (pb) best = r.time_ms; return { ...r, pb }; });
        const b = D.board.find(x => inSeason(x) && x.game_id === g.id && x.player_id === id), rec = D.board.find(x => inSeason(x) && x.game_id === g.id && x.position === 1);
        const withSplits = [...(rec && rec.player_id !== id ? [{ id: rec.run_id, name: `${rec.display_name} (record)` }] : []), ...runs.slice(-5).reverse().map(r => ({ id: r.id, name: fdate(r.achieved_on, false) }))];
        return h('section', { game: g }, h('h2', null, link(`#/game/${g.slug}`, g.name)),
          h('p', null, `Best: ${fmt(best)}`, b && `, ${ordinal(b.position)} place, ${plural(b.points, 'point')}${b === dropped(id) ? ' (not counted, lowest of six)' : ''}`),
          stepChart(runs.map(r => ({ date: r.achieved_on, ms: r.time_ms, pb: r.pb, lines: [fdate(r.achieved_on), r.pb ? 'New personal best' : `${fmt(r.time_ms - Math.min(...runs.slice(0, runs.findIndex(x => x.id === r.id)).map(x => x.time_ms)))} off their best`] })), { label: `${p.display_name}’s ${g.name} times` }),
          pbKey(), h('br'),
          h('details', null, h('summary', null, `All ${plural(runs.length, 'run')}`), runTable(runs.slice().reverse())), h('br'), splitCompare(withSplits));
      })];
  },

  instructions() {
    const li = a => a.map(x => h('li', null, x));
    const sec = (id, t, ...k) => h('section', { id }, h('h2', null, t), k);
    const toc = [['start', 'Quick start'], ['livesplit', 'LiveSplit'], ['games', 'Games'], ['rules', 'Rules'], ['obs', 'Recording'], ['submit', 'Submitting'], ['faq', 'FAQ']];
    return [title('Instructions', 'Everything you need for your first run.'),
      h('div', { class: 'toc' }, toc.map(([id, t]) => h('a', { href: '#/instructions', onclick: e => { e.preventDefault(); document.getElementById(id).scrollIntoView(); } }, t))),
      sec('start', 'Quick start', h('ol', null, li(['Log in with Discord at the top of this page. Bret approves new players before they can submit.', 'Pick a game and get it running on your PC.', 'Install LiveSplit and open our split file for that game.', 'Play, split as you go, and save your splits when you finish.', 'Submit your time.']))),
      sec('livesplit', 'Set up LiveSplit',
        h('p', null, 'LiveSplit is the free Windows timer everyone uses.'),
        h('ol', null, h('li', null, 'Download it from ', ext('https://livesplit.org/downloads/', 'livesplit.org'), ', unzip it and run LiveSplit.exe.'),
          h('li', null, 'Download the split file for your game:', h('ul', null, D.games.map(g => h('li', null, h('a', { href: `splits/${g.slug}.lss`, download: `${g.slug}.lss` }, `${g.name} splits`))))),
          li(['Right-click LiveSplit and choose Open Splits > From File. Keep the split names as they are, or comparisons won’t line up.',
            'Right-click > Settings to set your Start/Split key. Turn on Global Hotkeys so it works while the game has focus.',
            'For Celeste, Portal, Ghostrunner and Cuphead: right-click > Edit Splits, then click Activate next to the autosplitter.']),
          h('li', null, h('strong', null, 'For those same four games, right-click > Compare Against > Game Time. '), 'Without this, your loading screens count against you. SMB3 and Punch-Out!! use Real Time.'),
          h('li', null, 'Test it: play through one loading screen and check that the timer stops. If the autosplitter doesn’t split where our file does, split by hand.'))),
      sec('games', 'Get and run each game', D.games.map(g => { const i = C.games[g.slug]; return i && h('div', { class: 'guide', game: g }, h('h3', null, g.name), h('p', null, h('strong', null, 'Category: '), g.category), h('p', null, i.get), h('p', null, i.setup), h('ul', null, i.rules.map(r => h('li', null, spoilers(r))))); })),
      sec('rules', 'League rules', h('h3', null, 'Glitches'), h('ul', null, li(C.glitches)), h('h3', null, 'Pausing a run'), h('ol', null, li(C.pausing)), h('p', null, 'Deaths, retries and bad luck all count. The timer keeps running through them.')),
      sec('obs', 'Record with OBS Studio',
        h('p', null, 'Video is optional but encouraged, especially if you’re going for a record.'),
        h('ol', null, h('li', null, 'Install the free ', ext('https://obsproject.com/', 'OBS Studio'), '.'),
          li(['Under Sources, click + and add Game Capture for your game. If the picture stays black, use Display Capture instead.', 'Add a Window Capture for LiveSplit and drag it to a corner.', 'In Settings > Output, choose a recording folder and the MKV format, which survives a crash. Check that you have free space, because long runs can take several gigabytes.', 'Click Start Recording before your run and Stop Recording after it.', 'Upload the file to YouTube as Unlisted. YouTube asks you to verify your account before it accepts videos over 15 minutes.', 'Paste the link when you submit.']))),
      sec('submit', 'Submit a run',
        h('ol', null, li(['In LiveSplit, right-click > Save Splits right after your run.', 'Open Submit, choose the game and add your .lss file. It fills in the time for you.', 'Add the game version and any breaks, then send it.', 'It appears on the leaderboard once Bret approves it.'])),
        h('p', null, 'LiveSplit files hold your personal best. If this run wasn’t your best, leave the file out and type the time.')),
      sec('faq', 'FAQ',
        h('h3', null, 'Can I submit a run that isn’t my best?'), h('p', null, 'Yes. Every approved run shows on your graph, and only your best one scores.'),
        h('h3', null, 'Do I have to play all six games?'), h('p', null, 'No. Your best five games count toward your season total, so you can skip one without losing out. Playing all six gives you a spare in case one goes badly.'),
        h('h3', null, 'Is there a prize?'), h('p', null, 'Yes, there will be a cash prize at the end of the season.'),
        h('h3', null, 'Where do I find the game version?'), h('p', null, 'It’s usually on the title screen or in the settings menu. For the NES games, write “US” and your emulator’s name and version.'),
        h('h3', null, 'What does the site know about me?'), h('p', null, 'It shows your Discord name and picture. Discord also shares your email with the login system. Other players can’t see it.'))];
  },

  submit(slug) {
    const head = title('Submit a run');
    if (!me) return [head, note('', 'Log in with Discord to submit a run.'), loginBtn()];
    if (!me.approved) return [head, me.missing
      ? note('bad', 'Your login works, but it has no player profile. Ask Bret to check that the database was set up before you logged in.')
      : note('', `You’re logged in as ${me.display_name}. Bret needs to approve your account before you can submit.`, 'You can get set up while you wait.'),
      h('p', null, link('#/instructions', 'Read the instructions', 'btn')), h('p', { class: 'muted small' }, 'Your account ID: ', h('code', null, me.id))];
    const now = open(), mine = D.runs.filter(r => r.player_id === me.id).reverse();
    return [head, now ? runForm(slug, now) : note('', D.seasons.some(x => x.starts_on > localISO()) ? `Submissions open ${fdate(D.seasons.find(x => x.starts_on > localISO()).starts_on)}.` : 'No season is open right now.'),
      h('h2', null, 'Your submissions'), mine.length ? runTable(mine, true) : h('p', { class: 'muted' }, 'Nothing submitted yet.'), renameBox()];
  },

  review() {
    if (!me || !me.is_admin) return pages.missing();
    const newbies = D.profiles.filter(p => !p.approved), queue = D.runs.filter(r => r.status === 'pending');
    const done = D.runs.filter(r => r.status !== 'pending').sort((a, b) => (b.reviewed_at || '').localeCompare(a.reviewed_at || '')).slice(0, 15);
    const setPlayer = (p, ok) => h('button', { type: 'button', class: ok ? '' : 'quiet', onclick: e => (ok || confirm(`Remove ${p.display_name}’s access? Their runs leave the leaderboards until you approve them again.`)) && act(e.target, () => sb.rpc('set_player_approval', { player: p.id, is_ok: ok })) }, ok ? 'Approve' : 'Remove access');
    return [title('Review', 'Only you can see this page.'),
      h('h2', null, `Runs waiting (${queue.length})`), queue.length ? h('div', { class: 'stack' }, queue.map(reviewCard)) : h('p', { class: 'muted' }, 'You’re all caught up.'),
      h('h2', null, `Players waiting (${newbies.length})`), newbies.length ? table(['Player', ''], newbies.map(p => h('tr', null, td('', p.display_name), td('num', setPlayer(p, true))))) : h('p', { class: 'muted' }, 'No one is waiting.'),
      h('h2', null, 'Recently reviewed'), done.length ? table(['Game', 'Player', { t: 'Time', num: true }, 'Status', ''], done.map(r => h('tr', null, td('', gameOf(r).name), td('', player(r.player_id)), td('num', fmt(r.time_ms)), td('', h('span', { class: `tag ${r.status}` }, r.status === 'approved' ? 'Approved' : 'Rejected')),
        td('num', h('button', { type: 'button', class: 'quiet', onclick: e => act(e.target, () => sb.rpc('review_run', { run_id: r.id, new_status: 'pending', note: null })) }, 'Undo'))))) : h('p', { class: 'muted' }, 'Nothing reviewed yet.'),
      h('h2', null, 'Approved players'), table(['Player', ''], D.profiles.filter(p => p.approved).map(p => h('tr', null, td('', player(p.id)), td('num', p.id === me.id ? 'You' : setPlayer(p, false))))),
      h('h2', null, 'Backup'), h('p', null, 'Supabase’s free plan has no automatic backups, so download one now and then. The JSON file holds everything, including splits.'),
      h('div', { class: 'row' }, h('button', { type: 'button', onclick: e => backup(e.target, 'json') }, 'Download full backup'), h('button', { type: 'button', class: 'quiet', onclick: e => backup(e.target, 'csv') }, 'Download runs as CSV'))];
  },

  missing: () => [title('Page not found', 'That page doesn’t exist, or you don’t have access to it.'), h('br'), link('#/', 'Go home', 'btn')]
};

function runTable(runs, own) {
  const label = { pending: 'Waiting for review', approved: 'Approved', rejected: 'Rejected' };
  return table([own && 'Game', { t: 'Time', num: true }, 'Date', 'Version', 'Breaks', 'Video', own && 'Status'].filter(Boolean), runs.map(r => h('tr', null,
    own && td('', gameOf(r).name), td(`num ${r.pb ? 'best' : ''}`, fmt(r.time_ms)), td('', fdate(r.achieved_on)), td('', r.game_version), td('wrap', r.breaks || 'None'), td('', r.video_url ? ext(r.video_url, 'Watch') : '–'),
    own && td('wrap', h('span', { class: `tag ${r.status}` }, label[r.status]), r.review_note && h('div', { class: 'small muted' }, r.review_note),
      r.status === 'pending' && [' ', h('button', { type: 'button', class: 'quiet', onclick: e => confirm('Withdraw this run?') && act(e.target, () => sb.from('runs').delete().eq('id', r.id)) }, 'Withdraw')]))));
}

function runForm(slug, now) {
  let splits = null;
  const out = h('div'), today = localISO(), read = h('span', { class: 'hint', 'aria-live': 'polite' }), timing = h('span', { class: 'hint' }), fileMsg = h('div', { class: 'hint', 'aria-live': 'polite' });
  const game = h('select', { required: true }, h('option', { value: '' }, 'Choose a game'), D.games.map(g => h('option', { value: g.id, selected: g.slug === slug }, `${g.name} (${g.category})`)));
  const time = h('input', { required: true, inputmode: 'text', autocomplete: 'off', placeholder: '1:02:03.450' });
  const date = h('input', { type: 'date', required: true, min: now.starts_on, max: today, value: today });
  const version = h('input', { required: true, maxlength: 60, placeholder: '1.4.0.0' });
  const breaks = h('textarea', { maxlength: 1000, placeholder: 'Stopped after Chapter 3 overnight' });
  const video = h('input', { type: 'url', maxlength: 500, pattern: 'https://.*', placeholder: 'https://youtu.be/…' });
  const file = h('input', { type: 'file', accept: '.lss' });
  const cur = () => byId(D.games, +game.value);
  const showTime = () => { const ms = parseTime(time.value); read.textContent = ms ? `That’s ${[[Math.floor(ms / 36e5), 'hour'], [Math.floor(ms / 6e4) % 60, 'minute']].filter(x => x[0]).map(x => plural(...x)).concat(`${(ms % 6e4) / 1000} seconds`).join(', ')}.` : 'Use hours:minutes:seconds, like 1:02:03.450 or 45:10.'; };
  const say = (text, cls) => fileMsg.replaceChildren(cls ? note(cls, text) : text);
  const showTiming = () => { timing.textContent = cur() ? `Official time: ${C.timing[cur().timing]}` : ''; };
  const readFile = async () => {
    splits = null; say('');
    const picked = file.files[0];
    if (!picked) return;
    say('Reading the file…');
    try {
      if (picked.size > 30e6) throw new Error('That file is over 30 MB.');
      const xml = await picked.text(), found = lssGame(xml);
      if (file.files[0] !== picked) return;
      if (!cur() && found) { game.value = found.id; showTiming(); }
      if (!cur()) { say('Now choose a game above, and the site will read this file.', 'bad'); return; }
      if (found && found.id !== cur().id) throw new Error(`This split file is for ${found.name}, but you chose ${cur().name}.`);
      splits = readLss(xml, cur().timing);
      time.value = fmt(splits[splits.length - 1].ms); showTime();
      say(`Read ${plural(splits.length, 'split')} from ${picked.name} and filled in ${time.value}.`, 'good');
    } catch (e) { say(`${picked.name} wasn’t added. ${e.message}`, 'bad'); file.value = ''; }
  };
  game.addEventListener('change', () => { showTiming(); if (file.files[0]) readFile(); else say(''); });
  if (cur()) timing.textContent = `Official time: ${C.timing[cur().timing]}`;
  time.addEventListener('input', showTime); file.addEventListener('change', readFile); showTime();
  const send = h('button', { type: 'submit' }, 'Submit run');
  const form = h('form', null,
    h('label', null, 'Game', game, timing),
    h('label', null, 'LiveSplit file (optional)', file, h('span', { class: 'hint' }, 'Add it only if this run is your personal best, because that’s the run the file holds.')), fileMsg,
    h('label', null, 'Final time', time, read), h('label', null, 'Date you finished', date), h('label', null, 'Game version', version),
    h('label', null, 'Breaks (leave empty if none)', breaks), h('label', null, 'Video link (optional)', video),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', required: true }), 'I followed the league rules, including the pause and glitch rules.'),
    out, h('div', null, send));
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const ms = parseTime(time.value);
    if (!ms) { out.replaceChildren(note('bad', 'The time isn’t in a format the site can read. Try 1:02:03.450 or 45:10.')); time.focus(); return; }
    if (splits && splits[splits.length - 1].ms !== ms) { out.replaceChildren(note('bad', 'The time doesn’t match your LiveSplit file. Fix the time or remove the file.')); return; }
    send.disabled = true;
    try {
      const { error } = await sb.from('runs').insert({ player_id: me.id, game_id: +game.value, time_ms: ms, achieved_on: date.value, game_version: version.value.trim(), breaks: breaks.value.trim() || null, video_url: video.value.trim() || null, splits });
      if (error) throw error;
      await load(); render(note('good', 'Run submitted. It goes on the leaderboard once Bret approves it.'));
    } catch (err) { send.disabled = false; out.replaceChildren(note('bad', friendly(err))); }
  });
  return form;
}

function renameBox() {
  const input = h('input', { maxlength: 40, required: true, value: me.display_name, 'aria-label': 'Display name' }), slot = h('div'), btn = h('button', { type: 'submit', class: 'quiet' }, 'Save name');
  return [h('h2', null, 'Display name'), h('form', { onsubmit: e => { e.preventDefault(); if (input.value.trim()) act(btn, () => sb.from('profiles').update({ display_name: input.value.trim() }).eq('id', me.id), slot); } }, input, slot, h('div', null, btn))];
}

function reviewCard(r) {
  const g = gameOf(r), rec = D.board.find(b => b.season_id === r.season_id && b.game_id === r.game_id), pb = D.board.find(b => b.season_id === r.season_id && b.game_id === r.game_id && b.player_id === r.player_id);
  const versus = (b, who) => b ? `${r.time_ms < b.time_ms ? fmt(b.time_ms - r.time_ms) + ' faster than' : r.time_ms > b.time_ms ? fmt(r.time_ms - b.time_ms) + ' slower than' : 'Equal to'} ${who}` : null;
  const why = h('input', { maxlength: 300, placeholder: 'Note to the player (optional)', 'aria-label': 'Note to the player' }), slot = h('div');
  const go = status => e => act(e.target, () => sb.rpc('review_run', { run_id: r.id, new_status: status, note: why.value.trim() || null }), slot);
  return h('div', { class: 'panel stack', game: g }, h('div', { class: 'row' }, player(r.player_id), h('strong', null, `${g.name}: ${fmt(r.time_ms)}`)),
    h('dl', { class: 'facts' }, [['Compared', [rec ? versus(rec, 'the record') : 'First run for this game', pb && versus(pb, 'their best')].filter(Boolean).join('; ')], ['Date', fdate(r.achieved_on)], ['Version', r.game_version], ['Breaks', r.breaks || 'None'], ['Video', r.video_url ? ext(r.video_url, 'Watch') : 'None'], ['Splits', r.first_split ? 'Included' : 'None']].map(([a, b]) => h('div', null, h('dt', null, a), h('dd', null, b)))),
    r.first_split && splitCompare([{ id: r.id, name: 'This run' }, ...(rec ? [{ id: rec.run_id, name: 'Record' }] : [])]),
    why, slot, h('div', { class: 'row' }, h('button', { type: 'button', onclick: go('approved') }, 'Approve run'), h('button', { type: 'button', class: 'quiet', onclick: go('rejected') }, 'Reject run')));
}

async function backup(btn, kind) {
  btn.disabled = true;
  try {
    let text;
    if (kind === 'json') text = JSON.stringify({ exported_at: new Date().toISOString(), games: D.games, seasons: D.seasons, profiles: await all('profiles', '*', ['id']), runs: await all('runs', '*', ['id']) }, null, 1);
    else {
      const rows = (await all('runs', RUN_COLS, ['id'])).map(r => [r.id, (byId(D.profiles, r.player_id) || {}).display_name, gameOf(r).name, fmt(r.time_ms), r.time_ms, r.achieved_on, r.status, r.game_version, r.breaks, r.video_url, r.review_note]);
      // A leading apostrophe stops spreadsheets from running player text as a formula.
      const cell = v => `"${String(v ?? '').replace(/^[=+\-@\t]/, "'$&").replace(/"/g, '""')}"`;
      text = '\ufeff' + [['id', 'player', 'game', 'time', 'time_ms', 'date', 'status', 'version', 'breaks', 'video', 'review_note'], ...rows].map(r => r.map(cell).join(',')).join('\r\n');
    }
    const url = URL.createObjectURL(new Blob([text], { type: kind === 'json' ? 'application/json' : 'text/csv' }));
    const a = h('a', { href: url, download: `speedleague-${localISO()}.${kind}` }); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  } catch (e) { alert(friendly(e)); }
  btn.disabled = false;
}

/* ------------------------------------------------------------- router */

function header(page) {
  const waiting = me && me.is_admin && D ? D.runs.filter(r => r.status === 'pending').length + D.profiles.filter(p => !p.approved).length : 0;
  const items = [['', 'Home'], ['standings', 'Standings'], ['games', 'Games'], ['players', 'Players'], ['instructions', 'Instructions'], ['submit', 'Submit']];
  if (me && me.is_admin) items.push(['review', 'Review']);
  const active = { home: '', game: 'games', player: 'players' }[page] ?? page;
  top_.replaceChildren(h('div', { class: 'bar' }, link('#/', 'SpeedLeague', 'logo'),
    h('nav', { 'aria-label': 'Main' }, items.map(([p, t]) => h('a', { href: `#/${p}`, 'aria-current': p === active && 'page' }, t, p === 'review' && waiting > 0 && h('span', { class: 'badge' }, waiting)))),
    h('div', { class: 'who' }, me ? [h('span', { class: 'small muted' }, me.display_name), h('button', { type: 'button', class: 'quiet', onclick: async () => { await sb.auth.signOut(); await load(); render(); } }, 'Log out')] : D && loginBtn('Log in'))));
}
function render(flash) {
  cleanup.forEach(f => f()); cleanup = [];
  const [, page = '', arg] = location.hash.split('/');
  const name = page || 'home';
  let view;
  try { view = (Object.hasOwn(pages, name) ? pages[name] : pages.missing)(decodeURIComponent(arg || '')); }
  catch (e) { console.error(e); view = note('bad', 'Something went wrong on this page. Reload to try again.'); }
  header(name);
  main.replaceChildren(...[flash instanceof Node && flash, view].flat(9).filter(Boolean));
  const t = main.querySelector('h1');
  document.title = name === 'home' || !t ? 'SpeedLeague' : `${t.textContent} | SpeedLeague`;
}
addEventListener('hashchange', () => { if (!D) return; render(); scrollTo(0, 0); main.focus({ preventScroll: true }); });
document.querySelector('.skip').addEventListener('click', e => { e.preventDefault(); main.focus(); });

(async () => {
  const problem = new URLSearchParams(location.search).get('error_description');
  if (problem) history.replaceState(null, '', location.pathname + location.hash);
  try {
    await load();
    let back; try { back = sessionStorage.getItem('after-login'); sessionStorage.removeItem('after-login'); } catch {}
    if (back && me) history.replaceState(null, '', location.pathname + back);
    render(problem && note('bad', `Discord login didn’t finish: ${problem}`));
  } catch (e) {
    console.error(e);
    header('home');
    const unset = ['PGRST205', '42P01'].includes(e.code);
    main.replaceChildren(note('bad', unset ? 'The database isn’t set up yet. Run speedleague_schema.sql in Supabase’s SQL Editor, then reload.' : friendly(e),
      h('p', null, h('button', { type: 'button', onclick: () => location.reload() }, 'Try again'))));
  }
})();
})();
