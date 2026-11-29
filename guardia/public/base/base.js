// Guardiã v4 — BASE (central da Guarda Municipal)
(function () {
  'use strict';
  var $ = G.$, esc = G.esc, K = 'gv4_base';
  var S = { sessao: G.ler(K), alertas: [], viaturas: [], vistos: {}, sel: null, painel: null, mapaGeral: null, timer: null, erroNet: false, ultima: 0 };
  if (S.sessao && S.sessao.exp < Date.now()) S.sessao = null;

  function login() {
    $('dir').innerHTML = '';
    $('main').innerHTML = '<div style="max-width:360px;margin:30px auto"><h2>Entrar na Base</h2><p class="aviso">Acesso restrito à Guarda Municipal.</p>' +
      '<label class="campo" for="pin">PIN da base</label><input class="ent" id="pin" type="password" inputmode="numeric" autocomplete="off">' +
      '<p class="erro" id="err"></p><button class="btn" id="ent">Entrar</button></div>';
    var ir = function () {
      G.ativarAlarme();
      G.api('acesso', { corpo: { papel: 'base', pin: $('pin').value } }).then(function (r) {
        S.sessao = r; G.gravar(K, r); iniciar();
      }).catch(function (e) { $('err').textContent = (e && e.erro) || 'Sem internet.'; });
    };
    $('ent').onclick = ir;
    $('pin').onkeydown = function (e) { if (e.key === 'Enter') ir(); };
  }

  function cabecalho() {
    $('dir').innerHTML = '<span id="net" class="status-net"></span><br>' +
      '<button id="alarme">' + (G.alarmeAtivo ? '🔔 Alarme ativo' : '🔕 Ativar alarme') + '</button><button id="sair">Sair</button>';
    $('alarme').onclick = function () { if (G.ativarAlarme()) this.textContent = '🔔 Alarme ativo'; };
    $('sair').onclick = function () { if (confirm('Sair da base?')) { G.gravar(K, null); location.reload(); } };
  }

  function iniciar() {
    cabecalho();
    $('main').innerHTML = (!G.alarmeAtivo ? '<div class="card" id="avisoAlarme" style="background:#fff6dd"><h3>🔔 Ative o alarme sonoro</h3><p>O navegador só deixa tocar som depois de um toque. Toque no botão abaixo e deixe esta tela aberta, com o volume alto.</p><button class="btn lar" id="ativa2">Ativar alarme</button></div>' : '') +
      '<div class="grade"><section><h2>Alertas ativos <span id="qtd"></span></h2><div id="lista"></div><h2 style="margin-top:16px">Viaturas</h2><div id="vtrs" class="card" style="font-size:13px"></div></section>' +
      '<section id="detalhe"></section></div>';
    if ($('ativa2')) $('ativa2').onclick = function () { G.ativarAlarme(); $('avisoAlarme').remove(); cabecalho(); };
    mostrarGeral();
    puxar();
    clearInterval(S.timer);
    S.timer = setInterval(puxar, window.INTERVALO_ATUALIZACAO || 2000);
  }

  function mostrarGeral() {
    if (S.painel) { S.painel.fechar(); S.painel = null; }
    S.sel = null;
    $('detalhe').innerHTML = '<h2>Mapa geral</h2><div class="mapa" id="mg"></div><p class="aviso">Vermelho: vítimas com alerta ativo. Azul: viaturas com o app aberto. Toque num alerta da lista para abrir.</p>';
    S.mapaGeral = new G.Mapa($('mg'));
    S.enquadrou = false;
    desenharGeral();
  }
  function desenharGeral() {
    if (!S.mapaGeral) return;
    S.mapaGeral.marcadoresAlertas(S.alertas);
    S.mapaGeral.viaturasNoMapa(S.viaturas);
    if (!S.enquadrou && (S.alertas.length || S.viaturas.length)) {
      S.enquadrou = true;
      S.mapaGeral.enquadrar(S.alertas.map(function (a) { return a.ultima; }).concat(S.viaturas));
    }
  }

  function abrir(aid) {
    if (S.mapaGeral) { S.mapaGeral.destruir(); S.mapaGeral = null; }
    if (S.painel) S.painel.fechar();
    S.sel = aid;
    S.vistos[aid] = 2; // reconhecido: para o alarme
    pararSeNinguemNovo();
    var d = $('detalhe');
    d.innerHTML = '<button class="btn peq sec" id="voltarGeral" style="margin:0 0 10px">← Mapa geral</button><div id="pa"></div>';
    $('voltarGeral').onclick = mostrarGeral;
    S.painel = new G.PainelAlerta($('pa'), aid, { papel: 'base', token: S.sessao.token, onFechar: mostrarGeral, onMudou: puxar });
    desenharLista();
    if (window.innerWidth < 900) d.scrollIntoView({ behavior: 'smooth' });
  }

  function pararSeNinguemNovo() {
    var algum = S.alertas.some(function (a) { return S.vistos[a.id] === 1; });
    if (!algum) G.pararAlarme();
  }

  function puxar() {
    if (S.ocupado) return;
    S.ocupado = true;
    G.api('painel', { token: S.sessao.token }).then(function (d) {
      S.ocupado = false; S.erroNet = false; S.ultima = Date.now();
      S.alertas = d.alertas; S.viaturas = d.viaturas;
      var novo = false;
      d.alertas.forEach(function (a) { if (!S.vistos[a.id]) { S.vistos[a.id] = a.status === 'novo' ? 1 : 2; if (a.status === 'novo') novo = true; } });
      if (novo) { G.tocarAlarme(); if (document.hidden && window.Notification && Notification.permission === 'granted') new Notification('🆘 Novo alerta Guardiã'); }
      pararSeNinguemNovo();
      desenharLista(); desenharGeral();
      $('net').innerHTML = '<span class="ok-t" style="color:#b9f5d0">● ao vivo</span> ' + G.hora(Date.now());
    }).catch(function (e) {
      S.ocupado = false;
      if (e && e.status === 401) { G.gravar(K, null); S.sessao = null; clearInterval(S.timer); login(); return; }
      $('net').innerHTML = '<span style="color:#ffd0d0">● sem conexão</span>';
    });
  }

  function desenharLista() {
    var l = $('lista'); if (!l) return;
    $('qtd').textContent = '(' + S.alertas.length + ')';
    if (!S.alertas.length) l.innerHTML = '<div class="vazio">Nenhum alerta ativo.<br>Quando uma vítima apertar o SOS, ele aparece aqui com alarme.</div>';
    else l.innerHTML = S.alertas.map(function (a) {
      var v = a.vitima || {}, u = a.ultima;
      var pisca = S.vistos[a.id] === 1 ? ' pisca' : '';
      return '<div class="lista-al ' + a.status + (S.sel === a.id ? ' sel' : '') + pisca + '" data-id="' + a.id + '">' +
        '<h4>🆘 ' + esc(v.nome || 'Vítima') + ' <span class="chip ' + a.status + '">' + G.NOMES_STATUS[a.status] + (a.vtr && a.status !== 'novo' && a.status !== 'recebido' ? ' · ' + esc(a.vtr) : '') + '</span></h4>' +
        '<p>' + esc(v.bairro || 'bairro não informado') + ' · acionado ' + G.hora(a.criado) + ' (' + G.haQuanto(a.criado) + ')</p>' +
        '<p>' + (u ? '📍 ±' + Math.round(u.acc || 0) + ' m · posição ' + G.haQuanto(u.r || u.t) : '📍 aguardando GPS…') + '</p></div>';
    }).join('');
    [].forEach.call(l.querySelectorAll('.lista-al'), function (n) { n.onclick = function () { G.ativarAlarme(); abrir(n.getAttribute('data-id')); }; });
    var vv = $('vtrs');
    if (vv) vv.innerHTML = S.viaturas.length ? S.viaturas.map(function (v) {
      var on = Date.now() - v.t < 60000;
      return '<div>🚓 <b>' + esc(v.nome) + '</b> · ' + (on ? '<span class="ok-t">online</span>' : '<span style="color:#888">última posição ' + G.haQuanto(v.t) + '</span>') + '</div>';
    }).join('') : 'Nenhuma viatura com o app aberto.';
  }

  if (S.sessao) iniciar(); else login();
})();
