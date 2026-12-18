/**
 * Receptai – išsaugojimo paslauga.
 *
 * Įdiegimas (vieną kartą):
 *   1. Atidarykite lentelę „Receptai – tortai“ → Plėtiniai → Apps Script.
 *   2. Ištrinkite visą tekstą ir įklijuokite šį failą. Išsaugokite (Ctrl+S).
 *   3. Įdiegti → Naujas įdiegimas → tipas „Žiniatinklio programa“.
 *      Vykdyti kaip: Aš.  Kas turi prieigą: Bet kas.  → Įdiegti → leiskite prieigą.
 *   4. Nukopijuokite žiniatinklio programos URL (…/exec) ir įklijuokite svetainėje ⚙ Nustatymai.
 *
 * Paslauga tik prideda ar ištrina pastabas ir žurnalo įrašus, žymi mėgstamus ir
 * įkelia nuotraukas į aplanką „Receptai nuotraukos/Kepimo žurnalas“.
 * Ji nieko neskaito iš kitų jūsų failų.
 */

const PHOTO_FOLDER_NAME = 'Receptai nuotraukos';
const LOG_FOLDER_NAME = 'Kepimo žurnalas';
const SHEETS = {
  notes: { name: 'Mano pastabos', headers: ['recepto_id', 'data', 'tekstas', 'id'] },
  log: { name: 'Kepimo žurnalas', headers: ['recepto_id', 'data', 'proga', 'pastaba', 'nuotraukos', 'id'] },
};
const MAX_PHOTOS = 4;
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

function doGet() {
  return out_({ ok: true, app: 'receptai' });
}

function doPost(e) {
  let req;
  try {
    req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return out_({ ok: false, error: 'Neteisinga užklausa' });
  }
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    switch (req.action) {
      case 'ping': return out_({ ok: true });
      case 'addNote': return out_(addNote_(req));
      case 'addLog': return out_(addLog_(req));
      case 'deleteRow': return out_(deleteRow_(req));
      case 'setFavorite': return out_(setFavorite_(req));
      default: return out_({ ok: false, error: 'Nežinomas veiksmas' });
    }
  } catch (err) {
    return out_({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    try { lock.releaseLock(); } catch (e2) { /* ignore */ }
  }
}

/* ---------- actions ---------- */

function addNote_(req) {
  const recipe = recipeId_(req.recipe);
  const text = clean_(req.text, 2000);
  if (!text) throw new Error('Tuščia pastaba');
  const entry = { id: uid_(), date: today_() };
  appendRow_(SHEETS.notes, [recipe, entry.date, text, entry.id]);
  return { ok: true, entry: { id: entry.id, date: entry.date, text: text } };
}

function addLog_(req) {
  const recipe = recipeId_(req.recipe);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.date || '')) ? String(req.date) : today_();
  const occasion = clean_(req.occasion, 120);
  const text = clean_(req.text, 2000);
  const photos = Array.isArray(req.photos) ? req.photos.slice(0, MAX_PHOTOS) : [];
  const links = [];
  if (photos.length) {
    const folder = logFolder_();
    photos.forEach(function (b64, i) {
      const bytes = Utilities.base64Decode(String(b64));
      if (bytes.length > MAX_PHOTO_BYTES) throw new Error('Per didelė nuotrauka');
      const blob = Utilities.newBlob(bytes, 'image/jpeg', recipe + '-' + date + '-' + (i + 1) + '-' + uid_() + '.jpg');
      const file = folder.createFile(blob);
      links.push('https://drive.google.com/file/d/' + file.getId() + '/view');
    });
  }
  if (!occasion && !text && !links.length) throw new Error('Tuščias įrašas');
  const id = uid_();
  appendRow_(SHEETS.log, [recipe, date, occasion, text, links.join(' '), id]);
  if (links.length && (req.usePhoto === 'pjuvis' || req.usePhoto === 'visas')) {
    setRecipePhoto_(recipe, req.usePhoto === 'visas' ? 'nuotrauka' : 'nuotrauka_pjuvis', links[0]);
  }
  return { ok: true, entry: { id: id, date: date, occasion: occasion, text: text, photos: links } };
}

function deleteRow_(req) {
  const def = SHEETS[req.sheet];
  if (!def) throw new Error('Netinkamas lapas');
  const id = String(req.id || '');
  if (!id) throw new Error('Nėra id');
  const sh = sheet_(def);
  const idCol = def.headers.indexOf('id') + 1;
  const last = sh.getLastRow();
  if (last < 2) return { ok: true };
  const ids = sh.getRange(2, idCol, last - 1, 1).getValues();
  for (let i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0]) === id) { sh.deleteRow(i + 2); return { ok: true }; }
  }
  return { ok: true };
}

function setFavorite_(req) {
  const recipe = recipeId_(req.recipe);
  setRecipeCell_(recipe, 'megstamas', req.value ? 'taip' : '');
  return { ok: true };
}

/* ---------- helpers ---------- */

function recipesSheet_() {
  return SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Receptai');
}

function recipeRow_(recipe) {
  const sh = recipesSheet_();
  const ids = sh.getRange(2, 1, Math.max(1, sh.getLastRow() - 1), 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]).trim() === recipe) return i + 2;
  return 0;
}

function recipeId_(v) {
  const id = String(v || '').trim();
  if (!id || !recipeRow_(id)) throw new Error('Nerastas receptas');
  return id;
}

function columnOf_(name) {
  const sh = recipesSheet_();
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
  let c = head.indexOf(name) + 1;
  if (!c) { c = head.length + 1; sh.getRange(1, c).setValue(name); }
  return c;
}

function setRecipeCell_(recipe, column, value) {
  const row = recipeRow_(recipe);
  if (!row) throw new Error('Nerastas receptas');
  recipesSheet_().getRange(row, columnOf_(column)).setValue(value);
}

function setRecipePhoto_(recipe, column, link) {
  const row = recipeRow_(recipe);
  const cell = recipesSheet_().getRange(row, columnOf_(column));
  const prev = String(cell.getValue() || '').trim();
  cell.setValue(prev ? link + ' ' + prev : link);
}

function sheet_(def) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(def.name);
  if (!sh) {
    sh = ss.insertSheet(def.name);
    sh.getRange(1, 1, 1, def.headers.length).setValues([def.headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function appendRow_(def, values) {
  const sh = sheet_(def);
  const row = sh.getLastRow() + 1;
  const range = sh.getRange(row, 1, 1, values.length);
  range.setNumberFormat('@');
  range.setValues([values.map(function (v) { return String(v); })]);
}

function logFolder_() {
  const folders = DriveApp.getFoldersByName(PHOTO_FOLDER_NAME);
  if (!folders.hasNext()) throw new Error('Nerastas Google Drive aplankas „' + PHOTO_FOLDER_NAME + '“');
  const parent = folders.next();
  const it = parent.getFoldersByName(LOG_FOLDER_NAME);
  return it.hasNext() ? it.next() : parent.createFolder(LOG_FOLDER_NAME);
}

function clean_(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
}

function today_() {
  return Utilities.formatDate(new Date(), 'Europe/Vilnius', 'yyyy-MM-dd');
}

function uid_() {
  return Utilities.getUuid().replace(/-/g, '').slice(0, 12);
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
