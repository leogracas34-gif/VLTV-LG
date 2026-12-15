// VLTV Play - webOS | Banner da tela inicial (destaques do dia).
// Mesma fonte do app Android: o backend da VPS (/home = Top 10, /catalog/inicial = títulos prontos).
// Se a VPS não responder, usa os primeiros títulos das categorias do próprio painel.
// A imagem é sempre a CAPA que vem do servidor (nítida, ao lado, e desfocada no fundo): não troca por
// imagem do TMDB, então não pisca.
// O último banner fica guardado na TV: da segunda vez em diante ele aparece na hora, junto com os botões.
(function () {
  'use strict';

  var MAX_SLIDES = 8;
  var TROCA_MS = 8000;
  var TIMEOUT_VPS_MS = 4000;
  var CATEGORIAS_FALLBACK = 3;
  var ESPERA_TMDB_MS = 4000;
  var ESPERA_PRIMEIRO_MS = 2500;       // banner novo (lista sem banner guardado): só o 1º destaque espera pelo logo e fundo do TMDB (no máximo isto); os outros terminam por trás
  var TROCA_CONTEUDO_MS = 380;         // tempo do texto/logo/capa sumindo e voltando (igual ao CSS .bn-conteudo)
  var FUNDO_FADE_MS = 1200;            // tempo do cruzamento do fundo (igual ao CSS #bn-fundo2)
  var PRELOAD_PRIMEIRO_MS = 1500;      // 1º destaque: espera até isto pela imagem pronta (com a logo VLTV na tela) antes de mostrar o banner
  var PRELOAD_MAX_MS = 2500;           // espera no máximo isto pelas imagens do próximo destaque; depois troca mesmo assim
  var ESPERA_PRE_RESOLVER_MS = 6000;   // depois que o banner aparece, confere em segundo plano os títulos no seu painel
  var CHAVE_CACHE = 'vltv_banner_cache4';   // 4: guarda o nome oficial do TMDB e descarta banners antigos (nome sujo/logo errada). 3: guarda um banner POR PERFIL (comum e infantil), assim trocar de perfil já mostra o banner pronto
  var MAX_GUARDADOS = 6;                    // quantos perfis/contas ficam guardados na TV

  function $(id) { return document.getElementById(id); }

  var elBanner = $('banner');
  var elFundo = $('bn-fundo');
  var elFundo2 = $('bn-fundo2');   // camada de cima do fundo (apaga devagar na troca)
  var elLogo = $('bn-logo');
  var elTitulo = $('bn-titulo');
  var elMeta = $('bn-meta');
  var elPoster = $('bn-poster');
  var elPontos = $('bn-pontos');
  var elConteudo = $('bn-conteudo');
  var elBotaoTxt = $('bn-botao-txt');

  var slides = [];          // { tipo: 'filmes'|'series', raw, nome, capa, etiqueta, nota, ano }
  var atual = 0;
  var timer = null;
  var chaveCarregada = '';
  var pendente = null;      // lista nova (da rede) que entra na próxima troca de slide
  var idCarga = 0;
  var abrirItem = null;     // função: (tipo, raw, lista) -> abre os detalhes
  var onMudou = null;       // avisa o app quando o banner passa a existir ou deixa de existir
  var abrindo = false;      // procurando o título no painel depois do OK
  var timerAviso = null;
  var idTroca = 0;          // cada troca de destaque tem o seu número (a mais nova cancela a anterior)
  var timerFundo = null;
  var fundoBase = null;     // destaque que a camada de baixo está mostrando
  var fadeando = false;     // true = a camada de cima está apagando agora
  var imagensGuardadas = [];   // mantém as imagens pré-carregadas vivas até a troca

  function dnsAtual() {
    return VLTV.sessao.dominio();
  }

  function pegarVps(caminho) {
    var base = VLTV.config.VPS_URL;
    if (!base) { return Promise.resolve(null); }
    return VLTV.http.fetchComTimeout(base + caminho, TIMEOUT_VPS_MS)
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });
  }

  function arr(v) { return Array.isArray(v) ? v : []; }

  // ── Montagem da lista de destaques ────────────────────────────────
  function idFilme(raw) { return raw.stream_id; }
  function idSerie(raw) { return raw.series_id; }

  function slideDe(tipo, raw, etiqueta) {
    var capa = (tipo === 'series' ? raw.cover : raw.stream_icon) || '';
    if (!capa || !raw.name) { return null; }
    var busca = VLTV.titulo.paraBusca(raw.name);
    var nota = parseFloat(raw.rating);
    return {
      tipo: tipo,
      raw: raw,
      nome: VLTV.titulo.limpar(raw.name),
      capa: capa,
      logo: null,
      fundo: null,
      daVps: false,         // true = veio da VPS: o código (id) pode não ser o do seu painel
      resolvido: false,     // true = já trocado pelo item do seu painel (com o id certo)
      indisponivel: false,  // true = o seu painel não tem este título
      nota: isFinite(nota) && nota > 0 ? nota.toFixed(1) : '',
      ano: busca.ano || ''
    };
  }

  function porVps() {
    var dns = dnsAtual();
    if (!dns) { return Promise.resolve([]); }
    return VLTV.vpsDados.obter(false).then(function (r) {
      var home = r.home;
      var pacote = r.pacote;
      if (!home || !pacote || !home.top10) { return []; }

      var filmes = {};
      var series = {};
      arr(pacote.vod_streams).forEach(function (v) { filmes[idFilme(v)] = v; });
      arr(pacote.series_streams).forEach(function (s) { series[idSerie(s)] = s; });

      function ordenar(lista) {
        return arr(lista).slice().sort(function (a, b) { return (a.rank || 99) - (b.rank || 99); });
      }
      // "Em alta": tendência da semana no TMDB, só lançamentos recentes, já cruzada com o painel pelo servidor.
      // Servidor antigo (sem em_alta) ou lista muito curta: cai no Top 10 de sempre.
      var alta = home.em_alta || {};
      var altaF = ordenar(alta.filmes);
      var altaS = ordenar(alta.series);
      var emAlta = altaF.length + altaS.length >= 3;
      var topF = emAlta ? altaF : ordenar(home.top10.filmes);
      var topS = emAlta ? altaS : ordenar(home.top10.series);

      var saida = [];
      var n = Math.max(topF.length, topS.length);
      for (var i = 0; i < n && saida.length < MAX_SLIDES; i++) {
        if (topF[i] && filmes[topF[i].stream_id]) {
          saida.push(slideDe('filmes', filmes[topF[i].stream_id], (emAlta ? 'FILME EM ALTA' : 'TOP 10 FILMES') + '  •  #' + topF[i].rank));
        }
        if (topS[i] && series[topS[i].series_id] && saida.length < MAX_SLIDES) {
          saida.push(slideDe('series', series[topS[i].series_id], (emAlta ? 'SÉRIE EM ALTA' : 'TOP 10 SÉRIES') + '  •  #' + topS[i].rank));
        }
      }
      return saida.filter(function (s) { return s !== null && !VLTV.parental.itemAdulto(s.raw, s.tipo); })   // banner nunca mostra adulto
        .map(function (s) { s.daVps = true; return s; });
    });
  }

  // Banner e pesquisa nunca mostram conteúdo adulto (mesma regra do controle parental).
  function adulta(nome) {
    return VLTV.parental.ehCategoriaAdulta(nome) || VLTV.parental.ehNomeAdulto(nome);
  }

  // Sem VPS: primeiros títulos com capa das primeiras categorias de filmes e de séries.
  function porPainel() {
    function daCategoria(listaCats, buscar, tipo, etiqueta) {
      var kids = VLTV.parental.ehInfantil();
      // Perfil infantil: só categorias feitas para criança (Infantil, Desenhos, Kids...), nunca as "mistas" nem as de junção.
      var base = kids
        ? VLTV.parental.filtrarCategorias(tipo, arr(listaCats)).filter(function (c) {
            return String(c.category_id).indexOf('__') !== 0 && VLTV.kids.confiavel(tipo, c.category_id);
          })
        : arr(listaCats).filter(function (c) { return !adulta(c.category_name); });
      var cats = base.slice(0, CATEGORIAS_FALLBACK);
      return Promise.all(cats.map(function (c) {
        return buscar(c.category_id).then(arr).catch(function () { return []; });
      })).then(function (listas) {
        var itens = [];
        listas.forEach(function (l) {
          l.filter(function (x) { return !adulta(x.name) && (!kids || VLTV.kids.ok(x, tipo)); }).slice(0, 3).forEach(function (x) {
            var s = slideDe(tipo, x, etiqueta);
            if (s) { itens.push(s); }
          });
        });
        return itens;
      });
    }
    return Promise.all([
      VLTV.api.categoriasFilmes().catch(function () { return []; }),
      VLTV.api.categoriasSeries().catch(function () { return []; })
    ]).then(function (c) {
      return Promise.all([
        daCategoria(c[0], VLTV.api.filmesPorCategoria, 'filmes', 'FILME EM DESTAQUE'),
        daCategoria(c[1], VLTV.api.seriesPorCategoria, 'series', 'SÉRIE EM DESTAQUE')
      ]);
    }).then(function (r) {
      var saida = [];
      var n = Math.max(r[0].length, r[1].length);
      for (var i = 0; i < n && saida.length < MAX_SLIDES; i++) {
        if (r[0][i]) { saida.push(r[0][i]); }
        if (r[1][i] && saida.length < MAX_SLIDES) { saida.push(r[1][i]); }
      }
      return saida;
    });
  }

  // ── Logo e fundo do TMDB ──────────────────────────────────────────
  function carregarImagem(url) {
    return new Promise(function (resolve) {
      if (!url) { resolve(null); return; }
      var img = new Image();
      img.onload = function () { resolve(url); };
      img.onerror = function () { resolve(null); };
      img.src = url;
    });
  }

  // Preenche slide.logo, slide.fundo e slide.nomeOficial (só com imagens que carregaram de verdade). Nunca rejeita.
  // Com o ID do TMDB (que o painel/VPS manda no título) tudo vem direto do título CERTO: logo, fundo e nome limpo.
  // Sem o ID, procura pelo nome (só aceita se bater bem). Com ID mas sem logo no TMDB, NÃO procura pelo nome:
  // é melhor mostrar o nome oficial em texto do que a logo de outro título.
  function preparar(s) {
    var idBruto = s.tipo === 'series' ? s.raw.series_id : s.raw.stream_id;
    // Id da VPS não é o do painel: usa uma chave própria para não misturar logos de títulos diferentes.
    var id = (s.daVps && !s.resolvido) ? 'vps' + idBruto : idBruto;
    VLTV.tmdb.dica(s.tipo, id, s.raw);      // antes de ler o ID: descarta o ID que a VPS casou com filme de mesmo nome errado
    var tid = VLTV.tmdb.idTmdbDe(s.raw) || s.tmdbId || '';   // s.tmdbId: ID que a VPS mandou, guardado antes de o item ser trocado pelo do painel
    var porId = tid ? VLTV.tmdb.imagensPorId(s.tipo, tid) : Promise.resolve(null);

    return porId.then(function (r) {
      var temId = !!(r && (r.logo || r.fundo || r.titulo));    // o ID existe no TMDB
      if (temId) {
        s.tmdbId = tid;
        if (r.titulo) { s.nomeOficial = r.titulo; }
      }
      var logo = (temId ? Promise.resolve(r.logo) : VLTV.tmdb.logo(s.tipo, id, s.raw.name)).then(carregarImagem).then(function (u) { s.logo = u; });
      var fundo = (temId ? Promise.resolve(r.fundo) : VLTV.tmdb.fundo(s.tipo, id, s.raw.name)).then(carregarImagem).then(function (u) { s.fundo = u; });
      var txt = (temId || !VLTV.idioma.ehIngles()) ? Promise.resolve(null)
        : VLTV.tmdb.textos(s.tipo, id, s.raw.name).then(function (t) { if (t && t.titulo) { s.nomeEn = t.titulo; } });
      return Promise.all([logo, fundo, txt]);
    }).catch(function () { return null; });
  }

  // ── Tela ──────────────────────────────────────────────────────────
  function desenharPontos() {
    while (elPontos.firstChild) { elPontos.removeChild(elPontos.firstChild); }
    slides.forEach(function (sl, i) {
      if (sl.indisponivel) { return; }
      var p = document.createElement('span');
      p.className = 'bn-ponto' + (i === atual ? ' sel' : '');
      elPontos.appendChild(p);
    });
  }

  // Desenha um destaque: fundo (TMDB nítido ou capa desfocada), logo (ou nome) e dados.
  // Qualquer erro aqui nunca deixa o banner pela metade: mantém o que já estava na tela.
  // Usado na 1ª vez que o banner aparece (sem animação). As trocas seguintes usam mostrarSlide (cruzamento suave).
  function desenhar(s) {
    try { trocarFundo(s, false); desenharConteudo(s); } catch (e) { /* ignora */ }
  }

  // ── Fundo com cruzamento suave ────────────────────────────────────
  // Duas camadas: a de baixo recebe a imagem nova (já carregada) e a de cima, com a imagem antiga, vai apagando.
  function pintarFundo(el, s) {
    var url = s.fundo || s.capa || '';
    el.classList.toggle('desfocado', !s.fundo);
    el.style.backgroundImage = 'url("' + url.replace(/"/g, '%22') + '")';
  }

  function topoInstante(apagado) {
    elFundo2.classList.add('sem-trans');
    elFundo2.classList.toggle('apagando', apagado);
    void elFundo2.offsetWidth;                 // fixa o estado antes de religar a animação
    elFundo2.classList.remove('sem-trans');
  }

  function trocarFundo(s, comFade) {
    if (!elFundo2) {                            // página antiga, sem a segunda camada: troca direto
      pintarFundo(elFundo, s);
      return;
    }
    clearTimeout(timerFundo);
    if (fadeando && fundoBase) {                // troca anterior ainda no meio: a de cima passa a mostrar o que estava embaixo
      pintarFundo(elFundo2, fundoBase);
      topoInstante(false);
    }
    fadeando = false;
    pintarFundo(elFundo, s);
    if (!comFade || !fundoBase) {
      pintarFundo(elFundo2, s);
      topoInstante(false);
      fundoBase = s;
      return;
    }
    fundoBase = s;
    fadeando = true;
    elFundo2.classList.add('apagando');         // a de cima some devagar e revela a de baixo
    timerFundo = setTimeout(function () {
      pintarFundo(elFundo2, s);                 // as duas iguais de novo: pronto para a próxima troca
      topoInstante(false);
      fadeando = false;
    }, FUNDO_FADE_MS + 100);
  }

  // Texto, logo, capa ao lado, dados e pontos (a parte que some e volta na troca).
  function desenharConteudo(s) {
    elBanner.classList.toggle('com-fundo', !!s.fundo);
    elPoster.onerror = function () { elPoster.style.visibility = 'hidden'; };
    elPoster.style.visibility = 'visible';
    elPoster.src = s.capa;

    // Sem logo: mostra o nome OFICIAL do TMDB (pelo ID) no lugar do nome do painel, que pode vir sujo ou cortado.
    elTitulo.textContent = (VLTV.idioma.ehIngles() && s.nomeEn) || s.nomeOficial || s.nome;
    elLogo.onload = null;
    elLogo.onerror = function () { elLogo.classList.add('escondida'); elTitulo.classList.remove('escondida'); };
    if (s.logo) {
      elLogo.classList.remove('escondida');
      elTitulo.classList.add('escondida');
      elLogo.src = s.logo;
    } else {
      elLogo.classList.add('escondida');
      elLogo.removeAttribute('src');
      elTitulo.classList.remove('escondida');
    }

    var meta = [];
    if (s.nota) { meta.push('★ ' + s.nota); }
    if (s.ano) { meta.push(s.ano); }
    meta.push(s.tipo === 'series' ? 'Série' : 'Filme');
    elMeta.textContent = meta.join('   •   ');
    desenharPontos();
  }

  // Baixa as imagens do destaque ANTES de ele aparecer (fundo/capa e logo), para não aparecer preto nem imagem pela metade.
  // Espera no máximo PRELOAD_MAX_MS; se a internet atrasar, troca mesmo assim. Nunca rejeita.
  function preCarregar(s, limiteMs) {
    return new Promise(function (resolve) {
      var urls = [];
      var principal = s.fundo || s.capa;
      if (principal) { urls.push(principal); }
      if (s.logo) { urls.push(s.logo); }
      var falta = urls.length;
      if (falta === 0) { resolve(); return; }
      var feito = false;
      var limite = setTimeout(fim, limiteMs || PRELOAD_MAX_MS);
      function fim() { if (feito) { return; } feito = true; clearTimeout(limite); resolve(); }
      urls.forEach(function (u) {
        var img = new Image();
        imagensGuardadas.push(img);
        if (imagensGuardadas.length > 12) { imagensGuardadas.shift(); }
        function umaPronta() { falta--; if (falta <= 0) { fim(); } }
        img.onerror = umaPronta;
        // Baixou: deixa a imagem DECODIFICADA antes de mostrar. Sem isso a TV decodifica na hora de pintar,
        // e a imagem aparece "descendo" de cima para baixo (ou o fundo fica preto no meio da troca).
        // TV antiga, sem img.decode(): segue como antes (só espera baixar).
        img.onload = function () {
          var d = null;
          try { d = img.decode ? img.decode() : null; } catch (e) { d = null; }
          if (d && d.then) { d.then(umaPronta, umaPronta); } else { umaPronta(); }
        };
        img.src = u;
      });
    });
  }

  // Com o destaque já na tela, deixa as imagens do próximo prontas (a troca seguinte não espera a internet).
  function preCarregarProximo() {
    var meu = idTroca;
    setTimeout(function () {
      if (meu !== idTroca || slides.length < 2) { return; }
      var n = slides[(atual + 1) % slides.length];
      if (n && n !== slides[atual] && !n.indisponivel) { preCarregar(n); }
    }, 1500);
  }

  // Série no banner: depois de um instante parada, já pede os episódios dela (a tela de detalhes abre com tudo pronto).
  var timerAquecerSerie = null;
  function aquecerSerie(s) {
    clearTimeout(timerAquecerSerie);
    if (!s || s.tipo !== 'series' || !s.raw || !s.raw.series_id) { return; }
    var meu = idTroca;
    timerAquecerSerie = setTimeout(function () {
      if (meu !== idTroca || slides[atual] !== s) { return; }
      try { VLTV.api.preCarregarSerie(s.raw.series_id); } catch (e) { /* ignora */ }
    }, 1200);
  }

  function mostrarSlide(i, passo) {
    if (slides.length === 0) { return; }
    atual = (i + slides.length) % slides.length;
    // Pula os títulos que o seu painel não tem (se todos faltarem, mostra mesmo assim).
    var passoReal = passo || 1;
    for (var t = 0; t < slides.length && slides[atual].indisponivel; t++) {
      atual = (atual + passoReal + slides.length) % slides.length;
    }
    var s = slides[atual];
    var meu = ++idTroca;

    // 1) imagens do próximo destaque prontas; 2) o fundo cruza devagar enquanto o texto some;
    // 3) com o texto invisível, troca logo/capa/dados e ele volta já com tudo carregado.
    preCarregar(s).then(function () {
      if (meu !== idTroca || slides[atual] !== s) { return; }
      elConteudo.classList.add('troca');
      try { trocarFundo(s, true); } catch (e) { /* ignora */ }
      setTimeout(function () {
        if (meu !== idTroca || slides[atual] !== s) { return; }
        try { desenharConteudo(s); } catch (e) { /* mantém o que já estava na tela */ }
        aquecerSerie(s);
        elConteudo.classList.remove('troca');
        preCarregarProximo();
      }, TROCA_CONTEUDO_MS);
    });
  }

  function reiniciarTimer() {
    clearInterval(timer);
    timer = null;
    if (slides.length > 1) {
      timer = setInterval(function () {
        if (pendente) {
          slides = pendente;
          pendente = null;
          atual = -1;
          var meuId = idCarga;
          setTimeout(function () { if (meuId === idCarga) { preResolver(meuId); } }, 1500);
        }
        mostrarSlide(atual + 1, 1);
      }, TROCA_MS);
    }
  }

  function mover(passo) {
    if (slides.length < 2) { return; }
    mostrarSlide(atual + passo, passo);
    reiniciarTimer();
  }

  // ── Achar o título no SEU painel ──────────────────────────────────
  // Os destaques vêm da VPS e o id deles pode ser de outro painel: abrir direto mostrava OUTRA série.
  // Aqui o título é procurado pelo nome no painel da conta e o item do painel (com o id certo) é que abre.
  // Resolve com { ok: true|false, lista } (ok false = este painel não tem o título).
  function resolverSlide(s) {
    if (!s.daVps || s.resolvido || VLTV.m3u.ativo()) { return Promise.resolve({ ok: true, lista: null }); }
    return VLTV.indice.achar(s.tipo, s.raw.name, (VLTV.tmdb && VLTV.tmdb.idTmdbDe(s.raw)) || s.tmdbId || '').then(function (r) {
      if (!r || VLTV.parental.itemAdulto(r.raw, s.tipo)) { s.indisponivel = true; return { ok: false, lista: null }; }
      s.raw = r.raw;
      s.resolvido = true;
      s.indisponivel = false;
      return { ok: true, lista: r.lista };
    }, function () {
      return { ok: true, lista: null };     // não deu para conferir (rede): abre como veio
    });
  }

  function avisar(texto) {
    clearTimeout(timerAviso);
    var original = meta0;
    elMeta.textContent = texto;
    timerAviso = setTimeout(function () { elMeta.textContent = original; }, 3000);
  }
  var meta0 = '';

  function abrirAtual() {
    var s = slides[atual];
    if (!s || !abrirItem || abrindo) { return; }
    abrindo = true;
    var textoBotao = elBotaoTxt.textContent;
    elBotaoTxt.textContent = 'ABRINDO...';
    var meu = idCarga;

    resolverSlide(s).then(function (r) {
      abrindo = false;
      elBotaoTxt.textContent = textoBotao;
      if (meu !== idCarga || slides[atual] !== s) { return; }
      if (!r.ok) {
        meta0 = elMeta.textContent;
        avisar('Este título não está disponível no seu servidor');
        gravarCache(chaveCarregada, slides);
        desenharPontos();
        return;
      }
      if (s.resolvido) { gravarCache(chaveCarregada, slides); }
      var mesmos = slides.filter(function (x) {
        return x.tipo === s.tipo && !x.indisponivel && (x.resolvido || !x.daVps);
      }).map(function (x) { return x.raw; });
      abrirItem(s.tipo, s.raw, r.lista || mesmos);
    });
  }

  // Em segundo plano, confere um por um os destaques no painel: quando o usuário apertar OK, já está pronto.
  function preResolver(meu) {
    var fila = slides.filter(function (x) { return x.daVps && !x.resolvido && !x.indisponivel; });
    if (fila.length === 0 || VLTV.m3u.ativo()) { return; }
    function proximo() {
      if (meu !== idCarga) { return; }
      var s = fila.shift();
      if (!s) { gravarCache(chaveCarregada, slides); return; }
      if (s.resolvido || s.indisponivel) { proximo(); return; }
      // Conferir os destaques no painel é trabalho de segundo plano: espera o controle ficar parado.
      if (VLTV.segundoPlanoLivre && !VLTV.segundoPlanoLivre(false)) { fila.unshift(s); setTimeout(proximo, 800); return; }
      resolverSlide(s).then(function () { if (slides[atual] === s) { aquecerSerie(s); } setTimeout(proximo, 300); });
    }
    proximo();
  }

  // ── Guardado na TV ────────────────────────────────────────────────
  function lerTudo() {
    try {
      var c = JSON.parse(localStorage.getItem(CHAVE_CACHE) || 'null');
      return c && c.itens && typeof c.itens === 'object' ? c : { itens: {} };
    } catch (e) { return { itens: {} }; }
  }

  function lerCache(chave) {
    var it = lerTudo().itens[chave];
    return it && Array.isArray(it.slides) ? it.slides : [];
  }

  function gravarCache(chave, lista) {
    try {
      var c = lerTudo();
      c.itens[chave] = { t: new Date().getTime(), slides: lista };
      var chaves = Object.keys(c.itens);
      if (chaves.length > MAX_GUARDADOS) {      // passou do limite: apaga o mais antigo
        chaves.sort(function (x, y) { return (c.itens[x].t || 0) - (c.itens[y].t || 0); });
        delete c.itens[chaves[0]];
      }
      localStorage.setItem(CHAVE_CACHE, JSON.stringify(c));
    } catch (e) { /* ignora */ }
  }

  // A lista nova aproveita o que já foi conferido no painel (para não procurar tudo de novo).
  function herdar(nova, antigos) {
    var mapa = {};
    antigos.forEach(function (a) { if (a.resolvido) { mapa[a.tipo + '|' + a.nome] = a; } });
    nova.forEach(function (n) {
      var a = mapa[n.tipo + '|' + n.nome];
      if (a && n.daVps) { n.raw = a.raw; n.resolvido = true; if (a.tmdbId) { n.tmdbId = a.tmdbId; } }
    });
  }

  // Mostra a lista e liga a troca automática. O 1º destaque só aparece com a imagem já baixada e decodificada
  // (do guardado na TV isso leva milissegundos; com a internet lenta espera até PRELOAD_PRIMEIRO_MS e mostra assim mesmo).
  function mostrar(lista) {
    slides = lista;
    atual = 0;
    var meu = idCarga;
    preCarregar(slides[0], PRELOAD_PRIMEIRO_MS).then(function () {
      if (meu !== idCarga || slides !== lista) { return; }
      elBanner.classList.remove('vazio');
      elConteudo.classList.remove('troca');
      desenhar(slides[0]);
      aquecerSerie(slides[0]);
      reiniciarTimer();
      preCarregarProximo();
      if (onMudou) { onMudou(true); }
      setTimeout(function () { if (meu === idCarga) { preResolver(meu); } }, ESPERA_PRE_RESOLVER_MS);
    });
  }

  // ── Interface pública ─────────────────────────────────────────────
  // forcar: recarrega mesmo que já tenha carregado para esta conta.
  function carregar(forcar) {
    if (VLTV.config.BANNER_ATIVO === false) { return; }

    var s = VLTV.sessao.ler();
    var chave = s ? (s.modo + '|' + s.dns + '|' + s.user + '|' + s.m3u + (VLTV.parental.ehInfantil() ? '|infantil3' : '')) : '';
    if (!forcar && chave === chaveCarregada && slides.length > 0) { return; }
    chaveCarregada = chave;

    var meu = ++idCarga;
    slides = [];
    pendente = null;
    clearInterval(timer);
    timer = null;

    // 1) O que ficou guardado deste perfil aparece na hora. Só mostra a tela "VLTV PLAY" (vazia)
    //    quando não há nada guardado: assim, trocando de perfil, o banner anterior não some para um fundo preto.
    var guardado = lerCache(chave);
    if (guardado.length > 0) {
      mostrar(guardado);
    } else {
      elBanner.classList.add('vazio');
      if (onMudou) { onMudou(false); }
    }

    // 2) A rede busca a lista de hoje. Se já há banner na tela, a lista nova só entra na próxima troca de slide.
    // Top 10 da VPS é do catálogo inteiro: o perfil infantil usa só o que vem das categorias infantis.
    var inicio = (VLTV.m3u.ativo() || VLTV.parental.ehInfantil()) ? porPainel() : porVps().then(function (l) { return l.length >= 3 ? l : porPainel(); });
    inicio.catch(function () { return []; }).then(function (lista) {
      if (meu !== idCarga || lista.length === 0) { return; }
      herdar(lista, guardado);
      // Logo e fundo do TMDB de cada destaque chegam ANTES de entrarem na tela, para não trocar de
      // imagem na frente do usuário. Se demorar, entra sem eles.
      // Só o 1º destaque precisa estar pronto para o banner aparecer. Os outros continuam por trás (o objeto é o mesmo)
      // e, quando terminam, o banner guardado é atualizado com o logo e o fundo de todos.
      var prontos = lista.map(preparar);
      Promise.all(prontos).then(function () { if (meu === idCarga) { gravarCache(chave, lista); } });
      return Promise.race([
        prontos[0],
        new Promise(function (resolve) { setTimeout(resolve, ESPERA_PRIMEIRO_MS); })
      ]).then(function () { return lista; });
    }).then(function (lista) {
      if (!lista || meu !== idCarga) { return; }
      gravarCache(chave, lista);
      if (slides.length === 0) { mostrar(lista); } else { pendente = lista; }
      aquecerOutroPerfil(meu, s);
    });
  }

  // Estando no perfil infantil, deixa guardado também o banner do perfil comum (e as imagens dele já baixadas),
  // para a primeira troca de volta já aparecer pronta. O contrário (infantil estando no comum) precisa das regras
  // do perfil infantil, que só valem com ele ligado: esse fica guardado na primeira vez que o perfil infantil é aberto.
  function aquecerOutroPerfil(meu, sessao) {
    if (!sessao || !VLTV.parental.ehInfantil() || VLTV.m3u.ativo()) { return; }
    var chaveComum = sessao.modo + '|' + sessao.dns + '|' + sessao.user + '|' + sessao.m3u;
    if (lerCache(chaveComum).length > 0) { return; }
    setTimeout(function () {
      if (meu !== idCarga) { return; }
      porVps().then(function (l) {
        if (meu !== idCarga || l.length < 3) { return; }
        return Promise.race([
          Promise.all(l.map(preparar)),
          new Promise(function (resolve) { setTimeout(resolve, ESPERA_TMDB_MS); })
        ]).then(function () {
          if (meu !== idCarga) { return; }
          gravarCache(chaveComum, l);
          l.slice(0, 2).forEach(function (x) { preCarregar(x); });   // baixa as imagens dos 2 primeiros para o cache da TV
        });
      }).catch(function () { /* ignora */ });
    }, 8000);
  }

  function iniciar() { if (slides.length > 1) { reiniciarTimer(); } }
  function parar() { clearInterval(timer); timer = null; }
  function visivel() { return slides.length > 0; }

  function configurar(abrir, mudou) { abrirItem = abrir; onMudou = mudou; }

  VLTV.banner = {
    configurar: configurar,
    carregar: carregar,
    iniciar: iniciar,
    parar: parar,
    mover: mover,
    abrirAtual: abrirAtual,
    visivel: visivel
  };
})();
