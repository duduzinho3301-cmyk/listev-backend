// backend/routes/reservations.js
// Reserva de presentes por convidados (sem login)
// POST /reserve-item/:id -> convidados reservam um presente

const express = require('express');
const router = express.Router();

function safeString(v = '', max = 200) {
  return String(v || '').trim().slice(0, max);
}

// POST /reserve-item/:id
router.post('/reserve-item/:id', async (req, res) => {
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

  // trava por item para evitar corrida
  const lock = getLock('item:' + id);
  await lock.lock();

  try {
    const db = await readDB();

    // encontra o item varrendo usuários
    let owner = null, item = null;
    for (const u of db.users) {
      const it = (u.items || []).find(i => i.id === id);
      if (it) { owner = u; item = it; break; }
    }

    if (!item) {
      return res.status(404).json({ ok: false, message: 'Item não encontrado.' });
    }

    if (item.reserved) {
      return res.status(409).json({ ok: false, message: 'Este presente já foi reservado.' });
    }

    // marca reserva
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
    console.error('Erro em /reserve-item/:id', err);
    return res.status(500).json({ ok: false, message: 'Erro ao reservar presente.' });
  } finally {
    lock.unlock();
  }
});

module.exports = router;