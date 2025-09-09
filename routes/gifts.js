// backend/routes/gifts.js
// Rotas de gifts (lista de presentes)
// Endpoints usados pelo frontend:
//  GET  /gifts/owner/:username      -> { items, owner }
//  GET  /gifts/me/items             -> { items } (auth)
//  POST /gifts/add                  -> create item (auth)
//  PUT  /gifts/edit/:id             -> edit item (auth, owner only)
//  DELETE /gifts/delete/:id         -> delete item (auth, owner only)
//  POST /gifts/reserve/:id          -> reserve item (public, no auth required)

const express = require('express');
const { nanoid } = require('nanoid');
const { auth, sanitizeUser } = require('./auth');

const router = express.Router();

function safeString(v = '', max = 300) {
  return String(v || '').trim().slice(0, max);
}

function findUserByUsername(db, username) {
  if (!username) return null;
  return (db.users || []).find(u => String(u.username).toLowerCase() === String(username).toLowerCase());
}

// GET /owner/:username
// retorna a lista pública do usuário com dados básicos do dono
router.get('/owner/:username', async (req, res) => {
  try {
    const username = req.params.username;
    const db = await req.app.locals.readDB();
    const owner = findUserByUsername(db, username);
    if (!owner) {
      // retornar objeto vazio para frontend lidar sem 500
      return res.json({ items: [], owner: { username } });
    }
    const items = (owner.items || []).map(i => ({ ...i }));
    return res.json({ items, owner: sanitizeUser(owner) });
  } catch (err) {
    console.error('GET /gifts/owner/:username error', err);
    return res.status(500).json({ ok: false, message: 'Erro ao buscar lista pública.' });
  }
});

// GET /me/items (auth required)
router.get('/me/items', auth, async (req, res) => {
  try {
    const db = await req.app.locals.readDB();
    const user = db.users.find(u => u.id === req.user.id);
    if (!user) return res.status(404).json({ ok: false, message: 'Usuário não encontrado.' });
    return res.json({ items: user.items || [] });
  } catch (err) {
    console.error('GET /gifts/me/items error', err);
    return res.status(500).json({ ok: false, message: 'Erro ao buscar itens.' });
  }
});

// POST /add (auth required)
router.post('/add', auth, async (req, res) => {
  const { name = '', link = '', note = '', category = 'sala', priority = 'media' } = req.body || {};
  if (!name || !String(name).trim()) {
    return res.status(400).json({ ok: false, message: 'Nome do produto é obrigatório.' });
  }

  const readDB = req.app.locals.readDB;
  const writeDB = req.app.locals.writeDB;
  const getLock = req.app.locals.getLock;

  if (!readDB || !writeDB || !getLock) {
    return res.status(500).json({ ok: false, message: 'DB não inicializado.' });
  }

  // lock do usuário (opcional) para evitar concorrência de escrita em mesmo usuário
  const lock = getLock('user:' + req.user.id);
  await lock.lock();

  try {
    const db = await readDB();
    const user = db.users.find(u => u.id === req.user.id);
    if (!user) return res.status(404).json({ ok: false, message: 'Usuário não encontrado.' });

    const id = nanoid();
    const item = {
      id,
      name: safeString(name, 140),
      link: link ? String(link).trim() : null,
      note: safeString(note, 300),
      category: safeString(category, 40) || 'sala',
      priority: String(priority || 'media'),
      createdAt: Date.now(),
      reserved: false,
      reservedBy: null,
      reservedMessage: null,
      reservedAt: null
    };

    user.items = user.items || [];
    user.items.push(item);

    await writeDB(db);
    return res.status(201).json({ ok: true, item });
  } catch (err) {
    console.error('POST /gifts/add error', err);
    return res.status(500).json({ ok: false, message: 'Erro ao adicionar item.' });
  } finally {
    lock.unlock();
  }
});

// PUT /edit/:id (auth required, only owner)
router.put('/edit/:id', auth, async (req, res) => {
  const { id } = req.params;
  const { name, link, note, category, priority } = req.body || {};

  const readDB = req.app.locals.readDB;
  const writeDB = req.app.locals.writeDB;
  const getLock = req.app.locals.getLock;

  if (!readDB || !writeDB || !getLock) {
    return res.status(500).json({ ok: false, message: 'DB não inicializado.' });
  }

  const lock = getLock('item:' + id);
  await lock.lock();

  try {
    const db = await readDB();
    const user = db.users.find(u => u.id === req.user.id);
    if (!user) return res.status(404).json({ ok: false, message: 'Usuário não encontrado.' });

    const item = (user.items || []).find(i => i.id === id);
    if (!item) return res.status(404).json({ ok: false, message: 'Item não encontrado.' });

    if (typeof name === 'string' && name.trim()) item.name = safeString(name, 140);
    if (typeof link === 'string') item.link = link.trim() || null;
    if (typeof note === 'string') item.note = safeString(note, 300);
    if (typeof category === 'string') item.category = safeString(category, 40);
    if (typeof priority === 'string') item.priority = String(priority);

    await writeDB(db);
    return res.json({ ok: true, item });
  } catch (err) {
    console.error('PUT /gifts/edit/:id error', err);
    return res.status(500).json({ ok: false, message: 'Erro ao editar item.' });
  } finally {
    lock.unlock();
  }
});

// DELETE /delete/:id (auth required, only owner)
router.delete('/delete/:id', auth, async (req, res) => {
  const { id } = req.params;

  const readDB = req.app.locals.readDB;
  const writeDB = req.app.locals.writeDB;
  const getLock = req.app.locals.getLock;

  if (!readDB || !writeDB || !getLock) {
    return res.status(500).json({ ok: false, message: 'DB não inicializado.' });
  }

  const lock = getLock('item:' + id);
  await lock.lock();

  try {
    const db = await readDB();
    const user = db.users.find(u => u.id === req.user.id);
    if (!user) return res.status(404).json({ ok: false, message: 'Usuário não encontrado.' });

    const idx = (user.items || []).findIndex(i => i.id === id);
    if (idx === -1) return res.status(404).json({ ok: false, message: 'Item não encontrado.' });

    user.items.splice(idx, 1);

    await writeDB(db);
    return res.json({ ok: true, message: 'Item removido.' });
  } catch (err) {
    console.error('DELETE /gifts/delete/:id error', err);
    return res.status(500).json({ ok: false, message: 'Erro ao remover item.' });
  } finally {
    lock.unlock();
  }
});

// POST /reserve/:id (public)
// reserva item sem login (convidado) — usa lock por item
router.post('/reserve/:id', async (req, res) => {
  const { id } = req.params;
  const { reserverName, message } = req.body || {};

  if (!reserverName || !String(reserverName).trim()) {
    return res.status(400).json({ ok: false, message: 'Seu nome é obrigatório para reservar.' });
  }

  const readDB = req.app.locals.readDB;
  const writeDB = req.app.locals.writeDB;
  const getLock = req.app.locals.getLock;

  if (!readDB || !writeDB || !getLock) {
    return res.status(500).json({ ok: false, message: 'DB não inicializado.' });
  }

  const lock = getLock('item:' + id);
  await lock.lock();

  try {
    const db = await readDB();

    // encontra o item varrendo usuários
    let owner = null, item = null;
    for (const u of db.users || []) {
      const it = (u.items || []).find(i => i.id === id);
      if (it) { owner = u; item = it; break; }
    }

    if (!item) {
      return res.status(404).json({ ok: false, message: 'Item não encontrado.' });
    }

    if (item.reserved) {
      return res.status(409).json({ ok: false, message: 'Este presente já foi reservado.' });
    }

    // marcar reserva
    item.reserved = true;
    item.reservedBy = safeString(reserverName, 80);
    item.reservedMessage = safeString(message || '', 300);
    item.reservedAt = Date.now();

    await writeDB(db);

    return res.status(201).json({
      ok: true,
      message: 'Presente reservado com sucesso!',
      itemId: id,
      reservedAt: item.reservedAt
    });
  } catch (err) {
    console.error('POST /gifts/reserve/:id error', err);
    return res.status(500).json({ ok: false, message: 'Erro ao reservar presente.' });
  } finally {
    lock.unlock();
  }
});

module.exports = router;
