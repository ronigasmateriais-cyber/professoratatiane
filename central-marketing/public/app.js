/* Central de Marketing — painel da agência */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ls = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} } };

const REDES = { instagram: ["Instagram", 2200], facebook: ["Facebook", 63206], tiktok: ["TikTok", 2200], google: ["Perfil Google", 1500], linkedin: ["LinkedIn", 3000], youtube: ["YouTube", 5000], whatsapp: ["WhatsApp", 700], x: ["X", 280] };
const LINK_REDE = { instagram: "https://www.instagram.com/", facebook: "https://business.facebook.com/latest/composer", tiktok: "https://www.tiktok.com/upload", google: "https://business.google.com/", linkedin: "https://www.linkedin.com/feed/", youtube: "https://studio.youtube.com/", whatsapp: "https://web.whatsapp.com/", x: "https://x.com/compose/post" };
const STATUS = { rascunho: "Rascunho", agendado: "Agendado", publicado: "Publicado" };
const APROV = { pendente: "Aguardando cliente", alteracoes: "Cliente pediu alterações", aprovado: "Aprovado pelo cliente" };
const PLAT = { google: "Google Ads", meta: "Meta (Face/Insta)", tiktok: "TikTok Ads", outra: "Outra" };
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

let K = ls.get("cm_k") || "";
let marcas = [], posts = [], aba = "resultados", marcaAtual = ls.get("cm_marca") || "";
let mesCal = new Date(); mesCal.setDate(1);

/* ---------- utilidades ---------- */
function toast(msg, ms = 2600) { const t = document.createElement("div"); t.className = "toast"; t.textContent = msg; document.body.append(t); setTimeout(() => t.remove(), ms); }
async function api(acao, extra = {}) {
  const r = await fetch("/api/painel", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ k: K, acao, ...extra }) });
  const d = await r.json().catch(() => ({ erro: "Sem resposta do servidor." }));
  if (r.status === 401) { sair(); throw new Error(d.erro); }
  if (!r.ok || d.erro) { toast(d.erro || "Erro"); throw new Error(d.erro); }
  return d;
}
const brl = (n) => (n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const int = (n) => Math.round(n || 0).toLocaleString("pt-BR");
const pct = (n) => (isFinite(n) ? (n * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%" : "—");
const dataHora = (t) => t ? new Date(t).toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "sem data";
const hojeISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const isoDia = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
const toLocalInput = (t) => { if (!t) return ""; const d = new Date(t); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const imgURL = (id) => "/api/img/" + id;
const marcaDe = (id) => marcas.find((m) => m.id === id);
const postsDaMarca = () => (marcaAtual ? posts.filter((p) => p.marca === marcaAtual) : posts);
const linkCliente = (m) => `${location.origin}/c/${m.id}/${m.token}`;
const tagStatus = (p) => `<span class="tag t-${p.status}">${STATUS[p.status]}</span>` + (APROV[p.aprovacao] ? ` <span class="tag t-${p.aprovacao}">${APROV[p.aprovacao]}</span>` : "") + (p.status === "agendado" && p.quando < Date.now() ? ` <span class="tag t-alteracoes">Hora passou</span>` : "");
const iniciais = (s) => String(s || "?").split(/\s+/).map((x) => x[0]).slice(0, 2).join("").toUpperCase();
function modal(html) { $("#mGenC").innerHTML = html; $("#mGen").classList.remove("oculto"); return $("#mGenC"); }
const fecharModal = () => $("#mGen").classList.add("oculto");
$("#mGen").addEventListener("click", (e) => { if (e.target.id === "mGen" || e.target.closest("[data-fechar]")) fecharModal(); });

/* ---------- entrada ---------- */
function sair() { K = ""; ls.set("cm_k", null); $("#app").classList.add("oculto"); $("#telaEntrar").classList.remove("oculto"); }
$("#fEntrar").addEventListener("submit", async (e) => {
  e.preventDefault(); $("#eEntrar").textContent = "";
  K = $("#senha").value;
  const r = await fetch("/api/painel", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ k: K, acao: "entrar" }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { $("#eEntrar").textContent = d.erro || "Não deu para entrar."; return; }
  ls.set("cm_k", K); iniciar();
});

async function iniciar() {
  $("#telaEntrar").classList.add("oculto"); $("#app").classList.remove("oculto");
  await recarregar();
  if (!marcas.length) { aba = "marcas"; render(); editarMarca(); return; }
  render();
}
async function recarregar() {
  const [a, b] = await Promise.all([api("marcas"), api("posts")]);
  marcas = a.marcas; posts = b.posts;
  if (!marcaDe(marcaAtual)) marcaAtual = marcas[0]?.id || "";
  $("#marcaSel").innerHTML = marcas.map((m) => `<option value="${m.id}" ${m.id === marcaAtual ? "selected" : ""}>${esc(m.nome)}</option>`).join("");
}
$("#marcaSel").addEventListener("change", (e) => { marcaAtual = e.target.value; ls.set("cm_marca", marcaAtual); render(); });
$("#abas").addEventListener("click", (e) => { const b = e.target.closest("[data-aba]"); if (!b) return; aba = b.dataset.aba; render(); });
$("#bNovoPost").addEventListener("click", () => abrirPost(null));

function render() {
  $$("#abas button").forEach((b) => b.classList.toggle("on", b.dataset.aba === aba));
  const c = $("#conteudo");
  ({ resultados, inicio, calendario, posts: listaPosts, aprovacoes, kws, anuncios, relatorio, marcas: telaMarcas })[aba](c);
}
const precisaMarca = (c, titulo) => {
  if (marcaAtual) return false;
  c.innerHTML = `<h1>${titulo}</h1><div class="card vazio">Escolha uma marca lá em cima para ver esta parte.<br><br>${marcas.map((m) => `<button data-esc="${m.id}" style="margin:4px"><span class="bolinha" style="--c:${m.cor}"></span> ${esc(m.nome)}</button>`).join("")}</div>`;
  $$("[data-esc]", c).forEach((b) => b.onclick = () => { marcaAtual = b.dataset.esc; ls.set("cm_marca", marcaAtual); $("#marcaSel").value = marcaAtual; render(); });
  return true;
};

/* ---------- Resultados (tela principal) ---------- */
function resultados(c) {
  if (precisaMarca(c, "Resultados")) return;
  c.innerHTML = `<div class="row"><span class="sp"></span><button id="bRel">📄 Relatório do mês / mandar no WhatsApp</button></div>
    <div id="rA"></div><div id="rK" style="margin-top:28px"></div>`;
  $("#bRel").onclick = () => { aba = "relatorio"; render(); };
  anuncios($("#rA")); kws($("#rK"));
}

/* ---------- Início ---------- */
function inicio(c) {
  const ps = postsDaMarca(), agora = Date.now(), semana = agora + 7 * 864e5;
  const paraPublicar = ps.filter((p) => p.status === "agendado" && p.quando && p.quando <= agora + 2 * 36e5 && p.aprovacao !== "pendente" && p.aprovacao !== "alteracoes").sort((a, b) => a.quando - b.quando);
  const proximos = ps.filter((p) => p.status === "agendado" && p.quando > agora && p.quando <= semana).sort((a, b) => a.quando - b.quando);
  const kpi = (v, l, cor = "") => `<div class="card kpi"><div class="v" style="color:${cor}">${v}</div><div class="l">${l}</div></div>`;
  const nome = marcaAtual ? esc(marcaDe(marcaAtual)?.nome) : "Todas as marcas";
  c.innerHTML = `<h1>${nome}</h1>
  <div class="grid g4">
    ${kpi(paraPublicar.length, "Para publicar agora", paraPublicar.length ? "var(--bad)" : "")}
    ${kpi(proximos.length, "Agendados (7 dias)")}
    ${kpi(ps.filter((p) => p.aprovacao === "pendente").length, "Aguardando cliente", "var(--warn)")}
    ${kpi(ps.filter((p) => p.aprovacao === "alteracoes").length, "Alterações pedidas", "var(--bad)")}
    ${kpi(ps.filter((p) => p.status === "rascunho").length, "Rascunhos")}
    ${kpi(ps.filter((p) => p.status === "publicado" && p.quando > agora - 30 * 864e5).length, "Publicados (30 dias)", "var(--ok)")}
  </div>
  <div class="grid g2" style="margin-top:14px">
    <div class="card"><h2>📤 Hora de publicar</h2>${paraPublicar.length ? paraPublicar.map(linhaPost).join("") : `<p class="mut">Nada pendente agora. 👍</p>`}</div>
    <div class="card"><h2>📅 Próximos 7 dias</h2>${proximos.length ? proximos.map(linhaPost).join("") : `<p class="mut">Nenhum post agendado. <a href="#" data-novo>Criar um</a></p>`}</div>
  </div>
  ${!marcaAtual ? `<h2 style="margin-top:20px">Marcas</h2><div class="grid g2">${marcas.map((m) => `
    <div class="card" style="border-left:5px solid ${m.cor};cursor:pointer" data-esc="${m.id}">
      <div class="row"><b>${esc(m.nome)}</b><span class="sp"></span><span class="mut small">${esc(m.setor)}</span></div>
      <div class="row small" style="margin-top:8px">
        <span class="tag t-agendado">${m.semana} na semana</span>
        ${m.pendentes ? `<span class="tag t-pendente">${m.pendentes} aguardando</span>` : ""}
        ${m.alteracoes ? `<span class="tag t-alteracoes">${m.alteracoes} alterações</span>` : ""}
        ${m.atrasados ? `<span class="tag t-alteracoes">${m.atrasados} hora passou</span>` : ""}
        ${m.rascunhos ? `<span class="tag t-rascunho">${m.rascunhos} rascunhos</span>` : ""}
      </div></div>`).join("")}</div>` : ""}`;
  ligarLinhas(c);
  $$("[data-esc]", c).forEach((b) => b.onclick = () => { marcaAtual = b.dataset.esc; ls.set("cm_marca", marcaAtual); $("#marcaSel").value = marcaAtual; render(); });
  $$("[data-novo]", c).forEach((b) => b.onclick = (e) => { e.preventDefault(); abrirPost(null); });
}
function linhaPost(p) {
  const m = marcaDe(p.marca);
  const capa = p.midias[0] ? `<img src="${imgURL(p.midias[0])}" style="width:46px;height:46px;object-fit:cover;border-radius:7px" loading="lazy" onerror="this.style.display='none'">` : `<div style="width:46px;height:46px;border-radius:7px;background:var(--chip);display:grid;place-items:center">📝</div>`;
  return `<div class="row" style="padding:8px 0;border-bottom:1px solid var(--bd);cursor:pointer;flex-wrap:nowrap" data-post="${p.marca}/${p.id}">
    ${capa}<div style="min-width:0;flex:1"><div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><b>${esc(p.titulo || p.legenda.slice(0, 50) || "Sem título")}</b></div>
    <div class="small mut">${m ? `<span class="bolinha" style="--c:${m.cor}"></span> ${esc(m.nome)} · ` : ""}${dataHora(p.quando)} · ${p.redes.map((r) => REDES[r]?.[0]).join(", ") || "sem rede"}</div>
    <div class="small" style="margin-top:3px">${tagStatus(p)}</div></div></div>`;
}
function ligarLinhas(c) { $$("[data-post]", c).forEach((el) => el.onclick = () => { const [m, id] = el.dataset.post.split("/"); abrirPost(posts.find((p) => p.marca === m && p.id === id)); }); }

/* ---------- Calendário ---------- */
function calendario(c) {
  const ano = mesCal.getFullYear(), mes = mesCal.getMonth();
  const ini = new Date(ano, mes, 1); ini.setDate(1 - ini.getDay());
  const ps = postsDaMarca().filter((p) => p.quando);
  const porDia = {};
  ps.forEach((p) => (porDia[isoDia(p.quando)] ||= []).push(p));
  let dias = "";
  for (let i = 0; i < 42; i++) {
    const d = new Date(ini); d.setDate(ini.getDate() + i);
    const k = isoDia(d);
    const lista = (porDia[k] || []).sort((a, b) => a.quando - b.quando);
    dias += `<div class="d ${d.getMonth() !== mes ? "fora" : ""} ${k === hojeISO() ? "hoje" : ""}" data-dia="${k}">
      <div class="n">${d.getDate()}</div>
      ${lista.map((p) => `<div class="p t-${p.aprovacao === "pendente" || p.aprovacao === "alteracoes" ? p.aprovacao : p.status}" style="--c:${marcaDe(p.marca)?.cor || "#2563eb"}" draggable="true" data-post="${p.marca}/${p.id}" title="${esc(p.titulo || p.legenda.slice(0, 60))}">${new Date(p.quando).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })} ${esc(p.titulo || p.legenda.slice(0, 30))}</div>`).join("")}
    </div>`;
  }
  const agora = Date.now();
  const paraPublicar = postsDaMarca().filter((p) => p.status === "agendado" && p.quando && p.quando <= agora + 2 * 36e5 && p.aprovacao !== "pendente" && p.aprovacao !== "alteracoes").sort((a, b) => a.quando - b.quando);
  const rascunhos = postsDaMarca().filter((p) => p.status === "rascunho");
  c.innerHTML = `${paraPublicar.length ? `<div class="card" style="margin-bottom:14px;border-left:5px solid var(--bad)"><h2>📤 Hora de publicar</h2>${paraPublicar.map(linhaPost).join("")}</div>` : ""}
    ${rascunhos.length ? `<details class="card" style="margin-bottom:14px"><summary><b>📝 Rascunhos (${rascunhos.length})</b></summary>${rascunhos.map(linhaPost).join("")}</details>` : ""}
    <div class="row"><h1 style="margin:0">Posts</h1><span class="sp"></span>
    <button id="cAnt">‹</button><b style="min-width:150px;text-align:center">${MESES[mes]} ${ano}</b><button id="cProx">›</button><button id="cHoje">Hoje</button></div>
    <p class="mut small">Toque num dia para criar um post. No dia, ele aparece em “Hora de publicar”.</p>
    <div class="cal">${["dom", "seg", "ter", "qua", "qui", "sex", "sáb"].map((x) => `<div class="dn">${x}</div>`).join("")}${dias}</div>
    <div class="row small" style="margin-top:10px"><span class="tag t-agendado">Agendado</span><span class="tag t-publicado">Publicado</span></div>`;
  ligarLinhas(c);
  $("#cAnt").onclick = () => { mesCal.setMonth(mesCal.getMonth() - 1); render(); };
  $("#cProx").onclick = () => { mesCal.setMonth(mesCal.getMonth() + 1); render(); };
  $("#cHoje").onclick = () => { mesCal = new Date(); mesCal.setDate(1); render(); };
  $$(".p", c).forEach((el) => {
    el.onclick = (e) => { e.stopPropagation(); const [m, id] = el.dataset.post.split("/"); abrirPost(posts.find((p) => p.marca === m && p.id === id)); };
    el.ondragstart = (e) => e.dataTransfer.setData("text/plain", el.dataset.post);
  });
  $$(".d", c).forEach((el) => {
    el.onclick = () => { const d = new Date(el.dataset.dia + "T10:00"); abrirPost(null, d.getTime()); };
    el.ondragover = (e) => { e.preventDefault(); el.classList.add("sobre"); };
    el.ondragleave = () => el.classList.remove("sobre");
    el.ondrop = async (e) => {
      e.preventDefault(); el.classList.remove("sobre");
      const [m, id] = e.dataTransfer.getData("text/plain").split("/");
      const p = posts.find((x) => x.marca === m && x.id === id); if (!p) return;
      const velho = new Date(p.quando), novo = new Date(el.dataset.dia + "T00:00");
      novo.setHours(velho.getHours(), velho.getMinutes());
      if (isoDia(velho) === el.dataset.dia) return;
      const { post } = await api("salvarPost", { marca: m, id, dados: { ...p, quando: novo.getTime() } });
      Object.assign(p, post); toast("Data mudada" + (post.aprovacao === "pendente" ? " — foi de novo para o cliente aprovar" : "")); render();
    };
  });
}

/* ---------- Lista de posts ---------- */
let filtro = { st: "", q: "" };
function listaPosts(c) {
  c.innerHTML = `<div class="row"><h1 style="margin:0">Posts</h1><span class="sp"></span>
    <select id="fSt" style="width:auto"><option value="">Todos</option><option value="rascunho">Rascunhos</option><option value="agendado">Agendados</option><option value="publicado">Publicados</option><option value="pendente">Aguardando cliente</option><option value="alteracoes">Alterações pedidas</option></select>
    <input id="fQ" placeholder="Buscar…" style="width:180px"></div><div class="card" style="margin-top:12px" id="lista"></div>`;
  $("#fSt").value = filtro.st; $("#fQ").value = filtro.q;
  const desenhar = () => {
    const q = filtro.q.toLowerCase();
    const ps = postsDaMarca().filter((p) => (!filtro.st || p.status === filtro.st || p.aprovacao === filtro.st) && (!q || (p.titulo + " " + p.legenda + " " + p.hashtags).toLowerCase().includes(q)))
      .sort((a, b) => (b.quando || b.atualizado) - (a.quando || a.atualizado));
    $("#lista").innerHTML = ps.length ? ps.map(linhaPost).join("") : `<div class="vazio">Nenhum post.</div>`;
    ligarLinhas($("#lista"));
  };
  $("#fSt").onchange = (e) => { filtro.st = e.target.value; desenhar(); };
  $("#fQ").oninput = (e) => { filtro.q = e.target.value; desenhar(); };
  desenhar();
}

/* ---------- Aprovações ---------- */
function aprovacoes(c) {
  const ps = postsDaMarca();
  const pend = ps.filter((p) => p.aprovacao === "pendente").sort((a, b) => a.quando - b.quando);
  const alt = ps.filter((p) => p.aprovacao === "alteracoes");
  const ms = marcaAtual ? [marcaDe(marcaAtual)] : marcas.filter((m) => m.exigeAprovacao);
  c.innerHTML = `<h1>Aprovações do cliente</h1>
  <p class="mut small">Nas marcas com “cliente aprova os posts” ligado, todo post com data vai para o cliente aprovar no link dele, sem senha. Se o cliente pedir mudança, o post volta para cá com o comentário.</p>
  <div class="grid g2">
    <div class="card"><h2>✏️ Alterações pedidas (${alt.length})</h2>${alt.map((p) => linhaPost(p) + `<div class="small" style="padding:6px 0 10px">💬 <i>${esc(p.comentarioCliente)}</i></div>`).join("") || `<p class="mut">Nenhuma.</p>`}</div>
    <div class="card"><h2>⏳ Aguardando o cliente (${pend.length})</h2>${pend.map(linhaPost).join("") || `<p class="mut">Nenhum.</p>`}</div>
  </div>
  <h2 style="margin-top:18px">Links dos clientes</h2>
  <div class="grid g2">${ms.map((m) => `<div class="card"><div class="row"><span class="bolinha" style="--c:${m.cor}"></span><b>${esc(m.nome)}</b><span class="sp"></span>${m.exigeAprovacao ? `<span class="tag t-aprovado">aprovação ligada</span>` : `<span class="tag">aprovação desligada</span>`}</div>
    <input readonly value="${linkCliente(m)}" style="margin-top:8px;font-size:12px" onclick="this.select()">
    <div class="row" style="margin-top:8px"><button class="sm" data-copiar="${m.id}">Copiar link</button>${m.whatsapp ? `<a class="btn sm ok" target="_blank" href="https://wa.me/${m.whatsapp.length <= 11 ? "55" + m.whatsapp : m.whatsapp}?text=${encodeURIComponent(`Olá${m.contato ? ", " + m.contato : ""}! Os posts da ${m.nome} estão prontos para você aprovar: ${linkCliente(m)}`)}">Enviar no WhatsApp</a>` : ""}</div></div>`).join("") || `<p class="mut">Nenhuma marca com aprovação ligada. Ligue em Marcas → editar.</p>`}</div>`;
  ligarLinhas(c);
  $$("[data-copiar]", c).forEach((b) => b.onclick = () => { navigator.clipboard.writeText(linkCliente(marcaDe(b.dataset.copiar))); toast("Link copiado"); });
}

/* ---------- Palavras-chave ---------- */
function sparkline(pos) {
  if (pos.length < 2) return "";
  const w = 110, h = 28, max = Math.max(...pos.map((x) => x.p)), min = Math.min(...pos.map((x) => x.p)), r = max - min || 1;
  const pts = pos.map((x, i) => `${(i / (pos.length - 1)) * (w - 4) + 2},${((x.p - min) / r) * (h - 6) + 3}`).join(" ");
  return `<svg class="spark" viewBox="0 0 ${w} ${h}"><polyline fill="none" stroke="var(--pri)" stroke-width="2" points="${pts}"/></svg>`;
}
async function kws(c) {
  if (precisaMarca(c, "Palavras-chave")) return;
  c.innerHTML = `<h1>🔎 Posição no Google</h1><div class="card vazio">Carregando…</div>`;
  const { kws: lista } = await api("kws", { marca: marcaAtual });
  lista.sort((a, b) => (a.posicoes.at(-1)?.p || 999) - (b.posicoes.at(-1)?.p || 999));
  const top3 = lista.filter((k) => k.posicoes.at(-1)?.p <= 3).length, top10 = lista.filter((k) => k.posicoes.at(-1)?.p <= 10).length;
  const m = marcaDe(marcaAtual);
  c.innerHTML = `<h1>🔎 Posição no Google</h1>
  <p class="mut small">Em que lugar sua loja aparece quando alguém pesquisa no Google.</p>
  
  <div class="card" style="margin-top:14px"><div class="tabela"><table><thead><tr><th>Palavra-chave</th><th>Posição</th><th>Variação</th><th>Melhor</th><th>Busca/mês</th><th>Evolução</th><th>Anotar hoje</th><th></th></tr></thead><tbody>
  ${lista.map((k) => {
    const a = k.posicoes.at(-1)?.p, b = k.posicoes.at(-2)?.p, melhor = k.posicoes.length ? Math.min(...k.posicoes.map((x) => x.p)) : null;
    const v = a && b ? b - a : 0;
    return `<tr><td><b>${esc(k.termo)}</b><div class="small mut"><a target="_blank" href="https://www.google.com/search?q=${encodeURIComponent(k.termo)}">ver no Google ↗</a></div></td>
    <td><b>${a ? (a > 100 ? "100+" : a + "º") : "—"}</b></td><td>${v > 0 ? `<span style="color:var(--ok)">▲ ${v}</span>` : v < 0 ? `<span class="bad">▼ ${-v}</span>` : "—"}</td>
    <td>${melhor ? melhor + "º" : "—"}</td><td>${k.volume != null ? int(k.volume) : "—"}</td><td>${sparkline(k.posicoes)}</td>
    <td><div class="row" style="flex-wrap:nowrap"><input type="number" min="1" max="101" placeholder="pos." style="width:72px;padding:5px" data-pos="${k.id}"><button class="sm" data-salvapos="${k.id}">OK</button></div></td>
    <td><button class="sm bad" data-apaga="${k.id}">✕</button></td></tr>`;
  }).join("") || `<tr><td colspan="8" class="vazio">Nenhuma palavra-chave ainda.</td></tr>`}
  </tbody></table></div></div>
  <div class="card" style="margin-top:14px"><h2>Adicionar palavras-chave</h2>
    <label>Uma por linha</label><textarea id="kNovas" rows="4" placeholder="${esc((m.setor || "loja") + " em " + (m.cidade || "sua cidade"))}"></textarea>
    <div class="grid g2"><div><label>Página do site (opcional)</label><input id="kUrl" placeholder="${esc(m.site || "https://")}"></div><div><label>Buscas por mês (opcional)</label><input id="kVol" type="number" min="0"></div></div>
    <button class="pri" id="kAdd" style="margin-top:12px">Adicionar</button>
    <p class="small mut">Ideias: “${esc(m.setor || "produto")} perto de mim”, “${esc(m.setor || "produto")} ${esc(m.cidade || "")}”, “melhor ${esc(m.setor || "loja")} ${esc(m.cidade || "")}”, nome da marca.</p></div>`;
  $("#kAdd").onclick = async () => { await api("salvarKw", { marca: marcaAtual, termos: $("#kNovas").value, url: $("#kUrl").value, volume: $("#kVol").value }); toast("Adicionadas"); kws(c); };
  $$("[data-salvapos]", c).forEach((b) => b.onclick = async () => { const v = $(`[data-pos="${b.dataset.salvapos}"]`).value; if (!v) return; await api("posicaoKw", { marca: marcaAtual, id: b.dataset.salvapos, posicao: v, dia: hojeISO() }); toast("Posição anotada"); kws(c); });
  $$("[data-apaga]", c).forEach((b) => b.onclick = async () => { if (!confirm("Parar de acompanhar esta palavra-chave?")) return; await api("apagarKw", { marca: marcaAtual, id: b.dataset.apaga }); kws(c); });
}

/* ---------- Anúncios ---------- */
let periodo = 30;
const somar = (ls_, desde) => ls_.filter((x) => !desde || x.d >= desde).reduce((s, x) => ({ gasto: s.gasto + x.gasto, cliques: s.cliques + x.cliques, impressoes: s.impressoes + x.impressoes, conversoes: s.conversoes + x.conversoes, receita: s.receita + x.receita }), { gasto: 0, cliques: 0, impressoes: 0, conversoes: 0, receita: 0 });
const desdeDe = (dias) => (dias ? isoDia(Date.now() - (dias - 1) * 864e5) : "");
function grafico(camps, dias) {
  const n = Math.min(dias || 60, 60), ds = [];
  for (let i = n - 1; i >= 0; i--) ds.push(isoDia(Date.now() - i * 864e5));
  const g = ds.map((d) => camps.reduce((s, c) => { const l = c.lancamentos.find((x) => x.d === d); return { gasto: s.gasto + (l?.gasto || 0), conv: s.conv + (l?.conversoes || 0) }; }, { gasto: 0, conv: 0 }));
  const mg = Math.max(1, ...g.map((x) => x.gasto)), mc = Math.max(1, ...g.map((x) => x.conv));
  const W = 600, H = 150, bw = W / n;
  const bars = g.map((x, i) => `<rect x="${i * bw + 1}" y="${H - (x.gasto / mg) * (H - 10)}" width="${Math.max(1, bw - 2)}" height="${(x.gasto / mg) * (H - 10)}" fill="var(--pri)" opacity=".35"><title>${ds[i]}: ${brl(x.gasto)} · ${x.conv} conversões</title></rect>`).join("");
  const line = g.map((x, i) => `${i * bw + bw / 2},${H - (x.conv / mc) * (H - 10)}`).join(" ");
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:160px" preserveAspectRatio="none">${bars}<polyline points="${line}" fill="none" stroke="var(--ok)" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>
  <div class="row small mut"><span><span class="bolinha" style="--c:#2563eb;opacity:.5"></span> gasto por dia (máx. ${brl(mg)})</span><span><span class="bolinha" style="--c:#16a34a"></span> conversões</span><span class="sp"></span>${ds[0].split("-").reverse().join("/")} a hoje</div>`;
}
async function anuncios(c) {
  if (precisaMarca(c, "Anúncios")) return;
  c.innerHTML = `<h1>Anúncios</h1><div class="card vazio">Carregando…</div>`;
  const { camps } = await api("camps", { marca: marcaAtual });
  const desde = desdeDe(periodo);
  const t = somar(camps.flatMap((x) => x.lancamentos), desde);
  const kpi = (v, l) => `<div class="card kpi"><div class="v">${v}</div><div class="l">${l}</div></div>`;
  c.innerHTML = `<div class="row"><h1 style="margin:0">💰 Anúncios</h1><span class="sp"></span>
    <select id="aPer" style="width:auto"><option value="7">Últimos 7 dias</option><option value="30">Últimos 30 dias</option><option value="90">Últimos 90 dias</option><option value="0">Tudo</option></select>
    <button class="pri" id="aNova">+ Campanha</button></div>
  <p class="mut small">Quanto gastou e quantos clientes vieram.</p>
  <div class="grid g4" style="grid-template-columns:repeat(2,1fr)">${kpi(brl(t.gasto), "Investido")}${kpi(int(t.conversoes), "Clientes que chamaram")}${kpi(brl(t.gasto / t.conversoes || 0), "Custo por cliente")}${kpi(int(t.cliques), "Cliques")}</div>
  <div class="card" style="margin-top:14px">${grafico(camps, periodo)}</div>
  <div class="card" style="margin-top:14px"><div class="tabela"><table><thead><tr><th>Campanha</th><th>Status</th><th>Orç./dia</th><th>Investido</th><th>Cliques</th><th>CPC</th><th>Conv.</th><th>Custo/conv.</th><th></th></tr></thead><tbody>
  ${camps.map((x) => { const s = somar(x.lancamentos, desde); return `<tr><td><b>${esc(x.nome)}</b><div class="small mut">${PLAT[x.plataforma]}${x.objetivo ? " · " + esc(x.objetivo) : ""}</div></td>
    <td><span class="tag ${x.status === "ativa" ? "t-publicado" : x.status === "pausada" ? "t-pendente" : "t-rascunho"}">${x.status}</span></td><td>${brl(x.orcamentoDia)}</td><td>${brl(s.gasto)}</td><td>${int(s.cliques)}</td><td>${brl(s.gasto / s.cliques || 0)}</td><td>${int(s.conversoes)}</td><td>${brl(s.gasto / s.conversoes || 0)}</td>
    <td><div class="row" style="flex-wrap:nowrap"><button class="sm pri" data-lanca="${x.id}">Anotar resultado</button><button class="sm" data-edita="${x.id}">Editar</button></div></td></tr>`; }).join("") || `<tr><td colspan="9" class="vazio">Nenhuma campanha ainda.</td></tr>`}
  </tbody></table></div></div>`;
  $("#aPer").value = String(periodo);
  $("#aPer").onchange = (e) => { periodo = +e.target.value; anuncios(c); };
  $("#aNova").onclick = () => editarCamp(null, () => anuncios(c));
  $$("[data-edita]", c).forEach((b) => b.onclick = () => editarCamp(camps.find((x) => x.id === b.dataset.edita), () => anuncios(c)));
  $$("[data-lanca]", c).forEach((b) => b.onclick = () => lancarCamp(camps.find((x) => x.id === b.dataset.lanca), () => anuncios(c)));
}
function editarCamp(x, depois) {
  const el = modal(`<div class="row"><h2 style="margin:0">${x ? "Editar campanha" : "Nova campanha"}</h2><span class="sp"></span><button data-fechar>✕</button></div>
    <label>Nome</label><input id="cNome" value="${esc(x?.nome)}">
    <div class="grid g2"><div><label>Plataforma</label><select id="cPlat">${Object.entries(PLAT).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></div>
    <div><label>Objetivo</label><input id="cObj" value="${esc(x?.objetivo)}" placeholder="Mensagens no WhatsApp, vendas, visitas…"></div>
    <div><label>Orçamento por dia (R$)</label><input id="cOrc" type="number" step="0.01" value="${x?.orcamentoDia || ""}"></div>
    <div><label>Início</label><input id="cIni" type="date" value="${x?.inicio || hojeISO()}"></div>
    <div><label>Status</label><select id="cSt"><option value="ativa">Ativa</option><option value="pausada">Pausada</option><option value="encerrada">Encerrada</option></select></div></div>
    <div class="row" style="margin-top:14px">${x ? `<button class="bad" id="cDel">Apagar</button>` : ""}<span class="sp"></span><button class="pri" id="cSalva">Salvar</button></div>`);
  if (x) { $("#cPlat", el).value = x.plataforma; $("#cSt", el).value = x.status; }
  $("#cSalva", el).onclick = async () => { await api("salvarCamp", { marca: marcaAtual, id: x?.id, dados: { nome: $("#cNome").value, plataforma: $("#cPlat").value, objetivo: $("#cObj").value, orcamentoDia: $("#cOrc").value, inicio: $("#cIni").value, status: $("#cSt").value } }); fecharModal(); depois(); };
  if (x) $("#cDel", el).onclick = async () => { if (!confirm("Apagar a campanha e todos os resultados anotados?")) return; await api("apagarCamp", { marca: marcaAtual, id: x.id }); fecharModal(); depois(); };
}
function lancarCamp(x, depois) {
  const el = modal(`<div class="row"><h2 style="margin:0">Resultado — ${esc(x.nome)}</h2><span class="sp"></span><button data-fechar>✕</button></div>
    <p class="small mut">Copie os números do dia no gerenciador (${PLAT[x.plataforma]}). Se anotar o mesmo dia de novo, substitui.</p>
    <div class="grid g2"><div><label>Dia</label><input id="lD" type="date" value="${hojeISO()}"></div><div><label>Valor gasto (R$)</label><input id="lG" type="number" step="0.01"></div>
    <div><label>Impressões</label><input id="lI" type="number"></div><div><label>Cliques</label><input id="lC" type="number"></div>
    <div><label>Conversões / leads / mensagens</label><input id="lV" type="number"></div><div><label>Vendas geradas (R$, opcional)</label><input id="lR" type="number" step="0.01"></div></div>
    <div class="row" style="margin-top:14px"><span class="sp"></span><button class="pri" id="lSalva">Salvar</button></div>
    ${x.lancamentos.length ? `<h3 style="margin-top:16px">Últimos lançamentos</h3><div class="tabela"><table><tr><th>Dia</th><th>Gasto</th><th>Cliques</th><th>Conv.</th><th></th></tr>${x.lancamentos.slice(-10).reverse().map((l) => `<tr><td>${l.d.split("-").reverse().join("/")}</td><td>${brl(l.gasto)}</td><td>${l.cliques}</td><td>${l.conversoes}</td><td><button class="sm bad" data-rem="${l.d}">✕</button></td></tr>`).join("")}</table></div>` : ""}`);
  const preencher = () => { const l = x.lancamentos.find((y) => y.d === $("#lD").value); $("#lG").value = l?.gasto ?? ""; $("#lI").value = l?.impressoes ?? ""; $("#lC").value = l?.cliques ?? ""; $("#lV").value = l?.conversoes ?? ""; $("#lR").value = l?.receita || ""; };
  preencher(); $("#lD", el).onchange = preencher;
  $("#lSalva", el).onclick = async () => { await api("lancarCamp", { marca: marcaAtual, id: x.id, dia: $("#lD").value, gasto: $("#lG").value, impressoes: $("#lI").value, cliques: $("#lC").value, conversoes: $("#lV").value, receita: $("#lR").value }); fecharModal(); toast("Anotado"); depois(); };
  $$("[data-rem]", el).forEach((b) => b.onclick = async () => { await api("lancarCamp", { marca: marcaAtual, id: x.id, dia: b.dataset.rem, remover: true }); fecharModal(); depois(); });
}

/* ---------- Relatório ---------- */
let mesRel = new Date().toISOString().slice(0, 7);
async function relatorio(c) {
  if (precisaMarca(c, "Relatório")) return;
  const m = marcaDe(marcaAtual);
  c.innerHTML = `<h1>Relatório</h1><div class="card vazio">Montando…</div>`;
  const [{ camps }, { kws: lista }] = await Promise.all([api("camps", { marca: m.id }), api("kws", { marca: m.id })]);
  const [a, me] = mesRel.split("-").map(Number);
  const ini = `${mesRel}-01`, fim = isoDia(new Date(a, me, 0));
  const noMes = (t) => t && isoDia(t) >= ini && isoDia(t) <= fim;
  const pubs = posts.filter((p) => p.marca === m.id && p.status === "publicado" && noMes(p.quando)).sort((x, y) => x.quando - y.quando);
  const porRede = {}; pubs.forEach((p) => p.redes.forEach((r) => porRede[r] = (porRede[r] || 0) + 1));
  const lancs = camps.flatMap((x) => x.lancamentos.filter((l) => l.d >= ini && l.d <= fim));
  const t = somar(lancs, "");
  const kwMes = lista.map((k) => { const ps = k.posicoes.filter((x) => x.d <= fim); const ant = k.posicoes.filter((x) => x.d < ini).at(-1)?.p; return { termo: k.termo, atual: ps.at(-1)?.p, ant }; }).filter((k) => k.atual);
  const resumo = `📊 *Relatório ${MESES[me - 1]} ${a} — ${m.nome}*\n\n📱 Posts publicados: ${pubs.length}${Object.keys(porRede).length ? " (" + Object.entries(porRede).map(([r, n]) => `${REDES[r][0]} ${n}`).join(", ") + ")" : ""}\n` +
    (t.gasto ? `\n💰 Anúncios: ${brl(t.gasto)} investidos\n👆 ${int(t.cliques)} cliques (${brl(t.gasto / t.cliques || 0)} por clique)\n🎯 ${int(t.conversoes)} conversões (${brl(t.gasto / t.conversoes || 0)} cada)\n` : "") +
    (kwMes.length ? `\n🔎 Google: ${kwMes.filter((k) => k.atual <= 10).length} de ${kwMes.length} palavras-chave na 1ª página\n` + kwMes.slice(0, 8).map((k) => `• ${k.termo}: ${k.atual}º${k.ant ? (k.ant > k.atual ? ` (subiu ${k.ant - k.atual})` : k.ant < k.atual ? ` (caiu ${k.atual - k.ant})` : "") : ""}`).join("\n") : "");
  c.innerHTML = `<div class="row naoimprime"><h1 style="margin:0">Relatório</h1><span class="sp"></span><input type="month" id="rMes" value="${mesRel}" style="width:auto">
    <button id="rImp">🖨️ Imprimir / PDF</button>${m.whatsapp ? `<a class="btn ok" target="_blank" href="https://wa.me/${m.whatsapp.length <= 11 ? "55" + m.whatsapp : m.whatsapp}?text=${encodeURIComponent(resumo)}">Enviar resumo no WhatsApp</a>` : `<button id="rCop">Copiar resumo</button>`}</div>
  <div class="card" style="margin-top:12px;border-top:6px solid ${m.cor}">
    <div class="row">${m.logo ? `<img src="${esc(m.logo)}" style="height:48px;border-radius:8px">` : ""}<div><h1 style="margin:0">${esc(m.nome)}</h1><div class="mut">Relatório de marketing · ${MESES[me - 1]} de ${a}</div></div></div>
    <h2 style="margin-top:20px">Redes sociais</h2>
    <div class="grid g4"><div class="card kpi"><div class="v">${pubs.length}</div><div class="l">posts publicados</div></div>${Object.entries(porRede).map(([r, n]) => `<div class="card kpi"><div class="v">${n}</div><div class="l">${REDES[r][0]}</div></div>`).join("")}</div>
    ${pubs.length ? `<div class="thumbs" style="margin-top:10px">${pubs.filter((p) => p.midias[0]).slice(0, 24).map((p) => `<div class="th"><img src="${imgURL(p.midias[0])}"></div>`).join("")}</div>` : ""}
    ${t.gasto || camps.length ? `<h2 style="margin-top:20px">Anúncios</h2>
    <div class="grid g4"><div class="card kpi"><div class="v">${brl(t.gasto)}</div><div class="l">investido</div></div><div class="card kpi"><div class="v">${int(t.impressoes)}</div><div class="l">pessoas alcançadas (impressões)</div></div><div class="card kpi"><div class="v">${int(t.cliques)}</div><div class="l">cliques · ${brl(t.gasto / t.cliques || 0)} cada</div></div><div class="card kpi"><div class="v">${int(t.conversoes)}</div><div class="l">conversões · ${brl(t.gasto / t.conversoes || 0)} cada</div></div>${t.receita ? `<div class="card kpi"><div class="v">${brl(t.receita)}</div><div class="l">em vendas · ${(t.receita / t.gasto).toFixed(1)}x o investido</div></div>` : ""}</div>
    <div class="tabela" style="margin-top:10px"><table><tr><th>Campanha</th><th>Investido</th><th>Cliques</th><th>Conversões</th></tr>${camps.map((x) => { const s = somar(x.lancamentos.filter((l) => l.d >= ini && l.d <= fim), ""); return s.gasto ? `<tr><td>${esc(x.nome)} <span class="mut small">${PLAT[x.plataforma]}</span></td><td>${brl(s.gasto)}</td><td>${int(s.cliques)}</td><td>${int(s.conversoes)}</td></tr>` : ""; }).join("")}</table></div>` : ""}
    ${kwMes.length ? `<h2 style="margin-top:20px">Posição no Google</h2><div class="tabela"><table><tr><th>Palavra-chave</th><th>Posição</th><th>Mês anterior</th></tr>${kwMes.map((k) => `<tr><td>${esc(k.termo)}</td><td><b>${k.atual}º</b></td><td>${k.ant ? k.ant + "º " + (k.ant > k.atual ? `<span style="color:var(--ok)">▲</span>` : k.ant < k.atual ? `<span class="bad">▼</span>` : "") : "—"}</td></tr>`).join("")}</table></div>` : ""}
  </div>`;
  $("#rMes").onchange = (e) => { mesRel = e.target.value; relatorio(c); };
  $("#rImp").onclick = () => print();
  $("#rCop") && ($("#rCop").onclick = () => { navigator.clipboard.writeText(resumo); toast("Resumo copiado"); });
}

/* ---------- Marcas ---------- */
function telaMarcas(c) {
  c.innerHTML = `<div class="row"><h1 style="margin:0">Lojas</h1><span class="sp"></span><button id="bBackup">⬇️ Cópia de segurança</button><button class="pri" id="bNovaMarca">+ Loja</button></div>
  <div class="grid g2" style="margin-top:12px">${marcas.map((m) => `<div class="card" style="border-left:5px solid ${m.cor}">
    <div class="row">${m.logo ? `<img src="${esc(m.logo)}" style="width:40px;height:40px;border-radius:8px;object-fit:cover">` : `<div class="prev"><div class="av" style="background:${m.cor}">${iniciais(m.nome)}</div></div>`}
    <div style="flex:1"><b>${esc(m.nome)}</b><div class="small mut">${esc(m.setor)}${m.cidade ? " · " + esc(m.cidade) : ""}</div></div><button class="sm" data-ed="${m.id}">Editar</button></div>
    <div class="small" style="margin-top:8px">${m.redes.map((r) => `<span class="tag">${REDES[r][0]}</span>`).join(" ")} ${m.exigeAprovacao ? `<span class="tag t-aprovado">cliente aprova</span>` : ""}</div>
    ${m.tom ? `<div class="small mut" style="margin-top:6px">Tom: ${esc(m.tom)}</div>` : ""}</div>`).join("") || `<div class="card vazio">Cadastre a primeira marca (cliente) para começar.</div>`}</div>`;
  c.insertAdjacentHTML("beforeend", `<div class="card" style="margin-top:20px"><h2>🔌 Números automáticos (Windsor)</h2>
    <p class="small mut">Cole aqui a chave da Windsor (API Key). Ela fica guardada só no servidor.</p>
    <div class="row"><input id="wChave" placeholder="Cole a chave aqui" autocomplete="off" style="flex:1;min-width:180px"><button class="pri" id="wSalva">Salvar</button></div>
    <p class="small" id="wSit">…</p></div>`);
  api("config").then((d) => { $("#wSit").innerHTML = d.windsor ? `✅ Chave salva (${esc(d.windsor)})` : `<span class="mut">Nenhuma chave salva ainda.</span>`; });
  $("#wSalva").onclick = async () => { const d = await api("salvarWindsor", { chave: $("#wChave").value }); $("#wChave").value = ""; $("#wSit").innerHTML = d.windsor ? `✅ Chave salva (${esc(d.windsor)})` : "Chave apagada."; toast("Salvo"); };
  $("#bNovaMarca").onclick = () => editarMarca();
  $$("[data-ed]", c).forEach((b) => b.onclick = () => editarMarca(marcaDe(b.dataset.ed)));
  $("#bBackup").onclick = async () => { const d = await api("backup"); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 1)], { type: "application/json" })); a.download = `central-marketing-${hojeISO()}.json`; a.click(); };
}
function editarMarca(m) {
  const el = modal(`<div class="row"><h2 style="margin:0">${m ? "Editar marca" : "Nova marca"}</h2><span class="sp"></span><button data-fechar>✕</button></div>
  <div class="grid g2"><div><label>Nome da marca</label><input id="mNome" value="${esc(m?.nome)}"></div><div><label>Ramo / setor</label><input id="mSetor" value="${esc(m?.setor)}" placeholder="Ex.: material de construção"></div>
  <div><label>Cidade</label><input id="mCid" value="${esc(m?.cidade)}"></div><div><label>Site</label><input id="mSite" value="${esc(m?.site)}" placeholder="https://"></div>
  <div><label>Cor da marca</label><input id="mCor" type="color" value="${m?.cor || "#2563eb"}" style="height:42px"></div><div><label>Link do logo (imagem)</label><input id="mLogo" value="${esc(m?.logo)}" placeholder="https://… ou envie abaixo"><input id="mLogoArq" type="file" accept="image/*" style="margin-top:4px;font-size:12px"></div></div>
  <input id="mTom" type="hidden" value="${esc(m?.tom)}"><input id="mPub" type="hidden" value="${esc(m?.publico)}">
  <label>Redes que a marca usa</label><div class="row" id="mRedes">${Object.entries(REDES).map(([k, v]) => `<label style="margin:0;color:var(--tx)"><input type="checkbox" value="${k}" ${m?.redes.includes(k) ? "checked" : ""}> ${v[0]}</label>`).join("")}</div>
  <h3 style="margin-top:16px">Cliente</h3>
  <div class="grid g2"><div><label>Nome do contato</label><input id="mCont" value="${esc(m?.contato)}"></div><div><label>WhatsApp do cliente (com DDD)</label><input id="mZap" value="${esc(m?.whatsapp)}" inputmode="tel"></div><div><label>E-mail</label><input id="mMail" value="${esc(m?.email)}"></div></div>
  <label style="color:var(--tx);margin-top:12px"><input type="checkbox" id="mAprov" ${m?.exigeAprovacao ? "checked" : ""}> O cliente aprova os posts antes de publicar</label>
  ${m ? `<div class="card small" style="margin-top:10px"><b>Link do cliente</b> (sem senha):<br><input readonly value="${linkCliente(m)}" onclick="this.select()" style="font-size:12px;margin-top:4px"><div class="row" style="margin-top:6px"><button class="sm" id="mNovoLink">Gerar link novo (o antigo para de funcionar)</button></div></div>` : ""}
  <div class="row" style="margin-top:16px">${m ? `<button class="bad" id="mDel">Apagar marca</button>` : ""}<span class="sp"></span><button class="pri" id="mSalva">Salvar</button></div>`);
  $("#mLogoArq", el).onchange = async (e) => { const f = e.target.files[0]; if (!f) return; toast("Enviando logo…"); const id = await enviarArquivo(f, 400); $("#mLogo").value = location.origin + imgURL(id); };
  $("#mSalva", el).onclick = async () => {
    const dados = { nome: $("#mNome").value, setor: $("#mSetor").value, cidade: $("#mCid").value, site: $("#mSite").value, cor: $("#mCor").value, logo: $("#mLogo").value, tom: $("#mTom").value, publico: $("#mPub").value,
      redes: $$("#mRedes input:checked").map((x) => x.value), contato: $("#mCont").value, whatsapp: $("#mZap").value, email: $("#mMail").value, exigeAprovacao: $("#mAprov").checked };
    if (!dados.nome.trim()) return toast("Escreva o nome da marca");
    const { marca } = await api("salvarMarca", { id: m?.id, dados });
    fecharModal(); if (!m) { marcaAtual = marca.id; ls.set("cm_marca", marcaAtual); }
    await recarregar(); render(); toast("Marca salva");
  };
  if (m) {
    $("#mNovoLink", el).onclick = async () => { if (!confirm("O link antigo do cliente vai parar de funcionar. Continuar?")) return; await api("novoLinkCliente", { marca: m.id }); fecharModal(); await recarregar(); editarMarca(marcaDe(m.id)); };
    $("#mDel", el).onclick = async () => { const n = prompt(`Isso apaga a marca e todos os posts, palavras-chave e campanhas dela.\nDigite o nome da marca para confirmar: ${m.nome}`); if (n == null) return; await api("apagarMarca", { marca: m.id, confirma: n }); fecharModal(); await recarregar(); render(); };
  }
}

/* ---------- Envio de imagens ---------- */
async function reduzir(f, max) {
  if (!f.type.startsWith("image/") || f.type === "image/gif") return f;
  const img = await createImageBitmap(f).catch(() => null); if (!img) return f;
  const esc_ = Math.min(1, max / Math.max(img.width, img.height));
  if (esc_ === 1 && f.size < 1_200_000) return f;
  const cv = document.createElement("canvas"); cv.width = Math.round(img.width * esc_); cv.height = Math.round(img.height * esc_);
  cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
  const png = f.type === "image/png" && f.size < 3_000_000;
  return await new Promise((r) => cv.toBlob(r, png ? "image/png" : "image/jpeg", 0.88));
}
async function enviarArquivo(f, max = 1920) {
  const b = await reduzir(f, max);
  const r = await fetch("/api/img", { method: "POST", headers: { "x-chave": K, "content-type": b.type || f.type }, body: b });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { toast(d.erro || "Falha ao enviar"); throw new Error(d.erro); }
  return d.id;
}

/* ---------- Editor de post ---------- */
let editando = null, midias = [];
const MODELOS = {
  promo: (m) => `🔥 PROMOÇÃO ${m.nome.toUpperCase()} 🔥\n\n[produto] de R$ [de] por apenas R$ [por]!\n\n✅ [benefício 1]\n✅ [benefício 2]\n\n⏰ Válido até [data] ou enquanto durar o estoque.\n📍 ${m.cidade || "[endereço]"}\n📲 Chame no WhatsApp: [número]`,
  dica: (m) => `💡 DICA DO DIA\n\nVocê sabia que [dica útil sobre ${m.setor || "o produto"}]?\n\n👉 [passo 1]\n👉 [passo 2]\n👉 [passo 3]\n\nSalve este post para não esquecer e mande para quem precisa! 📌`,
  produto: (m) => `✨ [Nome do produto]\n\n[Para que serve, em uma frase.]\n\n✔️ [característica]\n✔️ [característica]\n✔️ [característica]\n\nTem na ${m.nome}! ${m.cidade ? "📍 " + m.cidade : ""}\n📲 Peça pelo WhatsApp: [número]`,
  data: (m) => `🎉 Feliz [data comemorativa]!\n\n[Mensagem curta e verdadeira para o público: ${m.publico || "clientes"}.]\n\nCom carinho, equipe ${m.nome}. 💙`,
};
function abrirPost(p, quandoPadrao) {
  editando = p; midias = p ? [...p.midias] : [];
  const mId = p?.marca || marcaAtual || marcas[0]?.id;
  if (!mId) { toast("Cadastre uma marca primeiro"); aba = "marcas"; render(); return; }
  $("#mPostTit").textContent = p ? "Editar post" : "Novo post";
  $("#pMarca").innerHTML = marcas.map((m) => `<option value="${m.id}">${esc(m.nome)}</option>`).join("");
  $("#pMarca").value = mId; $("#pMarca").disabled = !!p;
  $("#pTitulo").value = p?.titulo || ""; $("#pLegenda").value = p?.legenda || ""; $("#pHash").value = p?.hashtags || "";
  $("#pFormato").value = p?.formato || "imagem";
  $("#pQuando").value = toLocalInput(p?.quando || quandoPadrao);
  desenharRedes(p?.redes || marcaDe(mId).redes);
  $("#pApagar").classList.toggle("oculto", !p); $("#pDuplicar").classList.toggle("oculto", !p);
  $("#pPublicar").classList.toggle("oculto", !p || p.status === "publicado");
  const cl = $("#pCliente");
  if (p && APROV[p.aprovacao]) { cl.classList.remove("oculto"); cl.innerHTML = `<span class="tag t-${p.aprovacao}">${APROV[p.aprovacao]}</span>${p.comentarioCliente ? `<p>💬 <i>${esc(p.comentarioCliente)}</i></p>` : ""}`; } else cl.classList.add("oculto");
  $("#pHist").innerHTML = (p?.historico || []).slice().reverse().map((h) => `<div>${new Date(h.t).toLocaleString("pt-BR")} — <b>${esc(h.quem)}</b>: ${esc(h.txt)}</div>`).join("") || "—";
  desenharMidias(); atualizarPrevia();
  $("#mPost").classList.remove("oculto");
}
function desenharRedes(sel) { $("#pRedes").innerHTML = Object.entries(REDES).map(([k, v]) => `<label style="margin:0;color:var(--tx)"><input type="checkbox" value="${k}" ${sel.includes(k) ? "checked" : ""}> ${v[0]}</label>`).join(""); }
function desenharMidias() {
  $("#pMidias").innerHTML = midias.map((id, i) => `<div class="th" draggable="true" data-i="${i}"><img src="${imgURL(id)}" onerror="this.outerHTML='<video src=&quot;${imgURL(id)}&quot; muted></video>'"><button class="x" data-tira="${i}">✕</button></div>`).join("");
  $$("[data-tira]").forEach((b) => b.onclick = () => { midias.splice(+b.dataset.tira, 1); desenharMidias(); atualizarPrevia(); });
  $$("#pMidias .th").forEach((el) => { el.ondragstart = (e) => e.dataTransfer.setData("i", el.dataset.i); el.ondragover = (e) => e.preventDefault();
    el.ondrop = (e) => { e.preventDefault(); const de = +e.dataTransfer.getData("i"), para = +el.dataset.i; const [x] = midias.splice(de, 1); midias.splice(para, 0, x); desenharMidias(); atualizarPrevia(); }; });
}
function atualizarPrevia() {
  const m = marcaDe($("#pMarca").value) || {};
  const leg = $("#pLegenda").value, hs = $("#pHash").value, tot = (leg + (hs ? "\n\n" + hs : "")).length;
  const sel = $$("#pRedes input:checked").map((x) => x.value);
  const avisos = sel.filter((r) => tot > REDES[r][1]).map((r) => `${REDES[r][0]} aceita ${REDES[r][1]}`);
  $("#pConta").innerHTML = `${tot} caracteres` + (avisos.length ? ` · <span class="bad">passou do limite: ${avisos.join(", ")}</span>` : "");
  const primeira = midias[0];
  $("#pPrev").innerHTML = `<div class="hd"><div class="av" style="background:${m.cor}">${m.logo ? `<img src="${esc(m.logo)}">` : iniciais(m.nome)}</div>${esc(m.nome)}</div>
    ${$("#pFormato").value !== "texto" ? `<div class="media">${primeira ? `<img src="${imgURL(primeira)}" onerror="this.outerHTML='<video src=&quot;${imgURL(primeira)}&quot; controls></video>'">` : `<span class="mut small">sem imagem</span>`}${midias.length > 1 ? `<span class="tag" style="position:absolute;top:8px;right:8px">1/${midias.length}</span>` : ""}</div>` : ""}
    <div class="tx"><b>${esc(m.nome)}</b> ${esc(leg)}${hs ? `\n\n<span style="color:var(--pri)">${esc(hs)}</span>` : ""}</div>`;
  const quando = $("#pQuando").value;
  $("#pAvisoAprov").textContent = m.exigeAprovacao && quando ? "Ao agendar, este post vai para o cliente aprovar." : quando ? "" : "Sem data: fica como rascunho.";
  $("#pAgendar").textContent = m.exigeAprovacao ? "Agendar e enviar p/ aprovação" : "Agendar";
}
["#pLegenda", "#pHash", "#pFormato", "#pQuando", "#pTitulo"].forEach((s) => $(s).addEventListener("input", atualizarPrevia));
$("#pRedes").addEventListener("change", atualizarPrevia);
$("#pMarca").addEventListener("change", () => { desenharRedes(marcaDe($("#pMarca").value).redes); atualizarPrevia(); });
$$("[data-modelo]").forEach((b) => b.onclick = () => { const m = marcaDe($("#pMarca").value); if ($("#pLegenda").value && !confirm("Trocar a legenda pelo modelo?")) return; $("#pLegenda").value = MODELOS[b.dataset.modelo](m); atualizarPrevia(); });
$("#pArq").addEventListener("change", async (e) => {
  const fs = [...e.target.files].slice(0, 10 - midias.length); e.target.value = "";
  for (let i = 0; i < fs.length; i++) {
    $("#pEnvio").textContent = `Enviando ${i + 1} de ${fs.length}…`;
    try { midias.push(await enviarArquivo(fs[i])); desenharMidias(); atualizarPrevia(); } catch {}
  }
  $("#pEnvio").textContent = "";
  if (midias.length > 1 && $("#pFormato").value === "imagem") $("#pFormato").value = "carrossel";
  if (fs.some((f) => f.type.startsWith("video/")) && $("#pFormato").value === "imagem") $("#pFormato").value = "video";
});
$("#mPost").addEventListener("click", (e) => { if (e.target.id === "mPost" || e.target.closest("[data-fechar]")) $("#mPost").classList.add("oculto"); });
function dadosPost(comData) {
  const q = $("#pQuando").value;
  return { titulo: $("#pTitulo").value, legenda: $("#pLegenda").value, hashtags: $("#pHash").value, redes: $$("#pRedes input:checked").map((x) => x.value), formato: $("#pFormato").value, midias, quando: comData && q ? new Date(q).getTime() : null };
}
async function salvarPost(comData) {
  if (comData && !$("#pQuando").value) return toast("Escolha a data e a hora");
  const d = dadosPost(comData);
  if (!d.legenda.trim() && !d.midias.length) return toast("Escreva a legenda ou envie uma imagem");
  const { post } = await api("salvarPost", { marca: $("#pMarca").value, id: editando?.id, dados: d });
  const i = posts.findIndex((p) => p.marca === post.marca && p.id === post.id); i >= 0 ? (posts[i] = post) : posts.push(post);
  $("#mPost").classList.add("oculto");
  toast(post.status === "rascunho" ? "Rascunho salvo" : post.aprovacao === "pendente" ? "Agendado e enviado para o cliente aprovar" : "Agendado para " + dataHora(post.quando));
  render();
}
$("#pRascunho").onclick = () => salvarPost(false);
$("#pAgendar").onclick = () => salvarPost(true);
$("#pApagar").onclick = async () => { if (!confirm("Apagar este post?")) return; await api("apagarPost", { marca: editando.marca, id: editando.id }); posts = posts.filter((p) => !(p.marca === editando.marca && p.id === editando.id)); $("#mPost").classList.add("oculto"); render(); };
$("#pDuplicar").onclick = async () => { const { post } = await api("duplicarPost", { marca: editando.marca, id: editando.id }); posts.push(post); abrirPost(post); toast("Cópia criada como rascunho"); };
$("#pPublicar").onclick = async () => {
  const p = editando, texto = p.legenda + (p.hashtags ? "\n\n" + p.hashtags : "");
  if (p.aprovacao === "pendente" && !confirm("O cliente ainda não aprovou este post. Publicar mesmo assim?")) return;
  try { await navigator.clipboard.writeText(texto); } catch {}
  const arqs = await Promise.all(p.midias.map(async (id, i) => { const b = await (await fetch(imgURL(id))).blob(); return new File([b], `post-${i + 1}.${(b.type.split("/")[1] || "jpg").replace("jpeg", "jpg")}`, { type: b.type }); }));
  if (navigator.canShare && arqs.length && navigator.canShare({ files: arqs })) {
    try { await navigator.share({ files: arqs, text: texto }); } catch {}
  } else {
    arqs.forEach((f) => { const a = document.createElement("a"); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); });
    const r = p.redes[0]; if (r) window.open(LINK_REDE[r], "_blank");
  }
  toast("Legenda copiada" + (arqs.length ? " e imagens prontas" : "") + ". Cole na rede e publique.", 4500);
  setTimeout(async () => { if (confirm("Já publicou? Marcar este post como publicado?")) { const { post } = await api("marcarPublicado", { marca: p.marca, id: p.id }); Object.assign(p, post); $("#mPost").classList.add("oculto"); render(); } }, 1500);
};

/* ---------- partida ---------- */
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
if (K) iniciar().catch(() => sair()); else sair();
