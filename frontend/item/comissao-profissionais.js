(function () {
  "use strict";
  const E = (tag, text) => {
    const e = document.createElement(tag);
    if (text != null) e.textContent = text;
    return e;
  };
  document
    .getElementById("btnVincularProfissionais")
    ?.addEventListener("click", async () => {
      const dialog = E("dialog");
      dialog.style.cssText =
        "width:min(700px,95vw);max-height:88vh;padding:24px;border:0;border-radius:12px;margin:auto;box-shadow:0 20px 60px #0004";
      const title = E("h3", "Profissionais e percentuais do perfil"),
        select = E("select"),
        label = E("label", "Perfil de comissão do produto"),
        list = E("div"),
        message = E("p"),
        save = E("button", "Salvar vínculos"),
        close = E("button", "Fechar");
      select.style.cssText =
        "display:block;width:100%;padding:10px;margin:12px 0";
      label.append(select);
      save.className = "btn-add-comissao";
      close.className = "btn-add-perfil";
      dialog.append(title, label, message, list, save, close);
      document.body.append(dialog);
      dialog.showModal();
      close.onclick = () => {
        dialog.close();
        dialog.remove();
      };
      const req = (path, options) => ApiClient.request(path, options);
      let profissionais = [],
        perfilAtual = null;
      try {
        const [perfis, pessoas] = await Promise.all([
          ApiClient.getPerfisComissao(),
          req("/profissionais"),
        ]);
        profissionais = Array.isArray(pessoas)
          ? pessoas
          : pessoas.profissionais || pessoas.data || [];
        const options = Array.isArray(perfis) ? perfis : perfis.perfis || [];
        for (const p of options.filter((p) => p.tipo === "produto")) {
          const o = E("option", p.perfilVendedor);
          o.value = p.id;
          select.append(o);
        }
        if (!select.options.length) {
          message.textContent = "Cadastre primeiro um perfil de produto.";
          save.disabled = true;
          return;
        }
        async function carregar() {
          const perfilCarregado = select.value;
          perfilAtual = perfilCarregado;
          save.disabled = true;
          message.textContent = "Carregando vínculos…";
          list.replaceChildren();
          const dados = await req(
            `/comissoes/perfil/${encodeURIComponent(perfilAtual)}/profissionais`,
          );
          if (select.value !== perfilCarregado) return;
          for (const p of profissionais) {
            const regra = (dados.regras || []).find(
              (r) => String(r.profissionalId) === String(p.id),
            );
            const row = E("label");
            row.style.cssText =
              "display:grid;grid-template-columns:24px 1fr 100px;gap:12px;align-items:center;padding:10px 0;border-bottom:1px solid #eee";
            const check = E("input");
            check.type = "checkbox";
            check.checked = !!regra;
            check.dataset.profissionalId = p.id;
            const pct = E("input");
            pct.type = "number";
            pct.min = "0";
            pct.max = "100";
            pct.step = "0.01";
            pct.value = regra?.percentual ?? "";
            pct.setAttribute("aria-label", `Comissão de ${p.nome} (%)`);
            pct.style.cssText = "padding:7px;width:100%";
            row.append(check, E("span", `${p.nome} (ID ${p.id})`), pct);
            list.append(row);
          }
          message.textContent = dados.pendencias?.length
            ? "Existem vínculos antigos ambíguos. Selecione os profissionais e os percentuais corretos. Alterações valem para novos lançamentos."
            : "O perfil salvo no cadastro do profissional inclui seus membros automaticamente. Aqui você define percentuais individuais. Para remover a associação automática, altere o cadastro do profissional. Vendas anteriores mantêm os valores registrados.";
          save.disabled = false;
        }
        select.onchange = () =>
          carregar().catch((e) => {
            message.textContent = e.message;
          });
        await carregar();
        save.onclick = async () => {
          const regras = [...list.querySelectorAll("label")]
            .filter(
              (row) => row.querySelector('input[type="checkbox"]').checked,
            )
            .map((row) => ({
              profissionalId: Number(
                row.querySelector('input[type="checkbox"]').dataset
                  .profissionalId,
              ),
              percentual: row.querySelector('input[type="number"]').value,
            }));
          if (
            !regras.length ||
            regras.some(
              (r) =>
                r.percentual === "" ||
                !Number.isFinite(Number(r.percentual)) ||
                Number(r.percentual) < 0 ||
                Number(r.percentual) > 100,
            )
          ) {
            message.textContent =
              "Selecione ao menos um profissional e informe um percentual válido para cada um.";
            return;
          }
          save.disabled = true;
          try {
            await req(
              `/comissoes/perfil/${encodeURIComponent(select.value)}/profissionais`,
              { method: "PUT", body: JSON.stringify({ regras }) },
            );
            message.textContent =
              "Vínculos salvos. Os nomes e percentuais aparecerão nos produtos vinculados a este perfil.";
          } catch (e) {
            message.textContent = e.message;
          } finally {
            save.disabled = false;
          }
        };
      } catch (e) {
        message.textContent = e.message;
        save.disabled = true;
      }
    });
})();
