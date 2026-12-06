(() => {
  "use strict";
  const root = document.querySelector('[data-pet-profile="26"]');
  if (!root) return;
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const id = params.get("pet_id") || params.get("id");
  const text = (target, value) => {
    if ($(target))
      $(target).textContent =
        value == null || value === "" ? "Não informado" : value;
  };
  const describe = (value) =>
    Array.isArray(value)
      ? value
          .map((x) => (typeof x === "object" ? x.nome || x.descricao || "" : x))
          .filter(Boolean)
          .join(", ")
      : typeof value === "string" || typeof value === "number"
        ? String(value)
        : "";
  const date = (value) => {
    if (!value) return "Não informado";
    if (/^\d{4}-\d{2}-\d{2}$/.test(value))
      return value.split("-").reverse().join("/");
    const d = new Date(value);
    return Number.isNaN(d.getTime())
      ? "Não informado"
      : d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  };
  function node(tag, value, cls) {
    const n = document.createElement(tag);
    if (value != null) n.textContent = value;
    if (cls) n.className = cls;
    return n;
  }
  function row(label, value) {
    const n = node("div", null, "profile-data-row");
    n.append(
      node("span", label),
      node("span", describe(value) || "Não informado"),
    );
    return n;
  }
  function message(id, value) {
    $(id).replaceChildren(node("p", value, "profile-muted"));
  }
  function status() {
    const active = $("petAtivo").textContent === "Sim";
    text("profileStatus", active ? "Ativo" : "Inativo");
    $("profileStatus").classList.toggle("inactive", !active);
  }
  new MutationObserver(status).observe($("petAtivo"), {
    childList: true,
    subtree: true,
    characterData: true,
  });
  function renderHeader(pet) {
    const sex = String(pet.genero || "").toLocaleLowerCase("pt-BR");
    $("petName").dataset.sexSymbol =
      sex === "macho" ? "♂" : ["fêmea", "femea"].includes(sex) ? "♀" : "";
    text(
      "profileBreedAge",
      [
        pet.raca || pet.especie,
        $("petIdade").textContent !== "—" ? $("petIdade").textContent : null,
      ]
        .filter(Boolean)
        .join(" • "),
    );
    text("profileCreated", date(pet.createdAt || pet.created_at));
    status();
  }
  window.addEventListener("pethub:pet-rendered", (e) => renderHeader(e.detail));
  window.addEventListener("pethub:weight-rendered", (e) => {
    const entries = e.detail
      .filter((x) => x && Number.isFinite(Number(x.peso)) && Number(x.peso) > 0)
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const last = entries.at(-1);
    $("profileCurrentWeight").textContent = last
      ? `${Number(last.peso).toLocaleString("pt-BR")} kg · ${date(last.date)}`
      : "";
  });
  function tab(name) {
    root.querySelector(`.tab[data-tab="${name}"]`)?.click();
  }
  $("profileEditLink").onclick = (e) => {
    e.preventDefault();
    $("btnEdit").click();
  };
  $("profileNewWeight").onclick = () => {
    root.querySelector(".profile-new").open = false;
    tab("detalhes");
    $("btnAddPeso").click();
  };
  $("profileNewVaccine").onclick = () => {
    root.querySelector(".profile-new").open = false;
    tab("vacinas");
    $("btnAdd_vacinas").click();
  };
  $("profileNewDocument").onclick = () => {
    root.querySelector(".profile-new").open = false;
    tab("documentos");
    $("btnAddDocumento")?.click();
  };
  $("profileNewVisit").onclick = async () => {
    root.querySelector(".profile-new").open = false;
    if (!/^\d+$/.test(id || "")) return;
    try {
      await window.PetHubClinica.iniciarAtendimento(id);
    } catch (e) {
      window.PetHubClinica.toast(e.message);
    }
  };
  const loaded = new Set();
  root.querySelectorAll('.tab[data-tab^="clinica-"]').forEach((btn) =>
    btn.addEventListener("click", async () => {
      const name = btn.dataset.tab;
      if (loaded.has(name)) return;
      const target = $(
        name === "clinica-prontuario" ? "profileTimeline" : "profileExams",
      );
      target.textContent = "Carregando registros…";
      try {
        if (name === "clinica-prontuario")
          await window.PetHubClinica.timeline(target, id);
        else await window.PetHubClinica.registrosPet(target, id, "exame");
        loaded.add(name);
      } catch (e) {
        target.replaceChildren(node("p", e.message, "profile-muted"));
      }
    }),
  );
  async function load() {
    if (!/^\d+$/.test(id || "")) {
      for (const section of [
        "profileClinical",
        "profileContracts",
        "profileAppointments",
      ])
        message(section, "Selecione um pet para consultar os dados.");
      return;
    }
    $("profileOpenRecord").href =
      "/clinica/index.html?secao=prontuarios&petId=" + encodeURIComponent(id);
    $("profileManagePlans").href =
      "/atendimento/planos-pacotes.html?petId=" + encodeURIComponent(id);
    try {
      const data = await window.PetHubClinica.api(
        "pacientes/" + encodeURIComponent(id),
      );
      const profile = data.perfil || {},
        client = data.cliente || {};
      if (data.pet) renderHeader(data.pet);
      const contacts = [];
      for (const [icon, value] of [
        ["fa-phone", client.telefone || client.celular],
        ["fa-envelope", client.email],
      ]) {
        if (!value) continue;
        const c = node("span");
        c.append(
          node("i", null, "fas " + icon),
          document.createTextNode(" " + value),
        );
        contacts.push(c);
      }
      $("profileContact").replaceChildren(...contacts);
      const allergy = describe(profile.alergias || data.pet?.alergias);
      const records = data.registros?.linhas || [];
      const lastVisit = records.find((x) =>
        ["consulta", "atendimento"].includes(x.indice?.tipo),
      );
      const lastExam = records.find((x) => x.indice?.tipo === "exame");
      $("profileClinical").replaceChildren(
        row("Condições registradas", profile.condicoes),
        row(
          "Alergias",
          data.alergiasEstado === "nenhuma" ? "Nenhuma registrada" : allergy,
        ),
        row("Medicações em uso", profile.medicacoes),
        row(
          "Último atendimento",
          lastVisit ? date(lastVisit.indice.data) : null,
        ),
        row("Último exame", lastExam ? date(lastExam.indice.data) : null),
        row("Observações clínicas", profile.observacoes),
      );
      $("profileAlerts").replaceChildren();
      if (allergy && data.alergiasEstado !== "nenhuma") {
        const alert = node("div", null, "profile-alert danger");
        alert.append(
          node("i", null, "fas fa-exclamation-triangle"),
          node("strong", "Alergia registrada: " + allergy),
        );
        $("profileAlerts").append(alert);
      }
      if (!$("profileAlerts").childElementCount)
        $("profileAlerts").append(
          node(
            "p",
            data.alergiasEstado === "nenhuma"
              ? "Sem alergias registradas no perfil clínico."
              : "Alergias: informação clínica ainda não preenchida.",
            "profile-muted",
          ),
        );
      // A previsão vem do registro de prevenção, sem inferir vacina pelo nome do serviço.
      window.PetHubClinica.api(
        "registros?petId=" + encodeURIComponent(id) + "&tipo=vacina&limite=100",
      )
        .then((result) => {
          const vaccines = (result.linhas || [])
            .filter(
              (x) => x.indice?.proxima_data && x.indice?.estado !== "cancelado",
            )
            .sort((a, b) =>
              String(a.indice.proxima_data).localeCompare(
                String(b.indice.proxima_data),
              ),
            );
          const next = vaccines[0];
          if (!next) return;
          const alert = node("div", null, "profile-alert");
          alert.append(
            node("i", null, "fas fa-syringe"),
            node(
              "span",
              (next.dados?.nome || "Vacina") +
                " · Próxima dose: " +
                date(next.indice.proxima_data),
            ),
          );
          $("profileAlerts").append(alert);
        })
        .catch(() => {});
      const contracts = data.contratos || [];
      $("profileContracts").replaceChildren();
      if (!contracts.length)
        message("profileContracts", "Nenhum plano ativo vinculado a este pet.");
      contracts.forEach((c) => {
        let details = c.dados || {};
        if (typeof details === "string") {
          try {
            details = JSON.parse(details);
          } catch {
            details = {};
          }
        }
        const box = node("div", null, "profile-contract");
        box.append(
          node("strong", details.nome || "Plano contratado"),
          node("small", c.estado === "renovado" ? "Renovado" : "Ativo"),
          row("Vigência", date(c.inicio) + " a " + date(c.fim)),
        );
        if (c.valor != null && Number.isFinite(Number(c.valor)))
          box.append(
            row(
              "Valor do contrato",
              Number(c.valor).toLocaleString("pt-BR", {
                style: "currency",
                currency: "BRL",
              }),
            ),
          );
        $("profileContracts").append(box);
      });
      $("profileAppointments").replaceChildren();
      const appointments = data.proximos || [];
      if (!appointments.length)
        message("profileAppointments", "Nenhum próximo atendimento agendado.");
      appointments.forEach((a) => {
        const link = node("a", null, "profile-appointment");
        link.href = "/agendamento-detalhes.html?id=" + encodeURIComponent(a.id);
        const time = node(
          "time",
          date(a.dataAgendamento) +
            (a.horario ? " · " + String(a.horario).slice(0, 5) : ""),
        );
        link.append(
          node("i", null, "far fa-calendar-check"),
          node("strong", a.servico || "Atendimento"),
          time,
        );
        $("profileAppointments").append(link);
      });
    } catch (e) {
      for (const section of [
        "profileClinical",
        "profileContracts",
        "profileAppointments",
      ])
        message(section, "Não foi possível carregar estes dados. " + e.message);
      message(
        "profileAlerts",
        "O resumo clínico está indisponível. Consulte as abas de prevenção para os registros do pet.",
      );
    }
  }
  // O script principal registra os listeners das abas no DOMContentLoaded.
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", load, { once: true });
  else load();
})();
