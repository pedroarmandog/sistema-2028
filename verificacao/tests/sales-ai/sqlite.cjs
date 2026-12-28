// Tradução dos códigos nativos do node:sqlite para a interface sqlite3 esperada pelo Sequelize.
const base = require("../helpers/sqlite-caixa");
class Database extends base.Database {
  exec(method, sql, params, done) {
    if (typeof params === "function") {
      done = params;
      params = [];
    }
    return super.exec(method, sql, params, function (err, result) {
      if (err && [19, 1555, 2067].includes(err.errcode)) {
        err.code = "SQLITE_CONSTRAINT";
        err.errno = 19;
      }
      done?.call(this, err, result);
    });
  }
}
module.exports = { ...base, Database };
