// Painel de Chamados TI: Dashboard, Solicitações (fila de atendimento) e Reuniões.
// Usa os helpers do app.js ($, esc, dlg, toast, actorName, PAL) e a conexão de chamados-dataverse.js.
(() => {
  const api = window.ChamadosApi;
  if (!api) return;

  /* ---------- valores das escolhas (iguais aos do Dataverse e da página do portal) ---------- */
  const P = 223870000;
  const lista = (nomes) => Object.fromEntries(nomes.map((n, i) => [P + i, n]));
  const TIPOS = lista(["Problema / erro", "Reclamação", "Melhoria / sugestão", "Precisa de ajuste", "Dúvida", "Acesso / senha", "Equipamento / programa", "Marcar conversa"]);
  const CATEGORIAS = lista(["Computador / notebook", "Internet / rede / Wi-Fi", "E-mail / Outlook", "Teams", "Impressora", "Celular / telefonia", "Portal CSC / sistemas internos", "Power BI / relatórios", "Acessos e senhas", "SharePoint / OneDrive", "Outro"]);
  const PRIORIDADES = lista(["Baixa", "Média", "Alta", "Urgente"]);
  const IMPACTOS = lista(["Só eu", "Minha equipe", "A empresa toda"]);
  const FREQUENCIAS = lista(["Aconteceu uma vez", "Às vezes", "Sempre / o tempo todo"]);
  const FORMATOS = lista(["Reunião no Teams", "Presencial", "Ligação"]);
  const ORIGENS = lista(["Portal", "Teams"]);
  const STATUS = lista(["Aberto", "Em análise", "Em atendimento", "Aguardando usuário", "Conversa agendada", "Resolvido", "Cancelado"]);
  const ST = { ABERTO: P, ANALISE: P + 1, ATENDIMENTO: P + 2, AGUARDANDO: P + 3, AGENDADA: P + 4, RESOLVIDO: P + 5, CANCELADO: P + 6 };
  const ST_CLS = { [P]: "st-aberto", [P + 1]: "st-analise", [P + 2]: "st-atendimento", [P + 3]: "st-aguardando", [P + 4]: "st-agendada", [P + 5]: "st-resolvido", [P + 6]: "st-cancelado" };
  const PRI_CLS = { [P]: "pri-baixa", [P + 1]: "pri-media", [P + 2]: "pri-alta", [P + 3]: "pri-urgente" };
  const PRI_RANK = { [P + 3]: 4, [P + 2]: 3, [P + 1]: 2, [P]: 1 };

  // Prazo de solução (SLA) por prioridade, em horas corridas. Sem prioridade conta como Média.
  const SLA_HORAS = { [P + 3]: 4, [P + 2]: 24, [P + 1]: 72, [P]: 120 };
  const SLA_PADRAO = 72;
  const H = 36e5, MIN = 6e4;
  const DIA_INI = 8, DIA_FIM = 18; // agenda de reuniões das 08h às 18h
  const RESPOSTAS_PRONTAS = [
    ["Recebido", "Olá! Recebemos seu chamado e já estamos analisando. Avisamos por aqui assim que tivermos novidades."],
    ["Reiniciar e testar", "Pode reiniciar o computador e testar de novo? Se continuar, responda neste chamado que seguimos daqui."],
    ["Mais detalhes", "Para seguir, precisamos de mais detalhes: pode mandar um print da mensagem de erro e dizer em que tela aconteceu?"],
    ["Acesso liberado", "Acesso liberado! Saia e entre de novo no sistema para a permissão valer."],
    ["Em andamento", "Estamos trabalhando no seu chamado. Assim que terminarmos, avisamos por aqui."],
    ["Resolvido", "Resolvido! Se voltar a acontecer, abra um novo chamado citando este número."],
    ["Fora do escopo", "Esse pedido não é atendido pela TI. Encaminhe para a área responsável, por favor."],
  ];

  /* ---------- estado ---------- */
  let T = [];
  let carregado = false, carregando = false, erro = null, ultimaCarga = null, timer = null;
  const vistosKey = "ch-vistos";
  let vistos = new Set();
  try { vistos = new Set(JSON.parse(localStorage.getItem(vistosKey) || "[]")); } catch (_) {}
  const flt = { v: "todos", q: "", tipo: "", cat: "", pri: "", resp: "", orig: "", de: "", ate: "", enc: "30" };
    const SEL = new Set();
  let visiveis = [];
  let periodo = 30;
  let chCharts = [];
  let reuView = "pendentes";
  let semana = segunda(new Date());
  const rascunhos = {};
  let modalId = null, modalModo = "resposta";

  const me = () => (typeof actorName === "function" ? actorName() : "TI");
  const equipe = () => [...new Set([...Object.values(window.ASSET_ALLOWED_USERS || {}), ...T.map((t) => t.resp).filter(Boolean)])].sort();

  /* ---------- formatação ---------- */
  const d2 = (n) => String(n).padStart(2, "0");
  const carimbo = (d = new Date()) => `${d2(d.getDate())}/${d2(d.getMonth() + 1)}/${d.getFullYear()} ${d2(d.getHours())}:${d2(d.getMinutes())}`;
  const fdt = (d) => (d ? d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—");
  const fdia = (d) => d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });
  const hm = (d) => `${d2(d.getHours())}:${d2(d.getMinutes())}`;
  const ymd = (d) => `${d.getFullYear()}-${d2(d.getMonth() + 1)}-${d2(d.getDate())}`;
  const dt = (v) => (v ? new Date(v) : null);
  function dur(ms) {
    const m = Math.round(ms / MIN);
    if (m < 60) return m + " min";
    const h = Math.round(m / 60);
    if (h < 48) return h + " h";
    return Math.round(h / 24) + " d";
  }
  function rel(d) {
    if (!d) return "—";
    const ms = Date.now() - d;
    if (ms < MIN) return "agora";
    if (ms < 30 * 864e5) return "há " + dur(ms);
    return d.toLocaleDateString("pt-BR");
  }
  function segunda(d) {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
    return x;
  }
  const estrelas = (n) => (n ? "★".repeat(n) + "☆".repeat(5 - n) : "");
  const opcoes = (obj, vazio, sel) => (vazio != null ? `<option value="">${esc(vazio)}</option>` : "") + Object.entries(obj).map(([v, l]) => `<option value="${v}" ${String(sel) === String(v) ? "selected" : ""}>${esc(l)}</option>`).join("");

  /* ---------- modelo ---------- */
  // o Dataverse pode montar o nome completo como "Sobrenome, Nome"; aqui fica sempre "Nome Sobrenome"
  function nomePessoa(c) {
    const n = [c.firstname, c.lastname].map((x) => String(x || "").trim()).filter(Boolean).join(" ");
    if (n) return n;
    const f = String(c.fullname || "").trim();
    const m = f.match(/^([^,]+),\s*(.+)$/);
    return m ? `${m[2]} ${m[1]}` : f || "—";
  }
  function norm(r) {
    const sol = r.crf9e_Solicitante || {};
    const t = {
      id: r[api.ID],
      numero: r.crf9e_numerochamado || "—",
      titulo: r.crf9e_titulo || "(sem assunto)",
      tipo: r.crf9e_tipo, cat: r.crf9e_categoria, pri: r.crf9e_prioridade ?? null,
      desc: r.crf9e_descricao || "",
      ocorrencia: dt(r.crf9e_dataocorrencia),
      impacto: IMPACTOS[r.crf9e_impacto] || "—",
      freq: FREQUENCIAS[r.crf9e_frequencia] || "—",
      sistema: r.crf9e_sistemaafetado || "",
      querConversar: Boolean(r.crf9e_querconversar),
      reuIni: dt(r.crf9e_dataconversa), reuFim: dt(r.crf9e_dataconversafim),
      formato: r.crf9e_formatoconversa ?? null,
      status: r.crf9e_status ?? ST.ABERTO,
      origem: ORIGENS[r.crf9e_origem] || "Portal",
      resp: String(r.crf9e_responsavel || "").trim(),
      resposta: r.crf9e_respostati || "",
      msgUsuario: r.crf9e_mensagensusuario || "", // respostas do usuário pelo portal (coluna própria)
      notas: r.crf9e_observacaointerna || "",
      resolvidoEm: dt(r.crf9e_dataresolucao),
      avaliacao: r.crf9e_avaliacao || null,
      comentarioAval: r.crf9e_comentarioavaliacao || "",
      anexo: r.crf9e_anexo_name || "",
      telefone: r.crf9e_telefone || sol.mobilephone || sol.telephone1 || "",
      criado: dt(r.createdon) || new Date(), modificado: dt(r.modifiedon),
      sol: { nome: nomePessoa(sol), email: sol.emailaddress1 || "" },
    };
    t.aberto = t.status !== ST.RESOLVIDO && t.status !== ST.CANCELADO;
    // "usuário respondeu": a mensagem mais nova dele é mais recente que a última resposta da TI
    const ultUser = lerEntradas(t.msgUsuario, "user")[0]?.d, ultTi = lerEntradas(t.resposta, "resp")[0]?.d;
    t.ultimaMsgUsuario = ultUser || null;
    t.respondeu = t.aberto && Boolean(ultUser) && (!ultTi || ultUser > ultTi);
    // reunião feita: o histórico interno tem "Reunião: realizada" mais novo que o último "Reunião: confirmada" (reagendar desfaz)
    const notasEv = lerEntradas(t.notas, "nota"), achar = (txt) => notasEv.find((e) => e.linhas.some((l) => l.startsWith(txt)))?.d;
    const feitaEm = achar("Reunião: realizada"), confEm = achar("Reunião: confirmada");
    t.reuFeita = Boolean(feitaEm) && (!confEm || feitaEm >= confEm);
    // envios ao Trello ficam no histórico interno como "Trello: projeto criado" / "Trello: incidente criado" (mais novo primeiro)
    t.trello = notasEv.flatMap((e) => e.linhas.map((l) => /^Trello: (projeto|incidente) criado/.exec(l)).filter(Boolean).map((m) => ({ tipo: m[1], d: e.d, autor: e.autor })));
    t.slaH = SLA_HORAS[t.pri] || SLA_PADRAO;
    t.prazo = new Date(+t.criado + t.slaH * H);
    t.sla = slaInfo(t);
    t.atrasado = t.sla.cls === "er" && t.aberto;
    return t;
  }
  function slaInfo(t) {
    if (t.status === ST.CANCELADO) return { cls: "", txt: "—" };
    if (!t.aberto) {
      const fim = t.resolvidoEm || t.modificado || new Date();
      return fim <= t.prazo ? { cls: "ok", txt: "No prazo" } : { cls: "er", txt: "Fora do prazo" };
    }
    if (t.status === ST.AGUARDANDO) return { cls: "", txt: "Pausado" };
    const rest = t.prazo - Date.now();
    if (rest < 0) return { cls: "er", txt: "Atrasado " + dur(-rest) };
    if (rest < t.slaH * H * 0.25) return { cls: "wa", txt: "Vence em " + dur(rest) };
    return { cls: "ok", txt: dur(rest) + " restantes" };
  }
  const stPill = (t) => `<span class="pill ${ST_CLS[t.status] || ""}">${esc(STATUS[t.status] || "—")}</span>`;
  const priPill = (t) => (t.pri == null ? `<span class="pill pri-nenhuma">Definir</span>` : `<span class="pill ${PRI_CLS[t.pri]}">${esc(PRIORIDADES[t.pri])}</span>`);
  const slaPill = (t) => (t.sla.txt === "—" ? '<span class="sub">—</span>' : `<span class="pill ${t.sla.cls === "er" ? "er" : t.sla.cls === "wa" ? "wa" : t.sla.cls === "ok" ? "ok" : ""}">${esc(t.sla.txt)}</span>`);

  // Entradas de histórico gravadas em texto: "dd/mm/aaaa hh:mm · Autor" na 1ª linha, texto abaixo; mais nova primeiro.
  const entrada = (texto) => `${carimbo()} · ${me()}\n${texto}`;
  function lerEntradas(texto, tipoPadrao) {
    if (!texto) return [];
    const re = /^(\d{2})\/(\d{2})\/(\d{4}),? (\d{2}):(\d{2}) · (.+)$/;
    const out = [];
    let atual = null;
    for (const linha of String(texto).split(/\r?\n/)) {
      const m = linha.match(re);
      if (m) {
        atual = { d: new Date(+m[3], +m[2] - 1, +m[1], +m[4], +m[5]), autor: m[6], linhas: [], tipo: tipoPadrao };
        out.push(atual);
      } else if (atual) atual.linhas.push(linha);
      else (atual = { d: null, autor: "", linhas: [linha], tipo: tipoPadrao }), out.push(atual);
    }
    return out.map((e) => {
      const txt = e.linhas.join("\n").trim();
      const sis = tipoPadrao === "nota" && txt && txt.split("\n").every((l) => /^(Status|Prioridade|Responsável|Reunião|Chamado):/.test(l));
      return { ...e, txt, tipo: sis ? "sis" : e.tipo };
    }).filter((e) => e.txt);
  }

  /* ---------- carga ---------- */
  function banner(html, cls = "") {
    const b = $("#chBanner");
    if (!b) return;
    b.innerHTML = html;
    b.className = "ch-banner " + cls + (html && String(tab).startsWith("ch") ? "" : " hide");
  }
  function atualizarBanner() {
    if (api.mode === "demo") {
      banner("<b>Modo demonstração:</b> dados de exemplo, nada é gravado. Para ver os chamados reais, falta ligar o painel ao Dataverse (veja CHAMADOS-CONFIG.md).");
    } else if (erro?.precisaLogin || !api.conectado()) {
      banner('Para ver os chamados, entre com sua conta Microsoft da empresa.<button class="btn pri" onclick="Chamados.conectar()">Entrar com Microsoft</button>');
    } else if (erro) {
      banner("Não consegui carregar os chamados: " + esc(erro.message) + '<button class="btn" onclick="Chamados.recarregar()">Tentar de novo</button>', "er");
    } else banner("");
    const ms = $("#chMs");
    if (ms) ms.hidden = api.mode === "demo" || api.conectado();
  }
  async function carregar(silencioso) {
    if (carregando) return;
    carregando = true;
    if (!silencioso) $("#chSync") && ($("#chSync").textContent = "Carregando…");
    try {
      const antes = new Set(T.map((t) => t.id));
      const msgAntes = new Map(T.map((t) => [t.id, +(t.ultimaMsgUsuario || 0)]));
      T = (await api.listar()).map(norm);
      if (carregado) {
        const novos = T.filter((t) => !antes.has(t.id));
        if (novos.length === 1) toast(`Novo chamado ${novos[0].numero}: ${novos[0].titulo}`);
        else if (novos.length > 1) toast(`${novos.length} chamados novos`);
        const responderam = T.filter((t) => antes.has(t.id) && t.ultimaMsgUsuario && +t.ultimaMsgUsuario > (msgAntes.get(t.id) || 0));
        if (responderam.length === 1) toast(`${responderam[0].numero}: o usuário respondeu`);
        else if (responderam.length > 1) toast(`${responderam.length} usuários responderam`);
        avisar(novos, responderam);
      }
      carregado = true;
      erro = null;
      ultimaCarga = new Date();
    } catch (e) {
      erro = e;
      console.warn("Chamados:", e);
    } finally {
      carregando = false;
    }
    if ($("#chSync")) $("#chSync").textContent = ultimaCarga ? "Atualizado às " + hm(ultimaCarga) : "";
    atualizarBanner();
    badges();
    if (String(tab).startsWith("ch")) render(tab);
  }
  /* ---------- avisos (enquanto o fluxo do Teams está desligado) ----------
     Com o painel aberto (mesmo minimizado): aviso do Windows, som e "(N)" no título da janela/aba. */
  let naoVistosTitulo = 0;
  const TITULO = document.title;
  function pedirPermissaoAviso() {
    if ("Notification" in window && Notification.permission === "default") Notification.requestPermission().catch(() => {});
  }
  document.addEventListener("click", pedirPermissaoAviso, { once: true });
  function bip() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      [0, 0.18].forEach((d, i) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = i ? 1046 : 784;
        g.gain.setValueAtTime(0.0001, ctx.currentTime + d);
        g.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + d + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + d + 0.16);
        o.connect(g).connect(ctx.destination);
        o.start(ctx.currentTime + d);
        o.stop(ctx.currentTime + d + 0.17);
      });
      setTimeout(() => ctx.close(), 800);
    } catch (_) {}
  }
  function notificar(titulo, corpo, id) {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    try {
      const n = new Notification(titulo, { body: corpo, tag: "chamado-" + (id || Date.now()), icon: "favicon.svg" });
      n.onclick = () => { window.focus(); n.close(); if (id) { go("chreq"); abrir(id); } };
    } catch (_) {}
  }
  function avisar(novos, responderam) {
    const total = novos.length + responderam.length;
    if (!total) return;
    bip();
    if (novos.length === 1) notificar("Novo chamado " + novos[0].numero, `${novos[0].titulo}\n${novos[0].sol.nome}`, novos[0].id);
    else if (novos.length > 1) notificar(`${novos.length} chamados novos`, novos.map((t) => t.numero + " · " + t.titulo).slice(0, 4).join("\n"));
    if (responderam.length === 1) notificar(responderam[0].numero + ": o usuário respondeu", responderam[0].titulo, responderam[0].id);
    else if (responderam.length > 1) notificar(`${responderam.length} usuários responderam`, responderam.map((t) => t.numero).join(", "));
    if (document.hidden || !document.hasFocus()) {
      naoVistosTitulo += total;
      document.title = `(${naoVistosTitulo}) ${TITULO}`;
    }
  }
  const limparTitulo = () => { if (naoVistosTitulo) { naoVistosTitulo = 0; document.title = TITULO; } };
  window.addEventListener("focus", limparTitulo);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && document.hasFocus()) limparTitulo(); });

  function badges() {
    const novos = T.filter((t) => t.status === ST.ABERTO).length;
    const reu = T.filter((t) => reuEstado(t) === "pendente").length;
    const set = (id, n) => { const el = $("#" + id); if (el) { el.textContent = n; el.hidden = !n; } };
    set("chReqCount", novos);
    set("chReuCount", reu);
    set("chGroupCount", novos + reu);
  }
  function start() {
    atualizarBanner();
    if (!timer) {
      // busca a cada minuto mesmo minimizado (é o que faz o aviso chegar)
      timer = setInterval(() => { if (api.mode === "demo" || api.conectado()) carregar(true); }, 60000);
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden && ultimaCarga && Date.now() - ultimaCarga > 60000 && api.conectado()) carregar(true);
      });
    }
    if (api.mode === "demo" || api.conectado()) carregar();
  }
  async function conectar() {
    try {
      await api.conectar();
      erro = null;
      await carregar();
    } catch (e) {
      dlg("Não foi possível entrar com a conta Microsoft: " + (e.message || e));
    }
  }

  /* ---------- gravação ---------- */
  async function salvar(t, patch, eventos = [], resposta = "") {
    const atual = api.mode === "dataverse" ? await api.obter(t.id) : null;
    const notasAtuais = atual ? atual.crf9e_observacaointerna || "" : t.notas;
    const respAtual = atual ? atual.crf9e_respostati || "" : t.resposta;
    if (eventos.length) patch.crf9e_observacaointerna = entrada(eventos.join("\n")) + (notasAtuais ? "\n\n" + notasAtuais : "");
    if (resposta) patch.crf9e_respostati = entrada(resposta) + (respAtual ? "\n\n" + respAtual : "");
    await api.atualizar(t.id, patch);
    const novo = norm(await api.obter(t.id));
    T = T.map((x) => (x.id === t.id ? novo : x));
    badges();
    return novo;
  }
  function mudancas(t, novo) {
    // monta patch + linhas de histórico a partir de {status, pri, resp}
    const patch = {}, ev = [];
    if (novo.status != null && +novo.status !== t.status) {
      patch.crf9e_status = +novo.status;
      ev.push(`Status: ${STATUS[t.status]} → ${STATUS[novo.status]}`);
      if (+novo.status === ST.RESOLVIDO) patch.crf9e_dataresolucao = new Date().toISOString();
      else if (t.status === ST.RESOLVIDO) patch.crf9e_dataresolucao = null;
    }
    if (novo.pri !== undefined && String(novo.pri ?? "") !== String(t.pri ?? "")) {
      patch.crf9e_prioridade = novo.pri === "" || novo.pri == null ? null : +novo.pri;
      ev.push(`Prioridade: ${PRIORIDADES[t.pri] || "sem"} → ${PRIORIDADES[novo.pri] || "sem"}`);
    }
    if (novo.resp !== undefined && novo.resp !== t.resp) {
      patch.crf9e_responsavel = novo.resp || null;
      ev.push(`Responsável: ${t.resp || "ninguém"} → ${novo.resp || "ninguém"}`);
    }
    return { patch, ev };
  }
  async function aplicar(t, novo, resposta = "") {
    const { patch, ev } = mudancas(t, novo);
    if (!ev.length && !resposta) return t;
    // quem mexe num chamado aberto sem dono passa a ser o responsável
    if (!t.resp && novo.resp === undefined && (ev.length || resposta)) {
      patch.crf9e_responsavel = me();
      ev.push(`Responsável: ninguém → ${me()}`);
    }
    if (t.status === ST.ABERTO && patch.crf9e_status == null && resposta) {
      patch.crf9e_status = ST.ATENDIMENTO;
      ev.push(`Status: ${STATUS[t.status]} → ${STATUS[ST.ATENDIMENTO]}`);
    }
    return salvar(t, patch, ev, resposta);
  }

  /* ---------- filtros ---------- */
  // no quadro cada coluna já é um status; as abas só recortam os cards
  const VIEWS = [
    ["todos", "Todos", () => true],
    ["meus", "Meus", (t) => t.resp === me()],
    ["semresp", "Sem responsável", (t) => t.aberto && !t.resp],
    ["atrasados", "Atrasados", (t) => t.atrasado],
    ["triagem", "Sem prioridade", (t) => t.aberto && t.pri == null],
  ];
  const VIEW_ALIAS = { abertos: ["todos", ST.ABERTO], aguardando: ["todos", ST.AGUARDANDO], resolvidos: ["todos", ST.RESOLVIDO] };
  const ENCERRADOS = [ST.RESOLVIDO, ST.CANCELADO];
  const encerradoEm = (t) => t.resolvidoEm || t.modificado || t.criado;
  function filtrar() {
    const view = VIEWS.find((v) => v[0] === flt.v) || VIEWS[0];
    const q = flt.q.trim().toLowerCase();
    const de = flt.de ? new Date(flt.de + "T00:00") : null;
    const ate = flt.ate ? new Date(flt.ate + "T23:59:59") : null;
    const corte = flt.enc ? Date.now() - +flt.enc * 864e5 : 0;
    return T.filter((t) => view[2](t)
      && (!q || [t.numero, t.titulo, t.sol.nome, t.sol.email, t.sistema, t.desc, t.resp, t.msgUsuario].join(" ").toLowerCase().includes(q))
      && (!flt.tipo || String(t.tipo) === flt.tipo)
      && (!flt.cat || String(t.cat) === flt.cat)
      && (!flt.pri || (flt.pri === "none" ? t.pri == null : String(t.pri) === flt.pri))
      && (!flt.resp || (flt.resp === "none" ? !t.resp : t.resp === flt.resp))
      && (!flt.orig || t.origem === flt.orig)
      && (!de || t.criado >= de) && (!ate || t.criado <= ate)
      && (!corte || t.aberto || +encerradoEm(t) >= corte));
  }
  // dentro da coluna: mais urgente primeiro; no empate, o mais antigo (abertos) ou o mais recente (encerrados)
  function ordemColuna(st) {
    if (ENCERRADOS.includes(st)) return (a, b) => encerradoEm(b) - encerradoEm(a);
    return (a, b) => (PRI_RANK[b.pri] || 0) - (PRI_RANK[a.pri] || 0) || a.criado - b.criado;
  }

  /* ---------- tela: Solicitações (quadro) ---------- */
  const PRI_ICONE = { [P + 3]: "fa-circle-exclamation", [P + 2]: "fa-angles-up", [P + 1]: "fa-equals", [P]: "fa-angle-down" };
  const ST_ICONE = { [ST.ABERTO]: "fa-inbox", [ST.ANALISE]: "fa-magnifying-glass", [ST.ATENDIMENTO]: "fa-screwdriver-wrench", [ST.AGUARDANDO]: "fa-hourglass-half", [ST.AGENDADA]: "fa-calendar-check", [ST.RESOLVIDO]: "fa-circle-check", [ST.CANCELADO]: "fa-ban" };
  let foco = null; // coluna para rolar até ela (atalhos do Dashboard)
  let arrastando = null;
  function preencherFiltros() {
    const sel = (id, html, v) => { const el = $(id); if (el) { el.innerHTML = html; el.value = v; } };
    sel("#chFTipo", opcoes(TIPOS, "Todos os tipos"), flt.tipo);
    sel("#chFCat", opcoes(CATEGORIAS, "Todos os temas"), flt.cat);
    sel("#chFPri", opcoes(PRIORIDADES, "Toda prioridade") + '<option value="none">Sem prioridade</option>', flt.pri);
    sel("#chFResp", '<option value="">Todos os responsáveis</option><option value="none">Sem responsável</option>' + equipe().map((n) => `<option>${esc(n)}</option>`).join(""), flt.resp);
    sel("#chFOrig", '<option value="">Toda origem</option>' + Object.values(ORIGENS).map((o) => `<option>${o}</option>`).join(""), flt.orig);
    sel("#chFEnc", '<option value="7">Encerrados: 7 dias</option><option value="30">Encerrados: 30 dias</option><option value="90">Encerrados: 90 dias</option><option value="">Encerrados: todos</option>', flt.enc);
    $("#chQ").value = flt.q;
    $("#chFDe").value = flt.de;
    $("#chFAte").value = flt.ate;
  }
  function priChip(t) {
    if (t.pri == null) return `<span class="kb-pri kb-pri-none" title="Sem prioridade: clique no card para definir"><i class="fa-solid fa-circle-question"></i>Definir prioridade</span>`;
    return `<span class="kb-pri ${PRI_CLS[t.pri]}" title="Prioridade ${esc(PRIORIDADES[t.pri])}"><i class="fa-solid ${PRI_ICONE[t.pri]}"></i>${esc(PRIORIDADES[t.pri])}</span>`;
  }
  function cardKanban(t) {
    const iniciais = (n) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
    const sla = t.aberto && t.status !== ST.AGUARDANDO && t.sla.txt !== "—" && (t.sla.cls === "er" || t.sla.cls === "wa") ? `<span class="pill ${t.sla.cls}">${esc(t.sla.txt)}</span>` : "";
    return `<article class="kb-card ${t.pri == null ? "kb-sem-pri" : PRI_CLS[t.pri]} ${t.atrasado ? "atrasado" : ""} ${t.status === ST.ABERTO && !vistos.has(t.id) ? "nao-lido" : ""} ${SEL.has(t.id) ? "sel" : ""}" draggable="true" data-chid="${esc(t.id)}" data-kbid="${esc(t.id)}" title="${t.pri == null ? "Sem prioridade" : "Prioridade " + esc(PRIORIDADES[t.pri])}">
      <input type="checkbox" class="kb-ck" data-chc="${esc(t.id)}" ${SEL.has(t.id) ? "checked" : ""} title="Selecionar">
      <b class="kb-tit">${esc(t.titulo)}</b>
      ${t.pri == null || t.respondeu ? `<div class="kb-top">${t.pri == null ? priChip(t) : ""}${t.respondeu ? '<span class="kb-respondeu"><i class="fa-solid fa-reply"></i>Usuário respondeu</span>' : ""}</div>` : "" /* prioridade aparece só pela cor da lateral do card */}
      <div class="kb-sol"><i class="fa-solid fa-user"></i>${esc(t.sol.nome)}</div>
      <div class="kb-tags"><span title="Tipo"><i class="fa-solid fa-tag"></i>${esc(TIPOS[t.tipo] || "—")}</span><span title="Tema"><i class="fa-solid fa-layer-group"></i>${esc(CATEGORIAS[t.cat] || "—")}</span></div>
      <div class="kb-foot"><span title="${esc(fdt(t.criado))}"><i class="fa-regular fa-calendar"></i>${esc(t.criado.toLocaleDateString("pt-BR"))}</span><span class="sub">${esc(t.numero)}</span>${t.querConversar ? '<i class="fa-solid fa-video" title="Pediu reunião"></i>' : ""}${t.anexo ? '<i class="fa-solid fa-paperclip" title="Tem anexo"></i>' : ""}${t.trello.length ? `<i class="fa-brands fa-trello kb-trello" title="Já está no Trello (${t.trello[0].tipo === "projeto" ? "projeto" : "incidente"})"></i>` : ""}${sla}<span class="kb-resp" title="${t.resp ? "Responsável: " + esc(t.resp) : "Sem responsável"}">${t.resp ? esc(iniciais(t.resp)) : "—"}</span></div>
    </article>`;
  }
  function telaSolicitacoes() {
    preencherFiltros();
    $("#chViews").innerHTML = VIEWS.map(([k, l, f]) => `<button type="button" data-chv="${k}" class="${flt.v === k ? "on" : ""}">${l}<em>${T.filter(f).length}</em></button>`).join("");
    const r = filtrar();
    const kb = $("#chKb");
    $("#chPriLeg").innerHTML = '<span class="sub">Prioridade:</span>' + [P + 3, P + 2, P + 1, P].map((p) => `<button type="button" class="kb-pri ${PRI_CLS[p]} ${flt.pri === String(p) ? "on" : ""}" data-chkp="${p}" title="Mostrar só ${PRIORIDADES[p]}"><i class="fa-solid ${PRI_ICONE[p]}"></i>${PRIORIDADES[p]}<em>${r.filter((t) => t.pri === p && t.aberto).length}</em></button>`).join("");
    if (!carregado) {
      visiveis = [];
      kb.innerHTML = `<div class="empty">${carregando ? "Carregando chamados…" : "Os chamados aparecem aqui depois de conectar."}</div>`;
      $("#chCnt").textContent = "";
      return barraLote();
    }
    const cols = Object.keys(STATUS).map(Number).map((st) => [st, r.filter((t) => t.status === st).sort(ordemColuna(st))]);
    visiveis = cols.flatMap(([, l]) => l);
    kb.innerHTML = cols.map(([st, l]) => {
      const urg = l.filter((t) => t.pri === P + 3).length, alta = l.filter((t) => t.pri === P + 2).length;
      return `<section class="kb-col ${ST_CLS[st]} ${foco === st ? "foco" : ""}" data-kbst="${st}">
        <header><i class="fa-solid ${ST_ICONE[st]}"></i><b>${esc(STATUS[st])}</b><em>${l.length}</em>${urg ? `<span class="kb-cnt pri-urgente" title="Urgentes">${urg}</span>` : ""}${alta ? `<span class="kb-cnt pri-alta" title="Alta prioridade">${alta}</span>` : ""}</header>
        <div class="kb-list">${l.map(cardKanban).join("") || `<div class="kb-vazio">${ENCERRADOS.includes(st) && flt.enc ? `Nada nos últimos ${flt.enc} dias` : "Arraste um card para cá"}</div>`}</div>
      </section>`;
    }).join("");
    if (foco != null) {
      kb.querySelector(`[data-kbst="${foco}"]`)?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
      foco = null;
    }
    $("#chCnt").textContent = `${visiveis.length} de ${T.length} chamados${flt.enc ? ` · resolvidos e cancelados dos últimos ${flt.enc} dias` : ""} · arraste o card para mudar o status`;
    barraLote();
  }
  // soltar um card numa coluna = mudar o status, com as mesmas regras do chamado aberto
  async function moverPara(id, st) {
    const t = T.find((x) => x.id === id);
    if (!t || t.status === st) return;
    modalId = t.id;
    if (st === ST.RESOLVIDO) return acao("resolver");
    if (st === ST.AGENDADA) return abrirReuniao(t.id);
    if (st === ST.CANCELADO && !(await dlg(`Cancelar o chamado ${t.numero}? O usuário vê o chamado como cancelado.`, { ask: true, ok: "Cancelar chamado" }))) return;
    const card = document.querySelector(`[data-kbid="${CSS.escape(id)}"]`);
    const destino = document.querySelector(`[data-kbst="${st}"] .kb-list`);
    if (card && destino) { destino.querySelector(".kb-vazio")?.remove(); destino.prepend(card); card.classList.add("salvando"); }
    try {
      await aplicar(t, { status: st });
      toast(`${t.numero}: ${STATUS[st]}`);
    } catch (e) {
      dlg("Não foi possível mudar o status: " + (e.message || e));
    }
    render(tab);
  }
  function barraLote() {
    [...SEL].forEach((id) => { if (!T.some((t) => t.id === id)) SEL.delete(id); });
    $("#chBulk").classList.toggle("hide", !SEL.size || tab !== "chreq");
    $("#chBn").textContent = `${SEL.size} selecionado${SEL.size === 1 ? "" : "s"}`;
    $("#chBResp").innerHTML = '<option value="">Atribuir a…</option>' + equipe().map((n) => `<option>${esc(n)}</option>`).join("") + '<option value="__none">Ninguém</option>';
    $("#chBSt").innerHTML = opcoes(STATUS, "Mudar status…");
    $("#chBPri").innerHTML = opcoes(PRIORIDADES, "Mudar prioridade…");
  }
  async function emLote(novo, descricao) {
    const alvo = T.filter((t) => SEL.has(t.id));
    if (!alvo.length) return;
    if (!(await dlg(`${descricao} em ${alvo.length} chamado${alvo.length === 1 ? "" : "s"}?`, { ask: true, ok: "Aplicar" }))) return telaSolicitacoes();
    let ok = 0;
    const falhas = [];
    for (const t of alvo) {
      try { await aplicar(t, novo); ok++; } catch (e) { falhas.push(`${t.numero}: ${e.message}`); }
    }
    SEL.clear();
    toast(`${ok} chamado${ok === 1 ? "" : "s"} atualizado${ok === 1 ? "" : "s"}`);
    if (falhas.length) dlg("Alguns chamados não foram atualizados:\n" + falhas.join("\n"));
    render(tab);
  }

  /* ---------- tela: Dashboard ---------- */
  function mkChart(id, type, labels, datasets, onClick, opts = {}) {
    const el = $("#" + id);
    if (!el || typeof Chart === "undefined") return;
    const cs = getComputedStyle(document.documentElement);
    const tx = cs.getPropertyValue("--mut");
    const pal = typeof PAL !== "undefined" ? PAL : ["#5b5bf0", "#8b5cf6", "#06b6d4", "#10b981", "#f59e0b", "#ef4444", "#ec4899", "#64748b"];
    const ho = opts.horizontal;
    const c = new Chart(el, {
      type,
      data: { labels, datasets: datasets.map((d, i) => ({ borderWidth: type === "line" ? 2 : 0, borderRadius: type === "bar" ? 6 : 0, backgroundColor: type === "doughnut" ? pal : d.color || pal[i], borderColor: d.color || pal[i], tension: 0.3, pointRadius: 0, pointHitRadius: 8, fill: false, ...d })) },
      options: {
        maintainAspectRatio: false,
        indexAxis: ho ? "y" : "x",
        interaction: type === "line" ? { mode: "index", intersect: false } : undefined,
        onHover: (e, a) => (e.native.target.style.cursor = a.length && onClick ? "pointer" : "default"),
        onClick: (e, a) => { if (a.length && onClick) onClick(a[0].index); },
        plugins: {
          legend: {
            display: type !== "bar",
            position: type === "doughnut" && el.parentElement.clientWidth > 480 ? "right" : type === "line" ? "top" : "bottom",
            labels: { color: tx, boxWidth: 10 },
          },
        },
        scales: type === "doughnut" ? {} : {
          x: { ticks: { color: tx, maxRotation: 0, autoSkip: true, ...(ho ? { precision: 0 } : {}) }, grid: { display: ho ? true : false, color: "#8883" }, beginAtZero: true },
          y: { ticks: { color: tx, precision: 0 }, grid: { display: !ho, color: "#8883" }, beginAtZero: true },
        },
      },
    });
    chCharts.push(c);
  }
  const contar = (arr, fn) => arr.reduce((o, t) => { const k = fn(t); o[k] = (o[k] || 0) + 1; return o; }, {});
  function irPara(f) {
    // no quadro o status é a coluna: em vez de filtrar, rola até ela
    if (VIEW_ALIAS[f.v]) { foco = VIEW_ALIAS[f.v][1]; f = { ...f, v: VIEW_ALIAS[f.v][0] }; }
    if (f.st != null) { foco = +f.st; f = { ...f }; delete f.st; }
    Object.assign(flt, { v: "todos", q: "", tipo: "", cat: "", pri: "", resp: "", orig: "", de: "", ate: "" }, f);
    if (foco != null && ENCERRADOS.includes(foco) && f.de) flt.enc = "";
    SEL.clear();
    go("chreq");
  }
  function itemLista(t, direita) {
    return `<div class="ch-item" data-chid="${esc(t.id)}"><div><b>${esc(t.numero)} · ${esc(t.titulo)}</b><span class="sub">${esc(t.sol.nome)} · ${esc(rel(t.criado))}</span></div><div class="row" style="flex-wrap:nowrap">${direita}</div></div>`;
  }
  function telaDashboard() {
    chCharts.forEach((c) => c.destroy());
    chCharts = [];
    const agora = Date.now();
    const abertos = T.filter((t) => t.aberto);
    const semResp = abertos.filter((t) => !t.resp);
    const atrasados = T.filter((t) => t.atrasado);
    const triagem = abertos.filter((t) => t.pri == null);
    const reuPend = T.filter((t) => reuEstado(t) === "pendente");
    const ini = agora - periodo * 864e5;
    const doPeriodo = T.filter((t) => +t.criado >= ini);
    const resolvidosP = T.filter((t) => t.status === ST.RESOLVIDO && t.resolvidoEm && +t.resolvidoEm >= ini);
    const tempoMedio = resolvidosP.length ? resolvidosP.reduce((s, t) => s + (t.resolvidoEm - t.criado), 0) / resolvidosP.length : 0;
    const noPrazo = resolvidosP.length ? Math.round((resolvidosP.filter((t) => t.sla.cls === "ok").length / resolvidosP.length) * 100) : null;
    const avaliados = T.filter((t) => t.avaliacao);
    const media = avaliados.length ? avaliados.reduce((s, t) => s + t.avaliacao, 0) / avaliados.length : 0;
    const kpi = (rotulo, valor, sub, acao, cls = "") => `<div class="card kpi ${acao ? "ch-kpi" : ""} ${cls}" ${acao ? `data-chk="${acao}"` : ""}><span>${rotulo}</span><b>${valor}</b><span class="ch-kpi-sub">${sub}</span></div>`;
    $("#chKpis").innerHTML = !carregado ? `<div class="card kpi"><span>Chamados</span><b>…</b><span class="ch-kpi-sub">${carregando ? "Carregando" : "Aguardando conexão"}</span></div>` : [
      kpi("Abertos", abertos.length, `${T.filter((t) => t.status === ST.ABERTO).length} ainda não atendidos`, "abertos"),
      kpi("Sem responsável", semResp.length, "precisam de alguém", "semresp", semResp.length ? "aviso" : ""),
      kpi("Atrasados", atrasados.length, "passaram do prazo", "atrasados", atrasados.length ? "alerta" : ""),
      kpi("Sem prioridade", triagem.length, "fazer a triagem", "triagem", triagem.length ? "aviso" : ""),
      kpi("Reuniões a confirmar", reuPend.length, "pedidas pelos usuários", "reunioes", reuPend.length ? "aviso" : ""),
      kpi(`Resolvidos (${periodo} d)`, resolvidosP.length, resolvidosP.length ? `tempo médio ${dur(tempoMedio)} · ${noPrazo}% no prazo` : "nenhum no período", "resolvidos"),
      // AVALIAÇÃO DESATIVADA: o portal não pede mais estrelas. Para voltar, tire o comentário desta linha e o de "Últimas avaliações" (aqui e no index.html).
      // kpi("Satisfação", avaliados.length ? media.toFixed(1).replace(".", ",") + " ★" : "—", `${avaliados.length} avaliaç${avaliados.length === 1 ? "ão" : "ões"}`, ""),
    ].join("");
    document.querySelectorAll("#chTrendRange button").forEach((b) => b.classList.toggle("on", +b.dataset.d === periodo));
    if (!carregado) return;

    // tendência diária
    const dias = [], abertosDia = [], resolvDia = [];
    for (let i = periodo - 1; i >= 0; i--) {
      const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - i);
      const k = ymd(d);
      dias.push(d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }));
      abertosDia.push(T.filter((t) => ymd(t.criado) === k).length);
      resolvDia.push(T.filter((t) => t.resolvidoEm && ymd(t.resolvidoEm) === k).length);
    }
    mkChart("chC1", "line", dias, [{ label: "Abertos", data: abertosDia, color: "#5b5bf0" }, { label: "Resolvidos", data: resolvDia, color: "#10b981" }]);
    const porTipo = contar(doPeriodo, (t) => t.tipo);
    const kTipo = Object.keys(porTipo).sort((a, b) => porTipo[b] - porTipo[a]);
    mkChart("chC2", "doughnut", kTipo.map((k) => TIPOS[k] || "—"), [{ data: kTipo.map((k) => porTipo[k]) }], (i) => irPara({ tipo: kTipo[i], de: ymd(new Date(ini)) }));
    const porSt = contar(doPeriodo, (t) => t.status);
    const kSt = Object.keys(porSt).sort((a, b) => a - b);
    mkChart("chC3", "doughnut", kSt.map((k) => STATUS[k]), [{ data: kSt.map((k) => porSt[k]) }], (i) => irPara({ st: kSt[i], de: ymd(new Date(ini)) }));
    const porCat = contar(doPeriodo, (t) => t.cat);
    const kCat = Object.keys(porCat).sort((a, b) => porCat[b] - porCat[a]);
    mkChart("chC4", "bar", kCat.map((k) => CATEGORIAS[k] || "—"), [{ data: kCat.map((k) => porCat[k]), label: "Chamados" }], (i) => irPara({ cat: kCat[i], de: ymd(new Date(ini)) }), { horizontal: true });
    const porResp = contar(abertos, (t) => t.resp || "Sem responsável");
    const kResp = Object.keys(porResp).sort((a, b) => porResp[b] - porResp[a]);
    mkChart("chC5", "bar", kResp, [{ data: kResp.map((k) => porResp[k]), label: "Abertos", backgroundColor: kResp.map((k) => (k === "Sem responsável" ? "#f59e0b" : "#8b5cf6")) }], (i) => irPara({ v: "abertos", resp: kResp[i] === "Sem responsável" ? "none" : kResp[i] }));
    // chamados abertos por usuário (solicitante) no período: os 15 que mais abriram
    const porUser = contar(doPeriodo, (t) => t.sol.nome || "(sem nome)");
    const kUser = Object.keys(porUser).sort((a, b) => porUser[b] - porUser[a] || a.localeCompare(b, "pt-BR"));
    const topUser = kUser.slice(0, 15);
    if ($("#chC6box")) $("#chC6box").style.height = Math.max(180, topUser.length * 28 + 40) + "px";
    mkChart("chC6", "bar", topUser, [{ data: topUser.map((k) => porUser[k]), label: "Chamados", color: "#5b5bf0" }], (i) => irPara({ q: topUser[i], de: ymd(new Date(ini)) }), { horizontal: true });
    if ($("#chC6info")) $("#chC6info").textContent = kUser.length > topUser.length ? `Mostrando os ${topUser.length} que mais abriram chamados, de ${kUser.length} usuários. Clique numa barra para ver os chamados da pessoa.` : kUser.length ? "Clique numa barra para ver os chamados da pessoa." : "";
    document.querySelectorAll("#chdash .card h3").forEach((h) => {
      if (/^Por (tipo|status|tema|usuário)/.test(h.textContent)) h.textContent = h.textContent.replace(/ \(.*\)$/, "") + ` (últimos ${periodo} dias)`;
    });

    // listas
    const peso = (t) => (t.atrasado ? 100 : 0) + (PRI_RANK[t.pri] || 0) * 10 + (!t.resp ? 8 : 0) + (t.pri == null ? 6 : 0) + (t.sla.cls === "wa" ? 20 : 0);
    const atencao = abertos.filter((t) => t.atrasado || t.sla.cls === "wa" || !t.resp || t.pri == null || t.pri === P + 3).sort((a, b) => peso(b) - peso(a)).slice(0, 8);
    $("#chAtencao").innerHTML = atencao.length ? atencao.map((t) => itemLista(t, `${priPill(t)} ${slaPill(t)}`)).join("") : '<div class="empty">Tudo em dia.</div>';
    const prox = T.filter((t) => t.reuIni && (t.reuFim || t.reuIni) >= agora && t.status !== ST.CANCELADO && t.status !== ST.RESOLVIDO && !t.reuFeita).sort((a, b) => a.reuIni - b.reuIni).slice(0, 6);
    $("#chProxReu").innerHTML = prox.length ? prox.map((t) => `<div class="ch-item" data-chreu="${esc(t.id)}"><div><b>${esc(t.sol.nome)} · ${esc(t.titulo)}</b><span class="sub">${esc(textoHorario(t))}</span></div>${reuEstado(t) === "confirmada" ? '<span class="pill ac">Confirmada</span>' : '<span class="pill wa">A confirmar</span>'}</div>`).join("") : '<div class="empty">Nenhuma reunião marcada.</div>';
    $("#chUltimos").innerHTML = [...T].sort((a, b) => b.criado - a.criado).slice(0, 8).map((t) => itemLista(t, stPill(t))).join("") || '<div class="empty">Nenhum chamado ainda.</div>';
    /* AVALIAÇÃO DESATIVADA: lista "Últimas avaliações"
    const aval = avaliados.sort((a, b) => (b.modificado || 0) - (a.modificado || 0)).slice(0, 6);
    $("#chAval").innerHTML = aval.length ? aval.map((t) => `<div class="ch-item" data-chid="${esc(t.id)}"><div><b>${esc(t.sol.nome)} · ${esc(t.numero)}</b><span class="sub">${esc(t.comentarioAval || t.titulo)}</span></div><span class="ch-stars">${estrelas(t.avaliacao)}</span></div>`).join("") : '<div class="empty">Nenhuma avaliação ainda.</div>';
    */
  }

  /* ---------- modal do chamado ---------- */
  function linhaTempo(t) {
    const ev = [
      { d: t.criado, autor: t.sol.nome, tipo: "user", titulo: `Abriu o chamado pelo ${t.origem}`, txt: t.querConversar && t.reuIni ? "Pediu reunião: " + textoHorario(t) : "" },
      ...lerEntradas(t.resposta, "resp").map((e) => ({ ...e, titulo: "Resposta ao usuário" })),
      ...lerEntradas(t.msgUsuario, "user").map((e) => ({ ...e, titulo: "Mensagem do usuário" })),
      ...lerEntradas(t.notas, "nota").map((e) => ({ ...e, titulo: e.tipo === "sis" ? "Alteração" : "Nota interna" })),
    ];
    if (t.avaliacao) ev.push({ d: t.modificado, autor: t.sol.nome, tipo: "ok", titulo: "Avaliou o atendimento", txt: estrelas(t.avaliacao) + (t.comentarioAval ? "\n" + t.comentarioAval : "") });
    ev.sort((a, b) => (b.d || 0) - (a.d || 0));
    return ev.map((e) => `<div class="ch-ev ${e.tipo === "resp" ? "" : e.tipo}"><div class="sub"><span><b>${esc(e.titulo)}</b>${e.autor ? " · " + esc(e.autor) : ""}</span><span title="${esc(fdt(e.d))}">${e.d ? esc(fdt(e.d)) : ""}</span></div>${e.txt ? `<div>${esc(e.txt)}</div>` : ""}</div>`).join("");
  }
  function abrir(id) {
    const t = T.find((x) => x.id === id);
    if (!t) return;
    modalId = id;
    if (!vistos.has(id)) {
      vistos.add(id);
      try { localStorage.setItem(vistosKey, JSON.stringify([...vistos].slice(-3000))); } catch (_) {}
    }
    const r = rascunhos[id] || {};
    const lst = visiveis.length && visiveis.some((x) => x.id === id) ? visiveis : T;
    const pos = lst.findIndex((x) => x.id === id);
    const dado = (rotulo, valor) => `<div><span>${rotulo}</span>${valor || '<span class="sub">—</span>'}</div>`;
    const respAtual = equipe();
    const teamsChat = t.sol.email ? `https://teams.microsoft.com/l/chat/0/0?users=${encodeURIComponent(t.sol.email)}&message=${encodeURIComponent(`Oi! Sobre o chamado ${t.numero} (${t.titulo}):`)}` : "";
    $("#chMb").innerHTML = `
      <div class="ch-mhead">
        <div style="min-width:0">
          <div class="row"><b class="sub" style="font-size:13px">${esc(t.numero)}</b>${stPill(t)}${priPill(t)}${slaPill(t)}</div>
          <h2>${esc(t.titulo)}</h2>
          <div class="sub">Aberto por <b>${esc(t.sol.nome)}</b>${t.sol.email ? " · " + esc(t.sol.email) : ""} · ${esc(fdt(t.criado))} (${esc(rel(t.criado))})</div>
        </div>
        <div class="row" style="flex-wrap:nowrap">
          <button class="btn" data-chnav="-1" ${pos <= 0 ? "disabled" : ""} title="Anterior (←)">‹</button>
          <button class="btn" data-chnav="1" ${pos < 0 || pos >= lst.length - 1 ? "disabled" : ""} title="Próximo (→)">›</button>
          <button class="btn" data-x="m4" title="Fechar (Esc)">✕</button>
        </div>
      </div>
      <div class="ch-mbody">
        <div class="ch-main">
          <div class="ch-desc">${esc(t.desc) || '<span class="sub">Sem descrição.</span>'}</div>
          <div class="ch-dados">
            ${dado("Tipo", esc(TIPOS[t.tipo]))}${dado("Tema", esc(CATEGORIAS[t.cat]))}${dado("Sistema / equipamento", esc(t.sistema))}
            ${dado("Quando aconteceu", t.ocorrencia ? esc(fdt(t.ocorrencia)) : "")}${dado("Frequência", esc(t.freq))}${dado("Quem é afetado", esc(t.impacto))}
            ${dado("Origem", esc(t.origem))}${dado("Telefone", esc(t.telefone))}
            ${dado("Anexo", t.anexo ? `<a href="#" data-chanexo="${esc(t.id)}">${esc(t.anexo)}</a>` : "")}
          </div>
          ${t.querConversar ? `<div class="ch-box"><div class="row" style="justify-content:space-between"><div><h3>Reunião pedida</h3><div>${esc(textoHorario(t))}</div><div class="sub">${reuEstado(t) === "realizada" ? "Realizada" : reuEstado(t) === "confirmada" ? "Confirmada" : "Ainda não confirmada"}${t.formato != null ? " · " + esc(FORMATOS[t.formato]) : ""}</div></div><button class="btn ${reuEstado(t) === "pendente" ? "pri" : ""}" data-chreu="${esc(t.id)}">${reuEstado(t) === "pendente" ? "Confirmar horário" : "Ver reunião"}</button></div></div>` : ""}
          <div class="ch-box ch-compose ${modalModo === "nota" ? "nota" : ""}">
            <div class="seg ch-seg-mini"><button type="button" data-chmodo="resposta" class="${modalModo === "resposta" ? "on" : ""}">Responder ao usuário</button><button type="button" data-chmodo="nota" class="${modalModo === "nota" ? "on" : ""}">Nota interna</button></div>
            ${modalModo === "resposta" ? `<select id="chPronta"><option value="">Respostas prontas…</option>${RESPOSTAS_PRONTAS.map(([n], i) => `<option value="${i}">${esc(n)}</option>`).join("")}</select>` : ""}
            <textarea id="chTexto" style="margin-top:8px" placeholder="${modalModo === "resposta" ? "O usuário vê esta resposta no portal, em Meus chamados." : "Só a TI vê. Use para combinar com a equipe ou registrar o que foi feito."}">${esc(r[modalModo] || "")}</textarea>
            <div class="row">
              ${modalModo === "resposta" ? `<label class="ch-inline" style="display:flex;gap:6px;align-items:center">e mudar para <select id="chStEnvio" style="width:auto">${opcoes({ "": "(manter status)", [ST.ATENDIMENTO]: STATUS[ST.ATENDIMENTO], [ST.AGUARDANDO]: STATUS[ST.AGUARDANDO], [ST.RESOLVIDO]: STATUS[ST.RESOLVIDO] }, null, r.stEnvio || "")}</select></label>` : '<span class="sub">Nota fica no histórico do chamado.</span>'}
              <button class="btn pri" id="chEnviar">${modalModo === "resposta" ? "Enviar resposta" : "Salvar nota"}</button>
            </div>
          </div>
          <h3 style="margin:16px 0 6px">Histórico</h3>
          <div class="ch-timeline">${linhaTempo(t)}</div>
        </div>
        <div class="ch-side">
          <div><label>Prazo (SLA de ${t.slaH} h)</label><div class="ch-sla ${t.sla.cls}">${esc(t.sla.txt)}</div><div class="sub">${t.aberto ? "vence " + esc(fdt(t.prazo)) : t.resolvidoEm ? "resolvido em " + esc(fdt(t.resolvidoEm)) : ""}</div></div>
          <div><label>Status</label><select data-chcampo="status">${opcoes(STATUS, null, t.status)}</select></div>
          <div><label>Prioridade</label><select data-chcampo="pri">${opcoes(PRIORIDADES, "Sem prioridade", t.pri ?? "")}</select></div>
          <div><label>Responsável</label><select data-chcampo="resp"><option value="">Ninguém</option>${respAtual.map((n) => `<option ${n === t.resp ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></div>
          ${t.resp !== me() && t.aberto ? `<button class="btn" data-chacao="assumir">Assumir chamado</button>` : ""}
          ${t.aberto ? `<button class="btn pri" data-chacao="resolver">Resolver chamado</button><button class="btn" data-chacao="aguardar">Aguardando usuário</button>` : `<button class="btn" data-chacao="reabrir">Reabrir chamado</button>`}
          ${t.avaliacao ? `<div><label>Avaliação do usuário</label><div class="ch-stars" style="font-size:18px">${estrelas(t.avaliacao)}</div>${t.comentarioAval ? `<div class="sub">${esc(t.comentarioAval)}</div>` : ""}</div>` : ""}
          <div><label>Levar para o Trello</label>
            ${t.trello.length ? `<div class="ch-trello-ok"><i class="fa-brands fa-trello"></i><span>Já enviado ao Trello: ${t.trello.map((x) => `<b>${x.tipo === "projeto" ? "Projeto" : "Incidente"}</b> · ${esc(fdt(x.d))} · ${esc(x.autor)}`).join("<br>")}</span></div>` : ""}
            <div class="row" style="flex-wrap:nowrap"><button type="button" class="btn" data-chtrello="projeto" title="Abre o Trello com título e descrição preenchidos. Escolha o quadro NETZ Projetos e clique em Adicionar.">Criar projeto</button><button type="button" class="btn" data-chtrello="incidente" title="Abre o Trello com título e descrição preenchidos. Escolha o quadro NETZ Incidentes e clique em Adicionar.">Criar incidente</button></div></div>
          <div><label>Falar com ${esc(t.sol.nome.split(" ")[0] || "o usuário")}</label>
            <div class="row" style="flex-wrap:nowrap">${teamsChat ? `<a class="btn" style="text-align:center;text-decoration:none" href="${esc(teamsChat)}" target="_blank" rel="noopener">Chat no Teams</a>` : ""}${t.sol.email ? `<a class="btn" style="text-align:center;text-decoration:none" href="mailto:${esc(t.sol.email)}?subject=${encodeURIComponent(t.numero + " · " + t.titulo)}">E-mail</a>` : ""}</div></div>
          <div class="sub">Atualizado ${esc(rel(t.modificado))}${t.modificado ? " · " + esc(fdt(t.modificado)) : ""}</div>
          <div class="ch-kbd">Atalhos: ← → navegar · Esc fechar</div>
        </div>
      </div>`;
    $("#m4").classList.add("on");
    if (tab === "chreq") telaSolicitacoes();
  }
  const rerender = (t) => { if (modalId === t.id && $("#m4").classList.contains("on")) abrir(t.id); render(tab); };
  async function trabalhar(fn, ok) {
    const btns = [...document.querySelectorAll("#chMb button, #chMb select")];
    btns.forEach((b) => (b.disabled = true));
    try {
      const t = await fn();
      if (ok) toast(ok);
      if (t) rerender(t);
    } catch (e) {
      dlg("Não foi possível salvar: " + (e.message || e));
      btns.forEach((b) => (b.disabled = false));
    }
  }
  async function enviar() {
    const t = T.find((x) => x.id === modalId);
    const texto = $("#chTexto").value.trim();
    if (!t) return;
    if (!texto) return toast(modalModo === "resposta" ? "Escreva a resposta antes de enviar." : "Escreva a nota antes de salvar.");
    if (modalModo === "nota") {
      return trabalhar(async () => { const n = await salvar(t, {}, [texto]); delete rascunhos[t.id]?.nota; return n; }, "Nota salva");
    }
    const st = $("#chStEnvio").value;
    return trabalhar(async () => {
      const n = await aplicar(t, st ? { status: st } : {}, texto);
      if (rascunhos[t.id]) { delete rascunhos[t.id].resposta; delete rascunhos[t.id].stEnvio; }
      return n;
    }, "Resposta enviada ao usuário");
  }
  // Trello: abre "Criar um cartão" com título e descrição e marca no histórico interno, para ninguém criar o mesmo cartão de novo
  async function enviarTrello(tipo) {
    const t = T.find((x) => x.id === modalId);
    if (!t) return;
    const nome = tipo === "projeto" ? "projeto" : "incidente";
    if (t.trello.length) {
      const ult = t.trello[0];
      const ok = await dlg(`Este chamado já foi enviado ao Trello como ${ult.tipo} em ${fdt(ult.d)}, por ${ult.autor}.\n\nCriar outro cartão de ${nome} mesmo assim?`, { ask: true, title: "Já está no Trello", ok: "Criar outro", no: "Não criar" });
      if (!ok) return;
    }
    const url = `https://trello.com/add-card?mode=popup&name=${encodeURIComponent(t.titulo || "")}&desc=${encodeURIComponent(t.desc || "")}`;
    window.open(url, "_blank", "noopener");
    return trabalhar(() => salvar(t, {}, [`Trello: ${nome} criado`]), `Marcado como enviado ao Trello (${nome})`);
  }
  async function acao(qual) {
    const t = T.find((x) => x.id === modalId);
    if (!t) return;
    if (qual === "assumir") return trabalhar(() => aplicar(t, { resp: me() }), "Chamado assumido");
    if (qual === "aguardar") return trabalhar(() => aplicar(t, { status: ST.AGUARDANDO }), "Aguardando o usuário");
    if (qual === "reabrir") return trabalhar(() => aplicar(t, { status: ST.ATENDIMENTO }), "Chamado reaberto");
    if (qual === "resolver") {
      const texto = $("#chTexto")?.value.trim();
      if (modalModo === "resposta" && texto) return trabalhar(() => aplicar(t, { status: ST.RESOLVIDO }, texto), "Chamado resolvido");
      if (!t.resposta) {
        modalModo = "resposta";
        rascunhos[t.id] = { ...(rascunhos[t.id] || {}), stEnvio: String(ST.RESOLVIDO) };
        abrir(t.id);
        $("#chTexto").focus();
        return toast("Escreva para o usuário o que foi feito e envie.");
      }
      if (!(await dlg("Marcar como resolvido? O usuário vê a última resposta e pode avaliar o atendimento.", { ask: true, ok: "Resolver" }))) return;
      return trabalhar(() => aplicar(t, { status: ST.RESOLVIDO }), "Chamado resolvido");
    }
  }

  /* ---------- reuniões ---------- */
  function reuEstado(t) {
    if (!t.querConversar || !t.reuIni) return "";
    if (t.status === ST.CANCELADO) return "cancelada";
    if (t.reuFeita) return "realizada";
    if (t.status === ST.AGENDADA) return "confirmada";
    if (t.status === ST.RESOLVIDO) return "encerrada";
    return "pendente";
  }
  const reuFimDe = (t) => t.reuFim || new Date(+t.reuIni + 30 * MIN);
  const ehFaixa = (t) => t.reuIni && reuFimDe(t) - t.reuIni > 30 * MIN;
  function textoHorario(t) {
    if (!t.reuIni) return "—";
    if (!ehFaixa(t)) return `${fdia(t.reuIni)} às ${hm(t.reuIni)} (30 min)`;
    return `${fdia(t.reuIni)}, livre das ${hm(t.reuIni)} às ${hm(reuFimDe(t))}`;
  }
  const REU_VIEWS = [
    ["pendentes", "A confirmar", (t) => reuEstado(t) === "pendente"],
    ["confirmadas", "Confirmadas", (t) => reuEstado(t) === "confirmada" && reuFimDe(t) >= Date.now()],
    ["passadas", "Passadas", (t) => (reuEstado(t) === "confirmada" && reuFimDe(t) < Date.now()) || reuEstado(t) === "encerrada" || reuEstado(t) === "realizada"],
    ["todas", "Todas", (t) => Boolean(reuEstado(t))],
  ];
  function telaReunioes() {
    const reus = T.filter((t) => reuEstado(t) && reuEstado(t) !== "cancelada");
    // calendário da semana (seg a sex)
    const hh = 52;
    $("#chCal").style.setProperty("--ch-h", hh + "px");
    const diasSem = [...Array(5)].map((_, i) => { const d = new Date(semana); d.setDate(d.getDate() + i); return d; });
    const fimSem = new Date(semana); fimSem.setDate(fimSem.getDate() + 5);
    $("#chWkLabel").textContent = `${diasSem[0].toLocaleDateString("pt-BR", { day: "2-digit", month: "short" })} – ${diasSem[4].toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" })}`;
    const hoje = ymd(new Date());
    let html = `<div class="ch-cal-head"></div>` + diasSem.map((d) => `<div class="ch-cal-head ${ymd(d) === hoje ? "hoje" : ""}">${esc(d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit" }))}</div>`).join("");
    html += `<div class="ch-cal-horas">${[...Array(DIA_FIM - DIA_INI)].map((_, i) => (i ? `<span style="top:${i * hh}px">${d2(DIA_INI + i)}h</span>` : "")).join("")}</div>`;
    for (const d of diasSem) {
      const k = ymd(d);
      const doDia = reus.filter((t) => ymd(t.reuIni) === k).sort((a, b) => a.reuIni - b.reuIni);
      const faixaEm = (t) => [Math.max(0, (t.reuIni.getHours() + t.reuIni.getMinutes() / 60 - DIA_INI)), Math.min(DIA_FIM - DIA_INI, (reuFimDe(t).getHours() + reuFimDe(t).getMinutes() / 60 - DIA_INI))];
      // distribui em colunas quando os horários se sobrepõem
      const lanes = [];
      const pos = doDia.map((t) => {
        const [a, b] = faixaEm(t);
        let l = lanes.findIndex((fim) => fim <= a);
        if (l < 0) { l = lanes.length; lanes.push(b); } else lanes[l] = b;
        return { t, a, b, l };
      });
      const n = Math.max(1, lanes.length);
      html += `<div class="ch-cal-dia ${k === hoje ? "hoje" : ""}">` + pos.map(({ t, a, b, l }) => {
        const est = reuEstado(t);
        const cls = est === "realizada" ? "feita" : est === "confirmada" || est === "encerrada" ? "" : ehFaixa(t) ? "faixa" : "pend";
        return `<div class="ch-ev-cal ${cls}" data-chreu="${esc(t.id)}" title="${esc(t.numero + " · " + t.titulo + "\n" + textoHorario(t))}" style="top:${a * hh + 1}px;height:${Math.max(18, (b - a) * hh - 2)}px;left:calc(${(l * 100) / n}% + 3px);right:auto;width:calc(${100 / n}% - 6px)"><b>${hm(t.reuIni)}</b> ${esc(t.sol.nome.split(" ")[0])}<br>${esc(t.titulo)}</div>`;
      }).join("");
      const agora = new Date();
      if (k === hoje && agora.getHours() >= DIA_INI && agora.getHours() < DIA_FIM) html += `<div class="ch-agora" style="top:${(agora.getHours() + agora.getMinutes() / 60 - DIA_INI) * hh}px"></div>`;
      html += "</div>";
    }
    $("#chCal").innerHTML = html;

    $("#chReuViews").innerHTML = REU_VIEWS.map(([k, l, f]) => `<button type="button" data-chrv="${k}" class="${reuView === k ? "on" : ""}">${l} (${T.filter(f).length})</button>`).join("");
    const v = REU_VIEWS.find((x) => x[0] === reuView) || REU_VIEWS[0];
    const itens = T.filter(v[2]).sort((a, b) => (reuView === "passadas" ? b.reuIni - a.reuIni : a.reuIni - b.reuIni));
    $("#chReuList").innerHTML = !carregado ? '<div class="empty">Carregando…</div>' : itens.length ? itens.map((t) => {
      const passou = reuFimDe(t) < Date.now();
      return `<div class="ch-item" data-chreu="${esc(t.id)}"><div class="ch-data-box"><span>${esc(t.reuIni.toLocaleDateString("pt-BR", { weekday: "short" }))}</span><b>${d2(t.reuIni.getDate())}</b><span>${esc(t.reuIni.toLocaleDateString("pt-BR", { month: "short" }))}</span></div><div style="min-width:0"><b>${esc(t.sol.nome)} · ${esc(t.titulo)}</b><span class="sub">${esc(ehFaixa(t) ? `livre das ${hm(t.reuIni)} às ${hm(reuFimDe(t))}` : `${hm(t.reuIni)} – ${hm(reuFimDe(t))}`)} · ${esc(t.numero)}</span></div>${reuEstado(t) === "pendente" ? (passou ? '<span class="pill er">Horário passou</span>' : '<span class="pill wa">A confirmar</span>') : reuEstado(t) === "confirmada" ? '<span class="pill ac">Confirmada</span>' : reuEstado(t) === "realizada" ? '<span class="pill ok">Realizada</span>' : '<span class="pill ok">Encerrada</span>'}</div>`;
    }).join("") : '<div class="empty">Nenhuma reunião aqui.</div>';
  }
  function slotsDoDia(dia, t) {
    const out = [];
    const ocupadas = T.filter((x) => x.id !== t.id && reuEstado(x) === "confirmada");
    for (let m = DIA_INI * 60; m <= DIA_FIM * 60 - 30; m += 30) {
      const ini = new Date(dia + "T00:00"); ini.setMinutes(m);
      const fim = new Date(+ini + 30 * MIN);
      const conflito = ocupadas.find((x) => x.reuIni < fim && reuFimDe(x) > ini);
      const pedido = t.reuIni && ini >= t.reuIni && fim <= reuFimDe(t);
      out.push({ ini, conflito, pedido, passado: ini < new Date() });
    }
    return out;
  }
  function abrirReuniao(id, escolha) {
    const t = T.find((x) => x.id === id);
    if (!t) return;
    modalId = id;
    const est = reuEstado(t);
    const dia = escolha?.dia || ymd(t.reuIni || new Date());
    const slots = slotsDoDia(dia, t);
    let sel = escolha?.slot;
    if (sel === undefined) {
      const s = slots.find((x) => x.pedido && !x.conflito && !x.passado);
      sel = s ? +s.ini : null;
    }
    const formato = escolha?.formato ?? t.formato ?? P;
    const selD = sel ? new Date(sel) : null;
    const msgPadrao = selD ? `Reunião confirmada: ${fdia(selD)} das ${hm(selD)} às ${hm(new Date(sel + 30 * MIN))} (${FORMATOS[formato]}).${+formato === P ? " O convite chega no seu e-mail/Teams." : ""}` : "";
    const msg = escolha?.msg ?? msgPadrao;
    $("#chMb").innerHTML = `
      <div class="ch-mhead">
        <div><div class="row"><b class="sub" style="font-size:13px">${esc(t.numero)}</b>${stPill(t)}</div>
          <h2>${est === "confirmada" ? "Reunião confirmada" : est === "realizada" ? "Reunião realizada" : est === "encerrada" ? "Reunião" : "Confirmar reunião"} · ${esc(t.sol.nome)}</h2>
          <div class="sub">${esc(t.titulo)}</div></div>
        <div class="row" style="flex-wrap:nowrap"><button class="btn" data-chid="${esc(t.id)}">Abrir chamado</button><button class="btn" data-x="m4">✕</button></div>
      </div>
      <div class="ch-main">
        <div class="ch-box"><h3>O que o usuário pediu</h3><div>${esc(textoHorario(t))}</div><div class="sub">${ehFaixa(t) ? "Intervalo livre: escolha 30 minutos dentro dele." : "Horário exato de 30 minutos."}${t.sol.email ? " · " + esc(t.sol.email) : ""}</div></div>
        ${est === "encerrada" ? "" : `
        <div class="f" style="margin-bottom:10px">
          <div><label>Dia</label><input type="date" id="chReuDia" value="${dia}"></div>
          <div><label>Formato</label><select id="chReuFmt">${opcoes(FORMATOS, null, formato)}</select></div>
        </div>
        <label>Horário (30 min) · <span class="sub">em destaque: dentro do que o usuário pediu</span></label>
        <div class="ch-slots">${slots.map((s) => `<button type="button" data-chslot="${+s.ini}" class="${+s.ini === sel ? "on" : ""}" ${s.conflito || s.passado ? "disabled" : ""} title="${s.conflito ? esc("Ocupado: " + s.conflito.numero + " · " + s.conflito.sol.nome) : s.passado ? "Já passou" : s.pedido ? "Dentro do pedido" : ""}" style="${s.pedido ? "font-weight:700;border-color:var(--wa)" : ""}${s.conflito || s.passado ? ";opacity:.4;cursor:not-allowed" : ""}">${hm(s.ini)}</button>`).join("")}</div>
        <div style="margin-top:12px"><label>Mensagem para o usuário (aparece no portal)</label><textarea id="chReuMsg" rows="3">${esc(msg)}</textarea></div>
        <div class="row" style="justify-content:flex-end;margin-top:14px">
          ${est === "confirmada" ? `<button class="btn" data-chreuacao="feita">Reunião feita</button><button class="btn" data-chreuacao="feita-resolver">Feita e resolver</button>` : ""}
          <button class="btn" data-chreuacao="ics" ${sel ? "" : "disabled"}>Baixar convite (.ics)</button>
          <button class="btn" data-chreuacao="confirmar" ${sel ? "" : "disabled"}>${est === "confirmada" ? "Reagendar" : "Só confirmar"}</button>
          <button class="btn pri" data-chreuacao="teams" ${sel ? "" : "disabled"}>${est === "confirmada" ? "Reagendar e abrir no Teams" : "Confirmar e criar no Teams"}</button>
        </div>`}
      </div>`;
    $("#m4").classList.add("on");
    $("#chMb").dataset.reu = JSON.stringify({ id, dia, slot: sel, formato: +formato });
  }
  function estadoReu() {
    const s = JSON.parse($("#chMb").dataset.reu || "{}");
    return { ...s, dia: $("#chReuDia")?.value || s.dia, formato: +($("#chReuFmt")?.value ?? s.formato), msg: $("#chReuMsg")?.value ?? "" };
  }
  function linkTeams(t, ini, fim) {
    const p = new URLSearchParams({
      subject: `${t.numero} · ${t.titulo}`,
      startTime: ini.toISOString(),
      endTime: fim.toISOString(),
      content: `Reunião sobre o chamado ${t.numero}: ${t.titulo}`,
    });
    if (t.sol.email) p.set("attendees", t.sol.email);
    return "https://teams.microsoft.com/l/meeting/new?" + p.toString().replace(/\+/g, "%20");
  }
  function baixarIcs(t, ini, fim) {
    const f = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const limpa = (s) => String(s).replace(/[\\;,]/g, (c) => "\\" + c).replace(/\r?\n/g, "\\n");
    const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Inventario TI//Chamados//PT-BR", "METHOD:REQUEST", "BEGIN:VEVENT",
      `UID:${t.id}-${f(ini)}@chamados-ti`, `DTSTAMP:${f(new Date())}`, `DTSTART:${f(ini)}`, `DTEND:${f(fim)}`,
      `SUMMARY:${limpa(t.numero + " · " + t.titulo)}`, `DESCRIPTION:${limpa("Reunião sobre o chamado " + t.numero)}`,
      ...(t.sol.email ? [`ATTENDEE;CN=${limpa(t.sol.nome)};RSVP=TRUE:mailto:${t.sol.email}`] : []),
      "END:VEVENT", "END:VCALENDAR"].join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
    a.download = `${t.numero}-reuniao.ics`;
    a.click();
  }
  async function acaoReuniao(qual) {
    const s = estadoReu();
    const t = T.find((x) => x.id === s.id);
    if (!t) return;
    const ini = s.slot ? new Date(s.slot) : null;
    const fim = ini ? new Date(+ini + 30 * MIN) : null;
    if (qual === "ics") return baixarIcs(t, ini, fim);
    if (qual === "feita" || qual === "feita-resolver") {
      const resolver = qual === "feita-resolver";
      return trabalhar(async () => {
        const n = await salvar(t, { crf9e_status: resolver ? ST.RESOLVIDO : ST.ATENDIMENTO, ...(resolver ? { crf9e_dataresolucao: new Date().toISOString() } : {}) },
          [`Reunião: realizada`, `Status: ${STATUS[t.status]} → ${STATUS[resolver ? ST.RESOLVIDO : ST.ATENDIMENTO]}`]);
        $("#m4").classList.remove("on");
        return n;
      }, resolver ? "Reunião feita e chamado resolvido" : "Reunião registrada como feita");
    }
    if (!ini) return toast("Escolha um horário.");
    if (ini < new Date()) return toast("Esse horário já passou. Escolha outro.");
    let janela = null;
    if (qual === "teams") janela = window.open("about:blank", "_blank");
    const ev = [`Reunião: confirmada para ${fdia(ini)} ${hm(ini)}–${hm(fim)} (${FORMATOS[s.formato]})`];
    const patch = { crf9e_dataconversa: ini.toISOString(), crf9e_dataconversafim: fim.toISOString(), crf9e_formatoconversa: s.formato };
    if (t.status !== ST.AGENDADA) { patch.crf9e_status = ST.AGENDADA; ev.push(`Status: ${STATUS[t.status]} → ${STATUS[ST.AGENDADA]}`); }
    if (!t.resp) { patch.crf9e_responsavel = me(); ev.push(`Responsável: ninguém → ${me()}`); }
    try {
      const n = await salvar(t, patch, ev, s.msg.trim());
      toast("Reunião confirmada");
      if (janela) janela.location = linkTeams(n, ini, fim);
      abrirReuniao(n.id);
      render(tab);
    } catch (e) {
      if (janela) janela.close();
      dlg("Não foi possível confirmar a reunião: " + (e.message || e));
    }
  }

  /* ---------- exportar ---------- */
  function exportar() {
    const lst = tab === "chreq" ? visiveis : T;
    const q = (v) => '"' + String(v ?? "").replace(/"/g, '""') + '"';
    const cab = ["Nº", "Assunto", "Solicitante", "E-mail", "Tipo", "Tema", "Prioridade", "Status", "Responsável", "Prazo", "SLA", "Aberto em", "Resolvido em", "Origem", "Sistema", "Avaliação"];
    const linhas = lst.map((t) => [t.numero, t.titulo, t.sol.nome, t.sol.email, TIPOS[t.tipo], CATEGORIAS[t.cat], PRIORIDADES[t.pri] || "", STATUS[t.status], t.resp, fdt(t.prazo), t.sla.txt, fdt(t.criado), t.resolvidoEm ? fdt(t.resolvidoEm) : "", t.origem, t.sistema, t.avaliacao || ""].map(q).join(";"));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + [cab.map(q).join(";"), ...linhas].join("\n")], { type: "text/csv" }));
    a.download = `chamados-${ymd(new Date())}.csv`;
    a.click();
  }

  /* ---------- eventos ---------- */
  document.addEventListener("click", (e) => {
    const el = (sel) => e.target.closest(sel);
    let x;
    if ((x = el("[data-chslot]")) && !x.disabled) { const s = estadoReu(); return abrirReuniao(s.id, { ...s, slot: +x.dataset.chslot }); }
    if ((x = el("[data-chreuacao]"))) return acaoReuniao(x.dataset.chreuacao);
    if ((x = el("[data-chreu]"))) { e.preventDefault(); return abrirReuniao(x.dataset.chreu); }
    if ((x = el("[data-chc]"))) { x.checked ? SEL.add(x.dataset.chc) : SEL.delete(x.dataset.chc); e.stopPropagation(); return telaSolicitacoes(); }
    if ((x = el("[data-chkp]"))) { flt.pri = flt.pri === x.dataset.chkp ? "" : x.dataset.chkp; return telaSolicitacoes(); }
    if ((x = el("[data-chid]"))) return abrir(x.dataset.chid);
    if ((x = el("[data-chv]"))) { flt.v = x.dataset.chv; SEL.clear(); return telaSolicitacoes(); }
    if ((x = el("[data-chk]"))) { const k = x.dataset.chk; if (k === "reunioes") { reuView = "pendentes"; return go("chreu"); } return irPara({ v: k }); }
    if ((x = el("[data-chrv]"))) { reuView = x.dataset.chrv; return telaReunioes(); }
    if ((x = el("#chTrendRange button"))) { periodo = +x.dataset.d; return telaDashboard(); }
    if ((x = el("[data-chmodo]"))) { modalModo = x.dataset.chmodo; return abrir(modalId); }
    if ((x = el("[data-chnav]"))) {
      const lst = visiveis.length && visiveis.some((t) => t.id === modalId) ? visiveis : T;
      const i = lst.findIndex((t) => t.id === modalId) + +x.dataset.chnav;
      if (lst[i]) abrir(lst[i].id);
      return;
    }
    if ((x = el("#chEnviar"))) return enviar();
    if ((x = el("[data-chacao]"))) return acao(x.dataset.chacao);
    if ((x = el("[data-chtrello]"))) return enviarTrello(x.dataset.chtrello);
    if ((x = el("[data-chanexo]"))) {
      e.preventDefault();
      const t = T.find((y) => y.id === x.dataset.chanexo);
      return api.baixarAnexo(t.id, t.anexo).catch((er) => dlg(er.message));
    }
    if (el("#chWkPrev")) { semana.setDate(semana.getDate() - 7); return telaReunioes(); }
    if (el("#chWkNext")) { semana.setDate(semana.getDate() + 7); return telaReunioes(); }
    if (el("#chWkHoje")) { semana = segunda(new Date()); return telaReunioes(); }
    if (el("#chRefresh")) return carregar();
    if (el("#chExp")) return exportar();
    if (el("#chMs")) return conectar();
    if (el("#chClr")) { Object.assign(flt, { q: "", tipo: "", cat: "", pri: "", resp: "", orig: "", de: "", ate: "", enc: "30" }); return telaSolicitacoes(); }
    if (el("#chBcl")) { SEL.clear(); return telaSolicitacoes(); }
    if (el("#chBAssumir")) return emLote({ resp: me() }, `Assumir (responsável: ${me()})`);
  });
  document.addEventListener("input", (e) => {
    if (e.target.id === "chQ") { flt.q = e.target.value; return telaSolicitacoes(); }
    if (e.target.id === "chTexto" && modalId) (rascunhos[modalId] ||= {})[modalModo] = e.target.value;
  });
  document.addEventListener("change", (e) => {
    const t = e.target;
    const mapa = { chFTipo: "tipo", chFCat: "cat", chFPri: "pri", chFResp: "resp", chFOrig: "orig", chFDe: "de", chFAte: "ate", chFEnc: "enc" };
    if (mapa[t.id]) { flt[mapa[t.id]] = t.value; return telaSolicitacoes(); }
    if (t.id === "chBResp" && t.value) return emLote({ resp: t.value === "__none" ? "" : t.value }, t.value === "__none" ? "Tirar o responsável" : `Atribuir a ${t.value}`);
    if (t.id === "chBSt" && t.value) return emLote({ status: t.value }, `Mudar status para ${STATUS[t.value]}`);
    if (t.id === "chBPri" && t.value) return emLote({ pri: t.value }, `Mudar prioridade para ${PRIORIDADES[t.value]}`);
    if (t.id === "chPronta" && t.value !== "") {
      const box = $("#chTexto");
      box.value = (box.value.trim() ? box.value.trim() + "\n\n" : "") + RESPOSTAS_PRONTAS[+t.value][1];
      (rascunhos[modalId] ||= {}).resposta = box.value;
      t.value = "";
      return box.focus();
    }
    if (t.id === "chStEnvio") (rascunhos[modalId] ||= {}).stEnvio = t.value;
    if (t.dataset.chcampo) {
      const tk = T.find((x) => x.id === modalId);
      if (!tk) return;
      const campo = t.dataset.chcampo;
      if (campo === "status" && +t.value === ST.RESOLVIDO && !tk.resposta) { t.value = tk.status; return acao("resolver"); }
      return trabalhar(() => aplicar(tk, { [campo]: t.value }), "Chamado atualizado");
    }
    if (t.id === "chReuDia" || t.id === "chReuFmt") {
      const s = estadoReu();
      return abrirReuniao(s.id, { ...s, slot: t.id === "chReuDia" ? undefined : s.slot, msg: t.id === "chReuFmt" ? undefined : s.msg });
    }
  });
  document.addEventListener("keydown", (e) => {
    if (!$("#m4")?.classList.contains("on") || $("#m3")?.classList.contains("on")) return;
    if (e.key === "Escape") return $("#m4").classList.remove("on");
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
    if (e.key === "ArrowLeft") document.querySelector('[data-chnav="-1"]:not([disabled])')?.click();
    if (e.key === "ArrowRight") document.querySelector('[data-chnav="1"]:not([disabled])')?.click();
  });
  /* ---------- arrastar cards no quadro ---------- */
  document.addEventListener("dragstart", (e) => {
    const c = e.target.closest?.("[data-kbid]");
    if (!c) return;
    arrastando = c.dataset.kbid;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", arrastando);
    requestAnimationFrame(() => c.classList.add("arrastando"));
    document.querySelector("#chKb")?.classList.add("arrastando");
  });
  document.addEventListener("dragend", () => {
    arrastando = null;
    document.querySelectorAll(".kb-card.arrastando, .kb-col.sobre, #chKb.arrastando").forEach((x) => x.classList.remove("arrastando", "sobre"));
  });
  document.addEventListener("dragover", (e) => {
    const col = arrastando && e.target.closest?.("[data-kbst]");
    if (!col) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    document.querySelectorAll(".kb-col.sobre").forEach((x) => x !== col && x.classList.remove("sobre"));
    col.classList.add("sobre");
  });
  document.addEventListener("drop", (e) => {
    const col = arrastando && e.target.closest?.("[data-kbst]");
    if (!col) return;
    e.preventDefault();
    const id = arrastando;
    col.classList.remove("sobre");
    moverPara(id, +col.dataset.kbst);
  });
  // abre o calendário ao clicar em qualquer parte dos campos de data
  document.addEventListener("click", (e) => {
    const c = e.target.closest?.('#chreq input[type="date"], #chMb input[type="date"]');
    if (c && typeof c.showPicker === "function") try { c.showPicker(); } catch (_) {}
  });

  /* ---------- API usada pelo app.js ---------- */
  function render(qual) {
    atualizarBanner();
    if (!carregado && !carregando && !erro && (api.mode === "demo" || api.conectado())) carregar();
    if (qual === "chdash") telaDashboard();
    else if (qual === "chreq") telaSolicitacoes();
    else if (qual === "chreu") telaReunioes();
  }
  window.Chamados = { start, render, conectar, recarregar: () => carregar(), abrir };
})();
