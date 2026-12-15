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
// AUTOMÁTICO (config.js: PLACAR_AUTOMATICO + AOVIVO_URL): o painel só precisa de times, data e hora (Brasília). Não precisa mais ligar
// o "ao vivo" na mão: chegou a hora do jogo, o card passa sozinho para AO VIVO (só aparece se o placar estiver ativo no painel) e,
// durante o jogo, a TV pergunta à VPS (serviço vltv-aovivo, dados da ESPN) a cada ~20 s o placar e o minuto. Terminou: ENCERRADO.
// O "ao vivo" marcado à mão no painel continua valendo (força AO VIVO), exceto se a VPS disser que o jogo já acabou.
// Sem resposta da VPS: usa o relógio (ao vivo por até 3 h) e o placar digitado no painel, como sempre foi.
(function () {
  'use strict';

  var CHAVE_CFG = 'vltv_placar_cfg1';        // última configuração do painel (a Home já abre certa sem esperar a VPS)
  var CHAVE_ESCUDOS = 'vltv_escudos1';        // nome do time -> endereço do escudo ('' = não achou)
  var VALIDADE_ESCUDO_MS = 7 * 24 * 3600 * 1000;
  var INTERVALO_JOGO_MS = 6000;
  var INTERVALO_INTERCALAR_MS = 10000;
  var INTERVALO_CONSULTA_MS = 20000;          // de quanto em quanto tempo pergunta o placar à VPS
  var JANELA_ANTES_MS = 30 * 60 * 1000;       // começa a consultar 30 min antes do jogo
  var JANELA_DEPOIS_MS = 4 * 3600 * 1000;     // e para de consultar 4 h depois do início
  var DURACAO_JOGO_MS = 3 * 3600 * 1000;      // sem resposta da VPS: pelo relógio, fica AO VIVO por até 3 h
  var ATRASO_INICIO_MS = 15 * 60 * 1000;      // a VPS ainda diz "não começou" 15 min depois da hora: mostra ATRASADO
  var RESPOSTA_VELHA_MS = 2 * 60 * 1000;      // resposta da VPS com mais de 2 min: o minuto não é mais confiável
  var BRT_MS = -3 * 3600 * 1000;              // Brasília (sem horário de verão)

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

  // ── Ao vivo automático ────────────────────────────────────────────
  var desvioRelogio = 0;      // relógio do servidor - relógio da TV (a TV pode estar com a hora errada)
  var servico = {};           // chave do jogo -> { r: resposta da VPS, t: quando chegou (relógio da TV) }
  var consultando = {};

  function agora() { return new Date().getTime() + desvioRelogio; }
  function automatico() { var c = VLTV.config || {}; return c.PLACAR_AUTOMATICO !== false && !!c.AOVIVO_URL; }

  // Data (06/12, 06/12/2026, 2026-12-06, hoje, amanhã; vazio = hoje) + hora (21:30 ou 21h30) de Brasília -> instante em ms. 0 = não deu para entender.
  function inicioDoJogo(j) {
    var mh = texto(j.time).match(/(\d{1,2})\s*[:hH]\s*(\d{2})?/);
    if (!mh) { return 0; }
    var hh = parseInt(mh[1], 10), mm = mh[2] ? parseInt(mh[2], 10) : 0;
    if (hh > 23 || mm > 59) { return 0; }
    var d = texto(j.date).toLowerCase();
    var b = new Date(agora() + BRT_MS);
    var ano = b.getUTCFullYear(), mes = b.getUTCMonth() + 1, dia = b.getUTCDate();
    var somarDias = 0, semAno = false, m;
    if ((m = d.match(/(\d{4})-(\d{1,2})-(\d{1,2})/))) { ano = +m[1]; mes = +m[2]; dia = +m[3]; }
    else if ((m = d.match(/(\d{1,2})\s*\/\s*(\d{1,2})(?:\s*\/\s*(\d{2,4}))?/))) {
      dia = +m[1]; mes = +m[2];
      if (m[3]) { ano = +m[3]; if (ano < 100) { ano += 2000; } } else { semAno = true; }
    }
    else if (/amanh/.test(d)) { somarDias = 1; }
    else if (d !== '' && !/hoje/.test(d)) { return 0; }
    if (mes < 1 || mes > 12 || dia < 1 || dia > 31) { return 0; }
    var ms = Date.UTC(ano, mes - 1, dia + somarDias, hh + 3, mm);       // Brasília = UTC-3
    if (semAno && ms < agora() - 180 * 24 * 3600 * 1000) { ms = Date.UTC(ano + 1, mes - 1, dia, hh + 3, mm); }   // "02/01" visto em dezembro = ano que vem
    return ms;
  }

  function chaveJogo(j, ini) { return normalizar(j.team_home) + '|' + normalizar(j.team_away) + '|' + ini; }

  // Estado do jogo agora, juntando o painel, o relógio e a resposta da VPS.
  function situacao(j) {
    var ini = inicioDoJogo(j);
    var n = agora();
    var s = ini ? servico[chaveJogo(j, ini)] : null;
    var r = (s && s.r && s.r.achou) ? s.r : null;
    var velha = !!s && (new Date().getTime() - s.t > RESPOSTA_VELHA_MS);
    var out = { vivo: false, rotulo: 'EM BREVE', minuto: '', placar: formatarPlacar(j.score), ini: ini };
    var placarVps = (r && typeof r.placar_casa === 'number' && typeof r.placar_fora === 'number') ? formatarPlacar(r.placar_casa + 'x' + r.placar_fora) : '';

    if (r) {
      if (r.estado === 'in') {
        out.vivo = true; out.placar = placarVps || out.placar; out.minuto = velha ? '' : texto(r.aviso || r.minuto);
      } else if (r.estado === 'post') {
        out.rotulo = 'ENCERRADO'; out.placar = placarVps || out.placar;       // vale mesmo com o "ao vivo" esquecido ligado no painel
      } else if (r.estado === 'adiado') {
        out.rotulo = 'ADIADO'; out.placar = '';
      } else if (r.aviso) {
        out.rotulo = texto(r.aviso).toUpperCase();
      } else if (j.is_live || (ini && n >= ini && n < ini + ATRASO_INICIO_MS)) {
        out.vivo = true;                                                       // a hora chegou e a ESPN ainda vai marcar o início
      } else if (ini && n >= ini + ATRASO_INICIO_MS && n < ini + DURACAO_JOGO_MS) {
        out.rotulo = 'ATRASADO';
      }
      return out;
    }
    // Sem resposta da VPS (fora do ar, jogo que a ESPN não tem, ou ainda não perguntou): painel + relógio.
    if (j.is_live) { out.vivo = true; }
    else if (ini && n >= ini && n < ini + DURACAO_JOGO_MS) { out.vivo = true; }
    else if (ini && n >= ini + DURACAO_JOGO_MS) { out.rotulo = 'ENCERRADO'; }
    return out;
  }

  function consultar(j) {
    if (!automatico()) { return; }
    var ini = inicioDoJogo(j);
    if (!ini) { return; }
    var n = agora();
    if (n < ini - JANELA_ANTES_MS || n > ini + JANELA_DEPOIS_MS) { return; }
    var chave = chaveJogo(j, ini);
    var s = servico[chave];
    if (consultando[chave] || (s && new Date().getTime() - s.t < INTERVALO_CONSULTA_MS - 5000)) { return; }
    consultando[chave] = true;
    var url = VLTV.config.AOVIVO_URL + '?casa=' + encodeURIComponent(j.team_home) + '&fora=' + encodeURIComponent(j.team_away) + '&inicio=' + ini;
    VLTV.http.fetchComTimeout(url, 6000).then(function (resp) {
      return resp.ok ? resp.json() : null;
    }).then(function (r) {
      consultando[chave] = false;
      if (!r) { return; }                                                      // falhou: fica com o último estado
      if (r.agora) { desvioRelogio = r.agora - new Date().getTime(); }
      servico[chave] = { r: r, t: new Date().getTime() };
      redesenharStatus();
    }, function () { consultando[chave] = false; });
  }

  function homeVisivel() { return !elTela.classList.contains('escondida'); }

  // Roda a cada 20 s (e quando a Home abre): pergunta à VPS e reavalia o relógio (chegou a hora do jogo -> AO VIVO).
  function ciclo() {
    if (!cfg.ativo || !cfg.jogos.length || cfg.modo === 'destaque' || infantil() || !homeVisivel()) { return; }
    for (var i = 0; i < cfg.jogos.length; i++) { consultar(cfg.jogos[i]); }
    redesenharStatus();
  }

  function redesenharStatus() {
    var j = cfg.jogos[indiceJogo];
    if (j) { desenharStatus(j); }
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

  // Etiqueta (campeonato + AO VIVO/minuto/ENCERRADO) e placar do meio. Só isso muda durante o jogo, então tem função própria:
  // a cada atualização da VPS não se mexe nos escudos (não pisca).
  function desenharStatus(j) {
    var sit = situacao(j);
    elEtiqueta.innerHTML = '';
    var comp = document.createElement('span');
    comp.className = 'pl-comp';
    comp.textContent = '⚽  ' + (j.competition || 'Futebol');
    var st = document.createElement('span');
    st.className = 'pl-status' + (sit.vivo ? ' vivo' : '');
    st.textContent = sit.vivo ? ('AO VIVO' + (sit.minuto ? '  ·  ' + sit.minuto : '')) : sit.rotulo;
    elEtiqueta.appendChild(comp);
    elEtiqueta.appendChild(st);

    var chave = chaveJogo(j, sit.ini);
    var antes = elCentro.getAttribute('data-jogo') === chave ? elCentro.textContent : '';
    var novoTexto = sit.placar || (sit.vivo ? '×' : (sit.rotulo === 'ENCERRADO' || sit.rotulo === 'ADIADO' ? '×' : (j.time || '×')));
    elCentro.textContent = novoTexto;
    elCentro.setAttribute('data-jogo', chave);
    elCentro.classList.toggle('pl-centro-placar', !!sit.placar);
    // Mudou o placar durante o jogo: o número dá uma "pulada" por alguns segundos (gol!).
    if (sit.vivo && sit.placar && antes && antes !== novoTexto && /\d/.test(antes)) {
      elCentro.classList.add('pl-gol');
      clearTimeout(timerGol);
      timerGol = setTimeout(function () { elCentro.classList.remove('pl-gol'); }, 3000);
    }
  }
  var timerGol = null;

  function desenharJogo() {
    var j = cfg.jogos[indiceJogo];
    if (!j) { return; }
    desenharLado(lado.casa, j.team_home);
    desenharLado(lado.fora, j.team_away);
    desenharStatus(j);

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
    ciclo();
  }

  setInterval(ciclo, INTERVALO_CONSULTA_MS);

  // Para conferir no console/diagnóstico o que a TV entendeu de cada jogo.
  function diagnostico() {
    var out = [];
    for (var i = 0; i < cfg.jogos.length; i++) {
      var j = cfg.jogos[i], sit = situacao(j), s = servico[chaveJogo(j, sit.ini)];
      out.push(j.team_home + ' x ' + j.team_away + ' | início: ' + (sit.ini ? new Date(sit.ini + BRT_MS).toISOString().replace('T', ' ').slice(0, 16) + ' (Brasília)' : 'não entendi data/hora') +
        ' | mostra: ' + (sit.vivo ? 'AO VIVO ' + sit.minuto : sit.rotulo) + ' ' + sit.placar + ' | VPS: ' + (s ? (s.r.achou ? s.r.estado + ' ' + s.r.placar_casa + 'x' + s.r.placar_fora : 'não achou o jogo') : 'sem resposta'));
    }
    return out;
  }

  function visivel() { return !elCard.classList.contains('escondida'); }
  function configurar(fn) { abrirAoVivo = fn; }
  function abrir() { if (abrirAoVivo) { abrirAoVivo(); } }

  elCard.addEventListener('click', abrir);

  VLTV.placar = { atualizar: atualizar, layout: layout, visivel: visivel, configurar: configurar, abrir: abrir, diagnostico: diagnostico };
})();
