// index.js — servidor ListEV (Node + Express)
// Substitua o arquivo original por este se quiser as pequenas melhorias de robustez.

const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs/promises');

const app = express();
const PORT = process.env.PORT || 3000;

// --------- Infra básica ---------
app.use(cors({ origin: true, credentials: false }));
app.use(express.json({ limit: '1mb' }));

// Servir arquivos estáticos do frontend (pasta "public" ao lado deste arquivo)
app.use(express.static(path.join(__dirname, 'public')));

// --------- Banco de dados ---------
const DB_PATH = path.join(__dirname, 'database.json');

async function ensureDB(){
  try {
    await fs.access(DB_PATH);
  } catch {
    const init = { users: [] };
    await fs.writeFile(DB_PATH, JSON.stringify(init, null, 2));
  }
}

async function readDB(){
  await ensureDB();
  const data = await fs.readFile(DB_PATH, 'utf8');
  try { return JSON.parse(data || '{"users":[]}'); }
  catch {
    // fallback seguro: renova DB
    console.error('database.json corrompido, recriando backup simples.');
    const init = { users: [] };
    await fs.writeFile(DB_PATH, JSON.stringify(init, null, 2));
    return init;
  }
}

async function writeDB(db){
  const tmp = DB_PATH + '.tmp';
  await fs.writeFile(tmp, JSON.stringify(db, null, 2));
  await fs.rename(tmp, DB_PATH);
}

// --------- Mutex simples (locks por chave) ---------
class Mutex {
  constructor(){ this._locked = false; this._queue = []; }
  lock(){
    return new Promise(resolve=>{
      if (!this._locked){ this._locked = true; resolve(); }
      else this._queue.push(resolve);
    });
  }
  unlock(){
    if (this._queue.length){ const next = this._queue.shift(); next(); }
    else this._locked = false;
  }
}

const locks = new Map();
function getLock(key){
  if (!locks.has(key)) locks.set(key, new Mutex());
  return locks.get(key);
}

// injeta utilidades para as rotas
app.locals.readDB = readDB;
app.locals.writeDB = writeDB;
app.locals.getLock = getLock;

// --------- Rotas (carregar) ---------
// auth.js exporta { router, auth, sanitizeUser, SECRET }
const { router: authRoutes } = require('./routes/auth');
// gifts/reservations/users exportam router
const giftsRoutes = require('./routes/gifts');
const reservationsRoutes = require('./routes/reservations');
const usersRoutes = require('./routes/user');

app.use('/auth', authRoutes);
app.use('/gifts', giftsRoutes);
app.use('/reservations', reservationsRoutes);
app.use('/users', usersRoutes);

// --------- Healthcheck API ---------
app.get('/api', (req, res) => res.json({ ok: true, name: 'ListEV API' }));

// 404 handler
app.use((req, res, next) => {
  res.status(404).json({ ok: false, message: 'Rota não encontrada.' });
});

// error handler (final)
app.use((err, req, res, next) => {
  console.error('Unhandled server error:', err && (err.stack || err));
  if (res.headersSent) return next(err);
  res.status(500).json({ ok: false, message: 'Erro interno no servidor.' });
});

// cuidando de erros não capturados (útil durante dev)
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Rejection:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
});

// --------- Start server ---------
app.listen(PORT, () => {
  console.log(`ListEV API rodando em http://localhost:${PORT}`);
});

// Export app para testes (opcional)
module.exports = app;
