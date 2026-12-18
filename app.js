/* Receptai – šeimos tortų receptų knyga.
 * Duomenys skaitomi iš Google Sheets (lapai: Receptai, Ingredientai, Gaminimas).
 * Lentelės nuoroda saugoma tik naršyklėje, ne šiame kode.
 */
'use strict';
(() => {
  const TABS = { recipes: 'Receptai', ingredients: 'Ingredientai', steps: 'Gaminimas' };
  const KEY = { sheet: 'receptai.sheet', cache: 'receptai.cache.v1', have: 'receptai.have.', parts: 'receptai.parts.' };
  const PRESETS = [0.5, 1, 1.5, 2, 3];
  const COUNT_UNITS = new Set(['vnt', 'a.š.', 'v.š.']);
  const OPTIONAL_PART = /variantas|nebūtina/i;
  const OFF_BY_DEFAULT = /\(\s*2[^)]*variantas|nebūtina/i;

  const $app = document.getElementById('app');
  const $toast = document.getElementById('toast');
  const state = { data: null, q: '', mult: {}, section: {}, wake: null, wakeWanted: false, overlay: null, cook: null };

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

  let toastTimer;
  function toast(msg) {
    $toast.textContent = msg;
    $toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $toast.classList.remove('show'), 2600);
  }

  const ICON = {
    play: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
    cart: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h8.9a1 1 0 0 0 1-.8L20 8H6.2"/><circle cx="9" cy="20" r="1.4"/><circle cx="17" cy="20" r="1.4"/></svg>',
    sun: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    close: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    back: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
    search: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
    image: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="12" cy="12" r="3.2"/></svg>',
    share: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7"/><path d="M16 6l-4-4-4 4"/><path d="M12 2v13"/></svg>',
  };

  /* ---------------- sheet ---------------- */
  function sheetIdFrom(input) {
    const s = str(input);
    const m = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/);
    if (m) return m[1];
    return /^[a-zA-Z0-9_-]{20,}$/.test(s) ? s : null;
  }
  const getSheetId = () => store.get(KEY.sheet, null);

  async function fetchTab(id, name) {
    const url = `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:json&headers=1&sheet=${encodeURIComponent(name)}&t=${Date.now()}`;
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const txt = await res.text();
    const a = txt.indexOf('{'), b = txt.lastIndexOf('}');
    if (a < 0 || b < a) throw new Error('not-shared');
    const json = JSON.parse(txt.slice(a, b + 1));
    if (json.status === 'error') throw new Error((json.errors && json.errors[0] && json.errors[0].detailed_message) || 'sheet-error');
    const cols = json.table.cols.map((c, i) => str(c.label) || 'col' + i);
    return json.table.rows.map((r) => {
      const o = {};
      cols.forEach((c, i) => {
        const cell = r.c[i];
        o[c] = cell == null ? '' : (cell.v != null ? cell.v : (cell.f != null ? cell.f : ''));
      });
      return o;
    });
  }

  async function loadRaw(id) {
    const [recipes, ingredients, steps] = await Promise.all([
      fetchTab(id, TABS.recipes), fetchTab(id, TABS.ingredients), fetchTab(id, TABS.steps),
    ]);
    return { recipes, ingredients, steps };
  }

  function photoUrl(u) {
    u = str(u);
    if (!u) return '';
    const m = u.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=\w+&)?id=)([\w-]{20,})/);
    if (m) return `https://lh3.googleusercontent.com/d/${m[1]}=w1400`;
    return /^https:\/\//.test(u) ? u : '';
  }

  const splitLinks = (v) => [...new Set(str(v).split(/[\s,]+/).map(photoUrl).filter(Boolean))];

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
    for (const r of raw.recipes) {
      const id = str(r.id);
      if (!id || byId.has(id)) continue;
      byId.set(id, {
        id,
        name: str(r.pavadinimas) || id,
        size: str(r.dydis),
        source: str(r.saltinis),
        desc: str(r.aprasymas),
        photos: [
          ...splitLinks(r.nuotrauka_pjuvis).map((src) => ({ src, label: 'Pjūvis' })),
          ...splitLinks(r.nuotrauka).map((src) => ({ src, label: 'Visas tortas' })),
        ],
        ings: [], steps: [], parts: [],
      });
    }
    for (const r of raw.ingredients) {
      const rec = byId.get(str(r.recepto_id));
      if (!rec) continue;
      const qty = num(r.kiekis);
      const name = str(r.ingredientas);
      if (!name && qty == null) continue;
      rec.ings.push({
        part: str(r.dalis) || 'Ingredientai',
        qty, qtyTo: num(r.kiekis_iki), unit: str(r.vienetas), name, item: str(r.preke), note: str(r.pastaba),
      });
    }
    for (const r of raw.steps) {
      const rec = byId.get(str(r.recepto_id));
      const text = str(r.tekstas);
      if (!rec || !text) continue;
      rec.steps.push({ part: str(r.dalis) || 'Gaminimas', note: /^pastab/i.test(str(r.tipas)), text });
    }
    const recipes = [...byId.values()];
    for (const rec of recipes) {
      const ingOrder = [...new Set(rec.ings.map((i) => i.part))];
      const stepOrder = [...new Set(rec.steps.map((s) => s.part))];
      const order = mergeOrder(ingOrder, stepOrder);
      rec.parts = order.map((name) => ({
        name,
        ings: rec.ings.filter((i) => i.part === name),
        steps: rec.steps.filter((s) => s.part === name),
      }));
      rec.photo = rec.photos.length ? rec.photos[0].src : '';
      rec.sortKey = sortName(rec.name);
      rec.search = fold([rec.name, rec.desc, rec.source, ...rec.ings.map((i) => i.name + ' ' + i.item)].join(' '));
    }
    recipes.sort((a, b) => collator.compare(a.sortKey, b.sortKey));
    return { recipes, byId };
  }

  /* ---------------- quantities ---------------- */
  function roundQty(q, unit) {
    if (COUNT_UNITS.has(unit)) return Math.round(q * 4) / 4;
    if (q >= 20) return Math.round(q);
    if (q >= 3) return Math.round(q * 2) / 2;
    return Math.round(q * 10) / 10;
  }
  function fmtNum(q, unit) {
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
  const fmtMult = (m) => (m === 0.5 ? '½' : m === 1.5 ? '1½' : nf2.format(m));
  const getMult = (id) => state.mult[id] || 1;

  /* ---------------- shopping list ---------------- */
  function partsWithItems(rec) { return rec.parts.filter((p) => p.ings.some((g) => g.item)); }
  function enabledParts(rec) {
    const saved = store.get(KEY.parts + rec.id, {});
    const set = new Set();
    for (const p of partsWithItems(rec)) {
      const on = p.name in saved ? saved[p.name] : !OFF_BY_DEFAULT.test(p.name);
      if (on) set.add(p.name);
    }
    return set;
  }
  function shoppingList(rec, m, parts) {
    const map = new Map();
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
    return [...map.values()].map((e) => {
      const unitRank = (u) => (u === 'g' ? 0 : u === 'vnt' ? 1 : 2);
      let parts2 = [...e.units].sort((a, b) => unitRank(a[0]) - unitRank(b[0])).map(([u, x]) => fmtNum(x.min, u) + (x.range ? '–' + fmtNum(x.max, u) : '') + (u ? ' ' + u : ''));
      if (!parts2.length) parts2 = [...e.words];
      return { item: e.item, text: parts2.join(' + ') };
    }).sort((a, b) => collator.compare(a.item, b.item));
  }
  const getHave = (rec) => new Set(store.get(KEY.have + rec.id, []));
  const setHave = (rec, set) => store.set(KEY.have + rec.id, [...set]);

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
  const wakeButton = () => (wakeSupported
    ? `<button class="btn" data-action="wake" aria-pressed="${state.wakeWanted}" title="Neleisti ekranui užgesti, kol gaminate">${ICON.sun}<span>${state.wakeWanted ? 'Ekranas neužges ✓' : 'Ekranas neužges'}</span></button>`
    : '');

  /* ---------------- views ---------------- */
  /* Photo framing. Frames are 4:5. A cut view fills the frame (centred) unless that would
   * trim more than 35 % of it; a whole-cake photo is never trimmed by more than 8 % – otherwise it is
   * shown whole on a blurred copy of itself. */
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
  function photoBox(rec, eager) {
    const letter = esc((rec.sortKey || rec.name).charAt(0).toUpperCase());
    const img = rec.photo ? pic(rec.photo, '', { lazy: !eager, kind: kindOf(rec.photos[0].label) }) : '';
    return `<div class="card-photo"><span class="monogram" aria-hidden="true">${letter}</span>${img}</div>`;
  }

  function heroPhotos(rec) {
    const ps = rec.photos;
    if (ps.length <= 1) return photoBox(rec, true);
    const letter = esc((rec.sortKey || rec.name).charAt(0).toUpperCase());
    return `<div class="card-photo slides" data-slides data-i="0">
      <span class="monogram" aria-hidden="true">${letter}</span>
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

  function renderSetup(message) {
    const id = getSheetId();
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
      ${state.data ? `<p class="hint">Receptų: ${state.data.recipes.length}. Pakeitimai lentelėje matomi perkrovus puslapį.</p>` : ''}
      <p class="hint">Lentelė turi būti bendrinama: „Bet kas, turintis nuorodą – žiūrėtojas“.</p>
    </div>`;
  }

  function renderHome() {
    if (!state.data) return;
    const list = state.data.recipes;
    $app.innerHTML = `<div class="wrap">
      <div class="home-head">
        <div><h1>Mūsų tortai</h1><p>${list.length} ${list.length % 10 === 1 && list.length % 100 !== 11 ? 'receptas' : (list.length % 10 >= 2 && list.length % 10 <= 9 && (list.length % 100 < 11 || list.length % 100 > 19)) ? 'receptai' : 'receptų'}</p></div>
        <label class="search">${ICON.search}<span class="sr-only">Ieškoti</span>
          <input type="search" data-input="q" placeholder="Ieškoti torto ar produkto…" value="${esc(state.q)}"></label>
      </div>
      <div class="grid" id="grid"></div>
    </div>`;
    renderGrid();
  }

  function renderGrid() {
    const grid = document.getElementById('grid');
    if (!grid) return;
    const q = fold(state.q);
    const words = q.split(/\s+/).filter(Boolean);
    const list = state.data.recipes.filter((r) => words.every((w) => r.search.includes(w)));
    grid.innerHTML = list.length ? list.map((r) => `
      <a class="card" href="#/r/${encodeURIComponent(r.id)}">
        ${photoBox(r)}
        <p class="kicker">${esc(r.size)}</p>
        <h2>${esc(r.name)}</h2>
        ${r.desc ? `<p class="desc">${esc(r.desc)}</p>` : ''}
      </a>`).join('') : `<p class="empty" style="grid-column:1/-1">Nieko nerasta.</p>`;
  }

  function ingList(ings, m) {
    return `<ul class="ings">${ings.map((g) => {
      const a = fmtAmount(g, m);
      return `<li><span class="amt${a.word ? ' word' : ''}">${esc(a.text)}</span><span>${esc(g.name)}${g.note ? `<span class="note">${esc(g.note)}</span>` : ''}</span></li>`;
    }).join('')}</ul>`;
  }

  function stepList(steps) {
    let n = 0;
    return `<ol class="steps">${steps.map((s) => {
      if (s.note) {
        const label = /^pastab/i.test(s.text) ? '' : '<b>Pastaba.</b> ';
        return `<li><div class="callout">${label}${esc(s.text)}</div></li>`;
      }
      n += 1;
      return `<li class="step"><span class="num" aria-hidden="true">${n}</span><p><span class="sr-only">${n}. </span>${esc(s.text)}</p></li>`;
    }).join('')}</ol>`;
  }

  function partsHtml(rec) {
    const m = getMult(rec.id);
    const sel = state.section[rec.id];
    const parts = sel != null ? rec.parts.filter((_, i) => i === sel) : rec.parts;
    return parts.map((p) => {
      const solo = !p.ings.length || !p.steps.length;
      return `<section class="part${solo ? ' solo' : ''}">
        <h2 class="part-title">${esc(p.name)}${m !== 1 && p.ings.length ? `<small>Kiekiai ×${fmtMult(m)}</small>` : ''}</h2>
        ${p.ings.length ? `<div><h3 class="col-h">Ingredientai</h3>${ingList(p.ings, m)}</div>` : ''}
        ${p.steps.length ? `<div><h3 class="col-h">Gaminimas</h3>${stepList(p.steps)}</div>` : ''}
      </section>`;
    }).join('');
  }

  function renderRecipe(id) {
    const rec = state.data && state.data.byId.get(id);
    if (!rec) {
      $app.innerHTML = `<div class="wrap"><p class="empty">Toks receptas nerastas. <a href="#/">Grįžti į sąrašą</a></p></div>`;
      return;
    }
    const m = getMult(id);
    const sel = state.section[id];
    const custom = !PRESETS.includes(m);
    const kicker = [rec.size, rec.source].filter(Boolean).join(' · ');
    document.title = rec.name + ' – Receptai';
    $app.innerHTML = `<div class="wrap">
      <section class="hero">
        ${heroPhotos(rec)}
        <div>
          <p class="kicker">${esc(kicker)}</p>
          <h1>${esc(rec.name)}</h1>
          ${rec.desc ? `<p class="desc">${esc(rec.desc)}</p>` : ''}
          <div class="qty-row">
            <span class="label" id="qty-label">Kiekis</span>
            <div class="seg" role="group" aria-labelledby="qty-label">
              ${PRESETS.map((p) => `<button data-action="mult" data-m="${p}" aria-pressed="${p === m}">${p === 0.5 ? '½' : '×' + fmtMult(p)}</button>`).join('')}
            </div>
            <label class="custom-qty">kitas ×<input type="number" inputmode="decimal" min="0.1" max="20" step="0.1" data-input="mult" value="${custom ? m : ''}" placeholder="—" aria-label="Kitas daugiklis"></label>
          </div>
          ${m !== 1 ? `<p class="scale-note">Visi kiekiai padauginti ×${fmtMult(m)}. Kepimo laikas, temperatūra ir aprašyme minimi kiekiai nepakeisti – didesnį tortą gali reikėti kepti ilgiau.</p>` : ''}
          <div class="actions">
            <button class="btn primary" data-action="cook">${ICON.play}Gaminti žingsnis po žingsnio</button>
            <button class="btn" data-action="shop">${ICON.cart}Pirkinių sąrašas</button>
            ${wakeButton()}
          </div>
        </div>
      </section>
    </div>
    <div class="tabs-bar" id="tabs-bar"><div class="wrap"><div class="tabs" role="tablist" aria-label="Recepto dalys">
      <button class="tab" role="tab" data-action="section" data-i="" aria-selected="${sel == null}">Visas receptas</button>
      ${rec.parts.map((p, i) => `<button class="tab" role="tab" data-action="section" data-i="${i}" aria-selected="${sel === i}">${esc(p.name)}</button>`).join('')}
    </div></div></div>
    <div class="wrap">
      <div class="parts" id="parts">${partsHtml(rec)}</div>
      ${rec.source ? `<p class="source">Šaltinis: ${esc(rec.source)}</p>` : ''}
    </div>`;
    startSlides();
  }

  /* ---------------- shopping sheet ---------------- */
  function openOverlay(html, onKey) {
    closeOverlay();
    const prev = document.activeElement;
    const el = document.createElement('div');
    el.className = 'overlay';
    el.innerHTML = html;
    document.body.appendChild(el);
    document.body.style.overflow = 'hidden';
    el.addEventListener('click', (e) => { if (e.target === el) closeOverlay(); });
    state.overlay = { el, prev, onKey };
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
    if (o.prev && o.prev.focus) o.prev.focus();
  }

  function shopSheetHtml(rec) {
    const m = getMult(rec.id);
    const parts = enabledParts(rec);
    const have = getHave(rec);
    const list = shoppingList(rec, m, parts);
    const toBuy = list.filter((i) => !have.has(i.item));
    const got = list.filter((i) => have.has(i.item));
    const pp = partsWithItems(rec);
    const row = (i, checked) => `<li><label class="${checked ? 'have' : ''}"><input type="checkbox" data-action="have" data-item="${esc(i.item)}" ${checked ? 'checked' : ''}><span class="name">${esc(i.item)}</span><span class="q">${esc(i.text)}</span></label></li>`;
    return `<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="shop-title">
      <div class="grab" aria-hidden="true"></div>
      <div class="sheet-head">
        <div><h2 id="shop-title">Pirkinių sąrašas</h2>
        <p>${esc(rec.name)}${m !== 1 ? ` · <b style="color:var(--accent)">×${fmtMult(m)}</b>` : ''} · nupirkti ${toBuy.length}</p></div>
        <button class="icon-btn sheet-close" data-action="close" aria-label="Uždaryti" data-autofocus>${ICON.close}</button>
      </div>
      <div class="sheet-body">
        ${pp.length > 1 ? `<p class="hint" style="margin-top:4px">Kurias dalis gaminsite?</p>
        <div class="chips">${pp.map((p) => `<button class="chip" data-action="part" data-part="${esc(p.name)}" aria-pressed="${parts.has(p.name)}">${parts.has(p.name) ? '✓ ' : ''}${esc(p.name)}</button>`).join('')}</div>` : ''}
        <p class="hint">Pažymėkite, ką jau turite namuose:</p>
        ${list.length ? `<ul class="shop">${toBuy.map((i) => row(i, false)).join('')}</ul>
        ${got.length ? `<p class="shop-sub">Jau turiu · ${got.length}</p><ul class="shop">${got.map((i) => row(i, true)).join('')}</ul>
        <button class="text-btn" data-action="have-clear">Išvalyti pažymėjimus</button>` : ''}` : '<p class="empty" style="padding:30px 0">Nepasirinkta nė viena dalis.</p>'}
      </div>
      <div class="sheet-foot">
        <button class="btn" data-action="shop-image">${ICON.image}Paveikslėlis</button>
        <button class="btn primary" data-action="shop-share">${ICON.share}Dalintis</button>
      </div>
    </div>`;
  }
  function openShop(rec) {
    const el = openOverlay(shopSheetHtml(rec));
    el.dataset.kind = 'shop';
    el.dataset.id = rec.id;
  }
  function refreshShop(rec) {
    const o = state.overlay;
    if (!o || o.el.dataset.kind !== 'shop') return;
    const body = o.el.querySelector('.sheet-body');
    const y = body ? body.scrollTop : 0;
    o.el.innerHTML = shopSheetHtml(rec);
    const nb = o.el.querySelector('.sheet-body');
    if (nb) nb.scrollTop = y;
  }
  function currentShopData(rec) {
    const m = getMult(rec.id);
    const have = getHave(rec);
    const list = shoppingList(rec, m, enabledParts(rec));
    return { m, toBuy: list.filter((i) => !have.has(i.item)) };
  }
  function shopText(rec) {
    const { m, toBuy } = currentShopData(rec);
    const head = `Pirkinių sąrašas – ${rec.name}${m !== 1 ? ' ×' + fmtMult(m) : ''}`;
    return head + '\n\n' + (toBuy.length ? toBuy.map((i) => `☐ ${i.item} – ${i.text}`).join('\n') : 'Viską jau turime!');
  }
  async function shareShop(rec) {
    const text = shopText(rec);
    if (navigator.share) {
      try { await navigator.share({ title: 'Pirkinių sąrašas', text }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(text); toast('Sąrašas nukopijuotas'); } catch { toast('Nepavyko nukopijuoti'); }
  }

  async function shopImage(rec) {
    const { m, toBuy } = currentShopData(rec);
    try { if (document.fonts) await document.fonts.ready; } catch { /* ignore */ }
    const W = 1080, pad = 80, rowH = 84;
    const rows = Math.max(1, toBuy.length);
    const H = pad + 210 + rows * rowH + 110;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const x = c.getContext('2d');
    x.fillStyle = '#faf7f2'; x.fillRect(0, 0, W, H);
    x.fillStyle = '#8c1c2c'; x.fillRect(0, 0, W, 14);
    x.fillStyle = '#1d1a17';
    x.font = '700 68px Fraunces, Georgia, serif';
    x.fillText('Pirkinių sąrašas', pad, pad + 70);
    x.fillStyle = '#5f574e';
    x.font = '500 34px Inter, system-ui, sans-serif';
    const sub = rec.name + (m !== 1 ? '  ·  ×' + fmtMult(m) : '');
    x.fillText(fit(x, sub, W - pad * 2), pad, pad + 128);
    let y = pad + 210;
    x.strokeStyle = '#ebe3d7'; x.lineWidth = 2;
    if (!toBuy.length) {
      x.fillStyle = '#1d1a17'; x.font = '500 40px Inter, system-ui, sans-serif';
      x.fillText('Viską jau turime!', pad, y + 50);
    }
    for (const i of toBuy) {
      x.strokeStyle = '#8c1c2c'; x.lineWidth = 3;
      roundRect(x, pad, y + 20, 36, 36, 7); x.stroke();
      x.fillStyle = '#1d1a17';
      x.font = '700 38px Inter, system-ui, sans-serif';
      const qw = x.measureText(i.text).width;
      x.textAlign = 'right'; x.fillText(i.text, W - pad, y + 52); x.textAlign = 'left';
      x.font = '500 38px Inter, system-ui, sans-serif';
      x.fillText(fit(x, i.item, W - pad * 2 - 70 - qw - 30), pad + 64, y + 52);
      x.strokeStyle = '#ebe3d7'; x.lineWidth = 2;
      x.beginPath(); x.moveTo(pad, y + rowH - 2); x.lineTo(W - pad, y + rowH - 2); x.stroke();
      y += rowH;
    }
    x.fillStyle = '#9a9086'; x.font = '500 26px Inter, system-ui, sans-serif';
    x.fillText('Receptai', pad, H - 50);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    if (!blob) { toast('Nepavyko sukurti paveikslėlio'); return; }
    const name = `pirkiniai-${rec.id}.png`;
    const file = new File([blob], name, { type: 'image/png' });
    const touch = matchMedia('(pointer: coarse)').matches;
    if (touch && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Pirkinių sąrašas' }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast('Paveikslėlis atsisiųstas');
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
    if (startPart != null) { const f = items.findIndex((it) => it.pi === startPart); if (f >= 0) idx = f; }
    state.cook = { rec, items, idx };
    const el = document.createElement('div');
    closeOverlay();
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
        <div style="display:flex;gap:8px;align-items:center">${wakeButton()}${m !== 1 ? `<span class="badge">×${fmtMult(m)}</span>` : ''}</div>
      </div>
      <div class="cook-in">
        <div class="tabs" role="tablist" aria-label="Recepto dalys">${partsWithSteps.map(({ p, i }) => `<button class="tab" role="tab" data-action="cook-part" data-i="${i}" aria-selected="${i === it.pi}">${esc(p.name)}</button>`).join('')}</div>
        <p class="label" style="margin:18px 0 0">${esc(part.name)} · ${it.note ? 'pastaba' : 'žingsnis'} ${posInPart} iš ${inPart.length}</p>
        <div class="progress" aria-hidden="true"><div style="width:${((idx + 1) / items.length) * 100}%"></div></div>
        <p class="cook-step${it.note ? ' is-note' : ''}" aria-live="polite">${esc(it.text)}</p>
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

  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const a = t.dataset.action;
    const rec = currentRecipe();
    switch (a) {
      case 'mult': if (rec) { state.mult[rec.id] = Number(t.dataset.m); rerenderRecipeKeepScroll(rec); } break;
      case 'section': if (rec) {
        state.section[rec.id] = t.dataset.i === '' ? undefined : Number(t.dataset.i);
        document.getElementById('parts').innerHTML = partsHtml(rec);
        document.querySelectorAll('#tabs-bar .tab').forEach((b) => b.setAttribute('aria-selected', String(b === t)));
        const bar = document.getElementById('tabs-bar');
        if (bar && bar.getBoundingClientRect().top < 0) window.scrollTo(0, window.scrollY + bar.getBoundingClientRect().top);
      } break;
      case 'slide': {
        const el = t.closest('[data-slides]');
        if (el) { showSlide(el, Number(t.dataset.i)); startSlides(); }
      } break;
      case 'shop': if (rec) openShop(rec); break;
      case 'cook': if (rec) openCook(rec, state.section[rec.id]); break;
      case 'close': closeOverlay(); break;
      case 'wake': setWake(!state.wakeWanted); break;
      case 'part': if (rec) {
        const saved = store.get(KEY.parts + rec.id, {});
        saved[t.dataset.part] = t.getAttribute('aria-pressed') !== 'true';
        store.set(KEY.parts + rec.id, saved);
        refreshShop(rec);
      } break;
      case 'have-clear': if (rec) { setHave(rec, new Set()); refreshShop(rec); } break;
      case 'shop-share': if (rec) shareShop(rec); break;
      case 'shop-image': if (rec) shopImage(rec); break;
      case 'cook-next': cookMove(1); break;
      case 'cook-prev': cookMove(-1); break;
      case 'cook-part': if (state.cook) {
        const f = state.cook.items.findIndex((it) => it.pi === Number(t.dataset.i));
        if (f >= 0) { state.cook.idx = f; renderCook(); }
      } break;
      case 'refresh': refresh(true); break;
      default: break;
    }
  });

  document.addEventListener('change', (e) => {
    const t = e.target;
    const rec = currentRecipe();
    if (t.matches('[data-action="have"]') && rec) {
      const have = getHave(rec);
      if (t.checked) have.add(t.dataset.item); else have.delete(t.dataset.item);
      setHave(rec, have);
      refreshShop(rec);
    } else if (t.matches('[data-input="mult"]') && rec) {
      const v = num(t.value);
      if (v == null) return;
      state.mult[rec.id] = Math.min(20, Math.max(0.1, v));
      rerenderRecipeKeepScroll(rec);
    }
  });

  document.addEventListener('input', (e) => {
    if (e.target.matches('[data-input="q"]')) { state.q = e.target.value; renderGrid(); }
  });

  document.addEventListener('submit', (e) => {
    if (!e.target.matches('[data-form="sheet"]')) return;
    e.preventDefault();
    const id = sheetIdFrom(e.target.elements.url.value);
    if (!id) { toast('Neatpažinau nuorodos – įklijuokite visą Google Sheets adresą'); return; }
    store.set(KEY.sheet, id);
    refresh(true).then(() => { if (state.data) location.hash = '#/'; });
  });

  document.addEventListener('keydown', (e) => {
    if (!state.overlay) return;
    if (e.key === 'Escape') { closeOverlay(); return; }
    if (state.cook && !e.target.matches('input, textarea')) {
      if (e.key === 'ArrowRight') { e.preventDefault(); cookMove(1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); cookMove(-1); }
    }
  });

  /* ---------------- routing & loading ---------------- */
  function route() {
    stopSlides();
    closeOverlay();
    const h = location.hash.replace(/^#\/?/, '');
    const [page, id] = h.split('/');
    if (page !== 'r' && state.wakeWanted) setWake(false);
    if (page !== 'r') document.title = 'Receptai';
    if (page === 'nustatymai' || !getSheetId()) { renderSetup(); return; }
    if (!state.data) { $app.innerHTML = '<p class="loading">Kraunami receptai…</p>'; return; }
    if (page === 'r' && id) renderRecipe(decodeURIComponent(id));
    else renderHome();
    window.scrollTo(0, 0);
  }

  async function refresh(announce) {
    const id = getSheetId();
    if (!id) { route(); return; }
    try {
      const raw = await loadRaw(id);
      const before = store.get(KEY.cache, null);
      store.set(KEY.cache, { id, at: Date.now(), raw });
      const changed = !state.data || !before || before.id !== id || JSON.stringify(before.raw) !== JSON.stringify(raw);
      state.data = buildModel(raw);
      if (announce) toast('Receptai atnaujinti');
      if (changed && !state.overlay) {
        const y = window.scrollY;
        const h = location.hash.replace(/^#\/?/, '');
        if (h.startsWith('r/')) { renderRecipe(decodeURIComponent(h.split('/')[1])); window.scrollTo(0, y); }
        else if (h === 'nustatymai') renderSetup();
        else renderHome();
      }
    } catch (err) {
      if (state.data) { if (announce) toast('Nepavyko atnaujinti – rodoma išsaugota versija'); return; }
      const msg = /not-shared|HTTP 4/.test(String(err && err.message))
        ? 'Nepavyko perskaityti lentelės. Patikrinkite nuorodą ir ar lentelė bendrinama „Bet kas, turintis nuorodą“.'
        : 'Nepavyko įkelti receptų. Patikrinkite interneto ryšį ir bandykite dar kartą.';
      renderSetup(esc(msg));
    }
  }

  function init() {
    const params = new URLSearchParams(location.search);
    const fromUrl = sheetIdFrom(params.get('s') || params.get('sheet') || '');
    if (fromUrl) {
      store.set(KEY.sheet, fromUrl);
      history.replaceState(null, '', location.pathname + (location.hash || '#/'));
    }
    const id = getSheetId();
    const cache = store.get(KEY.cache, null);
    if (id && cache && cache.id === id && cache.raw) {
      try { state.data = buildModel(cache.raw); } catch { state.data = null; }
    }
    window.addEventListener('hashchange', route);
    route();
    if (id) refresh(false);
  }

  // Exposed for tests only.
  window.__receptai = { buildModel, shoppingList, fmtAmount, fmtNum, mergeOrder, sheetIdFrom, enabledParts };
  init();
})();
