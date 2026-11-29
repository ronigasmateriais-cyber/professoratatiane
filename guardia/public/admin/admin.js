// Guardiã v5 — painel do ADMINISTRADOR
(function () {
  'use strict';
  var $ = G.$, esc = G.esc, K = 'gv5_admin';
  var S = { sessao: G.ler(K), aba: 'guardas' };
  if (S.sessao && S.sessao.exp < Date.now()) S.sessao = null;
  function tok() { return S.sessao.token; }
  function sair() { G.gravar(K, null); S.sessao = null; login(); }
  function falha(e) {
    if (e && e.status === 401) { sair(); $('lgErro').textContent = 'Sessão encerrada. Entre de novo.'; return true; }
    return false;
  }

  function login() {
    $('dir').innerHTML = '';
    $('main').innerHTML = '<div style="max-width:380px;margin:30px auto"><h2>Entrar como administrador</h2>' +
      '<p class="aviso">Só o administrador do sistema (quem cadastra os guardas) tem esta senha.</p>' +
      '<label class="campo" for="aSenha">Senha do administrador</label><input class="ent" id="aSenha" type="password" autocomplete="current-password">' +
      '<p class="erro" id="lgErro"></p><button class="btn" id="aEntrar">Entrar</button></div>';
    var ir = function () {
      var b = $('aEntrar'); b.disabled = true; $('lgErro').textContent = '';
      G.api('admin/entrar', { corpo: { senha: $('aSenha').value } }).then(function (r) { S.sessao = r; G.gravar(K, r); iniciar(); })
        .catch(function (e) { b.disabled = false; $('lgErro').textContent = (e && e.erro) || 'Sem internet.'; });
    };
    $('aEntrar').onclick = ir;
    $('aSenha').onkeydown = function (e) { if (e.key === 'Enter') ir(); };
  }

  function iniciar() {
    $('dir').innerHTML = '<button id="sair">Sair</button>';
    $('sair').onclick = sair;
    var abas = [['guardas', '👮 Guardas'], ['vitimas', '📝 Cadastros de vítimas'], ['ocorrencias', '📋 Histórico de ocorrências'], ['auditoria', '🔎 Auditoria'], ['sistema', '🩺 Sistema']];
    $('main').innerHTML = '<div class="abas tab-adm">' + abas.map(function (a) { return '<button class="aba" data-aba="' + a[0] + '">' + a[1] + '</button>'; }).join('') + '</div><div id="conteudo"></div>';
    [].forEach.call(document.querySelectorAll('[data-aba]'), function (b) { b.onclick = function () { abrir(b.getAttribute('data-aba')); }; });
    abrir(S.aba);
  }
  function abrir(aba) {
    S.aba = aba;
    [].forEach.call(document.querySelectorAll('[data-aba]'), function (b) { b.classList.toggle('sel', b.getAttribute('data-aba') === aba); });
    var c = $('conteudo');
    c.innerHTML = '<p class="aviso">Carregando…</p>';
    ({ guardas: guardas, vitimas: vitimas, ocorrencias: ocorrencias, auditoria: auditoria, sistema: sistema })[aba](c);
  }

  // ---------- Guardas ----------
  function guardas(c) {
    c.innerHTML = '<div class="grade"><section><div class="card"><h3>➕ Cadastrar guarda</h3>' +
      '<label class="campo" for="gNome">Nome completo</label><input class="ent" id="gNome">' +
      '<label class="campo" for="gMat">Matrícula <small>(letras e números)</small></label><input class="ent" id="gMat" autocapitalize="characters">' +
      '<label class="campo" for="gPerfil">Perfil</label><select class="ent" id="gPerfil"><option value="base">🖥️ Base (central)</option><option value="viatura">🚓 Viatura</option></select>' +
      '<p class="erro" id="gErro"></p><button class="btn" id="gCriar">Cadastrar e gerar senha inicial</button>' +
      '<p class="aviso">A senha inicial (6 números) aparece <b>uma única vez</b>. Entregue ao guarda pessoalmente. No primeiro acesso ele cria a senha dele.</p></div><div id="gSenha"></div></section>' +
      '<section><h2>Guardas cadastrados</h2><div id="gLista" class="rolagem"></div></section></div>';
    $('gCriar').onclick = function () {
      var b = this; b.disabled = true; $('gErro').textContent = '';
      G.api('admin/guardas', { token: tok(), corpo: { nome: $('gNome').value, matricula: $('gMat').value, perfil: $('gPerfil').value } }).then(function (r) {
        b.disabled = false; $('gNome').value = ''; $('gMat').value = '';
        mostrarSenha(r.guarda, r.senhaInicial, 'Guarda cadastrado');
        listar();
      }).catch(function (e) { b.disabled = false; if (!falha(e)) $('gErro').textContent = (e && e.erro) || 'Sem internet.'; });
    };
    listar();
  }
  function mostrarSenha(g, senha, titulo) {
    $('gSenha').innerHTML = '<div class="card" id="cartaoSenha" style="background:#e3f4ea;border:2px solid #9fd6b8"><h3>✅ ' + esc(titulo) + '</h3>' +
      '<p><b>' + esc(g.nome) + '</b> · matrícula <b>' + esc(g.matricula) + '</b> · ' + (g.perfil === 'base' ? 'Base' : 'Viatura') + '</p>' +
      '<p>Senha inicial (anote agora, ela não aparece de novo):</p><div class="senha-mostrar" id="senhaInicial">' + esc(senha) + '</div>' +
      '<p class="aviso">O guarda entra em <b>' + location.origin + (g.perfil === 'base' ? '/base/' : '/viatura/') + '</b> com a matrícula e esta senha, e troca a senha no primeiro acesso.</p>' +
      '<button class="btn sec peq" id="okSenha">Já anotei — esconder</button></div>';
    $('okSenha').onclick = function () { $('gSenha').innerHTML = ''; };
    $('gSenha').scrollIntoView({ behavior: 'smooth' });
  }
  function listar() {
    G.api('admin/guardas', { token: tok() }).then(function (r) {
      var l = $('gLista'); if (!l) return;
      l.innerHTML = r.itens.length ? '<table class="lista"><tr><th>Nome</th><th>Matrícula</th><th>Perfil</th><th>Situação</th><th>Último acesso</th><th>Ações</th></tr>' +
        r.itens.map(function (g) {
          return '<tr data-m="' + esc(g.matricula) + '"><td><b>' + esc(g.nome) + '</b></td><td>' + esc(g.matricula) + '</td><td>' + (g.perfil === 'base' ? '🖥️ Base' : '🚓 Viatura') + '</td>' +
            '<td>' + (g.ativo ? (g.trocarSenha ? '🟡 ativo · ainda não trocou a senha' : '🟢 ativo') : '⛔ desativado') + '</td><td>' + G.data(g.ultimoAcesso) + '</td>' +
            '<td>' + (g.ativo ? '<button class="aba" data-a="desativar">⛔ Desativar</button> ' : '<button class="aba" data-a="ativar">↩️ Reativar</button> ') + '<button class="aba" data-a="resetar">🔑 Nova senha</button></td></tr>';
        }).join('') + '</table>' : '<div class="vazio">Nenhum guarda cadastrado ainda.</div>';
      [].forEach.call(l.querySelectorAll('[data-a]'), function (b) {
        b.onclick = function () {
          var tr = b.closest('tr'), m = tr.getAttribute('data-m'), a = b.getAttribute('data-a'), nome = tr.querySelector('b').textContent;
          var perg = { desativar: 'Desativar ' + nome + '? Ele perde o acesso NA HORA, em todos os celulares.', ativar: 'Reativar ' + nome + '?', resetar: 'Gerar uma nova senha para ' + nome + '? A senha atual deixa de valer e ele terá que criar outra no próximo acesso.' }[a];
          if (!confirm(perg)) return;
          G.api('admin/guardas/' + encodeURIComponent(m) + '/' + a, { token: tok(), corpo: {} }).then(function (r) {
            if (r.senhaInicial) mostrarSenha(r.guarda, r.senhaInicial, 'Nova senha gerada');
            listar();
          }).catch(function (e) { if (!falha(e)) alert((e && e.erro) || 'Sem internet.'); });
        };
      });
    }).catch(falha);
  }

  // ---------- Vítimas ----------
  function vitimas(c) {
    c.innerHTML = '<p class="aviso">Aprove só depois de conferir os dados (de preferência com a medida protetiva em mãos). Desative quando a medida protetiva terminar.</p><div id="pv"></div>';
    new G.PainelVitimas($('pv'), { token: tok() });
  }

  // ---------- Ocorrências ----------
  function ocorrencias(c) {
    G.api('admin/ocorrencias', { token: tok() }).then(function (r) {
      c.innerHTML = '<p class="aviso">' + r.total + ' ocorrência(s) no total (mostrando as 300 mais recentes). O áudio e o trajeto são apagados automaticamente ' + (window.DIAS_GUARDA_AUDIO || 90) + ' dias depois do encerramento.</p>' +
        (r.itens.length ? '<div class="rolagem"><table class="lista"><tr><th>Acionado</th><th>Vítima</th><th>Tipo</th><th>Situação</th><th>Viatura</th><th>Linha do tempo</th></tr>' + r.itens.map(function (a) {
          return '<tr><td>' + G.data(a.criado) + '</td><td>' + esc(a.vitima || '') + '</td><td>' + (a.teste ? '🧪 teste' : a.naoAprovado ? '⚠️ não aprovado' : '🆘 SOS') + (a.origem === 'sacudir' ? ' (sacudir)' : '') + '</td>' +
            '<td>' + esc(G.NOMES_STATUS[a.status] || a.status) + (a.dadosApagados ? '<br><small>áudio/trajeto apagados ' + G.data(a.dadosApagados) + '</small>' : '') + '</td><td>' + esc(a.vtr || '—') + '</td>' +
            '<td style="font-size:11.5px">' + (a.historico || []).map(function (h) { return G.hora(h.t) + ' ' + esc(G.NOMES_STATUS[h.status] || h.status) + ' · ' + esc(h.por) + (h.quem ? ' · ' + esc(h.quem) : ''); }).join('<br>') + '</td></tr>';
        }).join('') + '</table></div>' : '<div class="vazio">Nenhuma ocorrência ainda.</div>');
    }).catch(function (e) { if (!falha(e)) c.innerHTML = '<p class="erro">' + esc((e && e.erro) || 'Sem internet.') + '</p>'; });
  }

  // ---------- Auditoria ----------
  function quemTxt(q) {
    if (!q) return '—';
    if (q.tipo === 'admin') return '🛠️ Administrador';
    if (q.tipo === 'vitima') return '👩 Vítima (' + esc(String(q.id).slice(0, 8)) + ')';
    if (q.tipo === 'sistema') return '⚙️ Sistema';
    return (q.tipo === 'base' ? '🖥️ ' : '🚓 ') + esc(q.nome || '') + ' (' + esc(q.matricula || '') + ')' + (q.vtr ? ' · ' + esc(q.vtr) : '');
  }
  function auditoria(c) {
    G.api('admin/auditoria?limite=500', { token: tok() }).then(function (r) {
      c.innerHTML = '<p class="aviso">Quem fez o quê e quando: entradas, ocorrências abertas, áudio ouvido, fotos vistas, cadastros aprovados, guardas criados. Mostrando os ' + r.itens.length + ' mais recentes de ' + r.total + '.</p>' +
        '<input class="ent" id="filtroAud" placeholder="Filtrar (nome, matrícula, ação…)" style="margin-bottom:10px">' +
        '<div class="rolagem"><table class="lista" id="tabAud"><tr><th>Quando</th><th>Quem</th><th>O que fez</th><th>Sobre</th></tr>' + r.itens.map(function (x) {
          var sobre = [x.nomeAlvo, x.alvo && !x.nomeAlvo ? x.alvo : '', x.alerta ? 'ocorrência ' + String(x.alerta).slice(0, 8) : '', x.trecho ? 'a partir do trecho ' + x.trecho : '', x.motivo ? 'motivo: ' + x.motivo : '', x.resultado ? JSON.stringify(x.resultado) : ''].filter(Boolean).join(' · ');
          return '<tr><td style="white-space:nowrap">' + G.data(x.t) + '</td><td>' + quemTxt(x.quem) + '</td><td>' + esc(x.acao) + '</td><td>' + esc(sobre) + '</td></tr>';
        }).join('') + '</table></div>';
      $('filtroAud').oninput = function () {
        var f = this.value.toLowerCase();
        [].forEach.call($('tabAud').querySelectorAll('tr'), function (tr, i) { if (i) tr.style.display = tr.textContent.toLowerCase().indexOf(f) >= 0 ? '' : 'none'; });
      };
    }).catch(function (e) { if (!falha(e)) c.innerHTML = '<p class="erro">' + esc((e && e.erro) || 'Sem internet.') + '</p>'; });
  }

  // ---------- Sistema ----------
  function sistema(c) {
    c.innerHTML = '<div class="card"><h3>🩺 Estado do sistema agora</h3><div id="estadoSis" class="equipe">Conferindo…</div></div>' +
      '<div class="card"><h3>📡 Monitor externo (aviso por e-mail se cair)</h3><p>Endereço para cadastrar num monitor gratuito (ex.: UptimeRobot): <b>' + location.origin + '/api/saude</b>. Ele responde <code>"ok":true</code> quando está tudo funcionando. Veja o passo a passo no <a href="/tutorial/#cair">tutorial</a>.</p></div>' +
      '<div class="card"><h3>🧹 Apagamento automático (LGPD)</h3><p>Todo dia, de madrugada, o sistema apaga o áudio e o trajeto das ocorrências encerradas há mais de ' + (window.DIAS_GUARDA_AUDIO || 90) + ' dias, os testes com mais de 7 dias e cadastros recusados/desativados vencidos. Você pode rodar agora:</p><button class="btn peq" id="limpar">Rodar o apagamento agora</button><p class="aviso" id="limparRes"></p></div>';
    G.estadoSistema($('estadoSis'));
    $('limpar').onclick = function () {
      var b = this; b.disabled = true;
      G.api('admin/limpeza', { token: tok(), corpo: {} }).then(function (r) {
        b.disabled = false; var x = r.resultado;
        $('limparRes').textContent = 'Feito: ' + x.ocorrencias + ' ocorrência(s) tiveram áudio/trajeto apagados (' + x.trechosAudio + ' trechos de áudio), ' + x.cadastros + ' cadastro(s) vencido(s) apagado(s).';
      }).catch(function (e) { b.disabled = false; if (!falha(e)) $('limparRes').textContent = (e && e.erro) || 'Sem internet.'; });
    };
  }

  if (S.sessao) iniciar(); else login();
})();
