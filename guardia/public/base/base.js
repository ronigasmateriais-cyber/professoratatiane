// Guardiã v5 — BASE (central da Guarda Municipal)
(function () {
  'use strict';
  var $ = G.$, esc = G.esc, K = 'gv5_base';
  var S = { sessao: G.ler(K), alertas: [], viaturas: [], equipe: [], vistos: {}, sel: null, painel: null, mapaGeral: null, timer: null, erroNet: false, ultima: 0, servico: null, abrirDepois: G.alertaDaUrl(), pendentes: 0, abrirCadastros: /[?&]cadastros=1/.test(location.search) };
  if (S.sessao && (S.sessao.exp < Date.now() || !S.sessao.matricula)) S.sessao = null;

  function login() {
    $('dir').innerHTML = ''; $('servico').innerHTML = '';
    if (S.vigia) { S.vigia.parar(); S.vigia = null; }
    G.Login($('main'), { papel: 'base', aoEntrar: function (r) { S.sessao = r; G.gravar(K, r); iniciar(); } });
  }

  function cabecalho() {
    $('dir').innerHTML = '<span id="net" class="status-net"></span><br>' +
      '<button id="alarme">' + (G.alarmeAtivo ? '🔔 Alarme ativo' : '🔕 Ativar alarme') + '</button><button id="senha">🔑 Senha</button><button id="sair">Sair</button>';
    $('senha').onclick = function () {
      var j = G.janela('<div id="jsenha"></div>');
      G.TrocarSenha(j.el.firstChild, { sessao: S.sessao, aoCancelar: j.fechar, aoTrocar: function (r) { S.sessao = r; G.gravar(K, r); j.fechar(); alert('Senha trocada.'); } });
    };
    $('alarme').onclick = function () { if (G.ativarAlarme()) this.textContent = '🔔 Alarme ativo'; };
    $('sair').onclick = function () {
      if (!confirm('Sair da base? Este aparelho para de receber notificações.')) return;
      var fim = function () { G.gravar(K, null); location.href = '/base/'; };
      G.salvarAparelho(S.sessao.token, { emServico: false, sub: null }).then(fim, fim);
    };
  }

 function emServico() { return !S.servico || S.servico.emServico; }

  function iniciar() {
    if (S.sessao.trocarSenha) { G.TrocarSenha($('main'), { sessao: S.sessao, primeira: true, aoTrocar: function (r) { S.sessao = r; G.gravar(K, r); iniciar(); } }); return; }
    cabecalho();
    $('sub').textContent = S.sessao.nome + ' · matrícula ' + S.sessao.matricula;
    if (!S.vigia) S.vigia = new G.Vigia({ comSom: emServico });
    S.servico = new G.Servico($('servico'), { perfil: 'base', token: S.sessao.token, nome: S.sessao.nome, aoMudar: function (on) { if (!on) G.pararAlarme(); avisoFolga(); puxar(); } });
    G.renovarPush(S.sessao.token);
    $('main').innerHTML = '<div id="notif"></div><div id="folga"></div>' + (!G.alarmeAtivo ? '<div class="card" id="avisoAlarme" style="background:#fff6dd"><h3>🔔 Ative o alarme sonoro</h3><p>O navegador só deixa tocar som depois de um toque. Toque no botão abaixo e deixe esta tela aberta, com o volume alto.</p><button class="btn lar" id="ativa2">Ativar alarme</button></div>' : '') +
      '<div class="grade"><section><div id="cadastros"></div><h2>Alertas ativos <span id="qtd"></span></h2><div id="lista"></div>' +
      '<h2 style="margin-top:16px">Em serviço agora</h2><div id="equipe" class="card equipe" style="font-size:13px"></div>' +
      '<h2 style="margin-top:16px">Viaturas</h2><div id="vtrs" class="card equipe" style="font-size:13px"></div>' +
      '<h2 style="margin-top:16px">Estado do sistema</h2><div id="estadoSis" class="card equipe" style="font-size:13px">Conferindo…</div></section>' +
      '<section id="detalhe"></section></div>';
    if ($('ativa2')) $('ativa2').onclick = function () { G.ativarAlarme(); $('avisoAlarme').remove(); cabecalho(); };
    G.cartaoNotificacao($('notif'), { token: S.sessao.token, texto: 'Novo SOS e mudanças importantes chegam mesmo com o app fechado e a tela apagada — só enquanto estiver EM SERVIÇO.' });
    avisoFolga();
    G.estadoSistema($('estadoSis'));
    if (S.abrirCadastros) { S.abrirCadastros = false; if (history.replaceState) history.replaceState(null, '', '/base/'); abrirCadastros(); } else mostrarGeral();
    puxar();
    clearInterval(S.timer);
    S.timer = setInterval(puxar, window.INTERVALO_ATUALIZACAO || 2000);
  }

  function avisoFolga() {
    var f = $('folga'); if (!f) return;
    f.innerHTML = emServico() ? '' : '<div class="card" style="background:#eeeaf2"><h3>⚪ Você está DE FOLGA</h3><p>Este aparelho não recebe notificações nem toca alarme. Os alertas continuam aparecendo na lista. Toque no botão cinza lá em cima para entrar em serviço.</p></div>';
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

  function abrirCadastros() {
    if (S.mapaGeral) { S.mapaGeral.destruir(); S.mapaGeral = null; }
    if (S.painel) { S.painel.fechar(); S.painel = null; }
    S.sel = 'cadastros';
    $('detalhe').innerHTML = '<button class="btn peq sec" id="voltarGeral" style="margin:0 0 10px">← Mapa geral</button><h2>Cadastros de vítimas</h2><p class="aviso">Confira os dados e as fotos. Só depois da aprovação o SOS dela vira ocorrência normal. Antes disso, um SOS dela aparece aqui como “NÃO APROVADO”.</p><div id="pv"></div>';
    $('voltarGeral').onclick = mostrarGeral;
    new G.PainelVitimas($('pv'), { token: S.sessao.token, aoMudar: puxar });
    desenharLista();
    if (window.innerWidth < 900) $('detalhe').scrollIntoView({ behavior: 'smooth' });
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
      if (S.vigia) S.vigia.ok();
      S.pendentes = d.pendentes || 0;
      S.alertas = d.alertas; S.viaturas = d.viaturas; S.equipe = d.equipe || [];
      var novo = false;
      var teste = false;
      d.alertas.forEach(function (a) {
        if (S.vistos[a.id]) return;
        if (a.teste) { S.vistos[a.id] = 2; if (a.status === 'novo') teste = true; return; } // teste: só um aviso curto, sem alarme contínuo
        S.vistos[a.id] = a.status === 'novo' ? 1 : 2; if (a.status === 'novo') novo = true;
      });
      if (novo && emServico()) G.tocarAlarme();
      else if (teste && emServico() && G.alarmeAtivo) G.ativarAlarme();
      pararSeNinguemNovo();
      desenharLista(); desenharGeral();
      if (S.abrirDepois) { var x = S.abrirDepois; S.abrirDepois = null; abrir(x); }
      $('net').innerHTML = '<span class="ok-t" style="color:#b9f5d0">● ao vivo</span> ' + G.hora(Date.now());
    }).catch(function (e) {
      S.ocupado = false;
      if (e && e.status === 401) { G.gravar(K, null); S.sessao = null; clearInterval(S.timer); G.pararAlarme(); login(); $('lgErro').textContent = 'Sua sessão terminou (senha trocada, acesso desativado ou prazo vencido). Entre de novo.'; return; }
      $('net').innerHTML = '<span style="color:#ffd0d0">● sem conexão</span>';
    });
  }

  function desenharLista() {
    var l = $('lista'); if (!l) return;
    $('qtd').textContent = '(' + S.alertas.length + ')';
    var cd = $('cadastros');
    if (cd) {
      cd.innerHTML = '<button class="btn ' + (S.pendentes ? 'lar' : 'sec') + ' peq" id="btnCad" style="margin:0 0 14px">📝 Cadastros de vítimas' + (S.pendentes ? ' — ' + S.pendentes + ' aguardando aprovação' : ' (nenhum aguardando)') + '</button>';
      $('btnCad').onclick = abrirCadastros;
    }
    if (!S.alertas.length) l.innerHTML = '<div class="vazio">Nenhum alerta ativo.<br>Quando uma vítima apertar o SOS, ele aparece aqui com alarme.</div>';
    else l.innerHTML = S.alertas.map(function (a) {
      var v = a.vitima || {}, u = a.ultima;
      var pisca = S.vistos[a.id] === 1 ? ' pisca' : '';
      var tipo = a.teste ? ' teste' : a.naoAprovado ? ' naoaprov' : '';
      return '<div class="lista-al ' + a.status + tipo + (S.sel === a.id ? ' sel' : '') + pisca + '" data-id="' + a.id + '">' +
        (a.teste ? '<div class="tag-tipo teste">🧪 TESTE — não enviar viatura</div>' : a.naoAprovado ? '<div class="tag-tipo naoaprov">⚠️ SOS de cadastro NÃO APROVADO</div>' : '') +
        '<h4>' + (a.teste ? '🧪 ' : a.naoAprovado ? '⚠️ ' : '🆘 ') + esc(v.nome || 'Vítima') + ' <span class="chip ' + a.status + '">' + G.NOMES_STATUS[a.status] + (a.vtr && a.status !== 'novo' && a.status !== 'recebido' ? ' · ' + esc(a.vtr) : '') + '</span></h4>' +
        '<p>' + esc(v.bairro || 'bairro não informado') + ' · acionado ' + G.hora(a.criado) + ' (' + G.haQuanto(a.criado) + ')</p>' +
        '<p>' + (u ? '📍 ±' + Math.round(u.acc || 0) + ' m · posição ' + G.haQuanto(u.r || u.t) : '📍 aguardando GPS…') + '</p></div>';
    }).join('');
    [].forEach.call(l.querySelectorAll('.lista-al'), function (n) { n.onclick = function () { G.ativarAlarme(); abrir(n.getAttribute('data-id')); }; });
    var vv = $('vtrs');
    if (vv) vv.innerHTML = S.viaturas.length ? S.viaturas.map(function (v) {
      if (v.emServico === false) return '<div style="color:#777">⚪ <b>' + esc(v.nome) + '</b> · de folga (não pode receber ocorrência)</div>';
      var on = Date.now() - v.t < 60000;
      return '<div>🟢 <b>' + esc(v.nome) + '</b>' + (v.guarda ? ' · ' + esc(v.guarda) : '') + ' · em serviço · ' + (v.lat == null ? '<span style="color:#888">sem posição ainda</span>' : on ? '<span class="ok-t">GPS ao vivo</span>' : '<span style="color:#888">última posição ' + G.haQuanto(v.t) + '</span>') + '</div>';
    }).join('') : 'Nenhuma viatura entrou no app ainda.';
    var eq = $('equipe');
    if (eq) eq.innerHTML = S.equipe.length ? S.equipe.map(function (a) {
      return '<div>' + (a.perfil === 'base' ? '🖥️ Base' : '🚓 ' + esc(a.vtr)) + (a.nome ? ' · <b>' + esc(a.nome) + '</b>' : '') + (a.matricula ? ' <span style="color:#888">(' + esc(a.matricula) + ')</span>' : '') +
        ' · ' + (a.temPush ? '<span class="ok-t">🔔 notificações ativas</span>' : '<span class="ruim-t">🔕 sem notificações</span>') + '</div>';
    }).join('') : 'Ninguém em serviço no momento.';
  }

  G.aoMensagemSw(function (m) {
    if (!S.sessao) return;
    if (m.tipo === 'abrir-cadastros') { if ($('lista')) abrirCadastros(); else S.abrirCadastros = true; }
    if (m.tipo === 'abrir-alerta' && m.id) { if ($('lista')) abrir(m.id); else S.abrirDepois = m.id; }
    else if (m.tipo === 'push') puxar();
  });

  if (S.sessao) iniciar(); else login();
})();
