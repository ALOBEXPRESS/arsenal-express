'use strict';
/* =====================================================================
   PAINEL DE CRIADORES — organizador de criadores TikTok / Instagram
   Armazenamento privado por conta.
   ===================================================================== */

/* ---------------- Utilitários ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
/** debounce com flush() (executa já, só se houver chamada pendente) e cancel() */
const debounce = (fn, ms) => {
  let t = null; let args = [];
  const d = (...a) => { args = a; clearTimeout(t); t = setTimeout(() => { t = null; fn(...args); }, ms); };
  d.flush = () => { if (t) { clearTimeout(t); t = null; fn(...args); } };
  d.cancel = () => { clearTimeout(t); t = null; };
  return d;
};
const DAY = 86400000;

/* Validação de dados vindos de fora (backup importado, links colados) */
const str = (v, max = 2000) => (v == null ? '' : String(v)).slice(0, max);
function httpUrl(u) { try { const x = new URL(String(u)); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : ''; } catch { return ''; } }
const safeHref = (u) => httpUrl(u) || '#';
const isoDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '');
const numOrNull = (v) => { if (v == null || v === '') return null; const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : null; };

function todayISO() { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); }
function fmtDate(iso) { if (!isoDate(String(iso || '').slice(0, 10))) return ''; const [y, m, d] = String(iso).slice(0, 10).split('-'); return `${d}/${m}/${y}`; }
function fmtDateTime(ts) { return new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
const compactFmt = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });
const fmtCount = (n) => (n == null || n === '' || isNaN(n) ? '—' : compactFmt.format(n));
function fmtBytes(b) {
  if (!b) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(u.length - 1, Math.floor(Math.log(b) / Math.log(1024)));
  return (b / Math.pow(1024, i)).toLocaleString('pt-BR', { maximumFractionDigits: i > 1 ? 1 : 0 }) + ' ' + u[i];
}
function fmtDuration(s) { if (!s || !isFinite(s)) return ''; s = Math.round(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }

/** "12,5 mil" → 12500 · "1,2 mi" → 1200000 · "12k" → 12000 · "12.500" → 12500 */
function parseCount(str) {
  if (str == null) return null;
  const s = String(str).trim().toLowerCase().replace(/\s+/g, '');
  if (!s) return null;
  const m = s.match(/^([\d.,]+)(k|mil|mi|mm|m|milhao|milhoes|milhão|milhões|bi|b)?$/);
  if (!m) return null;
  let num = m[1];
  const suf = m[2];
  let mult = 1;
  if (suf) {
    if (suf === 'k' || suf === 'mil') mult = 1e3;
    else if (suf === 'b' || suf === 'bi') mult = 1e9;
    else mult = 1e6;
    num = num.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  } else if (/^\d{1,3}([.,]\d{3})+$/.test(num)) {
    num = num.replace(/[.,]/g, '');
  } else {
    num = num.replace(',', '.');
  }
  const v = parseFloat(num);
  return isNaN(v) ? null : Math.round(v * mult);
}

function uniqTags(arr) {
  const seen = new Set(); const out = [];
  for (const t of arr || []) {
    const v = String(t).trim().replace(/\s+/g, ' ');
    const k = norm(v);
    if (v && !seen.has(k)) { seen.add(k); out.push(v); }
  }
  return out;
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.append(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { /* sem suporte */ }
    ta.remove(); return ok;
  }
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
const safeName = (s) => String(s || 'arquivo').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').slice(0, 60);

/* ---------------- Ícones (traço fino) ---------------- */
const ICONS = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
  kanban: '<rect x="3.5" y="3.5" width="17" height="17" rx="2"/><path d="M8.5 7.5v8M12 7.5v4.5M15.5 7.5v10"/>',
  film: '<rect x="3.5" y="3.5" width="17" height="17" rx="2"/><path d="M8 3.5v17M16 3.5v17M3.5 8h4.5M3.5 12h17M3.5 16h4.5M16 8h4.5M16 16h4.5"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M21 20c0-2.6-1.7-4.9-4-5.7"/>',
  star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.8L12 16.9l-5.25 2.7 1-5.8L3.5 9.7l5.9-.9z"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
  download: '<path d="M12 4v12M7 11l5 5 5-5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1"/><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  chevL: '<path d="m15 6-6 6 6 6"/>',
  chevR: '<path d="m9 6 6 6-6 6"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
  image: '<rect x="3.5" y="3.5" width="17" height="17" rx="2"/><circle cx="9" cy="9" r="1.8"/><path d="m20.5 15-5-5L5 20.5"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  alert: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 2 18a2 2 0 0 0 1.7 3h16.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/>',
  history: '<path d="M3.5 12a8.5 8.5 0 1 0 2.5-6L3.5 8.5"/><path d="M3.5 4v4.5H8M12 8v4l3 2"/>',
  paperclip: '<path d="m20 11.5-8.2 8.2a5 5 0 0 1-7.1-7.1l8.6-8.6a3.4 3.4 0 0 1 4.8 4.8l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9"/>',
  database: '<ellipse cx="12" cy="5.5" rx="7.5" ry="2.5"/><path d="M4.5 5.5v13c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5v-13M4.5 12c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5"/>',
  tiktok: '<path d="M14 3.5v11a3.75 3.75 0 1 1-3.75-3.75"/><path d="M14 3.5c.4 2.9 2.4 4.8 5.25 5.1"/>',
  instagram: '<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="3.9"/><path d="M17.2 6.8h.01"/>',
  facebook: '<path d="M14 21v-8h3l.5-3H14V8c0-1 .5-2 2-2h2V3.2A20 20 0 0 0 15.5 3C12.8 3 11 4.7 11 7.7V10H8v3h3v8"/>',
  youtube: '<rect x="2.5" y="5.5" width="19" height="13" rx="4"/><path d="m10.5 9.5 4 2.5-4 2.5z"/>',
  logo: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="10" r="3"/><path d="M7 18c.9-2.4 2.8-3.5 5-3.5s4.1 1.1 5 3.5"/>',
};
function ico(name, size = 18, cls = '') {
  const filled = name === 'starFill' || name === 'playFill';
  const path = ICONS[name === 'starFill' ? 'star' : name === 'playFill' ? 'play' : name] || '';
  return `<svg class="ico ${cls}" viewBox="0 0 24 24" width="${size}" height="${size}" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}

/* ---------------- Constantes de domínio ---------------- */
const STATUSES = [
  { id: 'novo', label: 'Novo' },
  { id: 'estudando', label: 'Estudando' },
  { id: 'convite', label: 'Convite enviado' },
  { id: 'amostra', label: 'Amostra enviada' },
  { id: 'postou', label: 'Postou vídeo' },
  { id: 'parceiro', label: 'Parceiro ativo' },
  { id: 'descartado', label: 'Descartado' },
];
const STATUS = Object.fromEntries(STATUSES.map((s, i) => [s.id, { ...s, i }]));
const TIPOS = [
  { id: 'referencia', label: 'Referência' },
  { id: 'afiliado', label: 'Afiliado em potencial' },
  { id: 'ambos', label: 'Ambos' },
];
const TIPO = Object.fromEntries(TIPOS.map((t) => [t.id, t]));
const PLATFORMS = {
  youtube: { label: 'YouTube', profile: u => 'https://www.youtube.com/@' + encodeURIComponent(u) },
  tiktok: { label: 'TikTok', profile: (u) => `https://www.tiktok.com/@${u}` },
  instagram: { label: 'Instagram', profile: (u) => `https://www.instagram.com/${u}/` },
  facebook: { label: 'Facebook', profile: (u) => /^\d+$/.test(u) ? `https://www.facebook.com/profile.php?id=${u}` : `https://www.facebook.com/${u}` },
};
const SORTS = [
  { id: 'recent', label: 'Mais recentes' },
  { id: 'name', label: 'Nome (A–Z)' },
  { id: 'followers', label: 'Mais seguidores' },
  { id: 'rating', label: 'Melhor nota' },
  { id: 'videos', label: 'Mais vídeos' },
  { id: 'followup', label: 'Próximo follow-up' },
];
const VIEWS = [
  { id: 'all', label: 'Todos os criadores', icon: 'users' },
  { id: 'favorites', label: 'Favoritos', icon: 'star' },
  { id: 'kanban', label: 'Pipeline', icon: 'kanban' },
  { id: 'library', label: 'Biblioteca de vídeos', icon: 'film' },
  { id: 'followups', label: 'Follow-ups', icon: 'clock' },
];
const IG_RESERVED = new Set(['p', 'reel', 'reels', 'tv', 'explore', 'stories', 'accounts', 'direct', 'about', 'developer', 'legal', 'web', 'emails', 'challenge', 'privacy']);
const MAX_WARN_BYTES = 200 * 1024 * 1024;

/* ---------------- IndexedDB ---------------- */
let snapshot;
let queue = Promise.resolve();
let pending = 0;
window.addEventListener('beforeunload', event => {
  if (pending) { event.preventDefault(); event.returnValue = ''; }
});

async function panelRequest(action, fields = {}) {
  const response = await fetch('/api/criadores', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Panel-User': document.body.dataset.user },
    body: JSON.stringify({ action, ...fields }),
  });
  if (!response.ok) {
    const message = response.status === 413 ? 'Limite de armazenamento atingido.'
      : response.status === 409 ? 'O painel mudou em outra aba. Recarregue antes de editar.'
      : response.status === 401 ? 'Sessão encerrada. Entre novamente.' : 'Falha ao acessar o armazenamento online.';
    toast(message, 'error', 8000);
    throw new Error(message);
  }
  return response.json();
}

function changePanel(edit) {
  pending++;
  const task = queue.then(async () => {
    const data = structuredClone(snapshot.data);
    edit(data);
    const { version } = await panelRequest('save', { version: snapshot.version, data });
    snapshot = { version, data };
  }).finally(() => pending--);
  queue = task.catch(() => {});
  return task;
}

function upsert(data, name, item) {
  const key = name === 'settings' ? 'key' : 'id';
  const index = data[name].findIndex(row => row[key] === item[key]);
  if (index < 0) data[name].push(item);
  else data[name][index] = item;
}

const store = {
  async all(name) { return structuredClone(snapshot.data[name]); },
  async get(name, id) {
    if (name === 'settings') return structuredClone(snapshot.data.settings.find(row => row.key === id));
    const { url } = await panelRequest('read', { id });
    const response = await fetch(url);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error('Falha ao baixar arquivo');
    return { id, blob: await response.blob() };
  },
  async put(name, value) {
    if (name === 'blobs') {
      const { id, blob } = value;
      const { url } = await panelRequest('upload', { id, size: blob.size, type: blob.type });
      const result = await fetch(url, { method: 'PUT', body: blob, headers: { 'Content-Type': blob.type } });
      if (!result.ok) throw new Error('Falha no envio do arquivo');
      await panelRequest('complete', { id });
    } else {
      const item = structuredClone(value);
      await changePanel(data => upsert(data, name, item));
    }
    return value;
  },
  del(name, id) { return this.delMany(name, [id]); },
  async delMany(name, ids) {
    const keys = new Set(ids.filter(Boolean));
    if (!keys.size) return;
    if (name === 'blobs') {
      for (const id of keys) await panelRequest('delete', { id });
    } else await changePanel(data => { data[name] = data[name].filter(row => !keys.has(row.id)); });
  },
  async clearAll() {
    const ids = [...S.creators.map(c => c.avatarBlobId), ...S.videos.flatMap(v => [v.blobId, v.thumbBlobId])];
    await changePanel(data => { data.creators = []; data.videos = []; data.settings = []; });
    await this.delMany('blobs', ids);
  },
};

const isQuota = (e) => e && (e.name === 'QuotaExceededError' || /quota/i.test(e.message || ''));

/* Cache de object URLs para imagens pequenas (avatares, miniaturas) */
const blobUrls = new Map();
async function blobUrl(id) {
  if (!id) return null;
  if (blobUrls.has(id)) return blobUrls.get(id);
  const rec = await store.get('blobs', id);
  if (!rec || !rec.blob) return null;
  const url = URL.createObjectURL(rec.blob);
  blobUrls.set(id, url);
  return url;
}
function dropBlobUrl(id) { const u = blobUrls.get(id); if (u) { URL.revokeObjectURL(u); blobUrls.delete(id); } }
async function hydrate(root = document) {
  for (const img of $$('img[data-blob]:not([src])', root)) {
    const u = await blobUrl(img.dataset.blob);
    if (u) img.src = u;
  }
}

/* ---------------- Estado ---------------- */
const S = {
  creators: [],
  videos: [],
  prefs: { layout: 'grid', sort: 'recent', lastPlatform: 'tiktok', lastBackup: null },
  view: 'all',
  filters: { q: '', platform: '', tipo: '', status: '', niches: new Set(), videoTag: '' },
  openId: null,
  drawerTab: 'videos',
  addVideoMode: 'upload',
  bannerDismissed: false,
};
const savePrefs = () => store.put('settings', { key: 'prefs', ...S.prefs }).catch(() => {});

/* Aviso quando o painel está aberto em mais de uma aba (cada aba guarda sua própria cópia na memória) */
const bc = 'BroadcastChannel' in window ? new BroadcastChannel('painel-criadores-' + document.body.dataset.user) : null;
let multiTabWarned = false;
function warnMultiTab() {
  if (multiTabWarned) return; multiTabWarned = true;
  toast('O painel está aberto em outra aba. Use só uma aba para não perder alterações (recarregue com F5 para ver as mudanças da outra).', 'warn', 9000);
}
if (bc) bc.onmessage = (e) => { if (e.data === 'hello') { bc.postMessage('here'); warnMultiTab(); } else warnMultiTab(); };
const getCreator = (id) => S.creators.find((c) => c.id === id);
const videosOf = (id) => S.videos.filter((v) => v.creatorId === id).sort((a, b) => b.createdAt - a.createdAt);
const videoCount = (id) => S.videos.reduce((n, v) => n + (v.creatorId === id ? 1 : 0), 0);
const handleKey = (platform, username) => `${platform}:${String(username).toLowerCase()}`;
const profileUrl = (c) => PLATFORMS[c.platform]?.profile(c.username) || '#';
const isDue = (c) => !!c.nextFollowUp && c.nextFollowUp <= todayISO() && c.status !== 'descartado';
function allNiches() {
  const map = new Map();
  for (const c of S.creators) for (const n of c.niches || []) { const k = norm(n); const e = map.get(k); if (e) e.count++; else map.set(k, { label: n, count: 1 }); }
  return [...map.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'pt-BR'));
}
function allVideoTags() {
  const map = new Map();
  for (const v of S.videos) for (const t of v.tags || []) { const k = norm(t); const e = map.get(k); if (e) e.count++; else map.set(k, { label: t, count: 1 }); }
  return [...map.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'pt-BR'));
}
function allProducts() { return uniqTags(S.creators.flatMap((c) => c.products || []).concat(S.videos.map((v) => v.product).filter(Boolean))); }

/* ---------------- Leitura de links ---------------- */
function parseProfileInput(raw, fallbackPlatform = 'tiktok') {
  let s = String(raw || '').trim();
  if (!s) return { empty: true };
  if (fallbackPlatform === 'youtube' && /^@?[\p{L}\p{M}\p{N}._-]{1,30}$/u.test(s)) return { platform: 'youtube', username: s.replace(/^@/, ''), plain: true, sourceUrl: '' };
  if (/^@?[\w.]{1,40}$/.test(s) && !/^[\w-]+\.(com|net|br|io)$/i.test(s)) {
    const username = s.replace(/^@/, '').toLowerCase();
    if (/^\.|\.$/.test(username)) return { error: 'Usuário inválido.' };
    return { platform: fallbackPlatform, username, plain: true, sourceUrl: '' };
  }
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch { return { error: 'Não entendi esse link. Cole o link do perfil ou um @usuario.' }; }
  const host = u.hostname.toLowerCase().replace(/^(www\.|m\.)/, '');
  const parts = u.pathname.split('/').filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch { return p; } });
  const clean = `${u.protocol}//${u.hostname}${u.pathname}`.replace(/\/$/, '');

  if (host === 'vm.tiktok.com' || host === 'vt.tiktok.com' || (host === 'tiktok.com' && parts[0] === 't')) {
    return { platform: 'tiktok', shortLink: true, sourceUrl: clean };
  }
  if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) {
    const at = parts.find((p) => p.startsWith('@'));
    if (!at) return { platform: 'tiktok', error: 'Esse link do TikTok não tem o @ do perfil.' };
    const username = at.slice(1).toLowerCase();
    if (!/^[\w.]{1,40}$/.test(username)) return { platform: 'tiktok', error: 'Usuário inválido no link.' };
    const vi = parts.findIndex((p) => p === 'video' || p === 'photo');
    const videoId = vi > -1 && /^\d+$/.test(parts[vi + 1] || '') ? parts[vi + 1] : null;
    return {
      platform: 'tiktok', username, sourceUrl: clean,
      videoUrl: videoId ? `https://www.tiktok.com/@${username}/${parts[vi]}/${videoId}` : null,
    };
  }
  if (host === 'instagram.com' || host.endsWith('.instagram.com') || host === 'instagr.am') {
    if (!parts.length) return { platform: 'instagram', error: 'Cole o link do perfil (instagram.com/usuario).' };
    if (['p', 'reel', 'reels', 'tv'].includes(parts[0])) {
      return { platform: 'instagram', needHandle: true, sourceUrl: clean, videoUrl: parts[1] ? clean : null, note: 'Esse é o link de um post/reel. Digite o @ do criador abaixo.' };
    }
    if (parts[0] === 'stories' && parts[1]) return { platform: 'instagram', username: parts[1].toLowerCase(), sourceUrl: clean };
    if (IG_RESERVED.has(parts[0])) return { platform: 'instagram', error: 'Esse link não é de um perfil do Instagram.' };
    const username = parts[0].replace(/^@/, '').toLowerCase();
    if (!/^[\w.]{1,30}$/.test(username)) return { platform: 'instagram', error: 'Usuário inválido no link.' };
    const isVid = ['reel', 'p', 'tv'].includes(parts[1]) && parts[2];
    return { platform: 'instagram', username, sourceUrl: clean, videoUrl: isVid ? clean : null };
  }
  if (host === 'youtube.com') {
    const handle = parts[0] || '';
    if (!/^@[\p{L}\p{M}\p{N}._-]{1,30}$/u.test(handle)) return { platform: 'youtube', error: 'Cole o link do canal com @, inclusive o da aba Shorts.' };
    return { platform: 'youtube', username: handle.slice(1), sourceUrl: PLATFORMS.youtube.profile(handle.slice(1)) };
  }
  if (host === 'facebook.com' || host === 'fb.com') {
    const username = parts[0] === 'profile.php' ? u.searchParams.get('id') : parts[0];
    if (!username || !/^[\w.]{1,100}$/.test(username) || ['watch', 'reel', 'reels', 'share', 'groups', 'pages'].includes(username.toLowerCase())) {
      return { platform: 'facebook', error: 'Cole o link de um perfil ou página do Facebook.' };
    }
    return { platform: 'facebook', username: username.toLowerCase(), sourceUrl: u.href };
  }
  return { error: 'Cole um link do TikTok, Instagram, Facebook ou YouTube.' };
}

function parseVideoLink(raw) {
  let s = String(raw || '').trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  let u; try { u = new URL(s); } catch { return null; }
  const host = u.hostname.toLowerCase().replace(/^(www\.|m\.)/, '');
  const parts = u.pathname.split('/').filter(Boolean);
  const clean = `${u.protocol}//${u.hostname}${u.pathname}`.replace(/\/$/, '');
  if (host.endsWith('tiktok.com')) {
    const vi = parts.findIndex((p) => p === 'video' || p === 'photo');
    const id = vi > -1 && /^\d+$/.test(parts[vi + 1] || '') ? parts[vi + 1] : null;
    return { platform: 'tiktok', url: clean, platformVideoId: id, embedUrl: id ? `https://www.tiktok.com/embed/v2/${id}` : null };
  }
  if (host.endsWith('instagram.com')) {
    const i = parts.findIndex((p) => ['p', 'reel', 'reels', 'tv'].includes(p));
    const code = i > -1 ? parts[i + 1] : null;
    const kind = i > -1 && parts[i] === 'p' ? 'p' : 'reel';
    return { platform: 'instagram', url: clean, platformVideoId: code, embedUrl: code ? `https://www.instagram.com/${kind}/${code}/embed` : null };
  }
  if (host === 'youtube.com' || host === 'youtu.be') {
    let id = null;
    if (host === 'youtu.be') id = parts[0];
    else if (parts[0] === 'shorts' || parts[0] === 'embed') id = parts[1];
    else id = u.searchParams.get('v');
    return { platform: 'youtube', url: s, platformVideoId: id, embedUrl: id ? `https://www.youtube.com/embed/${id}` : null };
  }
  return { platform: 'web', url: s, platformVideoId: null, embedUrl: null };
}

/** oEmbed do TikTok (melhor esforço: pode falhar por CORS/bloqueador) */
async function tiktokOEmbed(url) {
  try {
    const ctrl = new AbortController(); const to = setTimeout(() => ctrl.abort(), 7000);
    const r = await fetch('https://www.tiktok.com/oembed?url=' + encodeURIComponent(url), { signal: ctrl.signal });
    clearTimeout(to);
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; }
}

/* ---------------- Avatares ---------------- */
const failedAvatars = new Set();
const unavatarUrl = (platform, username, bust) => `https://unavatar.io/${platform}/${encodeURIComponent(username)}?fallback=false${bust ? '&t=' + bust : ''}`;
function initials(c) {
  const base = (c.displayName || c.username || '?').replace(/^@/, '').replace(/[._]+/g, ' ').trim();
  const w = base.split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] || '?') + (w.length > 1 ? w[1][0] : (w[0]?.[1] || ''))).toUpperCase();
}
function avatarHTML(c, cls = '') {
  let inner;
  if (c.avatarBlobId) {
    const cached = blobUrls.get(c.avatarBlobId);
    inner = `<img data-blob="${esc(c.avatarBlobId)}" ${cached ? `src="${cached}"` : ''} alt="" draggable="false">`;
  } else if (c.instagramPhoto || c.facebookPhoto || (c.avatarMode !== 'initials' && !failedAvatars.has(c.handleKey))) {
    inner = `<img src="${esc(httpUrl(c.instagramPhoto || c.facebookPhoto) || unavatarUrl(c.platform, c.username, c.avatarBust))}" alt="" loading="lazy" referrerpolicy="no-referrer" draggable="false" data-avatar="${esc(c.handleKey)}" data-initials="${esc(initials(c))}">`;
  } else {
    inner = `<span class="avatar-initials">${esc(initials(c))}</span>`;
  }
  return `<span class="avatar ${cls}">${inner}</span>`;
}
document.addEventListener('error', (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement)) return;
  if (img.dataset.avatar) {
    failedAvatars.add(img.dataset.avatar);
    const span = document.createElement('span'); span.className = 'avatar-initials'; span.textContent = img.dataset.initials || '?';
    img.replaceWith(span);
  } else if ('hideOnError' in img.dataset) {
    img.closest('.vthumb')?.classList.add('no-thumb');
    img.remove();
  }
}, true);

/** Baixa a foto do unavatar e guarda no navegador (evita limite de requisições e fotos que expiram) */
async function cacheAvatar(c, force = false) {
  if (!force && (c.instagramPhoto || c.facebookPhoto || c.avatarBlobId || c.avatarMode === 'custom' || c.avatarMode === 'initials')) return false;
  try {
    const bust = force ? Date.now() : '';
    const r = await fetch(unavatarUrl(c.platform, c.username, bust), { referrerPolicy: 'no-referrer' });
    if (!r.ok) {
      if (r.status === 404 || r.status === 403) { // 403: o Instagram costuma bloquear a busca
        failedAvatars.add(c.handleKey);
        // Sem foto pública: fica com as iniciais (o botão "Buscar foto de novo" tenta outra vez)
        if (!c.avatarBlobId && getCreator(c.id)) { c.avatarMode = 'initials'; await saveCreator(c, { silent: true, touch: false }); refreshAvatars(c.id); }
      }
      return false;
    }
    const blob = await r.blob();
    if (!blob.type.startsWith('image/') || blob.size < 200) return false;
    if (!getCreator(c.id)) return false; // excluído enquanto buscava
    const id = uid();
    await store.put('blobs', { id, blob });
    const old = c.avatarBlobId;
    c.avatarBlobId = id; c.avatarMode = 'cached'; failedAvatars.delete(c.handleKey);
    await saveCreator(c, { silent: true, touch: false });
    if (old) { dropBlobUrl(old); store.del('blobs', old).catch(() => {}); }
    await blobUrl(id);
    return true;
  } catch { return false; }
}
let avatarQueueRunning = false;
async function runAvatarQueue() {
  if (avatarQueueRunning) return; avatarQueueRunning = true;
  const isPending = (c) => !c.avatarBlobId && c.avatarMode !== 'custom' && c.avatarMode !== 'initials' && !c._triedCache;
  let c;
  // reavalia a lista a cada volta: pega criadores adicionados durante a fila e ignora os excluídos
  while ((c = S.creators.find(isPending))) {
    c._triedCache = true;
    const ok = await cacheAvatar(c);
    if (ok) refreshAvatars(c.id);
    await new Promise((r) => setTimeout(r, 400));
  }
  avatarQueueRunning = false;
}
function refreshAvatars(id) {
  const c = getCreator(id); if (!c) return;
  $$(`[data-avatar-of="${CSS.escape(id)}"]`).forEach((el) => { el.innerHTML = avatarHTML(c, el.dataset.size || ''); });
  hydrate();
}
const avatarSlot = (c, size = '') => `<span class="avatar-slot" data-avatar-of="${esc(c.id)}" data-size="${esc(size)}">${avatarHTML(c, size)}</span>`;

/** Redimensiona imagem enviada pelo usuário para 320x320 */
function resizeImage(file, size = 320) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const s = Math.min(img.width, img.height);
      const cv = document.createElement('canvas'); cv.width = size; cv.height = size;
      cv.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
      URL.revokeObjectURL(url);
      cv.toBlob((b) => (b ? resolve(b) : reject(new Error('Falha ao processar imagem'))), 'image/jpeg', 0.88);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Imagem inválida')); };
    img.src = url;
  });
}

/* ---------------- Vídeos: miniatura do arquivo ---------------- */
function inspectVideo(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
    let done = false;
    const finish = (r) => { if (done) return; done = true; URL.revokeObjectURL(url); v.removeAttribute('src'); v.load(); resolve(r); };
    v.onloadedmetadata = () => {
      if (!v.videoWidth) { finish({ thumb: null, duration: isFinite(v.duration) ? v.duration : null, playable: false }); return; }
      v.currentTime = Math.min(1, (isFinite(v.duration) ? v.duration : 3) / 3);
    };
    v.onseeked = () => {
      try {
        const w = 360; const h = Math.round(w * (v.videoHeight / v.videoWidth)) || 640;
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(v, 0, 0, w, h);
        cv.toBlob((b) => finish({ thumb: b, duration: v.duration, playable: true }), 'image/jpeg', 0.8);
      } catch { finish({ thumb: null, duration: v.duration, playable: true }); }
    };
    v.onerror = () => finish({ thumb: null, duration: null, playable: false });
    setTimeout(() => finish({ thumb: null, duration: isFinite(v.duration) ? v.duration : null, playable: !!v.videoWidth }), 10000);
  });
}
const looksLikeVideo = (f) => (f.type || '').startsWith('video/') || /\.(mp4|m4v|mov|webm|mkv|avi|3gp)$/i.test(f.name || '');

/* ---------------- Persistência de criadores e vídeos ---------------- */
/** Salva o criador. Só insere novo com { create: true } — evita "ressuscitar" criador excluído. */
async function readPublicProfile(platform, username) {
  const profile = await panelRequest(platform + 'Profile', { id: username });
  return {
    displayName: profile.displayName || '',
    bio: profile.bio || '',
    bioLink: httpUrl(profile.bioLink),
    followers: parseCount(profile.followers),
    following: parseCount(profile.following),
    likes: parseCount(profile.likes),
    posts: parseCount(profile.posts),
    instagramPhoto: httpUrl(profile.photo),
    facebookPhoto: httpUrl(profile.facebookPhoto),
    category: profile.category,
  };
}

async function saveCreator(c, { silent = false, drawer = false, create = false, touch = true } = {}) {
  const i = S.creators.findIndex((x) => x.id === c.id);
  if (i === -1 && !create) return false;
  if (touch) c.updatedAt = Date.now();
  const clean = { ...c }; delete clean._triedCache;
  await store.put('creators', clean);
  const j = S.creators.findIndex((x) => x.id === c.id);
  if (j > -1) S.creators[j] = c; else S.creators.push(c);
  bc?.postMessage('changed');
  if (!silent) { renderMain(); if (drawer) renderDrawer(); }
}

function newCreator({ platform, username, sourceUrl = '', tipo = 'referencia', status = 'novo', niches = [] }) {
  const now = Date.now();
  return {
    id: uid(), platform, username, handleKey: handleKey(platform, username),
    displayName: '', profileUrl: PLATFORMS[platform].profile(username), sourceUrl,
    avatarMode: 'unavatar', avatarBlobId: null, avatarBust: null,
    niches: uniqTags(niches), tipo, status, rating: 0, favorite: false,
    followers: null, avgViews: null, products: [], contact: '', notes: '',
    nextFollowUp: '', lastContact: '',
    statusHistory: [{ status, at: now }],
    createdAt: now, updatedAt: now,
  };
}

async function setStatus(c, status) {
  if (!STATUS[status] || c.status === status) return;
  c.status = status;
  c.statusHistory = [...(c.statusHistory || []), { status, at: Date.now() }];
  if ((status === 'convite' || status === 'amostra') && !c.lastContact) c.lastContact = todayISO();
  await saveCreator(c, { drawer: S.openId === c.id });
  toast(`@${c.username} → ${STATUS[status].label}`);
}

async function deleteCreator(c) {
  const vids = videosOf(c.id);
  const ok = await dialog({
    title: 'Excluir criador?',
    message: `<p>@${esc(c.username)} será removido${vids.length ? ` junto com <b>${vids.length} vídeo${vids.length > 1 ? 's' : ''}</b>` : ''}. Isso não pode ser desfeito.</p>`,
    buttons: [{ label: 'Cancelar', value: false, cls: 'btn-ghost' }, { label: 'Excluir', value: true, cls: 'btn-danger' }],
  });
  if (!ok) return;
  const blobIds = [c.avatarBlobId, ...vids.flatMap((v) => [v.blobId, v.thumbBlobId])];
  await changePanel(data => {
    data.videos = data.videos.filter(video => video.creatorId !== c.id);
    data.creators = data.creators.filter(creator => creator.id !== c.id);
  });
  await store.delMany('blobs', blobIds);
  blobIds.forEach(dropBlobUrl);
  S.videos = S.videos.filter((v) => v.creatorId !== c.id);
  S.creators = S.creators.filter((x) => x.id !== c.id);
  if (S.openId === c.id) closeDrawer();
  renderAll();
  toast(`@${c.username} excluído`);
}

async function addFileVideos(c, files) {
  const list = Array.from(files || []).filter(looksLikeVideo);
  if (!list.length) { toast('Selecione arquivos de vídeo (mp4, mov, webm).', 'warn'); return; }
  const big = list.filter((f) => f.size > MAX_WARN_BYTES);
  if (big.length) {
    const go = await dialog({
      title: 'Arquivo grande', message: `<p>${big.length} arquivo(s) passam de 200 MB. Vídeos grandes ocupam bastante espaço no navegador. Continuar?</p>`,
      buttons: [{ label: 'Cancelar', value: false, cls: 'btn-ghost' }, { label: 'Continuar', value: true, cls: 'btn-primary' }],
    });
    if (!go) return;
  }
  let added = 0;
  for (const f of list) {
    const t = toast(`Salvando “${f.name}”…`, 'info', 0);
    const written = [];
    try {
      if (!getCreator(c.id)) break;
      const info = await inspectVideo(f);
      const blobId = uid();
      await store.put('blobs', { id: blobId, blob: f }); written.push(blobId);
      let thumbBlobId = null;
      if (info.thumb) { thumbBlobId = uid(); await store.put('blobs', { id: thumbBlobId, blob: info.thumb }); written.push(thumbBlobId); }
      const v = {
        id: uid(), creatorId: c.id, kind: 'file', url: '', platformVideoId: null, embedUrl: null,
        title: f.name.replace(/\.[^.]+$/, ''), tags: [], notes: '', product: '',
        blobId, mimeType: f.type || '', sizeBytes: f.size, fileName: f.name, durationSec: info.duration || null,
        thumbBlobId, thumbUrl: null, playable: info.playable, createdAt: Date.now(),
      };
      await store.put('videos', v);
      S.videos.push(v); added++;
      if (!info.playable) toast(`“${f.name}” foi salvo, mas este navegador pode não conseguir reproduzir o formato. Prefira MP4 (H.264).`, 'warn', 6000);
    } catch (e) {
      store.delMany('blobs', written).catch(() => {});
      toast(isQuota(e) ? 'Sem espaço no navegador. Exclua vídeos antigos ou faça backup e limpe.' : `Erro ao salvar “${f.name}”.`, 'error', 6000);
    } finally { t.dismiss(); }
  }
  if (added) {
    await saveCreator(c, { silent: true });
    toast(`${added} vídeo${added > 1 ? 's' : ''} adicionado${added > 1 ? 's' : ''}`, 'ok');
    renderMain(); if (S.openId === c.id) renderDrawer(); updateStorage();
  }
}

async function addLinkVideo(c, url, title = '') {
  const p = parseVideoLink(url);
  if (!p) { toast('Link de vídeo inválido.', 'warn'); return null; }
  const dup = S.videos.find((v) => v.creatorId === c.id && v.url && v.url === p.url);
  if (dup) { toast('Esse vídeo já está salvo neste criador.', 'warn'); return null; }
  const v = {
    id: uid(), creatorId: c.id, kind: 'link', url: p.url, platform: p.platform, platformVideoId: p.platformVideoId, embedUrl: p.embedUrl,
    title: title || '', tags: [], notes: '', product: '', blobId: null, mimeType: '', sizeBytes: 0, durationSec: null,
    thumbBlobId: null, thumbUrl: null, createdAt: Date.now(),
  };
  await store.put('videos', v);
  S.videos.push(v);
  renderMain(); if (S.openId === c.id) renderDrawer();
  if (p.platform === 'tiktok') enrichTikTokVideo(v);
  return v;
}

/** Busca título e capa do vídeo pelo oEmbed (melhor esforço) */
async function enrichTikTokVideo(v) {
  const data = await tiktokOEmbed(v.url);
  if (!data || !S.videos.includes(v)) return;
  let changed = false;
  if (!v.title && data.title) { v.title = data.title.slice(0, 140); changed = true; }
  if (data.thumbnail_url) {
    try {
      const r = await fetch(data.thumbnail_url, { referrerPolicy: 'no-referrer' });
      if (r.ok) {
        const b = await r.blob();
        if (b.type.startsWith('image/')) { const id = uid(); await store.put('blobs', { id, blob: b }); v.thumbBlobId = id; changed = true; }
      }
    } catch { /* CORS: usa URL remota */ }
    if (!v.thumbBlobId) { v.thumbUrl = data.thumbnail_url; changed = true; }
  }
  if (!S.videos.includes(v)) { if (v.thumbBlobId) store.del('blobs', v.thumbBlobId).catch(() => {}); return; } // excluído durante a busca
  if (changed) {
    await store.put('videos', v);
    renderMain(); if (S.openId === v.creatorId && S.drawerTab === 'videos') renderDrawer();
  }
}

async function deleteVideo(v) {
  const ok = await dialog({
    title: 'Excluir vídeo?', message: '<p>O vídeo e as anotações dele serão removidos.</p>',
    buttons: [{ label: 'Cancelar', value: false, cls: 'btn-ghost' }, { label: 'Excluir', value: true, cls: 'btn-danger' }],
  });
  if (!ok) return false;
  await store.del('videos', v.id);
  await store.delMany('blobs', [v.blobId, v.thumbBlobId]);
  dropBlobUrl(v.thumbBlobId);
  S.videos = S.videos.filter((x) => x.id !== v.id);
  renderMain(); if (S.openId === v.creatorId) renderDrawer(); updateStorage();
  toast('Vídeo excluído');
  return true;
}

/* ---------------- Toasts ---------------- */
function toast(msg, type = 'ok', ms = 2600) {
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  const icon = type === 'error' || type === 'warn' ? 'alert' : type === 'info' ? 'clock' : 'check';
  el.innerHTML = `${ico(icon, 16)}<span>${esc(msg)}</span>`;
  $('#toasts').append(el);
  requestAnimationFrame(() => el.classList.add('is-in'));
  const dismiss = () => { el.classList.remove('is-in'); setTimeout(() => el.remove(), 250); };
  if (ms) setTimeout(dismiss, ms);
  return { dismiss };
}

/* ---------------- Modais ---------------- */
function openModal(inner, { cls = '', label = '', onClose } = {}) {
  const layer = document.createElement('div');
  layer.className = 'modal-layer';
  layer.innerHTML = `<div class="modal-backdrop" data-close></div><div class="modal ${cls}" role="dialog" aria-modal="true" aria-label="${esc(label)}">${inner}</div>`;
  layer._onClose = onClose;
  layer._prevFocus = document.activeElement;
  layer.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeModal(layer); });
  $('#modal-root').append(layer);
  document.body.classList.add('no-scroll');
  requestAnimationFrame(() => layer.classList.add('is-open'));
  setTimeout(() => { const f = $('[autofocus]', layer) || $('input, textarea, select, button:not([data-close])', $('.modal', layer)); f?.focus(); }, 30);
  return layer;
}
function closeModal(layer) {
  if (!layer || layer._closing) return;
  layer._closing = true;
  layer.classList.remove('is-open');
  try { layer._onClose?.(); } catch (e) { console.error(e); }
  setTimeout(() => {
    layer.remove();
    if (!$('#modal-root').children.length && !S.openId) document.body.classList.remove('no-scroll');
    layer._prevFocus?.focus?.();
  }, 200);
}
const topModal = () => $$('#modal-root .modal-layer:not([data-closing])').filter((l) => !l._closing).pop();

function dialog({ title, message = '', buttons = [], requireText = null }) {
  return new Promise((resolve) => {
    let result = null;
    const layer = openModal(`
      <div class="modal-head"><h2>${esc(title)}</h2><button class="btn btn-icon" data-close aria-label="Fechar">${ico('x')}</button></div>
      <div class="modal-body">${message}${requireText ? `<label class="field"><span class="label">Digite <b>${esc(requireText)}</b> para confirmar</span><input class="input" data-req autocomplete="off"></label>` : ''}</div>
      <div class="modal-foot">${buttons.map((b, i) => `<button class="btn ${b.cls || 'btn-ghost'}" data-i="${i}" ${requireText && b.value ? 'disabled' : ''}>${esc(b.label)}</button>`).join('')}</div>`,
      { cls: 'modal-sm', label: title, onClose: () => resolve(result) });
    layer.addEventListener('click', (e) => {
      const b = e.target.closest('[data-i]'); if (!b || b.disabled) return;
      result = buttons[+b.dataset.i].value; closeModal(layer);
    });
    const req = $('[data-req]', layer);
    if (req) req.addEventListener('input', () => { $$('[data-i]', layer).forEach((b) => { if (buttons[+b.dataset.i].value) b.disabled = req.value.trim().toUpperCase() !== requireText; }); });
  });
}

/* ---------------- Campo de tags (chips) ---------------- */
let chipsSeq = 0;
function chipsInput(el, values, { placeholder = 'Digite e aperte Enter', suggestions = [], onChange } = {}) {
  let vals = uniqTags(values);
  const listId = 'dl-' + (++chipsSeq);
  el.classList.add('chips-field');
  function render(focus) {
    el.innerHTML = vals.map((v, i) => `<span class="chip chip-x">${esc(v)}<button type="button" data-ci="${i}" aria-label="Remover ${esc(v)}">${ico('x', 12)}</button></span>`).join('')
      + `<input class="chips-input" list="${listId}" placeholder="${vals.length ? '' : esc(placeholder)}" aria-label="${esc(placeholder)}">`
      + `<datalist id="${listId}">${suggestions.filter((s) => !vals.some((v) => norm(v) === norm(s))).map((s) => `<option value="${esc(s)}">`).join('')}</datalist>`;
    if (focus) $('.chips-input', el).focus();
  }
  function commit(text) {
    const parts = String(text).split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
    if (!parts.length) return false;
    const next = uniqTags([...vals, ...parts]);
    if (next.length !== vals.length) { vals = next; onChange?.(vals); }
    return true;
  }
  el.addEventListener('keydown', (e) => {
    const inp = e.target.closest('.chips-input'); if (!inp) return;
    if ((e.key === 'Enter' || e.key === ',' || e.key === 'Tab') && inp.value.trim()) {
      e.preventDefault(); commit(inp.value); render(true);
    } else if (e.key === 'Backspace' && !inp.value && vals.length) {
      vals = vals.slice(0, -1); onChange?.(vals); render(true);
    }
  });
  el.addEventListener('input', (e) => {
    const inp = e.target.closest('.chips-input'); if (!inp) return;
    // escolha pelo datalist
    if (suggestions.some((s) => s === inp.value) && e.inputType !== 'insertText') { commit(inp.value); render(true); }
  });
  el.addEventListener('focusout', (e) => {
    const inp = e.target.closest('.chips-input');
    if (inp && inp.value.trim()) { commit(inp.value); render(false); }
  });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ci]');
    if (b) { vals = vals.filter((_, i) => i !== +b.dataset.ci); onChange?.(vals); render(true); return; }
    if (e.target === el) $('.chips-input', el).focus();
  });
  render(false);
  return { get: () => vals, set: (v) => { vals = uniqTags(v); render(false); } };
}

/* ---------------- Renderização: barra lateral ---------------- */
function renderSidebar() {
  const counts = {
    all: S.creators.length,
    favorites: S.creators.filter((c) => c.favorite).length,
    kanban: S.creators.filter((c) => c.status !== 'descartado').length,
    library: S.videos.length,
    followups: S.creators.filter(isDue).length,
  };
  $('#nav').innerHTML = VIEWS.map((v) => `
    <button class="nav-item ${S.view === v.id ? 'is-active' : ''}" data-action="set-view" data-view="${v.id}" ${S.view === v.id ? 'aria-current="page"' : ''}>
      ${ico(v.icon)}<span>${v.label}</span><em class="${v.id === 'followups' && counts.followups ? 'is-alert' : ''}">${counts[v.id]}</em>
    </button>`).join('');

  const f = S.filters;
  const niches = allNiches();
  const anyFilter = f.platform || f.tipo || f.status || f.niches.size;
  $('#filters').innerHTML = `
    <div class="side-title"><span>Filtros</span>${anyFilter ? '<button class="link-btn" data-action="clear-filters">Limpar</button>' : ''}</div>
    <div class="seg seg-full" role="group" aria-label="Rede">
      ${[['', 'Todas'], ['tiktok', 'TikTok'], ['instagram', 'Instagram'], ['facebook', 'Facebook'], ['youtube', 'YouTube']].map(([v, l]) => `<button class="seg-btn ${f.platform === v ? 'is-on' : ''}" data-action="filter-platform" data-v="${v}" aria-pressed="${f.platform === v}">${l}</button>`).join('')}
    </div>
    <label class="field"><span class="label">Tipo</span>
      <select class="input select" data-filter="tipo"><option value="">Todos</option>${TIPOS.map((t) => `<option value="${t.id}" ${f.tipo === t.id ? 'selected' : ''}>${t.label}</option>`).join('')}</select></label>
    <label class="field"><span class="label">Status</span>
      <select class="input select" data-filter="status"><option value="">Todos</option>${STATUSES.map((s) => `<option value="${s.id}" ${f.status === s.id ? 'selected' : ''}>${s.label}</option>`).join('')}</select></label>
    <div class="field"><span class="label">Nichos</span>
      <div class="chips chips-wrap">${niches.length ? niches.map((n) => `<button class="chip chip-toggle ${f.niches.has(norm(n.label)) ? 'is-on' : ''}" data-action="filter-niche" data-v="${esc(norm(n.label))}" aria-pressed="${f.niches.has(norm(n.label))}">${esc(n.label)}<small>${n.count}</small></button>`).join('') : '<p class="muted small">Os nichos que você adicionar aparecem aqui.</p>'}</div>
    </div>`;
}

async function updateStorage() {
  const el = $('#storage'); if (!el) return;
  const txt = "<div class=storage-row>Salvo na sua conta</div>";

  el.innerHTML = txt + `<div class="side-actions">
    <button class="btn btn-ghost btn-sm" data-action="export">${ico('download', 15)}Backup</button>
    <button class="btn btn-ghost btn-sm" data-action="import">${ico('upload', 15)}Importar</button>
    <button class="btn btn-icon btn-sm" data-action="settings" aria-label="Configurações" title="Configurações">${ico('sliders', 16)}</button></div>`;
}

/* ---------------- Renderização: estatísticas ---------------- */
function renderStats() {
  const cs = S.creators;
  const tk = cs.filter((c) => c.platform === 'tiktok').length;
  const files = S.videos.filter((v) => v.blobId).length;
  const partners = cs.filter((c) => c.status === 'parceiro').length;
  const negotiating = cs.filter((c) => ['convite', 'amostra', 'postou'].includes(c.status)).length;
  const due = cs.filter(isDue).length;
  const tiles = [
    { label: 'Criadores', value: cs.length, sub: `${tk} TikTok · ${cs.filter(c => c.platform === 'instagram').length} Instagram · ${cs.filter(c => c.platform === 'facebook').length} Facebook · ${cs.filter(c => c.platform === 'youtube').length} YouTube` },
    { label: 'Vídeos salvos', value: S.videos.length, sub: `${files} arquivo${files === 1 ? '' : 's'} · ${S.videos.length - files} link${S.videos.length - files === 1 ? '' : 's'}` },
    { label: 'Parceiros ativos', value: partners, sub: `${negotiating} em negociação` },
    { label: 'Follow-ups', value: due, sub: due ? 'para hoje ou atrasados' : 'tudo em dia', alert: due > 0, action: 'followups' },
  ];
  const total = cs.length || 1;
  $('#stats').innerHTML = `
    <div class="stats-grid">${tiles.map((t) => `
      <${t.action ? `button data-action="set-view" data-view="${t.action}"` : 'div'} class="stat ${t.alert ? 'is-alert' : ''}">
        <span class="stat-label">${t.label}</span>
        <span class="stat-value">${t.value.toLocaleString('pt-BR')}</span>
        <span class="stat-sub">${t.sub}</span>
      </${t.action ? 'button' : 'div'}>`).join('')}
    </div>
    <div class="pipeline" aria-label="Distribuição por status">
      ${STATUSES.map((s) => { const n = cs.filter((c) => c.status === s.id).length; return `<button class="pipe-seg s-${s.id} ${S.filters.status === s.id ? 'is-on' : ''}" style="flex-grow:${(cs.length ? Math.max(n / total, 0.06) : 1) * 100}" data-action="filter-status" data-v="${s.id}" title="${s.label}: ${n}"><i></i><span>${s.label}</span><b>${n}</b></button>`; }).join('')}
    </div>`;
}

/* ---------------- Renderização: conteúdo ---------------- */
function filteredCreators() {
  const f = S.filters; const q = norm(f.q);
  let list = S.creators.filter((c) => {
    if (S.view === 'favorites' && !c.favorite) return false;
    if (S.view === 'followups' && !isDue(c)) return false;
    if (f.platform && c.platform !== f.platform) return false;
    if (f.tipo && c.tipo !== f.tipo && !(c.tipo === 'ambos' && f.tipo !== 'ambos')) return false;
    if (f.status && c.status !== f.status && S.view !== 'kanban') return false;
    if (f.niches.size) { const mine = new Set((c.niches || []).map(norm)); for (const n of f.niches) if (!mine.has(n)) return false; }
    if (q) {
      const hay = norm([c.username, c.displayName, c.notes, c.contact, ...(c.products || []), ...(c.niches || [])].join(' '));
      if (!q.split(/\s+/).every((w) => hay.includes(w.replace(/^@/, '')))) return false;
    }
    return true;
  });
  const sort = S.view === 'followups' ? 'followup' : S.prefs.sort;
  const by = {
    recent: (a, b) => b.createdAt - a.createdAt,
    name: (a, b) => (a.displayName || a.username).localeCompare(b.displayName || b.username, 'pt-BR'),
    followers: (a, b) => (b.followers || 0) - (a.followers || 0),
    rating: (a, b) => (b.rating || 0) - (a.rating || 0) || b.createdAt - a.createdAt,
    videos: (a, b) => videoCount(b.id) - videoCount(a.id),
    followup: (a, b) => (a.nextFollowUp || '9999').localeCompare(b.nextFollowUp || '9999'),
  }[sort] || ((a, b) => b.createdAt - a.createdAt);
  // favoritos primeiro; dentro de cada grupo, a ordem escolhida
  list.sort((a, b) => (sort === 'followup' ? 0 : (+!!b.favorite) - (+!!a.favorite)) || by(a, b));
  return list;
}

const statusBadge = (id) => `<span class="badge status s-${esc(id)}"><i class="dot"></i>${esc(STATUS[id]?.label || id)}</span>`;
const platIco = (p, size = 14) => ico(['instagram', 'facebook', 'youtube', 'tiktok', 'film'].includes(p) ? p : 'link', size, 'plat-ico');
const starsHTML = (rating, size = 13) => {
  const n = Math.max(0, Math.min(5, Math.round(Number(rating) || 0)));
  return `<span class="stars" aria-label="Nota ${n} de 5">${[1, 2, 3, 4, 5].map((i) => ico(i <= n ? 'starFill' : 'star', size, i <= n ? 'on' : '')).join('')}</span>`;
};

function cardHTML(c) {
  const vc = videoCount(c.id);
  const niches = (c.niches || []).slice(0, 3);
  const more = (c.niches || []).length - niches.length;
  const due = isDue(c);
  return `
  <article class="card creator-card" data-action="open-creator" data-id="${esc(c.id)}" tabindex="0" aria-label="Abrir @${esc(c.username)}">
    <div class="cc-top">
      ${avatarSlot(c, 'avatar-lg')}
      <div class="cc-top-actions">
        <button class="btn btn-icon fav ${c.favorite ? 'is-on' : ''}" data-action="toggle-fav" data-id="${esc(c.id)}" aria-label="${c.favorite ? 'Remover dos favoritos' : 'Favoritar'}" aria-pressed="${!!c.favorite}" title="Favorito">${ico(c.favorite ? 'starFill' : 'star', 17)}</button>
      </div>
    </div>
    <div class="cc-id">
      <h3 class="cc-name">${esc(c.displayName || c.username)}</h3>
      <p class="cc-handle">${platIco(c.platform)}<span>@${esc(c.username)}</span>${c.tipo ? `<span class="sep">·</span><span>${esc(TIPO[c.tipo]?.label || '')}</span>` : ''}</p>
    </div>
    <div class="cc-metrics">
      <div><b>${fmtCount(c.followers)}</b><span>seguidores</span></div>
      <div><b>${vc}</b><span>vídeos</span></div>
      <div>${starsHTML(c.rating, 11)}<span>nota</span></div>
    </div>
    <div class="chips">${niches.map((n) => `<span class="chip">${esc(n)}</span>`).join('')}${more > 0 ? `<span class="chip chip-more">+${more}</span>` : ''}</div>
    <footer class="cc-foot">
      ${statusBadge(c.status)}
      ${due ? `<span class="due" title="Follow-up">${ico('clock', 13)}${fmtDate(c.nextFollowUp)}</span>` : ''}
      <span class="cc-actions">
        <a class="btn btn-icon btn-sm" href="${esc(profileUrl(c))}" target="_blank" rel="noopener noreferrer" data-action="ext" aria-label="Abrir perfil no ${PLATFORMS[c.platform].label}" title="Abrir perfil">${ico('external', 15)}</a>
        <button class="btn btn-icon btn-sm" data-action="copy-handle" data-id="${esc(c.id)}" aria-label="Copiar @" title="Copiar @">${ico('copy', 15)}</button>
      </span>
    </footer>
  </article>`;
}

function rowHTML(c) {
  return `
  <tr data-action="open-creator" data-id="${esc(c.id)}" tabindex="0">
    <td><div class="row-id">${avatarSlot(c, 'avatar-sm')}<div><b>${esc(c.displayName || c.username)}</b><small>${platIco(c.platform, 12)} @${esc(c.username)}</small></div></div></td>
    <td>${statusBadge(c.status)}</td>
    <td class="hide-sm"><div class="chips">${(c.niches || []).slice(0, 2).map((n) => `<span class="chip">${esc(n)}</span>`).join('')}</div></td>
    <td class="num">${fmtCount(c.followers)}</td>
    <td class="num hide-sm">${videoCount(c.id)}</td>
    <td class="hide-sm">${starsHTML(c.rating, 11)}</td>
    <td class="hide-sm ${isDue(c) ? 'is-due' : 'muted'}">${c.nextFollowUp ? fmtDate(c.nextFollowUp) : '—'}</td>
    <td class="row-actions">
      <button class="btn btn-icon btn-sm fav ${c.favorite ? 'is-on' : ''}" data-action="toggle-fav" data-id="${esc(c.id)}" aria-label="Favorito" aria-pressed="${!!c.favorite}">${ico(c.favorite ? 'starFill' : 'star', 15)}</button>
      <a class="btn btn-icon btn-sm" href="${esc(profileUrl(c))}" target="_blank" rel="noopener noreferrer" data-action="ext" aria-label="Abrir perfil">${ico('external', 15)}</a>
    </td>
  </tr>`;
}

function emptyHTML({ icon = 'users', title, text, cta = true }) {
  return `<div class="empty">
    <div class="empty-ring">${ico(icon, 28)}</div>
    <h3>${title}</h3><p>${text}</p>
    ${cta ? `<button class="btn btn-primary" data-action="add">${ico('plus', 16)}Adicionar criador</button><p class="muted small">Dica: copie o link de um perfil e aperte <kbd>Ctrl</kbd>+<kbd>V</kbd> em qualquer lugar.</p>` : ''}
  </div>`;
}

function renderViewHead(count, noun) {
  const v = VIEWS.find((x) => x.id === S.view);
  const f = S.filters;
  const active = [];
  if (f.q) active.push(`busca: “${esc(f.q)}”`);
  if (f.platform) active.push(PLATFORMS[f.platform].label);
  if (f.tipo) active.push(TIPO[f.tipo].label);
  if (f.status && S.view !== 'kanban') active.push(STATUS[f.status].label);
  f.niches.forEach((n) => active.push(esc(allNiches().find((x) => norm(x.label) === n)?.label || n)));
  if (S.view === 'library' && f.videoTag) active.push('#' + esc(f.videoTag));
  $('#view-head').innerHTML = `
    <div><h1>${v.label}</h1><p class="muted">${count} ${noun}${active.length ? ` · <span class="active-filters">${active.join(' · ')}</span>` : ''}</p></div>`;
}

/** Redesenha o conteúdo mantendo o foco do teclado no mesmo card */
function renderMain() {
  const ae = document.activeElement;
  const focusId = ae && ae.matches?.('#content [data-action="open-creator"]') ? ae.dataset.id : null;
  renderMainInner();
  if (focusId) $(`#content [data-action="open-creator"][data-id="${CSS.escape(focusId)}"]`)?.focus({ preventScroll: true });
}
function renderMainInner() {
  document.body.dataset.view = S.view;
  renderSidebar();
  renderStats();
  renderBanner();
  const content = $('#content');
  $$('[data-action="set-layout"]').forEach((b) => { const on = b.dataset.v === S.prefs.layout; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', on); });
  $('#sort').value = S.prefs.sort;

  if (S.view === 'library') { renderLibrary(content); hydrate(content); return; }

  const list = filteredCreators();
  renderViewHead(list.length, list.length === 1 ? 'criador' : 'criadores');

  if (!S.creators.length) {
    content.innerHTML = emptyHTML({ title: 'Seu painel está vazio', text: 'Cole o link de um perfil do TikTok, Instagram, Facebook ou YouTube e a foto, o @ e o link entram sozinhos.' });
    return;
  }
  if (S.view === 'kanban') { renderKanban(content, list); hydrate(content); return; }
  if (!list.length) {
    content.innerHTML = S.view === 'followups'
      ? emptyHTML({ icon: 'check', title: 'Nenhum follow-up pendente', text: 'Defina a data do próximo follow-up na ficha do criador e ele aparece aqui no dia.', cta: false })
      : emptyHTML({ icon: 'search', title: 'Nada encontrado', text: 'Nenhum criador combina com a busca ou os filtros atuais.', cta: false });
    return;
  }
  if (S.prefs.layout === 'list') {
    content.innerHTML = `<div class="table-wrap card"><table class="table">
      <thead><tr><th>Criador</th><th>Status</th><th class="hide-sm">Nichos</th><th class="num">Seguidores</th><th class="num hide-sm">Vídeos</th><th class="hide-sm">Nota</th><th class="hide-sm">Follow-up</th><th></th></tr></thead>
      <tbody>${list.map(rowHTML).join('')}</tbody></table></div>`;
  } else {
    content.innerHTML = `<div class="grid">${list.map(cardHTML).join('')}</div>`;
  }
  hydrate(content);
}

function renderKanban(content, list) {
  content.innerHTML = `<div class="kanban">${STATUSES.map((s) => {
    const items = list.filter((c) => c.status === s.id);
    return `<section class="kcol s-${s.id}" data-drop="${s.id}" aria-label="${s.label}">
      <header class="kcol-head"><i class="dot"></i><span>${s.label}</span><em>${items.length}</em></header>
      <div class="kcol-body">${items.map((c) => `
        <article class="kcard" draggable="true" data-drag="${esc(c.id)}" data-action="open-creator" data-id="${esc(c.id)}" tabindex="0">
          ${avatarSlot(c, 'avatar-sm')}
          <div class="kcard-id"><b>${esc(c.displayName || c.username)}</b><small>${platIco(c.platform, 11)} ${fmtCount(c.followers)} · ${videoCount(c.id)} vídeos</small></div>
          ${c.favorite ? `<span class="kcard-fav">${ico('starFill', 12)}</span>` : ''}
          ${isDue(c) ? `<span class="due due-sm" title="Follow-up ${fmtDate(c.nextFollowUp)}">${ico('clock', 12)}</span>` : ''}
        </article>`).join('') || '<p class="kcol-empty">Arraste criadores para cá</p>'}</div>
    </section>`;
  }).join('')}</div>`;
}

function libraryVideos() {
  const f = S.filters; const q = norm(f.q);
  return S.videos.filter((v) => {
    const c = getCreator(v.creatorId); if (!c) return false;
    if (f.platform && c.platform !== f.platform) return false;
    if (f.niches.size) { const mine = new Set((c.niches || []).map(norm)); for (const n of f.niches) if (!mine.has(n)) return false; }
    if (f.videoTag && !(v.tags || []).some((t) => norm(t) === norm(f.videoTag))) return false;
    if (q) {
      const hay = norm([v.title, v.notes, v.product, ...(v.tags || []), c.username, c.displayName].join(' '));
      if (!q.split(/\s+/).every((w) => hay.includes(w.replace(/^@/, '')))) return false;
    }
    return true;
  }).sort((a, b) => b.createdAt - a.createdAt);
}

function vtileHTML(v, { showCreator = false, ctx = 'creator' } = {}) {
  const c = getCreator(v.creatorId);
  const thumb = v.thumbBlobId
    ? `<img data-blob="${esc(v.thumbBlobId)}" ${blobUrls.get(v.thumbBlobId) ? `src="${blobUrls.get(v.thumbBlobId)}"` : ''} alt="" data-hide-on-error>`
    : httpUrl(v.thumbUrl) ? `<img src="${esc(httpUrl(v.thumbUrl))}" alt="" loading="lazy" referrerpolicy="no-referrer" data-hide-on-error>` : '';
  const plat = v.blobId || v.fileMissing ? 'file' : (v.platform || 'web');
  return `
  <button class="vtile" data-action="open-video" data-vid="${esc(v.id)}" data-ctx="${ctx}" aria-label="Abrir vídeo ${esc(v.title || '')}">
    <span class="vthumb ${thumb ? '' : 'no-thumb'}">
      ${thumb}
      <span class="vthumb-ph">${platIco(plat === 'file' ? 'film' : plat, 26)}</span>
      <span class="vplay">${ico('playFill', 16)}</span>
      <span class="vbadges">${v.blobId ? `<span class="vbadge">${ico('paperclip', 11)}${fmtDuration(v.durationSec) || 'arquivo'}</span>` : v.fileMissing ? `<span class="vbadge">${ico('alert', 11)}sem arquivo</span>` : `<span class="vbadge">${ico('link', 11)}link</span>`}</span>
    </span>
    <span class="vinfo">
      <span class="vtitle">${esc(v.title || (v.blobId ? 'Sem título' : `Vídeo do ${{ tiktok: 'TikTok', instagram: 'Instagram', youtube: 'YouTube' }[v.platform] || 'link'}`))}</span>
      ${showCreator && c ? `<span class="vcreator">@${esc(c.username)}</span>` : ''}
      ${(v.tags || []).length ? `<span class="vtags">${v.tags.slice(0, 3).map((t) => '#' + esc(t)).join(' ')}</span>` : ''}
    </span>
  </button>`;
}

function renderLibrary(content) {
  const vids = libraryVideos();
  renderViewHead(vids.length, vids.length === 1 ? 'vídeo' : 'vídeos');
  const tags = allVideoTags();
  const tagBar = tags.length ? `<div class="chips chips-scroll lib-tags">
      <button class="chip chip-toggle ${!S.filters.videoTag ? 'is-on' : ''}" data-action="library-tag" data-v="">Todos</button>
      ${tags.map((t) => `<button class="chip chip-toggle ${norm(S.filters.videoTag) === norm(t.label) ? 'is-on' : ''}" data-action="library-tag" data-v="${esc(t.label)}">#${esc(t.label)}<small>${t.count}</small></button>`).join('')}
    </div>` : '';
  if (!S.videos.length) {
    content.innerHTML = emptyHTML({ icon: 'film', title: 'Nenhum vídeo ainda', text: 'Abra um criador e use a aba Vídeos para enviar arquivos ou salvar links de vídeos de referência.', cta: false });
    return;
  }
  content.innerHTML = tagBar + (vids.length
    ? `<div class="vgrid vgrid-lib">${vids.map((v) => vtileHTML(v, { showCreator: true, ctx: 'library' })).join('')}</div>`
    : emptyHTML({ icon: 'search', title: 'Nada encontrado', text: 'Nenhum vídeo combina com a busca ou os filtros.', cta: false }));
}

function renderBanner() {
  const el = $('#banner');
  const last = S.prefs.lastBackup;
  const need = !S.bannerDismissed && S.creators.length >= 3 && (!last || Date.now() - last > 7 * DAY);
  el.innerHTML = need ? `<div class="banner">${ico('database', 16)}<span>${last ? `Último backup em ${fmtDate(new Date(last).toISOString())}.` : 'Você ainda não fez backup.'} Exporte uma cópia de vez em quando.</span>
    <button class="btn btn-ghost btn-sm" data-action="export">Fazer backup</button><button class="btn btn-icon btn-sm" data-action="dismiss-banner" aria-label="Fechar aviso">${ico('x', 14)}</button></div>` : '';
}

function renderAll() { renderMain(); updateStorage(); }

/* ---------------- Gaveta do criador ---------------- */
// c.notes é atualizado a cada tecla; só a gravação no banco espera 500 ms
const saveNotes = debounce((c) => saveCreator(c, { silent: true }), 500);

const profileAttempts = new Set();
function openDrawer(id, tab) {
  const c = getCreator(id); if (!c) return;
  const incomplete = c.platform === 'facebook'
    ? !c.displayName || !c.facebookPhoto || c.followers == null || !c.category || c.following == null
    : c.platform === 'instagram' && (c.followers == null || !c.instagramPhoto || c.following == null || !c.bio || !c.bioLink)
  if (incomplete && !profileAttempts.has(id)) {
    profileAttempts.add(id);
    readPublicProfile(c.platform, c.username).then(async data => {
      const current = getCreator(id);
      if (!current || current.handleKey !== c.handleKey) return;
      const missing = Object.entries(data).filter(([key, value]) =>
        value != null && value !== '' && (current[key] == null || current[key] === ''));
      if (!missing.length) return;
      await saveCreator({ ...current, ...Object.fromEntries(missing) }, { silent: true, touch: false });
      renderMain();
      if (S.openId === id) {
        for (const [field, value] of missing) {
          const input = document.querySelector('#drawer [data-field="' + field + '"]');
          if (input && !input.value && document.activeElement !== input) input.value = value;
        }
        if (S.drawerTab === 'videos') renderDrawer();
      }
    }).catch(() => profileAttempts.delete(id));
  }
  S.openId = id;
  if (tab) S.drawerTab = tab;
  const root = $('#drawer-root');
  root.hidden = false;
  root._prevFocus = document.activeElement;
  renderDrawer();
  document.body.classList.add('no-scroll');
  requestAnimationFrame(() => root.classList.add('is-open'));
  setTimeout(() => $('#drawer .drawer-close')?.focus(), 60);
}
function closeDrawer() {
  if (!S.openId) return;
  // Tirar o foco dispara o "change" do campo em edição enquanto a gaveta ainda sabe qual criador está aberto
  const ae = document.activeElement;
  if (ae && ae !== document.body && $('#drawer').contains(ae)) ae.blur();
  saveNotes.flush();
  const closedId = S.openId;
  S.openId = null;
  const root = $('#drawer-root');
  root.classList.remove('is-open');
  setTimeout(() => {
    if (!S.openId) { root.hidden = true; $('#drawer').innerHTML = ''; }
    if (!$('#modal-root').children.length) document.body.classList.remove('no-scroll');
  }, 260);
  renderMain();
  // o card foi recriado: devolve o foco ao card novo do mesmo criador
  const back = $(`#content [data-id="${CSS.escape(closedId)}"][data-action="open-creator"]`) || (document.contains(root._prevFocus) ? root._prevFocus : null);
  back?.focus?.({ preventScroll: true });
}

function renderDrawer() {
  const c = getCreator(S.openId);
  const d = $('#drawer');
  if (!c) { closeDrawer(); return; }
  saveNotes.flush();
  const vids = videosOf(c.id);
  const tabs = [['videos', 'Vídeos', vids.length], ['info', 'Informações', null], ['history', 'Histórico', null]];
  const scroll = $('.drawer-body', d)?.scrollTop || 0;
  d.setAttribute('aria-label', `Criador @${c.username}`);
  d.innerHTML = `
    <header class="drawer-head">
      <div class="dh-bar">
        <span class="badge plat">${platIco(c.platform, 13)}${PLATFORMS[c.platform].label}</span>
        <button class="btn btn-icon drawer-close" data-action="close-drawer" aria-label="Fechar">${ico('x')}</button>
      </div>
      <div class="dh-profile">
        <div class="dh-avatar">${avatarSlot(c, 'avatar-xl')}
          <div class="dh-avatar-actions">
            <button class="btn btn-icon btn-sm" data-action="change-photo" title="Trocar foto" aria-label="Trocar foto">${ico('image', 14)}</button>
            <button class="btn btn-icon btn-sm" data-action="reload-photo" title="Buscar foto de novo" aria-label="Buscar foto de novo">${ico('refresh', 14)}</button>
          </div>
        </div>
        <div class="dh-id">
          <h2>${esc(c.displayName || c.username)}</h2>
          <p class="muted">@${esc(c.username)} · ${esc(TIPO[c.tipo]?.label || '')}</p>
          <div class="dh-rate" role="group" aria-label="Nota">
            ${[1, 2, 3, 4, 5].map((i) => `<button class="star-btn ${i <= (c.rating || 0) ? 'on' : ''}" data-action="rate" data-v="${i}" aria-label="Nota ${i}">${ico(i <= (c.rating || 0) ? 'starFill' : 'star', 17)}</button>`).join('')}
          </div>
        </div>
      </div>
      <div class="dh-actions">
        <a class="btn btn-primary" href="${esc(profileUrl(c))}" target="_blank" rel="noopener noreferrer">${ico('external', 16)}Abrir perfil</a>
        <button class="btn btn-ghost" data-action="copy-handle" data-id="${esc(c.id)}">${ico('copy', 16)}Copiar @</button>
        <button class="btn btn-icon fav ${c.favorite ? 'is-on' : ''}" data-action="toggle-fav" data-id="${esc(c.id)}" aria-label="Favorito" aria-pressed="${!!c.favorite}" title="Favorito">${ico(c.favorite ? 'starFill' : 'star')}</button>
        <button class="btn btn-icon btn-danger-ghost" data-action="delete-creator" aria-label="Excluir criador" title="Excluir criador">${ico('trash')}</button>
      </div>
      <label class="field status-field"><span class="label">Status no pipeline</span>
        <select class="input select" data-dfield="status">${STATUSES.map((s) => `<option value="${s.id}" ${c.status === s.id ? 'selected' : ''}>${s.label}</option>`).join('')}</select>
      </label>
      <nav class="tabs" role="tablist">${tabs.map(([id, l, n]) => `<button class="tab ${S.drawerTab === id ? 'is-active' : ''}" role="tab" aria-selected="${S.drawerTab === id}" data-action="drawer-tab" data-tab="${id}">${l}${n != null ? `<em>${n}</em>` : ''}</button>`).join('')}</nav>
    </header>
    <div class="drawer-body">${S.drawerTab === 'videos' ? drawerVideos(c, vids) : S.drawerTab === 'info' ? drawerInfo(c) : drawerHistory(c)}</div>`;
  if (S.drawerTab === 'info') bindInfo(c);
  if (S.drawerTab === 'videos') bindVideoAdd(c);
  hydrate(d);
  $('.drawer-body', d).scrollTop = scroll;
}

function drawerVideos(c, vids) {
  const m = S.addVideoMode;
  return `
  <section class="add-video card">
    <div class="seg" role="group" aria-label="Como adicionar">
      <button class="seg-btn ${m === 'upload' ? 'is-on' : ''}" data-action="video-mode" data-v="upload">${ico('upload', 15)}Enviar arquivo</button>
      <button class="seg-btn ${m === 'link' ? 'is-on' : ''}" data-action="video-mode" data-v="link">${ico('link', 15)}Salvar link</button>
    </div>
    ${m === 'upload' ? `
      <label class="dropzone" id="dropzone">
        <input type="file" accept="video/*,.mov,.mp4,.webm,.m4v" multiple hidden id="video-file">
        ${ico('upload', 22)}
        <b>Arraste vídeos aqui ou clique para escolher</b>
        <span class="muted small">MP4, MOV ou WEBM · ficam salvos na sua conta</span>
      </label>` : `
      <form class="link-form" id="link-form">
        <input class="input" name="url" placeholder="Link do vídeo (TikTok, Instagram, YouTube)" required autocomplete="off">
        <input class="input" name="title" placeholder="Título ou ideia (opcional)" autocomplete="off">
        <button class="btn btn-primary" type="submit">${ico('plus', 16)}Salvar</button>
      </form>
      <p class="muted small hint">Para guardar o arquivo, baixe o vídeo com o app que você já usa e depois clique em <b>Anexar arquivo</b> dentro do vídeo salvo.</p>`}
  </section>
  ${vids.length ? `<div class="vgrid">${vids.map((v) => vtileHTML(v)).join('')}</div>`
    : `<div class="empty empty-sm"><div class="empty-ring">${ico('film', 22)}</div><p>Nenhum vídeo de @${esc(c.username)} ainda.</p></div>`}`;
}

function bindVideoAdd(c) {
  const dz = $('#dropzone');
  if (dz) {
    const input = $('#video-file');
    input.addEventListener('change', () => { addFileVideos(c, input.files); input.value = ''; });
    ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('is-over'); }));
    ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('is-over'); }));
    dz.addEventListener('drop', (e) => addFileVideos(c, e.dataTransfer?.files));
  }
  const form = $('#link-form');
  if (form) form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const url = form.url.value.trim(); if (!url) return;
    const v = await addLinkVideo(c, url, form.title.value.trim());
    if (v) { toast('Link salvo', 'ok'); }
  });
}

function drawerInfo(c) {
  const opt = (arr, cur) => arr.map((x) => `<option value="${x.id}" ${cur === x.id ? 'selected' : ''}>${x.label}</option>`).join('');
  return `
  <form class="info-form" onsubmit="return false">
    <div class="form-grid">
      <label class="field"><span class="label">Usuário (@)</span><input class="input mono" data-field="username" value="${esc(c.username)}" autocomplete="off" spellcheck="false"></label>
      <label class="field"><span class="label">Rede</span><select class="input select" data-field="platform">${Object.entries(PLATFORMS).map(([id, p]) => `<option value="${id}" ${c.platform === id ? 'selected' : ''}>${p.label}</option>`).join('')}</select></label>
      <label class="field span-2"><span class="label">Nome de exibição</span><input class="input" data-field="displayName" value="${esc(c.displayName)}" placeholder="Ex.: Ana Beleza" autocomplete="off"></label>
      <label class="field"><span class="label">Tipo</span><select class="input select" data-field="tipo">${opt(TIPOS, c.tipo)}</select></label>
      <label class="field"><span class="label">Contato (WhatsApp / e-mail)</span><input class="input" data-field="contact" value="${esc(c.contact)}" placeholder="—" autocomplete="off"></label>
      <div class="field span-2"><span class="label">Nichos</span><div class="input chips-host" id="niches-input"></div></div>
      <label class="field"><span class="label">Seguidores</span><input class="input" data-field="followers" data-count value="${c.followers != null ? esc(fmtCount(c.followers)) : ''}" placeholder="Ex.: 12,5 mil" autocomplete="off" inputmode="decimal"></label>
      ${['tiktok', 'instagram'].includes(c.platform) ? `
        <label class="field"><span class="label">Seguindo</span><input class="input" data-field="following" data-count value="${esc(c.following ?? '')}"></label>
        ${c.platform === 'instagram'
          ? `<label class="field"><span class="label">Posts</span><input class="input" data-field="posts" data-count value="${esc(c.posts ?? '')}"></label>
             <label class="field"><span class="label">Categoria</span><input class="input" data-field="category" value="${esc(c.category || '')}"></label>
             <label class="field span-2"><span class="label">Link da bio</span><input class="input" type="url" data-field="bioLink" placeholder="https://…" value="${esc(c.bioLink || '')}"></label>`
          : `<label class="field"><span class="label">Curtidas</span><input class="input" data-field="likes" data-count value="${esc(c.likes ?? '')}"></label>`}
        <label class="field span-2"><span class="label">Bio</span><textarea class="input textarea" data-field="bio">${esc(c.bio || '')}</textarea></label>
        <button type="button" class="btn btn-ghost" data-action="refresh-public-profile">Buscar dados públicos · ${PLATFORMS[c.platform].label}</button>
      ` : ''}
      ${c.platform === 'youtube' ? `<label class="field"><span class="label">Vídeos publicados</span><input class="input" data-field="posts" data-count value="${esc(c.posts ?? '')}"></label><label class="field span-2"><span class="label">Descrição do canal</span><textarea class="input textarea" data-field="bio">${esc(c.bio || '')}</textarea></label><button type="button" class="btn btn-ghost" data-action="refresh-public-profile">Atualizar dados do YouTube</button>` : ''}
      ${c.platform === 'facebook' ? `
        <label class="field"><span class="label">Seguindo</span><input class="input" data-field="following" data-count value="${esc(c.following ?? '')}" inputmode="decimal"></label>
        <label class="field"><span class="label">Categoria</span><input class="input" data-field="category" value="${esc(c.category || '')}"></label>
        <button type="button" class="btn btn-ghost" data-action="refresh-public-profile">Buscar dados públicos do Facebook</button>
      ` : ''}
      <label class="field"><span class="label">Média de views</span><input class="input" data-field="avgViews" data-count value="${c.avgViews != null ? esc(fmtCount(c.avgViews)) : ''}" placeholder="Ex.: 40 mil" autocomplete="off" inputmode="decimal"></label>
      <div class="field span-2"><span class="label">Produtos que vende</span><div class="input chips-host" id="products-input"></div></div>
      <label class="field"><span class="label">Próximo follow-up</span><input class="input" type="date" data-field="nextFollowUp" value="${esc(c.nextFollowUp)}"></label>
      <label class="field"><span class="label">Último contato</span><input class="input" type="date" data-field="lastContact" value="${esc(c.lastContact)}"></label>
      <label class="field span-2"><span class="label">Anotações</span><textarea class="input textarea" data-field="notes" rows="6" placeholder="O que esse criador faz bem? Ganchos, formatos, horários, como abordar…">${esc(c.notes)}</textarea></label>
    </div>
    <p class="muted small saved-hint">${ico('check', 13)} Salvo automaticamente</p>
  </form>`;
}

function bindInfo(c) {
  chipsInput($('#niches-input'), c.niches, {
    placeholder: 'Ex.: skincare, casa, moda fitness', suggestions: allNiches().map((n) => n.label),
    onChange: async (v) => { c.niches = v; await saveCreator(c, { silent: true }); renderMain(); },
  });
  chipsInput($('#products-input'), c.products, {
    placeholder: 'Ex.: sérum vitamina C', suggestions: allProducts(),
    onChange: async (v) => { c.products = v; await saveCreator(c, { silent: true }); renderMain(); },
  });
  const notes = $('#drawer [data-field="notes"]');
  notes.addEventListener('input', () => { c.notes = notes.value; saveNotes(c); });
}

function drawerHistory(c) {
  const h = [...(c.statusHistory || [])].reverse();
  return `
  <ol class="timeline">
    ${h.map((e, i) => `<li class="${i === 0 ? 'is-current' : ''}"><i class="dot s-${esc(e.status)}"></i><div><b>${esc(STATUS[e.status]?.label || e.status)}</b><span class="muted small">${fmtDateTime(e.at)}</span></div></li>`).join('')}
  </ol>
  <dl class="meta-list">
    <div><dt>Adicionado em</dt><dd>${fmtDateTime(c.createdAt)}</dd></div>
    <div><dt>Última alteração</dt><dd>${fmtDateTime(c.updatedAt)}</dd></div>
    ${httpUrl(c.sourceUrl) ? `<div><dt>Link original</dt><dd><a href="${esc(safeHref(c.sourceUrl))}" target="_blank" rel="noopener noreferrer">${esc(c.sourceUrl)}</a></dd></div>` : ''}
  </dl>`;
}

/** Corrige o @ ou a rede do criador sem perder vídeos e anotações */
async function changeIdentity(c, input) {
  const form = input.closest('.info-form');
  const username = $('[data-field="username"]', form).value.trim().replace(/^@/, '').toLowerCase();
  const platform = $('[data-field="platform"]', form).value;
  const revert = () => { $('[data-field="username"]', form).value = c.username; $('[data-field="platform"]', form).value = c.platform; };
  if (!(platform === 'youtube' ? /^[\p{L}\p{M}\p{N}._-]{1,30}$/u : /^[\w.]{1,40}$/).test(username) || !PLATFORMS[platform]) { toast('Usuário inválido. Use letras, números, ponto e _.', 'warn'); revert(); return; }
  const key = handleKey(platform, username);
  if (key === c.handleKey) { $('[data-field="username"]', form).value = username; return; }
  if (S.creators.some((x) => x.handleKey === key && x.id !== c.id)) { toast(`@${username} já está no painel.`, 'warn'); revert(); return; }
  const oldBlob = c.avatarMode === 'cached' ? c.avatarBlobId : null;
  Object.assign(c, { username, platform, handleKey: key, profileUrl: PLATFORMS[platform].profile(username) });
  if (c.avatarMode !== 'custom') { c.avatarMode = 'unavatar'; c.avatarBlobId = null; c._triedCache = false; }
  try { await saveCreator(c, { drawer: true }); }
  catch (e) { console.error(e); toast('Não foi possível salvar.', 'error'); return; }
  if (oldBlob) { dropBlobUrl(oldBlob); store.del('blobs', oldBlob).catch(() => {}); }
  toast(`Agora é @${username} no ${PLATFORMS[platform].label}`, 'ok');
  cacheAvatar(c).then((ok) => ok && refreshAvatars(c.id));
}

async function changePhoto(c) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = async () => {
    const f = inp.files?.[0]; if (!f) return;
    try {
      const b = await resizeImage(f);
      const id = uid(); await store.put('blobs', { id, blob: b });
      const old = c.avatarBlobId;
      c.avatarBlobId = id; c.avatarMode = 'custom';
      if (old) { dropBlobUrl(old); store.del('blobs', old).catch(() => {}); }
      await blobUrl(id);
      await saveCreator(c, { drawer: true });
      toast('Foto atualizada', 'ok');
    } catch (e) { toast(e.message || 'Não foi possível usar essa imagem.', 'error'); }
  };
  inp.click();
}

async function reloadPhoto(c) {
  const t = toast('Buscando foto…', 'info', 0);
  failedAvatars.delete(c.handleKey);
  const prevMode = c.avatarMode;
  c.avatarMode = 'unavatar';
  const ok = await cacheAvatar(c, true);
  t.dismiss();
  if (ok) { toast('Foto atualizada', 'ok'); renderMain(); renderDrawer(); return; }
  // Falhou e já existe uma foto guardada: mantém a foto atual
  if (c.avatarBlobId) { c.avatarMode = prevMode === 'custom' ? 'custom' : 'cached'; await saveCreator(c, { silent: true, touch: false }); toast('Não foi possível buscar a foto agora. A foto atual foi mantida.', 'warn'); return; }
  // Sem foto guardada: tenta carregar a imagem direto (com cache-buster)
  if (c.avatarMode === 'initials' && !failedAvatars.has(c.handleKey)) c.avatarMode = 'unavatar';
  c.avatarBust = Date.now();
  await saveCreator(c, { drawer: true });
  toast(failedAvatars.has(c.handleKey) ? 'Foto não encontrada. Use “Trocar foto” para enviar uma.' : 'Tentando de novo…', failedAvatars.has(c.handleKey) ? 'warn' : 'info');
}

/* ---------------- Visualizador de vídeo ---------------- */
let viewer = null; // { layer, ids, index, objUrl }
function openViewer(vid, ctx) {
  const v = S.videos.find((x) => x.id === vid); if (!v) return;
  const ids = ctx === 'library' ? libraryVideos().map((x) => x.id) : videosOf(v.creatorId).map((x) => x.id);
  if (viewer) closeModal(viewer.layer);
  const layer = openModal('<div class="viewer" id="viewer"></div>', { cls: 'modal-video', label: 'Vídeo', onClose: () => { releaseViewer(); viewer = null; } });
  viewer = { layer, ids, index: Math.max(0, ids.indexOf(vid)), objUrl: null };
  renderViewer();
}
function releaseViewer() {
  if (viewer?.objUrl) { URL.revokeObjectURL(viewer.objUrl); viewer.objUrl = null; }
  const vEl = viewer && $('video', viewer.layer); if (vEl) { vEl.pause(); vEl.removeAttribute('src'); vEl.load(); }
}
async function renderViewer() {
  if (!viewer) return;
  const token = (viewer.token = (viewer.token || 0) + 1); // ignora renderizações antigas (cliques rápidos)
  releaseViewer();
  const v = S.videos.find((x) => x.id === viewer.ids[viewer.index]);
  if (!v) { closeModal(viewer.layer); return; }
  const c = getCreator(v.creatorId);
  const el = $('#viewer', viewer.layer);
  const n = viewer.ids.length;
  const vUrl = httpUrl(v.url);
  const embed = httpUrl(v.embedUrl) && /^https:\/\/www\.(tiktok|instagram|youtube)\.com\//.test(v.embedUrl) ? v.embedUrl : '';
  let stage = '';
  if (v.blobId) {
    const rec = await store.get('blobs', v.blobId);
    if (!viewer || viewer.token !== token) return;
    if (rec?.blob) { viewer.objUrl = URL.createObjectURL(rec.blob); stage = `<video class="player" src="${viewer.objUrl}" controls autoplay playsinline></video><div class="player-error" hidden>${ico('alert', 22)}<p>Este navegador não consegue reproduzir esse formato. Converta para MP4 (H.264) ou baixe o arquivo.</p></div>`; }
  }
  const missing = (v.blobId && !stage) || v.fileMissing;
  if (!stage && embed) {
    stage = `<iframe class="player player-embed ${embed.includes('tiktok.com') ? 'player-tiktok' : ''}" src="${esc(embed)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" title="Vídeo incorporado"></iframe>`;
  }
  if (!stage && missing) stage = `<div class="stage-fallback">${ico('alert', 26)}<p>O arquivo deste vídeo não está na sua conta (o backup foi feito sem vídeos). Use <b>Anexar arquivo</b> para colocar de novo.</p>${vUrl ? `<a class="btn btn-ghost" href="${esc(vUrl)}" target="_blank" rel="noopener noreferrer">${ico('external', 16)}Abrir original</a>` : ''}</div>`;
  if (!stage) stage = `<div class="stage-fallback">${platIco(v.platform || 'web', 28)}<p>Não dá para tocar este link aqui dentro.</p>${vUrl ? `<a class="btn btn-primary" href="${esc(vUrl)}" target="_blank" rel="noopener noreferrer">${ico('external', 16)}Abrir vídeo</a>` : ''}</div>`;

  el.innerHTML = `
    <div class="viewer-stage">${stage}
      ${n > 1 ? `<button class="btn btn-icon nav-prev" data-v="prev" aria-label="Vídeo anterior" ${viewer.index === 0 ? 'disabled' : ''}>${ico('chevL')}</button>
      <button class="btn btn-icon nav-next" data-v="next" aria-label="Próximo vídeo" ${viewer.index >= n - 1 ? 'disabled' : ''}>${ico('chevR')}</button>` : ''}
    </div>
    <aside class="viewer-side">
      <div class="vs-head">
        ${c ? `<button class="vs-creator" data-v="creator">${avatarSlot(c, 'avatar-sm')}<span><b>@${esc(c.username)}</b><small>${n > 1 ? `${viewer.index + 1} de ${n}` : PLATFORMS[c.platform].label}</small></span></button>` : '<span></span>'}
        <button class="btn btn-icon" data-close aria-label="Fechar">${ico('x')}</button>
      </div>
      <label class="field"><span class="label">Título / ideia</span><input class="input" data-vf="title" value="${esc(v.title)}" autocomplete="off"></label>
      <div class="field"><span class="label">Tags do vídeo</span><div class="input chips-host" id="vtags"></div></div>
      <label class="field"><span class="label">Produto</span><input class="input" data-vf="product" value="${esc(v.product)}" list="dl-products" autocomplete="off" placeholder="Qual produto aparece?"></label>
      <datalist id="dl-products">${allProducts().map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
      <label class="field grow"><span class="label">Por que funciona?</span><textarea class="input textarea" data-vf="notes" rows="5" placeholder="Gancho dos 3 primeiros segundos, formato, CTA, música…">${esc(v.notes)}</textarea></label>
      <div class="vs-actions">
        ${vUrl ? `<a class="btn btn-ghost btn-sm" href="${esc(vUrl)}" target="_blank" rel="noopener noreferrer">${ico('external', 15)}Abrir original</a><button class="btn btn-ghost btn-sm" data-v="copy">${ico('copy', 15)}Copiar link</button>` : ''}
        ${v.blobId ? `<button class="btn btn-ghost btn-sm" data-v="download">${ico('download', 15)}Baixar arquivo</button>` : ''}
        <button class="btn btn-ghost btn-sm" data-v="attach">${ico('paperclip', 15)}${v.blobId ? 'Trocar arquivo' : 'Anexar arquivo'}</button>
        <button class="btn btn-ghost btn-sm btn-danger-ghost" data-v="delete">${ico('trash', 15)}Excluir</button>
      </div>
      ${v.blobId ? `<p class="muted small">${esc(v.fileName || '')} · ${fmtBytes(v.sizeBytes)}${v.durationSec ? ' · ' + fmtDuration(v.durationSec) : ''}</p>` : ''}
    </aside>`;
  const player = $('video.player', el);
  if (player) player.addEventListener('error', () => { $('.player-error', el).hidden = false; player.hidden = true; });
  const saveV = debounce(async () => { await store.put('videos', v); renderMain(); }, 400);
  $$('[data-vf]', el).forEach((inp) => inp.addEventListener('input', () => { v[inp.dataset.vf] = inp.value; saveV(); }));
  chipsInput($('#vtags', el), v.tags, {
    placeholder: 'gancho, unboxing, antes/depois', suggestions: allVideoTags().map((t) => t.label),
    onChange: async (vals) => { v.tags = vals; await store.put('videos', v); renderMain(); },
  });
  hydrate(el);
  el.onclick = async (e) => {
    const b = e.target.closest('[data-v]'); if (!b) return;
    const act = b.dataset.v;
    if (act === 'prev' && viewer.index > 0) { saveV.flush(); viewer.index--; renderViewer(); }
    else if (act === 'next' && viewer.index < viewer.ids.length - 1) { saveV.flush(); viewer.index++; renderViewer(); }
    else if (act === 'creator' && c) { closeModal(viewer.layer); openDrawer(c.id, 'videos'); }
    else if (act === 'copy') { if (await copyText(v.url)) toast('Link copiado'); }
    else if (act === 'download') {
      const rec = await store.get('blobs', v.blobId);
      if (rec?.blob) { const ext = (v.fileName || '').split('.').pop() || 'mp4'; downloadBlob(rec.blob, `${safeName(c?.username)}-${safeName(v.title || v.id)}.${ext}`); }
    } else if (act === 'attach') attachFile(v);
    else if (act === 'delete') { if (await deleteVideo(v)) { viewer.ids = viewer.ids.filter((x) => x !== v.id); viewer.index = Math.min(viewer.index, viewer.ids.length - 1); if (!viewer.ids.length) closeModal(viewer.layer); else renderViewer(); } }
  };
}

function attachFile(v) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'video/*,.mov,.mp4,.webm,.m4v';
  inp.onchange = async () => {
    const f = inp.files?.[0]; if (!f) return;
    if (!looksLikeVideo(f)) { toast('Escolha um arquivo de vídeo.', 'warn'); return; }
    const t = toast('Salvando arquivo…', 'info', 0);
    const written = [];
    try {
      const info = await inspectVideo(f);
      if (!S.videos.includes(v)) return; // excluído enquanto processava
      const blobId = uid(); await store.put('blobs', { id: blobId, blob: f }); written.push(blobId);
      const oldBlob = v.blobId; const oldThumb = v.thumbBlobId;
      let thumbBlobId = oldThumb;
      if (info.thumb) { thumbBlobId = uid(); await store.put('blobs', { id: thumbBlobId, blob: info.thumb }); written.push(thumbBlobId); }
      Object.assign(v, { blobId, thumbBlobId, mimeType: f.type, sizeBytes: f.size, fileName: f.name, durationSec: info.duration || null, playable: info.playable, fileMissing: false });
      written.length = 0;
      if (!v.title) v.title = f.name.replace(/\.[^.]+$/, '');
      await store.put('videos', v);
      await store.delMany('blobs', [oldBlob, thumbBlobId !== oldThumb ? oldThumb : null]);
      if (thumbBlobId !== oldThumb) dropBlobUrl(oldThumb);
      toast('Arquivo anexado', 'ok');
      renderMain(); if (S.openId === v.creatorId) renderDrawer(); renderViewer(); updateStorage();
    } catch (e) {
      store.delMany('blobs', written).catch(() => {});
      toast(isQuota(e) ? 'Sem espaço no navegador.' : 'Erro ao salvar o arquivo.', 'error');
    } finally { t.dismiss(); }
  };
  inp.click();
}

/* ---------------- Adicionar criador ---------------- */
function openAddModal(prefill = '') {
  const st = { mode: 'single', platform: S.prefs.lastPlatform || 'tiktok', parsed: { empty: true }, tipo: 'referencia', status: 'novo', niches: [], bulk: [] , saveVideo: true, resolving: false };
  const layer = openModal(`
    <div class="modal-head">
      <div><h2>Adicionar criador</h2><p class="muted small">Cole o link do perfil — a foto e o @ vêm sozinhos.</p></div>
      <button class="btn btn-icon" data-close aria-label="Fechar">${ico('x')}</button>
    </div>
    <div class="modal-body">
      <div class="tabs tabs-inline" role="tablist">
        <button class="tab is-active" data-m="mode" data-v="single" role="tab">Um perfil</button>
        <button class="tab" data-m="mode" data-v="bulk" role="tab">Vários de uma vez</button>
      </div>
      <div data-pane="single">
        <div class="paste-box">
          ${ico('link', 18)}
          <input class="input input-lg" id="add-link" placeholder="Link de perfil ou @usuario" autocomplete="off" spellcheck="false" autofocus>
        </div>
        <div class="seg seg-sm" role="group" aria-label="Rede do @" id="add-plat">
          <button class="seg-btn" data-m="plat" data-v="tiktok">${ico('tiktok', 14)}TikTok</button>
          <button class="seg-btn" data-m="plat" data-v="instagram">${ico('instagram', 14)}Instagram</button>
          <button class="seg-btn" data-m="plat" data-v="facebook">${ico('facebook', 14)}Facebook</button>
          <button class="seg-btn" data-m="plat" data-v="youtube">${ico('youtube', 14)}YouTube</button>
        </div>
        <div class="manual-handle" id="manual-handle" hidden>
          <label class="field"><span class="label">@ do criador</span><input class="input" id="add-handle" placeholder="@usuario" autocomplete="off" spellcheck="false"></label>
          <button class="btn btn-ghost btn-sm" type="button" id="open-short" hidden>${ico('external', 14)}Abrir link</button>
        </div>
        <div class="preview" id="add-preview" aria-live="polite"></div>
      </div>
      <div data-pane="bulk" hidden>
        <textarea class="input textarea" id="bulk-text" rows="6" placeholder="Cole vários links ou @, um por linha" spellcheck="false"></textarea>
        <div class="bulk-list" id="bulk-list"></div>
      </div>
      <div class="quick-fields">
        <label class="field"><span class="label">Tipo</span><select class="input select" id="add-tipo">${TIPOS.map((t) => `<option value="${t.id}">${t.label}</option>`).join('')}</select></label>
        <label class="field"><span class="label">Status</span><select class="input select" id="add-status">${STATUSES.map((s) => `<option value="${s.id}">${s.label}</option>`).join('')}</select></label>
        <div class="field span-2"><span class="label">Nichos</span><div class="input chips-host" id="add-niches"></div></div>
      </div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancelar</button>
      <button class="btn btn-ghost" id="add-save" disabled>Salvar</button>
      <button class="btn btn-primary" id="add-save-open" disabled>Salvar e abrir</button>
    </div>`, { cls: 'modal-add', label: 'Adicionar criador' });

  const linkIn = $('#add-link', layer), handleIn = $('#add-handle', layer), prev = $('#add-preview', layer);
  const btnSave = $('#add-save', layer), btnOpen = $('#add-save-open', layer);
  chipsInput($('#add-niches', layer), [], { placeholder: 'skincare, casa…', suggestions: allNiches().map((n) => n.label), onChange: (v) => { st.niches = v; } });

  function setPlat(p) {
    st.platform = p;
    $$('#add-plat .seg-btn', layer).forEach((b) => { const on = b.dataset.v === p; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', on); });
  }
  setPlat(st.platform);

  function effective() {
    const p = st.parsed;
    if (!p || p.empty || p.error) return null;
    if (p.username) return p;
    const h = handleIn.value.trim().replace(/^@/, '').toLowerCase();
    if ((p.needHandle || p.shortLink) && /^[\w.]{1,40}$/.test(h)) return { ...p, username: h };
    return null;
  }

  function renderPreview() {
    const p = st.parsed;
    const platLocked = p && !p.empty && !p.plain && p.platform;
    $$('#add-plat .seg-btn', layer).forEach((b) => { b.disabled = !!platLocked && b.dataset.v !== p.platform; });
    if (platLocked) setPlat(p.platform);
    const needH = p && (p.needHandle || (p.shortLink && !p.username));
    $('#manual-handle', layer).hidden = !needH;
    $('#open-short', layer).hidden = !(p && p.shortLink);
    const e = effective();
    btnSave.disabled = btnOpen.disabled = true;
    if (!p || p.empty) {
      prev.innerHTML = `<div class="preview-empty"><div class="avatar avatar-xl avatar-ghost">${ico('users', 26)}</div><p class="muted">A prévia do criador aparece aqui.</p></div>`;
      return;
    }
    if (p.error) { prev.innerHTML = `<div class="notice notice-warn">${ico('alert', 16)}<span>${esc(p.error)}</span></div>`; return; }
    if (st.resolving) { prev.innerHTML = `<div class="preview-card"><span class="avatar avatar-xl skeleton"></span><div class="grow"><span class="skeleton sk-line"></span><span class="skeleton sk-line short"></span></div></div><p class="muted small">Lendo link curto…</p>`; return; }
    if (!e) {
      prev.innerHTML = `<div class="notice">${ico('info', 16)}<span>${esc(p.note || (p.shortLink ? 'Link curto do TikTok: não consegui descobrir o perfil. Abra o link, copie o endereço completo (com @) ou digite o @ acima.' : 'Digite o @ do criador.'))}</span></div>`;
      return;
    }
    const key = handleKey(e.platform, e.username);
    const dup = S.creators.find((c) => c.handleKey === key);
    const details = st.publicProfile?.key === key ? st.publicProfile.data : null;
    const fake = { id: 'preview', platform: e.platform, username: e.username, handleKey: key, avatarMode: 'unavatar', displayName: '', instagramPhoto: details?.instagramPhoto, facebookPhoto: details?.facebookPhoto };
    prev.innerHTML = `
      <div class="preview-card ${dup ? 'is-dup' : ''}">
        ${avatarHTML(dup || fake, 'avatar-xl')}
        <div class="grow">
          ${details?.displayName ? `<b>${esc(details.displayName)}</b>` : ''}
          <b class="pv-handle">@${esc(e.username)}</b>
          ${details ? `<p class="muted small">${[[details.followers, e.platform === 'youtube' ? 'inscritos' : 'seguidores'], [details.following, 'seguindo'], [details.likes, 'curtidas'], [details.posts, e.platform === 'youtube' ? 'vídeos' : 'posts']].filter(([value]) => value != null).map(([value, label]) => esc(fmtCount(value)) + ' ' + label).join(' · ')}</p>` : ''}
          ${details?.category ? `<p>${esc(details.category)}</p>` : ''}
          ${details?.bioLink ? `<a class="small" href="${esc(details.bioLink)}" target="_blank" rel="noopener noreferrer">Link da bio</a>` : ''}
          ${details?.bio ? `<p>${esc(details.bio)}</p>` : ''}
          <span class="muted small">${platIco(e.platform, 13)} ${PLATFORMS[e.platform].label}</span>
          <a class="small" href="${esc(PLATFORMS[e.platform].profile(e.username))}" target="_blank" rel="noopener noreferrer">${ico('external', 12)} ver perfil</a>
        </div>
      </div>
      ${dup ? `<div class="notice notice-warn">${ico('alert', 16)}<span>Esse criador já está no painel.</span><button class="btn btn-ghost btn-sm" data-m="see-dup" data-id="${esc(dup.id)}">Ver criador</button></div>` : ''}
      ${!dup && e.videoUrl ? `<label class="check"><input type="checkbox" id="add-savevideo" ${st.saveVideo ? 'checked' : ''}><span>Salvar também o vídeo deste link</span></label>` : ''}`;
    btnSave.disabled = btnOpen.disabled = !!dup;
  }

  let resolveSeq = 0;
  const resolve = debounce(async () => {
    const seq = ++resolveSeq;
    const p = parseProfileInput(linkIn.value, st.platform);
    st.parsed = p;
    if (p.shortLink) {
      st.resolving = true; renderPreview();
      const data = await tiktokOEmbed(p.sourceUrl);
      if (seq !== resolveSeq) return;
      st.resolving = false;
      const user = data?.author_unique_id || (data?.author_url || '').split('@')[1];
      if (user) {
        p.username = String(user).toLowerCase();
        if (data.embed_product_id) p.videoUrl = `https://www.tiktok.com/@${p.username}/video/${data.embed_product_id}`;
      }
    }
    renderPreview();
    const profile = effective();
    if (['tiktok', 'instagram', 'facebook', 'youtube'].includes(profile?.platform)) {
      const data = await readPublicProfile(profile.platform, profile.username).catch(() => null);
      if (seq !== resolveSeq || !data) return;
      st.publicProfile = { key: handleKey(profile.platform, profile.username), data };
      renderPreview();
    }
  }, 250);

  linkIn.addEventListener('input', resolve);
  handleIn.addEventListener('input', renderPreview);
  linkIn.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !btnOpen.disabled) { e.preventDefault(); save(true); } });
  handleIn.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !btnOpen.disabled) { e.preventDefault(); save(true); } });
  $('#open-short', layer).addEventListener('click', () => { if (st.parsed?.sourceUrl) window.open(st.parsed.sourceUrl, '_blank', 'noopener'); });

  // Vários
  const bulkText = $('#bulk-text', layer), bulkList = $('#bulk-list', layer);
  const parseBulk = debounce(() => {
    const seen = new Set();
    st.bulk = bulkText.value.split(/\n+/).map((l) => l.trim()).filter(Boolean).map((line) => {
      const p = parseProfileInput(line, st.platform);
      let state = 'ok', msg = '';
      if (p.error) { state = 'err'; msg = p.error; }
      else if (p.shortLink) { state = 'err'; msg = 'Link curto: adicione pela aba “Um perfil”.'; }
      else if (!p.username) { state = 'err'; msg = 'Sem @ no link.'; }
      else {
        const k = handleKey(p.platform, p.username);
        if (S.creators.some((c) => c.handleKey === k)) { state = 'dup'; msg = 'Já está no painel'; }
        else if (seen.has(k)) { state = 'dup'; msg = 'Repetido na lista'; }
        seen.add(k);
      }
      return { line, p, state, msg };
    });
    const okN = st.bulk.filter((b) => b.state === 'ok').length;
    bulkList.innerHTML = st.bulk.map((b) => `<div class="bulk-row is-${b.state}">${b.state === 'ok' ? ico('check', 14) : ico('alert', 14)}<span class="mono">${b.p.username ? `${PLATFORMS[b.p.platform].label} · @${esc(b.p.username)}` : esc(b.line)}</span>${b.msg ? `<em>${esc(b.msg)}</em>` : ''}</div>`).join('');
    btnSave.disabled = btnOpen.disabled = okN === 0;
    btnSave.textContent = okN ? `Adicionar ${okN}` : 'Salvar';
  }, 200);
  bulkText.addEventListener('input', parseBulk);

  layer.addEventListener('click', (e) => {
    const b = e.target.closest('[data-m]'); if (!b) return;
    if (b.dataset.m === 'plat' && !b.disabled) { setPlat(b.dataset.v); S.prefs.lastPlatform = b.dataset.v; savePrefs(); resolve(); if (st.mode === 'bulk') parseBulk(); }
    if (b.dataset.m === 'mode') {
      st.mode = b.dataset.v;
      $$('[data-m="mode"]', layer).forEach((t) => t.classList.toggle('is-active', t === b));
      $('[data-pane="single"]', layer).hidden = st.mode !== 'single';
      $('[data-pane="bulk"]', layer).hidden = st.mode !== 'bulk';
      $('#add-save-open', layer).hidden = st.mode === 'bulk';
      btnSave.classList.toggle('btn-primary', st.mode === 'bulk'); btnSave.classList.toggle('btn-ghost', st.mode !== 'bulk');
      btnSave.textContent = 'Salvar';
      if (st.mode === 'bulk') { $('#add-plat', layer).hidden = false; $$('#add-plat .seg-btn', layer).forEach((x) => { x.disabled = false; }); bulkText.parentElement.prepend($('#add-plat', layer)); parseBulk(); bulkText.focus(); }
      else { $('.paste-box', layer).after($('#add-plat', layer)); resolve(); linkIn.focus(); }
    }
    if (b.dataset.m === 'see-dup') { closeModal(layer); openDrawer(b.dataset.id); }
  });
  layer.addEventListener('change', (e) => { if (e.target.id === 'add-savevideo') st.saveVideo = e.target.checked; });

  async function save(openAfter) {
    const tipo = $('#add-tipo', layer).value, status = $('#add-status', layer).value;
    if (st.mode === 'bulk') {
      const items = st.bulk.filter((b) => b.state === 'ok');
      let n = 0;
      for (const b of items) {
        const k = handleKey(b.p.platform, b.p.username);
        if (S.creators.some((c) => c.handleKey === k)) continue;
        const c = newCreator({ platform: b.p.platform, username: b.p.username, sourceUrl: b.p.sourceUrl, tipo, status, niches: st.niches });
        if (c.platform === 'youtube') Object.assign(c, await readPublicProfile(c.platform, c.username).catch(() => ({})));
        try { await saveCreator(c, { silent: true, create: true }); n++; if (b.p.videoUrl) await addLinkVideo(c, b.p.videoUrl); } catch (err) { console.error(err); }
      }
      closeModal(layer); renderAll(); toast(`${n} criador${n !== 1 ? 'es' : ''} adicionado${n !== 1 ? 's' : ''}`, 'ok'); runAvatarQueue();
      return;
    }
    const e = effective(); if (!e) return;
    const key = handleKey(e.platform, e.username);
    if (S.creators.some((c) => c.handleKey === key)) { renderPreview(); return; }
    const c = newCreator({ platform: e.platform, username: e.username, sourceUrl: e.sourceUrl, tipo, status, niches: st.niches });
    if (['tiktok', 'instagram', 'facebook', 'youtube'].includes(c.platform)) {
      const data = st.publicProfile?.key === key
        ? st.publicProfile.data
        : await readPublicProfile(c.platform, c.username).catch(() => null);
      if (data) Object.assign(c, data);
    }
    try { await saveCreator(c, { silent: true, create: true }); } catch (err) { toast('Não foi possível salvar.', 'error'); console.error(err); return; }
    if (e.plain) { S.prefs.lastPlatform = e.platform; savePrefs(); }
    if (e.videoUrl && st.saveVideo) await addLinkVideo(c, e.videoUrl);
    closeModal(layer);
    renderAll();
    toast(`@${c.username} adicionado`, 'ok');
    if (openAfter) openDrawer(c.id, 'videos');
    cacheAvatar(c).then((ok) => { if (ok) { refreshAvatars(c.id); } });
  }
  btnSave.addEventListener('click', () => save(false));
  btnOpen.addEventListener('click', () => save(true));

  if (prefill) { linkIn.value = prefill; resolve(); }
  resolve.flush();
}

/* ---------------- Backup ---------------- */
function blobToDataURL(blob) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); }); }
async function dataURLToBlob(url) { const r = await fetch(url); return r.blob(); }

async function exportFlow() {
  const fileBytes = S.videos.reduce((n, v) => n + (v.blobId ? v.sizeBytes || 0 : 0), 0);
  const choice = await dialog({
    title: 'Fazer backup',
    message: `<p>Gera um arquivo <b>.json</b> com todos os criadores, anotações, links, fotos e miniaturas.</p>
      <p class="muted">${fileBytes ? `Os arquivos de vídeo somam <b>${fmtBytes(fileBytes)}</b>. Incluir os vídeos deixa o backup bem maior (≈ ${fmtBytes(fileBytes * 1.37)}).` : 'Não há arquivos de vídeo enviados.'}</p>`,
    buttons: [
      { label: 'Cancelar', value: null, cls: 'btn-ghost' },
      ...(fileBytes ? [{ label: 'Com vídeos (pesado)', value: 'full', cls: 'btn-ghost' }] : []),
      { label: fileBytes ? 'Sem vídeos' : 'Exportar', value: 'light', cls: 'btn-primary' },
    ],
  });
  if (!choice) return;
  const t = toast('Gerando backup…', 'info', 0);
  try {
    const blobs = {};
    const ids = new Set();
    S.creators.forEach((c) => c.avatarBlobId && ids.add(c.avatarBlobId));
    S.videos.forEach((v) => { if (v.thumbBlobId) ids.add(v.thumbBlobId); if (choice === 'full' && v.blobId) ids.add(v.blobId); });
    for (const id of ids) { const rec = await store.get('blobs', id); if (rec?.blob) blobs[id] = await blobToDataURL(rec.blob); }
    const data = {
      app: 'painel-criadores', version: 1, exportedAt: new Date().toISOString(), includesVideos: choice === 'full',
      creators: S.creators.map((c) => { const x = { ...c }; delete x._triedCache; return x; }), videos: S.videos, blobs,
    };
    downloadBlob(new Blob([JSON.stringify(data)], { type: 'application/json' }), `painel-criadores-${todayISO()}${choice === 'full' ? '-completo' : ''}.json`);
    S.prefs.lastBackup = Date.now(); savePrefs(); renderBanner();
    toast('Backup baixado', 'ok');
  } catch (e) { console.error(e); toast('Erro ao gerar backup (talvez seja grande demais — tente sem vídeos).', 'error', 6000); }
  finally { t.dismiss(); }
}

/** Monta um criador limpo a partir de um registro de backup (nada é confiado sem validar) */
function sanitizeCreator(raw) {
  if (!raw || typeof raw !== 'object' || !PLATFORMS[raw.platform]) return null;
  const username = str(raw.username, 60).replace(/^@/, '').toLowerCase();
  if (!(raw.platform === 'youtube' ? /^[\p{L}\p{M}\p{N}._-]{1,30}$/u : /^[\w.]{1,40}$/).test(username)) return null;
  const list = (a, max) => (Array.isArray(a) ? uniqTags(a.map((x) => str(x, max))) : []);
  const c = newCreator({
    platform: raw.platform, username, sourceUrl: httpUrl(raw.sourceUrl),
    tipo: TIPO[raw.tipo] ? raw.tipo : 'referencia', status: STATUS[raw.status] ? raw.status : 'novo', niches: list(raw.niches, 60),
  });
  const history = Array.isArray(raw.statusHistory)
    ? raw.statusHistory.filter((e) => e && STATUS[e.status]).map((e) => ({ status: e.status, at: Number(e.at) || Date.now() })).slice(-200)
    : [];
  Object.assign(c, {
    displayName: str(raw.displayName, 120), rating: Math.max(0, Math.min(5, Math.round(Number(raw.rating) || 0))), favorite: raw.favorite === true,
    followers: numOrNull(raw.followers), following: numOrNull(raw.following), likes: numOrNull(raw.likes), posts: numOrNull(raw.posts), instagramPhoto: httpUrl(raw.instagramPhoto), bioLink: httpUrl(raw.bioLink), bio: String(raw.bio || "").slice(0, 2000), category: String(raw.category || "").slice(0, 160), facebookPhoto: httpUrl(raw.facebookPhoto), avgViews: numOrNull(raw.avgViews), products: list(raw.products, 120),
    contact: str(raw.contact, 200), notes: str(raw.notes, 50000), nextFollowUp: isoDate(raw.nextFollowUp), lastContact: isoDate(raw.lastContact),
    avatarMode: raw.avatarMode === 'initials' ? 'initials' : 'unavatar', avatarBlobId: null,
    statusHistory: history.length ? history : c.statusHistory,
    createdAt: Number(raw.createdAt) || Date.now(), updatedAt: Number(raw.updatedAt) || Date.now(),
  });
  return c;
}
function sanitizeVideo(raw, creatorId) {
  const url = httpUrl(raw.url);
  const p = url ? parseVideoLink(url) : null; // o embed é refeito a partir do link, nunca copiado do arquivo
  return {
    id: uid(), creatorId, kind: 'link', url, platform: p?.platform || 'web', platformVideoId: p?.platformVideoId || null, embedUrl: p?.embedUrl || null,
    title: str(raw.title, 300), tags: Array.isArray(raw.tags) ? uniqTags(raw.tags.map((t) => str(t, 60))) : [], notes: str(raw.notes, 50000), product: str(raw.product, 200),
    blobId: null, mimeType: str(raw.mimeType, 100), sizeBytes: numOrNull(raw.sizeBytes) || 0, fileName: str(raw.fileName, 200), durationSec: numOrNull(raw.durationSec),
    thumbBlobId: null, thumbUrl: httpUrl(raw.thumbUrl) || null, createdAt: Number(raw.createdAt) || Date.now(),
  };
}

async function importFlow(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { toast('Arquivo inválido.', 'error'); return; }
  if (data?.app !== 'painel-criadores' || !Array.isArray(data.creators)) { toast('Esse arquivo não é um backup do Painel de Criadores.', 'error'); return; }
  const conflicts = data.creators.map(sanitizeCreator).filter((c) => c && S.creators.some((x) => x.handleKey === c.handleKey));
  let mode = 'keep';
  if (conflicts.length) {
    mode = await dialog({
      title: 'Criadores repetidos',
      message: `<p>${conflicts.length} criador(es) do backup já existem no painel. O que fazer com eles?</p>`,
      buttons: [{ label: 'Cancelar', value: null, cls: 'btn-ghost' }, { label: 'Manter os meus', value: 'keep', cls: 'btn-ghost' }, { label: 'Substituir pelo backup', value: 'replace', cls: 'btn-primary' }],
    });
    if (!mode) return;
  }
  const t = toast('Importando…', 'info', 0);
  let nc = 0, nv = 0;
  const blobsIn = data.blobs && typeof data.blobs === 'object' ? data.blobs : {};
  const putBlob = async (id) => {
    const d = id != null ? blobsIn[id] : null;
    if (typeof d !== 'string' || !/^data:(image\/|video\/|application\/octet-stream)/.test(d)) return null; // só imagens/vídeos embutidos
    const nid = uid(); await store.put('blobs', { id: nid, blob: await dataURLToBlob(d) }); return nid;
  };
  const rawVideos = Array.isArray(data.videos) ? data.videos.filter((v) => v && typeof v === 'object') : [];
  try {
    for (const raw of data.creators) {
      const clean = sanitizeCreator(raw);
      if (!clean) continue;
      const existing = S.creators.find((x) => x.handleKey === clean.handleKey);
      if (existing && mode === 'keep') continue;
      // Substituir: grava o novo por cima (mesmo id) e só depois remove os vídeos/arquivos antigos
      const c = existing ? { ...clean, id: existing.id } : clean;
      c.avatarBlobId = await putBlob(raw.avatarBlobId);
      if (c.avatarBlobId) c.avatarMode = raw.avatarMode === 'custom' ? 'custom' : 'cached';
      const newVids = [];
      for (const rv of rawVideos.filter((v) => v.creatorId === raw.id)) {
        const v = sanitizeVideo(rv, c.id);
        v.blobId = await putBlob(rv.blobId);
        v.thumbBlobId = await putBlob(rv.thumbBlobId);
        if (v.blobId) v.kind = 'file';
        else if (rv.blobId) v.fileMissing = true;
        newVids.push(v);
      }
      await changePanel(data => {
        upsert(data, 'creators', c);
        newVids.forEach(v => upsert(data, 'videos', v));
      });

      if (existing) {
        const oldVids = videosOf(existing.id);
        const oldBlobs = [existing.avatarBlobId, ...oldVids.flatMap((v) => [v.blobId, v.thumbBlobId])];
        await store.delMany('videos', oldVids.map((v) => v.id));
        await store.delMany('blobs', oldBlobs);
        oldBlobs.forEach(dropBlobUrl);
        S.videos = S.videos.filter((v) => v.creatorId !== existing.id);
        S.creators = S.creators.filter((x) => x.id !== existing.id);
        if (S.openId === existing.id) closeDrawer();
      }
      S.creators.push(c); S.videos.push(...newVids);
      if (c.avatarBlobId) await blobUrl(c.avatarBlobId);
      nc++; nv += newVids.length;
    }
    toast(`Importado: ${nc} criador(es) e ${nv} vídeo(s)`, 'ok', 4000);
  } catch (e) { console.error(e); toast(isQuota(e) ? 'Sem espaço no navegador para importar tudo.' : 'Erro durante a importação.', 'error', 6000); }
  finally { t.dismiss(); renderAll(); runAvatarQueue(); }
}

/* ---------------- Configurações ---------------- */
async function openSettings() {


  const niches = allNiches();
  const layer = openModal(`
    <div class="modal-head"><h2>Configurações</h2><button class="btn btn-icon" data-close aria-label="Fechar">${ico('x')}</button></div>
    <div class="modal-body settings">
      <section>
        <h3>Armazenamento</h3>
        <p class="muted">Fichas e arquivos ficam salvos na sua conta do Arsenal Express.</p>


        <div class="row-between"><span>Último backup: ${S.prefs.lastBackup ? fmtDateTime(S.prefs.lastBackup) : 'nunca'}</span><span class="row-gap"><button class="btn btn-ghost btn-sm" data-s="export">${ico('download', 15)}Backup</button><button class="btn btn-ghost btn-sm" data-s="import">${ico('upload', 15)}Importar</button></span></div>
      </section>
      <section>
        <h3>Nichos</h3>
        ${niches.length ? `<ul class="niche-admin">${niches.map((n) => `<li><span class="chip">${esc(n.label)}</span><span class="muted small">${n.count} criador(es)</span><span class="row-gap"><button class="btn btn-ghost btn-sm" data-s="rename" data-v="${esc(n.label)}">Renomear</button><button class="btn btn-ghost btn-sm btn-danger-ghost" data-s="del-niche" data-v="${esc(n.label)}">Remover</button></span></li>`).join('')}</ul>` : '<p class="muted">Nenhum nicho cadastrado ainda.</p>'}
      </section>
      <section>
        <h3>Atalhos</h3>
        <ul class="shortcuts"><li><kbd>Ctrl</kbd>+<kbd>V</kbd><span>colar link de perfil em qualquer lugar adiciona o criador</span></li><li><kbd>N</kbd><span>novo criador</span></li><li><kbd>/</kbd><span>buscar</span></li><li><kbd>Esc</kbd><span>fechar janelas</span></li></ul>
      </section>
      <section class="danger-zone">
        <h3>Zona de perigo</h3>
        <div class="row-between"><span class="muted">Apaga todos os criadores, vídeos e configurações da sua conta.</span><button class="btn btn-danger btn-sm" data-s="wipe">Apagar tudo</button></div>
      </section>
    </div>`, { cls: 'modal-settings', label: 'Configurações' });
  layer.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-s]'); if (!b) return;
    const a = b.dataset.s;
    if (a === 'export') { closeModal(layer); exportFlow(); }

    else if (a === 'import') { closeModal(layer); $('#file-import').click(); }
    else if (a === 'rename') {
      const old = b.dataset.v;
      const name = await promptText({ title: 'Renomear nicho', label: 'Novo nome', value: old });
      if (!name || norm(name) === norm(old) && name === old) return;
      for (const c of S.creators) if ((c.niches || []).some((n) => norm(n) === norm(old))) { c.niches = uniqTags(c.niches.map((n) => (norm(n) === norm(old) ? name : n))); await saveCreator(c, { silent: true }); }
      if (S.filters.niches.delete(norm(old))) S.filters.niches.add(norm(name));
      closeModal(layer); renderAll(); openSettings(); toast('Nicho renomeado', 'ok');
    } else if (a === 'del-niche') {
      const old = b.dataset.v;
      for (const c of S.creators) if ((c.niches || []).some((n) => norm(n) === norm(old))) { c.niches = c.niches.filter((n) => norm(n) !== norm(old)); await saveCreator(c, { silent: true }); }
      S.filters.niches.delete(norm(old));
      closeModal(layer); renderAll(); openSettings(); toast('Nicho removido', 'ok');
    } else if (a === 'wipe') {
      const ok = await dialog({
        title: 'Apagar tudo?', message: `<p>Isso apaga <b>${S.creators.length} criadores</b> e <b>${S.videos.length} vídeos</b> da sua conta. Não tem como desfazer. Faça um backup antes, se quiser guardar.</p>`,
        requireText: 'APAGAR', buttons: [{ label: 'Cancelar', value: false, cls: 'btn-ghost' }, { label: 'Apagar tudo', value: true, cls: 'btn-danger' }],
      });
      if (!ok) return;
      await store.clearAll();
      blobUrls.forEach((u) => URL.revokeObjectURL(u)); blobUrls.clear();
      S.creators = []; S.videos = []; S.prefs = { layout: 'grid', sort: 'recent', lastPlatform: 'tiktok', lastBackup: null };
      S.filters = { q: '', platform: '', tipo: '', status: '', niches: new Set(), videoTag: '' };
      $('#search').value = '';
      closeModal(layer); if (S.openId) closeDrawer(); renderAll(); toast('Tudo apagado');
    }
  });
}

function promptText({ title, label, value = '' }) {
  return new Promise((resolve) => {
    let result = null;
    const layer = openModal(`
      <form class="prompt-form">
        <div class="modal-head"><h2>${esc(title)}</h2><button class="btn btn-icon" type="button" data-close aria-label="Fechar">${ico('x')}</button></div>
        <div class="modal-body"><label class="field"><span class="label">${esc(label)}</span><input class="input" name="v" value="${esc(value)}" autocomplete="off" autofocus></label></div>
        <div class="modal-foot"><button class="btn btn-ghost" type="button" data-close>Cancelar</button><button class="btn btn-primary" type="submit">Salvar</button></div>
      </form>`, { cls: 'modal-sm', label: title, onClose: () => resolve(result) });
    $('form', layer).addEventListener('submit', (e) => { e.preventDefault(); const v = e.target.v.value.trim(); if (v) { result = v; closeModal(layer); } });
  });
}

/* ---------------- Eventos globais ---------------- */
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  if (el.closest('.modal-layer') && !el.closest('#drawer')) { /* ações globais também funcionam em modais */ }
  const a = el.dataset.action;
  const id = el.dataset.id;
  const c = id ? getCreator(id) : getCreator(S.openId);
  switch (a) {
    case 'refresh-public-profile':
      if (!c || !['tiktok', 'instagram', 'facebook', 'youtube'].includes(c.platform)) return;
      el.disabled = true;
      try {
        const data = await readPublicProfile(c.platform, c.username);
        const fields = Object.entries(data).filter(([key, value]) => value != null && value !== '' && (c[key] == null || c[key] === ''));
        if (fields.length) {
          Object.assign(c, Object.fromEntries(fields));
          await saveCreator(c, { drawer: true });
        } else {
          toast('Nenhum dado novo disponível. Você pode preencher os campos manualmente.', 'warn');
        }
      } catch (error) {
        console.error(error);
      } finally {
        el.disabled = false;
      }
      return;
    case 'ext': return; // deixa o link abrir
    case 'open-sidebar': $('.app').classList.add('side-open'); return;
    case 'close-sidebar': $('.app').classList.remove('side-open'); return;
    case 'set-view':
      S.view = el.dataset.view; $('.app').classList.remove('side-open');
      if (S.view !== 'library') S.filters.videoTag = '';
      renderMain(); window.scrollTo({ top: 0 }); return;
    case 'filter-platform': S.filters.platform = el.dataset.v; renderMain(); return;
    case 'filter-status': S.filters.status = S.filters.status === el.dataset.v ? '' : el.dataset.v; if (S.view === 'kanban' || S.view === 'library') S.view = 'all'; renderMain(); return;
    case 'filter-niche': { const v = el.dataset.v; if (S.filters.niches.has(v)) S.filters.niches.delete(v); else S.filters.niches.add(v); renderMain(); return; }
    case 'clear-filters': S.filters = { ...S.filters, platform: '', tipo: '', status: '', niches: new Set() }; renderMain(); return;
    case 'library-tag': S.filters.videoTag = el.dataset.v; renderMain(); return;
    case 'set-layout': S.prefs.layout = el.dataset.v; savePrefs(); if (S.view === 'kanban' || S.view === 'library') S.view = 'all'; renderMain(); return;
    case 'add': openAddModal(); return;
    case 'export': exportFlow(); return;
    case 'import': $('#file-import').click(); return;
    case 'settings': openSettings(); return;
    case 'dismiss-banner': S.bannerDismissed = true; renderBanner(); return;
    case 'open-creator': if (c) openDrawer(c.id); return;
    case 'toggle-fav':
      e.stopPropagation();
      if (c) { c.favorite = !c.favorite; await saveCreator(c, { drawer: S.openId === c.id }); }
      return;
    case 'copy-handle': if (c && (await copyText('@' + c.username))) toast(`@${c.username} copiado`); return;
    case 'close-drawer': closeDrawer(); return;
    case 'drawer-tab': S.drawerTab = el.dataset.tab; renderDrawer(); return;
    case 'video-mode': S.addVideoMode = el.dataset.v; renderDrawer(); if (S.addVideoMode === 'link') $('#link-form input')?.focus(); return;
    case 'rate': if (c) { const v = +el.dataset.v; c.rating = c.rating === v ? 0 : v; await saveCreator(c, { drawer: true }); } return;
    case 'change-photo': if (c) changePhoto(c); return;
    case 'reload-photo': if (c) reloadPhoto(c); return;
    case 'delete-creator': if (c) deleteCreator(c); return;
    case 'open-video': openViewer(el.dataset.vid, el.dataset.ctx); return;
    default:
  }
});

document.addEventListener('keydown', (e) => {
  const typing = e.target.closest('input, textarea, select, [contenteditable]');
  if (e.key === 'Escape') {
    const m = topModal();
    if (m) { closeModal(m); return; }
    if (S.openId) { closeDrawer(); return; }
    if ($('.app').classList.contains('side-open')) { $('.app').classList.remove('side-open'); return; }
    if (typing && e.target.id === 'search' && e.target.value) { e.target.value = ''; S.filters.q = ''; renderMain(); }
    return;
  }
  if ((e.key === 'Enter' || e.key === ' ') && !typing) {
    const card = e.target.closest('[data-action="open-creator"]');
    if (card && e.target === card) { e.preventDefault(); openDrawer(card.dataset.id); return; }
  }
  if (typing || e.ctrlKey || e.metaKey || e.altKey || topModal() ) return;
  if (e.key === '/') { e.preventDefault(); $('#search').focus(); }
  else if (e.key.toLowerCase() === 'n' && !S.openId) { e.preventDefault(); openAddModal(); }
});

// Focus trap simples para modal/gaveta
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Tab') return;
  const scope = topModal()?.querySelector('.modal') || (S.openId ? $('#drawer') : null);
  if (!scope) return;
  const f = $$('a[href], button:not([disabled]), input:not([type="hidden"]):not([hidden]), select, textarea, [tabindex]:not([tabindex="-1"])', scope).filter((x) => x.offsetParent !== null);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (!scope.contains(document.activeElement)) { e.preventDefault(); first.focus(); return; }
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});

// Colar link em qualquer lugar → abre o "Adicionar"
document.addEventListener('paste', (e) => {
  if (e.target.closest('input, textarea, [contenteditable]') || topModal()) return;
  const text = (e.clipboardData?.getData('text') || '').trim();
  if (!text || text.includes('\n')) return;
  if (/(tiktok\.com|instagram\.com|instagr\.am|facebook\.com|fb\.com|youtube\.com)/i.test(text) || /^@[\w.]{2,40}$/.test(text)) {
    e.preventDefault();
    const p = parseProfileInput(text, S.prefs.lastPlatform);
    // vídeo colado com a gaveta aberta → salva no criador aberto
    if (S.openId && p.videoUrl && getCreator(S.openId)?.handleKey === handleKey(p.platform, p.username || '')) {
      addLinkVideo(getCreator(S.openId), p.videoUrl).then((v) => v && toast('Vídeo salvo', 'ok'));
      return;
    }
    if (S.openId) closeDrawer();
    openAddModal(text);
  }
});

document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.matches('[data-filter]')) { S.filters[t.dataset.filter] = t.value; renderMain(); return; }
  if (t.id === 'sort') { S.prefs.sort = t.value; savePrefs(); renderMain(); return; }
  if (t.id === 'file-import') { const f = t.files?.[0]; t.value = ''; if (f) importFlow(f); return; }
  const c = getCreator(S.openId);
  if (!c || !t.closest('#drawer')) return;
  if (t.matches('[data-dfield="status"]')) { await setStatus(c, t.value); return; }
  if (t.matches('[data-field]')) {
    const field = t.dataset.field;
    if (field === 'notes') { c.notes = t.value; saveNotes(c); saveNotes.flush(); return; }
    if (field === 'username' || field === 'platform') { await changeIdentity(c, t); return; }
    if ('count' in t.dataset) {
      const n = parseCount(t.value);
      if (t.value.trim() && n == null) { toast('Não entendi o número. Ex.: 12500, 12,5 mil, 1,2 mi', 'warn'); t.value = c[field] != null ? fmtCount(c[field]) : ''; return; }
      c[field] = n; t.value = n != null ? fmtCount(n) : '';
    } else c[field] = t.value.trim();
    await saveCreator(c, { silent: true });
    renderMain();
    if (field === 'displayName' || field === 'tipo') { const h = $('#drawer .dh-id h2'); if (h) h.textContent = c.displayName || c.username; const p = $('#drawer .dh-id p'); if (p) p.textContent = `@${c.username} · ${TIPO[c.tipo]?.label || ''}`; }
  }
});

const onSearch = debounce(() => { S.filters.q = $('#search').value; renderMain(); }, 120);
$('#search').addEventListener('input', onSearch);

// Arrastar no pipeline (kanban)
document.addEventListener('dragstart', (e) => {
  const card = e.target.closest?.('[data-drag]'); if (!card) return;
  e.dataTransfer.setData('text/plain', card.dataset.drag); e.dataTransfer.effectAllowed = 'move';
  card.classList.add('is-dragging');
});
document.addEventListener('dragend', (e) => { e.target.closest?.('[data-drag]')?.classList.remove('is-dragging'); $$('.kcol.is-over').forEach((x) => x.classList.remove('is-over')); });
document.addEventListener('dragover', (e) => { const col = e.target.closest?.('[data-drop]'); if (!col) return; e.preventDefault(); $$('.kcol.is-over').forEach((x) => x !== col && x.classList.remove('is-over')); col.classList.add('is-over'); });
document.addEventListener('drop', async (e) => {
  const col = e.target.closest?.('[data-drop]'); if (!col) return;
  e.preventDefault(); col.classList.remove('is-over');
  const c = getCreator(e.dataTransfer.getData('text/plain'));
  if (c) await setStatus(c, col.dataset.drop);
});
// Evita que soltar arquivo fora da área abra o vídeo na aba
window.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
window.addEventListener('drop', (e) => { if (e.dataTransfer?.types?.includes('Files') && !e.target.closest?.('#dropzone')) e.preventDefault(); });

/* ---------------- Inicialização ---------------- */
(async function init() {
  $$('[data-ico]').forEach((el) => { el.outerHTML = ico(el.dataset.ico, +(el.dataset.size || 18)); });
  $('#sort').innerHTML = SORTS.map((s) => `<option value="${s.id}">${s.label}</option>`).join('');
  try {
    snapshot = await panelRequest('load');
    const [creators, videos, prefs] = await Promise.all([store.all('creators'), store.all('videos'), store.get('settings', 'prefs')]);
    S.creators = creators; S.videos = videos;
    if (prefs) { const { key, ...rest } = prefs; S.prefs = { ...S.prefs, ...rest }; }
  } catch (e) {
    console.error(e);
    $('#content').innerHTML = `<div class="empty"><div class="empty-ring">${ico('alert', 28)}</div><h3>Não consegui abrir o banco de dados</h3><p>${esc(e.message || 'Use o Chrome ou o Edge e não abra em janela anônima.')}</p></div>`;
    return;
  }
  // Pré-carrega avatares guardados
  await Promise.all(S.creators.filter((c) => c.avatarBlobId).map((c) => blobUrl(c.avatarBlobId).catch(() => null)));
  renderAll();
  document.body.classList.add('is-ready');

  bc?.postMessage('hello');
  setTimeout(runAvatarQueue, 1500);
})();
