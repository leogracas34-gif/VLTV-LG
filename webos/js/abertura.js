// VLTV Play - webOS | Pular abertura e pular resumo (estilo Netflix).
// Automático: os pontos exatos vêm do TheIntroDB (banco comunitário aberto), que tem o início e o fim da abertura e do
// resumo de CADA episódio, pelo ID do TMDB. Sem dado do episódio, o botão simplesmente não aparece (nada de marcar à mão).
// Falha de rede nunca atrapalha o episódio.
(function () {
  'use strict';

  var MIN_S = 5;                                   // abertura/resumo precisa ter de 5 s a 5 min
  var MAX_S = 300;
  var TEMPO_LIMITE_MS = 6000;
  var VALIDADE_ACHOU_MS = 14 * 24 * 3600 * 1000;   // episódio com dados: guardado na TV por 14 dias
  var VALIDADE_VAZIO_MS = 2 * 24 * 3600 * 1000;    // episódio sem dados: tenta de novo depois de 2 dias (o banco cresce)

  function cfg() { return (window.VLTV && VLTV.config) || {}; }

  function chaveBanco(tid, temp, ep) { return 'vltv_abertura_db_' + tid + '_' + temp + '_' + ep; }

  function valido(ini, fim) {
    return typeof ini === 'number' && typeof fim === 'number' && isFinite(ini) && isFinite(fim) &&
      ini >= 0 && (fim - ini) >= MIN_S && (fim - ini) <= MAX_S;
  }

  // ── TheIntroDB ────────────────────────────────────────────────────
  function numeroDe(x) {
    if (typeof x === 'string') { x = parseFloat(x); }
    return typeof x === 'number' && isFinite(x) ? x : null;
  }

  // Aceita lista ou objeto único; campos start_ms/end_ms (ou startMs/endMs), em milissegundos.
  // Início nulo = começa no início do vídeo. Fim nulo = vai até o fim do vídeo: não serve para pular, então é ignorado.
  function segmentos(valor, tipo) {
    var saida = [];
    var lista = !valor ? [] : (Array.isArray(valor) ? valor : [valor]);
    lista.forEach(function (x) {
      if (!x || typeof x !== 'object') { return; }
      var temIni = ('start_ms' in x) || ('startMs' in x);
      var temFim = ('end_ms' in x) || ('endMs' in x);
      if (!temIni || !temFim) { return; }
      var ini = numeroDe('start_ms' in x ? x.start_ms : x.startMs);
      var fim = numeroDe('end_ms' in x ? x.end_ms : x.endMs);
      if (fim === null) { return; }
      var a = (ini === null ? 0 : ini) / 1000;
      var b = fim / 1000;
      if (valido(a, b)) { saida.push({ ini: a, fim: b, tipo: tipo }); }
    });
    return saida;
  }

  function extrair(json) {
    var raiz = json && (json.data || json.media) ? (json.data || json.media) : json;
    if (Array.isArray(raiz)) { raiz = raiz[0]; }
    if (!raiz || typeof raiz !== 'object') { return []; }
    var lista = segmentos(raiz.recap, 'recap').concat(segmentos(raiz.intro, 'intro'));
    lista.sort(function (a, b) { return a.ini - b.ini; });
    return lista;
  }

  function bases() {
    var b = cfg().ABERTURA_API_URLS;
    return Array.isArray(b) ? b : [];
  }

  // Resolve com a lista de segmentos ([] = o banco não tem este episódio) ou null (falha de rede: tenta de novo depois).
  function consultar(tid, temp, ep) {
    var lista = bases();
    var i = 0;
    function proxima() {
      if (i >= lista.length) { return Promise.resolve(null); }
      var url = lista[i++] + '/media?tmdb_id=' + encodeURIComponent(tid) + '&season=' + encodeURIComponent(temp) +
        '&episode=' + encodeURIComponent(ep);
      return VLTV.http.fetchComTimeout(url, TEMPO_LIMITE_MS).then(function (r) {
        if (r.status === 404) { return []; }          // o banco não conhece este episódio
        if (!r.ok) { return proxima(); }              // versão da API fora do ar: tenta a próxima
        return r.json().then(extrair);
      }, function () { return proxima(); });
    }
    return proxima();
  }

  function lerCache(k) {
    try {
      var c = JSON.parse(window.localStorage.getItem(k) || 'null');
      if (!c || !c.s) { return undefined; }
      var validade = c.s.length > 0 ? VALIDADE_ACHOU_MS : VALIDADE_VAZIO_MS;
      return (new Date().getTime() - c.t < validade) ? c.s : undefined;
    } catch (e) { return undefined; }
  }

  function gravarCache(k, s) {
    try { window.localStorage.setItem(k, JSON.stringify({ s: s, t: new Date().getTime() })); } catch (e) { /* TV sem espaço */ }
  }

  function doBanco(item) {
    if (!cfg().ABERTURA_BANCO_ATIVO) { return Promise.resolve([]); }
    if (!item || item.tipo !== 'series' || !item.logoId || !item.tn || !item.en) { return Promise.resolve([]); }
    if (!VLTV.tmdb || !VLTV.tmdb.ativo()) { return Promise.resolve([]); }
    return VLTV.tmdb.textos(item.logoTipo || 'series', item.logoId, item.logoNome).then(function (r) {
      if (!r || !r.tid) { return []; }
      var k = chaveBanco(r.tid, item.tn, item.en);
      var guardado = lerCache(k);
      if (guardado !== undefined) { return guardado; }
      return consultar(r.tid, item.tn, item.en).then(function (s) {
        if (s === null) { return []; }
        gravarCache(k, s);
        return s;
      });
    }).catch(function () { return []; });
  }

  // item: episódio do plano do player ({ serie, tn, en, logoTipo, logoId, logoNome }).
  // Resolve sempre com uma lista [{ ini, fim, tipo: 'intro' | 'recap' }] em segundos (pode ser vazia). Nunca rejeita.
  function buscar(item) { return doBanco(item); }

  VLTV.abertura = {
    MIN_S: MIN_S,
    MAX_S: MAX_S,
    valido: valido,
    buscar: buscar,
    extrair: extrair
  };
})();
