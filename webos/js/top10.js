// VLTV Play - webOS | Aba "Top 10 filmes" / "Top 10 séries" dentro de Filmes e Séries (logo abaixo de Favoritos).
// Mesma fonte do app Android: o backend da VPS (/home -> top10 = tendência do TMDB completada com o ranking da Netflix Brasil).
// O backend já entrega só títulos que existem no catálogo; aqui cada um é procurado pelo NOME no SEU painel
// (o id da VPS pode ser de outro painel e abriria outro título), então só aparece o que o cliente realmente pode assistir.
// Perfil infantil e lista M3U: sem a aba (o Top 10 da VPS é do catálogo inteiro, não passa pelo filtro infantil).
(function () {
  'use strict';

  var MAX = 10;
  var MINIMO = 3;          // com menos que isso a aba não vale a pena: mostra o aviso de indisponível
  var FOLGA = 8;           // procura alguns a mais no painel, porque nem todo título do ranking existe nele

  function arr(v) { return Array.isArray(v) ? v : []; }

  function permitido() {
    if (VLTV.config.TOP10_ATIVO === false) { return false; }
    if (VLTV.parental.ehInfantil() || VLTV.m3u.ativo()) { return false; }
    return !!VLTV.config.VPS_URL;
  }

  function nomeDaAba(tipo) { return tipo === 'series' ? 'Top 10 séries' : 'Top 10 filmes'; }

  // Cópia simples do item do painel (ES5, sem Object.assign) com a posição no ranking.
  function comPosicao(raw, posicao) {
    var o = {};
    Object.keys(raw).forEach(function (k) { o[k] = raw[k]; });
    o.__rank = posicao;
    return o;
  }

  function adulto(raw, tipo) {
    return VLTV.parental.itemAdulto(raw, tipo) || VLTV.parental.ehCategoriaAdulta(raw.name || '');
  }

  // Resolve com a lista de itens do painel, na ordem do ranking, cada um com __rank (1, 2, 3...).
  // Rejeita se a VPS não respondeu ou se sobraram menos de MINIMO títulos (nada é guardado nesse caso).
  function lista(tipo) {
    var fonte = VLTV.config.TOP10_FONTE === 'brasil' ? 'top10_brasil' : 'top10';
    return VLTV.vpsDados.obter(false).then(function (r) {
      var home = r && r.home;
      var bloco = home && (home[fonte] || home.top10);
      var origem = bloco ? arr(bloco[tipo === 'series' ? 'series' : 'filmes']) : [];
      if (origem.length === 0) { throw new Error('sem ranking'); }
      origem = origem.slice().sort(function (a, b) { return (a.rank || 99) - (b.rank || 99); }).slice(0, MAX + FOLGA);
      return Promise.all(origem.map(function (it) {
        if (!it || !it.name) { return Promise.resolve(null); }
        return VLTV.indice.achar(tipo, it.name).then(function (a) { return a ? a.raw : null; }, function () { return null; });
      }));
    }).then(function (raws) {
      var saida = [];
      var vistos = {};
      raws.forEach(function (raw) {
        if (!raw || saida.length >= MAX || adulto(raw, tipo)) { return; }
        var id = raw.stream_id || raw.series_id;
        if (vistos[id]) { return; }
        vistos[id] = true;
        saida.push(comPosicao(raw, saida.length + 1));
      });
      if (saida.length < MINIMO) { throw new Error('poucos títulos'); }
      return saida;
    });
  }

  VLTV.top10 = { permitido: permitido, nomeDaAba: nomeDaAba, lista: lista };
})();
