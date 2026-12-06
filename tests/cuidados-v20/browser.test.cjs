const CHROMIUM = process.env.PETHUB_CHROMIUM || "/usr/lib/chromium/chromium";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  path = require("node:path"),
  fs = require("node:fs"),
  express = require("express"),
  { preparar } = require("../planos-pacotes/fixture.cjs"),
  sharp = require("sharp");
test(
  "Chromium: modal responsivo, check-in/out, fotos, coluna lateral e HTML offline",
  {
    skip: !fs.existsSync(CHROMIUM)
      ? "Navegador não instalado; defina PETHUB_CHROMIUM para executar a validação visual"
      : false,
  },
  async (t) => {
    const { chromium } = require("playwright");
    const f = await preparar(t),
      { c } = await f.contratar(),
      link = await f.s.m.Vinculo.findOne({ where: { contrato_id: c.id } });
    const photo = await sharp({
      create: { width: 300, height: 220, channels: 3, background: "#ffcc88" },
    })
      .webp()
      .toBuffer();
    const save = f.s.midias.salvar;
    f.s.midias.salvar = async (emp, bytes, mod, opts) => {
      if (mod !== "pacotes-fotos") return save(emp, bytes, mod, opts);
      const ref =
        "/uploads/pacotes-fotos/" + require("crypto").randomUUID() + ".webp";
      f.armazenamento.set(emp + ":" + ref, { bytes, tipo: "image/webp" });
      return { url: ref };
    };
    f.app.use(express.static(path.resolve(__dirname, "../../frontend")));
    f.app.get("/cuidados-teste.html", (req, res) =>
      res
        .type("html")
        .send(
          `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/components/planos-pacotes/estilos.css"><style>body{font-family:Arial;background:#edf2f6;margin:0}.main-content{display:grid;grid-template-columns:1fr 300px;padding:25px;gap:20px}.sidebar-right>div{padding:15px;background:white;border:1px solid #ddd;margin-bottom:15px}</style></head><body><main class="main-content"><div>Agenda de teste</div><div class="sidebar-right"><div class="total-section">Financeiro</div><div class="professional-section">Profissional Responsável</div><div class="transport-section">Taxi Dog</div></div></main><script src="/components/planos-pacotes/ui.js"></script><script src="/components/planos-pacotes/atendimento.js"></script></body></html>`,
        ),
    );
    const browser = await chromium.launch({
      executablePath: CHROMIUM,
      headless: true,
      args: ["--no-sandbox"],
    });
    t.after(() => browser.close());
    const ctx = await browser.newContext({
        viewport: { width: 1920, height: 1080 },
        extraHTTPHeaders: { Authorization: "Bearer " + f.tokens[1] },
        acceptDownloads: true,
      }),
      page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => d.accept());
    await page.goto(f.origin + "/cuidados-teste.html");
    await page.evaluate(
      (id) => window.PacotesAtendimento.abrir(id),
      link.agendamento_id,
    );
    const modal = page.locator(".pp-care-modal"),
      checkin = modal.locator(".pp-care-checkin");
    await checkin
      .getByLabel("Observações", { exact: true })
      .fill("Chegou tranquilo");
    await checkin
      .locator("input[type=file]")
      .setInputFiles({
        name: "chegada.webp",
        mimeType: "image/webp",
        buffer: photo,
      });
    await checkin.getByText("1 fotos salvas.").waitFor();
    await checkin
      .getByRole("button", { name: "Confirmar chegada", exact: true })
      .click();
    await page
      .getByText("Check-in realizado · consultar ou complementar", {
        exact: true,
      })
      .waitFor();
    const sizes = [
      [1920, 1080],
      [1366, 768],
      [768, 1024],
      [390, 844],
    ];
    const dir = process.env.PETHUB_VISUAL_DIR;
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(100);
      const measures = await modal.evaluate((n) => {
        const b = n.getBoundingClientRect(),
          head = n.querySelector(".pp-modal-head").getBoundingClientRect(),
          foot = n.querySelector(".pp-care-footer").getBoundingClientRect(),
          cols = getComputedStyle(
            n.querySelector(".pp-care-evaluation"),
          ).gridTemplateColumns.split(" ").length;
        return {
          x: b.x,
          right: b.right,
          top: b.top,
          bottom: b.bottom,
          client: n.clientWidth,
          scroll: n.scrollWidth,
          head: head.top,
          foot: foot.bottom,
          cols,
        };
      });
      assert.ok(
        measures.x >= 0 && measures.right <= width + 1,
        JSON.stringify(measures),
      );
      assert.ok(measures.scroll <= measures.client + 1);
      assert.ok(measures.bottom <= height + 1);
      assert.ok(measures.head >= 0);
      assert.ok(measures.foot <= height + 1, JSON.stringify(measures));
      assert.equal(measures.cols, width > 1000 ? 4 : width > 600 ? 2 : 1);
      if (dir) {
        fs.mkdirSync(dir, { recursive: true });
        await page.screenshot({
          path: path.join(dir, "modal-" + width + ".png"),
        });
      }
    }
    await page.setViewportSize({ width: 1366, height: 768 });
    const out = modal.locator(".pp-care-checkout");
    await out.getByLabel("Banho realizado", { exact: true }).check();
    await out.getByLabel("Escovação", { exact: true }).check();
    await out.getByLabel("Pelagem", { exact: true }).fill("Limpa e hidratada");
    await out
      .getByLabel("Observações", { exact: true })
      .fill("Banho realizado com cuidado.");
    await out
      .locator("input[type=file]")
      .setInputFiles({
        name: "saida.webp",
        mimeType: "image/webp",
        buffer: photo,
      });
    await out.getByText("1 fotos salvas.").waitFor();
    await modal
      .getByRole("button", { name: "Confirmar finalização", exact: true })
      .click();
    await page
      .getByRole("button", {
        name: "Visualizar / baixar relatório",
        exact: true,
      })
      .waitFor();
    const a = await f.s.m.Atendimento.findOne({
      where: { agendamento_id: link.agendamento_id },
    });
    assert.equal(a.estado, "concluido");
    assert.equal(await f.s.m.Consumo.count(), 1);
    await page
      .getByRole("button", {
        name: "Visualizar / baixar relatório",
        exact: true,
      })
      .click();
    await page.locator(".pp-report-modal iframe").waitFor();
    await page
      .frameLocator(".pp-report-modal iframe")
      .getByText("Serviços e cuidados realizados", { exact: true })
      .waitFor();
    const frame = page.frameLocator(".pp-report-modal iframe");
    assert.equal(await frame.locator("script").count(), 0);
    assert.equal(await frame.locator("img").count(), 2);
    const downloadPromise = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Baixar HTML", exact: true })
      .click();
    const download = await downloadPromise;
    const filename = await download.path();
    const offline = await fs.promises.readFile(filename, "utf8");
    assert.ok(!offline.includes("/uploads/"));
    assert.match(offline, /data:image/);
    const countBefore = await f.s.m.Consumo.count(),
      queueBefore = await f.s.m.Saida.count();
    const pdfPromise = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Exportar PDF", exact: true })
      .click();
    const pdf = await pdfPromise;
    assert.equal(
      (await fs.promises.readFile(await pdf.path())).subarray(0, 5).toString(),
      "%PDF-",
    );
    await ctx.setOffline(true);
    const offlinePage = await ctx.newPage();
    await offlinePage.goto("file://" + filename);
    assert.equal(
      await offlinePage
        .locator("img")
        .evaluateAll((xs) => xs.every((x) => x.complete && x.naturalWidth > 0)),
      true,
    );
    assert.equal(await offlinePage.locator("script").count(), 0);
    await offlinePage.close();
    await ctx.setOffline(false);
    assert.equal(await f.s.m.Consumo.count(), countBefore);
    assert.equal(await f.s.m.Saida.count(), queueBefore);
    // Executa o reposicionamento contra a mesma API e os mesmos seletores da página real.
    await page.goto(
      f.origin + "/cuidados-teste.html?id=" + link.agendamento_id,
    );
    await page.evaluate(() =>
      history.replaceState(
        null,
        "",
        "/agendamento-detalhes.html" + location.search,
      ),
    );
    await page.addScriptTag({
      url: f.origin + "/components/planos-pacotes/integracoes.js",
    });
    await page.locator("#pp-care-sidebar").waitFor();
    assert.deepEqual(
      await page
        .locator(".sidebar-right")
        .evaluate((n) => [...n.children].map((c) => c.id || c.className)),
      [
        "total-section",
        "pp-care-sidebar",
        "professional-section",
        "transport-section",
      ],
    );
    assert.equal(
      await page
        .locator("#pp-care-sidebar")
        .getByText("Visualizar relatório", { exact: true })
        .count(),
      1,
    );
    assert.deepEqual(errors, []);
    await ctx.close();
  },
);
