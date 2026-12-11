// Funções comuns das telas do rastreador.
var TK_KEY = "rastreio_tk";
// "Ver como cliente" (aberto pelo dono): o token vem no #tk= e fica só nesta aba.
(function () { var m = location.hash.match(/tk=([a-z0-9]{32})/); if (m) { try { sessionStorage.setItem("rastreio_como", m[1]); } catch (e) {} history.replaceState(null, "", location.pathname); } })();
function lerTk() { try { return sessionStorage.getItem("rastreio_como") || localStorage.getItem(TK_KEY) || ""; } catch (e) { return ""; } }
function salvarTk(t) { try { if (!t && sessionStorage.getItem("rastreio_como")) return sessionStorage.removeItem("rastreio_como"); sessionStorage.removeItem("rastreio_como"); t ? localStorage.setItem(TK_KEY, t) : localStorage.removeItem(TK_KEY); } catch (e) {} }

function api(acao, dados) {
  var corpo = Object.assign({ acao: acao, tk: lerTk() }, dados || {});
  return fetch("/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) })
    .then(function (r) {
      return r.json().catch(function () { return { erro: "Falha no servidor." }; }).then(function (j) {
        if (r.status === 401 && acao !== "entrar") { salvarTk(""); location.href = location.pathname.indexOf("/admin") === 0 ? "/entrar/#dono" : "/entrar/"; }
        if (!r.ok || j.erro) throw new Error(j.erro || "Erro " + r.status);
        return j;
      });
    });
}

function aviso(msg, ms) {
  var d = document.createElement("div"); d.className = "aviso"; d.textContent = msg;
  document.body.appendChild(d); setTimeout(function () { d.remove(); }, ms || 3000);
}
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

function haQuanto(t) {
  var s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return "agora";
  if (s < 3600) return "há " + Math.floor(s / 60) + " min";
  if (s < 86400) return "há " + Math.floor(s / 3600) + " h";
  return "há " + Math.floor(s / 86400) + " dia" + (s >= 172800 ? "s" : "");
}
function hora(t) { var d = new Date(t); return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2); }
function dataHora(t) { var d = new Date(t); return ("0" + d.getDate()).slice(-2) + "/" + ("0" + (d.getMonth() + 1)).slice(-2) + " " + hora(t); }
function dataBR(s) { if (!s) return "—"; var p = s.split("-"); return p[2] + "/" + p[1] + "/" + p[0]; }
function reais(n) { return "R$ " + (Number(n) || 0).toFixed(2).replace(".", ","); }
function hojeISO() { var d = new Date(); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }

// andando | parado | off (sem sinal há mais de 15 min)
function statusVeiculo(p) {
  if (!p) return { k: "off", txt: "Aguardando sinal" };
  var idade = Date.now() - (p.recebido || p.t);
  if (idade > 15 * 60000) return { k: "off", txt: "Sem sinal " + haQuanto(p.recebido || p.t) };
  if (p.v > 3) return { k: "andando", txt: "Andando · " + p.v + " km/h" };
  return { k: "parado", txt: p.ign === true ? "Parado (ligado)" : "Parado" };
}

var EMOJI = { carro: "🚗", moto: "🏍️", caminhao: "🚚", van: "🚐", maquina: "🚜", outro: "📍" };
function corStatus(k) { return k === "andando" ? "#16a34a" : k === "parado" ? "#4f46e5" : "#94a3b8"; }
function iconeVeiculo(v) {
  var st = statusVeiculo(v.pos), cor = corStatus(st.k), rumo = v.pos ? v.pos.r || 0 : 0;
  var seta = st.k === "andando"
    ? '<svg class="seta" viewBox="0 0 40 40" style="transform:rotate(' + rumo + 'deg)"><circle cx="20" cy="20" r="17" fill="' + cor + '" stroke="#fff" stroke-width="3"/><path d="M20 8 L28 27 L20 22 L12 27 Z" fill="#fff"/></svg>'
    : '<svg class="seta" viewBox="0 0 40 40"><circle cx="20" cy="20" r="17" fill="' + cor + '" stroke="#fff" stroke-width="3"/><text x="20" y="26" font-size="17" text-anchor="middle">' + (EMOJI[v.tipo] || "📍") + "</text></svg>";
  return L.divIcon({ className: "", iconSize: [40, 40], iconAnchor: [20, 20],
    html: '<div class="vmk ' + st.k + '">' + seta + '<span class="rot">' + esc(v.placa || v.nome) + "</span></div>" });
}

function novoMapa(id, centro) {
  var m = L.map(id, { zoomControl: false, attributionControl: true }).setView(centro || [-21.2116, -47.5958], centro ? 15 : 5);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(m);
  L.control.zoom({ position: "topright" }).addTo(m);
  return m;
}

// Endereço aproximado de um ponto (OpenStreetMap). Guarda em memória para não repetir.
var _end = {};
function endereco(lat, lng) {
  var k = lat.toFixed(4) + "," + lng.toFixed(4);
  if (_end[k]) return Promise.resolve(_end[k]);
  return fetch("https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&accept-language=pt-BR&lat=" + lat + "&lon=" + lng)
    .then(function (r) { return r.json(); }).then(function (j) {
      var a = j.address || {}, s = [a.road, a.house_number].filter(Boolean).join(", ");
      var b = a.suburb || a.neighbourhood || a.quarter || "", c = a.city || a.town || a.village || "";
      return (_end[k] = [s, b, c].filter(Boolean).join(" · ") || j.display_name || "");
    }).catch(function () { return ""; });
}
function linkZap(fone, msg) { return "https://wa.me/" + (fone ? "55" + fone : "") + "?text=" + encodeURIComponent(msg); }
