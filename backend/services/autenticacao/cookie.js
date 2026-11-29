"use strict";
// Host-only é o padrão. Não derivar domínios públicos como .onrender.com ou .com.br.
function opcoes(req, { maxAge = true } = {}) {
  const env = process.env,
    host = String(req.hostname || req.headers?.host || "")
      .split(":")[0]
      .toLowerCase(),
    local = ["localhost", "127.0.0.1", "::1"].includes(host);
  const sameSite = String(env.COOKIE_SAMESITE || "lax").toLowerCase();
  if (!["lax", "strict", "none"].includes(sameSite))
    throw Object.assign(Error("COOKIE_SAMESITE inválido."), { status: 503 });
  const secure =
    !local &&
    (env.COOKIE_SECURE === "1" ||
      req.secure ||
      req.protocol === "https" ||
      String(req.headers?.["x-forwarded-proto"] || "")
        .split(",")[0]
        .trim() === "https");
  if (sameSite === "none" && !secure)
    throw Object.assign(Error("Cookie SameSite=None exige HTTPS e Secure."), {
      status: 503,
    });
  const out = { httpOnly: true, path: "/", sameSite, secure: !!secure };
  if (maxAge) out.maxAge = 30 * 86400000;
  const domain = String(env.COOKIE_DOMAIN || "")
    .trim()
    .replace(/^\./, "")
    .toLowerCase();
  if (domain && !local) {
    if (
      [
        "onrender.com",
        "pages.dev",
        "com.br",
        "com",
        "net",
        "org",
        "vercel.app",
        "github.io",
      ].includes(domain) ||
      !domain.includes(".") ||
      !(host === domain || host.endsWith("." + domain))
    )
      throw Object.assign(
        Error(
          "COOKIE_DOMAIN não é válido para este host. Remova a variável para usar cookie host-only.",
        ),
        { status: 503 },
      );
    out.domain = domain;
  }
  return out;
}
module.exports = { opcoes };
