const db = require('../config/database');
const { hashPassword, verifyPassword, stripPasswordField } = require('../utils/passwordUtil');

/**
 * TECHNICIANS
 */
function getAllTechnicians() {
  return db.prepare('SELECT id, username, name, phone, area, is_active, created_at FROM technicians ORDER BY created_at DESC').all();
}

function createTechnician(data) {
  const stmt = db.prepare('INSERT INTO technicians (username, password, name, phone, area) VALUES (?, ?, ?, ?, ?)');
  return stmt.run(data.username, hashPassword(data.password), data.name, data.phone || '', data.area || '');
}

function parseBoolInt(val, defaultVal = 0) {
  if (val === undefined || val === null || val === '') return defaultVal;
  if (val === true || val === 1 || val === '1' || val === 'true' || val === 'on' || val === 'yes') return 1;
  if (val === false || val === 0 || val === '0' || val === 'false' || val === 'off' || val === 'no') return 0;
  return Boolean(val) ? 1 : 0;
}

function updateTechnician(id, data) {
  const newPass = String(data.password || '').trim();
  if (newPass) {
    const stmt = db.prepare('UPDATE technicians SET username = ?, password = ?, name = ?, phone = ?, area = ?, is_active = ? WHERE id = ?');
    return stmt.run(data.username, hashPassword(newPass), data.name, data.phone || '', data.area || '', parseBoolInt(data.is_active, 1), id);
  }
  const stmt = db.prepare('UPDATE technicians SET username = ?, name = ?, phone = ?, area = ?, is_active = ? WHERE id = ?');
  return stmt.run(data.username, data.name, data.phone || '', data.area || '', parseBoolInt(data.is_active, 1), id);
}

function deleteTechnician(id) {
  return db.prepare('DELETE FROM technicians WHERE id = ?').run(id);
}

/**
 * CASHIERS
 */
function getAllCashiers() {
  return db.prepare('SELECT id, username, name, phone, is_active, created_at FROM cashiers ORDER BY created_at DESC').all();
}

function createCashier(data) {
  const stmt = db.prepare('INSERT INTO cashiers (username, password, name, phone) VALUES (?, ?, ?, ?)');
  return stmt.run(data.username, hashPassword(data.password), data.name, data.phone || '');
}

function updateCashier(id, data) {
  const newPass = String(data.password || '').trim();
  if (newPass) {
    const stmt = db.prepare('UPDATE cashiers SET username = ?, password = ?, name = ?, phone = ?, is_active = ? WHERE id = ?');
    return stmt.run(data.username, hashPassword(newPass), data.name, data.phone || '', parseBoolInt(data.is_active, 1), id);
  }
  const stmt = db.prepare('UPDATE cashiers SET username = ?, name = ?, phone = ?, is_active = ? WHERE id = ?');
  return stmt.run(data.username, data.name, data.phone || '', parseBoolInt(data.is_active, 1), id);
}

function deleteCashier(id) {
  return db.prepare('DELETE FROM cashiers WHERE id = ?').run(id);
}

function authenticateCashier(username, password) {
  const cashier = db.prepare('SELECT * FROM cashiers WHERE username = ? AND is_active = 1').get(String(username || '').trim());
  if (!cashier) return null;
  const check = verifyPassword(password, cashier.password);
  if (!check.valid) return null;
  if (check.needsRehash) {
    try {
      db.prepare('UPDATE cashiers SET password = ? WHERE id = ?').run(hashPassword(password), cashier.id);
    } catch (_) {}
  }
  return stripPasswordField(cashier);
}

function getAllCollectors() {
  return db.prepare('SELECT id, username, name, phone, area, is_active, auto_approve, created_at FROM collectors ORDER BY created_at DESC').all();
}

function createCollector(data) {
  return db
    .prepare(
      'INSERT INTO collectors (username, password, name, phone, area, is_active, auto_approve) VALUES (?, ?, ?, ?, ?, 1, ?)'
    )
    .run(
      String(data.username || '').trim(),
      hashPassword(String(data.password || '')),
      String(data.name || '').trim(),
      String(data.phone || '').trim(),
      String(data.area || '').trim(),
      parseBoolInt(data.auto_approve, 0)
    );
}

function updateCollector(id, data) {
  const newPass = String(data.password || '').trim();
  if (newPass) {
    const stmt = db.prepare('UPDATE collectors SET username = ?, password = ?, name = ?, phone = ?, area = ?, is_active = ?, auto_approve = ? WHERE id = ?');
    return stmt.run(
      String(data.username || '').trim(),
      hashPassword(newPass),
      String(data.name || '').trim(),
      String(data.phone || '').trim(),
      String(data.area || '').trim(),
      parseBoolInt(data.is_active, 1),
      parseBoolInt(data.auto_approve, 0),
      id
    );
  }
  const stmt = db.prepare('UPDATE collectors SET username = ?, name = ?, phone = ?, area = ?, is_active = ?, auto_approve = ? WHERE id = ?');
  return stmt.run(
    String(data.username || '').trim(),
    String(data.name || '').trim(),
    String(data.phone || '').trim(),
    String(data.area || '').trim(),
    parseBoolInt(data.is_active, 1),
    parseBoolInt(data.auto_approve, 0),
    id
  );
}

function deleteCollector(id) {
  return db.prepare('DELETE FROM collectors WHERE id = ?').run(id);
}

function authenticateCollector(username, password) {
  const collector = db.prepare('SELECT * FROM collectors WHERE username = ? AND is_active = 1').get(String(username || '').trim());
  if (!collector) return null;
  const check = verifyPassword(password, collector.password);
  if (!check.valid) return null;
  if (check.needsRehash) {
    try {
      db.prepare('UPDATE collectors SET password = ? WHERE id = ?').run(hashPassword(password), collector.id);
    } catch (_) {}
  }
  return stripPasswordField(collector);
}

module.exports = {
  getAllTechnicians,
  createTechnician,
  updateTechnician,
  deleteTechnician,
  getAllCashiers,
  createCashier,
  updateCashier,
  deleteCashier,
  authenticateCashier,
  getAllCollectors,
  createCollector,
  updateCollector,
  deleteCollector,
  authenticateCollector
};
