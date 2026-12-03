"use strict";
// Regressão da antiga entrega v8: agora o seletor deve ser o dropdown da Categoria.
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  { JSDOM } = require("jsdom");
const root = path.resolve(__dirname, ".."),
  read = (p) => fs.readFileSync(path.join(root, p), "utf8"),
  tick = () => new Promise((r) => setImmediate(r));
async function setup(
  t,
  file = "novo-produto",
  fetcher = async () => [
    { descricao: "Loja venda de produtos", unidade: "Loja" },
    { descricao: "Clínica - Saúde", unidade: "Saúde" },
    { descricao: "Banho e Tosa", unidade: "Estética" },
  ],
) {
  const d = new JSDOM(read("frontend/item/" + file + ".html"), {
      url: "https://erp.test/item/" + file + ".html",
      runScripts: "outside-only",
    }),
    w = d.window;
  t.after(() => w.close());
  await new Promise((r) =>
    w.document.addEventListener("DOMContentLoaded", r, { once: true }),
  );
  let calls = 0;
  w.ApiClient = {
    getCentrosResultado: () => {
      calls++;
      return fetcher();
    },
  };
  const s = read("frontend/item/" + file + ".js");
  const a = s.indexOf("function configurarDropdownCategoria()"),
    b = s.indexOf("async function fetchCentroResultados()", a),
    c = s.indexOf("// Registrar quick-new para agrupamento", b);
  w.eval(s.slice(a, c));
  w.configurarDropdownCategoria();
  w.eval(read("frontend/components/centro-resultado-seletor.js"));
  w.configurarDropdownCentroResultado();
  w.configurarDropdownCentroResultado();
  return {
    w,
    input: w.document.getElementById("centroResultado"),
    get calls() {
      return calls;
    },
    get list() {
      return w.document.getElementById("centro-resultado-opcoes");
    },
    get options() {
      return [
        ...w.document.querySelectorAll(
          "#centro-resultado-opcoes .select-item[role=option]",
        ),
      ];
    },
  };
}
for (const file of ["novo-produto", "editar-produto"])
  test(
    file +
      ": dropdown usa mesmas classes da Categoria e abre todas as opções no clique sem limpar o valor",
    async (t) => {
      const f = await setup(t, file);
      f.input.value = "Banho e Tosa";
      f.input.focus();
      f.input.click();
      assert(f.list);
      assert.match(f.list.textContent, /Carregando/);
      assert.equal(f.calls, 1);
      await tick();
      assert.equal(f.options.length, 3);
      assert.equal(f.input.value, "Banho e Tosa");
      assert.equal(f.w.document.querySelectorAll("dialog").length, 0);
      const cat = f.w.document.getElementById("categoria");
      cat.click();
      const categoria = cat
        .closest(".select-wrapper")
        .querySelector(".select-dropdown");
      assert.equal(f.list.className, categoria.className);
      assert.equal(
        f.options[0].className,
        categoria.firstElementChild.className,
      );
      assert.equal(f.list.style.top, categoria.style.top);
      assert.equal(f.list.style.minWidth, categoria.style.minWidth);
      assert.equal(f.list.parentElement, f.input.closest(".select-wrapper"));
      assert.equal(f.options[0].textContent, "Loja venda de produtos");
      let changes = 0;
      f.input.addEventListener("change", () => changes++);
      f.options[0].click();
      assert.equal(f.input.value, "Loja venda de produtos");
      assert.equal(changes, 1);
      assert(!f.list);
      f.input.click();
      await tick();
      assert.equal(f.calls, 2);
      assert.equal(f.options.length, 3);
    },
  );
test("Digitação filtra na própria caixa sem diferenciar caixa, acentos ou hífen e grava a descrição", async (t) => {
  const f = await setup(t);
  f.input.click();
  await tick();
  f.input.value = "CLINICA SAUDE";
  f.input.dispatchEvent(new f.w.Event("input"));
  assert.equal(f.options.length, 1);
  f.options[0].click();
  assert.equal(f.input.value, "Clínica - Saúde");
});
test("Reabertura consulta lista atualizada e não recupera opções de sessão anterior nem centros inativos", async (t) => {
  let rows = [{ descricao: "Empresa A" }];
  const f = await setup(t, "editar-produto", async () => rows);
  f.input.click();
  await tick();
  assert.equal(f.options[0].textContent, "Empresa A");
  f.w.document.body.click();
  rows = [{ descricao: "Centro novo" }, { descricao: "Inativo", ativo: false }];
  f.input.click();
  await tick();
  assert.equal(f.options.length, 1);
  assert.equal(f.options[0].textContent, "Centro novo");
});
test("Erro mostra tentativa novamente na mesma lista e mantém valor anterior", async (t) => {
  let falhar = true;
  const f = await setup(t, "editar-produto", async () => {
    if (falhar) throw Error("503");
    return [{ descricao: "Ativo" }];
  });
  f.input.value = "Vínculo anterior";
  f.input.click();
  await tick();
  assert.match(f.list.textContent, /Não foi possível carregar/);
  falhar = false;
  f.list.querySelector(".select-item").click();
  await tick();
  assert.equal(f.options[0].textContent, "Ativo");
  assert.equal(f.input.value, "Vínculo anterior");
});
test("Fechar antes da resposta não reabre lista nem perde o centro existente", async (t) => {
  let resolve;
  const f = await setup(
    t,
    "novo-produto",
    () => new Promise((r) => (resolve = r)),
  );
  f.input.value = "Existente";
  f.input.click();
  f.w.document.body.click();
  resolve([{ descricao: "Outro" }]);
  await tick();
  assert(!f.list);
  assert.equal(f.input.value, "Existente");
});
test("Lista vazia, HTML como texto e validação required não são modificados pelo seletor", async (t) => {
  let rows = [];
  const f = await setup(t, "novo-produto", async () => rows);
  f.input.click();
  await tick();
  assert.match(f.list.textContent, /Nenhum centro disponível/);
  assert(f.input.required);
  assert(!f.input.readOnly);
  assert(!f.input.checkValidity());
  f.w.document.body.click();
  rows = [{ descricao: "<img src=x onerror=alert(1)>" }];
  f.input.click();
  await tick();
  assert.equal(f.list.querySelectorAll("img").length, 0);
  assert.equal(f.options[0].textContent, rows[0].descricao);
});
test("Teclado abre o dropdown sem modal e o Escape fecha; HTML publica assets com versão nova", async (t) => {
  const f = await setup(t);
  f.input.dispatchEvent(
    new f.w.KeyboardEvent("keydown", { key: "ArrowDown", cancelable: true }),
  );
  await tick();
  assert(f.list);
  f.input.dispatchEvent(new f.w.KeyboardEvent("keydown", { key: "Escape" }));
  assert(!f.list);
  for (const file of ["novo-produto", "editar-produto"]) {
    const html = read("frontend/item/" + file + ".html");
    assert(html.includes("centro-resultado-seletor.js?v=20261203-centros9"));
  }
  const css = read("frontend/components/centro-resultado-seletor.css");
  assert(!css.includes("dialog."));
  assert(!css.includes("position: fixed"));
});
