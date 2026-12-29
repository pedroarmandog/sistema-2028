/* Cadastro e edição reais, com empresa definida pela sessão no backend. */
(() => {
  "use strict";
  async function ready() {
    const $ = (id) => document.getElementById(id),
      form = $("formUsuario");
    if (!form) return;
    const api = window.PetHubUsuariosAPI.request,
      message = $("usuarioMensagem"),
      fieldset = $("usuarioCampos");
    const id = new URLSearchParams(location.search).get("id");
    let ctx,
      current,
      saving = false;
    function notice(text, error = false) {
      message.textContent = text;
      message.setAttribute("role", error ? "alert" : "status");
      message.style.color = error ? "#b3261e" : "#355567";
    }
    async function init() {
      fieldset.disabled = true;
      notice("Carregando dados do usuário…");
      try {
        ctx = await api("/contexto");
        if (!id && !ctx.podeGerenciar)
          throw new Error(
            "Seu perfil permite editar a própria conta. O cadastro de outras contas exige autorização.",
          );
        current = id ? await api("/" + encodeURIComponent(id)) : null;
        const own = current && Number(current.id) === Number(ctx.usuario.id);
        $("grupoUsuario").replaceChildren();
        const options = [...ctx.perfis];
        if (current?.grupoUsuario && !options.includes(current.grupoUsuario))
          options.push(current.grupoUsuario);
        options.forEach((p) => $("grupoUsuario").add(new Option(p, p)));
        $("grupoUsuario").value = current?.grupoUsuario || "Usuários";
        $("grupoUsuario").disabled =
          !ctx.podeAlterarPermissoes || current?.compartilhado;
        $("profissional").replaceChildren(
          new Option("Sem vínculo profissional", ""),
        );
        ctx.profissionais.forEach((p) =>
          $("profissional").add(new Option(p.nome, String(p.id))),
        );
        if (
          current?.profissionalId &&
          !ctx.profissionais.some(
            (p) => Number(p.id) === Number(current.profissionalId),
          )
        )
          $("profissional").add(
            new Option("Vínculo atual", String(current.profissionalId)),
          );
        $("profissional").value = current?.profissionalId || "";
        $("profissional").disabled =
          !ctx.podeGerenciar || current?.compartilhado;
        $("nomeUsuario").value = current?.nome || "";
        $("usuario").value = current?.usuario || "";
        $("ativo").value = current?.ativo === false ? "false" : "true";
        $("ativo").disabled = !ctx.podeGerenciar || current?.compartilhado;
        $("senha").value = "";
        $("confirmarSenha").value = "";
        $("senhaAtual").value = "";
        $("senha").required = !id;
        $("confirmarSenha").required = !id;
        $("senhaAtualGrupo").hidden = !own;
        $("usuarioEmpresa").textContent =
          ctx.empresa?.nome || "Empresa " + ctx.empresa?.id;
        $("novoUsuario").hidden = !ctx.podeGerenciar;
        const title = document.querySelector(
          ".page-title, header h1, header h2",
        );
        if (title)
          title.textContent = id ? "Editar usuário" : "Cadastro de Usuário";
        fieldset.disabled = false;
        notice(
          id
            ? "Altere os dados desejados. Deixe a nova senha em branco para manter a atual."
            : "Preencha os dados. A senha deve ter pelo menos 6 caracteres.",
        );
      } catch (e) {
        notice(e.message, true);
        const retry = document.createElement("button");
        retry.type = "button";
        retry.className = "btn-modal";
        retry.textContent = "Tentar novamente";
        retry.addEventListener("click", init);
        message.append(document.createElement("br"), retry);
      }
    }
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (saving || !form.reportValidity()) return;
      const password = $("senha").value;
      if (password !== $("confirmarSenha").value)
        return notice("A confirmação da senha não confere.", true);
      if (password && new TextEncoder().encode(password).length > 72)
        return notice("A senha deve ter no máximo 72 bytes.", true);
      const own = current && Number(current.id) === Number(ctx.usuario.id);
      if (own && password && !$("senhaAtual").value)
        return notice("Informe a senha atual para trocar sua senha.", true);
      const body = {
        nome: $("nomeUsuario").value.trim(),
        usuario: $("usuario").value.trim(),
      };
      if ((ctx.podeAlterarPermissoes || !id) && !current?.compartilhado)
        body.grupoUsuario = $("grupoUsuario").value;
      if (ctx.podeGerenciar && !current?.compartilhado) {
        body.ativo = $("ativo").value === "true";
        body.profissionalId = $("profissional").value
          ? Number($("profissional").value)
          : null;
      }
      if (password) {
        body.senha = password;
        if (own) body.senhaAtual = $("senhaAtual").value;
      }
      saving = true;
      fieldset.disabled = true;
      notice("Salvando usuário…");
      try {
        current = await api(id ? "/" + encodeURIComponent(id) : "", {
          method: id ? "PUT" : "POST",
          body: JSON.stringify(body),
        });
        $("senha").value = "";
        $("confirmarSenha").value = "";
        $("senhaAtual").value = "";
        window.location.href = "./usuario.html";
      } catch (error) {
        notice(error.message, true);
        fieldset.disabled = false;
      } finally {
        saving = false;
      }
    });
    await init();
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", ready);
  else ready();
})();
