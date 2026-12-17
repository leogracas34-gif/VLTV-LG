// VLTV Play - webOS | Troca de lâmina: quando o cliente é migrado de um painel para outro (mesmo login e senha),
// o app percebe, apaga as listas do painel antigo e abre com o conteúdo novo, sem o cliente precisar fazer nada.
(function () {
  'use strict';

  var CH_USUARIO = 'vltv_painel_de_';          // último painel visto de cada login
  var CH_RECARGA = 'vltv_painel_recarga';
  var INTERVALO_MS = 5 * 1000;                 // conferência de rotina com o app aberto (era 30 s)
  var INTERVALO_VIDEO_MS = 3 * 1000;           // idem, com TV ao vivo ou filme/série na tela (era 30 s)
  var BATIDA_MS = 1000;                        // de quanto em quanto tempo o relógio é olhado
  var MINIMO_ROTINA_MS = 2 * 1000;             // intervalo mínimo entre conferências (troca de tela)
  var MINIMO_FALHA_MS = 1000;                  // intervalo mínimo quando um canal/filme falha
  var ESPERA_RECARGA_MS = 300;                 // tempo do aviso na tela antes de recarregar (era 1200)
  // Tudo que a TV guarda ligado ao número (id) dos títulos e canais: no outro painel os números podem ser outros.
  var PREFIXOS = ['vltv_live_prep_', 'vltv_banner_cache', 'vltv_destaque_cache', 'vltv_logo5_', 'vltv_fundo5_',
    'vltv_fundos3_', 'vltv_txt6_', 'vltv_temp4_', 'vltv_epg1_', 'vltv_ficha4_', 'vltv_capa4_'];

  var ultima = 0;
  var ocupado = false;
  var trocando = false;

  function pegar(k) { try { return window.localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function guardar(k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* ignora */ } }

  function limpar() {
    try {
      var apagar = [];
      for (var i = 0; i < window.localStorage.length; i++) {
        var k = window.localStorage.key(i);
        for (var p = 0; p < PREFIXOS.length; p++) {
          if (k && k.indexOf(PREFIXOS[p]) === 0) { apagar.push(k); break; }
        }
      }
      for (var j = 0; j < apagar.length; j++) { window.localStorage.removeItem(apagar[j]); }
    } catch (e) { /* ignora */ }
    // Listas de canais, filmes, séries e pesquisa guardadas na TV.
    return VLTV.armazem.limpar().then(null, function () { /* segue */ });
  }

  // Chamado no login, ANTES de abrir a lista. anterior: painel que valia para este login (se a TV souber).
  function aoEntrar(user, painel, anterior) {
    var antes = pegar(CH_USUARIO + user) || anterior || '';
    guardar(CH_USUARIO + user, painel);
    if (!antes || antes === painel) { return Promise.resolve(); }
    // Se a TV demorar para apagar, o login não fica preso esperando.
    return new Promise(function (resolve) {
      var t = setTimeout(resolve, 4000);
      limpar().then(function () { clearTimeout(t); resolve(); });
    });
  }

  function avisar() {
    try {
      var d = document.createElement('div');
      d.setAttribute('style', 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:99999;background:#000;color:#fff;' +
        'text-align:center;font-size:36px;padding-top:45vh;');
      d.appendChild(document.createTextNode('Atualizando a sua lista...'));
      document.body.appendChild(d);
    } catch (e) { /* sem aviso */ }
  }

  // Recarrega o app: a entrada normal faz o login, apaga o que era do painel antigo e abre o conteúdo novo.
  function trocar() {
    var agora = new Date().getTime();
    if (trocando || agora - (parseInt(pegar(CH_RECARGA), 10) || 0) < 60000) { return; }   // nunca recarrega em sequência
    trocando = true;
    guardar(CH_RECARGA, String(agora));
    avisar();
    setTimeout(function () { try { window.location.reload(); } catch (e) { /* ignora */ } }, ESPERA_RECARGA_MS);
  }

  // TV ao vivo ou filme/série tocando: confere com mais frequência.
  function emVideo() {
    try {
      var l = document.getElementById('tela-live');
      var p = document.getElementById('tela-player');
      return !!((l && !l.classList.contains('escondida')) || (p && !p.classList.contains('escondida')));
    } catch (e) { return false; }
  }

  // falha = true: um canal ou filme acabou de dar erro, então a VPS confere o painel na mesma hora.
  // minimoMs (opcional): intervalo mínimo desde a última conferência.
  function conferir(falha, minimoMs) {
    var agora = new Date().getTime();
    var minimo = minimoMs || (falha ? MINIMO_FALHA_MS : MINIMO_ROTINA_MS);
    if (ocupado || trocando || agora - ultima < minimo) { return; }
    var s = VLTV.sessao.ler();
    if (!s || s.modo !== 'usuario' || !s.painel) { return; }
    ultima = agora;
    ocupado = true;
    var url = s.dns + '/player_api.php?username=' + encodeURIComponent(s.user) + '&password=' + encodeURIComponent(s.pass) +
      '&action=vltv_painel' + (falha ? '&falha=1' : '');
    VLTV.http.fetchComTimeout(url, 15000)
      .then(function (r) { return r.ok ? r.text() : ''; })
      .then(function (texto) {
        ocupado = false;
        var j = null;
        try { j = JSON.parse(texto); } catch (e) { return; }
        var atual = VLTV.sessao.ler();
        if (!j || j.ok !== true || !j.painel || !atual || atual.user !== s.user || atual.painel !== s.painel) { return; }
        if (String(j.painel) === 'parceiro') { return; }   // login ligado a código de parceiro: a VPS não tem "lâmina", não é migração
        if (String(j.painel) !== s.painel) { trocar(); }
      }, function () { ocupado = false; });
  }

  setInterval(function () { if (!document.hidden) { conferir(false, emVideo() ? INTERVALO_VIDEO_MS : INTERVALO_MS); } }, BATIDA_MS);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { conferir(false); } });

  VLTV.painel = { conferir: conferir, aoEntrar: aoEntrar };
})();
