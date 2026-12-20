(function () {
  "use strict";
  const input = document.getElementById("senha");
  const button = document.getElementById("toggleSenha");
  if (!input || !button) return;
  button.hidden = false;
  button.addEventListener("click", function () {
    const mostrar = input.type === "password";
    const inicio = input.selectionStart, fim = input.selectionEnd;
    input.type = mostrar ? "text" : "password";
    button.setAttribute("aria-pressed", String(mostrar));
    button.setAttribute("aria-label", mostrar ? "Ocultar senha" : "Mostrar senha");
    button.title = mostrar ? "Ocultar senha" : "Mostrar senha";
    if (inicio !== null && fim !== null) input.setSelectionRange(inicio, fim);
  });
})();
