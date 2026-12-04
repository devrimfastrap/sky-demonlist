const API = 'https://pointercrate.com/api';
const KEY = 'thesky-demonlist-v1';
const $ = id => document.getElementById(id);

// order = your placements; beaten = {id: attempts}
let state = { order: [], beaten: {}, progress: {}, removed: [], edited: false, mainSize: 75, extSize: 150 };
try { Object.assign(state, JSON.parse(localStorage.getItem(KEY)) || {}); } catch {}

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch { $('status').textContent = 'Your browser blocked saving. Use "Save backup".'; }
}

// Same formula as Pointercrate's source code
function score(pos, progress, req) {
  let full = 0;
  if (pos >= 1 && pos <= 3) full = -18.2899079915 * pos + 368.2899079915;
  else if (pos >= 4 && pos <= 20) full = (326.1 * Math.exp(-0.0871 * pos) + 51.09) * 1.037117142;
  else if (pos >= 21 && pos <= 35) full = ((250 - 83.389) * Math.pow(1.0099685, 2 - pos) - 31.152) * 1.0371139743;
  else if (pos >= 36 && pos <= 55) full = 1.0371139743 * (212.61 * Math.pow(1.036, 1 - pos) + 25.071);
  else if (pos >= 56 && pos <= 150) full = 1.039035131 * (185.7 * Math.exp(-0.02715 * pos) + 14.84);
  if (progress === 100) return full;
  if (progress < req) return 0;
  return full * Math.pow(5, (progress - req) / (100 - req)) / 10;
}

const fromApi = d => ({
  id: String(d.id), apiPos: d.position, name: d.name, requirement: d.requirement,
  publisher: d.publisher?.name || '', video: d.video || '', thumb: d.thumbnail || ''
});

// Bring in fresh API data without throwing away your own placements or levels
function merge(demons) {
  const fresh = demons.map(fromApi).sort((a, b) => a.apiPos - b.apiPos);
  const byId = new Map(fresh.map(d => [d.id, d]));
  if (!state.edited) {
    const missing = state.order.filter(d => !byId.has(d.id) && state.beaten[d.id] !== undefined);
    state.order = fresh.concat(missing);
  } else {
    state.order = state.order.map(d => byId.get(d.id) || d);
    const have = new Set(state.order.map(d => d.id));
    for (const d of fresh)
      if (!have.has(d.id) && !state.removed.includes(d.id))
        state.order.splice(d.apiPos - 1, 0, d);
  }
  save(); render();
}

async function getJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

async function fromPointercrate() {
  let mainSize = state.mainSize, extSize = state.extSize;
  try {
    const info = await getJson(API + '/v1/list_information/');
    mainSize = info.list_size; extSize = info.extended_list_size;
  } catch {}
  const demons = [];
  let after = 0;
  for (let page = 0; page < 30; page++) {
    const part = await getJson(`${API}/v2/demons/listed/?limit=100&after=${after}`);
    demons.push(...part);
    if (part.length < 100) break;
    after = part[part.length - 1].position;
  }
  return { demons, mainSize, extSize };
}

// Try the live API first, then the copy that GitHub downloads every hour
async function load() {
  $('status').textContent = 'Updating the list…';
  let data, source = 'live from Pointercrate';
  try {
    data = await fromPointercrate();
  } catch {
    try {
      data = await getJson('demons.json?t=' + Date.now());
      source = 'GitHub copy from ' + new Date(data.updated).toLocaleString();
    } catch {
      $('status').textContent = 'Could not load the list. ' +
        (state.order.length ? 'Showing your saved list.' : 'Try "Paste it by hand" below.');
      if (!state.order.length) $('manual').open = true;
      render();
      return;
    }
  }
  const known = new Set(state.order.map(d => d.id));
  const added = known.size ? data.demons.filter(d => !known.has(String(d.id)) && !state.removed.includes(String(d.id))) : [];
  state.mainSize = data.mainSize; state.extSize = data.extSize;
  rankFor = null; // refresh the ranking too
  merge(data.demons);
  $('status').textContent = `${data.demons.length} demons, ${source}.` +
    (added.length ? ' New: ' + added.map(d => `${d.name} (#${d.position})`).join(', ') : '');
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function button(text, onClick, cls) {
  const b = el('button', cls, text);
  b.onclick = onClick;
  return b;
}

function move(from, toPos) {
  const to = Math.max(0, Math.min(state.order.length - 1, toPos - 1));
  if (to === from) return;
  const [d] = state.order.splice(from, 1);
  state.order.splice(to, 0, d);
  state.edited = true;
  save(); render();
}

let pending = null;
function askAttempts(d) {
  pending = d;
  $('dlgtitle').textContent = `You beat ${d.name}!`;
  $('attempts').value = state.beaten[d.id] ?? '';
  $('dlg').showModal();
}
$('attform').onsubmit = () => {
  state.beaten[pending.id] = Number($('attempts').value);
  save(); render();
};
$('cancel').onclick = () => $('dlg').close();

// ---- Where TheSky would be on the Pointercrate players ranking ----
const rankBox = document.createElement('div');
$('stats').after(rankBox);
let rankFor = null, rankTimer;

async function rankingFrom(index, limit) {
  // The ranking is sorted by score, and "after" skips that many players
  return getJson(`${API}/v1/players/ranking/?limit=${limit}&after=${index - 1}`);
}

async function findRank(points) {
  // Binary search for the first player who does not have more points than you
  let low = 1, high = 1000000;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    const [player] = await rankingFrom(mid, 1);
    if (player && player.score > points + 0.005) low = mid + 1;
    else high = mid;
  }
  const start = Math.max(1, low - 5);
  const near = (await rankingFrom(start, 100)).filter(p => p.name.toLowerCase() !== 'thesky');
  return {
    rank: low,
    ahead: near.filter(p => p.score > points + 0.005).pop(),
    behind: near.find(p => p.score < points - 0.005)
  };
}

function updateRank(points) {
  const key = points.toFixed(2);
  if (key === rankFor) return;
  rankFor = key;
  clearTimeout(rankTimer);
  if (points <= 0) { rankBox.textContent = 'Unranked: beat a level to get a rank'; return; }
  rankBox.textContent = 'Finding your rank…';
  rankTimer = setTimeout(async () => {
    try {
      const { rank, ahead, behind } = await findRank(points);
      if (key !== rankFor) return; // points changed while we were searching
      const lines = [`Rank #${rank} with ${key} official points`];
      if (ahead) lines.push(`▲ Next: #${ahead.rank} ${ahead.name}, ${ahead.score.toFixed(2)} pts (you need ${(ahead.score - points).toFixed(2)} more)`);
      else lines.push('▲ Nobody is ahead of you');
      if (behind) lines.push(`▼ Behind: #${behind.rank + 1} ${behind.name}, ${behind.score.toFixed(2)} pts (you lead by ${(points - behind.score).toFixed(2)})`);
      rankBox.textContent = lines.join('\n');
      rankBox.style.whiteSpace = 'pre-line';
    } catch {
      if (key !== rankFor) return;
      rankFor = null; // try again next time
      rankBox.textContent = 'Could not load the players ranking from Pointercrate';
    }
  }, 600);
}

// ---- Your progress on levels you have not beaten yet ----
// Pointercrate only gives points for partial progress on the main list
function progressPoints(pos, pct, req) {
  return pos <= state.mainSize && pct >= req && pct < 100 ? score(pos, pct, req) : 0;
}
let logging = null;
function progText(d) {
  const pos = state.order.indexOf(d) + 1;
  const pct = Math.round(Number($('progpct').value));
  if (!(pct >= 1 && pct <= 99)) return 'Type a percentage from 1 to 99. For 100% use "Mark beaten".';
  if (pct < d.requirement) return `Not list worthy yet: you need ${d.requirement}%.`;
  const pts = progressPoints(pos, pct, d.requirement);
  return pts ? `✅ List worthy! You get ${pts.toFixed(2)} points.`
              : '✅ List worthy, but no points: only 100% counts this far down the list.';
}
function openProgress(d) {
  logging = d;
  const p = state.progress[d.id];
  $('progtitle').textContent = `${d.name} (needs ${d.requirement}%)`;
  $('progpct').value = p ? p.pct : '';
  $('progatt').value = p ? p.att : '';
  $('progdel').hidden = !p;
  $('progtext').textContent = progText(d);
  $('prog').showModal();
}
$('progpct').oninput = () => $('progtext').textContent = progText(logging);
$('progclose').onclick = () => $('prog').close();
$('progdel').onclick = () => { delete state.progress[logging.id]; save(); render(); $('prog').close(); };
$('progsave').onclick = () => {
  const pct = Math.round(Number($('progpct').value)), att = Math.round(Number($('progatt').value));
  if (!(pct >= 1 && pct <= 99) || !(att >= 1)) { $('progtext').textContent = 'Type a percentage (1-99) and your attempts.'; return; }
  state.progress[logging.id] = { pct, att };
  save(); render(); $('prog').close();
};

function render() {
  let total = 0, official = 0, count = 0, attempts = 0, fromProgress = 0, inProgress = 0;
  state.order.forEach((d, i) => {
    const p = state.progress[d.id];
    if (state.beaten[d.id] === undefined && p) {
      inProgress++;
      const pts = progressPoints(i + 1, p.pct, d.requirement);
      total += pts; fromProgress += pts;
      if (d.apiPos) official += progressPoints(d.apiPos, p.pct, d.requirement);
    }
    if (state.beaten[d.id] === undefined) return;
    total += score(i + 1, 100, d.requirement);
    attempts += state.beaten[d.id];
    // Ranking uses real Pointercrate placements, not your own
    if (d.apiPos) official += score(d.apiPos, 100, d.requirement);
    count++;
  });
  updateRank(official);
  $('points').textContent = total.toFixed(2) + ' points';
  const extra = fromProgress ? ` · ${fromProgress.toFixed(2)} pts from progress` : '';
  $('stats').textContent = `${count} level${count === 1 ? '' : 's'} beaten · ${attempts.toLocaleString('en-US')} total attempts` + (inProgress ? ` · ${inProgress} in progress` : '') + extra;

  const q = $('search').value.trim().toLowerCase();
  const filter = $('filter').value;
  const list = $('list');
  list.textContent = '';
  let section = '';

  state.order.forEach((d, i) => {
    const pos = i + 1;
    const done = state.beaten[d.id] !== undefined;
    if (q && !(d.name + ' ' + d.publisher).toLowerCase().includes(q)) return;
    if ((filter === 'beaten' && !done) || (filter === 'open' && done)) return;

    const sec = pos <= state.mainSize ? 'Main List' : pos <= state.extSize ? 'Extended List' : 'Legacy List';
    if (sec !== section) { section = sec; list.append(el('h2', 'section', sec)); }

    const card = el('div', 'demon' + (done ? ' beaten' : ''));
    card.append(el('div', 'pos', '#' + pos));
    if (/^https:\/\//.test(d.thumb)) {
      const img = el('img', 'thumb');
      img.src = d.thumb; img.alt = ''; img.loading = 'lazy';
      card.append(img);
    }

    const info = el('div', 'info');
    info.append(el('div', 'name', d.name));
    if (d.publisher) info.append(el('div', 'sub', 'by ' + d.publisher));

    let pts = `100%: ${score(pos, 100, d.requirement).toFixed(2)} pts`;
    // Pointercrate only gives points for partial progress on the main list
    if (pos <= state.mainSize && d.requirement < 100)
      pts += ` · List ${d.requirement}%: ${score(pos, d.requirement, d.requirement).toFixed(2)} pts`;
    else if (pos <= state.extSize)
      pts += ' · points for 100% only';
    else pts = 'Legacy: no points';
    info.append(el('div', 'sub', pts));
    if (done) info.append(el('div', 'sub', `✅ Beaten in ${state.beaten[d.id].toLocaleString('en-US')} attempts`));
    const prog = state.progress[d.id];
    if (!done && prog) {
      const pp = progressPoints(pos, prog.pct, d.requirement);
      const line = el('div', 'sub progress',
        `📈 Best: ${prog.pct}% in ${prog.att.toLocaleString('en-US')} attempt${prog.att === 1 ? '' : 's'} · ` +
        (prog.pct < d.requirement ? `not list worthy yet (needs ${d.requirement}%)`
          : pp ? `list worthy: +${pp.toFixed(2)} pts` : 'list worthy, no points at this spot'));
      info.append(line);
    }
    card.append(info);

    const act = el('div', 'actions');
    act.append(button(done ? '✓ Beaten' : 'Mark beaten', () => {
      if (!done) return askAttempts(d);
      if (confirm(`Remove the green mark from ${d.name}?`)) { delete state.beaten[d.id]; save(); render(); }
    }, 'mark' + (done ? ' on' : '')));
    if (done) act.append(button('Edit attempts', () => askAttempts(d)));
    act.append(button('▲', () => move(i, pos - 1)), button('▼', () => move(i, pos + 1)));
    act.append(button('Move to…', () => {
      const n = parseInt(prompt(`New placement for ${d.name}:`, pos), 10);
      if (n > 0) move(i, n);
    }));
    if (/^https:\/\//.test(d.video)) {
      const a = el('a', 'btn', 'Video');
      a.href = d.video; a.target = '_blank'; a.rel = 'noopener';
      act.append(a);
    }
    if (!done) act.append(button(state.progress[d.id] ? 'Edit progress' : 'Log progress', () => openProgress(d)));
    act.append(button('Remove', () => {
      if (!confirm(`Remove ${d.name} from your list?`)) return;
      state.order.splice(i, 1);
      delete state.beaten[d.id]; delete state.progress[d.id];
      state.removed.push(d.id);
      state.edited = true;
      save(); render();
    }, 'del'));
    card.append(act);
    list.append(card);
  });
  if (!list.children.length) list.append(el('p', 'sub', 'No levels to show.'));
}

$('add').onsubmit = e => {
  e.preventDefault();
  const f = new FormData(e.target);
  const d = {
    id: 'custom-' + Date.now(), name: f.get('name').trim(), publisher: f.get('publisher').trim(),
    requirement: Number(f.get('requirement')), video: '', thumb: ''
  };
  const at = Math.min(state.order.length, Number(f.get('position')) - 1);
  state.order.splice(at, 0, d);
  state.edited = true;
  save(); render();
  $('status').textContent = `Added ${d.name} at #${at + 1}.`;
  e.target.reset();
};

$('search').oninput = render;
$('filter').onchange = render;
$('reload').onclick = load;
$('reset').onclick = () => {
  if (!confirm('Go back to Pointercrate placements? Levels you added are deleted. Beaten marks on Pointercrate levels stay.')) return;
  state.order = []; state.removed = []; state.edited = false;
  for (const id in state.beaten) if (id.startsWith('custom-')) delete state.beaten[id];
  save(); render(); load();
};

$('import').onclick = () => {
  try {
    const data = JSON.parse($('paste').value);
    if (!Array.isArray(data) || !data.every(d => d.id && d.position && d.name)) throw 0;
    // Add this page to the pages already imported
    const all = new Map(state.order.filter(d => d.apiPos).map(d =>
      [d.id, { id: d.id, position: d.apiPos, name: d.name, requirement: d.requirement,
               publisher: { name: d.publisher }, video: d.video, thumbnail: d.thumb }]));
    data.forEach(d => all.set(String(d.id), d));
    merge([...all.values()]);
    $('paste').value = '';
    $('status').textContent = `Imported ${data.length} demons.`;
  } catch {
    $('status').textContent = 'That text is not a demon list. Copy the whole page and try again.';
  }
};

$('export').onclick = () => {
  const a = el('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(state)], { type: 'application/json' }));
  a.download = 'thesky-demonlist-backup.json';
  a.click();
  URL.revokeObjectURL(a.href);
};
$('restore').onclick = () => $('file').click();
$('file').onchange = async e => {
  try {
    const data = JSON.parse(await e.target.files[0].text());
    if (!Array.isArray(data.order) || !data.beaten) throw 0;
    Object.assign(state, data);
    save(); render();
    $('status').textContent = 'Backup loaded.';
  } catch { $('status').textContent = 'That is not a backup file.'; }
  e.target.value = '';
};

render();
load();
setInterval(load, 30 * 60 * 1000); // check for new demons every 30 minutes
