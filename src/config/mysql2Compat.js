'use strict';

const mysql2 = require('mysql2');

/**
 * Wraps mysql2 so legacy Sequelize v3 / sequelize-cli 6.6.5 (ORM 3.35.x)
 * ConnectionManager.disconnect/validate checks on `connection._protocol`
 * work cleanly against MySQL 8+ servers using caching_sha2_password.
 */
function attachLegacyProtocolShim(conn) {
  if (conn && !conn._protocol) {
    Object.defineProperty(conn, '_protocol', {
      configurable: true,
      enumerable: false,
      get() {
        return {
          _ended: Boolean(conn._closing),
          _fatalError: Boolean(conn._fatalError),
        };
      },
    });
  }
  return conn;
}

module.exports = {
  ...mysql2,
  createConnection(...args) {
    return attachLegacyProtocolShim(mysql2.createConnection(...args));
  },
  createPool(...args) {
    return mysql2.createPool(...args);
  },
};
