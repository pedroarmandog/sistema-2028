"use strict";
const crypto = require("node:crypto"),
  bcrypt = require("bcryptjs"),
  V = require("./validacao");
function criar(s, { enviar = mail, custo = 12 } = {}) {
  const { m, db, agora } = s;
  let hashes = 0;
  async function hashWork(fn) {
    if (hashes >= 2)
      throw V.fail(
        "Há acessos em processamento. Aguarde e tente novamente.",
        429,
      );
    hashes++;
    try {
      return await fn();
    } finally {
      hashes--;
    }
  }

  const email = (x) => {
    x = V.txt(x, 200).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)) throw V.fail("E-mail inválido.");
    return x;
  };
  const senha = (x) => {
    if (typeof x !== "string" || x.length < 10 || x.length > 128)
      throw V.fail("Use uma senha entre 10 e 128 caracteres.");
    return x;
  };
  async function sessao(emp, token) {
    if (!token) return null;
    const r = await m.Sessao.findOne({
      where: { empresa_id: emp, hash: V.hash(token) },
    });
    if (!r || new Date(r.expira) <= agora()) return null;
    return m.Conta.findOne({
      where: { id: r.conta_id, empresa_id: emp, ativo: true },
    });
  }
  async function entrar(emp, b, novo = false) {
    const mail = email(b.email);
    let c = await m.Conta.findOne({ where: { empresa_id: emp, email: mail } });
    if (novo) {
      if (c)
        throw V.fail(
          "Não foi possível cadastrar. Entre ou recupere seu acesso.",
        );
      const nome = V.txt(b.nome, 150);
      if (nome.length < 2) throw V.fail("Informe seu nome.");
      c = await m.Conta.create({
        id: V.id(),
        empresa_id: emp,
        email: mail,
        nome,
        senha: await hashWork(() => bcrypt.hash(senha(b.senha), custo)),
        dados: {},
      });
    } else if (
      !c?.ativo ||
      !(await hashWork(() =>
        bcrypt.compare(String(b.senha || "").slice(0, 128), c.senha),
      ))
    )
      throw V.fail("E-mail ou senha incorretos.", 401);
    const token = crypto.randomBytes(32).toString("hex");
    await m.Sessao.destroy({
      where: {
        empresa_id: emp,
        conta_id: c.id,
        expira: { [require("sequelize").Op.lte]: agora() },
      },
    });
    await m.Sessao.create({
      id: V.id(),
      empresa_id: emp,
      conta_id: c.id,
      hash: V.hash(token),
      expira: new Date(+agora() + 30 * 86400000),
    });
    return { token, conta: dto(c) };
  }
  const dto = (c) => ({
    id: c.id,
    nome: c.nome,
    email: c.email,
    dados: c.dados,
  });
  async function sair(emp, token) {
    await m.Sessao.destroy({
      where: { empresa_id: emp, hash: V.hash(token || "") },
    });
    return { ok: true };
  }
  async function salvar(c, b) {
    const dados = {
      enderecos: (b.enderecos || []).slice(0, 10).map((a) => ({
        apelido: V.txt(a.apelido, 50),
        cep: V.txt(a.cep, 20).replace(/\D/g, ""),
        endereco: V.txt(a.endereco, 500),
      })),
      favoritos: (b.favoritos || []).slice(0, 200).map((x) => V.txt(x, 64)),
    };
    await c.update({ nome: V.txt(b.nome || c.nome, 150), dados });
    return dto(c);
  }
  async function recuperar(r, b, base) {
    if (
      !process.env.COMMUNITY_RESEND_API_KEY ||
      !process.env.COMMUNITY_MAIL_FROM
    )
      throw V.fail("Recuperação por e-mail indisponível. Contate a loja.", 503);
    const c = await m.Conta.findOne({
      where: { empresa_id: r.empresa_id, email: email(b.email), ativo: true },
    });
    if (c) {
      const token = crypto.randomBytes(32).toString("hex"),
        id = V.id();
      await m.Token.create({
        id,
        empresa_id: r.empresa_id,
        conta_id: c.id,
        hash: V.hash(token),
        expira: new Date(+agora() + 3600000),
      });
      await enviar({ email: c.email, url: base + "#redefinir=" + token, id });
    }
    return {
      ok: true,
      mensagem: "Se o e-mail estiver cadastrado, você receberá as instruções.",
    };
  }
  async function redefinir(emp, b) {
    const h = await hashWork(() => bcrypt.hash(senha(b.senha), custo));
    return db.transaction(async (t) => {
      const o = { transaction: t },
        r = await m.Token.findOne({
          where: { empresa_id: emp, hash: V.hash(b.token || ""), usado: false },
          ...o,
          lock: t.LOCK.UPDATE,
        });
      if (!r || new Date(r.expira) <= agora())
        throw V.fail("Link inválido ou expirado.");
      await m.Conta.update(
        { senha: h },
        { where: { id: r.conta_id, empresa_id: emp }, ...o },
      );
      await r.update({ usado: true }, o);
      await m.Sessao.destroy({
        where: { conta_id: r.conta_id, empresa_id: emp },
        ...o,
      });
      return { ok: true };
    });
  }
  return { sessao, entrar, sair, salvar, recuperar, redefinir, dto };
}
async function mail({ email, url, id }) {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + process.env.COMMUNITY_RESEND_API_KEY,
      "Content-Type": "application/json",
      "Idempotency-Key": "ecom-" + id,
    },
    body: JSON.stringify({
      from: process.env.COMMUNITY_MAIL_FROM,
      to: [email],
      subject: "Redefina sua senha da loja",
      text:
        "Solicitação de nova senha: " +
        url +
        "\nSe não foi você, ignore esta mensagem.",
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw V.fail("Não foi possível enviar o e-mail.", 503);
}
module.exports = { criar };
