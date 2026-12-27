/* Receptai – šeimos tortų receptų knyga.
 * Duomenys skaitomi iš Google Sheets (Receptai, Ingredientai, Gaminimas, Planas, Prekės,
 * Mano pastabos, Kepimo žurnalas). Lentelės ir išsaugojimo paslaugos nuorodos saugomos
 * tik naršyklėje, ne šiame kode.
 */
'use strict';
(() => {
  const TABS = {
    recipes: ['Receptai', 'id'], ingredients: ['Ingredientai', 'recepto_id'], steps: ['Gaminimas', 'recepto_id'],
    plan: ['Planas', 'etapas'], items: ['Prekės', 'skyrius'], notes: ['Mano pastabos', 'tekstas'], log: ['Kepimo žurnalas', 'proga'], prices: ['Kainos', 'parduotuve'],
  };
  const OPTIONAL_TABS = new Set(['plan', 'items', 'notes', 'log', 'prices']);
  const KEY = {
    sheet: 'receptai.sheet', api: 'receptai.api', cache: 'receptai.cache.v2', have: 'receptai.have.', parts: 'receptai.parts.',
    list: 'receptai.list', fav: 'receptai.fav', timers: 'receptai.timers', warm: 'receptai.warm', shop: 'receptai.parduotuve',
  };
  const PRESETS = [0.5, 1, 1.5, 2, 3];
  const COUNT_UNITS = new Set(['vnt', 'a.š.', 'v.š.']);
  const OFF_BY_DEFAULT = /\(\s*2[^)]*variantas|nebūtina/i;
  const SECTION_ORDER = ['Mėsa ir paukštiena', 'Daržovės ir žalumynai', 'Pieno produktai', 'Kiaušiniai', 'Miltai ir kepimo reikmenys', 'Cukrus ir saldikliai', 'Šokoladas ir kakava',
    'Riešutai ir džiovinti vaisiai', 'Uogos ir vaisiai', 'Prieskoniai ir kvapai', 'Kita'];
  const COMBINED = '__bendras';

  const $app = document.getElementById('app');
  const $toast = document.getElementById('toast');
  const state = {
    data: null, q: '', filter: '', type: '', sk: '', mult: {}, kg: {}, section: {}, wake: null, wakeWanted: false,
    overlay: null, cook: null, preview: null, busy: false,
  };

  /* ---------------- helpers ---------------- */
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } },
  };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const str = (v) => (v == null ? '' : String(v).trim());
  const num = (v) => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    const s = str(v).replace(/\s/g, '').replace(',', '.');
    if (!s) return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  };
  const fold = (s) => str(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const collator = new Intl.Collator('lt', { sensitivity: 'base' });
  const nf = new Intl.NumberFormat('lt-LT', { maximumFractionDigits: 1 });
  const nf2 = new Intl.NumberFormat('lt-LT', { maximumFractionDigits: 2 });
  const pad2 = (n) => String(n).padStart(2, '0');
  const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
  const fmtIsoDate = (iso) => {
    const m = str(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return str(iso);
    return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString('lt-LT', { year: 'numeric', month: 'long', day: 'numeric' });
  };
  const fmtTime = (d) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  const fmtDay = (d) => { const s = d.toLocaleDateString('lt-LT', { weekday: 'long', month: 'long', day: 'numeric' }); return s.charAt(0).toUpperCase() + s.slice(1); };
  function fmtDuration(min) {
    if (min < 60) return `${Math.round(min)} min`;
    if (min < 20 * 60) {
      const h = Math.round((min / 60) * 2) / 2;
      return `${h === 1.5 ? '1½' : nf.format(h)} val.`;
    }
    const d = Math.round((min / 1440) * 2) / 2;
    return `${d === 1.5 ? '1½' : nf.format(d)} d.`;
  }
  const plural = (n, one, few, many) => {
    const a = n % 10, b = n % 100;
    if (a === 1 && b !== 11) return one;
    if (a >= 2 && a <= 9 && (b < 11 || b > 19)) return few;
    return many;
  };

  let toastTimer;
  function toast(msg) {
    $toast.textContent = msg;
    $toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $toast.classList.remove('show'), 2800);
  }

  const svg = (d, w = 18, extra = '') => `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra}>${d}</svg>`;
  const ICON = {
    play: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
    cart: svg('<path d="M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h8.9a1 1 0 0 0 1-.8L20 8H6.2"/><circle cx="9" cy="20" r="1.4"/><circle cx="17" cy="20" r="1.4"/>'),
    sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
    close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
    search: svg('<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>', 16),
    image: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="12" cy="12" r="3.2"/>'),
    share: svg('<path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7"/><path d="M16 6l-4-4-4 4"/><path d="M12 2v13"/>'),
    download: svg('<path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M5 21h14"/>'),
    clock: svg('<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6"/>', 16),
    calendar: svg('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
    plus: svg('<path d="M12 5v14M5 12h14"/>'),
    calc: svg('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01"/>'),
    star: '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17.2 6.6 20.1l1-6.1L3.2 9.7l6.1-.9z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>',
    starOff: '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17.2 6.6 20.1l1-6.1L3.2 9.7l6.1-.9z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
    trash: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', 16),
    camera: svg('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>'),
  };

  /* ---------------- sheet & save service ---------------- */
  function sheetIdFrom(input) {
    const s = str(input);
    const m = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/);
    if (m) return m[1];
    return /^[a-zA-Z0-9_-]{20,}$/.test(s) ? s : null;
  }
  const apiUrlFrom = (input) => {
    const s = str(input);
    return /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(s) ? s : null;
  };
  state.sk = store.get('receptai.skyrius', '');
  const getSheetId = () => store.get(KEY.sheet, null);
  const getApi = () => store.get(KEY.api, null);

  async function api(action, payload) {
    const url = getApi();
    if (!url) throw new Error('no-api');
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, ...payload }),
    });
    let j;
    try { j = await res.json(); } catch { throw new Error('Išsaugojimo paslauga neatsakė teisingai'); }
    if (!j.ok) throw new Error(j.error || 'Nepavyko išsaugoti');
    return j;
  }

  async function fetchTab(id, name, must) {
    const url = `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:json&headers=1&sheet=${encodeURIComponent(name)}&t=${Date.now()}`;
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const txt = await res.text();
    const a = txt.indexOf('{'), b = txt.lastIndexOf('}');
    if (a < 0 || b < a) throw new Error('not-shared');
    const json = JSON.parse(txt.slice(a, b + 1));
    if (json.status === 'error') throw new Error((json.errors && json.errors[0] && json.errors[0].detailed_message) || 'sheet-error');
    const cols = json.table.cols.map((c, i) => str(c.label) || 'col' + i);
    if (must && !cols.includes(must)) throw new Error('bad-tab:' + name);
    return json.table.rows.map((r) => {
      const o = {};
      cols.forEach((c, i) => {
        const cell = r.c[i];
        let v = cell == null ? '' : (cell.v != null ? cell.v : (cell.f != null ? cell.f : ''));
        if (typeof v === 'string' && /^Date\(/.test(v)) v = cell.f || '';
        o[c] = v;
      });
      return o;
    });
  }

  async function loadRaw(id) {
    const entries = await Promise.all(Object.entries(TABS).map(async ([k, [name, must]]) => {
      try { return [k, await fetchTab(id, name, must)]; } catch (e) { if (OPTIONAL_TABS.has(k)) return [k, []]; throw e; }
    }));
    return Object.fromEntries(entries);
  }

  function photoUrl(u, w = 1400) {
    u = str(u);
    if (!u) return '';
    const m = u.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=\w+&)?id=)([\w-]{20,})/);
    if (m) return `https://lh3.googleusercontent.com/d/${m[1]}=w${w}`;
    return /^https:\/\//.test(u) ? u : '';
  }
  const splitLinks = (v) => [...new Set(str(v).split(/[\s,]+/).map((x) => photoUrl(x)).filter(Boolean))];

  function mergeOrder(base, extra) {
    const out = base.slice();
    let last = -1;
    for (const p of extra) {
      const i = out.indexOf(p);
      if (i >= 0) { last = i; continue; }
      out.splice(last + 1, 0, p);
      last += 1;
    }
    return out;
  }
  const sortName = (name) => str(name).replace(/^tortas\s+/i, '').replace(/[„“"”«»]/g, '').trim();

  function buildModel(raw) {
    const byId = new Map();
    for (const r of raw.recipes || []) {
      const id = str(r.id);
      if (!id || byId.has(id)) continue;
      byId.set(id, {
        id,
        name: str(r.pavadinimas) || id,
        size: str(r.dydis),
        source: str(r.saltinis),
        desc: str(r.aprasymas),
        weight: num(r.svoris_kg),
        weightExact: /^pdf|recept/i.test(str(r.svoris_saltinis)),
        level: str(r.sudetingumas),
        sk: str(r.skyrius) || 'Saldumynai',
        type: str(r.tipas) || 'Tortai',
        tags: str(r.zymos).split(',').map((t) => t.trim()).filter(Boolean),
        favSheet: /^(taip|1|true|yes|x)$/i.test(str(r.megstamas)),
        photos: [
          ...splitLinks(r.nuotrauka_pjuvis).map((src) => ({ src, label: 'Pjūvis' })),
          ...splitLinks(r.nuotrauka).map((src) => ({ src, label: 'Visas tortas' })),
        ],
        ings: [], steps: [], parts: [], plan: [], notes: [], log: [],
      });
    }
    for (const r of raw.ingredients || []) {
      const rec = byId.get(str(r.recepto_id));
      if (!rec) continue;
      const qty = num(r.kiekis);
      const name = str(r.ingredientas);
      if (!name && qty == null) continue;
      rec.ings.push({ part: str(r.dalis) || 'Ingredientai', qty, qtyTo: num(r.kiekis_iki), unit: str(r.vienetas), name, item: str(r.preke), note: str(r.pastaba) });
    }
    for (const r of raw.steps || []) {
      const rec = byId.get(str(r.recepto_id));
      const text = str(r.tekstas);
      if (!rec || !text) continue;
      rec.steps.push({ part: str(r.dalis) || 'Gaminimas', note: /^pastab/i.test(str(r.tipas)), text });
    }
    for (const r of raw.plan || []) {
      const rec = byId.get(str(r.recepto_id));
      const title = str(r.etapas);
      if (!rec || !title) continue;
      rec.plan.push({ title, work: num(r.darbas_min) || 0, wait: num(r.laukti_min) || 0, waitText: str(r.laukimas) });
    }
    for (const r of raw.notes || []) {
      const rec = byId.get(str(r.recepto_id));
      const text = str(r.tekstas);
      if (!rec || !text) continue;
      rec.notes.push({ id: str(r.id), date: str(r.data), text });
    }
    for (const r of raw.log || []) {
      const rec = byId.get(str(r.recepto_id));
      if (!rec) continue;
      const entry = { id: str(r.id), date: str(r.data), occasion: str(r.proga), text: str(r.pastaba), photos: splitLinks(r.nuotraukos) };
      if (!entry.occasion && !entry.text && !entry.photos.length) continue;
      rec.log.push(entry);
    }
    const items = new Map();
    for (const r of raw.items || []) {
      const name = str(r.preke);
      if (!name) continue;
      items.set(name, { section: str(r.skyrius) || 'Kita', size: num(r.pakuote_kiekis), unit: str(r.pakuote_vienetas), label: str(r.pakuote_pavadinimas) });
    }
    const prices = new Map();
    for (const r of raw.prices || []) {
      const name = str(r.preke), shop = str(r.parduotuve), size = num(r.kiekis), full = num(r.kaina);
      if (!name || !shop || !size || full == null || !/^taip$/i.test(str(r.naudoti))) continue;
      const card = num(r.kaina_su_kortele);
      if (!prices.has(name)) prices.set(name, []);
      prices.get(name).push({ shop, title: str(r.produktas) || name, size, unit: /^vnt/i.test(str(r.vienetas)) ? 'vnt' : 'g', loose: /sveriam/i.test(str(r.vienetas)),
        price: card != null && card < full ? card : full, link: /^https:\/\//.test(str(r.nuoroda)) ? str(r.nuoroda) : '', date: str(r.data), out: /^neturi/i.test(str(r.pastaba)) });
    }
    for (const [name, packs] of prices) if (packs.some((p) => !p.out)) prices.set(name, packs.filter((p) => !p.out)); // sold-out packs count only when there is nothing else
    const recipes = [...byId.values()];
    for (const rec of recipes) {
      const order = mergeOrder([...new Set(rec.ings.map((i) => i.part))], [...new Set(rec.steps.map((s) => s.part))]);
      rec.parts = order.map((name) => ({ name, ings: rec.ings.filter((i) => i.part === name), steps: rec.steps.filter((s) => s.part === name) }));
      rec.photo = rec.photos.length ? rec.photos[0].src : '';
      rec.sortKey = sortName(rec.name);
      rec.totalMin = rec.plan.reduce((s, p) => s + p.work + p.wait, 0);
      rec.notes.sort((a, b) => b.date.localeCompare(a.date));
      rec.log.sort((a, b) => b.date.localeCompare(a.date));
      rec.search = fold([rec.name, rec.desc, rec.source, rec.tags.join(' '), ...rec.ings.map((i) => i.name + ' ' + i.item)].join(' '));
    }
    recipes.sort((a, b) => collator.compare(a.sortKey, b.sortKey));
    return { recipes, byId, items, prices };
  }

  /* ---------------- favourites ---------------- */
  const favOverrides = () => store.get(KEY.fav, {});
  const isFav = (rec) => { const o = favOverrides(); return rec.id in o ? !!o[rec.id] : rec.favSheet; };
  function cleanFavOverrides() {
    if (!state.data) return;
    const o = favOverrides();
    let changed = false;
    for (const id of Object.keys(o)) {
      const rec = state.data.byId.get(id);
      if (!rec || (getApi() && rec.favSheet === !!o[id])) { delete o[id]; changed = true; }
    }
    if (changed) store.set(KEY.fav, o);
  }
  async function toggleFav(rec) {
    const next = !isFav(rec);
    const o = favOverrides(); o[rec.id] = next; store.set(KEY.fav, o);
    document.querySelectorAll(`[data-action="fav"][data-id="${CSS.escape(rec.id)}"]`).forEach((b) => {
      b.setAttribute('aria-pressed', String(next)); b.innerHTML = next ? ICON.star : ICON.starOff;
    });
    if (getApi()) {
      try { await api('setFavorite', { recipe: rec.id, value: next }); rec.favSheet = next; } catch (e) { toast('Mėgstamas pažymėtas tik šiame įrenginyje'); }
    }
  }

  /* ---------------- quantities ---------------- */
  function roundQty(q, unit) {
    if (COUNT_UNITS.has(unit)) return Math.round(q * 4) / 4;
    if (q >= 20) return Math.round(q);
    if (q >= 3) return Math.round(q * 2) / 2;
    return Math.round(q * 10) / 10;
  }
  function fmtNum(q, unit) {
    // Pinches like 0,1 a.š. would round to 0 with the quarter steps below, so keep them as decimals.
    if (COUNT_UNITS.has(unit) && q > 0 && q < 0.25) return nf2.format(q);
    const r = roundQty(q, unit);
    if (COUNT_UNITS.has(unit)) {
      const w = Math.floor(r + 1e-9);
      const fr = { 25: '¼', 50: '½', 75: '¾' }[Math.round((r - w) * 100)] || '';
      if (!fr) return String(w);
      return (w ? String(w) : '') + fr;
    }
    return nf.format(r);
  }
  function fmtAmount(g, m) {
    if (g.qty == null) return { text: g.unit, word: true };
    let t = fmtNum(g.qty * m, g.unit);
    if (g.qtyTo != null) t += '–' + fmtNum(g.qtyTo * m, g.unit);
    return { text: g.unit ? t + ' ' + g.unit : t, word: false };
  }
  /* Amounts written inside text are marked in the sheet with braces, e.g. "(arba {4 tryniai})" or
   * "aptepkite ~{120 g} kremo". They are scaled with the multiplier and shown highlighted. */
  function scaleBraces(escapedText, m) {
    return escapedText.replace(/\{([^{}]+)\}/g, (_, inner) => {
      if (m === 1) return inner;
      const unit = /\d\s*(g|ml)(?![a-ząčęėįšųūž])/i.test(inner) ? 'g' : 'vnt';
      return `<b class="scaled">${inner.replace(/\d+(?:[,.]\d+)?/g, (n) => fmtNum(num(n) * m, unit))}</b>`;
    });
  }
  const fmtMult = (m) => (m === 0.5 ? '½' : m === 1.5 ? '1½' : nf2.format(m));
  const getMult = (id) => state.mult[id] || 1;

  /* ---------------- shopping list ---------------- */
  const partsWithItems = (rec) => rec.parts.filter((p) => p.ings.some((g) => g.item));
  function enabledParts(rec) {
    const saved = store.get(KEY.parts + rec.id, {});
    const set = new Set();
    for (const p of partsWithItems(rec)) {
      const on = p.name in saved ? saved[p.name] : !OFF_BY_DEFAULT.test(p.name);
      if (on) set.add(p.name);
    }
    return set;
  }
  /* sel: [{ rec, m }] → items with summed amounts, shop section and package count */
  function shoppingList(sel) {
    const map = new Map();
    for (const { rec, m } of sel) {
      const parts = enabledParts(rec);
      for (const p of rec.parts) {
        if (!parts.has(p.name)) continue;
        for (const g of p.ings) {
          if (!g.item) continue;
          let e = map.get(g.item);
          if (!e) { e = { item: g.item, units: new Map(), words: new Set() }; map.set(g.item, e); }
          if (g.qty == null) { if (g.unit) e.words.add(g.unit); continue; }
          let x = e.units.get(g.unit);
          if (!x) { x = { min: 0, max: 0, range: false }; e.units.set(g.unit, x); }
          x.min += g.qty * m;
          x.max += (g.qtyTo != null ? g.qtyTo : g.qty) * m;
          if (g.qtyTo != null) x.range = true;
        }
      }
    }
    const meta = (state.data && state.data.items) || new Map();
    const unitRank = (u) => (u === 'g' ? 0 : u === 'vnt' ? 1 : 2);
    return [...map.values()].map((e) => {
      let parts = [...e.units].sort((a, b) => unitRank(a[0]) - unitRank(b[0])).map(([u, x]) => fmtNum(x.min, u) + (x.range ? '–' + fmtNum(x.max, u) : '') + (u ? ' ' + u : ''));
      if (!parts.length) parts = [...e.words];
      const info = meta.get(e.item) || {};
      let pack = '';
      if (info.size && info.unit && e.units.has(info.unit)) {
        const n = Math.max(1, Math.ceil(e.units.get(info.unit).max / info.size - 0.02));
        pack = /^kiauš/i.test(info.label) ? `≈ ${n} ${info.label}` : `${n} ${info.label}`;
      }
      return { item: e.item, text: parts.join(' + '), section: info.section || 'Kita', pack };
    }).sort((a, b) => {
      const sa = SECTION_ORDER.indexOf(a.section), sb = SECTION_ORDER.indexOf(b.section);
      return (sa < 0 ? 99 : sa) - (sb < 0 ? 99 : sb) || collator.compare(a.item, b.item);
    });
  }
  /* ---------------- costs ----------------
   * Prices come from the sheet tab "Kainos" (one row per shop pack; the loyalty-card price is used when there is one).
   * "Pirkti" = whole packs of everything not ticked as "Jau turiu". "Sunaudojama" = value of all ingredients used. */
  const SPOON = { // grams in [a.š., v.š.]
    'Cukrus': [4, 12], 'Rudasis cukrus': [4, 12], 'Miltai': [3, 8], 'Kukurūzų krakmolas': [3, 8], 'Cukraus pudra': [3, 8], 'Kakava': [2.5, 7], 'Druska': [6, 18],
    'Kepimo milteliai': [4, 12], 'Cinamonas': [2.6, 8], 'Aliejus': [4.6, 14], 'Kondensuotas pienas (saldintas)': [7, 20],
    'Virtas kondensuotas pienas (karamelė)': [7, 20], 'Medus (tamsus / grikių)': [7, 21],
    'Aguonos': [3, 9], 'Tirpi kava': [1.5, 4], 'Maltas imbieras': [2, 6], 'Muskato riešutas': [2.2, 7], 'Kvapieji pipirai (malti)': [2, 6],
    'Gvazdikėliai (malti)': [2.1, 6.5], 'Meduolių prieskoniai': [2, 6],
    'Matcha arbata': [2, 6], 'Kuminas': [2.1, 6], 'Kalendra': [1.8, 5], 'Čili dribsniai': [2, 6], 'Ciberžolė': [3, 9], 'Aitrioji paprika': [2.3, 7], 'Želatina': [3.3, 10], 'Pankolio sėklos': [2, 6], 'Vanilinis cukrus': [4, 12], 'Česnakai': [3, 9], 'Imbieras (šviežias)': [2, 6],
    'Chia sėklos': [4, 12], 'Agavų sirupas': [7, 21], 'Juodieji pipirai': [2.3, 7], 'Mairūnas': [0.6, 2], 'Saldžioji paprika': [2.3, 7],
    'Rūkyta paprika': [2.3, 7], 'Petražolės': [1.3, 4], 'Krapai arba svogūnų laiškai': [1.3, 4], 'Parmezanas': [2, 6], 'Džiovinti baravykai': [1.7, 5],
  };
  const PIECE = { // grams in one piece / leaf / tin / handful
    'Citrina|vnt': 120, 'Apelsinas|vnt': 200, 'Vanilė (pasta / ekstraktas)|vnt': 5, 'Juodas šokoladas|vnt': 100, 'Cinamonas|vnt': 3, 'Želatina|lapelis': 1.7,
    'Virtas kondensuotas pienas (karamelė)|sk.': 397, 'Virtas kondensuotas pienas (karamelė)|ind.': 397, 'Kondensuotas pienas (saldintas)|sk.': 397, 'Šaldytos avietės|sauja': 50,
    'Laimas|vnt': 70, 'Tonka pupelės|vnt': 1.5, 'Oreo sausainiai|pak.': 154, 'Oreo sausainiai|vnt': 11, 'Bananai|vnt': 130, 'Morkos|vnt': 100, 'Rūgštūs obuoliai|vnt': 220,
    'Braškės|pak.': 250, 'Šviežios avietės|pak.': 125, 'Damų piršteliai|vnt': 10, 'Aguonos|stiklinė': 130,
    'Kriaušės|vnt': 180, 'Figos (džiovintos)|vnt': 20, 'Figos (šviežios)|vnt': 50, 'Migdolų ekstraktas|vnt': 0.05, 'Grietinėlės standiklis|pak.': 9,
    'Šviežias čiobrelis|vnt': 1, 'Svogūnai|vnt': 150, 'Česnakai|skiltelės': 5, 'Lauro lapai|vnt': 0.2,
    'Miltai|stiklinė': 130, 'Miltai|stiklinės': 130, 'Cukraus pudra|stiklinė': 120, 'Kefyras|stiklinė': 200, 'Baltasis vynas (sausas)|stiklinė': 200,
    'Kondensuotas pienas (saldintas)|ind.': 397, 'Cukrus|stiklinės': 170, 'Cukrus|stiklinė': 170, 'Konservuoti vaisiai|sk.': 470,
    'Salierai (stiebai)|stiebai': 50, 'Razinos|sauja': 40, 'Kmynai|sauja': 10, 'Raudonieji svogūnai|vnt': 120, 'Česnakai|skiltelė': 5, 'Kardamonas|vnt': 0.2, 'Gvazdikėliai|vnt': 0.1, 'Cinamono lazdelės|vnt': 3, 'Sausos mielės|pak.': 7,
  };
  const EGG_PARTS = { 'Kiaušiniai': ['whole', 0], 'Kiaušiniai (be lukšto)': ['whole', 50], 'Kiaušiniai (tryniai)': ['yolk', 18], 'Kiaušiniai (baltymai)': ['white', 33] };
  function toGrams(item, q, unit, name) {
    if (item === 'Kava (espresso)') return unit === 'g' || unit === 'ml' ? q * 0.2 : null; // brewed coffee → ground coffee
    if (unit === 'g' || unit === 'ml') {
      if (item !== 'Citrina' && item !== 'Apelsinas') return q;
      return q / (/žievel/i.test(name) ? 0.04 : /sul[čt]/i.test(name) && !/kubel/i.test(name) ? 0.38 : 0.65); // juice, zest or flesh → whole fruit
    }
    if (unit === 'kg' || unit === 'l') return q * 1000;
    if (unit === 'a.š.' || unit === 'v.š.') { const g = q * (SPOON[item] || [5, 15])[unit === 'a.š.' ? 0 : 1]; return item === 'Citrina' || item === 'Laimas' ? g / 0.38 : g; }
    const one = PIECE[item + '|' + unit];
    return one ? q * one : null;
  }
  /* What is needed, in the units the packs are sold in: Map(product → { q, max, items }). Eggs, whites and yolks become whole eggs. */
  function priceNeeds(sel, skip) {
    const need = new Map(), unknown = new Set(), eggs = { whole: [0, 0], yolk: [0, 0], white: [0, 0], items: new Set() };
    const prices = state.data.prices;
    for (const { rec, m } of sel) {
      const parts = enabledParts(rec);
      for (const g of rec.ings) {
        if (!g.item || g.qty == null || !parts.has(g.part) || (skip && skip.has(g.item))) continue;
        const hi = (g.qtyTo != null ? g.qtyTo : g.qty) * m, mid = (g.qty * m + hi) / 2;
        const egg = EGG_PARTS[g.item];
        if (egg && (g.unit === 'g' || g.unit === 'a.š.' || (g.unit === 'vnt' && egg[0] !== 'white'))) {
          const k = g.unit === 'vnt' ? 1 : (g.unit === 'g' ? 1 : 5) / (egg[1] || 50);
          eggs[egg[0]][0] += mid * k; eggs[egg[0]][1] += hi * k; eggs.items.add(g.item);
          continue;
        }
        const packs = prices.get(g.item);
        if (!packs) { unknown.add(g.item); continue; }
        const f = packs[0].unit === 'vnt' ? (g.unit === 'vnt' ? 1 : null) : toGrams(g.item, 1, g.unit, g.name);
        if (f == null) { unknown.add(g.item); continue; }
        const e = need.get(g.item) || { q: 0, max: 0, items: [g.item] };
        e.q += mid * f; e.max += hi * f;
        need.set(g.item, e);
      }
    }
    if (eggs.items.size) {
      const n = (i) => eggs.whole[i] + Math.max(eggs.yolk[i], eggs.white[i]);
      if (prices.has('Kiaušiniai')) need.set('Kiaušiniai', { q: n(0), max: n(1), items: [...eggs.items] });
      else eggs.items.forEach((i) => unknown.add(i));
    }
    return { need, unknown };
  }
  /* Cheapest set of packs from one shop that covers the amount (2 % short is fine, like in the package counts). */
  function bestPacks(packs, q) {
    const loose = packs.filter((p) => p.loose).sort((a, b) => a.price / a.size - b.price / b.size)[0];
    if (loose) return { pay: q * loose.price / loose.size, got: q, picks: [{ p: loose, n: 0 }] };
    const list = [...packs].sort((a, b) => b.size - a.size);
    let best = null;
    const walk = (i, left, pay, got, picks) => {
      if (best && pay > best.pay + 1e-9) return;
      if (left <= q * 0.02) {
        if (!best || pay < best.pay - 1e-9 || got > best.got) best = { pay, got, picks };
        return;
      }
      if (i === list.length) return;
      const p = list[i];
      for (let n = Math.max(1, Math.ceil(left / p.size - 0.02)); n >= 0; n--) walk(i + 1, left - n * p.size, pay + n * p.price, got + n * p.size, n ? [...picks, { p, n }] : picks);
    };
    walk(0, q, 0, 0, []);
    return best;
  }
  /* Everyday shops can be chosen; baking-supply shops (few products) are used only for what the everyday shops do not have. */
  const MAIN_SHOP_MIN = 20;
  function shopNames() {
    const n = new Map();
    for (const packs of state.data.prices.values()) for (const s of new Set(packs.map((p) => p.shop))) n.set(s, (n.get(s) || 0) + 1);
    return [...n].filter(([, c]) => c >= MAIN_SHOP_MIN).map(([s]) => s).sort(collator.compare);
  }
  function getShop() { const s = store.get(KEY.shop, ''); return s && shopNames().includes(s) ? s : ''; }
  function choose(item, q, shop) {
    const by = new Map();
    for (const p of state.data.prices.get(item)) { if (!by.has(p.shop)) by.set(p.shop, []); by.get(p.shop).push(p); }
    if (shop && by.has(shop)) return { ...bestPacks(by.get(shop), q), shop };
    if (shop && shopNames().some((s) => by.has(s))) return null;
    let best = null;
    for (const [name, packs] of by) { const b = { ...bestPacks(packs, q), shop: name }; if (!best || b.pay < best.pay - 1e-9) best = b; }
    return best;
  }
  function costs(sel, have, shop) {
    if (!state.data.prices.size) return null;
    const all = priceNeeds(sel), buy = priceNeeds(sel, have);
    if (!all.need.size) return null;
    let used = 0, pay = 0, date = '';
    const rows = new Map(), notIn = [], special = [], out = [], main = shopNames();
    for (const [item, e] of all.need) {
      const c = choose(item, e.max, shop) || choose(item, e.max, '');
      used += c.pay * e.q / c.got;
      for (const { p } of c.picks) if (p.date > date) date = p.date;
    }
    for (const [item, e] of buy.need) {
      const c = choose(item, e.max, shop);
      if (!c) { notIn.push(item); continue; }
      pay += c.pay;
      if (!main.includes(c.shop)) special.push([item, c]);
      if (c.picks.some(({ p }) => p.out)) out.push(item);
      rows.set(e.items.includes(item) ? item : e.items[0], c);
    }
    const byName = (a, b) => collator.compare(a, b);
    return { used, pay, rows, date, known: all.need.size, special, out: out.sort(byName), notIn: notIn.sort(byName), unknown: [...all.unknown].sort(byName), unknownBuy: [...buy.unknown].sort(byName) };
  }
  const nfEur = new Intl.NumberFormat('lt-LT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const eur = (v) => nfEur.format(v) + ' €';
  const picksText = (c) => `${c.shop} · ${c.picks[0].n ? '' : '≈ '}${eur(c.pay)} · ` + c.picks.map(({ p, n }) => (n > 1 ? n + ' × ' : '') + p.title + (p.out ? ' – dabar neturi' : '')).join(' + ');
  function costLineHtml(rec) {
    const c = costs([{ rec, m: getMult(rec.id) }], getHave(rec.id), getShop());
    if (!c || c.unknown.length >= c.known) return ''; // too few prices to say anything useful
    const from = c.unknown.length ? 'nuo ' : '≈ ';
    return `<button class="cost-line" data-action="shop" title="Atidaryti pirkinių sąrašą su kainomis"><span>Sunaudojama <b>${from}${eur(c.used)}</b></span><span>Pirkti <b>${c.unknownBuy.length || c.notIn.length ? 'nuo ' : '≈ '}${eur(c.pay)}</b></span>${c.unknown.length ? `<small>${c.unknown.length} ${plural(c.unknown.length, 'produktas', 'produktai', 'produktų')} be kainos</small>` : ''}</button>`;
  }
  function costCardHtml(ctx) {
    const shop = getShop(), have = getHave(ctx.key), c = costs(ctx.sel, have, shop);
    if (!c) return '';
    const opts = ['', ...shopNames()].map((s) => {
      const x = costs(ctx.sel, have, s);
      return `<button data-action="price-shop" data-shop="${esc(s)}" aria-pressed="${s === shop}">${esc(s || 'Pigiausiai')}<b>${eur(x.pay)}</b><small>${x.notIn.length ? `nerasta ${x.notIn.length}` : !s ? 'kur pigiau' : x.special.length ? '+ kitur' : x.unknownBuy.length ? 'tik su kaina' : 'viskas čia'}</small></button>`;
    }).join('');
    const vague = ctx.sel.some(({ rec }) => { const on = enabledParts(rec); return rec.ings.some((g) => g.item && g.qty == null && on.has(g.part)); });
    const old = /^\d{4}-\d\d-\d\d$/.test(c.date) && Date.now() - new Date(c.date).getTime() > 21 * 864e5;
    return `<section class="cost" aria-label="Kaina">
      <div class="cost-nums"><div><span>Pirkti</span><b>${eur(c.pay)}</b><small>sveikos pakuotės, be „jau turiu“</small></div>
        <div><span>Sunaudojama</span><b>${eur(c.used)}</b><small>tikroji kaina, įskaičiuota ir tai, ką turite</small></div></div>
      <div class="cost-shops" role="group" aria-label="Parduotuvė">${opts}</div>
      ${c.notIn.length ? `<p class="hint">${esc(shop)} – nerasta: ${esc(c.notIn.join(', '))}.</p>` : ''}
      ${c.special.length ? `<p class="hint"><b>Iš kitų parduotuvių:</b> ${esc(c.special.map(([i, x]) => `${i} (${x.shop}, ${eur(x.pay)})`).join(', '))}. Siuntimas neįskaičiuotas.</p>` : ''}
      ${c.out.length ? `<p class="hint">Dabar išparduota (skaičiuojama paskutinė kaina): ${esc(c.out.join(', '))}.</p>` : ''}
      ${c.unknown.length ? `<p class="hint"><b>Be kainos, neįskaičiuota:</b> ${esc(c.unknown.join(', '))}.</p>` : ''}
      ${vague ? '<p class="hint">Kiekiai „šiek tiek“ ar „pagal skonį“ neįskaičiuoti.</p>' : ''}
      <p class="hint">Kainos internetu ${esc(c.date)}, su nuolaidų kortele.${old ? ' <b>Kainos senos – galėjo pasikeisti.</b>' : ''}</p>
    </section>`;
  }
  const getHave = (key) => new Set(store.get(KEY.have + key, []));
  const setHave = (key, set) => store.set(KEY.have + key, [...set]);
  const getList = () => store.get(KEY.list, []).filter((x) => state.data && state.data.byId.has(x.id));
  const setList = (l) => { store.set(KEY.list, l); syncCartBadge(); };
  function syncCartBadge() {
    const n = state.data ? getList().length : 0;
    const a = document.getElementById('cart-link');
    if (!a) return;
    a.hidden = n === 0;
    const b = a.querySelector('.badge-n');
    if (b) b.textContent = String(n);
  }

  /* ---------------- keep screen on ---------------- */
  const wakeSupported = 'wakeLock' in navigator;
  async function setWake(on) {
    state.wakeWanted = on;
    if (on) {
      try {
        state.wake = await navigator.wakeLock.request('screen');
        state.wake.addEventListener('release', () => { state.wake = null; syncWake(); });
      } catch {
        state.wakeWanted = false;
        toast('Ši naršyklė neleidžia išlaikyti ekrano įjungto');
      }
    } else {
      try { if (state.wake) await state.wake.release(); } catch { /* ignore */ }
      state.wake = null;
    }
    syncWake();
  }
  function syncWake() {
    document.querySelectorAll('[data-action="wake"]').forEach((b) => {
      b.setAttribute('aria-pressed', String(state.wakeWanted));
      b.classList.toggle('on', state.wakeWanted);
      b.querySelector('span').textContent = state.wakeWanted ? 'Ekranas neužges ✓' : 'Ekranas neužges';
    });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.wakeWanted && !state.wake) setWake(true);
  });
  const wakeButton = (cls = 'btn sm') => (wakeSupported
    ? `<button class="${cls}" data-action="wake" aria-pressed="${state.wakeWanted}" title="Neleisti ekranui užgesti, kol gaminate">${ICON.sun}<span>${state.wakeWanted ? 'Ekranas neužges ✓' : 'Ekranas neužges'}</span></button>`
    : '');

  /* ---------------- timers ---------------- */
  const TIME_RE = /(\d+(?:[,.]\d+)?)(?:\s*[–-]\s*(\d+(?:[,.]\d+)?))?\s*(min|val|sek)[a-ząčęėįšųūž]*\.?/gi;
  /* Links in step/note text (video lessons, author's documents) become clickable. Text around them still gets
   * scaled amounts and timer buttons; links to this site open in the same tab. */
  const URL_RE = /https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]]/g;
  const SITE_RE = /^https:\/\/smogikas\.github\.io\/receptai\/?/;
  function richText(text, m, label) {
    const part = (t) => withTimers(scaleBraces(esc(t), m), label);
    let out = '', last = 0;
    for (const mt of String(text).matchAll(URL_RE)) {
      const u = mt[0];
      out += part(text.slice(last, mt.index));
      if (SITE_RE.test(u)) {
        out += `<a href="${esc(u.replace(SITE_RE, '') || '#/')}">${esc('atidaryti receptą')}</a>`;
      } else {
        const shown = u.replace(/^https?:\/\/(www\.)?/, '');
        out += `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(shown.length > 48 ? shown.slice(0, 45) + '…' : shown)}</a>`;
      }
      last = mt.index + u.length;
    }
    return out + part(text.slice(last));
  }
  function withTimers(escapedText, label) {
    return escapedText.replace(TIME_RE, (match, a, b, unit) => {
      const n = num(a);
      if (!n) return match;
      const mult = /^v/i.test(unit) ? 3600 : /^s/i.test(unit) ? 1 : 60;
      const sec = Math.round(n * mult);
      if (sec < 10 || sec > 48 * 3600) return match;
      return `<button type="button" class="tmr" data-action="timer" data-sec="${sec}" data-label="${esc(label + ' · ' + match.trim())}" title="Paleisti laikmatį">${ICON.clock}${match}</button>`;
    });
  }
  let timerTick = null, audioCtx = null, alarmTimer = null;
  const getTimers = () => store.get(KEY.timers, []);
  const setTimers = (t) => { store.set(KEY.timers, t); renderTimers(); };
  function startTimer(sec, label) {
    try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume(); } catch { /* ignore */ }
    const t = getTimers();
    t.push({ id: Date.now().toString(36), label, end: Date.now() + sec * 1000, total: sec, done: false });
    setTimers(t);
    toast('Laikmatis paleistas: ' + fmtDuration(sec / 60).replace(' min', ' min.'));
  }
  function beep() {
    if (!audioCtx) return;
    try {
      const now = audioCtx.currentTime;
      [0, 0.28, 0.56].forEach((d) => {
        const o = audioCtx.createOscillator(), g = audioCtx.createGain();
        o.type = 'sine'; o.frequency.value = 880;
        g.gain.setValueAtTime(0.0001, now + d); g.gain.exponentialRampToValueAtTime(0.4, now + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, now + d + 0.22);
        o.connect(g).connect(audioCtx.destination); o.start(now + d); o.stop(now + d + 0.25);
      });
    } catch { /* ignore */ }
  }
  function renderTimers() {
    let dock = document.getElementById('timers');
    const t = getTimers();
    if (!t.length) {
      if (dock) dock.remove();
      clearInterval(timerTick); timerTick = null;
      clearInterval(alarmTimer); alarmTimer = null;
      return;
    }
    if (!dock) { dock = document.createElement('div'); dock.id = 'timers'; dock.className = 'timers'; dock.setAttribute('aria-live', 'polite'); document.body.appendChild(dock); }
    const now = Date.now();
    let ringing = false;
    dock.innerHTML = t.map((x) => {
      const left = Math.max(0, Math.round((x.end - now) / 1000));
      if (left === 0) ringing = true;
      const h = Math.floor(left / 3600), mm = Math.floor((left % 3600) / 60), ss = left % 60;
      const clock = left === 0 ? 'Baigta!' : (h ? `${h}:${pad2(mm)}:${pad2(ss)}` : `${mm}:${pad2(ss)}`);
      return `<div class="timer${left === 0 ? ' ringing' : ''}"><span class="t-label">${esc(x.label)}</span><b class="t-clock">${clock}</b>
        ${left === 0 ? '' : `<button data-action="timer-add" data-id="${x.id}" aria-label="Pridėti minutę">+1</button>`}
        <button data-action="timer-stop" data-id="${x.id}" aria-label="${left === 0 ? 'Išjungti' : 'Sustabdyti'} laikmatį">${ICON.close}</button></div>`;
    }).join('');
    if (!timerTick) timerTick = setInterval(renderTimers, 1000);
    const fresh = t.filter((x) => !x.done && x.end <= now);
    if (fresh.length) {
      fresh.forEach((x) => { x.done = true; });
      store.set(KEY.timers, t);
      toast('Laikmatis baigėsi: ' + fresh.map((x) => x.label).join(', '));
      try { navigator.vibrate && navigator.vibrate([400, 200, 400, 200, 400]); } catch { /* ignore */ }
    }
    if (ringing && !alarmTimer) { beep(); alarmTimer = setInterval(beep, 1500); setTimeout(() => { clearInterval(alarmTimer); alarmTimer = null; }, 60000); }
    if (!ringing && alarmTimer) { clearInterval(alarmTimer); alarmTimer = null; }
  }

  /* ---------------- photos ---------------- */
  /* Frames are 4:5. A cut view fills the frame (centred) unless that would trim more than 35 %;
   * a whole-cake photo is never trimmed by more than 8 % – otherwise it is shown whole on a blurred copy. */
  const FRAME = 4 / 5;
  window.__fit = (img) => {
    const box = img.parentNode;
    if (!box || !img.naturalWidth) return;
    const r = (img.naturalWidth / img.naturalHeight) / FRAME;
    const trim = 1 - Math.min(r, 1 / r);
    box.classList.toggle('fit', trim > (box.dataset.kind === 'full' ? 0.08 : 0.35));
  };
  function pic(src, alt, opts = {}) {
    const lazy = opts.lazy ? ' loading="lazy"' : '';
    let attrs = opts.label ? ` data-label="${esc(opts.label)}"` : '';
    if (opts.kind) attrs += ` data-kind="${opts.kind}"`;
    return `<div class="pic${opts.active ? ' active' : ''}"${attrs}><img class="bg" src="${esc(src)}" alt="" aria-hidden="true"${lazy}><img class="fg" src="${esc(src)}" alt="${esc(alt)}"${lazy} onload="__fit(this)" onerror="this.parentNode.remove()"></div>`;
  }
  const kindOf = (label) => (label === 'Visas tortas' ? 'full' : 'cut');
  const monogram = (rec) => `<span class="monogram" aria-hidden="true">${esc((rec.sortKey || rec.name).charAt(0).toUpperCase())}</span>`;
  function photoBox(rec, eager) {
    const img = rec.photo ? pic(rec.photo, '', { lazy: !eager, kind: kindOf(rec.photos[0].label) }) : '';
    return `<div class="card-photo">${monogram(rec)}${img}</div>`;
  }
  function heroPhotos(rec) {
    const ps = rec.photos;
    if (ps.length <= 1) return photoBox(rec, true);
    return `<div class="card-photo slides" data-slides data-i="0">${monogram(rec)}
      ${ps.map((p, i) => pic(p.src, rec.name + ' – ' + p.label, { label: p.label, kind: kindOf(p.label), active: i === 0 })).join('')}
      <span class="photo-label" aria-hidden="true">${esc(ps[0].label)}</span>
      <div class="dots">${ps.map((p, i) => `<button data-action="slide" data-i="${i}" aria-label="Rodyti: ${esc(p.label)}" aria-pressed="${i === 0}"></button>`).join('')}</div>
    </div>`;
  }
  let slideTimer = null;
  function stopSlides() { clearInterval(slideTimer); slideTimer = null; }
  function showSlide(el, i) {
    const imgs = [...el.querySelectorAll('.pic')];
    const n = imgs.length;
    if (!n) return;
    i = ((i % n) + n) % n;
    imgs.forEach((im, k) => im.classList.toggle('active', k === i));
    el.querySelectorAll('.dots button').forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
    const lab = el.querySelector('.photo-label');
    if (lab) lab.textContent = imgs[i].dataset.label || '';
    el.dataset.i = String(i);
  }
  function startSlides() {
    stopSlides();
    const el = document.querySelector('[data-slides]');
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    slideTimer = setInterval(() => { if (!document.hidden && el.isConnected) showSlide(el, Number(el.dataset.i || 0) + 1); }, 4500);
  }

  /* ---------------- settings ---------------- */
  function renderSetup(message) {
    const id = getSheetId();
    const apiUrl = getApi();
    const devLink = id ? `${location.origin}${location.pathname}?s=${id}${apiUrl ? '&w=' + encodeURIComponent(apiUrl) : ''}` : '';
    $app.innerHTML = `<div class="wrap settings">
      <h1>${id ? 'Nustatymai' : 'Sveiki!'}</h1>
      ${message ? `<p class="callout">${message}</p>` : ''}
      <p>Receptai skaitomi iš Google Sheets lentelės. ${id ? '' : 'Įklijuokite jos nuorodą – tai reikia padaryti tik vieną kartą šiame įrenginyje.'}</p>
      <form class="field" data-form="sheet">
        <label for="sheet-url" class="label">Google Sheets nuoroda</label>
        <input id="sheet-url" name="url" inputmode="url" autocomplete="off" placeholder="https://docs.google.com/spreadsheets/d/…" value="${id ? esc('https://docs.google.com/spreadsheets/d/' + id + '/edit') : ''}">
        <div class="actions"><button class="btn primary" type="submit">Išsaugoti</button>
        ${id ? `<button class="btn" type="button" data-action="refresh">Atnaujinti receptus</button>
        <a class="btn" href="https://docs.google.com/spreadsheets/d/${esc(id)}/edit" target="_blank" rel="noopener">Atidaryti lentelę</a>` : ''}</div>
      </form>
      ${id ? `<form class="field" data-form="api" style="margin-top:36px">
        <label for="api-url" class="label">Išsaugojimo paslauga (pastabos, žurnalas, mėgstami)</label>
        <input id="api-url" name="url" inputmode="url" autocomplete="off" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(apiUrl || '')}">
        <div class="actions"><button class="btn primary" type="submit">Išsaugoti</button>${apiUrl ? '<button class="btn" type="button" data-action="api-test">Patikrinti ryšį</button>' : ''}</div>
        <p class="hint">${apiUrl ? 'Prijungta – pastabos, žurnalo įrašai ir mėgstami saugomi lentelėje.' : 'Neprijungta – pastabų ir žurnalo pildyti negalima. Kaip prijungti, rasite README faile.'}</p>
      </form>` : ''}
      ${devLink ? `<div class="field" style="margin-top:36px"><span class="label">Nuoroda kitam įrenginiui</span>
        <input readonly value="${esc(devLink)}" onclick="this.select()">
        <p class="hint">Atidarykite šią nuorodą kitame telefone ar kompiuteryje – viskas prisijungs automatiškai. Nesidalinkite ja viešai.</p></div>` : ''}
      ${state.data ? `<p class="hint">Receptų: ${state.data.recipes.length}. Pakeitimai lentelėje matomi perkrovus puslapį.</p>` : ''}
      <p class="hint">Lentelė turi būti bendrinama: „Bet kas, turintis nuorodą – žiūrėtojas“.</p>
    </div>`;
  }

  /* ---------------- home ---------------- */
  function cardMeta(r) {
    const bits = [];
    if (r.level) bits.push(r.level);
    if (r.totalMin) bits.push('~' + fmtDuration(r.totalMin));
    return bits.length ? bits.join(' · ') : r.size;
  }
  const TYPE_ORDER = ['Tortai', 'Sūrio pyragai', 'Keksiukai ir pyragaičiai', 'Glazūros'];
  const SK_ORDER = ['Saldumynai', 'Karšti patiekalai', 'Šalti patiekalai', 'Gėrimai'];
  const inType = (r) => r.sk === state.sk && (!state.type || r.type === state.type);
  function renderHome() {
    if (!state.data) return;
    const everything = state.data.recipes;
    const skCount = new Map();
    everything.forEach((r) => skCount.set(r.sk, (skCount.get(r.sk) || 0) + 1));
    const sks = [...skCount.keys()].sort((a, b) => {
      const ia = SK_ORDER.indexOf(a), ib = SK_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || collator.compare(a, b);
    });
    if (!skCount.has(state.sk)) state.sk = sks.includes('Saldumynai') ? 'Saldumynai' : sks[0] || '';
    const all = everything.filter((r) => r.sk === state.sk);
    const typeCount = new Map();
    all.forEach((r) => typeCount.set(r.type, (typeCount.get(r.type) || 0) + 1));
    const types = [...typeCount.keys()].sort((a, b) => {
      const ia = TYPE_ORDER.indexOf(a), ib = TYPE_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || collator.compare(a, b);
    });
    if (state.type && !typeCount.has(state.type)) state.type = '';
    const list = all.filter(inType);
    const tagCount = new Map();
    list.forEach((r) => r.tags.forEach((t) => tagCount.set(t, (tagCount.get(t) || 0) + 1)));
    const tags = [...tagCount].sort((a, b) => b[1] - a[1] || collator.compare(a[0], b[0])).map(([t]) => t);
    if (state.filter && state.filter !== '*' && !tagCount.has(state.filter)) state.filter = '';
    const chip = (val, label) => `<button class="chip filter" data-action="filter" data-v="${esc(val)}" aria-pressed="${state.filter === val}">${label}</button>`;
    const tchip = (val, label, n) => `<button class="chip type" data-action="type" data-v="${esc(val)}" aria-pressed="${state.type === val}">${label}<span class="n">${n}</span></button>`;
    const title = state.type === 'Tortai' ? 'Mūsų tortai' : state.type || (state.sk === 'Saldumynai' ? 'Mūsų saldumynai' : state.sk || 'Mūsų receptai');
    const skchip = (v) => `<button class="chip sk" data-action="sk" data-v="${esc(v)}" aria-pressed="${state.sk === v}">${esc(v)}<span class="n">${skCount.get(v)}</span></button>`;
    $app.innerHTML = `<div class="wrap">
      <div class="home-head">
        <div><h1>${esc(title)}</h1><p>${list.length} ${plural(list.length, 'receptas', 'receptai', 'receptų')}</p></div>
        <label class="search">${ICON.search}<span class="sr-only">Ieškoti</span>
          <input type="search" data-input="q" placeholder="Ieškoti recepto ar produkto…" value="${esc(state.q)}"></label>
      </div>
      ${sks.length > 1 ? `<div class="chips sks" role="group" aria-label="Skyrius">${sks.map(skchip).join('')}</div>` : ''}
      ${types.length > 1 ? `<div class="chips types" role="group" aria-label="Rūšis">${tchip('', 'Visi', all.length)}${types.map((t) => tchip(t, esc(t), typeCount.get(t))).join('')}</div>` : ''}
      <div class="chips filters" role="group" aria-label="Filtras">${chip('', 'Visos žymos')}${chip('*', '★ Mėgstami')}${tags.map((t) => chip(t, esc(t))).join('')}</div>
      <div class="grid" id="grid"></div>
    </div>`;
    for (const row of $app.querySelectorAll('.chips')) { // keep the chosen chip visible when the row scrolls sideways
      const on = row.querySelector('[aria-pressed="true"]');
      if (on) { const a = row.getBoundingClientRect(), c = on.getBoundingClientRect(); if (c.right > a.right - 18) row.scrollLeft = c.left - a.left - (a.width - c.width) / 2; }
    }
    renderGrid();
  }
  function renderGrid() {
    const grid = document.getElementById('grid');
    if (!grid) return;
    const words = fold(state.q).split(/\s+/).filter(Boolean);
    const list = state.data.recipes.filter((r) => inType(r) && words.every((w) => r.search.includes(w))
      && (!state.filter || (state.filter === '*' ? isFav(r) : r.tags.includes(state.filter))));
    grid.innerHTML = list.length ? list.map((r) => `
      <a class="card" href="#/r/${encodeURIComponent(r.id)}">
        <div class="card-photo-wrap">${photoBox(r)}${isFav(r) ? `<span class="fav-badge" title="Mėgstamas">${ICON.star}</span>` : ''}</div>
        <p class="kicker">${esc(cardMeta(r))}</p>
        <h2>${esc(r.name)}</h2>
        ${r.desc ? `<p class="desc">${esc(r.desc)}</p>` : ''}
      </a>`).join('') : `<p class="empty" style="grid-column:1/-1">${state.filter === '*' ? 'Dar nėra mėgstamų receptų – pažymėkite žvaigždute recepto puslapyje.' : 'Nieko nerasta.'}</p>`;
  }

  /* ---------------- recipe ---------------- */
  function ingList(ings, m) {
    return `<ul class="ings">${ings.map((g) => {
      const a = fmtAmount(g, m);
      return `<li><span class="amt${a.word ? ' word' : ''}">${esc(a.text)}</span><span>${scaleBraces(esc(g.name), m)}${g.note ? `<span class="note">${scaleBraces(esc(g.note), m)}</span>` : ''}</span></li>`;
    }).join('')}</ul>`;
  }
  function stepList(steps, partName, m) {
    let n = 0;
    return `<ol class="steps">${steps.map((s) => {
      if (s.note) {
        const label = /^pastab/i.test(s.text) ? '' : '<b>Pastaba.</b> ';
        return `<li><div class="callout">${label}${richText(s.text, m, partName)}</div></li>`;
      }
      n += 1;
      return `<li class="step"><span class="num" aria-hidden="true">${n}</span><p><span class="sr-only">${n}. </span>${richText(s.text, m, partName)}</p></li>`;
    }).join('')}</ol>`;
  }
  function notesHtml(rec) {
    const can = !!getApi();
    return `<section class="part solo extra" id="notes">
      <h2 class="part-title">Mano pastabos</h2>
      <div>
        ${rec.notes.length ? `<ul class="notes">${rec.notes.map((n) => `<li><p>${esc(n.text)}</p><span class="meta">${esc(fmtIsoDate(n.date))}</span>
          ${can && n.id ? `<button class="icon-btn sm" data-action="note-del" data-id="${esc(n.id)}" aria-label="Ištrinti pastabą">${ICON.trash}</button>` : ''}</li>`).join('')}</ul>` : '<p class="hint" style="margin-top:0">Dar nėra pastabų.</p>'}
        ${can ? `<form class="note-form" data-form="note">
          <label class="sr-only" for="note-text">Nauja pastaba</label>
          <textarea id="note-text" name="text" rows="3" maxlength="2000" placeholder="Pvz. kremui užteko 100 g cukraus, kepti 5 min ilgiau…"></textarea>
          <button class="btn primary" type="submit">Išsaugoti pastabą</button></form>`
        : '<p class="hint">Kad galėtumėte rašyti pastabas, ⚙ Nustatymuose reikia prijungti išsaugojimo paslaugą.</p>'}
      </div>
    </section>`;
  }
  function logHtml(rec) {
    const can = !!getApi();
    return `<section class="part solo extra" id="log">
      <h2 class="part-title">Kepimo žurnalas</h2>
      <div>
        ${rec.log.length ? `<div class="log">${rec.log.map((e) => `<article class="log-entry">
          ${e.photos.length ? `<div class="log-gallery"><div class="log-photos">${e.photos.map((p, i) => `<a href="${esc(p.replace(/=w\d+$/, '=w2000'))}" target="_blank" rel="noopener"><img src="${esc(p.replace(/=w\d+$/, '=w600'))}" alt="${esc(rec.name + ' – ' + (e.occasion || fmtIsoDate(e.date)) + (e.photos.length > 1 ? `, nuotrauka ${i + 1}` : ''))}" loading="lazy"></a>`).join('')}</div>
            ${e.photos.length > 1 ? `<span class="log-count" aria-hidden="true">1/${e.photos.length}</span>
            <button class="log-nav prev" data-action="log-nav" data-d="-1" aria-label="Ankstesnė nuotrauka" hidden>‹</button>
            <button class="log-nav next" data-action="log-nav" data-d="1" aria-label="Kita nuotrauka">›</button>` : ''}</div>` : ''}
          <div class="log-text"><p class="kicker">${esc(fmtIsoDate(e.date))}</p>${e.occasion ? `<h3>${esc(e.occasion)}</h3>` : ''}${e.text ? `<p>${esc(e.text)}</p>` : ''}</div>
          ${can && e.id ? `<button class="icon-btn sm" data-action="log-del" data-id="${esc(e.id)}" aria-label="Ištrinti įrašą">${ICON.trash}</button>` : ''}
        </article>`).join('')}</div>` : '<p class="hint" style="margin-top:0">Dar nė karto nekepta – arba nepažymėta.</p>'}
        ${can ? `<button class="btn" data-action="log-open">${ICON.camera}Naujas įrašas su nuotrauka</button>`
        : '<p class="hint">Kad galėtumėte pildyti žurnalą, ⚙ Nustatymuose reikia prijungti išsaugojimo paslaugą.</p>'}
      </div>
    </section>`;
  }
  function partsHtml(rec) {
    const m = getMult(rec.id);
    const sel = state.section[rec.id];
    if (sel === 'notes') return notesHtml(rec);
    if (sel === 'log') return logHtml(rec);
    const parts = typeof sel === 'number' ? rec.parts.filter((_, i) => i === sel) : rec.parts;
    return parts.map((p) => {
      const solo = !p.ings.length || !p.steps.length;
      return `<section class="part${solo ? ' solo' : ''}">
        <h2 class="part-title">${esc(p.name)}${m !== 1 && p.ings.length ? `<small>Kiekiai ×${fmtMult(m)}</small>` : ''}</h2>
        ${p.ings.length ? `<div><h3 class="col-h">Ingredientai</h3>${ingList(p.ings, m)}</div>` : ''}
        ${p.steps.length ? `<div><h3 class="col-h">Gaminimas</h3>${stepList(p.steps, p.name, m)}</div>` : ''}
      </section>`;
    }).join('') + (sel == null ? notesHtml(rec) + logHtml(rec) : '');
  }
  const hasChocolate = (rec) => rec.ings.some((g) => /šokolad/i.test(g.item) && /\d{2}\s*%/.test(g.name + ' ' + g.item));

  function renderRecipe(id) {
    const rec = state.data && state.data.byId.get(id);
    if (!rec) {
      $app.innerHTML = `<div class="wrap"><p class="empty">Toks receptas nerastas. <a href="#/">Grįžti į sąrašą</a></p></div>`;
      return;
    }
    const m = getMult(id);
    const sel = state.section[id];
    const custom = !PRESETS.includes(m) && !state.kg[id];
    const kicker = [rec.size, rec.source].filter(Boolean).join(' · ');
    const fav = isFav(rec);
    const inList = getList().some((x) => x.id === rec.id);
    document.title = rec.name + ' – Receptai';
    const metaChips = [
      rec.level && `<span class="mchip">${esc(rec.level)}</span>`,
      rec.totalMin && `<span class="mchip">${ICON.clock}~${esc(fmtDuration(rec.totalMin))}</span>`,
      rec.weight && (rec.weightExact
        ? `<span class="mchip" title="Svoris nurodytas recepte">${esc(nf.format(rec.weight))} kg · pagal receptą</span>`
        : `<span class="mchip est" title="Apytikslis svoris: apskaičiuotas iš ingredientų (minus ~10 %). Tikras gali skirtis.">≈ ${esc(nf.format(rec.weight))} kg · apytiksliai</span>`),
      ...rec.tags.map((t) => `<span class="mchip soft">${esc(t)}</span>`),
    ].filter(Boolean).join('');
    $app.innerHTML = `<div class="wrap">
      <section class="hero">
        ${heroPhotos(rec)}
        <div>
          <p class="kicker">${esc(kicker)}</p>
          <div class="title-row"><h1>${esc(rec.name)}</h1>
            <button class="icon-btn star" data-action="fav" data-id="${esc(rec.id)}" aria-pressed="${fav}" aria-label="Mėgstamas" title="Mėgstamas">${fav ? ICON.star : ICON.starOff}</button></div>
          ${rec.desc ? `<p class="desc">${esc(rec.desc)}</p>` : ''}
          ${metaChips ? `<div class="mchips">${metaChips}</div>` : ''}
          <div id="cost-line">${costLineHtml(rec)}</div>
          <div class="qty-row">
            <span class="label" id="qty-label">Kiekis</span>
            <div class="seg" role="group" aria-labelledby="qty-label">
              ${PRESETS.map((p) => `<button data-action="mult" data-m="${p}" aria-pressed="${p === m && !state.kg[id]}">${p === 0.5 ? '½' : '×' + fmtMult(p)}</button>`).join('')}
            </div>
            <label class="custom-qty">kitas ×<input type="text" inputmode="decimal" autocomplete="off" min="0.1" max="20" step="0.1" data-input="mult" value="${custom ? m : ''}" placeholder="—" aria-label="Kitas daugiklis"></label>
            ${rec.weight ? `<label class="custom-qty${state.kg[id] ? ' on' : ''}">svoris<input type="text" inputmode="decimal" autocomplete="off" min="0.2" max="30" step="0.1" data-input="kg" value="${state.kg[id] || ''}" placeholder="${esc(nf.format(rec.weight))}" aria-label="Norimas torto svoris kilogramais">kg</label>` : ''}
          </div>
          ${m !== 1 ? `<p class="scale-note">Visi kiekiai padauginti ×${fmtMult(m)}${state.kg[id] ? ` (≈ ${esc(nf.format(state.kg[id]))} kg tortas)` : ''}. Kepimo laikas, temperatūra ir aprašyme minimi kiekiai nepakeisti – didesnį ${rec.sk === 'Saldumynai' ? 'tortą' : 'kiekį'} gali reikėti kepti ilgiau.</p>` : ''}
          <div class="actions">
            <button class="btn primary" data-action="cook">${ICON.play}Gaminti žingsnis po žingsnio</button>
            <button class="btn" data-action="shop">${ICON.cart}Pirkinių sąrašas</button>
          </div>
          <div class="actions small">
            ${rec.plan.length ? `<button class="btn sm" data-action="plan">${ICON.calendar}<span>Kada pradėti?</span></button>` : ''}
            <button class="btn sm${inList ? ' on' : ''}" data-action="list-add">${ICON.plus}<span>${inList ? 'Bendrame sąraše ✓' : 'Į bendrą pirkinių sąrašą'}</span></button>
            ${wakeButton()}
            ${hasChocolate(rec) ? `<button class="btn sm" data-action="calc">${ICON.calc}<span>Šokolado skaičiuoklė</span></button>` : ''}
          </div>
        </div>
      </section>
    </div>
    <div class="tabs-bar" id="tabs-bar"><div class="wrap"><div class="tabs" role="tablist" aria-label="Recepto dalys">
      <button class="tab" role="tab" data-action="section" data-i="" aria-selected="${sel == null}">Visas receptas</button>
      ${rec.parts.map((p, i) => `<button class="tab" role="tab" data-action="section" data-i="${i}" aria-selected="${sel === i}">${esc(p.name)}</button>`).join('')}
      <button class="tab" role="tab" data-action="section" data-i="notes" aria-selected="${sel === 'notes'}">Mano pastabos${rec.notes.length ? ` (${rec.notes.length})` : ''}</button>
      <button class="tab" role="tab" data-action="section" data-i="log" aria-selected="${sel === 'log'}">Kepimo žurnalas${rec.log.length ? ` (${rec.log.length})` : ''}</button>
    </div></div></div>
    <div class="wrap">
      <div class="parts" id="parts">${partsHtml(rec)}</div>
      ${rec.source ? `<p class="source">Šaltinis: ${esc(rec.source)}</p>` : ''}
    </div>`;
    startSlides();
  }

  /* ---------------- overlays ---------------- */
  function openOverlay(html, kind) {
    closeOverlay();
    const prev = document.activeElement;
    const el = document.createElement('div');
    el.className = 'overlay';
    el.innerHTML = html;
    if (kind) el.dataset.kind = kind;
    document.body.appendChild(el);
    document.body.style.overflow = 'hidden';
    el.addEventListener('click', (e) => { if (e.target === el) closeOverlay(); });
    state.overlay = { el, prev };
    const f = el.querySelector('[data-autofocus]') || el.querySelector('button');
    if (f) f.focus();
    return el;
  }
  function closeOverlay() {
    const o = state.overlay;
    if (!o) return;
    o.el.remove();
    state.overlay = null;
    state.cook = null;
    document.body.style.overflow = '';
    if (o.prev && o.prev.focus && o.prev.isConnected) o.prev.focus();
  }
  const sheetHead = (title, sub) => `<div class="grab" aria-hidden="true"></div>
    <div class="sheet-head"><div><h2 id="sheet-title">${title}</h2>${sub ? `<p>${sub}</p>` : ''}</div>
    <button class="icon-btn sheet-close" data-action="close" aria-label="Uždaryti" data-autofocus>${ICON.close}</button></div>`;

  /* ---------------- shopping UI (single cake overlay + combined page) ---------------- */
  function shopContext() {
    const m = location.hash.match(/^#\/pirkiniai/);
    if (m || (state.overlay && state.overlay.el.dataset.kind === 'shop-all')) {
      const sel = getList().map((x) => ({ rec: state.data.byId.get(x.id), m: x.m }));
      return { key: COMBINED, sel, title: 'Bendras pirkinių sąrašas' };
    }
    const rec = currentRecipe();
    return rec ? { key: rec.id, sel: [{ rec, m: getMult(rec.id) }], title: rec.name + (getMult(rec.id) !== 1 ? ' ×' + fmtMult(getMult(rec.id)) : '') } : null;
  }
  function shopBodyHtml(ctx) {
    const have = getHave(ctx.key);
    const list = shoppingList(ctx.sel);
    const toBuy = list.filter((i) => !have.has(i.item));
    const got = list.filter((i) => have.has(i.item));
    const cost = costs(ctx.sel, have, getShop());
    const packHtml = (i) => {
      const c = cost && cost.rows.get(i.item);
      if (c) return `<span class="pack">${c.picks.map(({ p, n }) => (n > 1 ? n + ' × ' : '') + (p.link ? `<a href="${esc(p.link)}" target="_blank" rel="noopener">${esc(p.title)}</a>` : esc(p.title))).join(' + ')} · ${esc(c.shop)} · <b>${c.picks[0].n ? '' : '≈ '}${eur(c.pay)}</b></span>`;
      return i.pack ? `<span class="pack">${esc(i.pack)}</span>` : '';
    };
    const row = (i, checked) => `<li><label class="${checked ? 'have' : ''}"><input type="checkbox" data-action="have" data-item="${esc(i.item)}" ${checked ? 'checked' : ''}><span class="name">${esc(i.item)}${checked ? '' : packHtml(i)}</span><span class="q">${esc(i.text)}</span></label></li>`;
    let lastSection = '';
    const grouped = toBuy.map((i) => {
      const head = i.section !== lastSection ? `<li class="shop-sec">${esc(i.section)}</li>` : '';
      lastSection = i.section;
      return head + row(i, false);
    }).join('');
    const chips = ctx.sel.map(({ rec }) => {
      const pp = partsWithItems(rec);
      if (pp.length < 2) return '';
      const parts = enabledParts(rec);
      return `${ctx.sel.length > 1 ? `<p class="hint chip-head">${esc(rec.name)}</p>` : ''}<div class="chips">${pp.map((p) => `<button class="chip" data-action="part" data-rec="${esc(rec.id)}" data-part="${esc(p.name)}" aria-pressed="${parts.has(p.name)}">${parts.has(p.name) ? '✓ ' : ''}${esc(p.name)}</button>`).join('')}</div>`;
    }).join('');
    return `${costCardHtml(ctx)}${chips ? `<p class="hint" style="margin-top:4px">Kurias dalis gaminsite?</p>${chips}` : ''}
      <p class="hint">Pažymėkite, ką jau turite namuose:</p>
      ${list.length ? `<ul class="shop">${grouped}</ul>
      ${got.length ? `<p class="shop-sub">Jau turiu · ${got.length}</p><ul class="shop">${got.map((i) => row(i, true)).join('')}</ul>
      <button class="text-btn" data-action="have-clear">Išvalyti pažymėjimus</button>` : ''}` : '<p class="empty" style="padding:30px 0">Nepasirinkta nė viena dalis.</p>'}`;
  }
  function shopSheetHtml(ctx) {
    const n = shoppingList(ctx.sel).filter((i) => !getHave(ctx.key).has(i.item)).length;
    return `<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      ${sheetHead('Pirkinių sąrašas', `${esc(ctx.title)} · nupirkti ${n}`)}
      <div class="sheet-body">${shopBodyHtml(ctx)}</div>
      <div class="sheet-foot">
        <button class="btn" data-action="shop-image">${ICON.image}Paveikslėlis</button>
        <button class="btn primary" data-action="shop-share">${ICON.share}Dalintis</button>
      </div></div>`;
  }
  function refreshShop() {
    const ctx = shopContext();
    if (!ctx) return;
    const line = document.getElementById('cost-line'), cur = currentRecipe();
    if (line && cur) line.innerHTML = costLineHtml(cur);
    if (state.overlay && /^shop/.test(state.overlay.el.dataset.kind || '')) {
      const body = state.overlay.el.querySelector('.sheet-body');
      const y = body ? body.scrollTop : 0;
      state.overlay.el.innerHTML = shopSheetHtml(ctx);
      const nb = state.overlay.el.querySelector('.sheet-body');
      if (nb) nb.scrollTop = y;
    } else if (/^#\/pirkiniai/.test(location.hash)) {
      const y = window.scrollY; renderCombined(); window.scrollTo(0, y);
    }
  }
  function renderCombined() {
    document.title = 'Bendras pirkinių sąrašas – Receptai';
    const list = getList();
    const ctx = shopContext();
    $app.innerHTML = `<div class="wrap combined">
      <div class="home-head"><div><h1>Bendras pirkinių sąrašas</h1><p>${list.length} ${plural(list.length, 'receptas', 'receptai', 'receptų')}</p></div></div>
      ${list.length ? `<ul class="list-cakes">${list.map((x) => { const r = state.data.byId.get(x.id); return `<li><a href="#/r/${encodeURIComponent(r.id)}">${esc(r.name)}</a><span class="mchip">×${fmtMult(x.m)}</span><button class="icon-btn sm" data-action="list-remove" data-id="${esc(r.id)}" aria-label="Išimti ${esc(r.name)}">${ICON.close}</button></li>`; }).join('')}</ul>
      <div class="combined-body">${shopBodyHtml(ctx)}</div>
      <div class="actions"><button class="btn" data-action="shop-image">${ICON.image}Paveikslėlis</button><button class="btn primary" data-action="shop-share">${ICON.share}Dalintis</button><button class="btn" data-action="list-clear">Išvalyti sąrašą</button></div>`
      : '<p class="empty">Sąrašas tuščias. Recepte paspauskite „Į bendrą pirkinių sąrašą“.</p>'}
    </div>`;
  }
  function pricedList(ctx) {
    const have = getHave(ctx.key), cost = costs(ctx.sel, have, getShop());
    return shoppingList(ctx.sel).filter((i) => !have.has(i.item)).map((i) => { const c = cost && cost.rows.get(i.item); return c ? { ...i, pack: picksText(c) } : i; });
  }
  function shopText(ctx) {
    const have = getHave(ctx.key);
    const toBuy = pricedList(ctx);
    const cost = costs(ctx.sel, have, getShop());
    const head = 'Pirkinių sąrašas – ' + (ctx.key === COMBINED ? ctx.sel.map(({ rec, m }) => rec.name + (m !== 1 ? ' ×' + fmtMult(m) : '')).join(', ') : ctx.title);
    let last = '';
    const lines = toBuy.map((i) => { const h = i.section !== last ? `\n${i.section}:\n` : ''; last = i.section; return `${h}☐ ${i.item} – ${i.text}${i.pack ? ` (${i.pack})` : ''}`; });
    return head + '\n' + (toBuy.length ? lines.join('\n') + (cost ? `\n\nIš viso pirkti: ${cost.unknownBuy.length || cost.notIn.length ? 'nuo' : '≈'} ${eur(cost.pay)}` : '') : '\nViską jau turime!');
  }
  async function shareShop(ctx) {
    const text = shopText(ctx);
    if (navigator.share) {
      try { await navigator.share({ title: 'Pirkinių sąrašas', text }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(text); toast('Sąrašas nukopijuotas'); } catch { toast('Nepavyko nukopijuoti'); }
  }
  async function shopImage(ctx) {
    const toBuy = pricedList(ctx);
    try { if (document.fonts) await document.fonts.ready; } catch { /* ignore */ }
    const W = 1080, pad = 80, rowH = 84, secH = 74;
    const secs = new Set(toBuy.map((i) => i.section)).size;
    const H = pad + 210 + Math.max(1, toBuy.length) * rowH + secs * secH + 110;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const x = c.getContext('2d');
    x.fillStyle = '#faf7f2'; x.fillRect(0, 0, W, H);
    x.fillStyle = '#8c1c2c'; x.fillRect(0, 0, W, 14);
    x.fillStyle = '#1d1a17'; x.font = '700 68px Fraunces, Georgia, serif';
    x.fillText('Pirkinių sąrašas', pad, pad + 70);
    x.fillStyle = '#5f574e'; x.font = '500 34px Inter, system-ui, sans-serif';
    const sub = ctx.key === COMBINED ? ctx.sel.map(({ rec, m }) => rec.name + (m !== 1 ? ' ×' + fmtMult(m) : '')).join(', ') : ctx.title;
    x.fillText(fit(x, sub, W - pad * 2), pad, pad + 128);
    let y = pad + 190;
    if (!toBuy.length) { x.fillStyle = '#1d1a17'; x.font = '500 40px Inter, system-ui, sans-serif'; x.fillText('Viską jau turime!', pad, y + 60); }
    let last = '';
    for (const i of toBuy) {
      if (i.section !== last) {
        last = i.section;
        x.fillStyle = '#8c1c2c'; x.font = '700 26px Inter, system-ui, sans-serif';
        x.fillText(i.section.toUpperCase(), pad, y + 56); y += secH;
      }
      x.strokeStyle = '#8c1c2c'; x.lineWidth = 3;
      roundRect(x, pad, y + 20, 36, 36, 7); x.stroke();
      x.fillStyle = '#1d1a17'; x.font = '700 38px Inter, system-ui, sans-serif';
      const qw = x.measureText(i.text).width;
      x.textAlign = 'right'; x.fillText(i.text, W - pad, y + 52); x.textAlign = 'left';
      x.font = '500 38px Inter, system-ui, sans-serif';
      x.fillText(fit(x, i.item, W - pad * 2 - 70 - qw - 30), pad + 64, y + 52);
      if (i.pack) { x.fillStyle = '#5f574e'; x.font = '500 24px Inter, system-ui, sans-serif'; x.fillText(fit(x, i.pack, W - pad * 2 - 70 - qw - 30), pad + 64, y + 80); }
      x.strokeStyle = '#ebe3d7'; x.lineWidth = 2;
      x.beginPath(); x.moveTo(pad, y + rowH - 2); x.lineTo(W - pad, y + rowH - 2); x.stroke();
      y += rowH;
    }
    x.fillStyle = '#9a9086'; x.font = '500 26px Inter, system-ui, sans-serif';
    x.fillText('Receptai', pad, H - 50);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    if (!blob) { toast('Nepavyko sukurti paveikslėlio'); return; }
    showPreview(blob, `pirkiniai-${ctx.key === COMBINED ? 'bendras' : ctx.key}.png`);
  }
  function showPreview(blob, name) {
    closePreview();
    const url = URL.createObjectURL(blob);
    const file = new File([blob], name, { type: 'image/png' });
    const canShare = !!(navigator.canShare && navigator.canShare({ files: [file] }));
    const el = document.createElement('div');
    el.className = 'preview';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'Pirkinių sąrašo paveikslėlis');
    el.innerHTML = `<div class="preview-box">
      <div class="preview-img"><img src="${url}" alt="Pirkinių sąrašas"></div>
      <p class="hint">Telefone galite ir palaikyti pirštą ant paveikslėlio → „Išsaugoti paveikslėlį“.</p>
      <div class="actions">
        <a class="btn primary" href="${url}" download="${esc(name)}">${ICON.download}Atsisiųsti</a>
        ${canShare ? `<button class="btn" data-action="preview-share">${ICON.share}Dalintis</button>` : ''}
        <button class="btn" data-action="preview-close">Uždaryti</button>
      </div></div>`;
    el.addEventListener('click', (e) => { if (e.target === el) closePreview(); });
    document.body.appendChild(el);
    state.preview = { el, url, file };
    const f = el.querySelector('a.btn');
    if (f) f.focus();
  }
  function closePreview() {
    if (!state.preview) return;
    state.preview.el.remove();
    setTimeout(((u) => () => URL.revokeObjectURL(u))(state.preview.url), 2000);
    state.preview = null;
  }
  function fit(ctx, text, max) {
    if (ctx.measureText(text).width <= max) return text;
    let t = text;
    while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1);
    return t + '…';
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  /* ---------------- planner ---------------- */
  /* Works backwards from the ready time. Waits are minimums, so a work block that would fall
   * between 22:00 and 07:00 is moved earlier (to end at 22:00). */
  function avoidNight(end, workMin) {
    let e = new Date(end);
    for (let k = 0; k < 4; k++) {
      const st = new Date(e.getTime() - workMin * 60000);
      const sh = st.getHours() + st.getMinutes() / 60, eh = e.getHours() + e.getMinutes() / 60;
      if (st.toDateString() === e.toDateString() && sh >= 7 && eh <= 22) return e;
      const d = new Date(st);
      if (sh < 7) d.setDate(d.getDate() - 1);
      d.setHours(22, 0, 0, 0);
      if (d >= e) d.setDate(d.getDate() - 1);
      e = d;
    }
    return e;
  }
  function planSchedule(plan, ready) {
    const out = [];
    let next = ready;
    for (let i = plan.length - 1; i >= 0; i--) {
      const s = plan[i];
      const end = avoidNight(new Date(next.getTime() - s.wait * 60000), s.work);
      const start = new Date(end.getTime() - s.work * 60000);
      out.unshift({ ...s, start, end, nextAt: next });
      next = start;
    }
    return out;
  }
  function defaultReady(rec) {
    const d = new Date(Date.now() + (rec.totalMin + 12 * 60) * 60000);
    d.setHours(15, 0, 0, 0);
    if (d.getTime() < Date.now() + rec.totalMin * 60000) d.setDate(d.getDate() + 1);
    return d;
  }
  const toLocalInput = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  function planBody(rec, ready) {
    const sch = planSchedule(rec.plan, ready);
    const late = sch.length && sch[0].start.getTime() < Date.now();
    let day = '';
    const rows = sch.map((s) => {
      const d = fmtDay(s.start);
      const h = d !== day ? `<li class="plan-day">${esc(d)}</li>` : '';
      day = d;
      const waitMin = (s.nextAt - s.end) / 60000;
      return `${h}<li class="plan-step"><span class="plan-time">${fmtTime(s.start)}</span><div><b>${esc(s.title)}</b><span class="meta">~${esc(fmtDuration(s.work))}</span>
        ${waitMin >= 15 ? `<p class="plan-wait">${esc(s.waitText || 'Laukti')} · ${esc(fmtDuration(waitMin))}${fmtDay(s.nextAt) !== fmtDay(s.end) ? ` (iki ${esc(fmtDay(s.nextAt).toLowerCase())} ${fmtTime(s.nextAt)})` : ` (iki ${fmtTime(s.nextAt)})`}</p>` : ''}</div></li>`;
    }).join('');
    return `${late ? '<p class="callout"><b>Nebespėsite</b> – pirmą etapą reikėtų pradėti jau praeityje. Pasirinkite vėlesnį laiką.</p>' : ''}
      <ol class="plan">${rows}<li class="plan-day done">✓ ${rec.sk === 'Saldumynai' ? 'Tortas' : 'Patiekalas'} paruoštas – ${esc(fmtDay(ready).toLowerCase())} ${fmtTime(ready)}</li></ol>
      <p class="hint">Laikai apytiksliai. Darbai neplanuojami naktį (22–7 val.) – laukimas gali būti ilgesnis, tai nepakenks. Etapus galite keisti lentelės lape „Planas“.</p>`;
  }
  function openPlan(rec) {
    const ready = defaultReady(rec);
    openOverlay(`<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      ${sheetHead('Kada pradėti?', `${esc(rec.name)} · iš viso ~${esc(fmtDuration(rec.totalMin))}`)}
      <div class="sheet-body">
        <label class="field" style="margin-top:8px"><span class="label">${rec.sk === 'Saldumynai' ? 'Tortas' : 'Patiekalas'} turi būti paruoštas</span>
          <input type="datetime-local" data-input="ready" value="${toLocalInput(ready)}"></label>
        <div id="plan-out">${planBody(rec, ready)}</div>
      </div></div>`, 'plan');
  }

  /* ---------------- chocolate calculator ---------------- */
  function openCalc(rec) {
    const m = getMult(rec.id);
    const opts = rec.ings.filter((g) => /šokolad/i.test(g.item) && g.qty != null).map((g) => {
      const pm = (g.name + ' ' + g.item).match(/(\d{2})\s*%/);
      return { label: `${g.part}: ${g.name} – ${fmtAmount(g, m).text}`, g: Math.round(g.qty * m), p: pm ? +pm[1] : 55 };
    });
    const first = opts[0] || { g: 100, p: 55 };
    openOverlay(`<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      ${sheetHead('Šokolado skaičiuoklė', 'Kai turimas šokoladas kitokio procento nei recepte')}
      <div class="sheet-body calc">
        ${opts.length ? `<label class="field"><span class="label">Iš recepto</span><select data-input="calc-pick">${opts.map((o, i) => `<option value="${i}" data-g="${o.g}" data-p="${o.p}">${esc(o.label)}</option>`).join('')}</select></label>` : ''}
        <div class="calc-row">
          <label class="field"><span class="label">Kiekis recepte, g</span><input type="text" inputmode="decimal" autocomplete="off" data-input="calc" name="g" value="${first.g}"></label>
          <label class="field"><span class="label">Recepto šokoladas, %</span><input type="text" inputmode="decimal" autocomplete="off" data-input="calc" name="p" value="${first.p}"></label>
          <label class="field"><span class="label">Jūsų šokoladas, %</span><input type="text" inputmode="decimal" autocomplete="off" data-input="calc" name="h" value="45"></label>
        </div>
        <p class="calc-out" id="calc-out"></p>
        <p class="hint">Formulė iš recepto: turite 45 %, reikia 100 g 55 % → 45 / 55 = 0,81 → 100 g / 0,81 ≈ 123 g. Prieš gaminant tortą verta pasigaminti ganašą ir per naktį patikrinti konsistenciją: per kietas – įdėkite šiltos grietinėlės, per minkštas – daugiau išlydyto šokolado.</p>
      </div></div>`, 'calc');
    updateCalc();
  }
  function updateCalc() {
    const el = state.overlay && state.overlay.el;
    if (!el) return;
    const v = (n) => num(el.querySelector(`[name="${n}"]`).value);
    const g = v('g'), p = v('p'), h = v('h');
    const out = el.querySelector('#calc-out');
    out.innerHTML = g && p && h ? `Reikės <b>~${esc(nf.format(Math.round(g * p / h)))} g</b> jūsų ${esc(nf.format(h))} % šokolado` : 'Įveskite visus tris skaičius.';
  }

  /* ---------------- baking log form ---------------- */
  function openLogForm(rec) {
    openOverlay(`<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      ${sheetHead('Naujas žurnalo įrašas', esc(rec.name))}
      <form class="sheet-body log-form" data-form="log">
        <label class="field"><span class="label">Data</span><input type="date" name="date" value="${todayIso()}" required></label>
        <label class="field"><span class="label">Proga</span><input name="occasion" maxlength="120" placeholder="Pvz. Kalėdos, mamos gimtadienis"></label>
        <label class="field"><span class="label">Pastaba</span><textarea name="text" rows="3" maxlength="2000" placeholder="Kaip pavyko, ką keitėte…"></textarea></label>
        <label class="field"><span class="label">Nuotraukos (iki 4)</span>
          <input type="file" name="photos" accept="image/*" multiple data-input="log-photos"></label>
        <div class="thumbs" id="log-thumbs"></div>
        <label class="check"><input type="checkbox" name="use"> Rodyti pirmą nuotrauką kaip torto nuotrauką</label>
        <div class="seg use-kind" role="radiogroup" aria-label="Kokia tai nuotrauka">
          <label><input type="radio" name="kind" value="pjuvis" checked> Pjūvis</label>
          <label><input type="radio" name="kind" value="visas"> Visas tortas</label>
        </div>
        <div class="sheet-foot" style="margin:16px -22px 0">
          <button class="btn primary" type="submit" data-submit>Išsaugoti įrašą</button>
        </div>
      </form></div>`, 'log');
  }
  async function resizeImage(file, max = 1600, q = 0.85) {
    let src, w, h;
    try {
      src = await createImageBitmap(file, { imageOrientation: 'from-image' });
      w = src.width; h = src.height;
    } catch {
      const url = URL.createObjectURL(file);
      src = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      w = src.naturalWidth; h = src.naturalHeight;
    }
    const s = Math.min(1, max / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.round(w * s); c.height = Math.round(h * s);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', q).split(',')[1];
  }
  async function submitLog(form, rec) {
    if (state.busy) return;
    const files = [...(form.elements.photos.files || [])].slice(0, 4);
    const btn = form.querySelector('[data-submit]');
    state.busy = true;
    btn.disabled = true;
    try {
      btn.textContent = files.length ? 'Ruošiamos nuotraukos…' : 'Saugoma…';
      const photos = [];
      for (const f of files) photos.push(await resizeImage(f));
      btn.textContent = 'Saugoma…';
      const use = form.elements.use.checked && photos.length ? (form.querySelector('[name="kind"]:checked') || {}).value || 'pjuvis' : '';
      const j = await api('addLog', {
        recipe: rec.id, date: form.elements.date.value || todayIso(), occasion: form.elements.occasion.value.trim(),
        text: form.elements.text.value.trim(), photos, usePhoto: use,
      });
      const e = j.entry || {};
      rec.log.unshift({ id: e.id || '', date: e.date || form.elements.date.value, occasion: e.occasion || '', text: e.text || '', photos: (e.photos || []).map((p) => photoUrl(p)) });
      if (use && e.photos && e.photos[0]) {
        const src = photoUrl(e.photos[0]);
        const label = use === 'visas' ? 'Visas tortas' : 'Pjūvis';
        rec.photos = use === 'visas' ? [...rec.photos.filter((p) => p.label === 'Pjūvis'), { src, label }, ...rec.photos.filter((p) => p.label !== 'Pjūvis')] : [{ src, label }, ...rec.photos];
        rec.photo = rec.photos[0].src;
      }
      closeOverlay();
      state.section[rec.id] = 'log';
      rerenderRecipeKeepScroll(rec);
      toast('Įrašas išsaugotas');
      setTimeout(() => refresh(false), 2500);
    } catch (err) {
      toast('Nepavyko išsaugoti: ' + (err && err.message ? err.message : 'klaida'));
      btn.disabled = false;
      btn.textContent = 'Išsaugoti įrašą';
    } finally {
      state.busy = false;
    }
  }

  /* ---------------- cook mode ---------------- */
  function cookItems(rec) {
    const items = [];
    rec.parts.forEach((p, pi) => p.steps.forEach((s) => items.push({ ...s, pi })));
    return items;
  }
  function openCook(rec, startPart) {
    const items = cookItems(rec);
    if (!items.length) { toast('Šiame recepte nėra žingsnių'); return; }
    let idx = 0;
    if (typeof startPart === 'number') { const f = items.findIndex((it) => it.pi === startPart); if (f >= 0) idx = f; }
    closeOverlay();
    const el = document.createElement('div');
    el.className = 'cook';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'Gaminimas žingsnis po žingsnio');
    document.body.appendChild(el);
    document.body.style.overflow = 'hidden';
    state.overlay = { el, prev: document.activeElement };
    state.cook = { rec, items, idx };
    renderCook();
    const b = el.querySelector('[data-action="cook-next"]');
    if (b) b.focus();
  }
  function renderCook() {
    const ck = state.cook;
    if (!ck || !state.overlay) return;
    const { rec, items, idx } = ck;
    const it = items[idx];
    const part = rec.parts[it.pi];
    const inPart = items.filter((x) => x.pi === it.pi);
    const posInPart = inPart.indexOf(it) + 1;
    const m = getMult(rec.id);
    const partsWithSteps = rec.parts.map((p, i) => ({ p, i })).filter((x) => x.p.steps.length);
    const last = idx === items.length - 1;
    state.overlay.el.innerHTML = `
      <div class="cook-top">
        <button class="btn" data-action="close">${ICON.close}Baigti</button>
        <div style="display:flex;gap:8px;align-items:center">${wakeButton('btn')}${m !== 1 ? `<span class="badge">×${fmtMult(m)}</span>` : ''}</div>
      </div>
      <div class="cook-in">
        <div class="tabs" role="tablist" aria-label="Recepto dalys">${partsWithSteps.map(({ p, i }) => `<button class="tab" role="tab" data-action="cook-part" data-i="${i}" aria-selected="${i === it.pi}">${esc(p.name)}</button>`).join('')}</div>
        <p class="label" style="margin:18px 0 0">${esc(part.name)} · ${it.note ? 'pastaba' : 'žingsnis'} ${posInPart} iš ${inPart.length}</p>
        <div class="progress" aria-hidden="true"><div style="width:${((idx + 1) / items.length) * 100}%"></div></div>
        <p class="cook-step${it.note ? ' is-note' : ''}" aria-live="polite">${richText(it.text, m, part.name)}</p>
        ${part.ings.length ? `<details class="cook-ings" ${posInPart === 1 ? 'open' : ''}><summary>Šios dalies ingredientai${m !== 1 ? ' (×' + fmtMult(m) + ')' : ''}</summary>${ingList(part.ings, m)}</details>` : ''}
      </div>
      <div class="cook-foot">
        <button class="prev" data-action="cook-prev" ${idx === 0 ? 'disabled' : ''}>← Atgal</button>
        <button class="next" data-action="cook-next">${last ? 'Baigta ✓' : 'Kitas žingsnis →'}</button>
      </div>`;
    syncWake();
  }
  function cookMove(d) {
    const ck = state.cook;
    if (!ck) return;
    const n = ck.idx + d;
    if (n >= ck.items.length) { closeOverlay(); toast('Skanaus!'); return; }
    if (n < 0) return;
    ck.idx = n;
    renderCook();
    const b = state.overlay && state.overlay.el.querySelector(d > 0 ? '[data-action="cook-next"]' : '[data-action="cook-prev"]');
    if (b && !b.disabled) b.focus();
  }

  /* ---------------- events ---------------- */
  const currentRecipe = () => {
    const m = location.hash.match(/^#\/r\/([^/?]+)/);
    return m && state.data ? state.data.byId.get(decodeURIComponent(m[1])) : null;
  };
  function rerenderRecipeKeepScroll(rec) {
    const y = window.scrollY;
    renderRecipe(rec.id);
    window.scrollTo(0, y);
  }

  document.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const a = t.dataset.action;
    const rec = currentRecipe();
    switch (a) {
      case 'mult': if (rec) { state.mult[rec.id] = Number(t.dataset.m); delete state.kg[rec.id]; rerenderRecipeKeepScroll(rec); } break;
      case 'section': if (rec) {
        const v = t.dataset.i;
        state.section[rec.id] = v === '' ? undefined : (v === 'notes' || v === 'log') ? v : Number(v);
        document.getElementById('parts').innerHTML = partsHtml(rec);
        document.querySelectorAll('#tabs-bar .tab').forEach((b) => b.setAttribute('aria-selected', String(b === t)));
        const bar = document.getElementById('tabs-bar');
        if (bar && bar.getBoundingClientRect().top < 0) window.scrollTo(0, window.scrollY + bar.getBoundingClientRect().top);
      } break;
      case 'slide': { const el = t.closest('[data-slides]'); if (el) { showSlide(el, Number(t.dataset.i)); startSlides(); } } break;
      case 'type': state.type = t.dataset.v; renderHome(); break;
      case 'sk': state.sk = t.dataset.v; state.type = ''; state.filter = ''; store.set('receptai.skyrius', state.sk); renderHome(); break;
      case 'filter': state.filter = t.dataset.v; document.querySelectorAll('[data-action="filter"]').forEach((b) => b.setAttribute('aria-pressed', String(b === t))); renderGrid(); break;
      case 'fav': if (rec) toggleFav(rec); break;
      case 'shop': if (rec) openOverlay(shopSheetHtml(shopContext()), 'shop'); break;
      case 'cook': if (rec) openCook(rec, state.section[rec.id]); break;
      case 'plan': if (rec) openPlan(rec); break;
      case 'calc': if (rec) openCalc(rec); break;
      case 'close': closeOverlay(); break;
      case 'wake': setWake(!state.wakeWanted); break;
      case 'timer': startTimer(Number(t.dataset.sec), t.dataset.label); break;
      case 'timer-stop': setTimers(getTimers().filter((x) => x.id !== t.dataset.id)); break;
      case 'timer-add': setTimers(getTimers().map((x) => (x.id === t.dataset.id ? { ...x, end: x.end + 60000 } : x))); break;
      case 'part': {
        const saved = store.get(KEY.parts + t.dataset.rec, {});
        saved[t.dataset.part] = t.getAttribute('aria-pressed') !== 'true';
        store.set(KEY.parts + t.dataset.rec, saved);
        refreshShop();
      } break;
      case 'price-shop': store.set(KEY.shop, t.dataset.shop); refreshShop(); break;
      case 'have-clear': { const ctx = shopContext(); if (ctx) { setHave(ctx.key, new Set()); refreshShop(); } } break;
      case 'shop-share': { const ctx = shopContext(); if (ctx) shareShop(ctx); } break;
      case 'shop-image': { const ctx = shopContext(); if (ctx) shopImage(ctx); } break;
      case 'preview-close': closePreview(); break;
      case 'preview-share': if (state.preview) {
        try { await navigator.share({ files: [state.preview.file], title: 'Pirkinių sąrašas' }); } catch (err) { if (!err || err.name !== 'AbortError') toast('Nepavyko pasidalinti'); }
      } break;
      case 'list-add': if (rec) {
        const l = getList().filter((x) => x.id !== rec.id);
        l.push({ id: rec.id, m: getMult(rec.id) });
        setList(l);
        toast(`Pridėta į bendrą sąrašą (${l.length} ${plural(l.length, 'receptas', 'receptai', 'receptų')})`);
        const s = t.querySelector('span'); if (s) s.textContent = 'Bendrame sąraše ✓'; t.classList.add('on');
      } break;
      case 'list-remove': setList(getList().filter((x) => x.id !== t.dataset.id)); renderCombined(); break;
      case 'list-clear': setList([]); setHave(COMBINED, new Set()); renderCombined(); break;
      case 'cook-next': cookMove(1); break;
      case 'cook-prev': cookMove(-1); break;
      case 'cook-part': if (state.cook) {
        const f = state.cook.items.findIndex((it) => it.pi === Number(t.dataset.i));
        if (f >= 0) { state.cook.idx = f; renderCook(); }
      } break;
      case 'log-open': if (rec) openLogForm(rec); break;
      case 'log-nav': {
        const strip = t.closest('.log-gallery').querySelector('.log-photos');
        strip.scrollBy({ left: Number(t.dataset.d) * strip.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      } break;
      case 'note-del': case 'log-del': if (rec && confirm(a === 'note-del' ? 'Ištrinti šią pastabą?' : 'Ištrinti šį žurnalo įrašą? (Nuotraukos liks Google Drive aplanke.)')) {
        try {
          await api('deleteRow', { sheet: a === 'note-del' ? 'notes' : 'log', id: t.dataset.id });
          if (a === 'note-del') rec.notes = rec.notes.filter((n) => n.id !== t.dataset.id); else rec.log = rec.log.filter((n) => n.id !== t.dataset.id);
          rerenderRecipeKeepScroll(rec);
          toast('Ištrinta');
        } catch (err) { toast('Nepavyko ištrinti: ' + err.message); }
      } break;
      case 'refresh': refresh(true); break;
      case 'api-test': try { await api('ping', {}); toast('Ryšys veikia ✓'); } catch (err) { toast('Nepavyko prisijungti: ' + err.message); } break;
      default: break;
    }
  });

  document.addEventListener('change', (e) => {
    const t = e.target;
    const rec = currentRecipe();
    if (t.matches('[data-action="have"]')) {
      const ctx = shopContext();
      if (!ctx) return;
      const have = getHave(ctx.key);
      if (t.checked) have.add(t.dataset.item); else have.delete(t.dataset.item);
      setHave(ctx.key, have);
      refreshShop();
    } else if (t.matches('[data-input="mult"]') && rec) {
      const v = num(t.value);
      if (v == null) return;
      state.mult[rec.id] = Math.min(20, Math.max(0.1, v));
      delete state.kg[rec.id];
      rerenderRecipeKeepScroll(rec);
    } else if (t.matches('[data-input="kg"]') && rec && rec.weight) {
      const v = num(t.value);
      if (v == null || v <= 0) { delete state.kg[rec.id]; state.mult[rec.id] = 1; } else {
        state.kg[rec.id] = Math.min(30, Math.max(0.2, v));
        state.mult[rec.id] = Math.round((state.kg[rec.id] / rec.weight) * 100) / 100;
      }
      rerenderRecipeKeepScroll(rec);
    } else if (t.matches('[data-input="ready"]') && rec) {
      const d = new Date(t.value);
      if (!isNaN(d)) document.getElementById('plan-out').innerHTML = planBody(rec, d);
    } else if (t.matches('[data-input="calc-pick"]')) {
      const o = t.selectedOptions[0];
      const el = state.overlay.el;
      el.querySelector('[name="g"]').value = o.dataset.g;
      el.querySelector('[name="p"]').value = o.dataset.p;
      updateCalc();
    } else if (t.matches('[data-input="log-photos"]')) {
      const box = document.getElementById('log-thumbs');
      [...box.querySelectorAll('img')].forEach((i) => URL.revokeObjectURL(i.src));
      const files = [...t.files].slice(0, 4);
      box.innerHTML = files.map((f) => `<img src="${URL.createObjectURL(f)}" alt="">`).join('');
      if (t.files.length > 4) toast('Bus įkeltos tik pirmos 4 nuotraukos');
    }
  });

  /* log photo strip: keep the "1/2" label and arrows in step with swiping */
  document.addEventListener('scroll', (e) => {
    const strip = e.target;
    if (!(strip instanceof Element) || !strip.classList.contains('log-photos')) return;
    const g = strip.closest('.log-gallery');
    const n = strip.children.length;
    const i = Math.min(n - 1, Math.max(0, Math.round(strip.scrollLeft / Math.max(1, strip.clientWidth))));
    const c = g.querySelector('.log-count');
    if (c) c.textContent = `${i + 1}/${n}`;
    const prev = g.querySelector('.log-nav.prev'), next = g.querySelector('.log-nav.next');
    if (prev) prev.hidden = i === 0;
    if (next) next.hidden = i === n - 1;
  }, true);

  document.addEventListener('input', (e) => {
    if (e.target.matches('[data-input="q"]')) { state.q = e.target.value; renderGrid(); }
    if (e.target.matches('[data-input="calc"]')) updateCalc();
  });

  document.addEventListener('submit', async (e) => {
    const f = e.target;
    const rec = currentRecipe();
    if (f.matches('[data-form="sheet"]')) {
      e.preventDefault();
      const id = sheetIdFrom(f.elements.url.value);
      if (!id) { toast('Neatpažinau nuorodos – įklijuokite visą Google Sheets adresą'); return; }
      store.set(KEY.sheet, id);
      refresh(true).then(() => { if (state.data) location.hash = '#/'; });
    } else if (f.matches('[data-form="api"]')) {
      e.preventDefault();
      const v = f.elements.url.value.trim();
      if (!v) { store.set(KEY.api, null); renderSetup(); toast('Išsaugojimas atjungtas'); return; }
      const url = apiUrlFrom(v);
      if (!url) { toast('Nuoroda turi atrodyti taip: https://script.google.com/macros/s/…/exec'); return; }
      store.set(KEY.api, url);
      renderSetup();
      try { await api('ping', {}); toast('Išsaugojimas prijungtas ✓'); } catch (err) { toast('Išsaugota, bet ryšio patikrinti nepavyko: ' + err.message); }
    } else if (f.matches('[data-form="note"]') && rec) {
      e.preventDefault();
      const text = f.elements.text.value.trim();
      if (!text || state.busy) return;
      const btn = f.querySelector('button');
      state.busy = true; btn.disabled = true; btn.textContent = 'Saugoma…';
      try {
        const j = await api('addNote', { recipe: rec.id, text });
        rec.notes.unshift({ id: (j.entry && j.entry.id) || '', date: (j.entry && j.entry.date) || todayIso(), text });
        rerenderRecipeKeepScroll(rec);
        toast('Pastaba išsaugota');
      } catch (err) {
        toast('Nepavyko išsaugoti: ' + err.message);
        btn.disabled = false; btn.textContent = 'Išsaugoti pastabą';
      } finally { state.busy = false; }
    } else if (f.matches('[data-form="log"]') && rec) {
      e.preventDefault();
      submitLog(f, rec);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.preview) { closePreview(); return; }
    if (!state.overlay) return;
    if (e.key === 'Escape') { closeOverlay(); return; }
    if (state.cook && !e.target.matches('input, textarea, select')) {
      if (e.key === 'ArrowRight') { e.preventDefault(); cookMove(1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); cookMove(-1); }
    }
  });

  /* ---------------- routing & loading ---------------- */
  function route() {
    stopSlides();
    closeOverlay();
    closePreview();
    const h = location.hash.replace(/^#\/?/, '');
    const [page, id] = h.split('/');
    if (page !== 'r' && state.wakeWanted) setWake(false);
    if (page !== 'r') document.title = 'Receptai';
    syncCartBadge();
    if (page === 'nustatymai' || !getSheetId()) { renderSetup(); return; }
    if (!state.data) { $app.innerHTML = '<p class="loading">Kraunami receptai…</p>'; return; }
    if (page === 'r' && id) renderRecipe(decodeURIComponent(id));
    else if (page === 'pirkiniai') renderCombined();
    else renderHome();
    window.scrollTo(0, 0);
  }
  const typing = () => {
    const a = document.activeElement;
    return a && $app.contains(a) && a.matches('textarea, input:not([type="checkbox"]):not([type="radio"])') && a.value && a.dataset.input !== 'q';
  };
  async function refresh(announce) {
    const id = getSheetId();
    if (!id) { route(); return; }
    try {
      const raw = await loadRaw(id);
      const before = store.get(KEY.cache, null);
      store.set(KEY.cache, { id, at: Date.now(), raw });
      const changed = !state.data || !before || before.id !== id || JSON.stringify(before.raw) !== JSON.stringify(raw);
      state.data = buildModel(raw);
      cleanFavOverrides();
      syncCartBadge();
      if (announce) toast('Receptai atnaujinti');
      if (changed && !state.overlay && !typing()) {
        const y = window.scrollY;
        const h = location.hash.replace(/^#\/?/, '');
        if (h.startsWith('r/')) { renderRecipe(decodeURIComponent(h.split('/')[1])); window.scrollTo(0, y); }
        else if (h === 'nustatymai') renderSetup();
        else if (h === 'pirkiniai') renderCombined();
        else renderHome();
      }
      warmPhotos();
    } catch (err) {
      if (state.data) { if (announce) toast('Nepavyko atnaujinti – rodoma išsaugota versija'); return; }
      const msg = /not-shared|HTTP 4|bad-tab/.test(String(err && err.message))
        ? 'Nepavyko perskaityti lentelės. Patikrinkite nuorodą ir ar lentelė bendrinama „Bet kas, turintis nuorodą“.'
        : 'Nepavyko įkelti receptų. Patikrinkite interneto ryšį ir bandykite dar kartą.';
      renderSetup(esc(msg));
    }
  }

  /* ---------------- offline ---------------- */
  function warmPhotos() {
    if (!navigator.onLine || !('serviceWorker' in navigator) || !state.data) return;
    const last = store.get(KEY.warm, 0);
    if (Date.now() - last < 12 * 3600 * 1000) return;
    store.set(KEY.warm, Date.now());
    const urls = [];
    state.data.recipes.forEach((r) => { r.photos.forEach((p) => urls.push(p.src)); r.log.forEach((e) => e.photos.forEach((p) => urls.push(p.replace(/=w\d+$/, '=w600')))); });
    (async () => { for (const u of urls) { try { await fetch(u, { mode: 'no-cors' }); } catch { /* ignore */ } } })();
  }

  function init() {
    const params = new URLSearchParams(location.search);
    const fromUrl = sheetIdFrom(params.get('s') || params.get('sheet') || '');
    const apiFromUrl = apiUrlFrom(params.get('w') || '');
    if (fromUrl) store.set(KEY.sheet, fromUrl);
    if (apiFromUrl) store.set(KEY.api, apiFromUrl);
    if (fromUrl || apiFromUrl || params.has('r')) history.replaceState(null, '', location.pathname + (location.hash || '#/'));
    const id = getSheetId();
    const cache = store.get(KEY.cache, null);
    if (id && cache && cache.id === id && cache.raw) {
      try { state.data = buildModel(cache.raw); } catch { state.data = null; }
    }
    window.addEventListener('hashchange', route);
    route();
    renderTimers();
    if (id) refresh(false);
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => { /* ignore */ }); });
    }
  }

  // Exposed for tests only.
  window.__receptai = { costs, state, scaleBraces, buildModel, shoppingList, fmtAmount, fmtNum, mergeOrder, sheetIdFrom, enabledParts, planSchedule, withTimers, fmtDuration };
  init();
})();
