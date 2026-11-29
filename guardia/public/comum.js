// Guardiã v5 — funções comuns às telas
(function () {
  'use strict';
  var G = (window.G = {});

  G.$ = function (id) { return document.getElementById(id); };
  G.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  G.hora = function (t) {
    if (!t) return '—';
    var d = new Date(t);
    return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  };
  G.haQuanto = function (t, agora) {
    if (!t) return '—';
    var s = Math.max(0, Math.round(((agora || Date.now()) - t) / 1000));
    if (s < 60) return 'há ' + s + ' s';
    var m = Math.floor(s / 60);
    if (m < 60) return 'há ' + m + ' min';
    return 'há ' + Math.floor(m / 60) + ' h ' + (m % 60) + ' min';
  };
  G.NOMES_STATUS = {
    novo: 'NOVO ALERTA',
    recebido: 'RECEBIDO PELA BASE',
    despachado: 'VIATURA A CAMINHO',
    no_local: 'VIATURA NO LOCAL',
    encerrado: 'ENCERRADO'
  };
  G.NOMES_SITUACAO = { pendente: 'aguardando aprovação', aprovada: 'aprovado', recusada: 'recusado', desativada: 'desativado' };
  G.htmlContatos = function (cs) {
    cs = cs || [];
    if (!cs.length) return 'nenhum informado';
    return cs.map(function (c) { return G.esc(c.nome || 'Contato') + ': <a href="tel:' + G.esc(c.telefone) + '">' + G.esc(c.telefone) + '</a>'; }).join('<br>');
  };
  G.data = function (t) { return t ? new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'; };
  G.ler = function (k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  G.gravar = function (k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

  // ---- chamada à API ----
  G.api = function (caminho, op) {
    op = op || {};
    var h = {};
    if (op.token) h['Authorization'] = 'Bearer ' + op.token;
    var corpo = op.corpo;
    if (corpo !== undefined && !(corpo instanceof Blob)) { h['Content-Type'] = 'application/json'; corpo = JSON.stringify(corpo); }
    if (corpo instanceof Blob) h['Content-Type'] = op.tipo || corpo.type || 'application/octet-stream';
    // tempo máximo de espera: servidor travado conta como "sem conexão"
    var ctl = window.AbortController ? new AbortController() : null;
    var tm = ctl ? setTimeout(function () { ctl.abort(); }, op.timeout || 12000) : null;
    return fetch('/api/' + caminho, { method: op.metodo || (corpo !== undefined ? 'POST' : 'GET'), headers: h, body: corpo, cache: 'no-store', signal: ctl ? ctl.signal : undefined })
      .then(function (r) {
        clearTimeout(tm);
        if (op.bin) return r.ok ? r.blob() : Promise.reject({ status: r.status });
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok) { j.status = r.status; return Promise.reject(j); }
          return j;
        });
      }, function (e) { clearTimeout(tm); return Promise.reject({ semRede: true, erro: 'Sem conexão com o sistema.' }); });
  };
  // imagem protegida: baixa com o token e mostra via URL local
  G.imgProtegida = function (img, caminho, token) {
    G.api(caminho, { token: token, bin: true }).then(function (b) {
      img.src = URL.createObjectURL(b);
    }).catch(function () { img.alt = 'Foto indisponível'; });
  };

  // ---- alarme sonoro (só toca depois de um toque) ----
  var ctx = null, alarmeTimer = null;
  G.alarmeAtivo = false;
  G.ativarAlarme = function () {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      ctx = ctx || new AC();
      if (ctx.state === 'suspended') ctx.resume();
      G.alarmeAtivo = true;
      bip(880, 0.15);
    } catch (e) { G.alarmeAtivo = false; }
    return G.alarmeAtivo;
  };
  function bip(freq, dur) {
    if (!ctx) return;
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'square'; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.35, ctx.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    o.connect(g); g.connect(ctx.destination);
    o.start(); o.stop(ctx.currentTime + dur + 0.02);
  }
  G.tocarAlarme = function () {
    if (alarmeTimer) return;
    var i = 0;
    function ciclo() {
      bip(i % 2 ? 660 : 990, 0.35); i++;
      if (navigator.vibrate) navigator.vibrate(300);
    }
    ciclo();
    alarmeTimer = setInterval(ciclo, 450);
  };
  G.pararAlarme = function () { clearInterval(alarmeTimer); alarmeTimer = null; };

  // ---- manter a tela acesa ----
  var wl = null, querWl = false;
  G.manterTelaAcesa = function (ligar) {
    querWl = ligar;
    if (!('wakeLock' in navigator)) return Promise.resolve(false);
    if (!ligar) { if (wl) wl.release().catch(function () {}); wl = null; return Promise.resolve(false); }
    return navigator.wakeLock.request('screen').then(function (l) { wl = l; return true; }).catch(function () { return false; });
  };
  G.telaAcesaSuportada = function () { return 'wakeLock' in navigator; };
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && querWl) G.manterTelaAcesa(true);
  });

  // ---- service worker (PWA) ----
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', function () { navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function () {}); });
  }

  G.ehIphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  G.ehApp = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;


  // ---- identificador deste aparelho ----
  G.uuid = function () {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var a = crypto.getRandomValues(new Uint8Array(16)); a[6] = (a[6] & 15) | 64; a[8] = (a[8] & 63) | 128;
    var h = Array.prototype.map.call(a, function (x) { return (x + 256).toString(16).slice(1); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  };
  G.aparelhoId = function () {
    var id = G.ler('gv4_aparelho');
    if (!id) { id = G.uuid(); G.gravar('gv4_aparelho', id); }
    return id;
  };
  // envia ao servidor o estado deste aparelho (inscrição push, em serviço, nome do guarda)
  G.salvarAparelho = function (token, dados) {
    var corpo = { aparelho: G.aparelhoId() };
    for (var k in dados) corpo[k] = dados[k];
    return G.api('aparelho', { token: token, corpo: corpo });
  };

  // ---- notificações (Web Push) ----
  G.pushSuportado = function () { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; };
  // 'ok' | 'pendente' | 'negado' | 'ios-instalar' | 'sem-suporte'
  G.pushEstado = function () {
    if (G.ehIphone && !G.ehApp) return 'ios-instalar';
    if (!G.pushSuportado()) return 'sem-suporte';
    if (Notification.permission === 'denied') return 'negado';
    if (Notification.permission === 'granted' && G.ler('gv4_push_ok')) return 'ok';
    return 'pendente';
  };
  function chaveBin(b64) {
    var pad = '='.repeat((4 - (b64.length % 4)) % 4);
    var raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  function registroSw() {
    return navigator.serviceWorker.getRegistration('/').then(function (r) {
      return r || navigator.serviceWorker.register('/sw.js', { scope: '/' });
    }).then(function () { return navigator.serviceWorker.ready; });
  }
  // Só chame dentro do toque de um botão (no iPhone é obrigatório).
  G.ativarPush = function (token) {
    if (!G.pushSuportado()) return Promise.reject({ erro: 'Este navegador não recebe notificações.' });
    var pedido;
    try { pedido = Notification.requestPermission(); } catch (e) { pedido = new Promise(function (ok) { Notification.requestPermission(ok); }); }
    return Promise.resolve(pedido).then(function (perm) {
      if (perm !== 'granted') return Promise.reject({ erro: perm === 'denied' ? 'negado' : 'Permissão não concedida.' });
      return Promise.all([registroSw(), G.api('push/chave')]);
    }).then(function (r) {
      var reg = r[0], chave = r[1].chave;
      if (!chave) return Promise.reject({ erro: 'Notificações ainda não configuradas no servidor.' });
      return reg.pushManager.getSubscription().then(function (sub) {
        // se a chave do servidor mudou, refaz a inscrição
        var mesma = sub && sub.options && sub.options.applicationServerKey &&
          btoa(String.fromCharCode.apply(null, new Uint8Array(sub.options.applicationServerKey))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') === chave;
        if (sub && (mesma || !sub.options || !sub.options.applicationServerKey)) return sub;
        return (sub ? sub.unsubscribe() : Promise.resolve()).then(function () {
          return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chaveBin(chave) });
        });
      });
    }).then(function (sub) {
      return G.salvarAparelho(token, { sub: sub.toJSON ? sub.toJSON() : sub });
    }).then(function (r) { G.gravar('gv4_push_ok', 1); return r; });
  };
  // Ao abrir o app: se já tinha permissão, reenvia a inscrição (ela pode ter sido renovada).
  G.renovarPush = function (token) {
    if (!G.pushSuportado() || Notification.permission !== 'granted') return Promise.resolve(null);
    return navigator.serviceWorker.getRegistration('/').then(function (reg) {
      return reg ? reg.pushManager.getSubscription() : null;
    }).then(function (sub) {
      if (!sub) { G.gravar('gv4_push_ok', null); return null; }
      return G.salvarAparelho(token, { sub: sub.toJSON ? sub.toJSON() : sub }).then(function (r) { G.gravar('gv4_push_ok', 1); return r; });
    }).catch(function () { return null; });
  };
  // Mensagens do service worker (toque na notificação, push chegando com a tela aberta)
  G.aoMensagemSw = function (fn) {
    if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', function (e) { if (e.data) fn(e.data); });
  };
  G.alertaDaUrl = function () {
    var m = location.search.match(/[?&]alerta=([0-9a-f-]{36})/);
    if (m && history.replaceState) history.replaceState(null, '', location.pathname);
    return m ? m[1] : null;
  };

  // Cartão "Ativar notificações" (o pedido de permissão só acontece no toque)
  // op: {token, texto: 'o que este celular vai receber'}
  G.cartaoNotificacao = function (el, op) {
    if (!el) return;
    var est = G.pushEstado();
    var h;
    if (est === 'ok') {
      h = '<div class="notif ok"><b>🔔 Notificações ativas neste celular</b><span>' + G.esc(op.texto) + '</span>' +
        '<div class="linha"><button class="btn peq sec" data-n="testar">Enviar um teste</button><button class="btn peq sec" data-n="ativar">Ativar de novo</button></div><p class="aviso" data-n="msg"></p></div>';
    } else if (est === 'ios-instalar') {
      h = '<div class="notif alerta"><b>📲 iPhone: instale o app para receber notificações</b>' +
        '<span>No iPhone (iOS 16.4 ou mais novo) as notificações só chegam com o app na Tela de Início:</span>' +
        '<ol><li>Abra este endereço no <b>Safari</b>.</li><li>Toque em <b>Compartilhar</b> (quadrado com seta para cima).</li><li>Toque em <b>Adicionar à Tela de Início</b>.</li><li>Abra pelo ícone novo e toque em <b>Ativar notificações</b>.</li></ol></div>';
    } else if (est === 'negado') {
      h = '<div class="notif alerta"><b>🔕 Notificações bloqueadas neste celular</b>' +
        '<span>' + (G.ehIphone ? 'Abra <b>Ajustes → Notificações</b>, procure o app e ligue <b>Permitir Notificações</b>.' : 'Toque no cadeado ao lado do endereço (ou em Configurações do site) → <b>Notificações → Permitir</b>. Depois volte aqui.') + '</span>' +
        '<button class="btn peq" data-n="ativar">Tentar de novo</button><p class="aviso" data-n="msg"></p></div>';
    } else if (est === 'sem-suporte') {
      h = '<div class="notif alerta"><b>⚠️ Este navegador não recebe notificações</b><span>Use o Chrome no Android, ou o Safari no iPhone com o app na Tela de Início.</span></div>';
    } else {
      h = '<div class="notif pendente"><b>🔔 Receba avisos com o app fechado</b><span>' + G.esc(op.texto) + '</span>' +
        '<button class="btn" data-n="ativar">🔔 Ativar notificações</button><p class="aviso" data-n="msg"></p></div>';
    }
    el.innerHTML = h;
    var q = function (n) { return el.querySelector('[data-n=' + n + ']'); };
    if (q('ativar')) q('ativar').onclick = function () {
      var b = this; b.disabled = true; q('msg').textContent = 'Ativando…';
      G.ativarPush(op.token).then(function () { G.cartaoNotificacao(el, op); if (op.mudou) op.mudou(); })
        .catch(function (e) {
          b.disabled = false;
          if (e && e.erro === 'negado') { G.cartaoNotificacao(el, op); return; }
          q('msg').textContent = (e && e.erro) || 'Não foi possível ativar. Verifique a internet e tente de novo.';
        });
    };
    if (q('testar')) q('testar').onclick = function () {
      q('msg').textContent = 'Enviando…';
      G.api('push/teste', { token: op.token, corpo: { aparelho: G.aparelhoId() } })
        .then(function () { q('msg').textContent = 'Teste enviado. A notificação deve aparecer em alguns segundos.'; })
        .catch(function (e) { q('msg').textContent = (e && e.erro) || 'Sem internet.'; });
    };
  };

  // ---- botão grande "EM SERVIÇO / DE FOLGA" (base e viatura) ----
  // op: {perfil:'base'|'viatura', token, nome (do cadastro do guarda), aoMudar(emServico)}
  G.Servico = function (el, op) {
    this.el = el; this.op = op;
    this.k = 'gv5_servico_' + op.perfil;
    var salvo = G.ler(this.k);
    this.emServico = salvo ? salvo.emServico !== false : true; // ao entrar pela primeira vez: em serviço
    this.nome = op.nome || '';
    this.desenhar();
    this.salvar();
  };
  G.Servico.prototype.desenhar = function () {
    var self = this, on = this.emServico;
    this.el.innerHTML = '<button type="button" class="servico ' + (on ? 'on' : 'off') + '" id="btnServico" aria-pressed="' + on + '">' +
      '<span class="s1">' + (on ? '🟢 EM SERVIÇO — recebendo ocorrências' : '⚪ DE FOLGA — sem notificações') + '</span>' +
      '<span class="s2">' + (this.nome ? 'Guarda: ' + G.esc(this.nome) + ' · ' : '') + (on ? 'toque para ficar de folga' : 'toque para entrar em serviço') + '</span></button>' +
      '<p class="servico-erro" id="servErro"></p>';
    G.$('btnServico').onclick = function () { self.alternar(); };
  };
  G.Servico.prototype.alternar = function () {
    this.emServico = !this.emServico;
    if (this.emServico) G.ativarAlarme();
    this.desenhar(); this.salvar();
    if (this.op.aoMudar) this.op.aoMudar(this.emServico);
  };
  G.Servico.prototype.salvar = function () {
    var self = this;
    G.gravar(this.k, { emServico: this.emServico, nome: this.nome });
    return G.salvarAparelho(this.op.token, { emServico: this.emServico, nome: this.nome }).then(function () {
      var e = G.$('servErro'); if (e) e.textContent = '';
    }).catch(function (e) {
      var x = G.$('servErro'); if (x && !(e && e.status === 401)) x.textContent = 'Sem internet: o estado será enviado quando a conexão voltar.';
      if (!self.re) { self.re = true; setTimeout(function () { self.re = false; self.salvar(); }, 10000); }
    });
  };

  G.classePrec = function (acc) { return acc == null ? 'ruim' : acc <= 15 ? 'bom' : acc <= 30 ? 'medio' : 'ruim'; };

  // ---- mapa (Leaflet) ----
  G.Mapa = function (el) {
    this.el = el;
    this.ok = !!window.L;
    this.viaturas = {};
    this.centrou = false;
    if (!this.ok) { el.innerHTML = '<div class="sem">Mapa indisponível (sem internet para carregar o mapa).<br>Use os links de localização abaixo.</div>'; return; }
    this.m = L.map(el, { zoomControl: true, attributionControl: true }).setView([-21.21, -47.595], 14); // Serrana-SP
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(this.m);
    this.rastro = L.polyline([], { color: '#d62839', weight: 4, opacity: 0.7 }).addTo(this.m);
    var self = this;
    setTimeout(function () { if (!self.removido) self.m.invalidateSize(); }, 200);
  };
  G.Mapa.prototype.vitima = function (p, trilha) {
    if (!this.ok || !p) return;
    var ll = [p.lat, p.lng];
    if (!this.circ) {
      this.circ = L.circle(ll, { radius: p.acc || 10, color: '#d62839', fillColor: '#d62839', fillOpacity: 0.15, weight: 1 }).addTo(this.m);
      this.mk = L.circleMarker(ll, { radius: 10, color: '#fff', weight: 3, fillColor: '#d62839', fillOpacity: 1 }).addTo(this.m)
        .bindTooltip('Vítima', { permanent: true, direction: 'top', className: 'rotulo-mapa', offset: [0, -10] });
    } else {
      this.circ.setLatLng(ll); this.circ.setRadius(p.acc || 10); this.mk.setLatLng(ll);
    }
    if (trilha) this.rastro.setLatLngs(trilha.map(function (q) { return [q.lat, q.lng]; }));
    if (!this.centrou) { this.m.setView(ll, 17, { animate: false }); this.centrou = true; }
  };
  G.Mapa.prototype.centrar = function (p, z) { if (this.ok && p) this.m.setView([p.lat, p.lng], z || 17); };
  G.Mapa.prototype.enquadrar = function (pts) {
    if (!this.ok) return;
    pts = pts.filter(function (q) { return q && q.lat != null && q.lng != null && q.emServico !== false; });
    if (pts.length === 1) this.m.setView([pts[0].lat, pts[0].lng], 16, { animate: false });
    else if (pts.length > 1) this.m.fitBounds(pts.map(function (q) { return [q.lat, q.lng]; }), { padding: [40, 40], maxZoom: 17, animate: false });
  };
  G.Mapa.prototype.viaturasNoMapa = function (lista, minha) {
    if (!this.ok) return;
    var vistos = {}, self = this;
    (lista || []).forEach(function (v) {
      if (v.lat == null || v.emServico === false) return;
      vistos[v.nome] = 1;
      var eu = minha && v.nome === minha;
      var cor = eu ? '#1e8e5a' : '#1f5fbf';
      var mk = self.viaturas[v.nome];
      if (!mk) {
        mk = self.viaturas[v.nome] = L.circleMarker([v.lat, v.lng], { radius: 9, color: '#fff', weight: 3, fillColor: cor, fillOpacity: 1 }).addTo(self.m)
          .bindTooltip((eu ? 'Você · ' : '🚓 ') + v.nome, { permanent: true, direction: 'top', className: 'rotulo-mapa', offset: [0, -9] });
      } else mk.setLatLng([v.lat, v.lng]);
    });
    Object.keys(this.viaturas).forEach(function (n) {
      if (!vistos[n]) { self.m.removeLayer(self.viaturas[n]); delete self.viaturas[n]; }
    });
  };
  G.Mapa.prototype.marcadoresAlertas = function (alertas) {
    if (!this.ok) return;
    var self = this;
    this.alMk = this.alMk || {};
    var vistos = {};
    alertas.forEach(function (a) {
      if (!a.ultima) return;
      vistos[a.id] = 1;
      var ll = [a.ultima.lat, a.ultima.lng];
      var nome = (a.vitima && a.vitima.nome) || 'Vítima';
      if (!self.alMk[a.id]) self.alMk[a.id] = L.circleMarker(ll, { radius: 10, color: '#fff', weight: 3, fillColor: '#d62839', fillOpacity: 1 }).addTo(self.m)
        .bindTooltip('🆘 ' + G.esc(nome), { permanent: true, direction: 'top', className: 'rotulo-mapa', offset: [0, -10] });
      else self.alMk[a.id].setLatLng(ll);
    });
    Object.keys(this.alMk).forEach(function (k) { if (!vistos[k]) { self.m.removeLayer(self.alMk[k]); delete self.alMk[k]; } });
  };
  G.Mapa.prototype.destruir = function () { if (this.ok && !this.removido) { this.removido = true; this.m.stop && this.m.stop(); this.m.remove(); } };

  // ---- player de áudio em ordem ----
  G.PlayerAudio = function (el, token, aid) {
    this.el = el; this.token = token; this.aid = aid;
    this.lista = []; this.urls = {}; this.tocando = -1; this.seguir = false;
    el.innerHTML = '<div class="linha"><button class="btn peq" data-a="tudo">▶ Ouvir em ordem (acompanha ao vivo)</button><button class="btn peq sec" data-a="parar">■ Parar</button></div>' +
      '<audio controls playsinline></audio><div class="trechos" style="margin-top:6px"></div><p class="aviso">Cada trecho tem cerca de 10 segundos. Os novos aparecem sozinhos.</p>';
    this.audio = el.querySelector('audio');
    var self = this;
    el.querySelector('[data-a=tudo]').onclick = function () { G.ativarAlarme(); self.seguir = true; self.tocar(self.tocando >= 0 ? self.tocando : 0); };
    el.querySelector('[data-a=parar]').onclick = function () { self.seguir = false; self.audio.pause(); };
    this.audio.onended = function () {
      if (!self.seguir) return;
      if (self.tocando + 1 < self.lista.length) self.tocar(self.tocando + 1);
      else self.esperando = true;
    };
  };
  G.PlayerAudio.prototype.atualizar = function (lista) {
    var mudou = lista.length !== this.lista.length;
    this.lista = lista;
    if (!mudou) return;
    var self = this, box = this.el.querySelector('.trechos');
    box.innerHTML = lista.length ? '' : '<p class="aviso">Nenhum áudio recebido ainda.</p>';
    lista.forEach(function (a, i) {
      var b = document.createElement('button');
      b.className = 'trecho' + (i === self.tocando ? ' tocando' : '');
      b.textContent = '🎙️ ' + (i + 1) + ' · ' + G.hora(a.t);
      b.onclick = function () { self.seguir = false; self.tocar(i); };
      box.appendChild(b);
    });
    if (this.esperando && this.seguir && this.tocando + 1 < lista.length) { this.esperando = false; this.tocar(this.tocando + 1); }
  };
  G.PlayerAudio.prototype.tocar = function (i) {
    var a = this.lista[i], self = this;
    if (!a) return;
    this.tocando = i;
    [].forEach.call(this.el.querySelectorAll('.trecho'), function (b, j) { b.classList.toggle('tocando', j === i); });
    var usar = function (u) { self.audio.src = u; self.audio.play().catch(function () {}); };
    if (this.urls[a.nome]) return usar(this.urls[a.nome]);
    G.api('alerta/' + this.aid + '/audio/' + a.nome, { token: this.token, bin: true }).then(function (b) {
      self.urls[a.nome] = URL.createObjectURL(b); usar(self.urls[a.nome]);
    }).catch(function () {});
  };

  // ---- painel de um alerta (usado pela base e pela viatura) ----
  // op: {papel:'base'|'viatura', token, vtr, onFechar, onMudou, minhaPosicao:function}
  G.PainelAlerta = function (el, aid, op) {
    this.el = el; this.aid = aid; this.op = op; this.trilha = []; this.fotosOk = false; this.parado = false;
    var viat = op.papel === 'viatura';
    el.innerHTML =
      '<div class="card" style="background:#fff;border:2px solid var(--v)">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><h2 style="margin:0" data-c="titulo">Carregando…</h2><span class="chip" data-c="chip"></span></div>' +
      '<p class="aviso" data-c="sub"></p><div data-c="faixa"></div></div>' +
      '<div class="mapa" data-c="mapa"></div>' +
      '<div class="card prec" data-c="prec" style="margin-top:10px">Aguardando a primeira posição da vítima…</div>' +
      (viat ? '<div class="linha"><a class="btn azul" data-c="gmaps" target="_blank" rel="noopener">🗺️ Abrir no Google Maps</a><a class="btn" style="background:#33ccff;color:#05324a" data-c="waze" target="_blank" rel="noopener">🚗 Abrir no Waze</a></div>' : '') +
      '<div class="linha"><button class="btn peq sec" data-c="centrar">📍 Centralizar na vítima</button><button class="btn peq sec" data-c="todos">🔭 Ver todos</button></div>' +
      '<div class="card" style="margin-top:12px"><h3>Fotos</h3><div class="fotos" data-c="fotos"></div></div>' +
      '<div class="card"><h3>Cadastro da vítima</h3><table class="dados" data-c="dados"></table></div>' +
      '<div class="card audios"><h3>🎙️ Áudio do microfone da vítima</h3><div data-c="audio"></div></div>' +
      '<div class="card" data-c="acoes"><h3>Ações</h3><div data-c="botoes"></div></div>' +
      '<div class="card"><h3>Histórico</h3><div data-c="hist" style="font-size:12.5px;line-height:1.6"></div></div>';
    this.c = {};
    var self = this;
    [].forEach.call(el.querySelectorAll('[data-c]'), function (n) { self.c[n.getAttribute('data-c')] = n; });
    this.mapa = new G.Mapa(this.c.mapa);
    this.player = new G.PlayerAudio(this.c.audio, op.token, aid);
    this.c.centrar.onclick = function () { self.mapa.centrar(self.trilha[self.trilha.length - 1]); };
    this.c.todos.onclick = function () {
      var pts = [self.trilha[self.trilha.length - 1]];
      if (op.minhaPosicao) pts.push(op.minhaPosicao());
      (self.viaturas || []).forEach(function (v) { pts.push(v); });
      self.mapa.enquadrar(pts);
    };
    this.puxar();
    this.timer = setInterval(function () { self.puxar(); }, window.INTERVALO_ATUALIZACAO || 2000);
  };
  G.PainelAlerta.prototype.fechar = function () { this.parado = true; clearInterval(this.timer); this.mapa.destruir(); this.player.audio.pause(); };
  G.PainelAlerta.prototype.puxar = function () {
    var self = this;
    if (this.ocupado || this.parado) return;
    this.ocupado = true;
    G.api('alerta/' + this.aid + '?desde=' + this.trilha.length, { token: this.op.token }).then(function (d) {
      self.ocupado = false;
      if (self.parado) return;
      if (d.total < self.trilha.length) self.trilha = [];
      self.trilha = self.trilha.concat(d.trilha);
      self.desenhar(d);
    }).catch(function (e) {
      self.ocupado = false;
      if (e && (e.status === 401 || e.status === 403)) { self.c.sub.innerHTML = '<span class="erro">Sem acesso a este alerta.</span>'; }
    });
  };
  G.PainelAlerta.prototype.desenhar = function (d) {
    var a = d.alerta, v = d.vitima || {}, self = this, op = this.op, agora = d.agora;
    this.viaturas = d.viaturas;
    // relógio do servidor x aparelho
    var dif = Date.now() - agora;
    this.c.titulo.textContent = (a.teste ? '🧪 TESTE – ' : a.naoAprovado ? '⚠️ ' : '🆘 ') + (v.nome || (a.titularApagou ? 'Cadastro apagado pela titular' : 'Vítima'));
    this.c.faixa.innerHTML = a.teste
      ? '<div class="faixa-tipo teste">🧪 ALERTA DE TESTE — a vítima está conferindo se o aplicativo funciona. <b>Não envie viatura.</b> Toque em “Teste conferido” para encerrar.</div>'
      : a.naoAprovado
        ? '<div class="faixa-tipo naoaprov">⚠️ SOS de cadastro NÃO APROVADO (' + G.esc(G.NOMES_SITUACAO[(v && v.situacao) || a.situacaoCadastro] || 'pendente') + '). Pode ser uma emergência real: ligue para a vítima' + (v.telefone ? ' (<a href="tel:' + G.esc(v.telefone) + '">' + G.esc(v.telefone) + '</a>)' : '') + ' e, se preciso, envie a viatura.</div>'
        : '';
    this.c.chip.className = 'chip ' + a.status;
    this.c.chip.textContent = G.NOMES_STATUS[a.status] + (a.vtr && a.status !== 'novo' && a.status !== 'recebido' ? ' · ' + a.vtr : '');
    this.c.sub.textContent = 'Acionado às ' + G.hora(a.criado) + ' (' + G.haQuanto(a.criado, agora) + ') · por ' + (a.teste ? 'botão “Fazer um teste”' : a.origem === 'sacudir' ? 'sacudir o celular' : 'botão SOS') +
      (a.dadosApagados ? ' · áudio e trajeto já apagados (LGPD)' : '');
    var p = this.trilha[this.trilha.length - 1];
    if (p) {
      var primeira = !this.mapa.centrou;
      this.mapa.vitima(p, this.trilha);
      if (primeira && op.minhaPosicao && op.minhaPosicao()) this.mapa.enquadrar([p, op.minhaPosicao()]);
      var idade = Math.round((agora - (p.r || p.t)) / 1000);
      var cl = G.classePrec(p.acc);
      var link = 'https://www.google.com/maps?q=' + p.lat + ',' + p.lng;
      this.c.prec.innerHTML =
        '<b>Precisão: <b class="' + cl + '">±' + (p.acc != null ? Math.round(p.acc) : '?') + ' m</b></b>' + (cl === 'ruim' ? ' <span class="erro">(imprecisa — o celular da vítima está melhorando o sinal)</span>' : '') +
        '<br>Última posição: <b>' + G.hora(p.t) + '</b> (' + G.haQuanto(p.r || p.t, agora) + ')' + (idade > 30 ? ' <span class="erro">⚠️ sem atualização recente — a tela dela pode ter apagado</span>' : ' <span class="ok-t">● ao vivo</span>') +
        '<br>Coordenadas: ' + p.lat.toFixed(6) + ', ' + p.lng.toFixed(6) + ' · <a href="' + link + '" target="_blank" rel="noopener">abrir no mapa</a>' +
        '<br>Pontos no rastro: ' + this.trilha.length;
      if (op.papel === 'viatura') {
        this.c.gmaps.href = 'https://www.google.com/maps/dir/?api=1&destination=' + p.lat + ',' + p.lng + '&travelmode=driving';
        this.c.waze.href = 'https://waze.com/ul?ll=' + p.lat + ',' + p.lng + '&navigate=yes';
      }
    }
    this.mapa.viaturasNoMapa(d.viaturas, op.vtr);
    // fotos (uma vez)
    if (!this.fotosOk && d.vitima) {
      this.fotosOk = true;
      var h = '';
      h += '<figure><img data-f="agressor" alt="Foto do agressor"><figcaption>Agressor: ' + G.esc(v.agressorNome || 'nome não informado') + '</figcaption></figure>';
      if (window.MOSTRAR_FOTO_VITIMA && v.temFotoVitima) h += '<figure><img data-f="vitima" alt="Foto da vítima"><figcaption>Vítima: ' + G.esc(v.nome) + '</figcaption></figure>';
      this.c.fotos.innerHTML = h;
      var ia = this.c.fotos.querySelector('[data-f=agressor]');
      if (v.temFotoAgressor) G.imgProtegida(ia, 'foto/' + v.id + '/agressor', op.token);
      else ia.parentNode.querySelector('figcaption').innerHTML += '<br><span style="font-weight:400;color:#6b6275">(sem foto cadastrada)</span>';
      var iv = this.c.fotos.querySelector('[data-f=vitima]');
      if (iv) G.imgProtegida(iv, 'foto/' + v.id + '/vitima', op.token);
      this.c.dados.innerHTML = [
        ['Nome', v.nome], ['Telefone', v.telefone ? '<a href="tel:' + G.esc(v.telefone) + '">' + G.esc(v.telefone) + '</a>' : '—', 1],
        ['Endereço', v.endereco], ['Bairro', v.bairro], ['Medida protetiva nº', v.medida || '—'], ['Agressor', v.agressorNome || '—'],
        ['Contatos de confiança', G.htmlContatos(v.contatos), 1], ['Cadastro', G.esc(G.NOMES_SITUACAO[v.situacao] || '—'), 1]
      ].map(function (l) { return '<tr><td>' + l[0] + '</td><td>' + (l[2] ? l[1] : G.esc(l[1] || '—')) + '</td></tr>'; }).join('');
    }
    this.player.atualizar(d.audios || []);
    // ações
    var chave = a.status + '|' + a.vtr + '|' + (d.viaturas || []).map(function (x) { return x.nome + (x.emServico === false ? '-folga' : ''); }).join(',');
    if (chave !== this.chaveAcoes) {
      this.chaveAcoes = chave;
      var b = '';
      if (a.status === 'encerrado') b = '<p>' + (a.teste ? 'Teste conferido às ' : 'Atendimento encerrado às ') + G.hora(a.encerrado) + '.</p><button class="btn sec" data-b="fechar">Fechar</button>';
      else if (a.teste) b = op.papel === 'base' ? '<p class="aviso">É só um teste: não envie viatura.</p><button class="btn verde" data-b="conferido">✅ Teste conferido — encerrar</button>' : '';
      else if (op.papel === 'base') {
        var opcoes = (d.viaturas || []).map(function (x) {
          return x.emServico === false ? '<option disabled value="">⚪ ' + G.esc(x.nome) + ' — de folga</option>'
            : '<option value="' + G.esc(x.nome) + '">🟢 ' + G.esc(x.nome) + (x.guarda ? ' · ' + G.esc(x.guarda) : '') + '</option>';
        }).join('');
        b = '<label class="campo">Enviar viatura</label><div class="linha"><select class="ent" data-b="vtrsel"><option value="">Escolha…</option>' + opcoes + '<option value="__outra">Outra (digitar)…</option></select></div>' +
          '<input class="ent" data-b="vtrtxt" placeholder="Ex.: VTR 02" style="display:none;margin-top:6px">' +
          '<button class="btn lar" data-b="enviar">🚓 ' + (a.vtr ? 'Trocar / reenviar viatura (atual: ' + G.esc(a.vtr) + ')' : 'Enviar viatura') + '</button>' +
          '<button class="btn verde" data-b="encerrar">✅ Encerrar atendimento</button>';
      } else {
        b = (a.status !== 'no_local' ? '<button class="btn azul" data-b="cheguei">📍 Cheguei no local</button>' : '<p class="ok-t"><b>Chegada registrada.</b></p>') +
          '<button class="btn verde" data-b="encerrar">✅ Encerrar atendimento</button>';
      }
      this.c.botoes.innerHTML = b;
      var q = function (n) { return self.c.botoes.querySelector('[data-b=' + n + ']'); };
      if (q('vtrsel')) q('vtrsel').onchange = function () { q('vtrtxt').style.display = this.value === '__outra' ? 'block' : 'none'; };
      if (q('enviar')) q('enviar').onclick = function () {
        var vtr = q('vtrsel').value === '__outra' ? q('vtrtxt').value : q('vtrsel').value;
        if (!vtr) { alert('Escolha a viatura.'); return; }
        if (a.naoAprovado && !confirm('Este cadastro ainda NÃO foi aprovado. Enviar a viatura ' + vtr + ' mesmo assim?')) return;
        self.status('despachado', vtr);
      };
      if (q('encerrar')) q('encerrar').onclick = function () { if (confirm('Encerrar este atendimento?')) self.status('encerrado'); };
      if (q('conferido')) q('conferido').onclick = function () { self.status('encerrado'); };
      if (q('cheguei')) q('cheguei').onclick = function () { self.status('no_local'); };
      if (q('fechar')) q('fechar').onclick = function () { op.onFechar && op.onFechar(); };
    }
    this.c.hist.innerHTML = (a.historico || []).map(function (x) {
      return G.hora(x.t) + ' — ' + G.NOMES_STATUS[x.status] + (x.vtr ? ' (' + G.esc(x.vtr) + ')' : '') + ' · por ' + G.esc(x.por) + (x.quem ? ' · ' + G.esc(x.quem) : '');
    }).join('<br>');
    // a base marca "recebido" ao abrir
    if (op.papel === 'base' && a.status === 'novo' && !this.marcou) { this.marcou = true; this.status('recebido'); }
  };
  G.PainelAlerta.prototype.status = function (st, vtr) {
    var self = this;
    G.api('alerta/' + this.aid + '/status', { token: this.op.token, corpo: { status: st, vtr: vtr } }).then(function () {
      self.chaveAcoes = null; self.puxar(); self.op.onMudou && self.op.onMudou();
    }).catch(function (e) { alert('Não foi possível: ' + ((e && e.erro) || 'sem internet')); });
  };

  // ---- janela simples (por cima da tela) ----
  G.janela = function (html) {
    var ov = document.createElement('div');
    ov.className = 'ov on'; ov.innerHTML = '<div class="md" style="text-align:left;max-height:90vh;overflow:auto">' + html + '</div>';
    document.body.appendChild(ov);
    return { el: ov.firstChild, fechar: function () { if (ov.parentNode) ov.parentNode.removeChild(ov); } };
  };

  // ---- login individual (matrícula + senha) da base e da viatura ----
  // op: {papel:'base'|'viatura', aoEntrar(sessao)}
  G.Login = function (el, op) {
    var viat = op.papel === 'viatura';
    el.innerHTML = '<div style="max-width:380px;margin:24px auto"><h2>' + (viat ? 'Entrar na viatura' : 'Entrar na Base') + '</h2>' +
      '<p class="aviso">Acesso restrito à Guarda Municipal. Use a sua matrícula e a sua senha pessoal (o administrador entrega a primeira senha).</p>' +
      '<label class="campo" for="lgMat">Matrícula</label><input class="ent" id="lgMat" autocomplete="username" autocapitalize="characters" value="' + G.esc(G.ler('gv5_matricula') || '') + '">' +
      '<label class="campo" for="lgSenha">Senha</label><input class="ent" id="lgSenha" type="password" autocomplete="current-password">' +
      (viat ? '<label class="campo" for="lgVtr">Identificação da viatura</label><input class="ent" id="lgVtr" placeholder="VTR 01" value="' + G.esc(G.ler('gv5_vtr_nome') || 'VTR 01') + '">' : '') +
      '<p class="erro" id="lgErro"></p><button class="btn" id="lgEntrar">Entrar</button>' +
      '<p class="aviso" style="margin-top:14px">Esqueceu a senha? Peça ao administrador para gerar uma nova.</p></div>';
    var ir = function () {
      G.ativarAlarme();
      var mat = G.$('lgMat').value.trim();
      G.gravar('gv5_matricula', mat);
      var corpo = { papel: op.papel, matricula: mat, senha: G.$('lgSenha').value };
      if (viat) { corpo.vtr = G.$('lgVtr').value.trim(); G.gravar('gv5_vtr_nome', corpo.vtr); }
      var b = G.$('lgEntrar'); b.disabled = true; G.$('lgErro').textContent = '';
      G.api('entrar', { corpo: corpo }).then(function (r) {
        G.gravar('gv5_servico_' + op.papel, null);
        if (r.trocarSenha) G.TrocarSenha(el, { sessao: r, primeira: true, aoTrocar: op.aoEntrar });
        else op.aoEntrar(r);
      }).catch(function (e) { b.disabled = false; G.$('lgErro').textContent = (e && e.erro) || 'Sem internet.'; });
    };
    G.$('lgEntrar').onclick = ir;
    G.$('lgSenha').onkeydown = function (e) { if (e.key === 'Enter') ir(); };
  };
  // op: {sessao, primeira:bool, aoTrocar(novaSessao), aoCancelar}
  G.TrocarSenha = function (el, op) {
    el.innerHTML = '<div style="max-width:380px;margin:24px auto"><h2>🔑 ' + (op.primeira ? 'Crie a sua senha pessoal' : 'Trocar a minha senha') + '</h2>' +
      (op.primeira ? '<p class="aviso">Olá, <b>' + G.esc(op.sessao.nome || '') + '</b>. A senha que o administrador entregou vale só para o primeiro acesso. Crie agora uma senha que só você sabe (pelo menos 6 caracteres).</p>'
        : '<label class="campo" for="tsAtual">Senha atual</label><input class="ent" id="tsAtual" type="password" autocomplete="current-password">') +
      '<label class="campo" for="tsNova">Nova senha</label><input class="ent" id="tsNova" type="password" autocomplete="new-password">' +
      '<label class="campo" for="tsNova2">Repita a nova senha</label><input class="ent" id="tsNova2" type="password" autocomplete="new-password">' +
      '<p class="erro" id="tsErro"></p><button class="btn" id="tsSalvar">Salvar nova senha</button>' +
      (op.aoCancelar ? '<button class="btn sec" id="tsCancelar">Cancelar</button>' : '') + '</div>';
    if (G.$('tsCancelar')) G.$('tsCancelar').onclick = op.aoCancelar;
    G.$('tsSalvar').onclick = function () {
      var nova = G.$('tsNova').value, err = G.$('tsErro');
      if (nova.length < 6) { err.textContent = 'A senha precisa ter pelo menos 6 caracteres.'; return; }
      if (nova !== G.$('tsNova2').value) { err.textContent = 'As duas senhas não são iguais.'; return; }
      var corpo = { nova: nova }; if (G.$('tsAtual')) corpo.atual = G.$('tsAtual').value;
      var b = this; b.disabled = true; err.textContent = '';
      G.api('guarda/senha', { token: op.sessao.token, corpo: corpo }).then(function (r) { op.aoTrocar(r); })
        .catch(function (e) { b.disabled = false; err.textContent = (e && e.erro) || 'Sem internet.'; });
    };
  };

  // ---- vigia da conexão (base e viatura) ----
  // Mais de ~10 s sem resposta do servidor: faixa vermelha piscando + alarme. Voltou: faixa verde.
  // op: {comSom: function () { return true se deve tocar }}
  G.Vigia = function (op) {
    var self = this;
    this.op = op || {}; this.ultimaOk = Date.now(); this.caiu = false; this.limite = (window.LIMITE_SEM_CONEXAO_S || 10) * 1000;
    var el = this.el = document.createElement('div');
    el.className = 'faixa-net'; el.setAttribute('role', 'alert');
    document.body.appendChild(el);
    this.timer = setInterval(function () { self.conferir(); }, 1000);
  };
  G.Vigia.prototype.ok = function () {
    this.ultimaOk = Date.now();
    if (this.caiu) {
      this.caiu = false; clearInterval(this.som); this.som = null;
      if (G.reconferirSistema) G.reconferirSistema();
      var el = this.el;
      el.className = 'faixa-net voltou on';
      el.innerHTML = '✅ CONEXÃO RESTABELECIDA — o sistema voltou a funcionar';
      clearTimeout(this.tVolta); this.tVolta = setTimeout(function () { el.className = 'faixa-net'; }, 8000);
    }
  };
  G.Vigia.prototype.conferir = function () {
    if (this.caiu || Date.now() - this.ultimaOk < this.limite) return;
    this.caiu = true; clearTimeout(this.tVolta);
    if (G.reconferirSistema) G.reconferirSistema();
    this.el.className = 'faixa-net caiu on';
    this.el.innerHTML = '<b>⚠️ SEM CONEXÃO COM O SISTEMA — use o rádio/telefone</b><span>Sem resposta do servidor desde ' + G.hora(this.ultimaOk) + '. Ocorrências novas podem não aparecer aqui. Continue tentando reconectar…</span>';
    var self = this;
    var tocar = function () { if (self.op.comSom && !self.op.comSom()) return; bip(440, 0.5); setTimeout(function () { bip(330, 0.6); }, 550); if (navigator.vibrate) navigator.vibrate([500, 200, 500]); };
    tocar(); this.som = setInterval(tocar, 4000);
  };
  G.Vigia.prototype.parar = function () { clearInterval(this.timer); clearInterval(this.som); if (this.el.parentNode) this.el.parentNode.removeChild(this.el); };

  // ---- estado do sistema (/api/saude) ----
  G.estadoSistema = function (el) {
    if (!el) return;
    var puxar = function () {
      G.api('saude', { timeout: 10000 }).then(function (r) { desenhar(r); }, function (e) { desenhar(e && e.blobs ? e : null); });
    };
    var desenhar = function (r) {
      if (!el.isConnected) { clearInterval(t); return; }
      var lin = function (ok, txt) { return '<div>' + (ok ? '✅' : '❌') + ' ' + txt + '</div>'; };
      el.innerHTML = !r ? '<div class="ruim-t"><b>❌ Servidor fora do ar ou sem internet</b></div><div class="aviso">Use o rádio/telefone até voltar.</div>'
        : lin(r.funcoes === 'ok', 'Servidor (funções)') + lin(r.blobs === 'ok', 'Banco de dados (Blobs)') + lin(r.notificacoes === 'configuradas', 'Notificações ' + (r.notificacoes === 'configuradas' ? 'configuradas' : 'SEM chaves')) +
          '<div class="aviso">Conferido às ' + G.hora(Date.now()) + ' · resposta em ' + r.ms + ' ms · versão ' + r.versao + '</div>';
    };
    puxar();
    var t = setInterval(puxar, 60000);
    G.reconferirSistema = puxar; // o vigia da conexão chama na hora que cai ou volta
  };

  // ---- cadastros de vítimas: aprovar / recusar / desativar (base e administrador) ----
  // op: {token, aoMudar()}
  G.PainelVitimas = function (el, op) {
    this.el = el; this.op = op; this.filtro = 'pendente'; this.itens = [];
    this.puxar();
  };
  G.PainelVitimas.prototype.puxar = function () {
    var self = this;
    G.api('vitimas', { token: this.op.token }).then(function (r) { self.itens = r.itens; self.desenhar(); })
      .catch(function (e) { self.el.innerHTML = '<p class="erro">' + G.esc((e && e.erro) || 'Sem internet.') + '</p>'; });
  };
  G.PainelVitimas.prototype.desenhar = function () {
    var self = this, op = this.op;
    var cont = { pendente: 0, aprovada: 0, recusada: 0, desativada: 0 };
    this.itens.forEach(function (v) { cont[v.situacao] = (cont[v.situacao] || 0) + 1; });
    var abas = [['pendente', '⏳ Aguardando'], ['aprovada', '✅ Aprovadas'], ['desativada', '⛔ Desativadas'], ['recusada', '✖ Recusadas']];
    var lista = this.itens.filter(function (v) { return v.situacao === self.filtro; });
    this.el.innerHTML = '<div class="abas">' + abas.map(function (a) { return '<button class="aba' + (self.filtro === a[0] ? ' sel' : '') + '" data-f="' + a[0] + '">' + a[1] + ' (' + cont[a[0]] + ')</button>'; }).join('') + '</div>' +
      (lista.length ? lista.map(function (v) {
        var c = v.consentimento;
        var botoes = v.situacao === 'pendente' ? '<button class="btn verde peq" data-a="aprovar">✅ Aprovar cadastro</button><button class="btn sec peq" data-a="recusar">✖ Recusar</button>'
          : v.situacao === 'aprovada' ? '<button class="btn sec peq" data-a="desativar">⛔ Desativar (ex.: fim da medida protetiva)</button>'
          : v.situacao === 'desativada' ? '<button class="btn peq" data-a="reativar">↩️ Reativar</button>'
          : '<button class="btn verde peq" data-a="aprovar">✅ Aprovar mesmo assim</button>';
        return '<div class="card vit-card" data-id="' + v.id + '"><div class="vit-topo"><div class="vit-fotos">' +
          (v.temFotoVitima ? '<figure><img data-f="vitima" alt="Foto da vítima"><figcaption>Vítima</figcaption></figure>' : '') +
          (v.temFotoAgressor ? '<figure><img data-f="agressor" alt="Foto do agressor"><figcaption>Agressor</figcaption></figure>' : '') +
          '</div><div style="flex:1;min-width:200px"><h3>' + G.esc(v.nome) + ' <span class="chip">' + G.esc(G.NOMES_SITUACAO[v.situacao]) + '</span></h3>' +
          '<table class="dados">' + [
            ['Telefone', v.telefone ? '<a href="tel:' + G.esc(v.telefone) + '">' + G.esc(v.telefone) + '</a>' : '—'],
            ['Endereço', G.esc((v.endereco || '—') + (v.bairro ? ' – ' + v.bairro : ''))],
            ['Agressor', G.esc(v.agressorNome || '—')], ['Medida protetiva nº', G.esc(v.medida || '—')],
            ['Contatos de confiança', G.htmlContatos(v.contatos)],
            ['Cadastrada em', G.data(v.criado)],
            ['Termo aceito', c ? 'versão ' + G.esc(c.versao) + ' em ' + G.data(c.aceitoEm) : '<span class="ruim-t">sem registro (cadastro antigo)</span>'],
            v.aprovadoEm ? ['Aprovado', G.data(v.aprovadoEm) + (v.aprovadoPor ? ' por ' + G.esc(v.aprovadoPor.nome || '') + (v.aprovadoPor.matricula ? ' (' + G.esc(v.aprovadoPor.matricula) + ')' : '') : '')] : null,
            v.motivo ? ['Motivo', G.esc(v.motivo)] : null
          ].filter(Boolean).map(function (l) { return '<tr><td>' + l[0] + '</td><td>' + l[1] + '</td></tr>'; }).join('') + '</table></div></div>' +
          '<div class="linha" style="flex-wrap:wrap">' + botoes + '</div><p class="erro" data-e></p></div>';
      }).join('') : '<div class="vazio">Nenhum cadastro aqui.</div>');
    [].forEach.call(this.el.querySelectorAll('.aba'), function (b) { b.onclick = function () { self.filtro = b.getAttribute('data-f'); self.desenhar(); }; });
    [].forEach.call(this.el.querySelectorAll('.vit-card'), function (card) {
      var id = card.getAttribute('data-id');
      [].forEach.call(card.querySelectorAll('img[data-f]'), function (img) { G.imgProtegida(img, 'foto/' + id + '/' + img.getAttribute('data-f'), op.token); });
      [].forEach.call(card.querySelectorAll('[data-a]'), function (b) {
        b.onclick = function () {
          var acao = b.getAttribute('data-a'), corpo = {};
          if (acao === 'recusar' || acao === 'desativar') {
            var m = window.prompt(acao === 'recusar' ? 'Motivo da recusa (a vítima não vê o texto):' : 'Motivo da desativação (ex.: medida protetiva encerrada):', '');
            if (m === null) return; corpo.motivo = m;
          } else if (acao === 'aprovar' && !confirm('Aprovar o cadastro de ' + card.querySelector('h3').firstChild.textContent.trim() + '? Confira os dados e as fotos antes.')) return;
          b.disabled = true;
          G.api('vitimas/' + id + '/' + acao, { token: op.token, corpo: corpo }).then(function () { self.puxar(); if (op.aoMudar) op.aoMudar(); })
            .catch(function (e) { b.disabled = false; card.querySelector('[data-e]').textContent = (e && e.erro) || 'Sem internet.'; });
        };
      });
    });
  };
  // ---- termo de consentimento (LGPD) — o texto usa ORGAO_RESPONSAVEL e CONTATO_PRIVACIDADE do config.js ----
  G.termoHtml = function () {
    var org = G.esc(window.ORGAO_RESPONSAVEL || 'Guarda Municipal'), dias = window.DIAS_GUARDA_AUDIO || 90;
    return '<div class="termo-texto"><p><b>Versão ' + G.esc(window.TERMO_VERSAO || '1.0') + '.</b> Ao se cadastrar, você autoriza a <b>' + org + '</b> a usar seus dados <b>somente</b> para o seu atendimento de proteção.</p><ul>' +
      '<li><b>Dados coletados:</b> nome, telefone, endereço e bairro, fotos (sua e do agressor), nome do agressor, número da medida protetiva e contatos de confiança. <b>Durante um alerta:</b> sua localização (GPS) e o áudio do microfone.</li>' +
      '<li><b>Para quê:</b> para a Guarda Municipal localizar você e atender numa emergência.</li>' +
      '<li><b>Quem vê:</b> só a Guarda Municipal (a central/base e a viatura enviada). Cada acesso fica registrado. Os dados não são vendidos nem passados a outras pessoas, a não ser quando a lei obrigar (por exemplo, pedido da Justiça).</li>' +
      '<li><b>Por quanto tempo:</b> o cadastro fica guardado enquanto você usar o serviço. O áudio e o trajeto de cada alerta são apagados automaticamente <b>' + dias + ' dias</b> depois que o atendimento termina. Cadastros desativados são apagados depois de 180 dias.</li>' +
      '<li><b>Como pedir a exclusão:</b> a qualquer momento, no botão <b>“Apagar meus dados”</b> do aplicativo, ou ' + G.esc(window.CONTATO_PRIVACIDADE || 'na Guarda Municipal') + '.</li></ul>' +
      '<p><a href="/privacidade/" target="_blank" rel="noopener">Ler a política de privacidade completa</a></p></div>';
  };
})();

// ---------- Instalar o app (ícone na tela inicial) ----------
(function () {
  if (!document.querySelector('link[rel="manifest"]')) return; // só nas telas que viram app
  var emApp = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (emApp) return;
  var ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var chave = 'guardia_instalar_fechado_' + location.pathname.split('/')[1];
  try { if (sessionStorage.getItem(chave)) return; } catch (e) {}
  var pedido = null, caixa = null;
  function fechar() { if (caixa) caixa.remove(); caixa = null; try { sessionStorage.setItem(chave, '1'); } catch (e) {} }
  function mostra(html) {
    if (caixa) caixa.remove();
    caixa = document.createElement('div');
    caixa.id = 'caixa-instalar';
    caixa.style.cssText = 'position:relative;background:#5b2a86;color:#fff;padding:14px 40px 14px 16px;font:14px/1.45 system-ui,sans-serif';
    caixa.innerHTML = html + '<button id="inst-fechar" style="position:absolute;top:6px;right:10px;background:none;border:0;color:#fff;font-size:22px;line-height:1">×</button>';
    var alvo = document.querySelector('.app') || document.body; alvo.insertBefore(caixa, alvo.firstChild);
    document.getElementById('inst-fechar').onclick = fechar;
  }
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault(); pedido = e;
    mostra('<b style="font-size:15px">📲 Instale o Guardiã no celular</b><br>Fica com ícone na tela inicial e recebe avisos com o app fechado.' +
      '<button id="inst-ok" style="display:block;width:100%;margin-top:10px;border:0;border-radius:12px;padding:12px;font-weight:800;font-size:15px;background:#fff;color:#5b2a86">Instalar agora</button>');
    document.getElementById('inst-ok').onclick = function () {
      pedido.prompt();
      pedido.userChoice.then(function () { pedido = null; fechar(); });
    };
  });
  window.addEventListener('appinstalled', fechar);
  if (ios && location.pathname.indexOf('/vitima') !== 0) { // a vítima já tem as instruções do iPhone na própria tela
    var safari = /Safari/.test(navigator.userAgent) && !/CriOS|FxiOS|EdgiOS|GSA|Instagram|FBAN|FBAV|WhatsApp/.test(navigator.userAgent);
    setTimeout(function () {
      mostra('<b style="font-size:15px">📲 Coloque o Guardiã na tela inicial</b>' +
        (safari
          ? '<ol style="margin:8px 0 0 18px;padding:0"><li>Toque em <b>Compartilhar</b> (quadrado com seta ⬆️) na barra do Safari.</li><li>Role e toque em <b>Adicionar à Tela de Início</b>.</li><li>Toque em <b>Adicionar</b>. Depois abra pelo ícone novo.</li></ol>'
          : '<br>Abra este link no <b>Safari</b> (copie o endereço e cole no Safari). Só pelo Safari dá para colocar o ícone na tela inicial do iPhone.'));
    }, 1200);
  }
})();
