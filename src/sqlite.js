/**
 * Thin wrapper over Node's built-in `node:sqlite` (no native add-on to compile, works on any recent Node).
 * It offers the small API the app uses: pragma(), exec(), prepare().run/get/all(), transaction() with .immediate(), close().
 */
const { DatabaseSync } = require('node:sqlite');

// Make constraint errors recognisable the same way everywhere: error.code starts with "SQLITE_CONSTRAINT".
function tag(e) {
  if (e && (e.errcode & 0xff) === 19 && !String(e.code).startsWith('SQLITE_CONSTRAINT')) e.code = 'SQLITE_CONSTRAINT';
  return e;
}

class Statement {
  constructor(stmt) { this.stmt = stmt; }
  run(...a) { try { return this.stmt.run(...a); } catch (e) { throw tag(e); } }
  get(...a) { try { return this.stmt.get(...a); } catch (e) { throw tag(e); } }
  all(...a) { try { return this.stmt.all(...a); } catch (e) { throw tag(e); } }
}

class Database {
  constructor(file) {
    this.db = new DatabaseSync(file);
    this.depth = 0;
  }
  pragma(text) { this.db.exec(`PRAGMA ${text}`); }
  exec(sql) { this.db.exec(sql); }
  prepare(sql) { return new Statement(this.db.prepare(sql)); }
  close() { this.db.close(); }

  transaction(fn) {
    const make = (mode) => (...args) => {
      if (this.depth > 0) return fn(...args); // already inside a transaction: join it
      this.db.exec(`BEGIN ${mode}`);
      this.depth++;
      try {
        const result = fn(...args);
        this.db.exec('COMMIT');
        return result;
      } catch (e) {
        try { this.db.exec('ROLLBACK'); } catch (_) { /* already rolled back */ }
        throw e;
      } finally {
        this.depth--;
      }
    };
    const run = make('DEFERRED');
    run.deferred = run;
    run.immediate = make('IMMEDIATE');
    return run;
  }
}

module.exports = { Database };
