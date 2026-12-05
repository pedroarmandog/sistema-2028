/* Motor puro compartilhado pela prévia e pela validação no servidor. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PacotesRecorrencia = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const falha = (s, status = 400) =>
    Object.assign(Error(s), { status, publica: true });
  const json = (v, f = {}) => {
    try {
      return typeof v === "string" ? JSON.parse(v) : (v ?? f);
    } catch {
      return f;
    }
  };
  const texto = (v, n = 200) =>
    String(v ?? "")
      .trim()
      .slice(0, n);
  const inteiro = (v, min = 1, max = 2147483647) => {
    const n = Number(v);
    if (!Number.isSafeInteger(n) || n < min || n > max)
      throw falha("Quantidade fora dos limites.");
    return n;
  };
  const moeda = (v) => {
    if (v == null || (typeof v === "string" && !v.trim()))
      throw falha("Informe o valor monetário.");
    if (typeof v === "string")
      v = v
        .trim()
        .replace(/R\$|\s/g, "")
        .replace(/\.(?=\d{3}(?:\D|$))/g, "")
        .replace(",", ".");
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > 9999999)
      throw falha("Valor monetário inválido.");
    return Math.round((n + Number.EPSILON) * 100) / 100;
  };
  function dia(v) {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(v || "") ||
      !Number.isFinite(Date.parse(v + "T12:00:00Z")) ||
      new Date(v + "T12:00:00Z").toISOString().slice(0, 10) !== v
    )
      throw falha("Data inválida.");
    return v;
  }
  const hoje = (d = new Date()) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(d);
  const somar = (d, n) => {
    const x = new Date(dia(d) + "T12:00:00Z");
    x.setUTCDate(x.getUTCDate() + n);
    return x.toISOString().slice(0, 10);
  };
  const hora = (h) => {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(h || ""))
      throw falha("Horário inválido.");
    return h;
  };
  function recorrencia(b, inicio, fim, opcoes = {}) {
    if (!b || b.tipo === "nenhuma") return [];
    const automatico = b.automatico === true;
    const saldo = automatico ? inteiro(opcoes.saldo, 1, 1000) : null;
    const qtd = automatico
        ? Math.min(saldo, 100)
        : inteiro(b.quantidade, 1, 100),
      h = hora(b.hora),
      ancora = dia(b.inicio || inicio),
      tipos = [
        "semanal",
        "quinzenal",
        "diario",
        "mensal",
        "dias",
        "semana",
        "personalizada",
      ];
    if (!tipos.includes(b.tipo)) throw falha("Frequência inválida.");
    if (
      b.tipo === "mensal" &&
      b.modoMensal != null &&
      !["dia", "semana"].includes(b.modoMensal)
    )
      throw falha("Regra mensal inválida.");
    let primeira = ancora;
    if (["semanal", "quinzenal"].includes(b.tipo) && b.diaSemana != null) {
      const semana = inteiro(b.diaSemana, 0, 6);
      primeira = somar(
        ancora,
        (semana - new Date(ancora + "T12:00:00Z").getUTCDay() + 7) % 7,
      );
    }
    let datas = [];
    if (b.tipo === "personalizada") {
      if (!Array.isArray(b.datas))
        throw falha("Informe as datas personalizadas.");
      datas = b.datas.map(dia).sort();
    } else if (b.tipo === "semana") {
      if (!Array.isArray(b.dias)) throw falha("Selecione dias da semana.");
      const dias = [...new Set((b.dias || []).map((x) => inteiro(x, 0, 6)))];
      if (!dias.length) throw falha("Selecione dias da semana.");
      for (let d = primeira; d <= fim && datas.length < qtd; d = somar(d, 1))
        if (dias.includes(new Date(d + "T12:00:00Z").getUTCDay()))
          datas.push(d);
    } else if (
      b.tipo === "mensal" &&
      (b.diaMes != null || b.modoMensal === "semana")
    ) {
      const porSemana = b.modoMensal === "semana";
      if (porSemana && (b.diaSemana == null || b.ordemSemana == null))
        throw falha("Escolha a semana e o dia da semana no mês.");
      const semana = porSemana ? inteiro(b.diaSemana, 0, 6) : null;
      const ordem = porSemana ? inteiro(b.ordemSemana, -1, 4) : null;
      if (porSemana && ordem === 0) throw falha("Escolha a semana do mês.");
      const numeroDia = porSemana ? null : inteiro(b.diaMes, 1, 31);
      for (let i = 0; datas.length < qtd && i <= 120; i++) {
        const d = new Date(ancora + "T12:00:00Z");
        d.setUTCDate(1);
        d.setUTCMonth(d.getUTCMonth() + i);
        const ultimo = new Date(
          Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0, 12),
        );
        if (!porSemana) d.setUTCDate(Math.min(numeroDia, ultimo.getUTCDate()));
        else if (ordem === -1) {
          ultimo.setUTCDate(
            ultimo.getUTCDate() - ((ultimo.getUTCDay() - semana + 7) % 7),
          );
          d.setTime(ultimo.getTime());
        } else
          d.setUTCDate(
            1 + ((semana - d.getUTCDay() + 7) % 7) + 7 * (ordem - 1),
          );
        const data = d.toISOString().slice(0, 10);
        if (data > fim) break;
        if (data >= ancora) datas.push(data);
      }
    } else {
      for (let i = 0; i < qtd; i++) {
        if (b.tipo === "mensal") {
          const d = new Date(primeira + "T12:00:00Z"),
            target = d.getUTCMonth() + i,
            orig = d.getUTCDate();
          d.setUTCDate(1);
          d.setUTCMonth(target);
          const ultimo = new Date(
            Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
          ).getUTCDate();
          d.setUTCDate(Math.min(orig, ultimo));
          datas.push(d.toISOString().slice(0, 10));
        } else
          datas.push(
            somar(
              primeira,
              i *
                (b.tipo === "semanal"
                  ? 7
                  : b.tipo === "quinzenal"
                    ? 14
                    : b.tipo === "diario"
                      ? 1
                      : inteiro(b.intervalo, 1, 365)),
            ),
          );
      }
    }
    if (automatico && b.tipo !== "personalizada")
      datas = datas.filter((d) => d >= inicio && d <= fim);
    if (automatico && !datas.length)
      throw falha(
        "Nenhuma ocorrência dentro da validade. Revise as datas ou a frequência.",
      );
    if (automatico && datas.length > Math.min(saldo, 100))
      throw falha("Ocorrências excedem o saldo contratado.");
    if (
      (!automatico && datas.length !== qtd) ||
      new Set(datas).size !== datas.length ||
      datas.some((d) => d < inicio || d > fim)
    )
      throw falha("Ocorrências fora da validade ou datas duplicadas.");
    let resultado = datas.map((data) => ({
      data,
      hora: h,
      servicoId: texto(b.servicoId, 64),
      profissionalId: b.profissionalId ? inteiro(b.profissionalId) : null,
    }));
    if (b.ajustes != null) {
      if (!Array.isArray(b.ajustes) || b.ajustes.length > 100)
        throw falha("Ajustes inválidos.");
      const origens = new Set(),
        porOrigem = new Map(resultado.map((x) => [x.data, x]));
      for (const ajuste of b.ajustes) {
        if (origens.has(ajuste.origem)) throw falha("Ajuste duplicado.");
        origens.add(ajuste.origem);
        const item = porOrigem.get(ajuste.origem);
        if (!item) throw falha("Ajuste sem ocorrência original.");
        const data = dia(ajuste.data);
        if (data < inicio || data > fim)
          throw falha("Ajuste fora da validade.");
        item.origem = ajuste.origem;
        item.data = data;
        item.hora = hora(ajuste.hora || h);
      }
      if (new Set(resultado.map((x) => x.data)).size !== resultado.length)
        throw falha("Datas de atendimento duplicadas.");
      resultado.sort((a, b) => a.data.localeCompare(b.data));
    }
    return resultado;
  }
  return { recorrencia };
});
