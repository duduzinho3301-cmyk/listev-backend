// backend/routes/user.js
// Rotas de perfil do usuário (dados, edição, senha, avatar)

const express = require('express');
const bcrypt = require('bcryptjs');
const { auth, sanitizeUser } = require('./auth');

const router = express.Router();

// --- GET /me (dados do usuário logado)
router.get('/me', auth, async (req, res) => {
  try {
    const db = await req.app.locals.readDB();
    const user = db.users.find(u => u.id === req.user.id);
    if (!user) return res.status(404).json({ ok:false, message: 'Usuário não encontrado.' });
    res.json({ ok:true, user: sanitizeUser(user) });
  } catch (err) {
    console.error('GET /me error', err);
    res.status(500).json({ ok:false, message: 'Erro no servidor.' });
  }
});

// --- PUT /me (editar perfil do usuário logado)
router.put('/me', auth, async (req, res) => {
  const { displayName, avatarUrl, currentPassword, newPassword } = req.body || {};
  const readDB = req.app.locals.readDB;
  const writeDB = req.app.locals.writeDB;

  try {
    const db = await readDB();
    const user = db.users.find(u => u.id === req.user.id);
    if (!user) return res.status(404).json({ ok:false, message: 'Usuário não encontrado.' });

    // Atualizar nome de exibição
    if (typeof displayName === 'string') {
      user.displayName = displayName.slice(0, 60).trim();
    }

    // Atualizar avatar (validar URL)
    if (typeof avatarUrl === 'string' && avatarUrl.trim()) {
      try {
        const u = new URL(avatarUrl.trim());
        if (['http:', 'https:'].includes(u.protocol)) {
          user.avatarUrl = avatarUrl.trim();
        }
      } catch {
        return res.status(400).json({ ok:false, message: 'URL de avatar inválida.' });
      }
    }

    // Alterar senha
    if (newPassword) {
      if (!currentPassword) return res.status(400).json({ ok:false, message: 'Informe a senha atual.' });

      const ok = await bcrypt.compare(currentPassword, user.passwordHash || '');
      if (!ok) return res.status(401).json({ ok:false, message: 'Senha atual incorreta.' });

      if (String(newPassword).length < 6) {
        return res.status(400).json({ ok:false, message: 'Nova senha deve ter pelo menos 6 caracteres.' });
      }

      user.passwordHash = await bcrypt.hash(String(newPassword), 10);
    }

    await writeDB(db);
    res.json({ ok:true, user: sanitizeUser(user) });
  } catch (err) {
    console.error('PUT /me error', err);
    res.status(500).json({ ok:false, message: 'Erro no servidor.' });
  }
});

// --- GET /user/:id (só o dono pode ver)
router.get('/user/:id', auth, async (req, res) => {
  const { id } = req.params;
  if (req.user.id !== id) return res.status(403).json({ ok:false, message: 'Acesso negado.' });

  try {
    const db = await req.app.locals.readDB();
    const user = db.users.find(u => u.id === id);
    if (!user) return res.status(404).json({ ok:false, message: 'Usuário não encontrado.' });
    res.json({ ok:true, user: sanitizeUser(user) });
  } catch (err) {
    console.error('GET /user/:id error', err);
    res.status(500).json({ ok:false, message: 'Erro no servidor.' });
  }
});

// --- PUT /user/:id (editar dados ou senha, só o dono pode)
router.put('/user/:id', auth, async (req, res) => {
  const { id } = req.params;
  if (req.user.id !== id) return res.status(403).json({ ok:false, message: 'Acesso negado.' });

  const { displayName, avatarUrl, currentPassword, newPassword } = req.body || {};
  const readDB = req.app.locals.readDB;
  const writeDB = req.app.locals.writeDB;

  try {
    const db = await readDB();
    const user = db.users.find(u => u.id === id);
    if (!user) return res.status(404).json({ ok:false, message: 'Usuário não encontrado.' });

    if (typeof displayName === 'string') {
      user.displayName = displayName.slice(0, 60).trim();
    }

    if (typeof avatarUrl === 'string' && avatarUrl.trim()) {
      try {
        const u = new URL(avatarUrl.trim());
        if (['http:', 'https:'].includes(u.protocol)) {
          user.avatarUrl = avatarUrl.trim();
        }
      } catch {
        return res.status(400).json({ ok:false, message: 'URL de avatar inválida.' });
      }
    }

    if (newPassword) {
      if (!currentPassword) return res.status(400).json({ ok:false, message: 'Informe a senha atual.' });

      const ok = await bcrypt.compare(currentPassword, user.passwordHash || '');
      if (!ok) return res.status(401).json({ ok:false, message: 'Senha atual incorreta.' });

      if (String(newPassword).length < 6) {
        return res.status(400).json({ ok:false, message: 'Nova senha deve ter pelo menos 6 caracteres.' });
      }

      user.passwordHash = await bcrypt.hash(String(newPassword), 10);
    }

    await writeDB(db);
    res.json({ ok:true, user: sanitizeUser(user) });
  } catch (err) {
    console.error('PUT /user/:id error', err);
    res.status(500).json({ ok:false, message: 'Erro no servidor.' });
  }
});

module.exports = router;
