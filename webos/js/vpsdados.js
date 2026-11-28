// VLTV Play - webOS | Dados prontos da VPS (/home = Top 10 e novidades, /catalog/inicial = títulos com capa).
// O banner da Home, a aba Top 10 e os selos usam os MESMOS dados: baixa uma vez só e reparte (guarda por 5 minutos na memória).
// /home (pequeno) e /catalog/inicial (grande) são baixados SEPARADOS: o Top 10 e os selos só precisam do /home,
// então não esperam mais o pacote inicial (que é o que mais demora).
(function () {
  'use strict';

  var TIMEOUT_MS = 4000;
  var VALE_MS = 5 * 60 * 1000;
  var guardadoHome = null;     // { chave, quando, promessa }
  var guardadoPacote = null;

  function pegar(caminho) {
    var base = VLTV.config.VPS_URL;
    if (!base) { return Promise.resolve(null); }
    return VLTV.http.fetchComTimeout(base + caminho, TIMEOUT_MS)
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });
  }

  // Baixa um caminho da VPS e guarda a promessa em memória (5 min). Falhou (null): na próxima vez tenta de novo.
  function pegarGuardado(slot, caminho, forcar) {
    var dns = VLTV.sessao.dominio();
    if (!dns) { return Promise.resolve(null); }
    var atual = slot === 'home' ? guardadoHome : guardadoPacote;
    var agora = new Date().getTime();
    if (!forcar && atual && atual.chave === dns && (agora - atual.quando) < VALE_MS) { return atual.promessa; }
    var reg = { chave: dns, quando: agora, promessa: null };
    reg.promessa = pegar(caminho + '?domain=' + encodeURIComponent(dns)).then(function (dados) {
      if (!dados) {
        if (slot === 'home' && guardadoHome === reg) { guardadoHome = null; }
        if (slot !== 'home' && guardadoPacote === reg) { guardadoPacote = null; }
      }
      return dados;
    });
    if (slot === 'home') { guardadoHome = reg; } else { guardadoPacote = reg; }
    return reg.promessa;
  }

  // Só o /home (Top 10, novidades, selos de séries). Resolve com o objeto ou null.
  function obterHome(forcar) { return pegarGuardado('home', '/home', forcar); }

  // Resolve com { home, pacote } (cada um pode ser null se a VPS não respondeu).
  function obter(forcar) {
    var dns = VLTV.sessao.dominio();
    if (!dns) { return Promise.resolve({ home: null, pacote: null }); }
    return Promise.all([obterHome(forcar), pegarGuardado('pacote', '/catalog/inicial', forcar)]).then(function (r) {
      return { home: r[0], pacote: r[1] };
    });
  }

  VLTV.vpsDados = { obter: obter, obterHome: obterHome };
})();
