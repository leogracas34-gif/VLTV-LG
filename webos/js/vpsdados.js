// VLTV Play - webOS | Dados prontos da VPS (/home = Top 10 e novidades, /catalog/inicial = títulos com capa).
// O banner da Home, a aba Top 10 e os selos usam os MESMOS dados: baixa uma vez só e reparte (guarda por 5 minutos na memória).
(function () {
  'use strict';

  var TIMEOUT_MS = 4000;
  var VALE_MS = 5 * 60 * 1000;
  var guardado = null;       // { chave, quando, promessa }

  function pegar(caminho) {
    var base = VLTV.config.VPS_URL;
    if (!base) { return Promise.resolve(null); }
    return VLTV.http.fetchComTimeout(base + caminho, TIMEOUT_MS)
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });
  }

  // Resolve com { home, pacote } (cada um pode ser null se a VPS não respondeu).
  function obter(forcar) {
    var dns = VLTV.sessao.dominio();
    if (!dns) { return Promise.resolve({ home: null, pacote: null }); }
    var agora = new Date().getTime();
    if (!forcar && guardado && guardado.chave === dns && (agora - guardado.quando) < VALE_MS) { return guardado.promessa; }
    var q = '?domain=' + encodeURIComponent(dns);
    var p = Promise.all([pegar('/home' + q), pegar('/catalog/inicial' + q)]).then(function (r) {
      if (!r[0] || !r[1]) { guardado = null; }   // falhou: na próxima vez tenta de novo
      return { home: r[0], pacote: r[1] };
    });
    guardado = { chave: dns, quando: agora, promessa: p };
    return p;
  }

  VLTV.vpsDados = { obter: obter };
})();
