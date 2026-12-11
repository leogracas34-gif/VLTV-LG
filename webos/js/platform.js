// VLTV Play - webOS | Detecta o modelo/ano da TV e decide se é compatível.
// Usa o PalmSystem (interno do webOS) e o User-Agent, sem biblioteca extra.
(function () {
  'use strict';

  function lerDeviceInfo() {
    try {
      if (window.PalmSystem && window.PalmSystem.deviceInfo) {
        return JSON.parse(window.PalmSystem.deviceInfo);
      }
    } catch (e) { /* segue sem deviceInfo */ }
    return null;
  }

  function numero(texto, regex) {
    var m = regex.exec(texto || '');
    return m ? parseInt(m[1], 10) : null;
  }

  function detectar() {
    var cfg = VLTV.config;
    var ua = navigator.userAgent || '';
    var info = lerDeviceInfo();

    var ehTV = !!window.PalmSystem || /Web0S|webOS/i.test(ua);
    var ano = numero(ua, /webOS\.TV-(\d{4})/i);
    var chrome = numero(ua, /Chrome\/(\d+)/i);
    var sdk = info ? numero(String(info.sdkVersion || ''), /^(\d+)/) : null;
    var modelo = info && info.modelName ? String(info.modelName) : '';

    var compativel = true;
    var motivo = '';

    if (ehTV) {
      // Ordem: ano da TV, depois versão do webOS, depois versão do navegador.
      if (ano !== null) {
        compativel = ano >= cfg.MIN_WEBOS_YEAR;
      } else if (sdk !== null) {
        compativel = sdk >= cfg.MIN_WEBOS_SDK;
      } else if (chrome !== null) {
        compativel = chrome >= cfg.MIN_CHROME;
      }
      if (!compativel) {
        motivo = 'O VLTV Play funciona em TVs LG de ' + cfg.MIN_WEBOS_YEAR +
                 ' em diante (webOS ' + cfg.MIN_WEBOS_SDK + ' ou mais novo). ' +
                 'Detectado: ano ' + (ano !== null ? ano : '?') +
                 ', webOS ' + (sdk !== null ? sdk : '?') +
                 ', Chrome ' + (chrome !== null ? chrome : '?') + '.';
      }
    }

    var partes = [];
    if (!ehTV) {
      partes.push('Navegador (modo de teste)');
    } else {
      partes.push(modelo || 'TV LG');
      if (sdk !== null) { partes.push('webOS ' + sdk); }
      if (ano !== null) { partes.push(String(ano)); }
      if (chrome !== null) { partes.push('Chrome ' + chrome); }
    }

    return {
      ehTV: ehTV,
      ano: ano,
      sdk: sdk,
      chrome: chrome,
      marca: ehTV ? 'LG' : '',
      modelo: modelo,
      compativel: compativel,
      motivo: motivo,
      descricao: partes.join(' | ')
    };
  }

  // Rola o item para dentro da área visível (scrollIntoView com opções só existe no Chrome 61+).
  VLTV.rolar = function (el) {
    if (!el) { return; }
    if (el.scrollIntoViewIfNeeded) { el.scrollIntoViewIfNeeded(false); }
    else { el.scrollIntoView(false); }
  };

  // ── Cursor e roda do controle (Magic Remote) ─────────────────────
  // VLTV.cursor.andou(e): o cursor andou de verdade? Ignora o tremido da mão, a lista rolando por baixo
  // dele e o leve movimento que o controle faz ao apertar um botão (ex.: Voltar com o cursor sobre uma capa).
  // Depois de apertar qualquer tecla, o app entra em "modo teclado": o cursor só volta a mandar no foco
  // quando se afasta bem do ponto onde estava quando a tecla foi apertada.
  var LIMIAR_CURSOR_PX = 10;
  var LIMIAR_APOS_TECLA_PX = 40;
  var QUIETO_APOS_TECLA_MS = 800;
  var cursorRefX = -1000;
  var cursorRefY = -1000;
  var cursorUltimoX = -1000;
  var cursorUltimoY = -1000;
  var cursorQuietoAte = 0;
  var modoTeclado = false;

  // Guarda sempre a última posição do cursor, mesmo nos movimentos que o app ignora.
  document.addEventListener('mousemove', function (e) {
    cursorUltimoX = e.clientX;
    cursorUltimoY = e.clientY;
  }, true);

  document.addEventListener('keydown', function () {
    cursorQuietoAte = new Date().getTime() + QUIETO_APOS_TECLA_MS;
    cursorRefX = cursorUltimoX;
    cursorRefY = cursorUltimoY;
    modoTeclado = true;
  }, true);

  // Última vez que o usuário mexeu no controle (tecla, cursor, roda ou clique).
  // O trabalho pesado em segundo plano (índice da pesquisa, canais) só anda quando o controle está parado.
  var ultimaAtividadeMs = 0;
  function marcarAtividade() { ultimaAtividadeMs = new Date().getTime(); }
  document.addEventListener('keydown', marcarAtividade, true);
  document.addEventListener('mousemove', marcarAtividade, true);
  document.addEventListener('wheel', marcarAtividade, true);
  document.addEventListener('click', marcarAtividade, true);
  VLTV.ociosoHa = function (ms) { return (new Date().getTime() - ultimaAtividadeMs) >= ms; };

  // Detector de travada: se o app ficou "preso" (o relógio atrasou), o trabalho em segundo plano recua por 2 s.
  // Assim ele continua andando enquanto você usa o controle, mas sai da frente sozinho quando a TV está sofrendo.
  // O recuo cresce quando as travadas se repetem (2 s, 4 s, 8 s... até 30 s) e volta a 2 s depois de 30 s sem travar.
  // Antes era sempre 2 s: o trabalho voltava a cada 2 s e travava a TV de novo, em ciclo.
  var recuarAteMs = 0;
  var ultimoTickMs = 0;
  var recuoAtualMs = 2000;
  var ultimaTravadaMs = 0;
  setInterval(function () {
    var n = new Date().getTime();
    if (ultimoTickMs && (n - ultimoTickMs) > 450) {
      recuoAtualMs = (n - ultimaTravadaMs) < 30000 ? Math.min(recuoAtualMs * 2, 30000) : 2000;
      ultimaTravadaMs = n;
      recuarAteMs = n + recuoAtualMs;
    }
    ultimoTickMs = n;
  }, 250);

  // leve = true: passo pequeno (lista de uma categoria), anda mesmo com o controle em uso, só com uma folguinha entre teclas.
  // leve = false: passo pesado (índice inteiro da pesquisa), só anda com o controle realmente parado.
  // Logo que o app abre (TV acabou de ligar, vinha do YouTube...) a TV ainda está ocupada abrindo o próprio app.
  // Nesse começo nenhum trabalho em segundo plano anda: o controle responde de imediato.
  var inicioAppMs = new Date().getTime();

  // Freio manual: quando o USUÁRIO acabou de pedir algo (abrir Filmes, Séries, Canais, uma categoria), todo o trabalho em
  // segundo plano espera por 'ms' milissegundos, mesmo com o controle parado. Sem isso, entre o OK e a lista aparecer a TV
  // ficava "parada" (sem tecla), o segundo plano achava que podia andar e disputava a TV com a tela que o usuário pediu.
  var seguraFundoAteMs = 0;
  VLTV.segurarFundo = function (ms) {
    var ate = new Date().getTime() + (ms || 0);
    if (ate > seguraFundoAteMs) { seguraFundoAteMs = ate; }
  };

  VLTV.segundoPlanoLivre = function (leve) {
    var n = new Date().getTime();
    var graca = (VLTV.config && typeof VLTV.config.GRACA_INICIAL_MS === 'number') ? VLTV.config.GRACA_INICIAL_MS : 8000;
    if (n - inicioAppMs < graca) { return false; }
    if (n < seguraFundoAteMs) { return false; }   // o usuário acabou de pedir algo: o segundo plano espera
    // Modo rápido (como antes): carrega e guarda tudo logo, sem esperar o controle parar nem recuar quando a TV trava.
    if (VLTV.config && VLTV.config.PREPARO_RAPIDO === true) { return true; }
    if (n < recuarAteMs) { return false; }
    var cfg = VLTV.config || {};
    var minimo = leve ? (cfg.OCIOSO_LEVE_MS || 600) : (cfg.OCIOSO_MS || 3000);
    return (n - ultimaAtividadeMs) >= minimo;
  };

  // Roda fn() só quando o controle estiver parado (leve = true: folga curta; false: folga longa).
  // Usado para o trabalho que não dá para dividir em pedaços, como ler (JSON.parse) uma lista grande que acabou de chegar:
  // a TV baixa a lista em qualquer momento, mas só a "abre" quando você solta o controle.
  // Se o controle nunca parar, roda mesmo assim depois de esperaMaxMs (padrão 60 s).
  VLTV.quandoLivre = function (leve, fn, esperaMaxMs) {
    var limite = new Date().getTime() + (esperaMaxMs || 60000);
    (function tentar() {
      if (VLTV.segundoPlanoLivre(leve) || new Date().getTime() >= limite) { fn(); return; }
      setTimeout(tentar, 400);
    })();
  };

  // Lê (JSON.parse) uma lista grande em FATIAS PEQUENAS, em vez de uma travada só de 1 a 2 segundos.
  // Acha a lista de itens (a própria resposta, se for lista, ou o campo "campo", ex.: "itens"), corta nos limites de cada item
  // e lê um lote por vez (~20 ms), parando enquanto o controle estiver em uso. Se algo fugir do esperado, lê tudo de uma vez.
  // Resolve com o mesmo objeto que JSON.parse(texto) daria.
  // urgente = true: é o que o USUÁRIO pediu (não é segundo plano). Lê em fatias do mesmo jeito, mas sem esperar o controle parar.
  VLTV.jsonEmFatias = function (texto, campo, leve, urgente) {
    return new Promise(function (ok, falha) {
      function tudoDeUmaVez() {
        if (urgente) { try { ok(JSON.parse(texto)); } catch (e) { falha(e); } return; }
        VLTV.quandoLivre(!!leve, function () { try { ok(JSON.parse(texto)); } catch (e) { falha(e); } }, 60000);
      }
      if (!texto || texto.length < 200 * 1024) { tudoDeUmaVez(); return; }
      var ini = -1, raiz = false;
      if (campo) {
        var p = texto.indexOf('"' + campo + '":[');
        if (p < 0) { p = texto.indexOf('"' + campo + '": ['); }
        if (p >= 0) { ini = texto.indexOf('[', p); }
      } else {
        var k = 0;
        while (k < texto.length && texto.charCodeAt(k) <= 32) { k++; }
        if (texto.charCodeAt(k) === 91) { ini = k; raiz = true; }
      }
      if (ini < 0) { tudoDeUmaVez(); return; }

      var partes = [];          // lotes já lidos
      var pos = ini + 1;        // onde o corte parou
      var iniItem = -1;         // começo do item atual
      var prof = 0, emTexto = false, escapou = false;
      var lote = [];            // pedaços de texto (um por item) do lote em andamento
      var fim = -1;             // posição do "]" que fecha a lista
      var LOTE = 400;           // itens por leitura
      var ORCAMENTO_MS = 18;

      function ler(pedacos) {
        var a = JSON.parse('[' + pedacos.join(',') + ']');
        for (var i = 0; i < a.length; i++) { partes.push(a[i]); }
      }
      function terminar() {
        try {
          if (lote.length) { ler(lote); lote = []; }
          if (raiz) { ok(partes); return; }
          var esqueleto = JSON.parse(texto.slice(0, ini + 1) + texto.slice(fim));   // o resto da resposta (sem a lista)
          esqueleto[campo] = partes;
          ok(esqueleto);
        } catch (e) { tudoDeUmaVez(); }
      }
      function passo() {
        if (!urgente && VLTV.segundoPlanoLivre && !VLTV.segundoPlanoLivre(!!leve)) { setTimeout(passo, 300); return; }
        var t0 = new Date().getTime();
        try {
          var n = texto.length;
          while (pos < n && fim < 0) {
            var c = texto.charCodeAt(pos);
            if (emTexto) {
              if (escapou) { escapou = false; }
              else if (c === 92) { escapou = true; }
              else if (c === 34) { emTexto = false; }
            } else if (c === 34) {
              emTexto = true;
              if (prof === 0 && iniItem < 0) { iniItem = pos; }
            } else if (c === 123 || c === 91) {
              if (prof === 0 && iniItem < 0) { iniItem = pos; }
              prof++;
            } else if (c === 125 || c === 93) {
              if (prof === 0) { if (c === 93) { fim = pos; if (iniItem >= 0) { lote.push(texto.slice(iniItem, pos)); iniItem = -1; } } }
              else {
                prof--;
                if (prof === 0 && iniItem >= 0) { lote.push(texto.slice(iniItem, pos + 1)); iniItem = -1; }
              }
            } else if (prof === 0 && c === 44) {
              if (iniItem >= 0) { lote.push(texto.slice(iniItem, pos).replace(/\s+$/, '')); iniItem = -1; }
            } else if (prof === 0 && iniItem < 0 && c > 32) {
              iniItem = pos;                                   // número, true, false, null
            }
            pos++;
            if (lote.length >= LOTE) { ler(lote); lote = []; if (new Date().getTime() - t0 > ORCAMENTO_MS) { break; } }
            else if ((pos & 8191) === 0 && new Date().getTime() - t0 > ORCAMENTO_MS) { break; }
          }
          if (fim >= 0) { terminar(); return; }
          if (pos >= n) { tudoDeUmaVez(); return; }
        } catch (e) { tudoDeUmaVez(); return; }
        setTimeout(passo, 30);
      }
      passo();
    });
  };

  // Fila do trabalho pesado em segundo plano (preparo de canais, filmes, séries e pesquisa).
  // Roda UMA tarefa por vez, só com o controle parado, e deixa uma folga entre uma e outra.
  // Antes, três preparos começavam juntos 1,5 s, 2,5 s e 3 s depois da Home e a TV travava.
  var filaFundo = [];
  var rodandoFundo = false;
  var FOLGA_ENTRE_TAREFAS_MS = 1500;
  function andarFundo() {
    if (filaFundo.length === 0) { rodandoFundo = false; return; }
    rodandoFundo = true;
    if (!VLTV.segundoPlanoLivre(false)) { setTimeout(andarFundo, 500); return; }
    var tarefa = filaFundo.shift();
    try { tarefa(); } catch (e) { /* o preparo nunca pode atrapalhar o app */ }
    setTimeout(andarFundo, FOLGA_ENTRE_TAREFAS_MS);
  }
  VLTV.emSegundoPlano = function (tarefa) {
    filaFundo.push(tarefa);
    if (!rodandoFundo) { setTimeout(andarFundo, 500); rodandoFundo = true; }
  };

  VLTV.cursor = {
    andou: function (e) {
      if (new Date().getTime() < cursorQuietoAte) { return false; }
      var dx = e.clientX - cursorRefX;
      var dy = e.clientY - cursorRefY;
      var limiar = modoTeclado ? LIMIAR_APOS_TECLA_PX : LIMIAR_CURSOR_PX;
      if (dx * dx + dy * dy < limiar * limiar) { return false; }
      cursorRefX = e.clientX;
      cursorRefY = e.clientY;
      modoTeclado = false;
      return true;
    }
  };

  // Roda do controle: chama tratador(sentido, e), sentido = +1 (para baixo) ou -1 (para cima).
  VLTV.aoRodar = function (el, tratador) {
    el.addEventListener('wheel', function (e) {
      var d = e.deltaY;
      if (!d && e.wheelDelta) { d = -e.wheelDelta; }
      if (!d) { return; }
      e.preventDefault();
      tratador(d > 0 ? 1 : -1, e, Math.abs(d));
    }, false);
  };

  // Rola uma lista (overflow hidden) com a roda. Devolve true se andou.
  VLTV.rolarRoda = function (lista, sentido, intensidade) {
    var passo = Math.max(90, Math.min(240, intensidade || 120));
    var antes = lista.scrollTop;
    lista.scrollTop = antes + sentido * passo;
    return lista.scrollTop !== antes;
  };

  // Elemento (filho direto de "pai") que está sob o ponto da tela, ou null.
  VLTV.filhoNoPonto = function (pai, x, y) {
    var el = document.elementFromPoint(x, y);
    while (el && el.parentNode !== pai) { el = el.parentNode; }
    return el || null;
  };

  VLTV.platform = detectar();

  // ── Modo leve (TVs mais fracas) ──────────────────────────────────
  // Uma chave só para o aplicativo inteiro: VLTV.leve.ativo() diz se as telas devem usar o jeito mais leve.
  // Escolha da pessoa (Configurações > Modo leve): 'auto' (padrão), 'on' (ligado) ou 'off' (desligado).
  //  - 'on' e 'off' mandam sempre.
  //  - 'auto' liga sozinho em TV de navegador antigo (Chrome abaixo de 68, TVs até 2019). TV nova não liga.
  //  - 'auto' também liga na hora, só até fechar o aplicativo, se a TV travar de verdade várias vezes (isso nunca fica salvo).
  // Qualquer erro aqui deixa o modo leve DESLIGADO: o aplicativo continua como sempre foi.
  // No config.js dá para forçar com MODO_LEVE: true ou false (vale só no 'auto').
  var CH_LEVE = 'vltv_modo_leve';
  var LEVE_CSS = 'html.modo-leve .det-fundo.zoom { -webkit-animation: none !important; animation: none !important; }';
  var leveModo = 'auto';
  var leveSessao = false;      // ligou sozinho nesta sessão por causa de travadas
  var leveAtivo = false;
  var leveInicioMs = new Date().getTime();
  var leveTickMs = 0;
  var leveTravadas = [];       // quando aconteceram as últimas travadas grandes

  function leveLerModo() {
    try {
      var v = localStorage.getItem(CH_LEVE);
      return (v === 'on' || v === 'off') ? v : 'auto';
    } catch (e) { return 'auto'; }
  }

  function leveDetectado() {
    try {
      var c = VLTV.config && VLTV.config.MODO_LEVE;
      if (c === true || c === false) { return c; }
      var p = VLTV.platform;
      if (!p || !p.ehTV) { return false; }
      if (p.chrome !== null && p.chrome !== undefined) { return p.chrome < 68; }
      return p.ano !== null && p.ano !== undefined && p.ano <= 2019;
    } catch (e) { return false; }
  }

  function leveAplicar() {
    var novo = leveModo === 'on' ? true : (leveModo === 'off' ? false : (leveDetectado() || leveSessao));
    if (novo === leveAtivo) { return; }
    leveAtivo = novo;
    try { document.documentElement.classList.toggle('modo-leve', novo); } catch (e) { /* ignora */ }
  }

  try {
    var leveEstilo = document.createElement('style');
    leveEstilo.textContent = LEVE_CSS;
    (document.head || document.documentElement).appendChild(leveEstilo);
  } catch (e) { /* sem o estilo, o modo leve só não desliga o zoom do fundo */ }

  leveModo = leveLerModo();
  leveAplicar();

  VLTV.leve = {
    ativo: function () { return leveAtivo; },
    modo: function () { return leveModo; },
    definir: function (m) {
      leveModo = (m === 'on' || m === 'off') ? m : 'auto';
      try {
        if (leveModo === 'auto') { localStorage.removeItem(CH_LEVE); } else { localStorage.setItem(CH_LEVE, leveModo); }
      } catch (e) { /* ignora */ }
      leveSessao = false;
      leveTravadas = [];
      leveAplicar();
    }
  };

  // Só no 'auto': se a TV congelar de verdade várias vezes (6 travadas de mais de meio segundo em 90 s, depois do 1º minuto),
  // liga o modo leve até o aplicativo fechar. A abertura do aplicativo e voltar de outra entrada da TV não contam.
  setInterval(function () {
    try {
      var n = new Date().getTime();
      var atraso = leveTickMs ? (n - leveTickMs - 1000) : 0;
      leveTickMs = n;
      if (leveModo !== 'auto' || leveAtivo || (n - leveInicioMs) < 60000) { return; }
      if (atraso > 600 && atraso < 20000) { leveTravadas.push(n); }
      while (leveTravadas.length && (n - leveTravadas[0]) > 90000) { leveTravadas.shift(); }
      if (leveTravadas.length >= 6) { leveSessao = true; leveAplicar(); }
    } catch (e) { /* ignora */ }
  }, 1000);
})();
