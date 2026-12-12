// VLTV Play - webOS | Aba "Top 10 filmes" / "Top 10 séries" dentro de Filmes e Séries (logo abaixo de Favoritos).
//
// MESMA lógica do APK (HomeActivity: fileiras Top 10 Mundial + Top 10 Brasil), numa aba só:
//   1) VPS (/home): Top 10 Mundial (tendência do TMDB, já filtrada para só títulos recentes) e
//      Top 10 Brasil (ranking oficial da Netflix Brasil). Os dois são CRUZADOS, um de cada vez.
//   2) Se sobrar menos de 10, COMPLETA com a tendência da semana do TMDB (igual buscarTop10FilmesAgora()
//      do APK), só com lançamentos recentes (filmes 3 anos, séries 5), sem clássicos.
//   3) Cada título é procurado pelo NOME no SEU painel (o id da VPS pode ser de outro painel),
//      então só aparece o que o cliente realmente pode assistir.
// Perfil infantil e lista M3U: sem a aba (o Top 10 é do catálogo inteiro, não passa pelo filtro infantil).
//
// Por que mudou (aba abria vazia):
//  - Se a VPS falhar ou trouxer poucos títulos, o TMDB completa (antes a aba desistia).
//  - Erro inesperado agora aparece na tela com o motivo (antes virava o texto genérico "não está disponível").
//  - Controle parental chamado de forma protegida (função inexistente não derruba mais a aba).
//  - Mínimo de títulos: 1 (antes 3).
(function () {
  'use strict';

  var API = 'https://api.themoviedb.org/3';
  var MAX = 10;
  var MINIMO = 1;            // com pelo menos 1 título achado no painel, a aba mostra
  var POR_FONTE = 20;        // quantos candidatos de cada fonte procurar no painel (nem todo título existe nele)
  var TIMEOUT_TMDB_MS = 6000;
  var ANOS_FILME = 3;        // só "em alta": filmes lançados nos últimos 3 anos (mesma janela da VPS)
  var ANOS_SERIE = 5;        // séries: últimos 5 anos

  function arr(v) { return Array.isArray(v) ? v : []; }

  function permitido() {
    if (VLTV.config.TOP10_ATIVO === false) { return false; }
    if (VLTV.parental.ehInfantil() || VLTV.m3u.ativo()) { return false; }
    return !!VLTV.config.VPS_URL || chaveTmdb() !== '';
  }

  function nomeDaAba(tipo) { return tipo === 'series' ? 'Top 10 séries' : 'Top 10 filmes'; }

  function chaveTmdb() {
    var k = VLTV.config.TMDB_API_KEY;
    return (typeof k === 'string' && k.length > 10 && k.indexOf('__') !== 0) ? k : '';
  }

  // Cópia simples do item do painel (ES5, sem Object.assign) com a posição no ranking.
  function comPosicao(raw, posicao) {
    var o = {};
    Object.keys(raw).forEach(function (k) { o[k] = raw[k]; });
    o.__rank = posicao;
    return o;
  }

  // Chama uma função do controle parental SE ela existir; nunca deixa um erro dela derrubar o Top 10.
  function testar(nomeFuncao, a, b) {
    try {
      var f = VLTV.parental && VLTV.parental[nomeFuncao];
      return typeof f === 'function' ? !!f.call(VLTV.parental, a, b) : false;
    } catch (e) { return false; }
  }

  function adulto(raw, tipo) {
    var nome = raw.name || '';
    return testar('itemAdulto', raw, tipo) || testar('ehNomeAdulto', nome) || testar('ehCategoriaAdulta', nome);
  }

  function falha(codigo, texto) {
    var e = new Error(codigo);
    e.mensagemTela = texto;
    return e;
  }

  function chaveNome(n) { return String(n || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }

  function ordenarPorRank(lista) {
    return arr(lista).slice().sort(function (a, b) { return (a.rank || 99) - (b.rank || 99); }).slice(0, POR_FONTE);
  }

  // ── Fonte 1: VPS (Mundial + Brasil cruzados) ──────────────────────
  function buscarHome(forcar) {
    // Rede falhou: devolve null (e não um erro solto) para a 2ª tentativa e o preenchimento pelo TMDB funcionarem.
    // Só o /home (pequeno): não espera o pacote inicial, que é o que mais demora.
    return VLTV.vpsDados.obterHome(forcar).then(function (h) { return h || null; }, function () { return null; });
  }

  function candidatosDaVps(home, tipo) {
    if (!home) { return []; }
    var chave = tipo === 'series' ? 'series' : 'filmes';
    var mundial = ordenarPorRank(home.top10 ? home.top10[chave] : []);
    var brasil = ordenarPorRank(home.top10_brasil ? home.top10_brasil[chave] : []);
    // Quem entra primeiro em cada par: a fonte principal escolhida (padrão: Mundial).
    var primeiro = VLTV.config.TOP10_FONTE === 'brasil' ? brasil : mundial;
    var segundo = primeiro === brasil ? mundial : brasil;
    var saida = [];
    var n = Math.max(primeiro.length, segundo.length);
    for (var i = 0; i < n; i++) {
      [primeiro[i], segundo[i]].forEach(function (it) {
        if (it && it.name) { saida.push({ nomes: [it.name], data: it.release_date || '' }); }
      });
    }
    return saida;
  }

  // ── Fonte 2: tendência da semana do TMDB (igual ao APK) ───────────
  function recente(dataTexto, anos) {
    if (!dataTexto) { return true; }                      // TMDB sem data: aceita (não esvazia por um campo faltando)
    var limite = new Date();
    limite.setFullYear(limite.getFullYear() - anos);
    var d = new Date(dataTexto);
    return isNaN(d.getTime()) || d.getTime() >= limite.getTime();
  }

  var PAGINAS = {
    filmes: ['trending/movie/week?page=1', 'trending/movie/week?page=2', 'trending/movie/week?page=3',
      'movie/now_playing?page=1&region=BR', 'movie/now_playing?page=2&region=BR', 'movie/popular?page=1&region=BR'],
    series: ['trending/tv/week?page=1', 'trending/tv/week?page=2', 'trending/tv/week?page=3',
      'tv/on_the_air?page=1', 'tv/popular?page=1']
  };

  function umaLista(caminho, serie) {
    var k = chaveTmdb();
    var url = API + '/' + caminho + (caminho.indexOf('?') === -1 ? '?' : '&') + 'api_key=' + k + '&language=pt-BR';
    return VLTV.http.fetchComTimeout(url, TIMEOUT_TMDB_MS).then(function (r) {
      if (!r.ok) { throw new Error('http ' + r.status); }
      return r.json();
    }).then(function (j) {
      return arr(j && j.results).filter(function (o) {
        return recente(serie ? o.first_air_date : o.release_date, serie ? ANOS_SERIE : ANOS_FILME);
      });
    }).catch(function () { return []; });
  }

  // Todas as listas em paralelo (a ordem importa: tendência primeiro, depois "em cartaz"/popular completam).
  // Resolve com { candidatos: [{nomes, data, poster}], postersPorNome: { nomeNormalizado: url } }.
  function candidatosDoTmdb(tipo) {
    var vazio = { candidatos: [], posters: {} };
    var k = chaveTmdb();
    if (!k || !VLTV.http || typeof VLTV.http.fetchComTimeout !== 'function') { return Promise.resolve(vazio); }
    var serie = tipo === 'series';
    var tam = (VLTV.config && VLTV.config.TMDB_TAMANHO_CAPA) || 'w342';
    var base = (VLTV.config && VLTV.config.TMDB_IMAGENS_URL) || 'https://image.tmdb.org';
    return Promise.all(PAGINAS[serie ? 'series' : 'filmes'].map(function (c) { return umaLista(c, serie); })).then(function (grupos) {
      var saida = { candidatos: [], posters: {} };
      var vistos = {};
      grupos.forEach(function (g) {
        g.forEach(function (o) {
          var nomes = (serie ? [o.original_name, o.name] : [o.original_title, o.title]).filter(function (n) { return !!n; });
          if (nomes.length === 0 || vistos[o.id]) { return; }
          vistos[o.id] = true;
          var poster = o.poster_path ? base + '/t/p/' + tam + o.poster_path : '';
          nomes.forEach(function (n) { if (poster) { saida.posters[chaveNome(n)] = { url: poster, data: serie ? o.first_air_date : o.release_date }; } });
          saida.candidatos.push({ nomes: nomes, data: (serie ? o.first_air_date : o.release_date) || '', poster: poster, tmdb: o.id });
        });
      });
      return saida;
    });
  }

  // ── Achar no painel do cliente ────────────────────────────────────
  // Filme não entra no painel mais de 30 dias antes de lançar: se o título do TMDB lançou depois disso,
  // o filme do painel é outro de mesmo nome (Street Fighter 1994 x 2026) e não pode aparecer com a capa do novo.
  function ehOutroFilme(tipo, raw, data) {
    if (tipo !== 'filmes' || !raw || !data) { return false; }
    var add = parseInt(raw.added, 10) || 0;
    var lanc = Date.parse(String(data).slice(0, 10) + 'T00:00:00Z');
    if (!add || isNaN(lanc)) { return false; }
    return lanc > add * 1000 + 30 * 24 * 3600 * 1000;
  }

  function acharNoPainel(tipo, nomes, data, tmdb) {
    var i = 0;
    function proximo() {
      if (i >= nomes.length) { return Promise.resolve(null); }
      var nome = nomes[i++];
      var p;
      try { p = VLTV.indice.achar(tipo, nome, tmdb); } catch (e) { return proximo(); }
      return Promise.resolve(p).then(function (a) { return (a && !ehOutroFilme(tipo, a.raw, data)) ? a.raw : proximo(); }, function () { return proximo(); });
    }
    return proximo();
  }

  // Resolve com a lista de itens do painel, na ordem final, cada um com __rank (1, 2, 3...).
  // Rejeita (com .mensagemTela explicando o motivo) se nenhuma fonte trouxe candidatos
  // ou se nenhum candidato existe neste painel (nada é guardado nesse caso).
  function lista(tipo) {
    var total = 0;
    var viuVps = false;
    var posters = {};
    var candidatos = [];
    // A VPS e o TMDB são consultados AO MESMO TEMPO (antes um esperava o outro).
    var promTmdb = candidatosDoTmdb(tipo);
    return buscarHome(false)
      .then(function (home) {
        // VPS lenta/fora: só tenta de novo se o TMDB também não trouxe nada (senão já dá para montar a aba).
        if (home) { return home; }
        return promTmdb.then(function (t) { return t.candidatos.length > 0 ? null : buscarHome(true); });
      })
      .then(function (home) {
        viuVps = !!home;
        return promTmdb.then(function (doTmdb) {
          // Ordem final: VPS cruzada (Mundial/Brasil) primeiro, tendência do TMDB completando no fim (como o APK).
          posters = doTmdb.posters;
          var todos = candidatosDaVps(home, tipo).concat(doTmdb.candidatos);
          var vistos = {};
          return todos.filter(function (c) {
            var k = String(c.nomes[0] || '').toLowerCase();
            if (!k || vistos[k]) { return false; }
            vistos[k] = true;
            return true;
          });
        });
      })
      .then(function (lista) {
        candidatos = lista;
        total = candidatos.length;
        if (total === 0) {
          throw falha('sem candidatos', viuVps
            ? 'O Top 10 de hoje ainda não foi calculado. Tente de novo mais tarde.'
            : 'Não consegui buscar o Top 10. Verifique a internet e tente de novo.');
        }
        return Promise.all(candidatos.map(function (c) { return acharNoPainel(tipo, c.nomes, c.data, c.tmdb); }));
      })
      .then(function (raws) {
        var saida = [];
        var vistos = {};
        raws.forEach(function (raw, i) {
          if (!raw || saida.length >= MAX || adulto(raw, tipo)) { return; }
          var id = raw.stream_id || raw.series_id;
          if (vistos[id]) { return; }
          vistos[id] = true;
          var o = comPosicao(raw, saida.length + 1);
          // Capa vinda do TMDB (certa para o ano do filme e já pronta, sem esperar o servidor do painel).
          var c = candidatos[i];
          var pst = c.poster || '';
          if (!pst) {
            for (var n = 0; n < c.nomes.length && !pst; n++) {
              var ach = posters[chaveNome(c.nomes[n])];
              if (ach && !ehOutroFilme(tipo, raw, ach.data)) { pst = ach.url; }
            }
          }
          if (pst) { o.__capaTmdb = pst; }
          saida.push(o);
        });
        if (saida.length < MINIMO) {
          throw falha('nenhum título', 'Os títulos do Top 10 de hoje não foram achados neste painel (' + total + ' procurados).');
        }
        return saida;
      })
      .catch(function (err) {
        // Erro já explicado (mensagemTela) segue como está; qualquer outro mostra o motivo real na tela.
        if (err && err.mensagemTela) { throw err; }
        throw falha('erro', 'Erro no Top 10: ' + ((err && err.message) ? err.message : String(err)));
      });
  }

  VLTV.top10 = { permitido: permitido, nomeDaAba: nomeDaAba, lista: lista };
})();
