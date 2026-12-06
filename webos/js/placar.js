// VLTV Play - webOS/Tizen | Placar de jogos: card de futebol no mesmo espaço do "Destaque da semana" (à direita do banner).
// Quem manda é o painel ADM > Banners da Home (campos de /lg/config):
//   placar_ativo  "true" | "false"
//   placar_jogos  lista JSON: [{ competition, team_home, team_away, date, time, channel, score, is_live, image_url }]
//   banner_modo   "ambos" | "destaque" | "placar" | "intercalar"
// Na TV o espaço da direita só cabe um card: com destaque e placar ligados ("ambos" ou "intercalar"),
// os dois se revezam a cada 10 s, com fade suave (mesmo tamanho, sem pulo). Com mais de um jogo, o card troca de jogo a cada 6 s.
// Os escudos vêm da cópia reduzida que a VPS guarda (config.js: ESCUDOS_URL); se a VPS não tiver, a TV busca sozinha na
// Wikipédia pelo nome do time (mesma lista do app Android + busca para times fora dela).
// Apertar OK no card abre a TV ao vivo.
(function () {
  'use strict';

  var CHAVE_CFG = 'vltv_placar_cfg1';        // última configuração do painel (a Home já abre certa sem esperar a VPS)
  var CHAVE_ESCUDOS = 'vltv_escudos1';        // nome do time -> endereço do escudo ('' = não achou)
  var VALIDADE_ESCUDO_MS = 7 * 24 * 3600 * 1000;
  var INTERVALO_JOGO_MS = 6000;
  var INTERVALO_INTERCALAR_MS = 10000;

  function $(id) { return document.getElementById(id); }

  var elTela = $('tela-home');
  var elDestaque = $('destaque');
  var elCard = $('placar');
  var elFundo = $('pl-fundo');
  var elEtiqueta = $('pl-etiqueta');
  var elCentro = $('pl-centro');
  var elQuando = $('pl-quando');
  var elCanal = $('pl-canal');
  var elPontos = $('pl-pontos');
  var lado = {
    casa: { img: $('pl-escudo-casa'), sigla: $('pl-sigla-casa'), nome: $('pl-nome-casa') },
    fora: { img: $('pl-escudo-fora'), sigla: $('pl-sigla-fora'), nome: $('pl-nome-fora') }
  };

  var cfg = { ativo: false, modo: 'ambos', jogos: [], assinatura: '' };
  var indiceJogo = 0;
  var timerJogo = null;
  var timerIntercalar = null;
  var vezDoPlacar = true;      // a sequência começa pelo jogo A
  var abrirAoVivo = null;

  // ── Configuração ──────────────────────────────────────────────────
  function verdadeiro(v) { return v === true || v === 1 || v === '1' || v === 'true'; }
  function texto(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, ''); }

  function normalizarJogo(j) {
    j = j || {};
    return {
      competition: texto(j.competition), team_home: texto(j.team_home), team_away: texto(j.team_away),
      date: texto(j.date), time: texto(j.time), channel: texto(j.channel), score: texto(j.score),
      image_url: texto(j.image_url), is_live: verdadeiro(j.is_live)
    };
  }

  function lerJogos(bruto) {
    var l = bruto;
    if (typeof l === 'string') { try { l = JSON.parse(l || '[]'); } catch (e) { l = []; } }
    if (!l || typeof l.length !== 'number') { return []; }
    var out = [];
    for (var i = 0; i < l.length; i++) {
      var j = normalizarJogo(l[i]);
      if (j.team_home && j.team_away) { out.push(j); }
    }
    return out;
  }

  function modoCerto(m) {
    m = String(m || '').toLowerCase();
    return (m === 'destaque' || m === 'placar' || m === 'intercalar') ? m : 'ambos';
  }

  function lerCfg() {
    var v = VLTV.visual || {};
    var c;
    if (v.placar_ativo !== undefined && v.placar_ativo !== null) {
      c = { ativo: verdadeiro(v.placar_ativo), modo: modoCerto(v.banner_modo), jogos: lerJogos(v.placar_jogos) };
      try { localStorage.setItem(CHAVE_CFG, JSON.stringify(c)); } catch (e) { /* ignora */ }
    } else {
      try { c = JSON.parse(localStorage.getItem(CHAVE_CFG) || 'null'); } catch (e) { c = null; }
      if (!c) { c = { ativo: false, modo: modoCerto(v.banner_modo), jogos: [] }; }
      c.jogos = lerJogos(c.jogos);
      c.modo = modoCerto(v.banner_modo !== undefined ? v.banner_modo : c.modo);
    }
    c.assinatura = JSON.stringify(c.jogos);
    return c;
  }

  function infantil() { try { return !!(VLTV.parental && VLTV.parental.ehInfantil()); } catch (e) { return false; } }
  function placarPronto() { return cfg.ativo && cfg.jogos.length > 0 && cfg.modo !== 'destaque' && !infantil(); }
  function destaquePronto() { return !!(VLTV.destaque && VLTV.destaque.pronto && VLTV.destaque.pronto()) && cfg.modo !== 'placar'; }

  // ── Escudos (Wikipédia) ───────────────────────────────────────────
  // Mesmo mapa do app Android (EscudoHelper.kt): nome do time -> artigo da Wikipédia em português.
  var ARTIGOS = {
    'palmeiras': 'Sociedade Esportiva Palmeiras', 'flamengo': 'Clube de Regatas do Flamengo', 'cruzeiro': 'Cruzeiro Esporte Clube',
    'botafogo': 'Botafogo de Futebol e Regatas', 'fluminense': 'Fluminense Football Club', 'sao paulo': 'São Paulo Futebol Clube',
    'bragantino': 'Red Bull Bragantino', 'red bull bragantino': 'Red Bull Bragantino', 'corinthians': 'Sport Club Corinthians Paulista',
    'gremio': 'Grêmio Foot-Ball Porto Alegrense', 'vasco': 'Club de Regatas Vasco da Gama', 'vasco da gama': 'Club de Regatas Vasco da Gama',
    'atletico mineiro': 'Clube Atlético Mineiro', 'atletico-mg': 'Clube Atlético Mineiro', 'internacional': 'Sport Club Internacional',
    'santos': 'Santos Futebol Clube', 'bahia': 'Esporte Clube Bahia', 'vitoria': 'Esporte Clube Vitória', 'mirassol': 'Mirassol Futebol Clube',
    'coritiba': 'Coritiba Foot Ball Club', 'athletico-pr': 'Club Athletico Paranaense', 'athletico paranaense': 'Club Athletico Paranaense',
    'chapecoense': 'Associação Chapecoense de Futebol', 'remo': 'Clube do Remo', 'sport': 'Sport Club do Recife', 'sport recife': 'Sport Club do Recife',
    'juventude': 'Esporte Clube Juventude', 'fortaleza': 'Fortaleza Esporte Clube', 'ceara': 'Ceará Sporting Club', 'goias': 'Goiás Esporte Clube',
    'ponte preta': 'Associação Atlética Ponte Preta', 'nautico': 'Clube Náutico Capibaribe', 'londrina': 'Londrina Esporte Clube',
    'sao bernardo': 'São Bernardo Futebol Clube', 'crb': 'Clube de Regatas Brasil', 'america mineiro': 'América Futebol Clube (Belo Horizonte)',
    'america-mg': 'América Futebol Clube (Belo Horizonte)', 'avai': 'Avaí Futebol Clube', 'botafogo-sp': 'Botafogo Futebol Clube (Ribeirão Preto)',
    'operario-pr': 'Operário Ferroviário Esporte Clube', 'novorizontino': 'Grêmio Novorizontino', 'athletic club': 'Athletic Club (Minas Gerais)',
    'amazonas': 'Amazonas Futebol Clube', 'volta redonda': 'Volta Redonda Futebol Clube', 'vila nova': 'Vila Nova Futebol Clube',
    'cuiaba': 'Cuiabá Esporte Clube', 'criciuma': 'Criciúma Esporte Clube', 'atletico-go': 'Atlético Clube Goianiense',
    'atletico goianiense': 'Atlético Clube Goianiense', 'paysandu': 'Paysandu Sport Club', 'ferroviaria': 'Associação Ferroviária de Esportes',
    'csa': 'Centro Sportivo Alagoano', 'abc': 'ABC Futebol Clube', 'confianca': 'Associação Desportiva Confiança',
    'river plate': 'Club Atlético River Plate', 'boca juniors': 'Club Atlético Boca Juniors', 'racing': 'Racing Club',
    'independiente': 'Club Atlético Independiente', 'san lorenzo': 'Club Atlético San Lorenzo de Almagro', 'velez sarsfield': 'Club Atlético Vélez Sarsfield',
    'estudiantes': 'Club Estudiantes de La Plata', 'talleres': 'Club Atlético Talleres', 'penarol': 'Club Atlético Peñarol',
    'nacional': 'Club Nacional de Football', 'colo-colo': 'Club Social y Deportivo Colo-Colo', 'universidad de chile': 'Club Universidad de Chile',
    'universidad catolica': 'Club Deportivo Universidad Católica', 'libertad': 'Club Libertad', 'cerro porteno': 'Club Cerro Porteño',
    'olimpia': 'Club Olimpia', 'the strongest': 'Club The Strongest', 'bolivar': 'Club Bolívar', 'emelec': 'Club Sport Emelec',
    'barcelona sc': 'Barcelona Sporting Club', 'liga de quito': 'Liga Deportiva Universitaria de Quito', 'millonarios': 'Millonarios Fútbol Club',
    'atletico nacional': 'Atlético Nacional', 'junior barranquilla': 'Club Deportivo Popular Junior', 'sporting cristal': 'Club Sporting Cristal',
    'alianza lima': 'Club Alianza Lima', 'rosario central': 'Club Atlético Rosario Central', 'independiente del valle': 'Independiente del Valle',
    'cusco': 'Cusco Fútbol Club', 'universitario': 'Club Universitario de Deportes', 'carabobo': 'Carabobo Fútbol Club',
    'deportivo la guaira': 'Deportivo La Guaira', 'platense': 'Club Atlético Platense', 'coquimbo unido': 'Club de Deportes Coquimbo Unido',
    'independiente santa fe': 'Independiente Santa Fe', 'santa fe': 'Independiente Santa Fe', 'deportes tolima': 'Deportes Tolima',
    'independiente medellin': 'Independiente Medellín', "o'higgins": "Club Deportivo O'Higgins", 'ohiggins': "Club Deportivo O'Higgins",
    'universidad central': 'Universidad Central Fútbol Club'
  };

  function normalizar(n) {
    return String(n || '').toLowerCase().replace(/^\s+|\s+$/g, '')
      .replace(/[áàâã]/g, 'a').replace(/[éê]/g, 'e').replace(/í/g, 'i').replace(/[óôõ]/g, 'o').replace(/ú/g, 'u').replace(/ç/g, 'c');
  }

  function artigoDoMapa(chave) {
    if (ARTIGOS[chave]) { return ARTIGOS[chave]; }
    for (var k in ARTIGOS) {
      if (ARTIGOS.hasOwnProperty(k) && (chave.indexOf(k) !== -1 || k.indexOf(chave) !== -1)) { return ARTIGOS[k]; }
    }
    return '';
  }

  var memoria = null;
  function lerEscudos() {
    if (memoria) { return memoria; }
    try { memoria = JSON.parse(localStorage.getItem(CHAVE_ESCUDOS) || '{}') || {}; } catch (e) { memoria = {}; }
    return memoria;
  }
  function gravarEscudo(chave, url) {
    var m = lerEscudos();
    m[chave] = { u: url || '', t: new Date().getTime() };
    try { localStorage.setItem(CHAVE_ESCUDOS, JSON.stringify(m)); } catch (e) { /* ignora */ }
  }

  function buscarJson(url) {
    var temporizador;
    var limite = new Promise(function (_, rej) { temporizador = setTimeout(function () { rej(new Error('tempo')); }, 8000); });
    return Promise.race([fetch(url), limite]).then(function (r) {
      clearTimeout(temporizador);
      if (!r.ok) { throw new Error('http ' + r.status); }
      return r.json();
    });
  }

  function imagemDoArtigo(artigo) {
    var url = 'https://pt.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(artigo.replace(/ /g, '_'));
    return buscarJson(url).then(function (j) {
      return (j && j.thumbnail && j.thumbnail.source) ? j.thumbnail.source : '';
    });
  }

  // Time fora do mapa: procura na Wikipédia e só aceita artigo de clube de futebol.
  function artigoPorBusca(nome) {
    var url = 'https://pt.wikipedia.org/w/rest.php/v1/search/page?limit=5&q=' + encodeURIComponent(nome + ' futebol clube');
    return buscarJson(url).then(function (j) {
      var paginas = (j && j.pages) || [];
      for (var i = 0; i < paginas.length; i++) {
        var p = paginas[i];
        var desc = normalizar(p.description || '');
        var tit = normalizar(p.title || '');
        var ehClube = /futebol|clube|club|football|soccer/.test(desc) || /clube|club|futebol|football|f\.c\.|sporting|esporte/.test(tit);
        if (ehClube && p.thumbnail) { return p.title; }
      }
      return '';
    });
  }

  var pedidos = {};
  function escudo(nome) {
    var chave = normalizar(nome);
    if (!chave) { return Promise.resolve(''); }
    var g = lerEscudos()[chave];
    if (g && (g.u || new Date().getTime() - g.t < VALIDADE_ESCUDO_MS)) { return Promise.resolve(g.u); }
    if (pedidos[chave]) { return pedidos[chave]; }
    var artigo = artigoDoMapa(chave);
    var p = (artigo ? Promise.resolve(artigo) : artigoPorBusca(nome)).then(function (a) {
      return a ? imagemDoArtigo(a) : '';
    }).then(function (u) {
      gravarEscudo(chave, u);
      return u;
    }, function () { return ''; });   // sem internet: não grava "não achou", tenta de novo depois
    pedidos[chave] = p;
    p.then(function () { delete pedidos[chave]; });
    return p;
  }

  // Cópia do escudo na VPS (serviço vltv-escudos): pequena e sempre no ar. Se falhou há pouco, nem tenta (10 min).
  var vpsFalhou = {};
  function urlEscudoVps(nome) {
    var base = VLTV.config && VLTV.config.ESCUDOS_URL;
    var chave = normalizar(nome);
    if (!base || !chave) { return ''; }
    var f = vpsFalhou[chave];
    if (f && new Date().getTime() - f < 10 * 60 * 1000) { return ''; }
    return base + '?n=' + encodeURIComponent(texto(nome));
  }

  // ── Desenho ───────────────────────────────────────────────────────
  function sigla(nome) {
    var partes = texto(nome).split(' ');
    var s = partes.length > 1 ? partes[0].charAt(0) + partes[partes.length - 1].charAt(0) : texto(nome).slice(0, 3);
    return s.toUpperCase();
  }

  function corDoNome(nome) {
    var h = 0, s = normalizar(nome);
    for (var i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) % 360; }
    return 'hsl(' + h + ', 55%, 38%)';
  }

  function formatarPlacar(bruto) {
    var m = texto(bruto).match(/^(\d{1,2})\s*[xX×:\-]\s*(\d{1,2})$/);
    return m ? (m[1] + ' × ' + m[2]) : '';
  }

  function desenharLado(l, nome) {
    l.nome.textContent = nome;
    l.sigla.textContent = sigla(nome);
    l.sigla.style.background = corDoNome(nome);
    l.sigla.classList.remove('escondida');
    l.img.classList.add('escondida');
    l.img.removeAttribute('src');
    var meu = nome;
    function mostrar(u, aoFalhar) {
      l.img.onload = function () {
        if (l.nome.textContent !== meu) { return; }
        l.img.classList.remove('escondida');
        l.sigla.classList.add('escondida');
      };
      l.img.onerror = function () {
        l.img.classList.add('escondida');
        if (aoFalhar && l.nome.textContent === meu) { aoFalhar(); }
      };
      l.img.src = u;
    }
    // Plano B: o caminho antigo (Wikipédia direto, com cache da TV).
    function planoB() {
      escudo(nome).then(function (u) {
        if (!u || l.nome.textContent !== meu) { return; }
        mostrar(u, null);
      });
    }
    // 1º a cópia da VPS. Se ela não tiver (ou estiver fora do ar), cai no plano B e não insiste por 10 minutos.
    var vps = urlEscudoVps(nome);
    if (vps) { mostrar(vps, function () { vpsFalhou[normalizar(nome)] = new Date().getTime(); planoB(); }); }
    else { planoB(); }
  }

  function desenharJogo() {
    var j = cfg.jogos[indiceJogo];
    if (!j) { return; }
    var status = j.is_live ? 'AO VIVO' : 'EM BREVE';
    elEtiqueta.innerHTML = '';
    var comp = document.createElement('span');
    comp.className = 'pl-comp';
    comp.textContent = '⚽  ' + (j.competition || 'Futebol');
    var st = document.createElement('span');
    st.className = 'pl-status' + (j.is_live ? ' vivo' : '');
    st.textContent = status;
    elEtiqueta.appendChild(comp);
    elEtiqueta.appendChild(st);

    desenharLado(lado.casa, j.team_home);
    desenharLado(lado.fora, j.team_away);

    var placar = formatarPlacar(j.score);
    elCentro.textContent = placar || (j.is_live ? '×' : (j.time || '×'));
    elCentro.classList.toggle('pl-centro-placar', !!placar);

    var quando = [];
    if (j.date) { quando.push(j.date); }
    if (j.time) { quando.push(j.time + ' (Brasília)'); }
    elQuando.textContent = quando.join('   •   ');
    elQuando.classList.toggle('escondida', quando.length === 0);
    elCanal.textContent = j.channel ? '📺  ' + j.channel : '';
    elCanal.classList.toggle('escondida', !j.channel);

    elCard.classList.toggle('com-imagem', !!j.image_url);
    elFundo.style.backgroundImage = j.image_url ? 'url("' + j.image_url.replace(/"/g, '%22') + '")' : '';

    // Bolinhas: uma por jogo.
    elPontos.innerHTML = '';
    if (cfg.jogos.length > 1) {
      for (var i = 0; i < cfg.jogos.length; i++) {
        var p = document.createElement('span');
        p.className = 'bn-ponto' + (i === indiceJogo ? ' sel' : '');
        elPontos.appendChild(p);
      }
    }
  }

  // Só o placar na tela (sem destaque): o conteúdo some e volta devagar em vez de trocar de repente.
  var timerSuaveJogo = null;
  function trocarJogoSuave() {
    var conteudo = elCard.querySelector('.pl-conteudo');
    if (!conteudo) { desenharJogo(); return; }
    clearTimeout(timerSuaveJogo);
    conteudo.classList.add('pl-trocando');
    timerSuaveJogo = setTimeout(function () {
      desenharJogo();
      conteudo.classList.remove('pl-trocando');
    }, 320);
  }

  function pararRotacaoJogos() { clearInterval(timerJogo); timerJogo = null; }
  function iniciarRotacaoJogos() {
    pararRotacaoJogos();
    if (cfg.jogos.length < 2) { return; }
    timerJogo = setInterval(function () {
      if (elCard.classList.contains('escondida')) { return; }
      if (destaquePronto() && placarPronto()) { return; }   // revezando com o destaque: a sequência avança o jogo
      indiceJogo = (indiceJogo + 1) % cfg.jogos.length;
      trocarJogoSuave();
    }, INTERVALO_JOGO_MS);
  }

  // ── Quem aparece no espaço da direita ─────────────────────────────
  function cardFocado() { var a = document.activeElement; return a === elCard || a === elDestaque; }

  function pararIntercalar() { clearInterval(timerIntercalar); timerIntercalar = null; }
  function iniciarIntercalar() {
    if (timerIntercalar) { return; }
    timerIntercalar = setInterval(function () {
      if (cardFocado()) { return; }       // o controle está no card: não troca debaixo dele
      vezDoPlacar = !vezDoPlacar;
      // Sequência: jogo A → destaque → jogo B → destaque → jogo C → ...
      // O jogo seguinte só é preparado DEPOIS que o placar saiu da tela (ver trocarSuave).
      layout();
    }, INTERVALO_INTERCALAR_MS);
  }

  // Troca suave entre destaque e placar (cross-fade). Os dois cards têm o MESMO tamanho (676 x 610):
  // o que entra é colocado POR CIMA do que sai, no mesmo lugar, e vai aparecendo (opacidade 0 -> 1) enquanto
  // o de baixo continua inteiro. Assim nunca há um instante com a tela "vazia" no meio da troca, e nada pula.
  var DURACAO_TROCA_MS = 900;
  var trocando = false;

  function soltarSobreposicao(el) {
    el.classList.remove('ds-sobre');
    el.style.left = ''; el.style.top = ''; el.style.margin = '';
  }

  function trocarSuave(sai, entra) {
    trocando = true;
    var focoNoQueSai = document.activeElement === sai;
    var saiaOPlacar = (sai === elCard);

    // 1) o que entra fica por cima do que sai, começando invisível (sem transição)
    entra.classList.add('ds-antes');
    entra.classList.add('ds-sobre');
    entra.style.margin = '0';
    entra.style.left = sai.offsetLeft + 'px';
    entra.style.top = sai.offsetTop + 'px';
    entra.classList.remove('escondida');
    void entra.offsetWidth;                          // o navegador registra o ponto de partida...
    entra.classList.remove('ds-antes');              // ...e a transição leva a opacidade de 0 -> 1
    elTela.classList.add('com-destaque');

    // 2) ao fim do cross-fade: o de baixo some, o de cima vira o card normal da linha
    setTimeout(function () {
      sai.classList.add('escondida');
      soltarSobreposicao(entra);
      if (focoNoQueSai) { entra.focus(); }
      // O placar acabou de sair da tela: agora sim prepara o PRÓXIMO jogo (jogo A → destaque → jogo B...).
      if (saiaOPlacar && cfg.jogos.length > 1) {
        indiceJogo = (indiceJogo + 1) % cfg.jogos.length;
        desenharJogo();
      }
      trocando = false;
      layout();                                      // se algo mudou no meio da troca, acerta agora
    }, DURACAO_TROCA_MS + 60);
  }

  function layout() {
    if (trocando) { return; }                        // a troca em andamento chama layout() de novo ao terminar
    var d = destaquePronto();
    var p = placarPronto();
    if (d && p) { iniciarIntercalar(); } else { pararIntercalar(); vezDoPlacar = p; }
    var mostraD = d && (!p || !vezDoPlacar);
    var mostraP = p && (!d || vezDoPlacar);
    var temD = !elDestaque.classList.contains('escondida');
    var temP = !elCard.classList.contains('escondida');

    // Um card está na tela e o outro vai entrar no lugar dele: troca com fade em vez de cortar seco.
    if (temD && !temP && mostraP && !mostraD) { trocarSuave(elDestaque, elCard); return; }
    if (temP && !temD && mostraD && !mostraP) { trocarSuave(elCard, elDestaque); return; }

    var focoNoDestaque = document.activeElement === elDestaque;
    var focoNoPlacar = document.activeElement === elCard;

    elDestaque.classList.toggle('escondida', !mostraD);
    elCard.classList.toggle('escondida', !mostraP);
    elTela.classList.toggle('com-destaque', mostraD || mostraP);

    // O card que estava com o foco sumiu: o foco passa para o outro (ou para o banner/cartões).
    if ((focoNoDestaque && !mostraD) || (focoNoPlacar && !mostraP)) {
      var alvo = mostraP ? elCard : mostraD ? elDestaque : null;
      if (!alvo) {
        var banner = $('banner');
        var series = $('tile-series');
        alvo = (banner && VLTV.banner && VLTV.banner.visivel && VLTV.banner.visivel()) ? banner : (series && !series.disabled ? series : $('tile-live'));
      }
      if (alvo) { alvo.focus(); }
    }
  }

  // ── Interface pública ─────────────────────────────────────────────
  function atualizar() {
    var novo = lerCfg();
    var mudouJogos = novo.assinatura !== cfg.assinatura;
    cfg = novo;
    if (mudouJogos) {
      indiceJogo = 0;
      if (cfg.jogos.length) { desenharJogo(); iniciarRotacaoJogos(); } else { pararRotacaoJogos(); }
    }
    layout();
  }

  function visivel() { return !elCard.classList.contains('escondida'); }
  function configurar(fn) { abrirAoVivo = fn; }
  function abrir() { if (abrirAoVivo) { abrirAoVivo(); } }

  elCard.addEventListener('click', abrir);

  VLTV.placar = { atualizar: atualizar, layout: layout, visivel: visivel, configurar: configurar, abrir: abrir };
})();
