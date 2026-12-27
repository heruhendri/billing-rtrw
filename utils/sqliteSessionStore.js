/**
 * Persistent SQLite Session Store for express-session using better-sqlite3.
 * Replaces MemoryStore to prevent memory leaks and preserve sessions across PM2 restarts.
 */
const session = require('express-session');

class SqliteSessionStore extends session.Store {
  constructor(db, options = {}) {
    super();
    this.db = db;
    this.tableName = options.tableName || 'http_sessions';
    this.cleanupIntervalMs = options.cleanupIntervalMs || 15 * 60 * 1000;

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS ${this.tableName} (
        sid TEXT PRIMARY KEY,
        sess TEXT NOT NULL,
        expired INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_${this.tableName}_expired ON ${this.tableName}(expired);
    `);

    this._stmtGet = this.db.prepare(`SELECT sess, expired FROM ${this.tableName} WHERE sid = ?`);
    this._stmtSet = this.db.prepare(
      `INSERT INTO ${this.tableName} (sid, sess, expired) VALUES (?, ?, ?)
       ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expired = excluded.expired`
    );
    this._stmtTouch = this.db.prepare(`UPDATE ${this.tableName} SET expired = ? WHERE sid = ?`);
    this._stmtDestroy = this.db.prepare(`DELETE FROM ${this.tableName} WHERE sid = ?`);
    this._stmtClear = this.db.prepare(`DELETE FROM ${this.tableName}`);
    this._stmtPrune = this.db.prepare(`DELETE FROM ${this.tableName} WHERE expired <= ?`);

    this._cleanupTimer = setInterval(() => {
      try {
        this._stmtPrune.run(Date.now());
      } catch (_) {}
    }, this.cleanupIntervalMs);
    if (typeof this._cleanupTimer.unref === 'function') {
      this._cleanupTimer.unref();
    }
  }

  _resolveExpiry(sess) {
    if (sess && sess.cookie && sess.cookie.expires) {
      const ts = new Date(sess.cookie.expires).getTime();
      if (Number.isFinite(ts)) return ts;
    }
    const maxAge = sess && sess.cookie && Number(sess.cookie.maxAge);
    return Date.now() + (Number.isFinite(maxAge) && maxAge > 0 ? maxAge : 24 * 60 * 60 * 1000);
  }

  get(sid, callback) {
    try {
      const row = this._stmtGet.get(sid);
      if (!row) return callback(null, null);
      if (Number(row.expired) <= Date.now()) {
        this._stmtDestroy.run(sid);
        return callback(null, null);
      }
      const sess = JSON.parse(row.sess);
      return callback(null, sess);
    } catch (err) {
      return callback(err);
    }
  }

  set(sid, sess, callback) {
    try {
      const expired = this._resolveExpiry(sess);
      this._stmtSet.run(sid, JSON.stringify(sess), expired);
      if (callback) callback(null);
    } catch (err) {
      if (callback) callback(err);
    }
  }

  touch(sid, sess, callback) {
    try {
      const expired = this._resolveExpiry(sess);
      this._stmtTouch.run(expired, sid);
      if (callback) callback(null);
    } catch (err) {
      if (callback) callback(err);
    }
  }

  destroy(sid, callback) {
    try {
      this._stmtDestroy.run(sid);
      if (callback) callback(null);
    } catch (err) {
      if (callback) callback(err);
    }
  }

  clear(callback) {
    try {
      this._stmtClear.run();
      if (callback) callback(null);
    } catch (err) {
      if (callback) callback(err);
    }
  }

  stopCleanup() {
    if (this._cleanupTimer) {
      clearInterval(this._cleanupTimer);
      this._cleanupTimer = null;
    }
  }
}

module.exports = SqliteSessionStore;
