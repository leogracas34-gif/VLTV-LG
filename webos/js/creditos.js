// VLTV Play - webOS | Créditos aprendidos (mesma ideia do PlayerActivity do Android).
// Guarda quantos segundos faltavam para o fim do episódio quando os créditos começam, por série.
// O valor é compartilhado com os outros clientes pela VPS (mediana das marcações) e também fica
// salvo na própria TV, então o próximo episódio da mesma série já abre com o botão no lugar certo.
(function () {
  'use strict';

  // Faixa aceita no app: 10s a 10min (igual ao backend). Créditos longos (ex.: 5 min no fim de um episódio de 1h13)
  // precisam caber aqui. O que evita o botão aparecer cedo demais é a regra do player: sair pelo "voltar" só marca
  // quando faltava até 10min E no máximo 15% do episódio (ver aprenderAoSair no player.js).
  var MIN_S = 10;
  var MAX_S = 600;
  var TEMPO_LIMITE_MS = 6000;

  function chaveLocal(serie) { return 'vltv_creditos_seg2_' + serie; }   // 2: descarta as marcações antigas guardadas na TV

  function valido(n) {
    return typeof n === 'number' && isFinite(n) && n >= MIN_S && n <= MAX_S;
  }

  // Aceita um número puro, texto numérico ou um objeto com o número em algum campo conhecido.
  function extrair(json) {
    if (typeof json === 'string') { json = parseFloat(json); }
    if (typeof json === 'number') { return valido(Math.round(json)) ? Math.round(json) : null; }
    if (!json || typeof json !== 'object') { return null; }
    var campos = ['remaining_sec', 'restante', 'restanteSeg', 'restante_seg', 'segundos', 'seconds', 'creditos',
      'credits', 'creditos_seg', 'value', 'valor', 'mediana', 'median'];
    for (var i = 0; i < campos.length; i++) {
      var v = json[campos[i]];
      if (typeof v === 'string') { v = parseFloat(v); }
      if (typeof v === 'number' && valido(Math.round(v))) { return Math.round(v); }
    }
    if (json.data) { return extrair(json.data); }
    return null;
  }

  function lerLocal(serie) {
    try {
      var v = parseInt(window.localStorage.getItem(chaveLocal(serie)), 10);
      return valido(v) ? v : null;
    } catch (e) { return null; }
  }

  // manual = o usuário corrigiu o ponto (cancelou o botão por ter aparecido cedo e saiu quando os créditos começaram).
  // Marcação manual não é sobrescrita pelo valor da VPS (a mediana dos outros clientes demora a acompanhar).
  function chaveManual(serie) { return 'vltv_creditos_manual_' + serie; }

  function gravarLocal(serie, seg, manual) {
    try {
      window.localStorage.setItem(chaveLocal(serie), String(seg));
      if (manual) { window.localStorage.setItem(chaveManual(serie), '1'); }
    } catch (e) { /* ignora */ }
  }

  function ehManual(serie) {
    try { return window.localStorage.getItem(chaveManual(serie)) === '1'; } catch (e) { return false; }
  }

  // A VPS espera o id da série como número (no Android é Int); o painel às vezes manda texto.
  function idNumero(serie) {
    var n = parseInt(serie, 10);
    return isNaN(n) ? 0 : n;
  }

  // O Android guarda o servidor como "http://host/" (com a barra no final) e manda assim para a VPS.
  // A TV guarda sem a barra; igualar aqui para as duas usarem a mesma marcação da série.
  function dominio(dns) {
    var d = String(dns || '').trim();
    return d ? d.replace(/\/+$/, '') + '/' : '';
  }

  // Resolve com o número de segundos (ou null). Nunca rejeita.
  function buscar(dns, serie) {
    dns = dominio(dns);
    serie = idNumero(serie);
    var base = VLTV.config.VPS_URL;
    if (!base || !dns || !serie) { return Promise.resolve(null); }
    var url = base + '/credits?domain=' + encodeURIComponent(dns) + '&series=' + encodeURIComponent(serie);
    return VLTV.http.fetchComTimeout(url, TEMPO_LIMITE_MS)
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (json) { return extrair(json); })
      .catch(function () { return null; });
  }

  // Envia a marcação para a VPS. Falha em silêncio (a cópia local já foi gravada).
  // A TV não leva mais chave de app: ela prova que é um aparelho licenciado com o token de licença dela (o mesmo da
  // consulta de licença). A VPS confere o token, limita quantos envios cada TV pode fazer e só então grava.
  function enviar(dns, serie, seg) {
    dns = dominio(dns);
    serie = idNumero(serie);
    var base = VLTV.config.VPS_URL;
    var token = (VLTV.licenca && VLTV.licenca.token) ? VLTV.licenca.token() : '';
    if (!base || !dns || !serie || !valido(seg) || !token) { return; }
    try {
      fetch(base + '/credits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
        body: JSON.stringify({ domain: dns, series: serie, remaining_sec: seg })
      }).catch(function () { /* ignora */ });
    } catch (e) { /* ignora */ }
  }

  VLTV.creditos = {
    MIN_S: MIN_S,
    MAX_S: MAX_S,
    valido: valido,
    lerLocal: lerLocal,
    gravarLocal: gravarLocal,
    ehManual: ehManual,
    buscar: buscar,
    enviar: enviar
  };
})();
