const { empresa, resposta } = require("./contexto");
module.exports = function proteger(exports) {
  for (const [k, fn] of Object.entries(exports))
    if (typeof fn === "function")
      exports[k] = async function (req, res, next) {
        try {
          empresa(req);
          return await fn(req, res, next);
        } catch (e) {
          return resposta(res, e);
        }
      };
  return exports;
};
