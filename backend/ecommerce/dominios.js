"use strict";
const dns = require("node:dns").promises,
  tls = require("node:tls"),
  { domainToASCII } = require("node:url"),
  V = require("./validacao");
function host(valor) {
  let h = domainToASCII(V.txt(valor, 200).toLowerCase().replace(/\.$/, ""));
  if (
    h.includes(":") ||
    !h.includes(".") ||
    !/^(?=.{1,200}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(
      h,
    ) ||
    /\.(local|internal|localhost|test)$/.test(h)
  )
    throw V.fail("Informe um domínio público válido, sem https ou caminhos.");
  return h;
}
function publico(ip) {
  const net = require("node:net");
  if (net.isIP(ip) === 6) {
    const h = ip.toLowerCase();
    return !/^(::|fc|fd|fe[89ab]|ff|2001:db8)/.test(h) && !h.includes("ffff:");
  }
  const p = ip.split(".").map(Number);
  return (
    net.isIP(ip) === 4 &&
    p[0] > 0 &&
    p[0] !== 10 &&
    p[0] !== 127 &&
    p[0] < 224 &&
    !(p[0] === 169 && p[1] === 254) &&
    !(p[0] === 172 && p[1] >= 16 && p[1] <= 31) &&
    !(p[0] === 192 && [0, 168].includes(p[1])) &&
    !(p[0] === 100 && p[1] >= 64 && p[1] <= 127) &&
    p[0] !== 198
  );
}
function checarTLS(h, ip) {
  return new Promise((resolve, reject) => {
    const sock = tls.connect(
      {
        host: ip,
        port: 443,
        servername: h,
        rejectUnauthorized: true,
        checkServerIdentity: (_, cert) => tls.checkServerIdentity(h, cert),
      },
      () => {
        const ok = sock.authorized;
        sock.end();
        ok ? resolve(true) : reject(Error("Certificado inválido."));
      },
    );
    sock.setTimeout(7000, () =>
      sock.destroy(Error("Tempo esgotado ao verificar HTTPS.")),
    );
    sock.once("error", reject);
  });
}
function checarRota(h, ip, expected) {
  return new Promise((resolve, reject) => {
    const req = require("node:https").request(
      {
        hostname: h,
        port: 443,
        path: "/.well-known/pethub-loja",
        method: "GET",
        servername: h,
        rejectUnauthorized: true,
        lookup: (_host, options, cb) =>
          options.all
            ? cb(null, [{ address: ip, family: require("node:net").isIP(ip) }])
            : cb(null, ip, require("node:net").isIP(ip)),
        timeout: 7000,
        headers: { Accept: "application/json" },
      },
      (res) => {
        let n = 0,
          chunks = [];
        res.on("data", (c) => {
          n += c.length;
          if (n > 2048) req.destroy(Error("Resposta inválida."));
          else chunks.push(c);
        });
        res.on("end", () => {
          try {
            resolve(
              res.statusCode === 200 &&
                JSON.parse(Buffer.concat(chunks)).prova === expected,
            );
          } catch {
            resolve(false);
          }
        });
      },
    );
    req.on("timeout", () => req.destroy(Error("Tempo esgotado.")));
    req.on("error", reject);
    req.end();
  });
}
function criar(
  s,
  {
    resolver = dns.resolveTxt,
    lookup = dns.lookup,
    tlsCheck = checarTLS,
    rotaCheck = checarRota,
  } = {},
) {
  async function adicionar(emp, b, ator) {
    const h = host(b.host);
    const plataforma = (process.env.ECOMMERCE_BASE_URL || "")
      .replace(/^https?:\/\//, "")
      .split("/")[0];
    if (
      h === plataforma ||
      h === "pethubflow.com.br" ||
      h.endsWith(".pethubflow.com.br") ||
      ["pethubflow.pages.dev", "www.pethubflow.pages.dev"].includes(h) ||
      h.endsWith(".onrender.com")
    )
      throw V.fail("Este endereço pertence à plataforma.");
    return s.db.transaction(async (transaction) => {
      await s.loja(emp, transaction);
      const o = { transaction };
      let r = await s.m.Dominio.findOne({
        where: { host: h },
        ...o,
        lock: transaction.LOCK.UPDATE,
      });
      if (r && r.ativo && r.empresa_id !== emp)
        throw V.fail("Domínio já cadastrado.", 409);
      if (!r || !r.ativo) {
        if (
          (await s.m.Dominio.count({
            where: { empresa_id: emp, ativo: true },
            ...o,
          })) >= 5
        )
          throw V.fail("Limite de cinco domínios por loja.");
        const values = {
          empresa_id: emp,
          ativo: true,
          desafio: V.hash(V.id()),
          verificado: false,
          https: false,
          principal: !!b.principal,
        };
        if (r) await r.update(values, o);
        else
          r = await s.m.Dominio.create({ id: V.id(), host: h, ...values }, o);
      } else if (b.principal !== undefined) {
        await r.update({ principal: !!b.principal }, o);
      }
      if (r.principal && r.verificado && r.https)
        await s.m.Dominio.update(
          { principal: false },
          {
            where: {
              empresa_id: emp,
              id: { [require("sequelize").Op.ne]: r.id },
            },
            ...o,
          },
        );
      await s.audit(emp, ator, "dominio_cadastrado", r.id, {}, transaction);
      transaction.afterCommit(() => invalidate(emp, h));
      return dto(r);
    });
  }
  function invalidate(emp, h) {
    const cache = require("./index").instancia()?.hosts;
    if (!cache) return;
    for (const [k, v] of cache)
      if (k === h || v.d?.empresa_id === emp) cache.delete(k);
  }
  const dto = (r) => ({
    id: r.id,
    host: r.host,
    ativo: r.ativo,
    verificado: r.verificado,
    https: r.https,
    principal: r.principal,
    verificado_em: r.verificado_em,
    txt: { nome: "_pethub." + r.host, valor: "pethub=" + r.desafio },
  });
  async function verificar(emp, id, ator) {
    const r = await s.m.Dominio.findOne({ where: { id, empresa_id: emp } });
    if (!r || !r.ativo) throw V.fail("Domínio não encontrado.", 404);
    let ownership = false,
      https = false;
    try {
      const txt = await resolver("_pethub." + r.host);
      ownership = txt.some((a) => a.join("") === "pethub=" + r.desafio);
    } catch {}
    if (ownership) {
      try {
        const ips = await lookup(r.host, { all: true });
        if (!ips.length || ips.some((x) => !publico(x.address))) throw Error();
        https =
          (await tlsCheck(r.host, ips[0].address)) &&
          (await rotaCheck(r.host, ips[0].address, V.hash(r.desafio)));
      } catch {
        https = false;
      }
    }
    await s.db.transaction(async (transaction) => {
      await s.loja(emp, transaction);
      const o = { transaction };
      const current = await s.m.Dominio.findOne({
        where: { id, empresa_id: emp },
        ...o,
        lock: transaction.LOCK.UPDATE,
      });
      if (!current?.ativo || current.desafio !== r.desafio)
        throw V.fail(
          "O domínio foi alterado. Atualize antes de verificar.",
          409,
        );
      if (ownership && https && current.principal)
        await s.m.Dominio.update(
          { principal: false },
          {
            where: {
              empresa_id: emp,
              id: { [require("sequelize").Op.ne]: id },
            },
            ...o,
          },
        );
      await current.update(
        { verificado: ownership, https, verificado_em: s.agora() },
        o,
      );
      r.set(current.get());
      await s.audit(
        emp,
        ator,
        "dominio_verificado",
        id,
        { ownership, https },
        transaction,
      );
      transaction.afterCommit(() => invalidate(emp, r.host));
    });
    return dto(r);
  }
  async function remover(emp, id, ator) {
    return s.db.transaction(async (transaction) => {
      await s.loja(emp, transaction);
      const o = { transaction },
        r = await s.m.Dominio.findOne({
          where: { id, empresa_id: emp },
          ...o,
          lock: transaction.LOCK.UPDATE,
        });
      if (!r) throw V.fail("Domínio não encontrado.", 404);
      await r.update(
        { ativo: false, verificado: false, https: false, principal: false },
        o,
      );
      await s.audit(
        emp,
        ator,
        "dominio_desvinculado",
        id,
        { host: r.host },
        transaction,
      );
      transaction.afterCommit(() => invalidate(emp, r.host));
      return { ok: true };
    });
  }
  return { adicionar, verificar, remover, dto };
}
module.exports = { criar, host, publico };
