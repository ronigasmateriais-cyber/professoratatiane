// Guardiã v4 — aplicativo da VÍTIMA
(function () {
  'use strict';
  var $ = G.$, esc = G.esc;
  var K_VIT = 'gv4_vit', K_PERM = 'gv4_perm', K_AL = 'gv4_alerta';
  var S = {
    tela: null,
    vit: G.ler(K_VIT),
    perm: G.ler(K_PERM) || {},
    al: G.ler(K_AL),          // alerta ativo {id,inicio,origem,seq}
    sit: null,                // situação vinda da base
    gps: null, gpsErro: null, watch: null, ultEnvio: 0, pendente: null, timerPos: null,
    rec: null, stream: null, gravando: false, trechos: 0, micErro: null, mime: '',
    telaAcesa: false, timerSit: null,
    cd: null, shk: [], f: 0, pk: 0, leituras: 0, t0: Date.now(), sensorOuvindo: false,
    fila: 0, online: navigator.onLine, editando: false
  };
  function token() { return S.vit && S.vit.token; }

  // ================= FILA DE REENVIO (IndexedDB) =================
  var Fila = (function () {
    var db = null, mem = [], seq = 0, rodando = false;
    var abrir = new Promise(function (ok) {
      try {
        var r = indexedDB.open('guardia-v4', 1);
        r.onupgradeneeded = function () { r.result.createObjectStore('fila', { keyPath: 'k', autoIncrement: true }); };
        r.onsuccess = function () { db = r.result; ok(); };
        r.onerror = function () { ok(); };
      } catch (e) { ok(); }
    });
    function tx(modo) { return db.transaction('fila', modo).objectStore('fila'); }
    function todos() {
      return abrir.then(function () {
        if (!db) return mem.slice();
        return new Promise(function (ok) { var q = tx('readonly').getAll(); q.onsuccess = function () { ok(q.result || []); }; q.onerror = function () { ok([]); }; });
      });
    }
    function por(item) {
      return abrir.then(function () {
        if (!db) { item.k = ++seq; mem.push(item); return; }
        return new Promise(function (ok) { var q = tx('readwrite').add(item); q.onsuccess = q.onerror = function () { ok(); }; });
      });
    }
    function tirar(ks) {
      return abrir.then(function () {
        if (!db) { mem = mem.filter(function (i) { return ks.indexOf(i.k) < 0; }); return; }
        return new Promise(function (ok) { var s = tx('readwrite'); ks.forEach(function (k) { s.delete(k); }); s.transaction.oncomplete = s.transaction.onerror = function () { ok(); }; });
      });
    }
    function enviar(caminho, corpo, tipo) {
      var h = { Authorization: 'Bearer ' + token() };
      if (!(corpo instanceof Blob)) { h['Content-Type'] = 'application/json'; corpo = JSON.stringify(corpo); }
      else h['Content-Type'] = tipo || corpo.type;
      return fetch('/api/' + caminho, { method: 'POST', headers: h, body: corpo, cache: 'no-store' });
    }
    function processar() {
      if (rodando) return;
      rodando = true;
      todos().then(function (itens) {
        S.fila = itens.length; atualizaNet();
        if (!itens.length) { rodando = false; return; }
        itens.sort(function (a, b) { return a.k - b.k; });
        var p = itens[0], ks = [p.k], corpo = p.corpo;
        // junta várias posições seguidas do mesmo alerta num envio só
        if (p.tipo === 'pos') {
          var pts = [p.corpo];
          for (var i = 1; i < itens.length && pts.length < 200; i++) {
            if (itens[i].tipo !== 'pos' || itens[i].caminho !== p.caminho) break;
            pts.push(itens[i].corpo); ks.push(itens[i].k);
          }
          corpo = { pontos: pts };
        }
        return enviar(p.caminho, corpo, p.ct).then(function (r) {
          S.online = true;
          if (r.ok || (r.status >= 400 && r.status < 500 && r.status !== 401 && r.status !== 403 && r.status !== 429) || (p.tentativas || 0) > 30) {
            return tirar(ks).then(function () { rodando = false; processar(); });
          }
          // 401/403 podem ocorrer se o alerta ainda não chegou: tenta de novo
          p.tentativas = (p.tentativas || 0) + 1;
          rodando = false; setTimeout(processar, 3000);
        }, function () {
          S.online = false; atualizaNet(); rodando = false; setTimeout(processar, 3000);
        });
      });
    }
    window.addEventListener('online', function () { S.online = true; processar(); });
    setInterval(processar, 5000);
    return {
      add: function (tipo, caminho, corpo, ct) { return por({ tipo: tipo, caminho: caminho, corpo: corpo, ct: ct, t: Date.now() }).then(processar); },
      processar: processar
    };
  })();

  function atualizaNet() {
    var n = $('net'); if (!n) return;
    n.innerHTML = '<span class="status-net">' + (S.online ? '● online' : '● sem internet') + (S.fila ? '<br>' + S.fila + ' envio(s) guardado(s)' : '') + '</span>';
    var f = $('filaTxt');
    if (f) f.innerHTML = S.fila ? '📦 ' + S.fila + ' envio(s) guardado(s) no celular — reenviando assim que a internet voltar.' : '';
  }

  // ================= TELAS =================
  function mostrar(t) { S.tela = t; render(); }
  function render() {
    var m = $('main');
    if (!S.vit || S.editando) { S.tela = 'cadastro'; m.innerHTML = telaCadastro(); ligaCadastro(); return; }
    if (S.tela === 'permissoes' || (!S.perm.vistas && !S.al)) { S.tela = 'permissoes'; m.innerHTML = telaPermissoes(); ligaPermissoes(); return; }
    S.tela = 'inicio'; m.innerHTML = telaInicio(); ligaInicio(); atualizaAlerta(); atualizaNet();
  }

  // ---------- Cadastro ----------
  var fotos = {};
  function telaCadastro() {
    var d = (S.vit && S.vit.dados) || {};
    fotos = { agressor: S.vit && S.vit.thumbAgressor, vitima: S.vit && S.vit.thumbVitima };
    var dicaIos = G.ehIphone && !G.ehApp ? '<div class="card" style="background:#fff6dd"><h3>📲 iPhone: instale primeiro</h3><p>Toque em <b>Compartilhar</b> (quadrado com seta) → <b>Adicionar à Tela de Início</b>. Depois abra pelo ícone <b>Guardiã</b> e faça o cadastro por lá.</p></div>' : '';
    function campo(id, rot, val, tipo, ph, extra) {
      return '<label class="campo" for="' + id + '">' + rot + '</label><input class="ent" id="' + id + '" type="' + (tipo || 'text') + '" value="' + esc(val || '') + '" placeholder="' + esc(ph || '') + '"' + (extra || '') + '>';
    }
    function foto(tipo, rot) {
      var src = fotos[tipo];
      return '<label class="campo">' + rot + '</label><div class="foto-campo">' +
        (src ? '<img id="prev_' + tipo + '" src="' + src + '" alt="">' : '<div class="foto-vazia" id="prev_' + tipo + '">📷</div>') +
        '<div style="flex:1">' + (tipo === 'vitima'
          ? '<label class="btn peq" style="margin:0">📷 Tirar foto agora<input type="file" accept="image/*" capture="user" id="f_' + tipo + '" style="display:none"></label>' +
            '<label class="btn peq sec" style="margin:6px 0 0">🖼️ Escolher da galeria<input type="file" accept="image/*" id="g_' + tipo + '" style="display:none"></label>'
          : '<label class="btn peq" style="margin:0">🖼️ Escolher foto<input type="file" accept="image/*" id="g_' + tipo + '" style="display:none"></label>') +
        (src ? '<button class="btn peq" style="background:#eee;color:#555;margin-top:6px" id="rm_' + tipo + '">Remover foto</button>' : '') + '</div></div>';
    }
    return dicaIos + '<h2>' + (S.vit ? 'Meu cadastro' : 'Cadastro (só uma vez)') + '</h2>' +
      '<p class="aviso">Seus dados ficam guardados neste celular e na central da Guarda Municipal. Só a base e a viatura enviada veem.</p>' +
      campo('c_nome', 'Seu nome completo *', d.nome, 'text', '', ' autocomplete="name"') +
      campo('c_tel', 'Seu telefone *', d.telefone, 'tel', '(16) 9…', ' autocomplete="tel"') +
      campo('c_end', 'Endereço (rua e número)', d.endereco, 'text', '', ' autocomplete="street-address"') +
      campo('c_bairro', 'Bairro', d.bairro) +
      (window.MOSTRAR_FOTO_VITIMA ? foto('vitima', 'Sua foto <small>(opcional — ajuda a viatura a reconhecer você)</small>') : '') +
      '<div class="card" style="margin-top:16px"><h3>Sobre o agressor</h3>' +
      campo('c_agr', 'Nome do agressor', d.agressorNome) +
      foto('agressor', 'Foto do agressor') +
      campo('c_med', 'Nº da medida protetiva <small>(opcional)</small>', d.medida) + '</div>' +
      '<p class="erro" id="c_erro"></p>' +
      '<button class="btn" id="c_salvar">' + (S.vit ? 'Salvar alterações' : 'Salvar cadastro') + '</button>' +
      (S.vit ? '<button class="btn sec" id="c_voltar">Voltar</button>' : '');
  }
  function comprimir(arquivo) {
    return new Promise(function (ok, falha) {
      var url = URL.createObjectURL(arquivo), img = new Image();
      img.onload = function () {
        var max = 1024, w = img.naturalWidth, h = img.naturalHeight, r = Math.min(1, max / Math.max(w, h));
        var c = document.createElement('canvas'); c.width = Math.round(w * r); c.height = Math.round(h * r);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        ok(c.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = function () { URL.revokeObjectURL(url); falha(); };
      img.src = url;
    });
  }
  function miniatura(dataUrl) {
    return new Promise(function (ok) {
      var img = new Image();
      img.onload = function () {
        var c = document.createElement('canvas'), r = Math.min(1, 200 / Math.max(img.width, img.height));
        c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); ok(c.toDataURL('image/jpeg', 0.7));
      };
      img.onerror = function () { ok(null); };
      img.src = dataUrl;
    });
  }
  var novasFotos = {};
  function ligaCadastro() {
    novasFotos = {};
    ['agressor', 'vitima'].forEach(function (tipo) {
      [$('f_' + tipo), $('g_' + tipo)].forEach(function (inp) { if (!inp) return;
      inp.onchange = function () {
        var f = inp.files && inp.files[0]; if (!f) return;
        comprimir(f).then(function (d) {
          novasFotos[tipo] = d;
          var p = $('prev_' + tipo), img = document.createElement('img');
          img.id = 'prev_' + tipo; img.src = d; p.parentNode.replaceChild(img, p);
        }).catch(function () { $('c_erro').textContent = 'Não consegui ler essa foto. Tente outra.'; });
      };
      });
      var rm = $('rm_' + tipo);
      if (rm) rm.onclick = function () { novasFotos[tipo] = null; var p = $('prev_' + tipo), dv = document.createElement('div'); dv.className = 'foto-vazia'; dv.id = 'prev_' + tipo; dv.textContent = '📷'; p.parentNode.replaceChild(dv, p); rm.remove(); };
    });
    if ($('c_voltar')) $('c_voltar').onclick = function () { S.editando = false; render(); };
    $('c_salvar').onclick = function () {
      pedirMovimento(); // iPhone: precisa ser no toque
      var dados = {
        nome: $('c_nome').value.trim(), telefone: $('c_tel').value.trim(), endereco: $('c_end').value.trim(),
        bairro: $('c_bairro').value.trim(), agressorNome: $('c_agr').value.trim(), medida: $('c_med').value.trim()
      };
      if (!dados.nome || !dados.telefone) { $('c_erro').textContent = 'Preencha pelo menos seu nome e telefone.'; return; }
      var corpo = Object.assign({}, dados);
      if ('agressor' in novasFotos) corpo.fotoAgressor = novasFotos.agressor;
      if ('vitima' in novasFotos && window.MOSTRAR_FOTO_VITIMA) corpo.fotoVitima = novasFotos.vitima;
      var b = $('c_salvar'); b.disabled = true; b.textContent = 'Salvando…'; $('c_erro').textContent = '';
      G.api('vitima', { token: token(), corpo: corpo }).then(function (r) {
        var v = S.vit || {};
        v.id = r.id; if (r.token) v.token = r.token; v.dados = dados;
        return Promise.all([
          'agressor' in novasFotos ? (novasFotos.agressor ? miniatura(novasFotos.agressor) : null) : v.thumbAgressor,
          'vitima' in novasFotos ? (novasFotos.vitima ? miniatura(novasFotos.vitima) : null) : v.thumbVitima
        ]).then(function (t) {
          v.thumbAgressor = t[0]; v.thumbVitima = t[1];
          S.vit = v; G.gravar(K_VIT, v); S.editando = false;
          mostrar(S.perm.vistas ? 'inicio' : 'permissoes');
        });
      }).catch(function (e) {
        b.disabled = false; b.textContent = 'Tentar de novo';
        $('c_erro').textContent = (e && e.erro) || 'Sem internet. Conecte e tente de novo.';
      });
    };
  }

  // ---------- Permissões ----------
  function telaPermissoes() {
    var p = S.perm;
    function lin(ic, txt, st) { return '<div class="perm"><span style="font-size:22px">' + ic + '</span>' + txt + '<b class="' + (st === 'ok' ? 'ok-t' : st === 'negado' ? 'ruim-t' : '') + '">' + (st === 'ok' ? '✓ liberado' : st === 'negado' ? '✗ negado' : 'pendente') + '</b></div>'; }
    var precisaMov = window.DeviceMotionEvent && typeof DeviceMotionEvent.requestPermission === 'function';
    return '<h2>Liberar permissões</h2><p class="aviso">Para o socorro funcionar na hora, o celular precisa deixar o Guardiã usar:</p><div class="card" style="background:#fff;border:1px solid var(--borda)">' +
      lin('📍', 'Localização (GPS)', p.local) + lin('🎙️', 'Microfone', p.mic) + (precisaMov ? lin('📳', 'Sensor de movimento (sacudir)', p.movimento) : '') +
      '</div><p class="aviso">Quando o celular perguntar, toque em <b>Permitir</b>. No iPhone escolha "Permitir ao usar o app".</p>' +
      '<button class="btn" id="p_ok">Liberar agora</button><button class="btn sec" id="p_pular">Continuar</button>';
  }
  function pedirMovimento() {
    if (window.DeviceMotionEvent && typeof DeviceMotionEvent.requestPermission === 'function') {
      return DeviceMotionEvent.requestPermission().then(function (r) {
        S.perm.movimento = r === 'granted' ? 'ok' : 'negado'; G.gravar(K_PERM, S.perm);
        if (r === 'granted') ouvirSensor();
        return r;
      }).catch(function () { return 'erro'; });
    }
    ouvirSensor();
    return Promise.resolve('granted');
  }
  function ligaPermissoes() {
    $('p_ok').onclick = function () {
      var b = this; b.disabled = true; b.textContent = 'Aguarde…';
      pedirMovimento().then(function () {
        return new Promise(function (ok) {
          if (!navigator.geolocation) { S.perm.local = 'negado'; return ok(); }
          navigator.geolocation.getCurrentPosition(function () { S.perm.local = 'ok'; ok(); }, function (e) { S.perm.local = e.code === 1 ? 'negado' : 'ok'; ok(); }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
        });
      }).then(function () {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { S.perm.mic = 'negado'; return; }
        return navigator.mediaDevices.getUserMedia({ audio: true }).then(function (s) { s.getTracks().forEach(function (t) { t.stop(); }); S.perm.mic = 'ok'; }, function () { S.perm.mic = 'negado'; });
      }).then(function () {
        S.perm.vistas = true; G.gravar(K_PERM, S.perm); mostrar('permissoes');
        setTimeout(function () { var p = $('p_ok'); if (p) { p.textContent = 'Pronto! Ir para o SOS'; p.disabled = false; p.onclick = function () { mostrar('inicio'); }; } }, 50);
      });
    };
    $('p_pular').onclick = function () { S.perm.vistas = true; G.gravar(K_PERM, S.perm); mostrar('inicio'); };
  }

  // ---------- Início / SOS ----------
  function telaInicio() {
    var precisaMov = window.DeviceMotionEvent && typeof DeviceMotionEvent.requestPermission === 'function';
    return '<div id="blocoAlerta"></div><div id="blocoNotif"></div>' +
      '<div id="blocoSos"><div class="sw"><button class="sos" id="sos"><div class="fill" id="fill"></div><span style="position:relative">SOS<small>segure 2 segundos</small></span></button>' +
      '<p class="hint">Ao acionar, a base e a viatura da Guarda Municipal recebem sua localização ao vivo, sua foto, a do agressor e o áudio do microfone.</p></div>' +
      '<div class="card"><h3>📳 Sacudir o celular também aciona</h3><p id="veredito">Sacuda forte 3 vezes seguidas. Vai aparecer uma contagem de 5 segundos para cancelar se foi engano.</p><div class="bar"><div id="barra"></div></div><p id="diag" style="font-size:11.5px"></p>' +
      (precisaMov ? '<button class="btn peq" id="libera">Liberar sensor (iPhone)</button>' : '') + '</div></div>' +
      '<a class="btn verm" id="tel153" href="tel:153">📞 Ligar 153 – Guarda Municipal</a><a class="btn sec" href="tel:180">📞 Ligar 180 – Central da Mulher</a>' +
      '<p class="aviso" id="filaTxt" style="margin-top:12px"></p>' +
      '<div class="card" style="margin-top:14px"><h3>Importante</h3><p>Mantenha o Guardiã aberto e a tela desbloqueada durante o alerta: no iPhone, com a tela bloqueada o navegador para de enviar o GPS e o áudio. No iPhone também existe o <b>SOS de Emergência</b>: aperte o botão lateral 5 vezes.</p></div>' +
      '<button class="btn sec peq" id="editar">✏️ Meu cadastro</button>';
  }
  var hold = null;
  function ligaInicio() {
    var b = $('sos'), f = $('fill');
    if (b) {
      var t0 = 0;
      var ini = function (e) { e.preventDefault(); pedirMovimentoSilencioso(); t0 = Date.now(); clearInterval(hold); hold = setInterval(function () { var p = Math.min(1, (Date.now() - t0) / 2000); f.style.height = (p * 100) + '%'; if (p >= 1) { fim(); disparar('botao'); } }, 40); };
      var fim = function () { clearInterval(hold); hold = null; f.style.height = '0'; };
      b.addEventListener('pointerdown', ini);
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) { b.addEventListener(ev, fim); });
      b.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    }
    if ($('libera')) $('libera').onclick = function () { pedirMovimento().then(function (r) { if (r !== 'granted') alert('O iPhone não liberou o sensor. Feche e abra o app e toque de novo em "Liberar sensor".'); }); };
    $('editar').onclick = function () { S.editando = true; render(); };
    G.cartaoNotificacao($('blocoNotif'), { token: token(), texto: 'Avisa no seu celular quando a base receber o alerta, quando a viatura estiver a caminho, quando ela chegar e quando o atendimento for encerrado.' });
    if (!pushRenovado && token()) { pushRenovado = true; G.renovarPush(token()); }
  }
  var pushRenovado = false;
  // no iPhone a permissão do sensor vale por sessão: pede de novo no primeiro toque se já foi concedida antes
  var pediuSessao = false;
  function pedirMovimentoSilencioso() {
    if (pediuSessao) return; pediuSessao = true;
    if (S.perm.movimento === 'ok' || !S.sensorOuvindo) pedirMovimento();
  }
  document.addEventListener('touchend', pedirMovimentoSilencioso, { once: true });
  document.addEventListener('click', pedirMovimentoSilencioso, { once: true });

  // ================= ACIONAR =================
  function uuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    var a = crypto.getRandomValues(new Uint8Array(16)); a[6] = (a[6] & 15) | 64; a[8] = (a[8] & 63) | 128;
    var h = Array.prototype.map.call(a, function (x) { return (x + 256).toString(16).slice(1); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }
  function disparar(origem) {
    if (S.cd) { clearInterval(S.cd); S.cd = null; $('ov').classList.remove('on'); }
    if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
    if (S.al) { iniciarRecursos(); render(); return; }
    S.al = { id: uuid(), inicio: Date.now(), origem: origem, seq: 0 };
    S.sit = { status: 'novo' };
    G.gravar(K_AL, S.al);
    Fila.add('json', 'alerta', { id: S.al.id, inicio: S.al.inicio, origem: origem });
    iniciarRecursos();
    render();
    window.scrollTo(0, 0);
  }
  function iniciarRecursos() {
    iniciarGps(); iniciarAudio(); G.manterTelaAcesa(true).then(function (ok) { S.telaAcesa = ok; atualizaAlerta(); });
    clearInterval(S.timerSit); S.timerSit = setInterval(puxarSituacao, 3000); puxarSituacao();
  }
  function pararRecursos() {
    if (S.watch != null) navigator.geolocation.clearWatch(S.watch); S.watch = null;
    clearTimeout(S.timerPos); S.gravando = false;
    try { if (S.rec && S.rec.state !== 'inactive') S.rec.stop(); } catch (e) {}
    if (S.stream) S.stream.getTracks().forEach(function (t) { t.stop(); }); S.stream = null;
    G.manterTelaAcesa(false); S.telaAcesa = false;
    clearInterval(S.timerSit);
  }

  // ---------- GPS ----------
  function iniciarGps() {
    if (!navigator.geolocation) { S.gpsErro = 'Este aparelho não tem GPS disponível.'; return; }
    if (S.watch != null) navigator.geolocation.clearWatch(S.watch);
    S.watch = navigator.geolocation.watchPosition(function (p) {
      S.gpsErro = null;
      S.gps = { lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy), t: p.timestamp || Date.now() };
      enviarPosicao();
      atualizaAlerta();
    }, function (e) {
      S.gpsErro = e.code === 1 ? 'Localização negada. Vá em Ajustes → Privacidade → Serviços de Localização e permita.' : 'Procurando sinal de GPS…';
      atualizaAlerta();
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  }
  function enviarPosicao() {
    if (!S.al || !S.gps) return;
    var espera = 1000 - (Date.now() - S.ultEnvio);
    if (espera > 0) { if (!S.timerPos) S.timerPos = setTimeout(function () { S.timerPos = null; enviarPosicao(); }, espera); return; }
    S.ultEnvio = Date.now();
    var g = S.gps;
    if (S.ultimaEnviada === g) return;
    S.ultimaEnviada = g;
    Fila.add('pos', 'alerta/' + S.al.id + '/posicao', { lat: g.lat, lng: g.lng, acc: g.acc, t: g.t });
  }

  // ---------- Microfone (trechos de ~10 s) ----------
  function escolherMime() {
    if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return '';
    var op = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
    for (var i = 0; i < op.length; i++) if (MediaRecorder.isTypeSupported(op[i])) return op[i];
    return '';
  }
  function iniciarAudio() {
    if (S.gravando && S.stream) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) { S.micErro = 'Este navegador não grava áudio.'; atualizaAlerta(); return; }
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (st) {
      if (!S.al) { st.getTracks().forEach(function (t) { t.stop(); }); return; }
      S.stream = st; S.micErro = null; S.gravando = true; S.mime = escolherMime();
      st.getAudioTracks().forEach(function (t) { t.onended = function () { S.gravando = false; S.stream = null; atualizaAlerta(); }; });
      gravarTrecho(); atualizaAlerta();
    }, function () { S.micErro = 'Microfone não liberado. Permita o microfone para o Guardiã.'; atualizaAlerta(); });
  }
  function gravarTrecho() {
    if (!S.gravando || !S.stream || !S.al) return;
    var rec;
    try { rec = S.mime ? new MediaRecorder(S.stream, { mimeType: S.mime }) : new MediaRecorder(S.stream); } catch (e) { S.micErro = 'Falha ao iniciar a gravação.'; atualizaAlerta(); return; }
    var partes = [], t0 = Date.now(), aid = S.al.id;
    rec.ondataavailable = function (e) { if (e.data && e.data.size) partes.push(e.data); };
    rec.onstop = function () {
      var tipo = (rec.mimeType || S.mime || 'audio/mp4').split(';')[0];
      if (partes.length && S.al && S.al.id === aid) {
        var blob = new Blob(partes, { type: tipo }), seq = S.al.seq++;
        G.gravar(K_AL, S.al);
        var dur = Math.round((Date.now() - t0) / 1000);
        Fila.add('bin', 'alerta/' + aid + '/audio?seq=' + seq + '&t=' + t0 + '&dur=' + dur, blob, tipo);
        S.trechos++; atualizaAlerta();
      }
      if (S.gravando) gravarTrecho();
    };
    S.rec = rec;
    rec.start();
    setTimeout(function () { if (rec.state !== 'inactive') rec.stop(); }, 10000);
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && S.al) { iniciarAudio(); if (S.watch == null) iniciarGps(); Fila.processar(); puxarSituacao(); }
  });

  // ---------- Situação vinda da base ----------
  function puxarSituacao() {
    if (!S.al) return;
    G.api('alerta/' + S.al.id + '/situacao', { token: token() }).then(function (r) {
      S.online = true; S.sit = r; atualizaAlerta();
      if (r.status === 'encerrado') { pararRecursos(); }
    }).catch(function (e) { if (!e || !e.status) { S.online = false; atualizaNet(); } });
  }

  function atualizaAlerta() {
    var bl = $('blocoAlerta'); if (!bl) return;
    var bs = $('blocoSos');
    var t153 = $('tel153');
    if (!S.al) { bl.innerHTML = ''; if (bs) bs.style.display = ''; if (t153) t153.style.display = ''; return; }
    if (bs) bs.style.display = 'none';
    if (t153) t153.style.display = 'none';
    var st = (S.sit && S.sit.status) || 'novo', vtr = S.sit && S.sit.vtr;
    var txt = {
      novo: ['📡', 'Alerta enviado. Aguardando a base confirmar…', '#d62839'],
      recebido: ['✅', 'A BASE RECEBEU SEU ALERTA', '#b2367a'],
      despachado: ['🚓', 'VIATURA A CAMINHO' + (vtr ? ' (' + esc(vtr) + ')' : ''), '#d49000'],
      no_local: ['📍', 'A VIATURA CHEGOU AO LOCAL', '#1f5fbf'],
      encerrado: ['🟢', 'ATENDIMENTO ENCERRADO', '#1e8e5a']
    }[st] || ['📡', 'Enviando…', '#d62839'];
    if (st === 'encerrado') {
      bl.innerHTML = '<div class="ativo" style="background:var(--ok)"><h2>🟢 Atendimento encerrado</h2><p>Se precisar de novo, aperte o SOS ou ligue 153.</p></div><button class="btn" id="novoInicio">Voltar ao início</button>';
      $('novoInicio').onclick = function () { S.al = null; S.sit = null; G.gravar(K_AL, null); render(); };
      return;
    }
    var g = S.gps, prec;
    if (S.gpsErro && !g) prec = '<span class="ruim-t">' + esc(S.gpsErro) + '</span>';
    else if (!g) prec = 'Procurando sua localização…';
    else prec = 'Precisão: <b class="' + G.classePrec(g.acc) + '-t" style="color:' + (g.acc <= 15 ? 'var(--ok)' : g.acc <= 30 ? 'var(--at)' : 'var(--v)') + '">±' + g.acc + ' m</b>' + (g.acc > 30 ? ' — melhorando a precisão…' : '') + '<br><small>' + g.lat.toFixed(5) + ', ' + g.lng.toFixed(5) + ' · ' + G.hora(g.t) + '</small>';
    var mic = S.micErro ? '<span class="ruim-t">' + esc(S.micErro) + '</span>' : S.gravando ? 'Gravando e enviando · ' + S.trechos + ' trecho(s) de 10 s' : 'Ligando o microfone…';
    var tela = S.telaAcesa ? 'Tela mantida acesa' : (G.telaAcesaSuportada() ? 'Não deixe a tela apagar' : 'Este aparelho não segura a tela acesa: toque nela de vez em quando');
    bl.innerHTML = '<div class="ativo"><h2>🆘 SOS ATIVO</h2><p>Fique em local seguro. Mantenha esta tela aberta.</p></div>' +
      '<div class="estado" style="border-color:' + txt[2] + '"><div class="grande" style="color:' + txt[2] + '">' + txt[0] + ' ' + txt[1] + '</div></div>' +
      '<div class="estado">' +
      '<div class="item"><i>📍</i><div>' + prec + '</div></div>' +
      '<div class="item"><i>🎙️</i><div>' + mic + '</div></div>' +
      '<div class="item"><i>🔆</i><div>' + tela + '</div></div>' +
      '<div class="item"><i>📶</i><div>' + (S.online ? 'Conectado' : '<span class="ruim-t">Sem internet — guardando tudo para reenviar</span>') + (S.fila ? ' · ' + S.fila + ' na fila' : '') + '</div></div>' +
      '</div>' +
      '<a class="btn verm" href="tel:153">📞 Ligar 153 agora</a>' +
      '<button class="btn sec peq" id="cancelar" style="margin-top:14px">Foi engano — cancelar alerta</button>';
    $('cancelar').onclick = function () {
      if (!confirm('Cancelar o alerta? A Guarda será avisada que foi engano.')) return;
      var aid = S.al.id;
      G.api('alerta/' + aid + '/cancelar', { token: token(), corpo: {} }).catch(function () {
        Fila.add('json', 'alerta/' + aid + '/cancelar', {});
      });
      pararRecursos(); S.al = null; S.sit = null; G.gravar(K_AL, null); render();
    };
  }

  // ================= SACUDIR (lógica da v3) =================
  var LIM = 3;
  function feed(f) {
    var n = Date.now(); S.f = f; if (f > S.pk) S.pk = f;
    if (f > LIM) {
      var k = S.shk; if (!k.length || n - k[k.length - 1] > 250) k.push(n);
      S.shk = k.filter(function (t) { return n - t < 3000; });
      if (S.shk.length >= 3) { S.shk = []; contagem(); }
    }
  }
  function onMotion(e) {
    S.leituras++;
    var l = e.acceleration, g = e.accelerationIncludingGravity, f = 0;
    if (l && (l.x != null || l.y != null || l.z != null)) f = Math.sqrt((l.x || 0) * (l.x || 0) + (l.y || 0) * (l.y || 0) + (l.z || 0) * (l.z || 0));
    else if (g) f = Math.abs(Math.sqrt((g.x || 0) * (g.x || 0) + (g.y || 0) * (g.y || 0) + (g.z || 0) * (g.z || 0)) - 9.8);
    feed(f);
  }
  function ouvirSensor() { if (S.sensorOuvindo) return; S.sensorOuvindo = true; window.addEventListener('devicemotion', onMotion); }
  function contagem() {
    if (S.cd || S.al || !S.vit || S.tela !== 'inicio' || Date.now() < (S.ignorarAte || 0)) return;
    var n = 5;
    function tela() { $('md').innerHTML = '<h2>🆘 Enviando SOS em…</h2><div class="big">' + n + '</div><p>Foi um engano? Cancele agora.</p><button class="btn" id="cdCancelar">CANCELAR</button><button class="btn verm" id="cdJa">Enviar agora</button>'; $('cdCancelar').onclick = cancelarCd; $('cdJa').onclick = function () { disparar('sacudir'); }; }
    tela(); $('ov').classList.add('on'); if (navigator.vibrate) navigator.vibrate([300, 100, 300]);
    S.cd = setInterval(function () { n--; if (n <= 0) disparar('sacudir'); else tela(); }, 1000);
  }
  function cancelarCd() { clearInterval(S.cd); S.cd = null; S.shk = []; S.ignorarAte = Date.now() + 4000; $('ov').classList.remove('on'); }
  setInterval(function () {
    var d = $('diag'); if (!d) return;
    d.textContent = 'Leituras do sensor: ' + S.leituras + ' · força agora ' + S.f.toFixed(1) + ' · maior ' + S.pk.toFixed(1) + ' · dispara acima de ' + LIM;
    var b = $('barra'); if (b) b.style.width = Math.min(100, S.f / (LIM * 2) * 100) + '%';
    var v = $('veredito'), lb = $('libera');
    if (v && S.leituras > 0) { v.innerHTML = '✅ Sensor funcionando. Sacuda forte 3 vezes seguidas para acionar.'; if (lb) lb.style.display = 'none'; }
    else if (v && Date.now() - S.t0 > 3000) v.innerHTML = G.ehIphone ? '⚠️ Sensor ainda não liberado. Toque em "Liberar sensor (iPhone)".' : '⚠️ Sem dados do sensor neste aparelho/navegador.';
  }, 300);

  // ================= INÍCIO =================
  if (!(window.DeviceMotionEvent && typeof DeviceMotionEvent.requestPermission === 'function')) ouvirSensor();
  render();
  if (S.al) iniciarRecursos(); // retoma um alerta que ficou aberto
  Fila.processar();
})();
