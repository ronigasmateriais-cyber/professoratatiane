// Funções comuns do rastreador (cliente, entregador e painel).
var MOTO_SVG = '<svg viewBox="0 0 120 90" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="gb" x1="0" x2="1"><stop offset="0" stop-color="#8f9aa8"/><stop offset=".35" stop-color="#f4f7fb"/><stop offset=".7" stop-color="#c3ccd7"/><stop offset="1" stop-color="#7d8896"/></linearGradient></defs>' +
  '<ellipse cx="60" cy="84" rx="44" ry="4" fill="#0003"/>' +
  '<circle cx="24" cy="70" r="13" fill="#222"/><circle cx="24" cy="70" r="6" fill="#bbb"/><circle cx="98" cy="70" r="13" fill="#222"/><circle cx="98" cy="70" r="6" fill="#bbb"/>' +
  '<path d="M24 70 L44 50 L84 50 L98 70" fill="none" stroke="#c98a00" stroke-width="5" stroke-linejoin="round"/>' +
  '<path d="M40 52 Q44 38 62 38 L86 38 Q96 40 96 52 L96 60 L40 60 Z" fill="#ffc400" stroke="#c98a00" stroke-width="2"/>' +
  '<rect x="86" y="22" width="5" height="26" rx="2" fill="#333"/><rect x="80" y="20" width="16" height="5" rx="2" fill="#333"/>' +
  '<rect x="14" y="36" width="28" height="10" rx="4" fill="#222"/>' +
  '<rect x="44" y="6" width="26" height="6" rx="3" fill="#6b7685"/><rect x="38" y="10" width="38" height="5" rx="2.5" fill="#aab4c1"/><rect x="34" y="13" width="46" height="26" rx="11" fill="url(#gb)" stroke="#6b7685" stroke-width="1.5"/><rect x="34" y="24" width="46" height="7" fill="#ff7a00"/></svg>';

function motoIcon(num) {
  return L.divIcon({ className: "mk", iconSize: [52, 52], iconAnchor: [26, 26],
    html: '<div class="mk-in"><img src="/logo.png" alt="">' + (num ? '<b>' + num + '</b>' : "") + "</div>" });
}
function casaIcon(txt) {
  return L.divIcon({ className: "mk", iconSize: [40, 48], iconAnchor: [20, 46],
    html: '<div class="pin">' + (txt || "🏠") + "</div>" });
}

// Rota pelas ruas (OSRM, mesmo tipo de cálculo do Google/Waze). pts = [{lat,lng},...]
function rotaRuas(pts) {
  var c = pts.map(function (p) { return p.lng.toFixed(6) + "," + p.lat.toFixed(6); }).join(";");
  var u = "https://router.project-osrm.org/route/v1/driving/" + c + "?overview=full&geometries=geojson";
  return fetch(u).then(function (r) { return r.json(); }).then(function (j) {
    if (j.code !== "Ok" || !j.routes || !j.routes[0]) return null;
    var rt = j.routes[0];
    return { linha: rt.geometry.coordinates.map(function (x) { return [x[1], x[0]]; }),
             km: rt.distance / 1000, legs: (rt.legs || []).map(function (l) { return l.distance / 1000; }), min: Math.max(1, Math.round(rt.duration / 60)) };
  }).catch(function () { return null; });
}

// ---- Estimativas: moto 21 a 30 km/h (0,35 a 0,5 km/min) + 2 a 3 min em cada casa ----
function faixaKm(km) { var lo = Math.max(1, Math.round(km / 0.5)); return { lo: lo, hi: Math.max(lo, Math.round(km / 0.35)) }; }
function horaEm(m) { var d = new Date(Date.now() + m * 60000); return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2); }
function fmtMin(t) { return t >= 60 ? Math.floor(t / 60) + "h" + ("0" + (t % 60)).slice(-2) : t + " min"; }
// legs = km de cada trecho da rota (se temPos, o 1º trecho é moto→1ª parada). Devolve, por parada, km acumulado e faixa de minutos (com 2 a 3 min em cada casa anterior).
function etasParadas(legs, temPos, n) {
  var out = [], acc = 0;
  for (var k = 0; k < n; k++) { var li = temPos ? k : k - 1; if (li >= 0) acc += (legs[li] || 0); var f = faixaKm(acc); out.push({ km: acc, pl: f.lo, ph: f.hi, lo: f.lo + 2 * k, hi: f.hi + 3 * k, semGps: !temPos && k === 0 }); }
  return out;
}

// ---- Recálculo estilo Waze ----
// distância (m) de um ponto [lat,lng] à linha da rota [[lat,lng],...]; procura a partir do segmento "de" (a moto só anda para frente)
function distLinha(p, L, de) {
  var best = { d: 1e12, i: 0, q: null }, k = 111320, c = Math.cos(p[0] * Math.PI / 180);
  for (var i = Math.max(0, (de || 0) - 2); i < L.length - 1; i++) {
    var ax = (L[i][1] - p[1]) * k * c, ay = (L[i][0] - p[0]) * k, bx = (L[i + 1][1] - p[1]) * k * c, by = (L[i + 1][0] - p[0]) * k, dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    var t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0, qx = ax + t * dx, qy = ay + t * dy, d = Math.sqrt(qx * qx + qy * qy);
    if (d < best.d) best = { d: d, i: i, q: [L[i][0] + t * (L[i + 1][0] - L[i][0]), L[i][1] + t * (L[i + 1][1] - L[i][1])] };
  }
  return best;
}
// "come" o trecho percorrido: cinza atrás da moto, azul na frente
function comeTrecho(L, r, feita, falta) {
  if (L._dr && performance.now() - L._dr < 1500) return; // a moto animada já está riscando o trecho
  feita.setLatLngs(L.slice(0, r.i + 1).concat([r.q])); falta.setLatLngs([r.q].concat(L.slice(r.i + 1)));
}
// onde DESENHAR a moto: se está a menos de 40 m da linha da rota, usa o ponto da linha (a moto "segue" a rota); senão, o ponto do GPS
function pontoNaLinha(p, L, de) {
  if (!L || L.length < 2) return p;
  var r = distLinha([p.lat, p.lng], L, de); return r.d <= 40 ? { lat: r.q[0], lng: r.q[1], t: p.t, noLinha: true } : p;
}
// aviso curto no mapa
function avisoMapa(txt) {
  var d = document.createElement("div"); d.textContent = txt;
  d.style.cssText = "position:fixed;left:50%;top:84px;transform:translateX(-50%);background:#0b1f3a;color:#fff;font:700 15px Arial;padding:9px 16px;border-radius:20px;z-index:2000;box-shadow:0 3px 10px #0006";
  document.body.appendChild(d); setTimeout(function () { d.remove(); }, 2000);
}
// controle do desvio: 2 leituras seguidas a mais de 40 m da linha; no máximo 1 recálculo a cada 10 s
function novoControle() { return { fora: 0, ult: 0, i: 0, calcPos: null }; }
function precisaRecalcular(ctl, pt, L) {
  if (!L || L.length < 2) return { rec: false };
  var r = distLinha(pt, L, ctl.i); ctl.i = r.i;
  if (r.d <= 40) ctl.fora = 0; else ctl.fora++;
  var desvio = ctl.fora >= 2, andou = ctl.calcPos && distM({ lat: ctl.calcPos[0], lng: ctl.calcPos[1] }, { lat: pt[0], lng: pt[1] }) > 250;
  var livre = Date.now() - ctl.ult >= 10000;
  return { rec: livre && (desvio || andou), desvio: desvio, r: r };
}

function distM(a, b) {
  var R = 6371000, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.sqrt(x));
}

// Busca o endereço no OpenStreetMap (usa a cidade e a loja configuradas no painel, se houver).
function acharEndereco(txt) {
  var c = (typeof CFG !== "undefined" && CFG) || {}, q = txt + (c.cidade ? ", " + c.cidade : "") + ", Brasil";
  var vb = c.loja ? "&viewbox=" + (c.loja.lng - 0.3) + "," + (c.loja.lat + 0.3) + "," + (c.loja.lng + 0.3) + "," + (c.loja.lat - 0.3) : "";
  var u = "https://nominatim.openstreetmap.org/search?format=json&limit=1&addressdetails=1&countrycodes=br" + vb + "&q=" + encodeURIComponent(q);
  return fetch(u).then(function (r) { return r.json(); }).then(function (a) {
    return a && a[0] ? { lat: parseFloat(a[0].lat), lng: parseFloat(a[0].lon), exato: !!(a[0].address && a[0].address.house_number) } : null;
  }).catch(function () { return null; });
}

// Centro inicial do mapa: a loja configurada no painel; senão, o último lugar visto neste aparelho; senão, o Brasil inteiro.
function centroInicial() {
  var c = (typeof CFG !== "undefined" && CFG) || {};
  if (c.loja && isFinite(c.loja.lat)) return { c: [c.loja.lat, c.loja.lng], z: 14 };
  try { var u = JSON.parse(localStorage.getItem("meugas_centro") || "null"); if (u && isFinite(u[0])) return { c: u, z: 14 }; } catch (e) {}
  return { c: [-14.2, -51.9], z: 4 };
}
function lembraCentro(lat, lng) { try { localStorage.setItem("meugas_centro", JSON.stringify([+lat.toFixed(3), +lng.toFixed(3)])); } catch (e) {} }
// Sem loja configurada: centraliza na localização do próprio aparelho (se a pessoa permitir).
function centraNoAparelho(m) {
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition(function (p) {
    if (m._mexeu) return;
    lembraCentro(p.coords.latitude, p.coords.longitude);
    m.setView([p.coords.latitude, p.coords.longitude], 14);
  }, function () {}, { maximumAge: 600000, timeout: 15000 });
}

function novoMapa(id, giro) {
  var ci = centroInicial();
  var m = L.map(id, { zoomControl: false, rotate: !!giro, touchRotate: false, rotateControl: false, bearing: 0 }).setView(ci.c, ci.z);
  m.on("dragstart", function () { m._mexeu = true; });
  L.control.zoom({ position: "bottomright" }).addTo(m);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(m);
  return m;
}

function chamaApi(corpo) {
  return fetch("/api/ent", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) })
    .then(function (r) { return r.json().catch(function () { return { erro: "Sem conexão." }; }); });
}

var CSS_MAPA = ".mk{background:none;border:0}.mk-in{position:relative;width:52px;height:52px;transition:transform .4s}.mk-in img{width:100%;height:100%;border-radius:50%;border:3px solid #fff;background:#fff;box-shadow:0 3px 8px #0007;display:block}" +
  ".mk-in b{position:absolute;top:-6px;right:-4px;background:#0b1f3a;color:#fff;font:800 11px Arial;border-radius:10px;padding:1px 5px}" +
  ".pin{font-size:30px;text-align:center;filter:drop-shadow(0 2px 2px #0006)}";

// ---- Movimento suave da moto (estilo Uber/iFood) ----
function bearingGraus(a, b) {
  var r = Math.PI / 180, y = Math.sin((b.lng - a.lng) * r) * Math.cos(b.lat * r);
  var x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lng - a.lng) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
}
// Gira a moto conforme a direção; vira de lado (espelha) quando vai para o oeste para não ficar de cabeça para baixo.
function giraMoto(marker, bearing) {
  var el = marker.getElement(), inn = el && el.querySelector(".mk-in");
  if (!inn) return;
  var t = bearing - 90; while (t > 180) t -= 360; while (t <= -180) t += 360;
  inn.style.transform = "none";
  if (window.onMotoRumo) window.onMotoRumo(marker, bearing); // tela do entregador: mapa gira como bússola
}
// marker = L.marker; to = {lat,lng}; onFrame(latlng) opcional (para o mapa seguir a moto)
function msEntre(marker, to, ms) { var r = ms; if (to.t && marker._lt) r = Math.max(1200, Math.min(8000, to.t - marker._lt)); if (to.t) marker._lt = to.t; return r; }
function deslizaMoto(marker, to, ms, onFrame) {
  ms = msEntre(marker, to, ms);
  var from = marker.getLatLng(), dest = L.latLng(to.lat, to.lng);
  if (marker._anim) cancelAnimationFrame(marker._anim);
  var d = distM({ lat: from.lat, lng: from.lng }, { lat: dest.lat, lng: dest.lng });
  if (d < 0.5) return;
  if (d > 3) giraMoto(marker, bearingGraus({ lat: from.lat, lng: from.lng }, { lat: dest.lat, lng: dest.lng }));
  if (d > 2000) { marker.setLatLng(dest); if (onFrame) onFrame(dest); return; } // salto grande: sem deslizar
  var t0 = null;
  function passo(t) {
    if (t0 === null) t0 = t;
    var k = Math.min(1, (t - t0) / (ms || 2000));
    var cur = L.latLng(from.lat + (dest.lat - from.lat) * k, from.lng + (dest.lng - from.lng) * k);
    marker.setLatLng(cur); if (onFrame) onFrame(cur);
    marker._anim = k < 1 ? requestAnimationFrame(passo) : null;
  }
  marker._anim = requestAnimationFrame(passo);
}
// Desliza a moto PELA linha azul (faz as curvas da rota, sem cortar caminho). to = ponto já "grudado" na linha (noLinha)
function cumLinha(rota) {
  if (rota._cum) return rota._cum;
  var c = [0]; for (var i = 1; i < rota.length; i++) c.push(c[i - 1] + distM({ lat: rota[i - 1][0], lng: rota[i - 1][1] }, { lat: rota[i][0], lng: rota[i][1] }));
  rota._cum = c; return c;
}
function distAoLongo(rota, lat, lng) {
  var r = distLinha([lat, lng], rota, 0), c = cumLinha(rota);
  return c[r.i] + distM({ lat: rota[r.i][0], lng: rota[r.i][1] }, { lat: r.q[0], lng: r.q[1] });
}
function pontoAoLongo(rota, d) {
  var c = cumLinha(rota), tot = c[c.length - 1]; d = Math.max(0, Math.min(tot, d));
  var lo = 0, hi = c.length - 2; while (lo < hi) { var m = (lo + hi + 1) >> 1; if (c[m] <= d) lo = m; else hi = m - 1; }
  var a = rota[lo], b = rota[lo + 1], u = Math.max(0, Math.min(1, (d - c[lo]) / Math.max(1e-9, c[lo + 1] - c[lo])));
  return { i: lo, lat: a[0] + (b[0] - a[0]) * u, lng: a[1] + (b[1] - a[1]) * u, de: { lat: a[0], lng: a[1] }, ate: { lat: b[0], lng: b[1] } };
}
// Moto CONTÍNUA pela linha azul (estilo app de entrega): entre uma posição do GPS e a próxima ela segue andando na velocidade estimada
// (no máximo ~6 s à frente) e, quando chega a posição real, ajusta suave, sem pular nem voltar.
function deslizaMotoLinha(marker, to, rota, ms, onFrame) {
  if (!to.noLinha || !rota || rota.length < 2) { if (marker._dr) marker._dr = null; return deslizaMoto(marker, to, ms, onFrame); }
  var now = performance.now(), s = marker._dr, dNew = distAoLongo(rota, to.lat, to.lng);
  if (s && s.rota === rota && Math.abs(s.last[0] - to.lat) < 5e-6 && Math.abs(s.last[1] - to.lng) < 5e-6) { s.onFrame = onFrame || s.onFrame; return; } // mesma posição: nada novo
  if (marker._anim) { cancelAnimationFrame(marker._anim); marker._anim = null; if (s) s.rodando = false; }
  var cur = marker.getLatLng();
  if (!s || Math.abs(dNew - (s.dFix || 0)) > 1500 && s.rota === rota) {
    s = marker._dr = { rota: rota, dFix: dNew, tFix: now, v: 0, dShow: dNew, last: [to.lat, to.lng], ult: now, rodando: false };
    var a = distLinha([cur.lat, cur.lng], rota, 0);
    if (a.d <= 25) { var da = distAoLongo(rota, cur.lat, cur.lng); if (da <= dNew && dNew - da < 1500) s.dShow = da; }
  } else {
    if (s.rota !== rota) { // rota refeita: mantém a moto onde está e recomeça a conta na linha nova
      var a2 = distLinha([cur.lat, cur.lng], rota, 0);
      s.rota = rota; s.dShow = a2.d <= 25 ? distAoLongo(rota, cur.lat, cur.lng) : dNew; s.dFix = dNew; s.v = s.v || 0;
    } else {
      var dt = (now - s.tFix) / 1000;
      if (Math.abs(dNew - s.dFix) < 8) { dNew = s.dFix; s.v = 0; } else if (dt > 0.3) { var vN = Math.max(0, Math.min(16, (dNew - s.dFix) / dt)); s.v = s.v ? 0.5 * s.v + 0.5 * vN : vN; }
      s.dFix = dNew;
    }
    s.tFix = now; s.last = [to.lat, to.lng];
  }
  s.onFrame = onFrame || s.onFrame;
  if (s.rodando) return; s.rodando = true; s.ult = now;
  function passo(tt) {
    var S = marker._dr; if (!S) return;
    var dtf = Math.min(0.2, (tt - S.ult) / 1000); S.ult = tt;
    var ext = Math.min(6, (tt - S.tFix) / 1000), alvo = S.dFix + S.v * (ext + 1.2);
    var dif = alvo - S.dShow;
    if (dif < 0) { if (dif < -40) S.dShow = alvo; }
    else S.dShow += Math.min(dif * Math.min(1, dtf * 4), 30 * dtf);
    var pt = pontoAoLongo(S.rota, S.dShow);
    marker.setLatLng([pt.lat, pt.lng]); giraMoto(marker, bearingGraus(pt.de, pt.ate));
    S.rota._dr = tt; var V = S.rota._vis; // risca (cinza) o trecho já percorrido e deixa azul só o que falta, acompanhando a moto quadro a quadro
    if (V && V.feita && V.azul && tt - (S.tv || 0) > 80) { S.tv = tt; var q = [pt.lat, pt.lng]; V.feita.setLatLngs(S.rota.slice(0, pt.i + 1).concat([q])); V.azul.setLatLngs([q].concat(S.rota.slice(pt.i + 1))); }
    if (S.onFrame) S.onFrame({ lat: pt.lat, lng: pt.lng });
    if ((tt - S.tFix) / 1000 < 7.5 || Math.abs(alvo - S.dShow) > 0.3) marker._anim = requestAnimationFrame(passo);
    else { S.rodando = false; marker._anim = null; }
  }
  marker._anim = requestAnimationFrame(passo);
}
function chamaApiGet(url) { return fetch(url).then(function (r) { return r.json(); }); }
