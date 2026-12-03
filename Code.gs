/**
 * DOE ENERGY LABEL COMPLIANCE SURVEY — Google Sheets backend (Apps Script)
 * Nationwide TS Survey | Samsung AV, HA & AC
 *
 * SAAN GALING ANG LISTAHAN (walang kinokopya nang mano-mano):
 *   - Models (AV / HA / AC) ......... POSM Execution Dashboard   (POSM_URL ?action=master → models)
 *   - Region / TS / Store ........... Inventory Tool             (INVENTORY_URL ?action=getOrg)
 *        kapag hindi sumagot ang Inventory → POSM Execution master (na galing din sa Inventory)
 *        kapag pareho walang sagot      → huling magandang kopya (hidden tab "Source Copy")
 *   Hindi ginagalaw ng tool na ito ang Inventory o ang POSM Execution. Ang TS / Store / Region ay sa
 *   Inventory Tool lang ine-edit. Dito lang naka-save ang Outbase / Promoter tag ng store at ang
 *   dagdag / tinagong model para sa DOE survey (tab "Model Overrides").
 *
 * SETUP (isang beses)
 *   1. Gumawa ng bagong Google Sheet: "DOE Energy Label Survey".
 *   2. Extensions → Apps Script → i-paste ang buong file na ito bilang Code.gs → Save.
 *   3. Piliin ang function na "setup" → Run → Allow. Tingnan ang Execution log (ilang store / model ang nabasa).
 *   4. Project Settings → Script properties → Add: ADMIN_KEY = <sariling password ng RMAS>.
 *      (Kung wala, DEFAULT_ADMIN_KEY sa ibaba ang gagamitin — palitan agad sa Admin → Settings.)
 *   5. Deploy → New deployment → Web app → Execute as: Me → Who has access: Anyone → Deploy.
 *      Kopyahin ang Web app URL at ilagay sa API_URL ng index.html at admin.html.
 *   6. (Opsyonal) Run "installTriggers" — araw-araw na backup ng Sheet at oras-oras na paglinis ng lumang lock.
 *   Pag-update: Deploy → Manage deployments → ✏️ → Version: New version → Deploy (pareho ang URL).
 */

const POSM_URL = 'https://script.google.com/macros/s/AKfycbzxdJqnCQ4lxm_wyAl7anvhhQ-fgYDVdAXujSXgMC63dPt_Zpylz93dMfF5B0s7pnV5/exec';
const INVENTORY_URL = 'https://script.google.com/macros/s/AKfycbxJ7UqqR7WKe9iBu1y9QUm4UdFsZT-oNLnRdwNsG1M2i3DrjvW0YnXY1QHb4H22SQse/exec';
const INVENTORY_KEY = '';                 // punan lang kung may access key ang Request Form (Inventory > Settings)
const DEFAULT_ADMIN_KEY = 'RMAS-DOE-2026'; // ginagamit lang kapag walang ADMIN_KEY sa Script properties
const DEADLINE_ISO = '2026-12-07T23:59:59+08:00';
const DEADLINE_TEXT = 'MONDAY, DECEMBER 7, 2026 – END OF DAY';
const DEFAULT_LOCK_MIN = 30;              // ilang minuto bago kusang ma-release ang naiwang store (puwedeng palitan sa Admin)
const SOURCE_CACHE_SEC = 300;             // gaano kadalas babasahin ulit ang Inventory / POSM
const ADMIN_SESSION_SEC = 8 * 3600;
const BACKUP_FOLDER = 'DOE Survey Backups';
const TZ = 'Asia/Manila';
const BUS = ['AV', 'HA', 'AC'];
const CLASSES = ['Regular', 'Outbase – With Promoter', 'Outbase – Non-Promoter'];
const RTYPES = ['TS', 'Promoter'];

const TABS = {
  sub: { name: 'Submissions', h: ['Submission ID', 'Timestamp', 'Region', 'TS Name', 'Store ID', 'Store Name', 'Store Classification',
    'Respondent Type', 'Respondent Name', 'AV Models Requiring Updated DOE', 'HA Models Requiring Updated DOE', 'AC Models Requiring Updated DOE',
    'Manually Added AV Models', 'Manually Added HA Models', 'Manually Added AC Models', 'Total Models', 'Soft Copy Eligible',
    'Submission Status', 'Store Key', 'Client Token', 'Status Note'] },
  lines: { name: 'Submitted Models', h: ['Submission ID', 'Timestamp', 'Region', 'TS Name', 'Store ID', 'Store Name', 'Store Classification',
    'Business Unit', 'Model Code', 'Model Name / Description', 'Category', 'Source', 'Submission Status'] },
  unl: { name: 'Unlisted Models', h: ['Unlisted ID', 'Submission ID', 'Region', 'TS', 'Store', 'Business Unit', 'Complete Model Name',
    'Model Code', 'Date Submitted', 'Review Status', 'Reviewed By', 'Reviewed At', 'Store Key'] },
  status: { name: 'Store Status', h: ['Store Key', 'Store ID', 'Store Name', 'Region', 'TS Name', 'Status', 'Respondent Name', 'Device ID',
    'Started At', 'Last Activity', 'Submission ID', 'Completed At'] },
  drafts: { name: 'Drafts', h: ['Device ID', 'Store Key', 'Updated At', 'Draft JSON'], hidden: true },
  settings: { name: 'Store Settings', h: ['Store Key', 'Store Name', 'Outbase', 'With Promoter', 'Updated By', 'Updated At'] },
  models: { name: 'Model Overrides', h: ['Business Unit', 'Model Code', 'Description', 'Category', 'Action', 'Updated By', 'Updated At'] },
  audit: { name: 'Audit Log', h: ['Timestamp', 'Actor', 'Action', 'Target', 'Details'] },
  copy: { name: 'Source Copy', h: ['Kind', 'Part', 'Text'], hidden: true }
};

/* ============================== helpers ============================== */
const s_ = v => String(v == null ? '' : v).trim();
const up_ = v => s_(v).toUpperCase().replace(/\s+/g, ' ');
const key_ = v => up_(v).replace(/[^A-Z0-9]/g, '');
const clip_ = (v, n) => s_(v).slice(0, n);
// Huwag hayaang maging formula ang tinype ng user sa Sheets
const safe_ = v => { const t = s_(v); return /^[=+\-@]/.test(t) ? "'" + t : t; };
const fmt_ = d => Utilities.formatDate(d || new Date(), TZ, 'yyyy-MM-dd HH:mm:ss');
function ms_(v) {
  if (v instanceof Date) return v.getTime();
  const t = s_(v); if (!t) return 0;
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(:\d{2})?)$/.exec(t);
  const x = Date.parse(m ? m[1] + 'T' + m[2] + (m[3] ? '' : ':00') + '+08:00' : t);
  return isNaN(x) ? 0 : x;
}
const str_ = v => v instanceof Date ? fmt_(v) : s_(v);
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function msg_(e) { return String(e && e.message || e); }
function fail_(code, error, extra) { return Object.assign({ ok: false, code: code, error: error }, extra || {}); }

function sh_(k) {
  const t = TABS[k], ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(t.name);
  if (!sh) {
    sh = ss.insertSheet(t.name);
    sh.getRange(1, 1, 1, t.h.length).setValues([t.h]).setFontWeight('bold');
    sh.setFrozenRows(1);
    if (t.hidden) sh.hideSheet();
  }
  return sh;
}
function all_(k) {
  const sh = sh_(k), n = sh.getLastRow();
  return n < 2 ? [] : sh.getRange(2, 1, n - 1, TABS[k].h.length).getValues();
}
function append_(k, rows) {
  if (!rows.length) return;
  const sh = sh_(k), rg = sh.getRange(sh.getLastRow() + 1, 1, rows.length, TABS[k].h.length);
  rg.setNumberFormat('@');   // text: model codes at petsa ay hindi gagalawin ng Sheets
  rg.setValues(rows);
}
function setRow_(k, i, row) { const rg = sh_(k).getRange(i + 2, 1, 1, row.length); rg.setNumberFormat('@'); rg.setValues([row]); }
function setCell_(k, i, col, v) { const rg = sh_(k).getRange(i + 2, col, 1, 1); rg.setNumberFormat('@'); rg.setValues([[v]]); }
function deleteRows_(k, idxs) { const sh = sh_(k); idxs.sort((a, b) => b - a).forEach(i => sh.deleteRow(i + 2)); }

const props_ = () => PropertiesService.getScriptProperties();
let LOCKMIN_MEMO_;
function lockMin_() {
  if (LOCKMIN_MEMO_) return LOCKMIN_MEMO_;
  const n = Number(props_().getProperty('LOCK_MINUTES'));
  return (LOCKMIN_MEMO_ = n >= 5 && n <= 1440 ? n : DEFAULT_LOCK_MIN);
}
function isOpen_() { return props_().getProperty('SURVEY_OPEN') !== 'N'; }
function adminKey_() { return props_().getProperty('ADMIN_KEY') || DEFAULT_ADMIN_KEY; }
function audit_(actor, action, target, details) { append_('audit', [[fmt_(), safe_(actor), action, safe_(target), safe_(details)]]); }

/* ---- cache (hinahati kasi 100 KB lang bawat item) ---- */
function cacheGet_(name) {
  const c = CacheService.getScriptCache(), n = Number(c.get(name + ':n') || 0);
  if (!n) return null;
  const keys = []; for (let i = 0; i < n; i++) keys.push(name + ':' + i);
  const got = c.getAll(keys);
  if (!keys.every(k => got[k] != null)) return null;
  try { return JSON.parse(keys.map(k => got[k]).join('')); } catch (e) { return null; }
}
function cachePut_(name, obj, sec) {
  try {
    const txt = JSON.stringify(obj), c = CacheService.getScriptCache(), parts = {}; let n = 0;
    for (let i = 0; i < txt.length; i += 90000) parts[name + ':' + (n++)] = txt.substr(i, 90000);
    c.putAll(parts, sec + 30);
    c.put(name + ':n', String(n), sec);
  } catch (e) {}
}
function cacheDrop_(name) { CacheService.getScriptCache().remove(name + ':n'); }

/* ---- huling magandang kopya ng listahan (gamit kapag hindi sumagot ang Inventory / POSM) ---- */
function saveCopy_(kind, obj) {
  const txt = JSON.stringify(obj), rows = all_('copy');
  const old = rows.filter(r => r[0] === kind).sort((a, b) => a[1] - b[1]).map(r => String(r[2]).slice(1)).join('');
  if (old === txt) return;
  const keep = rows.filter(r => r[0] !== kind).map(r => [r[0], Number(r[1]), r[2]]);
  for (let i = 0, p = 0; i < txt.length; i += 40000, p++) keep.push([kind, p, 'x' + txt.substr(i, 40000)]);
  const sh = sh_('copy'), n = sh.getLastRow();
  if (n > 1) sh.getRange(2, 1, n - 1, 3).clearContent();
  const rg = sh.getRange(2, 1, keep.length, 3); rg.setNumberFormat('@'); rg.setValues(keep);
}
function readCopy_(kind) {
  try {
    const txt = all_('copy').filter(r => r[0] === kind).sort((a, b) => Number(a[1]) - Number(b[1])).map(r => String(r[2]).slice(1)).join('');
    return txt ? JSON.parse(txt) : null;
  } catch (e) { return null; }
}

/* ============================ source lists ============================ */
function fetchJson_(url) {
  const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true });
  try { return JSON.parse(res.getContentText()); } catch (e) { throw new Error('HTTP ' + res.getResponseCode()); }
}
let POSM_MEMO_;
function posmMaster_() {
  if (POSM_MEMO_ === undefined) { try { POSM_MEMO_ = fetchJson_(POSM_URL + '?action=master'); } catch (e) { POSM_MEMO_ = null; } }
  return POSM_MEMO_;
}
function orgFromInventory_() {
  const j = fetchJson_(INVENTORY_URL + '?action=getOrg&key=' + encodeURIComponent(INVENTORY_KEY));
  if (!j || !j.success || !Array.isArray(j.stores) || !j.stores.length) throw new Error(j && j.error || 'walang listahan');
  return { source: 'Inventory Tool', aliases: j.storeAliases || {},
    stores: j.stores.map(s => ({ id: s_(s.id), name: s_(s.name), ts: s_(s.ts) || '(VACANT)', region: up_(s.region) })) };
}
function orgFromPosm_() {
  const j = posmMaster_();
  if (!j || !Array.isArray(j.stores) || !j.stores.length) throw new Error('POSM master: walang store');
  return { source: 'POSM Execution master', aliases: j.storeAliases || {},
    stores: j.stores.map(r => ({ id: '', name: s_(r[2]), ts: s_(r[1]) || '(VACANT)', region: up_(r[0]) })) };
}
function cleanOrg_(o) {
  const seen = {}, stores = [];
  o.stores.forEach(s => {
    const k = key_(s.name); if (!k || seen[k]) return;
    seen[k] = 1;
    stores.push({ key: k, id: s.id || k, name: s.name, ts: s.ts, region: s.region || '(NO REGION)' });
  });
  stores.sort((a, b) => a.region.localeCompare(b.region) || a.ts.localeCompare(b.ts) || a.name.localeCompare(b.name));
  const aliases = {};   // lumang pangalan ng store → kasalukuyang key
  Object.keys(o.aliases || {}).forEach(old => { const k = key_(o.aliases[old]); if (seen[k] && key_(old) !== k) aliases[key_(old)] = k; });
  return { source: o.source, stores: stores, aliases: aliases, at: fmt_() };
}
let ORG_MEMO_;
function org_() {
  if (ORG_MEMO_) return ORG_MEMO_;
  let o = cacheGet_('org');
  if (!o) {
    try { o = cleanOrg_(orgFromInventory_()); }
    catch (e1) { try { o = cleanOrg_(orgFromPosm_()); } catch (e2) { o = null; } }
    if (o) { cachePut_('org', o, SOURCE_CACHE_SEC); try { saveCopy_('org', o); } catch (e) {} }
    else { o = readCopy_('org'); if (o) { o.stale = true; cachePut_('org', o, 60); } }
  }
  if (!o) throw new Error('Hindi mabasa ang store list (Inventory / POSM). Subukan ulit mamaya.');
  o.byKey = {}; o.stores.forEach(s => { o.byKey[s.key] = s; });
  return (ORG_MEMO_ = o);
}
function canonKey_(k) { const o = org_(); return o.byKey[k] ? k : (o.aliases[k] || k); }
function store_(k) { const o = org_(); return o.byKey[canonKey_(s_(k))] || null; }

function baseModels_() {
  let m = cacheGet_('models');
  if (m) return m;
  const j = posmMaster_();
  if (j && j.models && BUS.some(b => (j.models[b] || []).length)) {
    m = { source: 'POSM Execution Dashboard', at: fmt_(), list: {} };
    BUS.forEach(b => { m.list[b] = (j.models[b] || []).map(r => [up_(r[0]), s_(r[1]), s_(r[2])]).filter(r => r[0]); });
    cachePut_('models', m, SOURCE_CACHE_SEC); try { saveCopy_('models', m); } catch (e) {}
    return m;
  }
  m = readCopy_('models');
  if (m) { m.stale = true; cachePut_('models', m, 60); return m; }
  return { source: 'none', stale: true, list: { AV: [], HA: [], AC: [] } };
}
let MODELS_MEMO_;
function models_() {
  if (MODELS_MEMO_) return MODELS_MEMO_;
  const base = baseModels_(), list = {}, idx = {};
  BUS.forEach(b => { list[b] = base.list[b].map(r => r.slice()); idx[b] = {}; list[b].forEach((r, i) => { idx[b][r[0]] = i; }); });
  const hidden = {};
  all_('models').forEach(r => {
    const bu = up_(r[0]), code = up_(r[1]), act = up_(r[4]); if (!list[bu] || !code) return;
    if (act === 'HIDE') { hidden[bu + '|' + code] = 1; return; }
    const row = [code, s_(r[2]), s_(r[3])];
    if (idx[bu][code] !== undefined) list[bu][idx[bu][code]] = row; else { idx[bu][code] = list[bu].length; list[bu].push(row); }
  });
  BUS.forEach(b => { list[b] = list[b].filter(r => !hidden[b + '|' + r[0]]); });
  return (MODELS_MEMO_ = { source: base.source, stale: !!base.stale, at: base.at, list: list, base: base.list });
}

/* ============================ store status ============================ */
// key → {i, status, name, device, started, last, subId, completedAt}
function statusMap_() {
  const m = {};
  all_('status').forEach((r, i) => {
    const k = canonKey_(s_(r[0])); if (!k) return;
    const x = { i: i, key: k, status: up_(r[5]), name: s_(r[6]), device: s_(r[7]), started: str_(r[8]), last: str_(r[9]), subId: s_(r[10]), completedAt: str_(r[11]) };
    if (!m[k] || x.status === 'COMPLETED' || (m[k].status !== 'COMPLETED' && ms_(x.last) > ms_(m[k].last))) m[k] = x;
  });
  return m;
}
const fresh_ = x => x && x.status === 'IN PROGRESS' && Date.now() - ms_(x.last) < lockMin_() * 60000;
function freeAt_(x) { return fmt_(new Date(ms_(x.last) + lockMin_() * 60000)); }
function settingsMap_() {
  const m = {};
  all_('settings').forEach((r, i) => { const k = s_(r[0]); if (k) m[k] = { i: i, ob: up_(r[2]).charAt(0), pr: up_(r[3]).charAt(0) }; });
  return m;
}
function lockedResp_(x) {
  return fail_('LOCKED', 'This store is currently being answered by ' + (x.name || 'another user') + '.',
    { by: x.name || 'another user', since: x.started, last: x.last, freeAt: freeAt_(x) });
}

/* ================================ GET ================================ */
function doGet(e) {
  const p = (e && e.parameter) || {};
  try {
    if (p.action === 'survey') return json_(survey_());
    if (p.action === 'ping') return json_({ ok: true, time: new Date().toISOString() });
    return json_(fail_('BAD', 'Unknown request'));
  } catch (err) { return json_(fail_('ERROR', msg_(err))); }
}

function survey_() {
  const org = org_(), models = models_(), st = statusMap_(), set = settingsMap_();
  const stores = org.stores.map(s => {
    const x = st[s.key], g = set[s.key] || {};
    let status = 'P', who = '', at = '';
    if (x && x.status === 'COMPLETED') { status = 'C'; at = x.completedAt; }
    else if (fresh_(x)) { status = 'I'; who = x.name; at = x.last; }
    return [s.key, s.id, s.name, s.ts, s.region, g.ob || '', g.pr || '', status, who, at];
  });
  return { ok: true, serverTime: fmt_(), deadline: DEADLINE_ISO, deadlineText: DEADLINE_TEXT, open: isOpen_(), lockMinutes: lockMin_(),
    source: { org: org.source, orgAt: org.at, orgStale: !!org.stale, models: models.source, modelsAt: models.at, modelsStale: models.stale },
    stores: stores, models: models.list };
}

/* ================================ POST ================================ */
const WRITE_ = {
  claim: claim_, saveDraft: saveDraft_, release: release_, submit: submit_,
  releaseLock: adminReleaseLock_, reopen: adminReopen_, setUnlisted: adminSetUnlisted_, saveStoreSettings: adminStoreSettings_,
  saveModel: adminSaveModel_, saveSettings: adminSaveSettings_, changeAdminKey: adminChangeKey_
};
function doPost(e) {
  let b;
  try { b = JSON.parse(e.postData.contents); } catch (x) { return json_(fail_('BAD', 'Bad request')); }
  try {
    if (b.action === 'adminLogin') return json_(adminLogin_(b));
    if (b.action === 'adminData') return json_(adminData_(b));
    const fn = WRITE_[b.action];
    if (!fn) return json_(fail_('BAD', 'Unknown request'));
    org_(); if (b.action === 'submit') models_();   // basahin ang listahan bago mag-lock para mabilis ang lock
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(28000)) return json_(fail_('BUSY', 'Server is busy. Your answers are saved — please tap again.'));
    try { const r = fn(b); SpreadsheetApp.flush(); return json_(r); }
    finally { lock.releaseLock(); }
  } catch (err) {
    const m = msg_(err);
    return json_(/^ADMIN_SESSION/.test(m) ? fail_('SESSION', m.replace(/^ADMIN_SESSION: /, '')) : fail_('ERROR', m));
  }
}

/* ---- respondent ---- */
function needDevice_(b) { const d = clip_(b.deviceId, 64); if (d.length < 8) throw new Error('Missing device ID. Please refresh the page.'); return d; }

function claim_(b) {
  const dev = needDevice_(b), s = store_(b.storeKey);
  if (!s) return fail_('NOSTORE', 'Store not found in the current list. Please refresh.');
  if (!isOpen_()) return fail_('CLOSED', 'The survey is closed by RMAS.');
  const x = statusMap_()[s.key];
  if (x && x.status === 'COMPLETED') return fail_('COMPLETED', 'This store has already COMPLETED the survey.', { subId: x.subId, at: x.completedAt });
  if (fresh_(x) && x.device !== dev) return lockedResp_(x);
  const now = fmt_(), mine = x && x.status === 'IN PROGRESS' && x.device === dev;
  const row = [s.key, s.id, s.name, s.region, s.ts, 'IN PROGRESS', safe_(clip_(b.name, 80)), dev, mine ? x.started : now, now, '', ''];
  if (x) setRow_('status', x.i, row); else append_('status', [row]);
  return { ok: true, lockMinutes: lockMin_(), draft: draftGet_(dev, s.key) };
}

function draftRows_(dev, k) { const out = []; all_('drafts').forEach((r, i) => { if (s_(r[0]) === dev && (!k || s_(r[1]) === k)) out.push({ i: i, r: r }); }); return out; }
function draftGet_(dev, k) {
  const d = draftRows_(dev, k)[0]; if (!d) return null;
  try { return JSON.parse(d.r[3]); } catch (e) { return null; }
}

function saveDraft_(b) {
  const dev = needDevice_(b), s = store_(b.storeKey);
  if (!s) return fail_('NOSTORE', 'Store not found in the current list. Please refresh.');
  const x = statusMap_()[s.key];
  if (x && x.status === 'COMPLETED') return fail_('COMPLETED', 'This store has already COMPLETED the survey.', { subId: x.subId, at: x.completedAt });
  if (fresh_(x) && x.device !== dev) return lockedResp_(x);
  const now = fmt_(), mine = x && x.status === 'IN PROGRESS' && x.device === dev;
  const row = [s.key, s.id, s.name, s.region, s.ts, 'IN PROGRESS', safe_(clip_(b.name, 80)) || (x ? x.name : ''), dev, mine ? x.started : now, now, '', ''];
  if (x) setRow_('status', x.i, row); else append_('status', [row]);
  if (b.draft) {
    const txt = JSON.stringify(b.draft);
    if (txt.length > 45000) return fail_('BIG', 'Draft is too large.');
    const d = draftRows_(dev, s.key);
    if (d.length) { setRow_('drafts', d[0].i, [dev, s.key, now, txt]); if (d.length > 1) deleteRows_('drafts', d.slice(1).map(z => z.i)); }
    else append_('drafts', [[dev, s.key, now, txt]]);
  }
  return { ok: true, savedAt: now };
}

function release_(b) {
  const dev = needDevice_(b), k = canonKey_(s_(b.storeKey)), x = statusMap_()[k];
  if (x && x.status === 'IN PROGRESS' && x.device === dev) {
    const s = store_(k) || { key: k, id: k, name: '', region: '', ts: '' };
    setRow_('status', x.i, [s.key, s.id, s.name, s.region, s.ts, 'PENDING', '', '', '', fmt_(), '', '']);
  }
  deleteRows_('drafts', draftRows_(dev, k).map(z => z.i));
  return { ok: true };
}

function cleanCodes_(list, bu, models) {
  const by = {}; models.list[bu].forEach(r => { by[r[0]] = r; });
  const seen = {}, out = [];
  (Array.isArray(list) ? list : []).slice(0, 500).forEach(c => {
    const code = up_(c); if (!code || seen[code]) return; seen[code] = 1;
    const m = by[code];
    out.push({ code: code, desc: m ? m[1] : '', cat: m ? m[2] : '', src: m ? 'Listed' : 'Listed (removed from list after selection)' });
  });
  return out;
}
function cleanManual_(list) {
  const seen = {}, out = [];
  (Array.isArray(list) ? list : []).slice(0, 100).forEach(m => {
    const name = clip_(m && m.name, 150), code = up_(clip_(m && m.code, 60));
    if (!name || !code) throw new Error('Each unlisted model needs both the complete model name and the model code.');
    if (seen[code]) return; seen[code] = 1;
    out.push({ name: name, code: code });
  });
  return out;
}

function submit_(b) {
  const dev = needDevice_(b), token = clip_(b.token, 64);
  if (token.length < 8) return fail_('BAD', 'Missing submission token. Please refresh.');
  // Na-submit na ito dati (nawala lang ang sagot dahil sa signal) → ibalik ang parehong resibo
  const subs = all_('sub');
  const dup = subs.find(r => s_(r[19]) === token && up_(r[17]) === 'SUBMITTED');
  if (dup) return { ok: true, duplicate: true, receipt: receipt_(s_(dup[0])) };

  if (!isOpen_()) return fail_('CLOSED', 'The survey is closed by RMAS.');
  const s = store_(b.storeKey);
  if (!s) return fail_('NOSTORE', 'Store not found in the current list. Please refresh.');
  const x = statusMap_()[s.key];
  if (x && x.status === 'COMPLETED') return fail_('COMPLETED', 'This store has already COMPLETED the survey. Duplicate submission blocked.', { subId: x.subId, at: x.completedAt });
  if (subs.some(r => s_(r[18]) === s.key && up_(r[17]) === 'SUBMITTED')) return fail_('COMPLETED', 'This store has already COMPLETED the survey. Duplicate submission blocked.');
  if (fresh_(x) && x.device !== dev) return lockedResp_(x);

  const cls = s_(b.classification), rtype = s_(b.respondentType), rname = clip_(b.respondentName, 80);
  if (CLASSES.indexOf(cls) < 0) return fail_('BAD', 'Please choose the store classification.');
  if (RTYPES.indexOf(rtype) < 0) return fail_('BAD', 'Please choose the respondent type.');
  if (cls === 'Outbase – With Promoter' && rtype !== 'Promoter') return fail_('BAD', 'Outbase – With Promoter stores are answered by the promoter.');
  if (cls === 'Outbase – Non-Promoter' && rtype !== 'TS') return fail_('BAD', 'Outbase – Non-Promoter stores are answered by the TS.');
  if (!rname) return fail_('BAD', 'Please enter the respondent name.');

  const models = models_(), sel = {}, man = {};
  let total = 0;
  BUS.forEach(bu => {
    sel[bu] = cleanCodes_(b.models && b.models[bu], bu, models);
    man[bu] = cleanManual_(b.manual && b.manual[bu]);
    total += sel[bu].length + man[bu].length;
  });
  if (!total && !b.confirmNone) return fail_('BAD', 'No model selected. Please confirm that no displayed model needs an updated DOE label.');

  const props = props_(), seq = Number(props.getProperty('SEQ') || 0) + 1;
  props.setProperty('SEQ', String(seq));
  const now = new Date(), at = fmt_(now);
  const id = 'DOE-' + Utilities.formatDate(now, TZ, 'yyMMdd') + '-' + ('0000' + seq).slice(-5);
  const codes = bu => sel[bu].map(m => m.code).join('; ');
  const mans = bu => man[bu].map(m => safe_(m.name) + ' [' + safe_(m.code) + ']').join('; ');
  append_('sub', [[id, at, s.region, s.ts, s.id, s.name, cls, rtype, safe_(rname), codes('AV'), codes('HA'), codes('AC'),
    mans('AV'), mans('HA'), mans('AC'), String(total), cls === 'Outbase – With Promoter' ? 'Yes' : 'No', 'SUBMITTED', s.key, token, '']]);
  const lines = [], unl = [];
  let u = Number(props.getProperty('USEQ') || 0);
  BUS.forEach(bu => {
    sel[bu].forEach(m => lines.push([id, at, s.region, s.ts, s.id, s.name, cls, bu, m.code, safe_(m.desc), safe_(m.cat), m.src, 'SUBMITTED']));
    man[bu].forEach(m => {
      lines.push([id, at, s.region, s.ts, s.id, s.name, cls, bu, safe_(m.code), safe_(m.name), '', 'Unlisted (manual)', 'SUBMITTED']);
      unl.push(['UNL-' + ('0000' + (++u)).slice(-5), id, s.region, s.ts, s.name, bu, safe_(m.name), safe_(m.code), at, 'Pending Validation', '', '', s.key]);
    });
  });
  props.setProperty('USEQ', String(u));
  append_('lines', lines);
  append_('unl', unl);
  const row = [s.key, s.id, s.name, s.region, s.ts, 'COMPLETED', safe_(rname), dev, x && x.started || at, at, id, at];
  if (x) setRow_('status', x.i, row); else append_('status', [row]);
  deleteRows_('drafts', all_('drafts').map((r, i) => s_(r[1]) === s.key ? i : -1).filter(i => i >= 0));
  SpreadsheetApp.flush();   // siguradong naka-save bago sabihing "SUCCESSFULLY SUBMITTED"
  return { ok: true, receipt: {
    id: id, at: at, region: s.region, ts: s.ts, store: s.name, storeId: s.id, classification: cls, respondentType: rtype, respondentName: rname,
    models: { AV: sel.AV.map(m => [m.code, m.desc]), HA: sel.HA.map(m => [m.code, m.desc]), AC: sel.AC.map(m => [m.code, m.desc]) },
    manual: { AV: man.AV, HA: man.HA, AC: man.AC } } };
}

function receipt_(id) {
  const r = all_('sub').find(x => s_(x[0]) === id); if (!r) return null;
  const models = { AV: [], HA: [], AC: [] }, manual = { AV: [], HA: [], AC: [] };
  all_('lines').forEach(l => {
    if (s_(l[0]) !== id || !models[l[7]]) return;
    if (/^Unlisted/.test(s_(l[11]))) manual[l[7]].push({ name: s_(l[9]), code: s_(l[8]) });
    else models[l[7]].push([s_(l[8]), s_(l[9])]);
  });
  return { id: id, at: str_(r[1]), region: s_(r[2]), ts: s_(r[3]), storeId: s_(r[4]), store: s_(r[5]), classification: s_(r[6]),
    respondentType: s_(r[7]), respondentName: s_(r[8]), models: models, manual: manual };
}

/* ================================ ADMIN ================================ */
function adminLogin_(b) {
  const name = clip_(b.name, 60);
  if (!name) return fail_('BAD', 'Please enter your name.');
  if (s_(b.key) !== adminKey_()) { Utilities.sleep(1200); return fail_('DENIED', 'Wrong admin password.'); }
  const token = Utilities.getUuid();
  CacheService.getScriptCache().put('adm:' + token, name, ADMIN_SESSION_SEC);
  return { ok: true, token: token, name: name, defaultKey: !props_().getProperty('ADMIN_KEY') };
}
function admin_(b) {
  const who = b && b.token ? CacheService.getScriptCache().get('adm:' + s_(b.token)) : null;
  if (!who) throw new Error('ADMIN_SESSION: Admin session expired. Please log in again.');
  return who;
}

function adminData_(b) {
  admin_(b);
  const org = org_(), models = models_(), st = statusMap_(), set = settingsMap_();
  const stores = org.stores.map(s => {
    const x = st[s.key], g = set[s.key] || {};
    let status = 'PENDING';
    if (x && x.status === 'COMPLETED') status = 'COMPLETED'; else if (fresh_(x)) status = 'IN PROGRESS';
    return [s.key, s.id, s.name, s.ts, s.region, g.ob || '', g.pr || '', status,
      status === 'PENDING' ? '' : x.name, status === 'PENDING' ? '' : x.last, status === 'COMPLETED' ? x.subId : '', status === 'COMPLETED' ? x.completedAt : '',
      status === 'IN PROGRESS' ? freeAt_(x) : ''];
  });
  const items = {};
  all_('lines').forEach(l => { const id = s_(l[0]); (items[id] = items[id] || []).push([s_(l[7]), s_(l[8]), s_(l[9]), s_(l[10]), s_(l[11])]); });
  const subs = all_('sub').map(r => ({ id: s_(r[0]), at: str_(r[1]), region: s_(r[2]), ts: s_(r[3]), storeId: s_(r[4]), store: s_(r[5]),
    cls: s_(r[6]), rtype: s_(r[7]), rname: s_(r[8]), total: Number(r[15]) || 0, softCopy: s_(r[16]), status: up_(r[17]), key: s_(r[18]), note: s_(r[20]),
    items: items[s_(r[0])] || [] }));
  const unlisted = all_('unl').map(r => [s_(r[0]), s_(r[1]), s_(r[2]), s_(r[3]), s_(r[4]), s_(r[5]), s_(r[6]), s_(r[7]), str_(r[8]), s_(r[9]), s_(r[10]), str_(r[11])]);
  const audit = all_('audit').slice(-500).reverse().map(r => [str_(r[0]), s_(r[1]), s_(r[2]), s_(r[3]), s_(r[4])]);
  const overrides = all_('models').map(r => [up_(r[0]), up_(r[1]), s_(r[2]), s_(r[3]), up_(r[4]), s_(r[5]), str_(r[6])]);
  return { ok: true, serverTime: fmt_(), stores: stores, subs: subs, unlisted: unlisted, audit: audit,
    models: models.list, baseModels: models.base, overrides: overrides,
    settings: { lockMinutes: lockMin_(), open: isOpen_(), deadlineText: DEADLINE_TEXT, defaultKey: !props_().getProperty('ADMIN_KEY') },
    source: { org: org.source, orgAt: org.at, orgStale: !!org.stale, models: models.source, modelsAt: models.at, modelsStale: models.stale } };
}

function adminReleaseLock_(b) {
  const who = admin_(b), k = canonKey_(s_(b.storeKey)), x = statusMap_()[k];
  if (!x || x.status !== 'IN PROGRESS') return fail_('BAD', 'This store is not locked.');
  const s = store_(k) || { key: k, id: k, name: '', region: '', ts: '' };
  setRow_('status', x.i, [s.key, s.id, s.name, s.region, s.ts, 'PENDING', '', '', '', fmt_(), '', '']);
  audit_(who, 'RELEASE LOCK', s.name || k, 'Was held by ' + (x.name || '?') + ' since ' + x.started + '. Reason: ' + clip_(b.reason, 300));
  return { ok: true };
}

function adminReopen_(b) {
  const who = admin_(b), id = s_(b.subId), reason = clip_(b.reason, 300);
  if (!reason) return fail_('BAD', 'Please give a reason for reopening.');
  const subs = all_('sub'), i = subs.findIndex(r => s_(r[0]) === id);
  if (i < 0) return fail_('BAD', 'Submission not found.');
  if (up_(subs[i][17]) !== 'SUBMITTED') return fail_('BAD', 'This submission is already ' + subs[i][17] + '.');
  const note = 'Reopened ' + fmt_() + ' by ' + who + ': ' + reason;
  setCell_('sub', i, 18, 'REOPENED'); setCell_('sub', i, 21, safe_(note));
  const lines = all_('lines'); lines.forEach((l, j) => { if (s_(l[0]) === id) setCell_('lines', j, 13, 'REOPENED'); });
  all_('unl').forEach((u, j) => { if (s_(u[1]) === id && s_(u[9]) !== 'Reviewed') setCell_('unl', j, 10, 'Void (Reopened)'); });
  const k = s_(subs[i][18]), x = statusMap_()[canonKey_(k)];
  if (x && x.status === 'COMPLETED' && x.subId === id) {
    const s = store_(k) || { key: k, id: s_(subs[i][4]), name: s_(subs[i][5]), region: s_(subs[i][2]), ts: s_(subs[i][3]) };
    setRow_('status', x.i, [s.key, s.id, s.name, s.region, s.ts, 'PENDING', '', '', '', fmt_(), '', '']);
  }
  audit_(who, 'REOPEN SUBMISSION', id + ' · ' + s_(subs[i][5]), reason);
  return { ok: true };
}

function adminSetUnlisted_(b) {
  const who = admin_(b), status = s_(b.status);
  if (['Reviewed', 'Pending Validation'].indexOf(status) < 0) return fail_('BAD', 'Bad status');
  const want = {}; (b.ids || []).forEach(id => { want[s_(id)] = 1; });
  let n = 0;
  all_('unl').forEach((u, j) => {
    if (!want[s_(u[0])] || s_(u[9]) === status || /^Void/.test(s_(u[9]))) return;
    setRow_('unl', j, [u[0], u[1], u[2], u[3], u[4], u[5], u[6], u[7], str_(u[8]), status, status === 'Reviewed' ? safe_(who) : '', status === 'Reviewed' ? fmt_() : '', u[12]]);
    n++;
  });
  if (n) audit_(who, 'UNLISTED → ' + status, n + ' model(s)', Object.keys(want).slice(0, 50).join(', '));
  return { ok: true, changed: n };
}

function adminStoreSettings_(b) {
  const who = admin_(b), cur = settingsMap_(), now = fmt_(), add = [], log = [];
  (b.rows || []).slice(0, 3000).forEach(r => {
    const s = store_(r.key); if (!s) return;
    const ob = ['Y', 'N', ''].indexOf(r.ob) >= 0 ? r.ob : '', pr = ['Y', 'N', ''].indexOf(r.pr) >= 0 ? r.pr : '';
    const row = [s.key, s.name, ob === 'Y' ? 'Yes' : ob === 'N' ? 'No' : '', pr === 'Y' ? 'Yes' : pr === 'N' ? 'No' : '', safe_(who), now];
    const c = cur[s.key];
    if (c) { if (c.ob === ob && c.pr === pr) return; setRow_('settings', c.i, row); } else add.push(row);
    log.push(s.name + ': Outbase=' + (row[2] || '?') + ', Promoter=' + (row[3] || '?'));
  });
  append_('settings', add);
  if (log.length) audit_(who, 'STORE CLASSIFICATION', log.length + ' store(s)', log.slice(0, 40).join(' | ') + (log.length > 40 ? ' …' : ''));
  return { ok: true, changed: log.length };
}

function adminSaveModel_(b) {
  const who = admin_(b), bu = up_(b.bu), code = up_(clip_(b.code, 60)), act = up_(b.op);
  if (BUS.indexOf(bu) < 0 || !code) return fail_('BAD', 'Business unit and model code are required.');
  const rows = all_('models'), i = rows.findIndex(r => up_(r[0]) === bu && up_(r[1]) === code), now = fmt_();
  if (act === 'RESTORE') { if (i >= 0) deleteRows_('models', [i]); }
  else if (act === 'ADD' || act === 'EDIT' || act === 'HIDE') {
    const row = [bu, code, safe_(clip_(b.desc, 150)), safe_(clip_(b.cat, 60)), act === 'HIDE' ? 'HIDE' : act, safe_(who), now];
    if (i >= 0) setRow_('models', i, row); else append_('models', [row]);
  } else return fail_('BAD', 'Bad action');
  audit_(who, 'MODEL ' + act, bu + ' ' + code, act === 'HIDE' || act === 'RESTORE' ? '' : clip_(b.desc, 150) + ' / ' + clip_(b.cat, 60));
  MODELS_MEMO_ = null;
  return { ok: true };
}

function adminSaveSettings_(b) {
  const who = admin_(b), p = props_(), log = [];
  if (b.lockMinutes != null) {
    const n = Math.round(Number(b.lockMinutes));
    if (!(n >= 5 && n <= 1440)) return fail_('BAD', 'Lock time must be 5 to 1440 minutes.');
    if (n !== lockMin_()) { p.setProperty('LOCK_MINUTES', String(n)); log.push('Auto-release after ' + n + ' min'); }
  }
  if (typeof b.open === 'boolean' && b.open !== isOpen_()) { p.setProperty('SURVEY_OPEN', b.open ? 'Y' : 'N'); log.push(b.open ? 'Survey OPENED' : 'Survey CLOSED'); }
  if (log.length) audit_(who, 'SETTINGS', '', log.join('; '));
  return { ok: true };
}

function adminChangeKey_(b) {
  const who = admin_(b), k = s_(b.newKey);
  if (s_(b.oldKey) !== adminKey_()) return fail_('DENIED', 'Current password is wrong.');
  if (k.length < 8) return fail_('BAD', 'New password must have at least 8 characters.');
  props_().setProperty('ADMIN_KEY', k);
  audit_(who, 'CHANGE ADMIN PASSWORD', '', '');
  return { ok: true };
}

/* ============================ maintenance ============================ */
// Run once from the editor: creates the tabs and checks that both source lists can be read.
function setup() {
  Object.keys(TABS).forEach(sh_);
  cacheDrop_('org'); cacheDrop_('models');
  const o = org_(), m = models_();
  Logger.log('Stores: ' + o.stores.length + ' (' + o.source + (o.stale ? ', LUMANG KOPYA' : '') + ')');
  Logger.log('Models: AV ' + m.list.AV.length + ', HA ' + m.list.HA.length + ', AC ' + m.list.AC.length + ' (' + m.source + ')');
  Logger.log('OK — puwede nang i-deploy bilang Web app.');
}
// Daily backup copy of the whole Sheet + hourly cleanup of abandoned locks.
function installTriggers() {
  ScriptApp.getProjectTriggers().forEach(t => { if (['backupNow', 'releaseStaleLocks'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('backupNow').timeBased().everyDays(1).atHour(23).create();
  ScriptApp.newTrigger('releaseStaleLocks').timeBased().everyHours(1).create();
  Logger.log('Triggers installed.');
}
function backupNow() {
  const it = DriveApp.getFoldersByName(BACKUP_FOLDER), folder = it.hasNext() ? it.next() : DriveApp.createFolder(BACKUP_FOLDER);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  DriveApp.getFileById(ss.getId()).makeCopy(ss.getName() + ' — backup ' + Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HHmm'), folder);
}
// Ang lock ay kusang nawawala kapag lumampas sa oras (binabasa lang ang "Last Activity"); ito ay paglilinis lang ng Sheet.
function releaseStaleLocks() {
  const lock = LockService.getScriptLock(); if (!lock.tryLock(20000)) return;
  try {
    let n = 0;
    all_('status').forEach((r, i) => {
      if (up_(r[5]) === 'IN PROGRESS' && Date.now() - ms_(r[9]) >= lockMin_() * 60000) {
        setRow_('status', i, [r[0], r[1], r[2], r[3], r[4], 'PENDING', '', '', '', fmt_(), '', '']); n++;
      }
    });
    if (n) audit_('system', 'AUTO-RELEASE LOCKS', n + ' store(s)', 'No activity for ' + lockMin_() + ' minutes');
  } finally { lock.releaseLock(); }
}
