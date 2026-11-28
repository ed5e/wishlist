// ─────────────────────────────────────────────────────────────
//  app.js — everything the site does.
//
//  Sections:
//    1. Setup & helpers
//    2. Accounts (sign up / log in / log out)
//    3. Database (load / save / delete wishlist cards)
//    4. Search page
//    5. Wishlist page
//    6. Pop-ups (card details, add-by-hand, share)
//    7. Start-up
// ─────────────────────────────────────────────────────────────

import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { CONFIG } from './config.js';
import * as tcg from './tcgdex.js';

// ═════════════════════════════════════════════════════════════
//  1. Setup & helpers
// ═════════════════════════════════════════════════════════════

const isConfigured =
  CONFIG.SUPABASE_URL.startsWith('https://') &&
  !CONFIG.SUPABASE_URL.includes('YOUR-PROJECT') &&
  !!CONFIG.SUPABASE_KEY &&
  !CONFIG.SUPABASE_KEY.startsWith('YOUR-');

const sb = isConfigured ? createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY) : null;

// Everything the page currently knows lives here.
const state = {
  user: null,          // the logged-in Supabase user (null = logged out)
  username: null,
  readOnly: false,     // true when viewing someone else's shared list
  owner: null,         // { id, username } of the list being shown
  items: [],           // wishlist rows from the database
  livePrices: new Map(), // item.id → today's price
  view: 'search',
  search: { q: '', mode: 'name', page: 1, results: [], done: true, loading: false, error: '' },
  filter: { tag: null, artist: '', text: '', sort: 'added' },
};

const $ = (sel, root = document) => root.querySelector(sel);
const app = $('#app');

// Makes any text safe to put inside HTML (stops people injecting code
// through their notes or tags, since lists can be viewed publicly).
function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function money(n) {
  return typeof n === 'number' && isFinite(n)
    ? n.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
    : '—';
}

// Only allow normal web links for hand-added images.
function safeUrl(u) {
  try {
    const url = new URL(u);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2600);
}

const CLOUD_SVG =
  '<svg class="logo" viewBox="0 0 64 64" aria-hidden="true"><path d="M20 50h28a12 12 0 0 0 1-24 16 16 0 0 0-30-4A13 13 0 0 0 20 50z"/></svg>';

function imgTag(src, alt, lazy = true) {
  return src
    ? `<img src="${esc(src)}" alt="${esc(alt)}" ${lazy ? 'loading="lazy"' : ''}
         onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'noimg',textContent:'No image'}))">`
    : '<div class="noimg">No image</div>';
}

// ═════════════════════════════════════════════════════════════
//  2. Accounts
// ═════════════════════════════════════════════════════════════

const USERNAME_RULE = /^[a-z0-9_-]{3,20}$/;
const toEmail = (username) => `${username}@${CONFIG.FAKE_EMAIL_DOMAIN}`;

// Turn Supabase's technical errors into friendly ones.
function friendlyError(err) {
  const m = err?.message || String(err);
  if (/invalid login credentials/i.test(m)) return 'Wrong username or password.';
  if (/already registered/i.test(m)) return 'That username is taken — try another!';
  if (/email.*invalid|invalid.*email/i.test(m))
    return 'Supabase didn’t like the hidden email format. Change FAKE_EMAIL_DOMAIN in config.js (see README).';
  if (/password should be/i.test(m)) return 'Password needs to be at least 6 characters.';
  if (/rate limit/i.test(m)) return 'Too many tries — wait a minute and try again.';
  if (/failed to fetch/i.test(m)) return 'Couldn’t reach the server. Check your internet connection.';
  return m;
}

async function signUp(rawName, password) {
  const username = rawName.trim().toLowerCase();
  if (!USERNAME_RULE.test(username))
    throw new Error('Usernames are 3–20 characters: letters, numbers, - or _.');

  const { data: taken, error: lookupErr } = await sb
    .from('profiles').select('id').eq('username', username).maybeSingle();
  if (lookupErr) throw lookupErr;
  if (taken) throw new Error('That username is taken — try another!');

  const { data, error } = await sb.auth.signUp({
    email: toEmail(username),
    password,
    options: { data: { username } }, // the database copies this into "profiles"
  });
  if (error) throw error;
  if (!data.session)
    throw new Error('Account made, but Supabase is waiting for an email confirmation. ' +
      'Turn OFF “Confirm email” in Supabase (README step 3), then log in.');
}

async function logIn(rawName, password) {
  const username = rawName.trim().toLowerCase();
  const { error } = await sb.auth.signInWithPassword({ email: toEmail(username), password });
  if (error) throw error;
}

function renderAuth(mode = 'login') {
  $('#topbar').hidden = true;
  const signup = mode === 'signup';
  app.innerHTML = `
    <section class="auth-wrap">
      <div class="panel auth">
        ${CLOUD_SVG}
        <h1>${esc(CONFIG.SITE_TITLE)}</h1>
        <p class="muted">${esc(CONFIG.TAGLINE)}</p>
        <div class="seg">
          <button data-auth="login" class="${signup ? '' : 'on'}">Log in</button>
          <button data-auth="signup" class="${signup ? 'on' : ''}">Sign up</button>
        </div>
        <form id="auth-form">
          <label>Username
            <input name="username" required maxlength="20" autocomplete="username"
                   autocapitalize="none" spellcheck="false">
          </label>
          <label>Password
            <input name="password" type="password" required minlength="6"
                   autocomplete="${signup ? 'new-password' : 'current-password'}">
          </label>
          ${signup ? '<p class="hint">3–20 characters: letters, numbers, - or _. No email needed.</p>' : ''}
          <p class="form-error" id="auth-error" hidden></p>
          <button class="btn primary wide" type="submit">${signup ? 'Create my wishlist' : 'Log in'}</button>
        </form>
        <p class="hint small">Forgot your password? Ask whoever runs this site to reset it.</p>
      </div>
    </section>`;

  app.querySelectorAll('[data-auth]').forEach((b) =>
    b.addEventListener('click', () => renderAuth(b.dataset.auth)));

  $('#auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const btn = form.querySelector('button[type=submit]');
    const errBox = $('#auth-error');
    errBox.hidden = true;
    btn.disabled = true;
    try {
      const { username, password } = Object.fromEntries(new FormData(form));
      if (signup) await signUp(username, password);
      else await logIn(username, password);
      // Success: onAuthStateChange (bottom of file) takes it from here.
    } catch (err) {
      errBox.textContent = friendlyError(err);
      errBox.hidden = false;
      btn.disabled = false;
    }
  });
}

// Shown if config.js hasn't been filled in yet.
function renderSetupNeeded() {
  $('#topbar').hidden = true;
  app.innerHTML = `
    <section class="auth-wrap">
      <div class="panel auth">
        ${CLOUD_SVG}
        <h1>Almost there!</h1>
        <p class="muted">Paste your Supabase URL and key into <b>config.js</b> to turn on accounts
        (README step 4). Until then you can still try out the card search.</p>
        <button class="btn primary wide" id="preview">Preview card search</button>
      </div>
    </section>`;
  $('#preview').addEventListener('click', () => {
    setupTopbar();
    showView('search');
  });
}

// ═════════════════════════════════════════════════════════════
//  3. Database
// ═════════════════════════════════════════════════════════════

async function loadItems(userId) {
  const { data, error } = await sb
    .from('wishlist_items').select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  state.items = data || [];
  state.livePrices.clear();
  refreshPrices(); // runs in the background
}

async function saveItem(fields, existing) {
  if (existing) {
    const { data, error } = await sb
      .from('wishlist_items').update(fields).eq('id', existing.id).select().single();
    if (error) throw error;
    state.items = state.items.map((i) => (i.id === existing.id ? data : i));
  } else {
    const { data, error } = await sb
      .from('wishlist_items').insert({ ...fields, user_id: state.user.id }).select().single();
    if (error) throw error;
    state.items = [data, ...state.items];
  }
}

async function deleteItem(item) {
  const { error } = await sb.from('wishlist_items').delete().eq('id', item.id);
  if (error) throw error;
  state.items = state.items.filter((i) => i.id !== item.id);
  state.livePrices.delete(item.id);
}

// Fetch today's price for every saved card (a few at a time).
async function refreshPrices() {
  const queue = state.items.filter((i) => i.card_id);
  const worker = async () => {
    while (queue.length) {
      const item = queue.shift();
      try {
        const card = await tcg.getCard(item.card_id);
        const price = tcg.priceFor(card, item.variant);
        if (price == null) continue;
        state.livePrices.set(item.id, price);
        // Keep the saved price fresh (only on your own list).
        if (!state.readOnly && state.user && Math.abs(price - Number(item.last_price ?? -1)) > 0.004) {
          item.last_price = price;
          sb.from('wishlist_items').update({ last_price: price }).eq('id', item.id).then(() => {});
        }
      } catch { /* keep the saved price */ }
    }
  };
  await Promise.all([1, 2, 3, 4, 5].map(worker));
  if (state.view === 'wishlist') renderWishlistGrid();
}

const itemPrice = (item) =>
  state.livePrices.get(item.id) ??
  (item.last_price != null ? Number(item.last_price) : null);

const findSaved = (cardId) => state.items.find((i) => i.card_id === cardId);

// ═════════════════════════════════════════════════════════════
//  Top bar & page switching
// ═════════════════════════════════════════════════════════════

function setupTopbar() {
  $('#topbar').hidden = false;
  $('#site-title').textContent = state.readOnly
    ? `${state.owner.username}’s wishlist`
    : CONFIG.SITE_TITLE;
  $('#tabs').hidden = state.readOnly;

  const acct = $('#account');
  if (state.readOnly) {
    acct.innerHTML = `<a class="btn" href="./">${state.user ? 'Back to my wishlist' : 'Make your own ☁'}</a>`;
  } else if (state.user) {
    acct.innerHTML = `
      <span class="who">☁ ${esc(state.username)}</span>
      <button class="btn" id="share-btn">Share</button>
      <button class="btn ghost" id="logout-btn">Log out</button>`;
    $('#share-btn').addEventListener('click', openShareModal);
    $('#logout-btn').addEventListener('click', () => sb.auth.signOut());
  } else {
    acct.innerHTML = isConfigured ? '' : '<span class="muted small">Preview mode</span>';
  }
  updateCount();
}

function updateCount() {
  $('#wish-count').textContent = state.items.length || '';
}

function showView(view) {
  state.view = view;
  document.querySelectorAll('#tabs button').forEach((b) =>
    b.classList.toggle('on', b.dataset.view === view));
  if (view === 'search') renderSearch();
  else renderWishlist();
}

$('#tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-view]');
  if (b) showView(b.dataset.view);
});

// ═════════════════════════════════════════════════════════════
//  4. Search page
// ═════════════════════════════════════════════════════════════

function renderSearch() {
  const s = state.search;
  app.innerHTML = `
    <section>
      <div class="panel searchbar">
        <form class="search-row" id="search-form">
          <select name="mode" aria-label="Search by">
            <option value="name" ${s.mode === 'name' ? 'selected' : ''}>Card name</option>
            <option value="artist" ${s.mode === 'artist' ? 'selected' : ''}>Artist</option>
          </select>
          <input name="q" value="${esc(s.q)}" placeholder="Search cards… e.g. Maushold" autocomplete="off">
          <button class="btn primary" type="submit">Search</button>
        </form>
        <div class="quick">
          <span class="muted small">Try:</span>
          ${CONFIG.FEATURED_SEARCHES.map((q) =>
            `<button class="chip" data-quick="${esc(q)}">${esc(q)}</button>`).join('')}
        </div>
      </div>
      <div id="results"></div>
      <div class="center" style="margin-top:22px">
        <button class="btn" id="more" hidden>Load more</button>
      </div>
    </section>`;

  $('#search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    runSearch(f.q.trim(), f.mode);
  });
  app.querySelectorAll('[data-quick]').forEach((b) =>
    b.addEventListener('click', () => runSearch(b.dataset.quick, 'name')));
  $('#more').addEventListener('click', () => runSearch(s.q, s.mode, s.page + 1));
  $('#results').addEventListener('click', (e) => {
    const tile = e.target.closest('[data-card-id]');
    if (tile) openCardModal(tile.dataset.cardId);
  });

  renderResults();
}

async function runSearch(q, mode, page = 1) {
  const s = state.search;
  if (!q) return;
  Object.assign(s, { q, mode, page, loading: true, error: '' });
  if (page === 1) s.results = [];
  if ($('#search-form')) $('#search-form').q.value = q;
  renderResults();
  try {
    const list = await tcg.searchCards(q, mode, page);
    s.results = page === 1 ? list : [...s.results, ...list];
    s.done = list.length < tcg.PAGE_SIZE;
  } catch (err) {
    s.error = 'The card database didn’t answer. Try again in a moment.';
  }
  s.loading = false;
  if (state.view === 'search') renderResults();
}

function renderResults() {
  const box = $('#results');
  if (!box) return;
  const s = state.search;
  const more = $('#more');

  if (s.error) {
    box.innerHTML = `<p class="status">${esc(s.error)}</p>`;
  } else if (!s.results.length) {
    box.innerHTML = `<p class="status">${
      s.loading ? 'Searching the clouds…'
      : s.q ? `No cards found for “${esc(s.q)}”.`
      : 'Search for a Pokémon, or an artist you love.'}</p>`;
  } else {
    box.innerHTML = `<div class="grid">${s.results.map((c) => `
      <button class="tile" data-card-id="${esc(c.id)}">
        ${findSaved(c.id) ? '<span class="heart" title="On your wishlist">♥</span>' : ''}
        <div class="tile-img">${imgTag(tcg.cardImage(c.image, 'low'), c.name)}</div>
        <div class="tile-body">
          <div class="tile-name">${esc(c.name)}</div>
          <div class="tile-sub">${esc(c.id)}</div>
        </div>
      </button>`).join('')}</div>`;
  }
  if (more) {
    more.hidden = s.done || !s.results.length;
    more.disabled = s.loading;
    more.textContent = s.loading ? 'Loading…' : 'Load more';
  }
}

// ═════════════════════════════════════════════════════════════
//  5. Wishlist page
// ═════════════════════════════════════════════════════════════

function allTags() {
  return [...new Set(state.items.flatMap((i) => i.tags || []))].sort((a, b) => a.localeCompare(b));
}
function allArtists() {
  return [...new Set(state.items.map((i) => i.artist).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

function filteredItems() {
  const f = state.filter;
  const text = f.text.trim().toLowerCase();
  let list = state.items.filter((i) =>
    (!f.tag || (i.tags || []).includes(f.tag)) &&
    (!f.artist || i.artist === f.artist) &&
    (!text || [i.name, i.set_name, i.artist, i.notes, ...(i.tags || [])]
      .join(' ').toLowerCase().includes(text)));

  const byPrice = (a, b) => (itemPrice(a) ?? -1) - (itemPrice(b) ?? -1);
  if (f.sort === 'price-high') list.sort((a, b) => byPrice(b, a));
  else if (f.sort === 'price-low') list.sort(byPrice);
  else if (f.sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
  // 'added' = newest first, already the database order
  return list;
}

function renderWishlist() {
  const f = state.filter;
  const tags = allTags();
  const artists = allArtists();
  if (f.tag && !tags.includes(f.tag)) f.tag = null;
  if (f.artist && !artists.includes(f.artist)) f.artist = '';

  const title = state.readOnly ? `${esc(state.owner.username)}’s wishlist` : 'My wishlist';
  app.innerHTML = `
    <section>
      <div class="panel wish-head">
        <div class="wish-top">
          <div>
            <h1>${title}</h1>
            <div class="summary" id="summary"></div>
          </div>
          ${!state.readOnly && state.user ? '<button class="btn" id="manual-btn">+ Add a card by hand</button>' : ''}
        </div>
        ${state.items.length ? `
        <div class="wish-filters">
          <input id="f-text" placeholder="Filter by name, set, notes…" value="${esc(f.text)}">
          <select id="f-artist" aria-label="Artist">
            <option value="">All artists</option>
            ${artists.map((a) => `<option ${a === f.artist ? 'selected' : ''}>${esc(a)}</option>`).join('')}
          </select>
          <select id="f-sort" aria-label="Sort">
            <option value="added" ${f.sort === 'added' ? 'selected' : ''}>Newest first</option>
            <option value="price-high" ${f.sort === 'price-high' ? 'selected' : ''}>Price: high → low</option>
            <option value="price-low" ${f.sort === 'price-low' ? 'selected' : ''}>Price: low → high</option>
            <option value="name" ${f.sort === 'name' ? 'selected' : ''}>Name A → Z</option>
          </select>
        </div>
        ${tags.length ? `
        <div class="chips wish-tags" id="f-tags">
          <button class="chip ${f.tag ? '' : 'on'}" data-tag="">All</button>
          ${tags.map((t) => `<button class="chip ${t === f.tag ? 'on' : ''}" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}
        </div>` : ''}` : ''}
      </div>
      <div id="wish-grid"></div>
    </section>`;

  $('#manual-btn')?.addEventListener('click', () => openManualModal());
  $('#f-text')?.addEventListener('input', (e) => { f.text = e.target.value; renderWishlistGrid(); });
  $('#f-artist')?.addEventListener('change', (e) => { f.artist = e.target.value; renderWishlistGrid(); });
  $('#f-sort')?.addEventListener('change', (e) => { f.sort = e.target.value; renderWishlistGrid(); });
  $('#f-tags')?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-tag]');
    if (!chip) return;
    f.tag = chip.dataset.tag || null;
    $('#f-tags').querySelectorAll('.chip').forEach((c) =>
      c.classList.toggle('on', (c.dataset.tag || null) === f.tag));
    renderWishlistGrid();
  });
  $('#wish-grid').addEventListener('click', (e) => {
    if (e.target.closest('[data-go-search]')) {
      showView('search');
      runSearch(CONFIG.FEATURED_SEARCHES[0] || 'Pikachu', 'name');
      return;
    }
    const tile = e.target.closest('[data-item-id]');
    if (tile) openItem(Number(tile.dataset.itemId));
  });

  renderWishlistGrid();
}

function renderWishlistGrid() {
  const grid = $('#wish-grid');
  if (!grid) return;
  const list = filteredItems();
  const total = list.reduce((sum, i) => sum + (itemPrice(i) ?? 0), 0);
  const all = state.items.length;

  $('#summary').innerHTML = all
    ? `${list.length === all ? `${all} card${all === 1 ? '' : 's'}` : `Showing ${list.length} of ${all}`}
       · worth about <b>${money(total)}</b>`
    : '';

  if (!all) {
    grid.innerHTML = `
      <div class="panel empty">
        <h2>${state.readOnly ? 'Nothing here yet' : 'Your sky is empty'}</h2>
        <p class="muted">${state.readOnly
          ? 'Check back soon!'
          : 'Find cards you love and tap “Add to wishlist”.'}</p>
        ${state.readOnly ? '' : '<button class="btn primary" data-go-search>Start searching</button>'}
      </div>`;
    return;
  }
  if (!list.length) {
    grid.innerHTML = '<p class="status">No cards match those filters.</p>';
    return;
  }

  grid.innerHTML = `<div class="grid">${list.map((i) => `
    <button class="tile" data-item-id="${i.id}">
      <div class="tile-img">${imgTag(i.image_url, i.name)}</div>
      <div class="tile-body">
        <div class="tile-name">${esc(i.name)}</div>
        <div class="tile-sub">${esc([i.set_name, i.card_number && `#${i.card_number}`].filter(Boolean).join(' · '))}</div>
        <div class="tile-row">
          <span class="price">${money(itemPrice(i))}</span>
          <span class="variant">${esc(tcg.variantLabel(i.variant))}</span>
        </div>
        ${(i.tags || []).length ? `<div class="chips">${i.tags.map((t) =>
          `<span class="chip static">${esc(t)}</span>`).join('')}</div>` : ''}
      </div>
    </button>`).join('')}</div>`;
}

function openItem(id) {
  const item = state.items.find((i) => i.id === id);
  if (!item) return;
  if (item.card_id) openCardModal(item.card_id, item);
  else openManualModal(item);
}

// ═════════════════════════════════════════════════════════════
//  6. Pop-ups
// ═════════════════════════════════════════════════════════════

const modal = $('#modal');
const modalBody = $('#modal-body');

function openModal(html, narrow = false) {
  modalBody.innerHTML = html;
  modal.querySelector('.modal-panel').classList.toggle('narrow', narrow);
  modal.hidden = false;
  document.body.style.overflow = 'hidden';
}
function closeModal() {
  modal.hidden = true;
  modalBody.innerHTML = '';
  document.body.style.overflow = '';
}
modal.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) closeModal(); });

// ── Tag editor (used in both card pop-ups) ──────────────────
function tagEditorHTML() {
  return `
    <h3>Tags</h3>
    <div class="chips" id="tag-list"></div>
    <div class="tag-entry">
      <input id="tag-input" placeholder="Add a tag, e.g. “Mouse family” or an artist" maxlength="40">
      <button class="btn" type="button" id="tag-add">Add</button>
    </div>
    <div class="chips suggest" id="tag-suggest"></div>`;
}

function bindTagEditor(tags, suggestions = []) {
  const list = $('#tag-list');
  const sugg = $('#tag-suggest');
  const input = $('#tag-input');
  const draw = () => {
    list.innerHTML = tags.length
      ? tags.map((t, n) => `<span class="chip on">${esc(t)}<button class="x" type="button" data-rm="${n}" aria-label="Remove">×</button></span>`).join('')
      : '<span class="muted small">No tags yet.</span>';
    const left = [...new Set(suggestions)].filter((t) => t && !tags.includes(t));
    sugg.innerHTML = left.map((t) => `<button class="chip" type="button" data-sg="${esc(t)}">+ ${esc(t)}</button>`).join('');
  };
  const add = (raw) => {
    raw.split(',').map((t) => t.trim()).filter(Boolean).forEach((t) => {
      if (!tags.includes(t)) tags.push(t);
    });
    input.value = '';
    draw();
  };
  list.addEventListener('click', (e) => {
    const b = e.target.closest('[data-rm]');
    if (b) { tags.splice(Number(b.dataset.rm), 1); draw(); }
  });
  sugg.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sg]');
    if (b) add(b.dataset.sg);
  });
  $('#tag-add').addEventListener('click', () => add(input.value));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(input.value); }
  });
  draw();
  // Anything still typed in the box when saving counts too:
  return () => { if (input.value.trim()) add(input.value); return tags; };
}

function readOnlyTagsAndNotes(item) {
  return `
    ${(item?.tags || []).length ? `<h3>Tags</h3><div class="chips">${item.tags.map((t) =>
      `<span class="chip static">${esc(t)}</span>`).join('')}</div>` : ''}
    ${item?.notes ? `<h3>Notes</h3><div class="notes-view">${esc(item.notes)}</div>` : ''}`;
}

// ── Card details (from the card database) ───────────────────
async function openCardModal(cardId, savedItem = findSaved(cardId)) {
  openModal('<p class="status">Loading card…</p>');
  let card = null;
  try {
    card = await tcg.getCard(cardId);
  } catch {
    if (!savedItem) {
      modalBody.innerHTML = '<p class="status">Couldn’t load this card. Try again in a moment.</p>';
      return;
    }
  }
  if (modal.hidden) return; // closed while loading

  const item = savedItem;
  const variants = tcg.priceVariants(card);
  let chosen = item?.variant || variants[0]?.key || null;
  const canEdit = !state.readOnly && !!state.user;

  const name = card?.name ?? item.name;
  const img = card?.image ? tcg.cardImage(card.image, 'high') : item?.image_url;
  const setName = card?.set?.name ?? item?.set_name;
  const number = card?.localId ?? item?.card_number;
  const official = card?.set?.cardCount?.official;
  const artist = card?.illustrator ?? item?.artist;
  const rarity = card?.rarity ?? item?.rarity;

  modalBody.innerHTML = `
    <div class="detail">
      <div class="detail-img">${imgTag(img, name, false)}</div>
      <div>
        <h2>${esc(name)}</h2>
        <div class="muted">${esc(setName || '')}${number != null ? ` · #${esc(number)}${official ? `/${esc(official)}` : ''}` : ''}</div>
        <dl class="facts">
          ${artist ? `<dt>Artist</dt><dd>${esc(artist)}</dd>` : ''}
          ${rarity ? `<dt>Rarity</dt><dd>${esc(rarity)}</dd>` : ''}
        </dl>

        <h3>TCGplayer market price${variants.length > 1 && canEdit ? ' — pick the version you want' : ''}</h3>
        ${variants.length ? `<div class="variants" id="variants">${variants.map((v) => `
          <button type="button" class="variant-opt ${v.key === chosen ? 'on' : ''}" data-variant="${esc(v.key)}" ${canEdit ? '' : 'disabled'}>
            <b>${money(v.price)}</b><span>${esc(v.label)}</span>
          </button>`).join('')}</div>`
          : `<p class="muted small">No price data for this card yet${item?.last_price != null ? ` (last saved: ${money(Number(item.last_price))})` : ''}.</p>`}

        ${canEdit ? `
          ${tagEditorHTML()}
          <h3>Notes</h3>
          <textarea id="notes" maxlength="2000" placeholder="Anything to remember — condition, where you saw it…">${esc(item?.notes || '')}</textarea>
          <div class="actions">
            <button class="btn primary" id="save">${item ? 'Save changes' : '♥ Add to wishlist'}</button>
            ${item ? '<span class="spacer"></span><button class="btn danger" id="remove">Remove from wishlist</button>' : ''}
          </div>`
        : readOnlyTagsAndNotes(item) + (!state.readOnly && !state.user
            ? '<p class="hint" style="margin-top:18px">Log in to save cards to a wishlist.</p>' : '')}
      </div>
    </div>`;

  if (!canEdit) return;

  $('#variants')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-variant]');
    if (!b) return;
    chosen = b.dataset.variant;
    $('#variants').querySelectorAll('.variant-opt').forEach((o) =>
      o.classList.toggle('on', o.dataset.variant === chosen));
  });

  // Suggest her existing tags, plus the artist's name.
  const getTags = bindTagEditor([...(item?.tags || [])], [...allTags(), artist]);

  $('#save').addEventListener('click', async (e) => {
    e.target.disabled = true;
    const fields = {
      card_id: cardId,
      name,
      set_name: setName ?? null,
      card_number: number != null ? String(number) : null,
      image_url: img ?? null,
      artist: artist ?? null,
      rarity: rarity ?? null,
      variant: chosen,
      last_price: card ? tcg.priceFor(card, chosen) : item?.last_price ?? null,
      tags: getTags(),
      notes: $('#notes').value.trim(),
    };
    try {
      await saveItem(fields, item);
      const saved = findSaved(cardId);
      if (saved && fields.last_price != null) state.livePrices.set(saved.id, fields.last_price);
      closeModal();
      toast(item ? 'Saved ☁' : 'Added to your wishlist ☁');
      afterChange();
    } catch (err) {
      e.target.disabled = false;
      toast('Couldn’t save: ' + friendlyError(err));
    }
  });

  $('#remove')?.addEventListener('click', async () => {
    if (!confirmRemove(name)) return;
    try {
      await deleteItem(item);
      closeModal();
      toast('Removed');
      afterChange();
    } catch (err) {
      toast('Couldn’t remove: ' + friendlyError(err));
    }
  });
}

// A tiny inline "are you sure" instead of a browser pop-up box.
let removeArmed = null;
function confirmRemove(name) {
  const btn = $('#remove');
  if (removeArmed === btn) return true;
  removeArmed = btn;
  btn.textContent = `Tap again to remove ${name}`;
  setTimeout(() => {
    if (removeArmed === btn) { removeArmed = null; btn.textContent = 'Remove from wishlist'; }
  }, 3000);
  return false;
}

// ── Add a card by hand (for promos or anything the API misses) ──
function openManualModal(item = null) {
  const canEdit = !state.readOnly && !!state.user;

  if (!canEdit) {
    openModal(`
      <div class="detail">
        <div class="detail-img">${imgTag(item.image_url, item.name, false)}</div>
        <div>
          <h2>${esc(item.name)}</h2>
          <div class="muted">${esc([item.set_name, item.card_number && `#${item.card_number}`].filter(Boolean).join(' · '))}</div>
          <dl class="facts">
            ${item.artist ? `<dt>Artist</dt><dd>${esc(item.artist)}</dd>` : ''}
            ${item.last_price != null ? `<dt>Price</dt><dd>${money(Number(item.last_price))}</dd>` : ''}
          </dl>
          ${readOnlyTagsAndNotes(item)}
        </div>
      </div>`);
    return;
  }

  openModal(`
    <h2 style="margin-top:0;color:var(--blue-dark)">${item ? 'Edit card' : 'Add a card by hand'}</h2>
    <p class="muted small">For promos or anything the search can’t find. Paste a link to an image of the card (right-click an image online → “Copy image address”).</p>
    <form id="manual-form">
      <label>Card name *<input name="name" required maxlength="120" value="${esc(item?.name || '')}"></label>
      <label>Image link<input name="image_url" type="url" placeholder="https://…" value="${esc(item?.image_url || '')}"></label>
      <div style="display:grid;grid-template-columns:2fr 1fr;gap:10px">
        <label>Set<input name="set_name" maxlength="120" value="${esc(item?.set_name || '')}"></label>
        <label>Card #<input name="card_number" maxlength="20" value="${esc(item?.card_number || '')}"></label>
      </div>
      <div style="display:grid;grid-template-columns:2fr 1fr;gap:10px">
        <label>Artist<input name="artist" maxlength="120" value="${esc(item?.artist || '')}"></label>
        <label>Price (USD)<input name="last_price" type="number" min="0" step="0.01" value="${item?.last_price ?? ''}"></label>
      </div>
      ${tagEditorHTML()}
      <h3>Notes</h3>
      <textarea name="notes" maxlength="2000">${esc(item?.notes || '')}</textarea>
      <div class="actions">
        <button class="btn primary" type="submit">${item ? 'Save changes' : '♥ Add to wishlist'}</button>
        ${item ? '<span class="spacer"></span><button class="btn danger" type="button" id="remove">Remove from wishlist</button>' : ''}
      </div>
    </form>`, true);

  const getTags = bindTagEditor([...(item?.tags || [])], allTags());

  $('#manual-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    const btn = e.currentTarget.querySelector('[type=submit]');
    if (f.image_url && !safeUrl(f.image_url)) { toast('That image link doesn’t look right.'); return; }
    btn.disabled = true;
    const fields = {
      card_id: null,
      name: f.name.trim(),
      image_url: f.image_url ? safeUrl(f.image_url) : null,
      set_name: f.set_name.trim() || null,
      card_number: f.card_number.trim() || null,
      artist: f.artist.trim() || null,
      rarity: null,
      variant: null,
      last_price: f.last_price === '' ? null : Number(f.last_price),
      tags: getTags(),
      notes: f.notes.trim(),
    };
    try {
      await saveItem(fields, item);
      closeModal();
      toast(item ? 'Saved ☁' : 'Added to your wishlist ☁');
      afterChange();
    } catch (err) {
      btn.disabled = false;
      toast('Couldn’t save: ' + friendlyError(err));
    }
  });

  $('#remove')?.addEventListener('click', async () => {
    if (!confirmRemove(item.name)) return;
    try {
      await deleteItem(item);
      closeModal();
      toast('Removed');
      afterChange();
    } catch (err) {
      toast('Couldn’t remove: ' + friendlyError(err));
    }
  });
}

// ── Share link ──────────────────────────────────────────────
function openShareModal() {
  const link = `${location.origin}${location.pathname}?u=${encodeURIComponent(state.username)}`;
  openModal(`
    <h2 style="margin-top:0;color:var(--blue-dark)">Share your wishlist</h2>
    <p class="muted">Anyone with this link can <b>see</b> your list (they can’t change it).</p>
    <div class="share-row">
      <input id="share-link" readonly value="${esc(link)}">
      <button class="btn primary" id="copy">Copy</button>
    </div>`, true);
  $('#share-link').addEventListener('focus', (e) => e.target.select());
  $('#copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast('Link copied ☁');
    } catch {
      $('#share-link').select();
      toast('Press Ctrl+C (or ⌘C) to copy');
    }
  });
}

// Redraw whatever page is showing after the list changes.
function afterChange() {
  updateCount();
  if (state.view === 'wishlist') renderWishlist();
  else renderResults();
}

// ═════════════════════════════════════════════════════════════
//  7. Start-up
// ═════════════════════════════════════════════════════════════

document.title = CONFIG.SITE_TITLE;

async function enterApp(user) {
  state.user = user;
  state.username = user.user_metadata?.username;
  if (!state.username) {
    const { data } = await sb.from('profiles').select('username').eq('id', user.id).maybeSingle();
    state.username = data?.username || 'friend';
  }
  setupTopbar();
  app.innerHTML = '<p class="loading">Gathering your cards…</p>';
  try {
    await loadItems(user.id);
  } catch (err) {
    app.innerHTML = `<p class="status">Couldn’t load your wishlist: ${esc(friendlyError(err))}</p>`;
    return;
  }
  updateCount();
  showView(state.items.length ? 'wishlist' : 'search');
}

async function openShared(username) {
  state.readOnly = true;
  const { data: profile, error } = await sb
    .from('profiles').select('id, username').eq('username', username.toLowerCase()).maybeSingle();
  if (error || !profile) {
    $('#topbar').hidden = true;
    app.innerHTML = `
      <section class="auth-wrap"><div class="panel auth">
        ${CLOUD_SVG}
        <h1>Hmm, no wishlist here</h1>
        <p class="muted">There’s no list for “${esc(username)}”. Double-check the link?</p>
        <a class="btn primary wide" href="./">Go to the homepage</a>
      </div></section>`;
    return;
  }
  state.owner = profile;
  const { data: { session } } = await sb.auth.getSession();
  state.user = session?.user ?? null;
  setupTopbar();
  try {
    await loadItems(profile.id);
  } catch (err) {
    app.innerHTML = `<p class="status">Couldn’t load this wishlist: ${esc(friendlyError(err))}</p>`;
    return;
  }
  state.view = 'wishlist';
  renderWishlist();
}

function start() {
  if (!isConfigured) return renderSetupNeeded();

  const shared = new URLSearchParams(location.search).get('u');
  if (shared) return openShared(shared);

  // Fires once on load, then again whenever someone logs in or out.
  sb.auth.onAuthStateChange((event, session) => {
    // setTimeout avoids a known Supabase quirk with calling it from inside here.
    setTimeout(() => {
      const user = session?.user ?? null;
      if (user && state.user?.id !== user.id) enterApp(user);
      else if (!user) {
        state.user = null;
        state.items = [];
        closeModal();
        renderAuth();
      }
    }, 0);
  });
}

start();
