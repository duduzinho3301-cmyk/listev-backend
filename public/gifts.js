// gifts.js — ListEV (cliente, pronto para colar em public/)
// Usa módulos (incluir no HTML: <script type="module" src="/gifts.js"></script>)

// --------- Helpers básicos ----------
const qs = (sel, el = document) => (el || document).querySelector(sel);
const qsa = (sel, el = document) => Array.from((el || document).querySelectorAll(sel));
const API_BASE = location.origin;
// ajuste se seu backend estiver em outro lugar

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

// ---------- Mapeamentos ----------
const CategoryMap = {
  cozinha: 'cozinha.jpeg',
  quarto: 'quarto.jpeg',
  banheiro: 'banheiro.jpeg',
  sala: 'sala.jpeg',
  pix: 'pix.jpeg'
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
  // tratar 'média' e 'media'
  return 'media';
}
function getPriorityColor(priority) {
  return PriorityColors[priority] || PriorityColors.media;
}
function ownerUsername() { return state.me?.username || null; }
function isOwnerView() { return state.mode === 'app' && state.currentUsername && state.me && state.currentUsername === state.me.username; }

// ---------- API helper ----------
async function api(path, { method='GET', body, auth=false } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (auth && state.token) headers['Authorization'] = 'Bearer ' + state.token;
  const res = await fetch(API_BASE + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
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
  // tentar parsear json; alguns endpoints podem retornar vazio
  try { return await res.json(); } catch { return null; }
}

// ---------- Dialog open/close helpers (com animação suave) ----------
function dialogShow(dialog) {
  if (!dialog) return;
  try {
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    dialog.classList.remove('closing');
    dialog.setAttribute('aria-hidden', 'false');
  } catch (e) {
    // fallback
    dialog.style.display = 'block';
    dialog.classList.remove('closing');
    dialog.setAttribute('aria-hidden', 'false');
  }
}
function dialogCloseAnimated(dialog) {
  if (!dialog) return;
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
    // prefer the primary endpoint
    return await api(`/gifts/reserve/${id}`, { method: 'POST', body: { reserverName, message } });
  } catch (err) {
    // fallback optional (compatibilidade com rotas antigas)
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

function createCardElement(it, ownerView = false) {
  const category = detectCategory(it);
  const imgSrc = getCategoryImage(category);
  const prio = getPriorityRaw(it.priority || it.prio);
  const prioColor = getPriorityColor(prio);

  const card = document.createElement('article');
  card.className = 'card' + (it.reserved ? ' reserved' : '');
  card.dataset.id = it.id || '';
  card.dataset.priority = prio || 'media';

  // priority stripe
  const stripe = document.createElement('div');
  stripe.className = 'prio';
  stripe.style.background = prioColor;
  card.appendChild(stripe);

  // image
  const img = document.createElement('img');
  img.className = 'card-img';
  img.alt = `${category} — ${it.name || 'Item'}`;
  img.src = imgSrc || '';
  img.addEventListener('click', () => openViewModal(it));
  card.appendChild(img);

  // body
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

  // meta / actions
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
    // Edit button
    const eBtn = document.createElement('button');
    eBtn.type = 'button';
    eBtn.className = 'btn';
    eBtn.textContent = 'Editar';
    eBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      openItemModal('edit', it);
    });
    actions.appendChild(eBtn);

    // Delete button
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
    // public / guest view
    if (state.mode === 'public') {
      if (!it.reserved) {
        const rBtn = document.createElement('button');
        rBtn.type = 'button';
        rBtn.className = 'btn primary';
        rBtn.textContent = 'Reservar';
        rBtn.setAttribute('data-reserve-id', it.id || '');
        rBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          openReserveModal(it);
        });
        actions.appendChild(rBtn);
      } else {
        const b = document.createElement('span');
        b.className = 'badge';
        b.textContent = 'Reservado';
        actions.appendChild(b);
      }
    }
  }

  body.appendChild(actions);
  card.appendChild(body);

  return card;
}

function renderGrid(itemsSource = state.items) {
  // choose target depending on mode
  const targetSelector = state.mode === 'public' ? '#gridPublic' : '#grid';
  const grid = qs(targetSelector);
  if (!grid) return;

  // copy items
  state.items = Array.isArray(itemsSource) ? itemsSource.slice() : (state.items || []);
  let base = state.items.slice();

  // Apply filters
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
    const card = createCardElement(it, isOwnerView());
    frag.appendChild(card);
  }

  grid.appendChild(frag);
}

// ---------- Modal: Visualizar item (único modal) ----------
const viewModal = qs('#viewModal');
function openViewModal(item) {
  if (!viewModal) return;
  // preencher campos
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

  // guardar item id no modal para reservar ou editar
  viewModal.dataset.itemId = item.id || '';

  // esconder form interno de reserva
  const reserveForm = qs('#viewReserveForm');
  reserveForm && reserveForm.classList.add('hidden');

  dialogShow(viewModal);
}

// fechar view modal
qs('#closeViewModal')?.addEventListener('click', () => dialogCloseAnimated(viewModal));
// fechar clicando fora do card (backdrop)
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

// reservar inline (no mesmo modal)
qs('#viewModalReserveBtn')?.addEventListener('click', () => {
  const form = qs('#viewReserveForm');
  if (!form) return;
  form.classList.toggle('hidden');
  // focar no campo
  const nameField = qs('#viewReserveName');
  if (nameField && !form.classList.contains('hidden')) nameField.focus();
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
    // atualizar view pública/privada conforme contexto
    if (state.mode === 'public') {
      const data = await fetchPublicList(state.currentUsername);
      state.items = data?.items || [];
      renderGrid(state.items);
    } else if (isOwnerView()) {
      await refreshOwnerList();
    } else {
      await refreshOwnerList();
    }
    dialogCloseAnimated(viewModal);
  } catch (err) {
    fb && fb.classList.remove('show');
    toast(err.message);
  }
});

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
  const note = qs('#itemNote').value.trim();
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

// ---------- Modal: Reserve fallback ----------
const reserveModal = qs('#reserveModal');
qs('#closeReserveModal')?.addEventListener('click', () => dialogCloseAnimated(reserveModal));
qs('#cancelReserveBtn')?.addEventListener('click', () => dialogCloseAnimated(reserveModal));
qs('#reserveForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = qs('#reserveName')?.value.trim();
  const message = qs('#reserveMsg')?.value.trim();
  const id = reserveModal?.dataset.id || reserveModal?.dataset.itemId;
  if (!name) return toast('Seu nome é obrigatório 😊');
  if (!id) return toast('Item inválido');
  const fb = qs('#reserveFeedback'); fb && fb.classList.add('show');
  try {
    await reserveItemAPI(id, { reserverName: name, message });
    fb && fb.classList.remove('show');
    toast('Presente reservado! ✨');
    dialogCloseAnimated(reserveModal);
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

// brand click
qs('#brandBtn')?.addEventListener('click', ()=> {
  if (state.token) location.hash = 'app';
  else location.hash = 'login';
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
  qs('#auth')?.classList.add('hidden');
  qs('#public')?.classList.add('hidden');
  qs('#app')?.classList.remove('hidden');
  qs('#publicHeader')?.classList.add('hidden');

  setOwnerElementsVisible(true);

  // avatar
  const av = (state.me?.avatarUrl) || genAvatar(state.me?.username || '?');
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
  qs('#auth')?.classList.add('hidden');
  qs('#app')?.classList.remove('hidden');
  qs('#public')?.classList.remove('hidden');
  qs('#publicHeader')?.classList.remove('hidden');

  setOwnerElementsVisible(false);

  const data = await fetchPublicList(username);
  state.items = data?.items || [];
  // preencher header público (view pública) — usa #publicDisplay no HTML
  qs('#publicDisplay') && (qs('#publicDisplay').textContent = (data?.owner?.displayName || data?.owner?.username || username || ''));
  qs('#publicUser') && (qs('#publicUser').textContent = '@' + (data?.owner?.username || username || ''));
  const av = (data?.owner?.avatarUrl) || genAvatar(data?.owner?.username || username || '?');
  qs('#publicAvatar') && (qs('#publicAvatar').src = av);

  // Casal: preencher imagem e nome no topo (se existir)
  const casalImgEl = qs('#casalImg');
  const casalNomeEl = qs('#casalNome');
  const casalWrapEl = qs('#casalWrap');
  if (casalNomeEl) {
    casalNomeEl.textContent = data?.owner?.coupleName || data?.owner?.displayName || data?.owner?.username || username || 'Casal';
  }
  if (casalImgEl) {
    casalImgEl.src = data?.owner?.coupleImage || data?.owner?.avatarUrl || genAvatar(data?.owner?.username || username || '?');
  }
  if (casalWrapEl) casalWrapEl.classList.remove('hidden');

  renderGrid(state.items);
  setFilter('all');

  // ensure initial casal visibility based on scroll
  onScrollToggleCasal();
}

function showAuth() {
  state.mode = 'auth';
  qs('#app')?.classList.add('hidden');
  qs('#public')?.classList.add('hidden');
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
    '#fabAdd' // garantir que FAB também suma em modo público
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
  if (route === 'public') {
    await showPublic(username);
    return;
  }
  if (route === 'app') {
    if (!state.token) { location.hash = 'login'; return; }
    await showApp(); return;
  }
  showAuth();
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

// ---------- Init / Boot ----------
async function init() {
  if (state.token) {
    try { await fetchMe(); } catch (err) { console.error(err); localStorage.removeItem('listev_token'); state.token = null; state.me = null; }
  }
  // inicial route
  const cur = parseHash();
  if (cur.route === 'public') {
    await handleRoute();
  } else if (state.token && cur.route !== 'public') {
    location.hash = 'app';
  } else {
    handleRoute();
  }
  // defaults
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
}
init();
