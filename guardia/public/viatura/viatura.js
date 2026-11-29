// Guardiã v4 — VIATURA
(function () {
  'use strict';
  var $ = G.$, esc = G.esc, K = 'gv4_viatura';
  var S = { sessao: G.ler(K), eu: null, watch: null, ultEnvio: 0, alertas: [], aberto: null, painel: null, mapa: null, timer: null, conhecidos: {}, servico: null, abrirDepois: G.alertaDaUrl() };
  if (S.sessao && S.sessao.exp < Date.now()) S.sessao = null;

  function login() {
    $('dir').innerHTML = ''; $('servico').innerHTML = '';
    var ult = G.ler('gv4_vtr_nome') || 'VTR 01';
    $('main').innerHTML = '<div style="max-width:360px;margin:20px auto"><h2>Entrar na viatura</h2>' +
      '<label class="campo" for="vtr">Identificação da viatura</label><input class="ent" id="vtr" value="' + esc(ult) + '" placeholder="VTR 01">' +
      '<label class="campo" for="nomeG">Nome do guarda <small>(opcional — aparece para a base)</small></label><input class="ent" id="nomeG" autocomplete="name" value="' + esc(G.ler('gv4_guarda_nome') || '') + '">' +
      '<label class="campo" for="pin">PIN das viaturas</label><input class="ent" id="pin" type="password" inputmode="numeric" autocomplete="off">' +
      '<p class="erro" id="err"></p><button class="btn" id="ent">Entrar</button></div>';
    var ir = function () {
      G.ativarAlarme();
      var nome = $('vtr').value.trim();
      G.gravar('gv4_vtr_nome', nome);
      G.gravar('gv4_guarda_nome', $('nomeG').value.trim().slice(0, 60));
      G.gravar('gv4_servico_viatura', null);
      G.api('acesso', { corpo: { papel: 'viatura', pin: $('pin').value, vtr: nome } }).then(function (r) {
        S.sessao = r; G.gravar(K, r); iniciar();
      }).catch(function (e) { $('err').textContent = (e && e.erro) || 'Sem internet.'; });
    };
    $('ent').onclick = ir;
    $('pin').onkeydown = function (e) { if (e.key === 'Enter') ir(); };
  }

  function cabecalho() {
    $('sub').textContent = S.sessao.vtr + ' · Guarda Municipal de Serrana';
    $('dir').innerHTML = '<span id="net" class="status-net"></span><br><button id="alarme">' + (G.alarmeAtivo ? '🔔 Alarme ativo' : '🔕 Ativar alarme') + '</button><button id="sair">Sair</button>';
    $('alarme').onclick = function () { if (G.ativarAlarme()) this.textContent = '🔔 Alarme ativo'; };
    $('sair').onclick = function () {
      if (!confirm('Sair desta viatura? Este aparelho fica de folga e para de receber notificações.')) return;
      var fim = function () { G.gravar(K, null); location.reload(); };
      G.salvarAparelho(S.sessao.token, { emServico: false, sub: null }).then(fim, fim);
    };
  }

  function emServico() { return !S.servico || S.servico.emServico; }

  function iniciar() {
    cabecalho();
    S.servico = new G.Servico($('servico'), { perfil: 'viatura', token: S.sessao.token, aoMudar: mudouServico });
    G.renovarPush(S.sessao.token);
    if (emServico()) { iniciarGps(); G.manterTelaAcesa(true); }
    telaEspera();
    puxar();
    clearInterval(S.timer);
    S.timer = setInterval(puxar, window.INTERVALO_ATUALIZACAO || 2000);
  }

  function pararGps() {
    if (S.watch != null && navigator.geolocation) navigator.geolocation.clearWatch(S.watch);
    S.watch = null;
  }
  function mudouServico(on) {
    if (on) { iniciarGps(); G.manterTelaAcesa(true); }
    else { pararGps(); G.manterTelaAcesa(false); G.pararAlarme(); }
    if (!S.aberto) telaEspera();
  }

  function iniciarGps() {
    if (!navigator.geolocation) return;
    if (S.watch != null) navigator.geolocation.clearWatch(S.watch);
    S.watch = navigator.geolocation.watchPosition(function (p) {
      S.eu = { nome: S.sessao.vtr, lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy), t: Date.now() };
      if (!emServico()) return;
      if (Date.now() - S.ultEnvio > 4000) {
        S.ultEnvio = Date.now();
        G.api('viatura/posicao', { token: S.sessao.token, corpo: { lat: S.eu.lat, lng: S.eu.lng, acc: S.eu.acc } }).catch(function () {});
      }
      var e = $('minhaPos'); if (e) e.innerHTML = 'Sua posição: ±' + S.eu.acc + ' m · enviada à base';
      if (S.mapa) { S.mapa.viaturasNoMapa([S.eu], S.sessao.vtr); if (!S.centrou) { S.centrou = true; S.mapa.centrar(S.eu, 15); } }
      if (S.painel) S.painel.mapa.viaturasNoMapa(mesclar(S.painel.viaturas), S.sessao.vtr);
    }, function () {
      var e = $('minhaPos'); if (e) e.innerHTML = '<span class="ruim-t">GPS da viatura indisponível — permita a localização.</span>';
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  }
  function mesclar(lista) {
    lista = (lista || []).filter(function (v) { return v.nome !== S.sessao.vtr; });
    if (S.eu) lista.push(S.eu);
    return lista;
  }

  function telaEspera() {
    if (S.painel) { S.painel.fechar(); S.painel = null; }
    S.aberto = null; S.centrou = false;
    $('main').innerHTML = (!G.alarmeAtivo && emServico() ? '<div class="card" id="avisoAlarme" style="background:#fff6dd"><h3>🔔 Ative o alarme</h3><p>Toque para o celular poder tocar o alarme quando a base enviar uma ocorrência. Deixe o app aberto e o volume alto.</p><button class="btn lar" id="ativa2">Ativar alarme</button></div>' : '') +
      '<div id="notif"></div>' +
      (emServico()
        ? '<div class="card" style="text-align:center"><h3>✅ Aguardando ocorrências</h3><p>Quando a base enviar um alerta para <b>' + esc(S.sessao.vtr) + '</b>, ele abre aqui com alarme — e chega notificação mesmo com o app fechado.</p><p id="minhaPos" class="aviso">Obtendo sua posição…</p></div>'
        : '<div class="card" style="text-align:center;background:#eeeaf2"><h3>⚪ De folga</h3><p><b>' + esc(S.sessao.vtr) + '</b> não aparece para a base, não envia a posição e não recebe notificações.</p><p class="aviso">Toque no botão cinza lá em cima para entrar em serviço.</p></div>') +
      '<div class="mapa" id="mv"></div>';
    G.cartaoNotificacao($('notif'), { token: S.sessao.token, texto: 'Quando a base enviar uma ocorrência para ' + S.sessao.vtr + ', o celular avisa mesmo com o app fechado e a tela apagada — só enquanto estiver EM SERVIÇO.' });
    if ($('ativa2')) $('ativa2').onclick = function () { G.ativarAlarme(); $('avisoAlarme').remove(); cabecalho(); };
    S.mapa = new G.Mapa($('mv'));
    if (S.eu) { S.mapa.viaturasNoMapa([S.eu], S.sessao.vtr); S.mapa.centrar(S.eu, 15); S.centrou = true; }
  }

  function abrir(aid) {
    if (S.mapa) { S.mapa.destruir(); S.mapa = null; }
    if (S.painel) S.painel.fechar();
    S.aberto = aid;
    $('main').innerHTML = '<div id="faixa" class="card pisca" style="text-align:center;border:2px solid var(--v)"><h3 style="color:var(--v)">🚨 OCORRÊNCIA MARIA DA PENHA</h3><button class="btn verm peq" id="ciente">Ciente — parar alarme</button></div><div id="pa"></div>';
    $('ciente').onclick = function () { G.pararAlarme(); $('faixa').remove(); };
    S.painel = new G.PainelAlerta($('pa'), aid, {
      papel: 'viatura', token: S.sessao.token, vtr: S.sessao.vtr,
      minhaPosicao: function () { return S.eu; },
      onFechar: telaEspera, onMudou: puxar
    });
    var desenhar = S.painel.desenhar;
    S.painel.desenhar = function (d) { d.viaturas = mesclar(d.viaturas); desenhar.call(this, d); };
  }

  function puxar() {
    if (S.ocupado) return;
    S.ocupado = true;
    G.api('viatura/painel', { token: S.sessao.token }).then(function (d) {
      S.ocupado = false;
      S.alertas = d.alertas;
      $('net').innerHTML = '<span style="color:#b9f5d0">● ao vivo</span> ' + G.hora(Date.now());
      var novos = d.alertas.filter(function (a) { return !S.conhecidos[a.id + a.vtr]; });
      d.alertas.forEach(function (a) { S.conhecidos[a.id + a.vtr] = 1; });
      if (novos.length) { G.tocarAlarme(); abrir(novos[0].id); return; }
      if (S.aberto && !d.alertas.some(function (a) { return a.id === S.aberto; })) {
        // encerrado ou passado para outra viatura: o painel mostra o estado final; volta à espera depois
        if (!S.saindo) { S.saindo = true; setTimeout(function () { S.saindo = false; G.pararAlarme(); if (S.aberto && !S.alertas.some(function (a) { return a.id === S.aberto; })) telaEspera(); }, 6000); }
      }
      if (S.abrirDepois) { var x = S.abrirDepois; S.abrirDepois = null; if (x !== S.aberto && d.alertas.some(function (a) { return a.id === x; })) { abrir(x); return; } }
      if (!S.aberto && d.alertas.length) abrir(d.alertas[0].id);
    }).catch(function (e) {
      S.ocupado = false;
      if (e && e.status === 401) { G.gravar(K, null); S.sessao = null; clearInterval(S.timer); login(); return; }
      $('net').innerHTML = '<span style="color:#ffd0d0">● sem conexão</span>';
    });
  }

  G.aoMensagemSw(function (m) {
    if (!S.sessao) return;
    if (m.tipo === 'abrir-alerta' && m.id) S.abrirDepois = m.id;
    if (S.timer) puxar();
  });

  if (S.sessao) iniciar(); else login();
})();
