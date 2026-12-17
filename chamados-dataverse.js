// Conexão do painel de Chamados TI com o Dataverse (CSC Prod).
// A equipe de TI entra com a conta Microsoft (MSAL) e o painel lê/grava a tabela crf9e_solicitacaochamado
// direto na Web API do Dataverse. Sem configuração (clientId vazio) ou com ?demo=1 na URL, o painel
// usa dados de exemplo só na memória, para testar as telas.
(() => {
  const cfg = window.APP_CONFIG?.dataverse || {};
  const forcarDemo = new URLSearchParams(location.search).has("demo");
  const ENTITY = "crf9e_solicitacaochamados";
  const ID = "crf9e_solicitacaochamadoid";
  const CAMPOS = [
    ID, "crf9e_numerochamado", "crf9e_titulo", "crf9e_tipo", "crf9e_categoria", "crf9e_descricao",
    "crf9e_dataocorrencia", "crf9e_prioridade", "crf9e_impacto", "crf9e_frequencia", "crf9e_sistemaafetado",
    "crf9e_querconversar", "crf9e_dataconversa", "crf9e_dataconversafim", "crf9e_formatoconversa",
    "crf9e_status", "crf9e_responsavel", "crf9e_respostati", "crf9e_mensagensusuario", "crf9e_observacaointerna", "crf9e_dataresolucao",
    "crf9e_avaliacao", "crf9e_comentarioavaliacao", "crf9e_origem", "crf9e_anexo_name", "crf9e_telefone",
    "createdon", "modifiedon",
  ];
  const EXPAND = "crf9e_Solicitante($select=fullname,firstname,lastname,emailaddress1,telephone1,mobilephone)";

  const configurado = Boolean(cfg.url && cfg.clientId && cfg.tenantId && window.msal);
  const api = { mode: configurado && !forcarDemo ? "dataverse" : "demo", ENTITY, ID };

  /* ---------- Dataverse + MSAL ---------- */
  if (api.mode === "dataverse") {
    const base = cfg.url.replace(/\/+$/, "");
    const scopes = [base + "/user_impersonation"];
    const pasta = location.pathname.replace(/[^/]*$/, "");
    const app = new msal.PublicClientApplication({
      auth: {
        clientId: cfg.clientId,
        authority: "https://login.microsoftonline.com/" + cfg.tenantId,
        redirectUri: location.origin + pasta + "auth-redirect.html",
      },
      cache: { cacheLocation: "localStorage" },
    });
    const pronto = (app.initialize ? app.initialize() : Promise.resolve()).then(() => app.handleRedirectPromise?.()).catch(() => null);

    const conta = () => app.getActiveAccount() || app.getAllAccounts()[0] || null;

    async function token(interativo) {
      await pronto;
      let account = conta();
      if (account) {
        try {
          const r = await app.acquireTokenSilent({ scopes, account });
          return r.accessToken;
        } catch (e) {
          if (!interativo) throw Object.assign(new Error("Entre com a conta Microsoft para ver os chamados."), { precisaLogin: true });
        }
      } else if (!interativo) {
        throw Object.assign(new Error("Entre com a conta Microsoft para ver os chamados."), { precisaLogin: true });
      }
      const r = account
        ? await app.acquireTokenPopup({ scopes, account })
        : await app.loginPopup({ scopes, prompt: "select_account" });
      app.setActiveAccount(r.account);
      if (r.accessToken) return r.accessToken;
      return (await app.acquireTokenSilent({ scopes, account: r.account })).accessToken;
    }

    async function req(caminho, opcoes = {}) {
      const t = await token(false);
      const resp = await fetch(caminho.startsWith("http") ? caminho : base + "/api/data/v9.2/" + caminho, {
        ...opcoes,
        headers: {
          Authorization: "Bearer " + t,
          Accept: "application/json",
          "OData-MaxVersion": "4.0",
          "OData-Version": "4.0",
          ...(opcoes.body ? { "Content-Type": "application/json; charset=utf-8" } : {}),
          ...(opcoes.headers || {}),
        },
      });
      if (!resp.ok) {
        let msg = resp.status + " " + resp.statusText;
        try { msg = (await resp.json()).error?.message || msg; } catch (_) {}
        if (resp.status === 401 || resp.status === 403) msg = "Sem permissão no Dataverse (" + msg + "). Peça ao admin um perfil de segurança com acesso à tabela de chamados.";
        throw new Error(msg);
      }
      return resp;
    }

    api.conectado = () => Boolean(conta());
    api.usuario = () => conta()?.username || "";
    api.conectar = () => token(true);
    api.sair = async () => { await pronto; const a = conta(); if (a) await app.logoutPopup({ account: a }).catch(() => {}); };

    api.listar = async () => {
      let url = `${ENTITY}?$select=${CAMPOS.join(",")}&$expand=${EXPAND}&$orderby=createdon desc`;
      const todos = [];
      while (url) {
        const r = await req(url, { headers: { Prefer: "odata.maxpagesize=500" } });
        const j = await r.json();
        todos.push(...(j.value || []));
        url = j["@odata.nextLink"] || "";
      }
      return todos;
    };
    api.obter = async (id) => (await req(`${ENTITY}(${id})?$select=${CAMPOS.join(",")}&$expand=${EXPAND}`)).json();
    api.atualizar = async (id, dados) => {
      // If-Match: * impede que o PATCH crie um registro novo se o chamado tiver sido excluído.
      await req(`${ENTITY}(${id})`, { method: "PATCH", body: JSON.stringify(dados), headers: { "If-Match": "*" } });
    };
    api.baixarAnexo = async (id, nome) => {
      const r = await req(`${ENTITY}(${id})/crf9e_anexo/$value`);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await r.blob());
      a.download = nome || "anexo";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    };
    return void (window.ChamadosApi = api);
  }

  /* ---------- Modo demonstração (dados de exemplo, só na memória) ---------- */
  const H = 36e5;
  const agora = Date.now();
  const iso = (ms) => new Date(ms).toISOString();
  const pessoas = [
    ["Ana Souza", "ana.souza@exemplo.com"], ["Bruno Lima", "bruno.lima@exemplo.com"],
    ["Carla Dias", "carla.dias@exemplo.com"], ["Diego Alves", "diego.alves@exemplo.com"],
    ["Elisa Prado", "elisa.prado@exemplo.com"], ["Fábio Rocha", "fabio.rocha@exemplo.com"],
    ["Gabriela Melo", "gabriela.melo@exemplo.com"], ["Henrique Costa", "henrique.costa@exemplo.com"],
  ];
  const equipe = Object.values(window.ASSET_ALLOWED_USERS || { a: "David", b: "Matheus" });
  const exemplos = [
    ["Outlook não abre depois da atualização", 0, 2, 2, "Outlook"],
    ["Sem acesso à pasta do Financeiro no SharePoint", 5, 9, 1, "SharePoint"],
    ["Impressora do 2º andar imprimindo manchado", 3, 4, 1, "HP LaserJet 2º andar"],
    ["Teams cai no meio das reuniões", 0, 3, 2, "Teams"],
    ["Notebook muito lento para ligar", 3, 0, 1, "Dell Latitude"],
    ["Sugestão: atalho para o Portal CSC no Teams", 2, 6, 0, "Portal CSC"],
    ["Wi-Fi da sala de reunião caindo", 0, 1, 3, "Rede"],
    ["Trocar senha do sistema de faturamento", 5, 8, 2, ""],
    ["Relatório de comissões não atualiza no Power BI", 0, 7, 2, "Power BI"],
    ["Instalar o Adobe Reader", 6, 0, 0, ""],
    ["Celular corporativo não recebe e-mail", 0, 5, 1, "Samsung A54"],
    ["Quero entender como usar o OneDrive", 4, 9, 0, "OneDrive"],
    ["Conversa sobre automação de planilhas", 7, 10, 1, ""],
    ["Monitor extra para a mesa 12", 6, 0, 0, "Monitor LG"],
    ["Erro ao anexar nota no Portal CSC", 0, 6, 3, "Portal CSC"],
    ["Atendimento demorou muito no último chamado", 1, 10, 1, ""],
    ["Mouse sem fio parou", 6, 0, 0, ""],
    ["Liberar acesso ao Power BI de vendas", 5, 7, 1, "Power BI"],
    ["VPN não conecta em casa", 0, 1, 2, "VPN"],
    ["Ajustar assinatura do e-mail", 3, 2, 0, "Outlook"],
    ["Marcar conversa: novo fluxo de aprovação", 7, 6, 1, "Portal CSC"],
    ["Planilha compartilhada travando", 0, 9, 1, "Excel"],
    ["Ramal não toca", 0, 5, 1, "Telefonia"],
    ["Pedir acesso ao Teams do projeto Solar", 5, 3, 0, "Teams"],
    ["Notebook novo para colaborador que entra segunda", 6, 0, 2, ""],
    ["Tela azul ao conectar na dock", 0, 0, 2, "Dock USB-C"],
  ];
  // status por índice: 0 Aberto, 1 Em análise, 2 Em atendimento, 3 Aguardando, 4 Conversa agendada, 5 Resolvido, 6 Cancelado
  const plano = [0, 2, 1, 0, 5, 5, 2, 5, 0, 5, 3, 5, 0, 5, 1, 5, 5, 2, 0, 5, 4, 5, 6, 5, 0, 2];
  const fmt = (ms) => new Date(ms).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  const proxDiaUtil = (dias, h, m = 0) => {
    const d = new Date(); d.setDate(d.getDate() + dias);
    while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
    d.setHours(h, m, 0, 0); return d.getTime();
  };
  const dados = exemplos.map(([titulo, tipo, cat, imp, sistema], i) => {
    const st = plano[i];
    const criado = st === 5 || st === 6 ? agora - (i * 19 + (i % 3) * 7 + 2) * H : agora - (i * 2.5 + (i % 4) * 3 + 1) * H;
    const [nome, email] = pessoas[i % pessoas.length];
    const pri = st === 0 && i % 4 === 0 ? null : [1, 2, 0, 3, 1, 2][i % 6];
    const resp = st === 0 ? (i % 3 === 0 ? equipe[0] : "") : equipe[i % equipe.length];
    const reuniao = tipo === 7 || [1, 4, 6, 12, 14].includes(i);
    const ini = reuniao ? proxDiaUtil(i % 4, 9 + (i % 6), i % 2 ? 30 : 0) : null;
    const fim = reuniao ? ini + (i % 2 ? 30 : 180) * 6e4 : null;
    const resolvido = st === 5 ? criado + (4 + (i % 9) * 6) * H : null;
    return {
      [ID]: "demo-" + (1000 + i),
      crf9e_numerochamado: "CH-" + String(120 - i).padStart(5, "0"),
      crf9e_titulo: titulo,
      crf9e_tipo: 223870000 + tipo,
      crf9e_categoria: 223870000 + cat,
      crf9e_descricao: "Descrição de exemplo do chamado: " + titulo.toLowerCase() + ". Já tentei reiniciar e não resolveu.",
      crf9e_dataocorrencia: iso(criado - 2 * H),
      crf9e_prioridade: pri === null ? null : 223870000 + pri,
      crf9e_impacto: 223870000 + Math.min(imp, 2),
      crf9e_frequencia: 223870000 + (i % 3),
      crf9e_sistemaafetado: sistema,
      crf9e_querconversar: reuniao,
      crf9e_dataconversa: ini ? iso(ini) : null,
      crf9e_dataconversafim: fim ? iso(fim) : null,
      crf9e_formatoconversa: reuniao ? 223870000 : null,
      crf9e_status: 223870000 + st,
      crf9e_responsavel: resp,
      crf9e_respostati: st >= 2 && st !== 6 ? `${fmt(criado + 3 * H)} · ${resp || equipe[0]}\nRecebemos seu chamado e já estamos analisando.` : null,
      crf9e_mensagensusuario: st === 2 && i % 2 === 0 ? `${fmt(criado + 5 * H)} · ${nome}\nSegue o print que vocês pediram. Continua acontecendo.` : null,
      crf9e_observacaointerna: st >= 1 ? `${fmt(criado + 2 * H)} · ${resp || equipe[0]}\nStatus: Aberto → ${["Aberto", "Em análise", "Em atendimento", "Aguardando você", "Conversa agendada", "Resolvido", "Cancelado"][st]}` : null,
      crf9e_dataresolucao: resolvido ? iso(resolvido) : null,
      crf9e_avaliacao: st === 5 && i % 2 ? 3 + (i % 3) : null,
      crf9e_comentarioavaliacao: st === 5 && i % 4 === 1 ? "Resolveram rápido, obrigado!" : null,
      crf9e_origem: i % 5 === 2 ? 223870001 : 223870000,
      crf9e_anexo_name: i % 6 === 0 ? "print-erro.png" : null,
      crf9e_telefone: null,
      createdon: iso(criado),
      modifiedon: iso(resolvido || criado + H),
      crf9e_Solicitante: { fullname: nome, emailaddress1: email },
    };
  });
  const atraso = (ms) => new Promise((r) => setTimeout(r, ms));
  api.conectado = () => true;
  api.usuario = () => "modo demonstração";
  api.conectar = async () => true;
  api.sair = async () => {};
  api.listar = async () => { await atraso(250); return JSON.parse(JSON.stringify(dados)); };
  api.obter = async (id) => JSON.parse(JSON.stringify(dados.find((d) => d[ID] === id)));
  api.atualizar = async (id, patch) => {
    await atraso(150);
    const d = dados.find((x) => x[ID] === id);
    if (!d) throw new Error("Chamado não encontrado.");
    Object.assign(d, patch, { modifiedon: iso(Date.now()) });
  };
  api.baixarAnexo = async () => { throw new Error("No modo demonstração não há anexos de verdade."); };
  window.ChamadosApi = api;
})();
