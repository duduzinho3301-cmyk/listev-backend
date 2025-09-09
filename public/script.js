// script.js — ListEV (frontend)
// Deve ser incluído no HTML com: <script type="module" src="/script.js"></script>

// --------- Helpers básicos ----------
const qs = (sel, el = document) => (el || document).querySelector(sel);
const qsa = (sel, el = document) => Array.from((el || document).querySelectorAll(sel));

// API_BASE agora é configurável:
// 1) window.LISTEV_API_BASE
// 2) window.__LISTEV_CONFIG__.API_BASE
// 3) fallback: location.origin
const API_BASE = (
  (typeof window !== 'undefined' && window.LISTEV_API_BASE) ||
  (typeof window !== 'undefined' && window.__LISTEV_CONFIG__ && window.__LISTEV_CONFIG__.API_BASE) ||
  location.origin
).replace(/\/$/, ''); // remove barra final se houver

// ---------- Estado global ----------
const state = {
  token: localStorage.getItem('listev_token') || null,
  me: null,
  mode: 'auth', // 'auth' | 'app' | 'public'
  currentUsername: null,
  items: [],
  filter: 'all',         // all | available | reserved
  categoryFilter: 'all', // all | cozinha | quarto | banheiro | sala | pix
  priorityFilter: 'all'  // all | alta | media | baixa
};

// Mobile breakpoint & pref key
const MOBILE_BREAK = 520;
const LISTEV_VIEW_PREF_KEY = 'listev_view_pref';

// ---------- Mapeamentos ----------
const CategoryMap = {
  cozinha: '/assets/cozinha.jpeg',
  quarto: '/assets/quarto.jpeg',
  banheiro: '/assets/banheiro.jpeg',
  sala: '/assets/sala.jpeg',
  pix: '/assets/pix.jpeg'
};
const PriorityColors = {
  alta: '#FFD700',
  media: '#60A5FA',
  baixa: '#e5e7eb'
};

// ---------- Utilidades ----------
function toast(msg) {
  const t = qs('#toast');
  if (!t) return console.log('TOAST:', msg);
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(()=> t.classList.remove('show'), 2200);
}
function sanitize(v = '') {
  const d = document.createElement('div');
  d.textContent = v == null ? '' : String(v);
  return d.innerHTML;
}
function normalizeKey(s = '') {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}
function capitalize(s = '') { return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''; }

function getCategoryImage(category) {
  const k = normalizeKey(category || '');
  return CategoryMap[k] || CategoryMap.sala;
}
function getPriorityRaw(v) {
  if (!v) return 'media';
  const p = normalizeKey(String(v));
  if (p === 'alta') return 'alta';
  if (p === 'baixa') return 'baixa';
  return 'media';
}
function getPriorityColor(priority) {
  return PriorityColors[priority] || PriorityColors.media;
}
function ownerUsername() { return state.me?.username || null; }
function isOwnerView() { return state.mode === 'app' && state.currentUsername && state.me && state.currentUsername === state.me.username; }

// ---------- API helper ----------
// Uso: await api('/path', { method: 'POST', body: {...}, auth: true, timeout: 12000 })
async function api(path, { method='GET', body, auth=false, timeout=12000 } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (auth && state.token) headers['Authorization'] = 'Bearer ' + state.token;

  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeout);

  let res;
  try {
    res = await fetch(API_BASE + path, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal
    });
  } catch (fetchErr) {
    clearTimeout(id);
    if (fetchErr.name === 'AbortError') throw new Error('Tempo de resposta excedido. Tente novamente.');
    throw new Error(fetchErr.message || 'Erro de rede');
  } finally {
    clearTimeout(id);
  }

  if (!res.ok) {
    let err = null;
    try { err = await res.json(); } catch {}
    const msg = err?.message || res.statusText || 'Erro de rede';
    if (res.status === 401) {
      // token inválido -> força logout
      localStorage.removeItem('listev_token');
      state.token = null; state.me = null;
      location.hash = 'login';
    }
    throw new Error(msg);
  }

  // se 204 No Content
  if (res.status === 204) return null;

  try { return await res.json(); } catch { return null; }
}

// ---------- Accessibility helpers: safe hide / inert fallback ----------
const FOCUSABLE_SEL = 'a, button, input, textarea, select, details, [tabindex]:not([tabindex="-1"])';

function firstFocusable(el) {
  if (!el) return null;
  return el.querySelector(FOCUSABLE_SEL);
}

function moveFocusToSafeSpot() {
  const sentinel = document.createElement('div');
  sentinel.tabIndex = -1;
  sentinel.setAttribute('aria-hidden', 'true');
  sentinel.style.position = 'fixed';
  sentinel.style.left = '-9999px';
  sentinel.style.width = '1px';
  sentinel.style.height = '1px';
  document.body.appendChild(sentinel);
  sentinel.focus({ preventScroll: true });
  setTimeout(() => {
    try { document.body.removeChild(sentinel); } catch (e) {}
  }, 200);
}

function setInertish(el, inert) {
  if (!el) return;
  // Native inert support
  if ('inert' in el) {
    el.inert = inert;
    return;
  }
  // fallback: add aria-hidden and remove tab stops
  if (inert) {
    el.setAttribute('aria-hidden', 'true');
    const focusables = el.querySelectorAll(FOCUSABLE_SEL);
    focusables.forEach(node => {
      if (node.hasAttribute('tabindex')) node.dataset.__savedTab = node.getAttribute('tabindex');
      else node.dataset.__savedTab = '';
      node.setAttribute('tabindex', '-1');
      node.setAttribute('data-__inert', 'true');
    });
  } else {
    el.removeAttribute('aria-hidden');
    const focusables = el.querySelectorAll('[data-__inert]');
    focusables.forEach(node => {
      const saved = node.dataset.__savedTab;
      if (saved === '') node.removeAttribute('tabindex');
      else node.setAttribute('tabindex', saved);
      node.removeAttribute('data-__inert');
      delete node.dataset.__savedTab;
    });
  }
}

/**
 * safeHide(el, true) -> hide container accessibly
 * safeHide(el, false) -> show container again
 */
function safeHide(containerEl, hide) {
  if (!containerEl) return;
  // If hiding and focus is inside, move focus to safe spot first
  const active = document.activeElement;
  if (hide && containerEl.contains(active)) {
    const prefer = qs('#profileBtn') || qs('#brand') || qs('body');
    try {
      if (prefer && prefer.focus && !containerEl.contains(prefer)) {
        prefer.focus({ preventScroll: true });
      } else {
        moveFocusToSafeSpot();
      }
    } catch {
      moveFocusToSafeSpot();
    }
  }
  setInertish(containerEl, !!hide);
  if (hide) containerEl.setAttribute('aria-hidden', 'true');
  else containerEl.removeAttribute('aria-hidden');
}

// ---------- Dialog open/close helpers (com animação suave) ----------
function dialogShow(dialog) {
  if (!dialog) return;
  try {
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    dialog.classList.remove('closing');
    dialog.setAttribute('aria-hidden', 'false');

    const f = firstFocusable(dialog) || dialog;
    try { f.focus({ preventScroll: true }); } catch (e) {}
  } catch (e) {
    dialog.style.display = 'block';
    dialog.classList.remove('closing');
    dialog.setAttribute('aria-hidden', 'false');
    const f = firstFocusable(dialog) || dialog;
    try { f.focus({ preventScroll: true }); } catch (e) {}
  }
}
function dialogCloseAnimated(dialog) {
  if (!dialog) return;
  try {
    const active = document.activeElement;
    if (dialog.contains(active)) {
      moveFocusToSafeSpot();
    }
  } catch (e) {}

  dialog.classList.add('closing');
  dialog.setAttribute('aria-hidden', 'true');
  const WAIT = 260;
  window.setTimeout(() => {
    try {
      if (typeof dialog.close === 'function') dialog.close();
      dialog.classList.remove('closing');
      dialog.removeAttribute('open');
    } catch {
      dialog.style.display = 'none';
      dialog.classList.remove('closing');
    }
  }, WAIT);
}

// ---------- Auth (login / signup) ----------
async function doLogin(username, password) {
  const res = await api('/auth/login', { method: 'POST', body: { username, password } });
  if (!res?.token) throw new Error(res?.message || 'Erro no login');
  state.token = res.token;
  localStorage.setItem('listev_token', res.token);
  await fetchMe();
  location.hash = 'app';
}
async function doSignup(username, password) {
  await api('/auth/signup', { method: 'POST', body: { username, password } });
  // auto login
  await doLogin(username, password);
}

// ---------- Fetching user / lists ----------
async function fetchPublicList(username) {
  if (!username) return { items: [], owner: { username: '' } };
  try {
    const res = await api(`/gifts/owner/${encodeURIComponent(username)}`, { auth: !!state.token });
    return res || { items: [], owner: { username } };
  } catch (err) {
    console.error('fetchPublicList err', err);
    return { items: [], owner: { username } };
  }
}

async function fetchMe() {
  if (!state.token) return null;
  try {
    const res = await api('/users/me', { auth: true });
    const user = res?.user || res;
    if (!user) throw new Error('Usuário não encontrado');
    state.me = { ...(state.me || {}), ...user, items: user.items || [] };
    try {
      const itemsResp = await api('/gifts/me/items', { auth: true });
      state.me.items = itemsResp?.items || state.me.items || [];
    } catch (e) {
      state.me.items = state.me.items || [];
    }
    return state.me;
  } catch (err) {
    console.error('fetchMe err', err);
    state.me = null;
    state.items = [];
    localStorage.removeItem('listev_token');
    state.token = null;
    return null;
  }
}

// ---------- CRUD / Reserve API wrappers ----------
async function addItemAPI(payload) {
  return await api('/gifts/add', { method: 'POST', auth: true, body: payload });
}
async function editItemAPI(id, payload) {
  return await api(`/gifts/edit/${id}`, { method: 'PUT', auth: true, body: payload });
}
async function deleteItemAPI(id) {
  return await api(`/gifts/delete/${id}`, { method: 'DELETE', auth: true });
}
async function reserveItemAPI(id, { reserverName, message }) {
  try {
    return await api(`/gifts/reserve/${id}`, { method: 'POST', body: { reserverName, message } });
  } catch (err) {
    try {
      return await api(`/reservations/reserve-item/${id}`, { method: 'POST', body: { reserverName, message } });
    } catch (err2) {
      throw err;
    }
  }
}

// ---------- Render grid (cards) ----------
function detectCategory(item) {
  const c = item?.category || item?.Category || '';
  if (c) {
    const k = normalizeKey(c);
    if (CategoryMap[k]) return capitalize(k);
  }
  const name = (item?.name || '').toLowerCase();
  const note = (item?.note || '').toLowerCase();
  if (name.includes('pix') || note.includes('pix')) return 'Pix';
  if (name.includes('cozinha') || note.includes('cozinha')) return 'Cozinha';
  if (name.includes('quarto') || note.includes('quarto')) return 'Quarto';
  if (name.includes('banheiro') || note.includes('banheiro')) return 'Banheiro';
  if (name.includes('sala') || note.includes('sala')) return 'Sala';
  return 'Sala';
}

function isValidUrl(s) {
  if (!s) return false;
  try {
    const u = new URL(s, location.origin);
    return ['http:', 'https:'].includes(u.protocol);
  } catch { return false; }
}

// ---------- Robust casal image loader (resolve overlay issue) ----------
function loadImageOnce(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    let settled = false;
    img.onload = () => { if (!settled) { settled = true; resolve(src); } };
    img.onerror = () => { if (!settled) { settled = true; resolve(null); } };
    img.src = src;
    setTimeout(() => { if (!settled) { settled = true; resolve(null); } }, 6000);
  });
}

async function setCasalImageElement(el, candidates = []) {
  if (!el) return null;
  if (el.dataset.setByCasal === 'true') return el.src || null;
  const clean = (candidates || []).filter(Boolean);
  for (const c of clean) {
    if (String(c).startsWith('data:')) {
      el.src = c;
      el.dataset.setByCasal = 'true';
      return c;
    }
    if (isValidUrl(c) || c.startsWith('/')) {
      const ok = await loadImageOnce(c);
      if (ok) {
        el.src = ok;
        el.dataset.setByCasal = 'true';
        return ok;
      }
    }
  }
  return null;
}

// ---------- Modal: Visualizar item (único modal) ----------
const viewModal = qs('#viewModal');

function openViewModal(item) {
  if (!viewModal) return;
  const title = qs('#viewModalTitle');
  const img = qs('#viewModalImg');
  const cat = qs('#viewModalCategory');
  const prio = qs('#viewModalPriority');
  const note = qs('#viewModalNote');
  const link = qs('#viewModalLink');

  title && (title.textContent = item.name || '—');
  img && (img.src = getCategoryImage(detectCategory(item)));
  cat && (cat.textContent = `Categoria: ${detectCategory(item)}`);
  const p = getPriorityRaw(item.priority);
  prio && (prio.textContent = `Prioridade: ${capitalize(p)}`);
  note && (note.textContent = item.note || '');
  if (link) {
    if (item.link && isValidUrl(item.link)) {
      link.href = item.link;
      link.classList.remove('hidden');
    } else {
      link.removeAttribute('href');
      link.classList.add('hidden');
    }
  }

  viewModal.dataset.itemId = item.id || '';
  const reserveForm = qs('#viewReserveForm');
  reserveForm && reserveForm.classList.add('hidden');

  dialogShow(viewModal);
}

qs('#closeViewModal')?.addEventListener('click', () => dialogCloseAnimated(viewModal));
if (viewModal) {
  viewModal.addEventListener('click', (e) => {
    const card = viewModal.querySelector('.modal-card');
    if (!card) return;
    const r = card.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) {
      dialogCloseAnimated(viewModal);
    }
  });
}

qs('#viewModalReserveBtn')?.addEventListener('click', () => {
  const form = qs('#viewReserveForm');
  if (!form) return;
  form.classList.remove('hidden');
  const nameField = qs('#viewReserveName');
  if (nameField) nameField.focus();
});

qs('#viewReserveCancel')?.addEventListener('click', () => {
  const form = qs('#viewReserveForm'); if (!form) return;
  form.classList.add('hidden');
});
qs('#viewReserveForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = viewModal?.dataset.itemId;
  if (!id) return toast('Item inválido');
  const name = qs('#viewReserveName')?.value.trim();
  const message = qs('#viewReserveMsg')?.value.trim();
  if (!name) return toast('Seu nome é obrigatório 😊');
  const fb = qs('#reserveFeedback'); fb && fb.classList.add('show');
  try {
    await reserveItemAPI(id, { reserverName: name, message });
    fb && fb.classList.remove('show');
    toast('Presente reservado! ✨');
    dialogCloseAnimated(viewModal);
    if (state.mode === 'public') {
      const data = await fetchPublicList(state.currentUsername);
      state.items = data?.items || [];
      renderGrid(state.items);
    } else {
      await refreshOwnerList();
    }
  } catch (err) {
    fb && fb.classList.remove('show');
    toast(err.message);
  }
});

// ---------- Render grid / cards ----------
function createCardElement(it, ownerView = false) {
  const category = detectCategory(it);
  const imgSrc = getCategoryImage(category);
  const prio = getPriorityRaw(it.priority || it.prio);
  const prioColor = getPriorityColor(prio);

  const card = document.createElement('article');
  card.className = 'card' + (it.reserved ? ' reserved' : '');
  card.dataset.id = it.id || '';
  card.dataset.priority = prio || 'media';

  const stripe = document.createElement('div');
  stripe.className = 'prio';
  stripe.style.background = prioColor;
  card.appendChild(stripe);

  const img = document.createElement('img');
  img.className = 'card-img';
  img.alt = `${category} — ${it.name || 'Item'}`;
  img.src = imgSrc || '';
  img.addEventListener('click', () => openViewModal(it));
  card.appendChild(img);

  const body = document.createElement('div');
  body.className = 'card-body';

  const title = document.createElement('div');
  title.className = 'title';
  title.innerHTML = sanitize(it.name || '—');
  body.appendChild(title);

  if (it.note) {
    const note = document.createElement('div');
    note.className = 'note';
    note.innerHTML = sanitize(it.note);
    body.appendChild(note);
  }

  const actions = document.createElement('div');
  actions.className = 'actions';

  const safeHref = (it.link && isValidUrl(it.link)) ? it.link : null;
  if (safeHref) {
    const a = document.createElement('a');
    a.className = 'btn';
    a.href = safeHref;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = 'Ver produto';
    actions.appendChild(a);
  }

  if (ownerView) {
    const eBtn = document.createElement('button');
    eBtn.type = 'button';
    eBtn.className = 'btn';
    eBtn.textContent = 'Editar';
    eBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      openItemModal('edit', it);
    });
    actions.appendChild(eBtn);

    const dBtn = document.createElement('button');
    dBtn.type = 'button';
    dBtn.className = 'btn';
    dBtn.textContent = 'Remover';
    dBtn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      if (!confirm('Remover este item?')) return;
      try {
        await deleteItemAPI(it.id);
        toast('Item removido');
        await refreshOwnerList();
      } catch (err) {
        toast(err.message);
      }
    });
    actions.appendChild(dBtn);

    if (it.reserved) {
      const b = document.createElement('span');
      b.className = 'badge';
      const reservedBy = it.reservedBy || it.reserverName || it.reserver || '—';
      b.textContent = `Reservado por ${reservedBy}`;
      if (it.reservedMessage) b.title = it.reservedMessage;
      actions.appendChild(b);
    }
  } else {
    if (!it.reserved) {
      const rBtn = document.createElement('button');
      rBtn.type = 'button';
      rBtn.className = 'btn primary';
      rBtn.textContent = 'Reservar';
      rBtn.setAttribute('data-reserve-id', it.id || '');
      rBtn.setAttribute('data-label', it.name || '');

      rBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        ev.preventDefault();

        if (state.mode !== 'public') {
          toast('Reservas só estão disponíveis na página pública.');
          return;
        }

        openViewModal(it);

        const inline = qs('#viewReserveForm');
        if (inline) {
          inline.classList.remove('hidden');
          const nameField = qs('#viewReserveName');
          if (nameField) nameField.focus();
        }
      });

      actions.appendChild(rBtn);
    } else {
      const b = document.createElement('span');
      b.className = 'badge';
      b.textContent = 'Reservado';
      actions.appendChild(b);
    }
  }

  body.appendChild(actions);
  card.appendChild(body);

  return card;
}

function renderGrid(itemsSource = state.items) {
  const targetSelector = state.mode === 'public' ? '#gridPublic' : '#grid';
  const grid = qs(targetSelector);
  if (!grid) return;

  state.items = Array.isArray(itemsSource) ? itemsSource.slice() : (state.items || []);
  let base = state.items.slice();

  if (state.filter === 'available') base = base.filter(i => !i.reserved);
  if (state.filter === 'reserved') base = base.filter(i => i.reserved);

  if (state.categoryFilter !== 'all') {
    base = base.filter(i => normalizeKey(detectCategory(i)) === state.categoryFilter);
  }
  if (state.priorityFilter !== 'all') {
    base = base.filter(i => getPriorityRaw(i.priority || i.prio || i.priority) === state.priorityFilter);
  }

  grid.innerHTML = '';
  const frag = document.createDocumentFragment();

  for (const it of base) {
    const ownerView = isOwnerView();
    const card = createCardElement(it, ownerView);
    frag.appendChild(card);
  }

  grid.appendChild(frag);
}

// ---------- Modal: Adicionar / Editar item (owner) ----------
const itemModal = qs('#itemModal');
function openItemModal(mode = 'add', item = null) {
  if (!isOwnerView()) return;
  const title = qs('#itemModalTitle');
  title && (title.textContent = mode === 'edit' ? 'Editar presente' : 'Adicionar presente');

  qs('#itemName').value = item?.name || '';
  qs('#itemLink').value = item?.link || '';
  qs('#itemNote').value = item?.note || '';
  qs('#itemCategory') && (qs('#itemCategory').value = normalizeKey(item?.category || detectCategory(item)));
  qs('#itemPriority') && (qs('#itemPriority').value = getPriorityRaw(item?.priority || item?.prio));

  const del = qs('#deleteItemBtn');
  if (del) {
    if (mode === 'edit') { del.style.display = 'inline-flex'; del.dataset.id = item?.id || ''; }
    else { del.style.display = 'none'; del.dataset.id = ''; }
  }

  const form = qs('#itemForm');
  if (form) {
    form.dataset.mode = mode;
    form.dataset.id = item?.id || '';
  }

  dialogShow(itemModal);
}
qs('#closeItemModal')?.addEventListener('click', () => dialogCloseAnimated(itemModal));
qs('#cancelItemBtn')?.addEventListener('click', () => dialogCloseAnimated(itemModal));
qs('#deleteItemBtn')?.addEventListener('click', async (e) => {
  const id = e.currentTarget.dataset.id;
  if (!id) return;
  if (!confirm('Remover este item?')) return;
  try {
    await deleteItemAPI(id);
    dialogCloseAnimated(itemModal);
    await refreshOwnerList();
    toast('Removido!');
  } catch (err) { toast(err.message); }
});
qs('#itemForm')?.addEventListener('submit', async (e)=> {
  e.preventDefault();
  const form = e.currentTarget;
  const mode = form.dataset.mode || 'add';
  const id = form.dataset.id || null;
  const name = qs('#itemName').value.trim();
  const link = qs('#itemLink').value.trim();
  const note = qs('#itemNote')?.value.trim();
  const category = qs('#itemCategory') ? qs('#itemCategory').value : normalizeKey(detectCategory({ name, note }));
  const priority = qs('#itemPriority') ? qs('#itemPriority').value : 'media';
  if (!name) return toast('Informe o nome do produto');
  try {
    if (mode === 'edit' && id) {
      await editItemAPI(id, { name, link, note, category, priority });
    } else {
      await addItemAPI({ name, link, note, category, priority });
    }
    dialogCloseAnimated(itemModal);
    await refreshOwnerList();
    toast('Salvo!');
  } catch (err) { toast(err.message); }
});

// ---------- Profile modal ----------
const profileModal = qs('#profileModal');
qs('#editProfileBtn')?.addEventListener('click', () => {
  if (!isOwnerView()) return;
  qs('#profileName').value = state.me?.displayName || '';
  qs('#profileAvatar').value = state.me?.avatarUrl || '';
  qs('#currentPass').value = '';
  qs('#newPass').value = '';
  dialogShow(profileModal);
});
qs('#closeProfileModal')?.addEventListener('click', () => dialogCloseAnimated(profileModal));
qs('#cancelProfileBtn')?.addEventListener('click', () => dialogCloseAnimated(profileModal));
qs('#profileForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!isOwnerView()) return;
  const displayName = qs('#profileName').value.trim();
  const avatarUrl = qs('#profileAvatar').value.trim();
  const currentPassword = qs('#currentPass').value;
  const newPassword = qs('#newPass').value;
  try {
    const res = await api('/users/me', { method: 'PUT', auth: true, body: { displayName, avatarUrl, currentPassword, newPassword } });
    const user = res?.user || res;
    if (user) {
      state.me = { ...(state.me || {}), ...user };
      const av = user.avatarUrl || genAvatar(user.username || state.me.username || '?');
      qs('#avatarImg') && (qs('#avatarImg').src = av);
      qs('#dropdownAvatar') && (qs('#dropdownAvatar').src = av);
      qs('#dropdownName') && (qs('#dropdownName').textContent = user.displayName || user.username);
      qs('#dropdownUser') && (qs('#dropdownUser').textContent = '@' + user.username);
    }
    dialogCloseAnimated(profileModal);
    toast('Perfil atualizado!');
    await refreshOwnerList();
  } catch (err) { toast(err.message); }
});

// ---------- Logout ----------
qs('#logoutBtn')?.addEventListener('click', () => {
  state.token = null; state.me = null;
  localStorage.removeItem('listev_token');
  location.hash = 'login';
});

// ---------- Filters, share, dropdowns, FAB, brand ----------
function setFilter(v) {
  state.filter = v || 'all';
  qsa('.chip').forEach(ch => ch.classList.remove('active'));
  const map = state.mode === 'public'
    ? { all: '#publicFilterAll', available: '#publicFilterAvailable', reserved: '#publicFilterReserved' }
    : { all: '#filterAll', available: '#filterAvailable', reserved: '#filterReserved' };
  const sel = map[state.filter];
  if (sel) qs(sel)?.classList.add('active');
  renderGrid(state.items);
}
function setCategoryFilter(v) { state.categoryFilter = v || 'all'; renderGrid(state.items); }
function setPriorityFilter(v) { state.priorityFilter = v || 'all'; renderGrid(state.items); }

qs('#filterAll')?.addEventListener('click', () => setFilter('all'));
qs('#filterAvailable')?.addEventListener('click', () => setFilter('available'));
qs('#filterReserved')?.addEventListener('click', () => setFilter('reserved'));
qs('#publicFilterAll')?.addEventListener('click', () => { setFilter('all'); location.hash = location.hash; });
qs('#publicFilterAvailable')?.addEventListener('click', () => setFilter('available'));
qs('#publicFilterReserved')?.addEventListener('click', () => setFilter('reserved'));

// dropdown profile
qs('#profileBtn')?.addEventListener('click', (e) => {
  if (!isOwnerView()) return;
  const dd = qs('#profileDropdown');
  if (!dd) return;
  const expanded = dd.classList.toggle('show');
  qs('#profileBtn')?.setAttribute('aria-expanded', expanded ? 'true' : 'false');
});
document.addEventListener('click', (e) => {
  const dd = qs('#profileDropdown'); const btn = qs('#profileBtn');
  if (!dd || !btn) return;
  if (!dd.contains(e.target) && !btn.contains(e.target)) {
    dd.classList.remove('show');
    btn.setAttribute('aria-expanded', 'false');
  }
});

// Share copy
qs('#shareBtn')?.addEventListener('click', async ()=> {
  if (state.mode !== 'app') return;
  const uname = ownerUsername(); if (!uname) return;
  const url = `${location.origin}${location.pathname}#/list/${encodeURIComponent(uname)}`;
  try { await navigator.clipboard.writeText(url); toast('Link copiado! 🔗'); } catch { toast('Link: '+url); }
});
qs('#copyShareBtn')?.addEventListener('click', async ()=> {
  if (state.mode !== 'app') return;
  const uname = ownerUsername(); if (!uname) return;
  const url = `${location.origin}${location.pathname}#/list/${encodeURIComponent(uname)}`;
  try { await navigator.clipboard.writeText(url); toast('Link copiado! 🔗'); } catch { toast('Link: '+url); }
});

// Add item (dono) buttons (normal + FAB)
qs('#addItemBtn')?.addEventListener('click', ()=> {
  if (!isOwnerView()) return;
  openItemModal('add', null);
});
qs('#fabAdd')?.addEventListener('click', ()=> {
  if (!isOwnerView()) return;
  openItemModal('add', null);
});

// ---------- Refresh lists ----------
async function refreshOwnerList() {
  const uname = ownerUsername();
  if (!uname) {
    state.items = [];
    renderGrid(state.items);
    return;
  }
  const data = await fetchPublicList(uname);
  state.items = data?.items || [];
  renderGrid(state.items);
}

// ---------- Views / Routing ----------
function parseHash() {
  const h = location.hash.slice(1);
  const parts = h.split('/').filter(Boolean);
  if (!h || h === 'login') return { route: 'login' };
  if (parts[0] === 'app') return { route: 'app' };
  if (parts[0] === 'list' && parts[1]) return { route: 'public', username: decodeURIComponent(parts[1]) };
  return { route: 'login' };
}

async function showApp() {
  state.mode = 'app';
  state.currentUsername = ownerUsername();

  // hide public view accessibly
  safeHide(qs('#public'), true);
  safeHide(qs('#publicHeader'), true);

  qs('#auth')?.classList.add('hidden');
  qs('#app')?.classList.remove('hidden');

  setOwnerElementsVisible(true);

  // avatar
  const av = state.me?.avatarUrl?.trim() ? state.me.avatarUrl : genAvatar(state.me?.username || '?');

  // ensure header avatars are behind casal (if present)
  ['#avatarImg', '#dropdownAvatar', '#publicHeaderAvatar'].forEach(s => {
    const el = qs(s);
    if (el) el.style.zIndex = '1';
  });

  qs('#avatarImg') && (qs('#avatarImg').src = av);
  qs('#dropdownAvatar') && (qs('#dropdownAvatar').src = av);
  qs('#dropdownName') && (qs('#dropdownName').textContent = state.me?.displayName || state.me?.username || '');
  qs('#dropdownUser') && (qs('#dropdownUser').textContent = state.me?.username ? '@' + state.me.username : '');

  // preencher o header público dentro do app (IDs renomeados no HTML)
  qs('#publicHeaderAvatar') && (qs('#publicHeaderAvatar').src = av);
  qs('#publicHeaderName') && (qs('#publicHeaderName').textContent = state.me?.displayName || state.me?.username || '');
  qs('#publicHeaderUser') && (qs('#publicHeaderUser').textContent = state.me?.username ? '@' + state.me.username : '');

  // Hide casal when in app view
  qs('#casalWrap') && qs('#casalWrap').classList.add('hidden');

  await refreshOwnerList();
  setFilter('all');
}

async function showPublic(username) {
  state.mode = 'public';
  state.currentUsername = username;

  // hide auth and ensure app visible (app contains the public area)
  qs('#auth')?.classList.add('hidden');
  qs('#app')?.classList.remove('hidden');

  // show public view accessibly
  safeHide(qs('#public'), false);
  safeHide(qs('#publicHeader'), false);

  setOwnerElementsVisible(false);

  const data = await fetchPublicList(username);
  state.items = data?.items || [];

  // Prepare avatars - ensure header avatars stay behind casal
  ['#publicAvatar', '#publicHeaderAvatar', '#avatarImg', '#dropdownAvatar'].forEach(s => {
    const el = qs(s);
    if (el) el.style.zIndex = '1';
  });

  const avCandidate = (data?.owner?.avatarUrl || '').trim();
  const coupleImgCandidate = (data?.owner?.coupleImage || '').trim();
  const fallbackSeed = data?.owner?.username || username || '?';

  // set header avatar(s)
  const headerAv = qs('#publicAvatar');
  if (headerAv) {
    headerAv.src = avCandidate || genAvatar(fallbackSeed);
  }
  if (qs('#publicHeaderAvatar')) qs('#publicHeaderAvatar').src = avCandidate || genAvatar(fallbackSeed);

  // Casal: preencher imagem e nome no topo (se existir)
  const casalImgEl = qs('#casalImg');
  const casalNomeEl = qs('#casalNome');
  const casalWrapEl = qs('#casalWrap');
  if (casalNomeEl) {
    casalNomeEl.textContent = data?.owner?.coupleName || data?.owner?.displayName || data?.owner?.username || username || 'Casal';
  }

  if (casalImgEl) {
    casalImgEl.style.zIndex = '9999';
    casalImgEl.style.position = 'relative';

    const got = await setCasalImageElement(casalImgEl, [coupleImgCandidate, avCandidate, '/casal.jpg']);
    if (!got) {
      casalImgEl.src = genAvatar(fallbackSeed);
      casalImgEl.dataset.setByCasal = 'true';
    }
  }

  if (casalWrapEl) casalWrapEl.classList.remove('hidden');

  renderGrid(state.items);
  setFilter('all');

  // ensure initial casal visibility based on scroll
  onScrollToggleCasal();
}

// ---------- CÓPIA (método auxiliar) ----------
function showAuth() {
  state.mode = 'auth';

  // hide public accessibly
  safeHide(qs('#public'), true);
  safeHide(qs('#publicHeader'), true);

  qs('#app')?.classList.add('hidden');
  qs('#auth')?.classList.remove('hidden');
  setOwnerElementsVisible(false);

  // Hide casal in auth
  qs('#casalWrap') && qs('#casalWrap').classList.add('hidden');
}

// show/hide owner controls
function setOwnerElementsVisible(visible) {
  const ownerSelectors = [
    '#filterAll', '#filterAvailable', '#filterReserved',
    '#shareBtn', '#addItemBtn', '#logoutBtn', '#editProfileBtn',
    '#fabAdd'
  ];
  ownerSelectors.forEach(sel => {
    const el = qs(sel);
    if (!el) return;
    if (visible) el.classList.remove('hidden'); else el.classList.add('hidden');
  });
}

// ---------- Small utilities ----------
function genAvatar(seed) {
  const bg = '#5A6C57';
  const fg = '#ffffff';
  const initial = (seed || '?').charAt(0).toUpperCase();
  const svg = encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' width='100' height='100'><rect width='100' height='100' fill='${bg}'/><text x='50' y='58' font-size='52' text-anchor='middle' fill='${fg}' font-family='Montserrat, sans-serif' font-weight='700'>${initial}</text></svg>`
  );
  return `data:image/svg+xml;charset=UTF-8,${svg}`;
}

// ---------- Auth form listeners ----------
qs('#tabLogin')?.addEventListener('click', ()=> {
  qs('#tabLogin')?.classList.add('active'); qs('#tabSignup')?.classList.remove('active');
  qs('#loginForm')?.classList.add('active'); qs('#signupForm')?.classList.remove('active');
});
qs('#tabSignup')?.addEventListener('click', ()=> {
  qs('#tabSignup')?.classList.add('active'); qs('#tabLogin')?.classList.remove('active');
  qs('#signupForm')?.classList.add('active'); qs('#loginForm')?.classList.remove('active');
});

qs('#loginForm')?.addEventListener('submit', async (e)=> {
  e.preventDefault();
  const username = qs('#loginUser')?.value.trim();
  const password = qs('#loginPass')?.value;
  if (qs('#loginError')) qs('#loginError').textContent = '';
  try {
    await doLogin(username, password);
  } catch (err) {
    if (qs('#loginError')) qs('#loginError').textContent = err.message;
    else toast(err.message);
  }
});
qs('#signupForm')?.addEventListener('submit', async (e)=> {
  e.preventDefault();
  const username = qs('#signupUser')?.value.trim();
  const password = qs('#signupPass')?.value;
  const confirm = qs('#signupConfirm')?.value;
  if (qs('#signupError')) qs('#signupError').textContent = '';
  try {
    if (password !== confirm) throw new Error('As senhas não coincidem.');
    await doSignup(username, password);
  } catch (err) {
    if (qs('#signupError')) qs('#signupError').textContent = err.message;
    else toast(err.message);
  }
});

// ---------- Routing ----------
window.addEventListener('hashchange', handleRoute);
async function handleRoute() {
  const { route, username } = parseHash();

  const isMobile = window.innerWidth <= MOBILE_BREAK;
  const uname = ownerUsername();

  if (route === 'public') {
    await showPublic(username);
    ensureMobilePublicView();
    return;
  }

  if (route === 'app') {
    if (isMobile && uname) {
      await showPublic(uname).catch(e => console.warn('showPublic falhou', e));
      ensureMobilePublicView();
      return;
    }

    if (!state.token) {
      location.hash = 'login';
      ensureMobilePublicView();
      return;
    }
    await showApp();
    ensureMobilePublicView();
    return;
  }

  showAuth();
  ensureMobilePublicView();
}

// ---------- CÍRCULO DO CASAL: comportamento ao rolar ----------
const SCROLL_THRESHOLD = 60;
function onScrollToggleCasal() {
  const casalContainer = qs('#casalContainer');
  const publicMain = qs('#public');
  if (!casalContainer || !publicMain) return;
  if (publicMain.classList.contains('hidden')) {
    casalContainer.classList.add('casal-hidden');
    return;
  }
  if (window.scrollY > SCROLL_THRESHOLD) casalContainer.classList.add('casal-hidden');
  else casalContainer.classList.remove('casal-hidden');
}
window.addEventListener('scroll', onScrollToggleCasal, { passive: true });

// ---------- Ensure mobile shows public view (prevent jumping to private on small screens) ----------
function ensureMobilePublicView() {
  try {
    const mobile = window.innerWidth <= MOBILE_BREAK;
    if (!mobile) return;
    if (state.mode === 'app') {
      const uname = ownerUsername();
      if (uname) {
        if (state.mode === 'public' && state.currentUsername === uname) return;
        showPublic(uname).catch((e) => {
          console.warn('ensureMobilePublicView -> showPublic falhou', e);
        });
      }
    }
  } catch (e) {
    console.warn('ensureMobilePublicView error', e);
  }
}

// resize debounce and listener
window.addEventListener('resize', () => {
  if (window._listev_resize_timeout) clearTimeout(window._listev_resize_timeout);
  window._listev_resize_timeout = setTimeout(() => {
    ensureMobilePublicView();
  }, 120);
});

// ---------- Init / Boot ----------
async function init() {
  if (state.token) {
    try { await fetchMe(); } catch (err) { console.error(err); localStorage.removeItem('listev_token'); state.token = null; state.me = null; }
  }

  // inicial route (ajustado para não forçar 'app' em mobile)
  const cur = parseHash();
  const isMobile = window.innerWidth <= MOBILE_BREAK;
  const uname = ownerUsername();

  if (cur.route === 'public') {
    await handleRoute();
  } else if (state.token && cur.route !== 'public') {
    if (!isMobile) {
      location.hash = 'app';
    } else {
      if (uname) {
        await showPublic(uname).catch(e => console.warn('init -> showPublic falhou', e));
      } else {
        await handleRoute();
      }
    }
  } else {
    await handleRoute();
  }

  // defaults de filtros
  setFilter('all');
  setCategoryFilter('all');
  setPriorityFilter('all');

  // ensure casal hidden by default unless public view sets it
  const casalWrap = qs('#casalWrap');
  if (casalWrap && !qs('#public')?.classList.contains('hidden')) {
    casalWrap.classList.remove('hidden');
  } else if (casalWrap) {
    casalWrap.classList.add('hidden');
  }

  // expose small API for external modules to set casal safely
  window.listEV = window.listEV || {};
  window.listEV.setCasal = async function ({ name, img }) {
    const casalNomeEl = qs('#casalNome');
    const casalImgEl = qs('#casalImg');
    if (typeof name === 'string' && casalNomeEl) casalNomeEl.textContent = name;
    if (typeof img === 'string' && casalImgEl) {
      casalImgEl.style.zIndex = '9999';
      casalImgEl.style.position = 'relative';
      const ok = await setCasalImageElement(casalImgEl, [img]);
      if (!ok) {
        casalImgEl.src = genAvatar(name || '?');
        casalImgEl.dataset.setByCasal = 'true';
      }
    }
  };

  // garantir checagem mobile logo na inicialização
  ensureMobilePublicView();
}
init();
