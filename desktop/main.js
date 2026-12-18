// Versão desktop (.exe) do Inventário TI.
// O site é lido da pasta "Inventario TI - publicado" do OneDrive (sincronizada em cada computador) e
// servido em http://127.0.0.1:5501. Para publicar uma versão nova: node desktop/publicar.mjs.
// O OneDrive leva os arquivos para os outros computadores e o programa avisa que há versão nova.
// Sem a pasta (ou sem o index.html nela), abre a cópia do site que vai dentro do .exe.
// O endereço fixo 127.0.0.1:5501 é um dos liberados no login Microsoft (registro do app no Entra ID),
// e o Firebase aceita "127.0.0.1" por padrão.
const { app, BrowserWindow, shell, dialog, Menu, session } = require("electron");
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const SITE = require("./arquivos-site.json");

// Avisos do Windows (chamado novo / usuário respondeu): o Windows só mostra a notificação
// se o programa tiver um AppUserModelID e um atalho no menu Iniciar com o mesmo ID.
const APP_ID = "br.com.netz.inventarioti";
if (process.platform === "win32") app.setAppUserModelId(APP_ID);
function garantirAtalhoIniciar() {
  if (process.platform !== "win32") return;
  try {
    const exe = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath; // .exe portátil: caminho do arquivo que a pessoa abriu
    const lnk = path.join(app.getPath("appData"), "Microsoft", "Windows", "Start Menu", "Programs", "Inventário TI.lnk");
    shell.writeShortcutLink(lnk, fs.existsSync(lnk) ? "update" : "create", { target: exe, appUserModelId: APP_ID, description: "Inventário TI" });
  } catch (_) {}
}

// O Electron põe o nome do programa ("InventárioTI/1.0.0") na identificação do navegador (User-Agent) e
// manda o "á" como um byte que não é UTF-8 válido. O Supabase responde 500 "Something went wrong" a
// qualquer pedido assim. Por isso a identificação fica só com letras sem acento.
app.userAgentFallback = app.userAgentFallback
  .normalize("NFD")
  .replace(/[̀-ͯ]/g, "")
  .replace(/[^\x20-\x7E]/g, "");

const PORTA = 5501;
const ORIGEM = `http://127.0.0.1:${PORTA}`;
const COPIA_INTERNA = path.join(__dirname, "..");
const ARQUIVOS = new Set(SITE.arquivos); // nunca serve .env ou outros arquivos
const TIPOS = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
};

/* ---------- onde está o site ---------- */
const arqConfig = () => path.join(app.getPath("userData"), "config.json");
function lerConfig() {
  try { return JSON.parse(fs.readFileSync(arqConfig(), "utf8")); } catch (_) { return {}; }
}
function salvarConfig(c) {
  fs.mkdirSync(path.dirname(arqConfig()), { recursive: true });
  fs.writeFileSync(arqConfig(), JSON.stringify(c, null, 2));
}
const temSite = (p) => {
  try { return Boolean(p) && fs.existsSync(path.join(p, "index.html")); } catch (_) { return false; }
};
function pastaOneDrive() {
  const escolhida = lerConfig().pastaSite;
  if (temSite(escolhida)) return escolhida;
  const raizes = [process.env.OneDriveCommercial, process.env.OneDrive, path.join(os.homedir(), "OneDrive - Santorini")].filter(Boolean);
  for (const r of raizes) {
    const p = path.join(r, SITE.pastaPublicacao);
    if (temSite(p)) return p;
  }
  return null;
}
let raiz = COPIA_INTERNA;
let fonte = "interna";

function lerVersao() {
  try { return JSON.parse(fs.readFileSync(path.join(raiz, "versao.json"), "utf8")); } catch (_) { return null; }
}

/* ---------- servidor local ---------- */
function iniciarServidor() {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      const nome = decodeURIComponent(new URL(req.url, ORIGEM).pathname).replace(/^\/+/, "") || "index.html";
      if (!ARQUIVOS.has(nome)) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        return res.end("Não encontrado");
      }
      // se faltar algum arquivo na pasta do OneDrive (sincronização pela metade), usa o da cópia interna
      const lerDe = (base, alternativa) =>
        fs.readFile(path.join(base, nome), (err, dados) => {
          if (err) {
            if (alternativa) return lerDe(alternativa, null);
            res.writeHead(500);
            return res.end();
          }
          res.writeHead(200, { "Content-Type": TIPOS[path.extname(nome)] || "application/octet-stream", "Cache-Control": "no-store" });
          res.end(dados);
        });
      lerDe(raiz, raiz !== COPIA_INTERNA ? COPIA_INTERNA : null);
    });
    srv.once("error", reject);
    srv.listen(PORTA, "127.0.0.1", () => resolve(srv));
  });
}

/* ---------- aviso de versão nova ---------- */
let janela = null;
let vigia = null;
let versaoCarregada = null;
function avisarVersaoNova(v) {
  if (!janela || janela.isDestroyed()) return;
  const quando = v?.publicadoEm ? new Date(v.publicadoEm).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "";
  const js = `(() => {
    document.getElementById("avisoVersaoNova")?.remove();
    const d = document.createElement("div");
    d.id = "avisoVersaoNova";
    d.style.cssText = "position:fixed;right:20px;bottom:20px;z-index:2000;display:flex;gap:12px;align-items:center;padding:12px 16px;border-radius:12px;background:var(--card,#fff);color:var(--tx,#1b2033);border:1px solid var(--ac,#5b5bf0);box-shadow:0 8px 30px rgba(0,0,0,.25);font:600 14px/1.4 Inter,system-ui,sans-serif";
    const t = document.createElement("span");
    t.textContent = ${JSON.stringify("Nova versão do Inventário disponível" + (quando ? " (" + quando + ")" : ""))};
    d.append(t);
    const b = document.createElement("button");
    b.textContent = "Recarregar";
    b.className = "btn pri";
    b.onclick = () => location.reload();
    const x = document.createElement("button");
    x.textContent = "Depois";
    x.className = "btn";
    x.onclick = () => d.remove();
    d.append(b, x);
    document.body.append(d);
  })();`;
  janela.webContents.executeJavaScript(js).catch(() => {});
}
function vigiarPasta() {
  if (fonte !== "onedrive") return;
  let t = null;
  try {
    // o publicar grava o versao.json por último; quando ele muda, a versão nova chegou inteira
    vigia = fs.watch(raiz, (_tipo, arquivo) => {
      if (arquivo && arquivo !== "versao.json") return;
      clearTimeout(t);
      t = setTimeout(() => {
        const v = lerVersao();
        if (v && v.publicadoEm !== versaoCarregada) avisarVersaoNova(v);
      }, 2000);
    });
  } catch (_) {}
}

/* ---------- janela ---------- */
const ehDoSite = (url) => url.startsWith(ORIGEM);
const abrirFora = (url) => /^mailto:/i.test(url) || /^https:\/\/teams\.microsoft\.com\/l\//i.test(url) || /^msteams:/i.test(url);
const ehLoginMicrosoft = (url) => /^https:\/\/(login\.microsoftonline\.com|login\.microsoft\.com|login\.live\.com)\//i.test(url);

function titulo() {
  const v = lerVersao();
  const quando = v?.publicadoEm ? " · versão de " + new Date(v.publicadoEm).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "";
  return fonte === "onedrive" ? "Inventário TI" + quando : "Inventário TI (cópia interna: a pasta do OneDrive não foi encontrada)";
}

function criarJanela() {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: titulo(),
    autoHideMenuBar: true,
    backgroundColor: "#f4f6fb",
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  // o painel põe "(N) " no título quando chega chamado novo com a janela em segundo plano: repete na barra de tarefas e pisca
  win.on("page-title-updated", (e, t) => {
    e.preventDefault();
    const m = /^\((\d+)\)\s/.exec(t || "");
    win.setTitle(m ? `(${m[1]}) ${titulo()}` : titulo());
    if (m && !win.isFocused()) win.flashFrame(true);
  });
  win.on("focus", () => win.flashFrame(false));
  win.webContents.on("did-finish-load", () => {
    versaoCarregada = lerVersao()?.publicadoEm || null;
    win.setTitle(titulo());
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    // about:blank: o painel abre a janela antes e depois manda para o Teams; o login Microsoft usa popup.
    if (url === "about:blank" || ehDoSite(url) || ehLoginMicrosoft(url)) {
      return { action: "allow", overrideBrowserWindowOptions: { width: 520, height: 680, autoHideMenuBar: true } };
    }
    shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("did-create-window", (filho) => {
    const desviar = (e, url) => {
      if (abrirFora(url)) {
        e.preventDefault();
        shell.openExternal(url);
        filho.close();
      }
    };
    filho.webContents.on("will-navigate", desviar);
    filho.webContents.on("will-redirect", desviar);
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!ehDoSite(url)) {
      e.preventDefault();
      shell.openExternal(url);
    }
  });
  win.loadURL(ORIGEM + "/index.html");
  return win;
}

async function escolherPasta() {
  const r = await dialog.showOpenDialog(janela, {
    title: `Escolha a pasta "${SITE.pastaPublicacao}" do OneDrive`,
    properties: ["openDirectory"],
  });
  if (r.canceled || !r.filePaths[0]) return;
  if (!temSite(r.filePaths[0])) {
    return dialog.showMessageBox(janela, { type: "warning", message: "Essa pasta não tem o site (index.html). Escolha a pasta publicada do Inventário." });
  }
  salvarConfig({ ...lerConfig(), pastaSite: r.filePaths[0] });
  raiz = r.filePaths[0];
  fonte = "onedrive";
  vigia?.close();
  vigiarPasta();
  janela.reload();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (janela) {
      if (janela.isMinimized()) janela.restore();
      janela.focus();
    }
  });
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: "Exibir", submenu: [{ role: "reload", label: "Recarregar" }, { role: "forceReload", label: "Recarregar tudo" }, { type: "separator" }, { role: "zoomIn", label: "Aumentar" }, { role: "zoomOut", label: "Diminuir" }, { role: "resetZoom", label: "Tamanho normal" }, { type: "separator" }, { role: "toggleDevTools", label: "Ferramentas do desenvolvedor" }] },
      { label: "Site", submenu: [
        { label: "Escolher pasta do site no OneDrive…", click: escolherPasta },
        { label: "Abrir pasta do site", click: () => shell.openPath(raiz) },
      ] },
    ]));
    const p = pastaOneDrive();
    if (p) { raiz = p; fonte = "onedrive"; }
    try {
      await iniciarServidor();
    } catch (e) {
      dialog.showErrorBox(
        "Inventário TI",
        e.code === "EADDRINUSE"
          ? `A porta ${PORTA} já está em uso (provavelmente o Live Server do VS Code). Feche-o e abra o programa de novo.`
          : "Não foi possível iniciar o programa: " + e.message,
      );
      return app.quit();
    }
    await session.defaultSession.clearCache().catch(() => {});
    garantirAtalhoIniciar();
    janela = criarJanela();
    vigiarPasta();
  });
  app.on("window-all-closed", () => app.quit());
}
