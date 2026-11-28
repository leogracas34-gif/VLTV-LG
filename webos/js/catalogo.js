// VLTV Play - webOS | Catálogo de Filmes e Séries: categorias à esquerda, capas em grade à direita.
// Navegar pelas categorias só move a seleção; a grade só muda quando o usuário aperta OK.
// No topo da lista de categorias ficam "Pesquisar" (lupa) e "Favoritos" (tudo que foi marcado em MINHA LISTA).
// Categorias e títulos ficam guardados na TV (sync.js): da 2ª abertura em diante a tela já abre cheia
// e o painel é conferido por trás. As capas carregam por prioridade: primeiro as que aparecem na tela.
(function () {
  'use strict';

  var COLUNAS = 6;   // (4 no Top 10, que tem o número grande ao lado da capa) 6 por linha, capas grandes que preenchem a largura do painel (6 x 220 = 1320 de 1338 úteis)
  var TAMANHO_LOTE = 18;           // 3 linhas: o que cabe na tela. O resto é desenhado ao navegar/rolar (marcarItem e completarGrade)
  var CAPAS_SIMULTANEAS = 4;       // capas baixando ao mesmo tempo (mais que isso engarrafa a rede da TV)
  var ESPERA_CAPA_MS = 8000;       // capa que não chega em 8 s libera a vaga para a próxima
  var ESPERA_AQUECER_MS = 700;     // parado numa categoria por esse tempo: já prepara ela e as vizinhas
  var ESQUELETOS = 16;

  var TECLA = {
    ENTER: 13, ESC: 27, VOLTAR: 461,
    ESQ: 37, CIMA: 38, DIR: 39, BAIXO: 40
  };

  function $(id) { return document.getElementById(id); }

  var tituloCats = $('cat-titulo-cats');
  var listaCats = $('cat-cats');
  var tituloGrade = $('cat-grade-titulo');
  var grade = $('cat-grade');
  var painelCats = $('cat-painel-cats');
  var painelGrade = $('cat-painel-grade');
  var caixaBusca = $('cat-busca-caixa');
  var elBusca = $('cat-busca');
  var statusBusca = $('cat-busca-status');

  var CONFIG = {
    filmes: {
      titulo: 'Filmes',
      categorias: function () { return VLTV.api.categoriasFilmes(); },
      itens: function (id) { return VLTV.api.filmesPorCategoria(id); },
      campoCapa: 'stream_icon'
    },
    series: {
      titulo: 'Séries',
      categorias: function () { return VLTV.api.categoriasSeries(); },
      itens: function (id) { return VLTV.api.seriesPorCategoria(id); },
      campoCapa: 'cover'
    }
  };

  var ESPERA_BUSCA_MS = 120;       // espera o usuário parar de digitar para pesquisar
  var ICONE_LUPA = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6.5"/><path d="M15 15l6 6"/></svg>';
  var ICONE_ESTRELA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z"/></svg>';
  var CAT_BUSCA = { category_id: '__busca__', category_name: 'Pesquisar', especial: 'busca' };
  var CAT_FAV = { category_id: '__fav__', category_name: 'Favoritos', especial: 'fav' };
  var CAT_CONT = { category_id: '__cont__', category_name: 'Continuar assistindo', especial: 'cont' };
  var ICONE_TOP10 = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3M12 14v4M8 20h8"/></svg>';
  var ICONE_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor" stroke="none"><path d="M7 4.5v15l12-7.5z"/></svg>';

  // Pesquisar e Favoritos sempre aparecem. "Continuar assistindo" fica logo abaixo de Favoritos,
  // mas só existe quando há algo para continuar.
  function comEspeciais(lista) {
    var topo = [CAT_BUSCA, CAT_FAV];
    if (VLTV.dados.continuarDe(tipo).length > 0) { topo.push(CAT_CONT); }
    // Top 10 (da VPS): logo abaixo de Favoritos e Continuar assistindo. Fora do perfil infantil e da lista M3U.
    if (VLTV.top10 && VLTV.top10.permitido()) {
      topo.push({ category_id: '__top10__', category_name: VLTV.top10.nomeDaAba(tipo), especial: 'top10' });
    }
    return topo.concat(lista || []);
  }

  var tipo = 'filmes';
  var cfg = CONFIG.filmes;
  var acoes = null;

  var categorias = [];
  var catIdx = 0;            // categoria destacada (move com cima/baixo)
  var catAplicada = -1;      // categoria cujos títulos estão na grade
  var itensCats = [];
  var liSelCat = null;
  var liAplicada = null;

  var itens = [];
  var itemIdx = 0;
  var celulas = [];
  var renderizados = 0;
  var celulaSel = null;

  var idAbertura = 0;              // cada abertura da tela tem a sua; respostas atrasadas são ignoradas
  var timerAquecer = null;
  var filaCapas = [];              // capas esperando a vez: { img, url, indice }
  var capasAtivas = 0;

  var foco = 'cat';              // 'cat' | 'grade' | 'busca' (caixa de pesquisa)
  var modoBusca = false;         // a grade está mostrando resultados de pesquisa
  var timerBusca = null;
  var msgVazio = 'Nenhum título nesta categoria.';
  var falhaCategorias = false;
  var idReq = 0;

  // ── Utilidades ────────────────────────────────────────────────────
  // Esvazia a lista e volta a rolagem para o topo (senão a lista nova nasce no meio e depois pula).
  function esvaziar(el) {
    while (el.firstChild) { el.removeChild(el.firstChild); }
    el.scrollTop = 0;
  }

  function mensagem(el, texto) {
    esvaziar(el);
    var li = document.createElement('li');
    li.className = 'msg';
    li.textContent = texto;
    el.appendChild(li);
  }

  function trocarFoco(novo) {
    foco = novo;
    painelCats.classList.toggle('ativo', foco === 'cat');
    painelGrade.classList.toggle('ativo', foco === 'grade' || foco === 'busca');
    painelGrade.classList.toggle('digitando', foco === 'busca');   // foco na caixa de pesquisa: a capa não brilha
    caixaBusca.classList.toggle('foco', foco === 'busca');
    if (foco !== 'busca') { try { elBusca.blur(); } catch (e) { /* ignora */ } }
  }

  // ── Categorias ────────────────────────────────────────────────────
  function renderCategorias() {
    esvaziar(listaCats);
    itensCats = [];
    liSelCat = null;
    liAplicada = null;
    categorias.forEach(function (c) {
      var li = document.createElement('li');
      if (c.especial) {
        li.className = 'especial ' + c.especial;
        var icone = document.createElement('span');
        icone.className = 'icone';
        icone.innerHTML = c.especial === 'busca' ? ICONE_LUPA : (c.especial === 'cont' ? ICONE_PLAY : (c.especial === 'top10' ? ICONE_TOP10 : ICONE_ESTRELA));
        li.appendChild(icone);
      }
      var nome = document.createElement('span');
      nome.className = 'nome';
      nome.textContent = VLTV.idioma.categoria(c.category_name || '');
      li.appendChild(nome);
      if (c.adulta) {
        var cad = document.createElement('span');
        cad.className = 'cadeado';
        cad.innerHTML = VLTV.parental.ICONE_CADEADO;
        li.appendChild(cad);
        if (VLTV.parental.bloqueando()) { li.classList.add('adulta'); }
      }
      listaCats.appendChild(li);
      itensCats.push(li);
    });
  }

  // Depois de digitar a senha, os cadeados somem.
  function atualizarCadeados() {
    itensCats.forEach(function (li, i) {
      li.classList.toggle('adulta', !!(categorias[i] && categorias[i].adulta && VLTV.parental.bloqueando()));
    });
  }

  function categoriaTrancada(c) { return !!(c && c.adulta && VLTV.parental.bloqueando()); }

  function marcarCategoria() {
    if (liSelCat) { liSelCat.classList.remove('sel'); }
    liSelCat = itensCats[catIdx] || null;
    if (liSelCat) {
      liSelCat.classList.add('sel');
      VLTV.rolar(liSelCat);
    }
    agendarAquecer();
  }

  // Sinaliza qual categoria está aberta na grade (fica marcada enquanto se navega pelas outras).
  function marcarAplicada() {
    if (liAplicada) { liAplicada.classList.remove('aplicada'); }
    liAplicada = itensCats[catAplicada] || null;
    if (liAplicada) { liAplicada.classList.add('aplicada'); }
  }

  // ── Fila de capas (as da tela primeiro) ───────────────────────────
  function linhaAtual() { return Math.floor(itemIdx / COLUNAS); }

  // Quanto menor, mais urgente: a linha da seleção e as de baixo vêm antes das de cima.
  function distancia(indice) {
    var d = Math.floor(indice / COLUNAS) - linhaAtual();
    return d >= 0 ? d : (-d) * 3;
  }

  function bombearCapas() {
    while (capasAtivas < CAPAS_SIMULTANEAS && filaCapas.length > 0) {
      var melhor = 0;
      for (var i = 1; i < filaCapas.length; i++) {
        if (distancia(filaCapas[i].indice) < distancia(filaCapas[melhor].indice)) { melhor = i; }
      }
      iniciarCapa(filaCapas.splice(melhor, 1)[0]);
    }
  }

  function noDocumento(el) { return !!el && document.documentElement.contains(el); }

  // Capa que o servidor não entregou (erro, vazia, corrompida ou lenta): fica a letra e o pôster vem do TMDB.
  // O TMDB guarda o resultado na TV, então da próxima vez a capa já abre direto, sem esperar o servidor falhar.
  // img: a imagem do servidor (pode ser null, quando o título nem tem capa no painel).
  function usarCapaTmdb(pedido, capa, img) {
    if (pedido.tmdbTentado || !VLTV.tmdb || !VLTV.tmdb.capa) { return; }
    pedido.tmdbTentado = true;
    var meuTipo = pedido.tipo;
    VLTV.tmdb.capa(meuTipo, pedido.id, pedido.nome, function () { return noDocumento(capa); }).then(function (url) {
      if (!url || !noDocumento(capa)) { return; }
      if (img && img.classList.contains('ok') && img.parentNode === capa) { return; }   // a do servidor chegou antes: fica ela
      if (img) { img.onload = null; img.onerror = null; }
      var nova = document.createElement('img');
      nova.alt = '';
      nova.onload = function () { nova.classList.add('ok'); };
      nova.onerror = function () {
        if (nova.parentNode === capa) { capa.removeChild(nova); capa.textContent = pedido.letra; }
      };
      capa.textContent = '';
      capa.appendChild(nova);
      nova.src = url;
    });
  }

  function iniciarCapa(pedido) {
    var img = pedido.img;
    var capa = img.parentNode;
    var liberada = false;
    function liberar() {
      if (liberada) { return; }
      liberada = true;
      clearTimeout(limite);
      capasAtivas--;
      bombearCapas();
    }
    // O servidor já falhou para este título antes e o pôster do TMDB está guardado: vai direto nele.
    var guardada = (VLTV.tmdb && VLTV.tmdb.capaGuardada) ? VLTV.tmdb.capaGuardada(pedido.tipo, pedido.id) : null;
    if (guardada) { pedido.tmdbTentado = true; }

    // 8 s sem chegar: libera a vaga na fila e já busca o pôster no TMDB (se a do servidor chegar antes dele, vale a dela).
    var limite = setTimeout(function () {
      liberar();
      if (!img.classList.contains('ok')) { usarCapaTmdb(pedido, capa, img); }
    }, ESPERA_CAPA_MS);
    capasAtivas++;

    function falhouServidor() {
      if (img.parentNode !== capa) { return; }       // já foi trocada pela do TMDB
      capa.removeChild(img);
      capa.textContent = pedido.letra;
      usarCapaTmdb(pedido, capa, null);
    }
    img.onload = function () {
      // Capa "corrompida": o servidor respondeu, mas a imagem vem vazia ou minúscula.
      if (img.naturalWidth < 20 || img.naturalHeight < 20) { falhouServidor(); } else { img.classList.add('ok'); }
      liberar();
    };
    img.onerror = function () { falhouServidor(); liberar(); };
    try { img.decoding = 'async'; } catch (e) { /* TV antiga: ignora */ }
    img.src = guardada || pedido.url;
  }

  // ── Grade de capas ────────────────────────────────────────────────
  function mostrarEsqueleto() {
    esvaziar(grade);
    celulas = [];
    celulaSel = null;
    filaCapas = [];
    for (var i = 0; i < ESQUELETOS; i++) {
      var li = document.createElement('li');
      li.className = 'celula esqueleto';
      var capa = document.createElement('div');
      capa.className = 'capa';
      var nome = document.createElement('div');
      nome.className = 'celula-nome';
      li.appendChild(capa);
      li.appendChild(nome);
      grade.appendChild(li);
    }
  }

  function criarCelula(item, indice) {
    var li = document.createElement('li');
    li.className = 'celula' + (item.__rank ? ' com-rank' : '');

    var capa = document.createElement('div');
    capa.className = 'capa';
    var nomeItem = item.name || '';
    var url = item[cfg.campoCapa];

    var idItem = item.stream_id || item.series_id || nomeItem;
    var letra = nomeItem.charAt(0).toUpperCase();

    if (url) {
      var img = document.createElement('img');
      img.alt = '';
      capa.appendChild(img);
      filaCapas.push({ img: img, url: url, indice: indice, letra: letra, tipo: tipo, id: idItem, nome: nomeItem });
    } else {
      // O painel nem mandou capa: mostra a letra e busca o pôster no TMDB (ou usa o que já está guardado na TV).
      capa.textContent = letra;
      var pedidoSemCapa = { letra: letra, tipo: tipo, id: idItem, nome: nomeItem };
      var guardada = (VLTV.tmdb && VLTV.tmdb.capaGuardada) ? VLTV.tmdb.capaGuardada(tipo, idItem) : null;
      if (guardada || (VLTV.tmdb && VLTV.tmdb.ativo && VLTV.tmdb.ativo())) {
        // adiado um instante: a célula ainda não está na tela quando é criada
        setTimeout(function () { usarCapaTmdb(pedidoSemCapa, capa, null); }, 0);
      }
    }

    var nome = document.createElement('div');
    nome.className = 'celula-nome';
    nome.textContent = VLTV.titulo.limpar(nomeItem);

    // Logo do título no lugar do nome (igual à Netflix). Enquanto a logo não chega o nome fica ESCONDIDO (não apagado),
    // para não aparecer texto que depois vira imagem (piscada). Sem logo no TMDB: o nome aparece suavemente.
    // A logo guardada na TV (localStorage, a mesma da tela de detalhes) abre sem rede.
    if (logosAtivas_() && nomeItem) {
      if (VLTV.tmdb.guardada(tipo, idItem) !== '') {   // '' = já se sabe que este título não tem logo
        li.classList.add('logo-espera');
        li._logoPend = true;
        li._logoId = idItem;
        li._logoNome = nomeItem;
      }
    }

    li.appendChild(capa);
    li.appendChild(nome);
    var selo = criarSelo(tipo, item);
    if (selo) { li.appendChild(selo); }
    if (item.__rank) {
      // Posição no Top 10: por cima da capa (fora dela, para a letra/capa do TMDB que entra depois não apagar o número).
      var rank = document.createElement('span');
      rank.className = 'rank' + (item.__rank >= 10 ? ' rank-10' : '');
      rank.textContent = String(item.__rank);
      li.appendChild(rank);
    }
    return li;
  }

  // ── Logo do título no lugar do nome ───────────────────────────────
  // Só as linhas perto da seleção pedem logo (TMDB), no máximo LOGOS_SIMULTANEAS ao mesmo tempo: a TV não engasga.
  // Cada logo é guardada na TV pelo VLTV.tmdb (mesma da tela de detalhes): baixou uma vez, fica. As imagens vêm
  // de TMDB_IMAGENS_URL (o proxy da VPS), então o arquivo da logo também é compartilhado entre os clientes.
  var LOGOS_SIMULTANEAS = 2;
  var logosEmCurso = 0;
  var filaLogos = [];
  var timerLogos = null;

  function logosAtivas_() {
    return !!(VLTV.tmdb && VLTV.tmdb.ativo && VLTV.tmdb.ativo() && VLTV.tmdb.logo && VLTV.tmdb.guardada) &&
      VLTV.config.LOGOS_NAS_CAPAS !== false;
  }

  function revelarNome(cel) { cel.classList.remove('logo-espera'); }

  // Só troca o nome pela logo depois de a imagem estar pronta (pré-carrega): nada de imagem pela metade.
  function mostrarLogo(cel, url) {
    var pre = new Image();
    pre.onload = function () {
      if (pre.naturalWidth < 10) { revelarNome(cel); return; }
      var caixa = document.createElement('div');
      caixa.className = 'celula-logo';
      var img = document.createElement('img');
      img.alt = '';
      img.src = url;
      caixa.appendChild(img);
      var nomeEl = cel.querySelector('.celula-nome');
      if (nomeEl && nomeEl.parentNode === cel) { cel.insertBefore(caixa, nomeEl.nextSibling); } else { cel.appendChild(caixa); }
      cel.classList.add('com-logo');
      cel.classList.remove('logo-espera');
      setTimeout(function () { caixa.classList.add('ok'); }, 20);
    };
    pre.onerror = function () { revelarNome(cel); };
    pre.src = url;
  }

  function bombearLogos() {
    while (logosEmCurso < LOGOS_SIMULTANEAS && filaLogos.length > 0) {
      var p = filaLogos.shift();
      if (p.lote !== itens) { continue; }              // a lista mudou: essa célula nem existe mais
      logosEmCurso++;
      (function (pedido) {
        VLTV.tmdb.logo(pedido.tipo, pedido.id, pedido.nome).then(function (url) {
          if (url) { mostrarLogo(pedido.cel, url); } else { revelarNome(pedido.cel); }
        }).then(function () { logosEmCurso--; bombearLogos(); }, function () { revelarNome(pedido.cel); logosEmCurso--; bombearLogos(); });
      })(p);
    }
  }

  function logosVisiveis() {
    if (!logosAtivas_()) { return; }
    clearTimeout(timerLogos);
    timerLogos = setTimeout(function () {
      var lote = itens;
      var linha = linhaAtual();
      var de = Math.max(0, (linha - 1) * COLUNAS);
      var ate = Math.min(lote.length, (linha + 4) * COLUNAS);
      for (var i = de; i < ate; i++) {
        var cel = celulas[i];
        if (!cel || !cel._logoPend) { continue; }
        cel._logoPend = false;
        var g = VLTV.tmdb.guardada(tipo, cel._logoId);
        if (g) { mostrarLogo(cel, g); }                 // já guardada na TV: sem rede nenhuma
        else if (g === '') { revelarNome(cel); }
        else { filaLogos.push({ cel: cel, tipo: tipo, id: cel._logoId, nome: cel._logoNome, lote: lote }); }
      }
      bombearLogos();
    }, 60);
  }

  // Selo na capa (Nova temporada / Novo episódio / Recomendado para você). null se o título não tem.
  function criarSelo(tipoItem, item) {
    var s = VLTV.selos ? VLTV.selos.de(tipoItem, item) : null;
    if (!s) { return null; }
    // Faixa invisível com a largura da capa só para centralizar; a etiqueta de verdade é a de dentro.
    var el = document.createElement('span');
    el.className = 'selo';
    var txt = document.createElement('span');
    txt.className = 'selo-txt selo-' + s.tipo;
    txt.textContent = s.texto;
    el.appendChild(txt);
    return el;
  }

  // Os dados dos selos chegam por trás: quando chegam, as capas que já estão na tela ganham o selo.
  function aplicarSelos() {
    for (var i = 0; i < celulas.length; i++) {
      var li = celulas[i];
      if (!li || li.querySelector('.selo')) { continue; }
      var selo = criarSelo(tipo, itens[i]);
      if (selo) { li.appendChild(selo); }
    }
  }

  // Desenha em lotes: categorias com milhares de títulos não travam a TV.
  function renderMais() {
    var fim = Math.min(itens.length, renderizados + TAMANHO_LOTE);
    for (var i = renderizados; i < fim; i++) {
      var c = criarCelula(itens[i], i);
      celulas.push(c);
      grade.appendChild(c);
    }
    renderizados = fim;
    bombearCapasDepois();
  }

  // Deixa o navegador pintar a grade primeiro; só então as capas começam a baixar/decodificar.
  // Duas voltas de animação = a grade já apareceu. Sem isso, o início das imagens disputava a TV com a própria montagem da tela.
  var capasAguardando = false;
  function bombearCapasDepois() {
    if (capasAguardando) { return; }
    capasAguardando = true;
    var ir = function () { capasAguardando = false; bombearCapas(); };
    if (window.requestAnimationFrame) {
      window.requestAnimationFrame(function () { setTimeout(ir, 0); });
    } else {
      setTimeout(ir, 50);
    }
  }

  function marcarItem() {
    while (renderizados < itens.length && renderizados < itemIdx + COLUNAS * 3) { renderMais(); }
    if (celulaSel) { celulaSel.classList.remove('sel'); }
    celulaSel = celulas[itemIdx] || null;
    if (celulaSel) {
      celulaSel.classList.add('sel');
      VLTV.rolar(celulaSel);
    }
    bombearCapasDepois();
    traduzirVisiveis();
    logosVisiveis();
  }

  // Idioma inglês: troca o nome dos títulos que aparecem na tela pelo nome em inglês do TMDB (quando existe).
  var timerTrad = null;
  function traduzirVisiveis() {
    if (!VLTV.idioma.ehIngles() || !VLTV.tmdb.ativo()) { return; }
    clearTimeout(timerTrad);
    timerTrad = setTimeout(function () {
      var lote = itens;
      var linha = linhaAtual();
      var de = Math.max(0, (linha - 1) * COLUNAS);
      var ate = Math.min(lote.length, (linha + 4) * COLUNAS);
      for (var i = de; i < ate; i++) {
        (function (it, cel) {
          if (!it || !cel || cel._trad) { return; }
          cel._trad = true;
          var id = it.stream_id || it.series_id;
          if (!id) { return; }
          VLTV.tmdb.textos(tipo, id, it.name).then(function (r) {
            if (!r || !r.titulo || lote !== itens) { return; }
            var el = cel.querySelector('.celula-nome');
            if (el) { el.textContent = r.titulo; }
          });
        })(lote[i], celulas[i]);
      }
    }, 250);
  }

  function aplicarItens(lista, focar) {
    var t0 = new Date().getTime();
    lista = VLTV.parental.filtrarItens(lista, tipo);
    if (VLTV.tmdb && VLTV.tmdb.dica) {
      for (var d = 0; d < lista.length; d++) { VLTV.tmdb.dica(tipo, lista[d].stream_id, lista[d]); }   // filmes de mesmo nome: usa a data de entrada no painel
    }
    // Top 10: capas com o número grande ao lado, então cabem 4 por linha (nas outras listas, 6).
    var ehTop = lista.length > 0 && !!lista[0].__rank;
    COLUNAS = ehTop ? 4 : 6;
    grade.classList.toggle('grade-top10', ehTop);
    itens = lista;
    itemIdx = 0;
    renderizados = 0;
    celulas = [];
    celulaSel = null;
    filaCapas = [];
    filaLogos = [];
    esvaziar(grade);
    if (lista.length === 0) {
      mensagem(grade, msgVazio);
      return;
    }
    var t1 = new Date().getTime();
    renderMais();
    var t2 = new Date().getTime();
    marcarItem();
    var t3 = new Date().getTime();
    if (VLTV.marcar) { VLTV.marcar('grade ' + lista.length + ' [filtro ' + (t1 - t0) + ' celulas ' + (t2 - t1) + ' marcar ' + (t3 - t2) + ']', t3 - t0); }
    if (focar) { trocarFoco('grade'); }
  }

  function chaveItens(cat) { return tipo + '|itens|' + cat.category_id; }

  function buscarItens(cat) { return function () { return cfg.itens(cat.category_id); }; }

  function carregarItens(idx, focar) {
    var cat = categorias[idx];
    if (!cat) { return; }
    var id = ++idReq;
    var abertura = idAbertura;
    if (VLTV.segurarFundo) { VLTV.segurarFundo(6000); }   // o usuário pediu esta lista: o segundo plano espera ela chegar e a grade aparecer
    tituloGrade.textContent = VLTV.idioma.categoria(cat.category_name || cfg.titulo);

    if (cat.especial === 'fav') {
      msgVazio = 'Nenhum favorito ainda. Abra um título e escolha MINHA LISTA para ele aparecer aqui.';
      aplicarItens(VLTV.dados.favoritosDe(tipo), focar);
      return;
    }
    if (cat.especial === 'cont') {
      msgVazio = 'Nada para continuar assistindo.';
      aplicarItens(VLTV.dados.continuarDe(tipo), focar);
      return;
    }
    if (cat.especial === 'top10') { carregarTop10(id, abertura, focar); return; }
    msgVazio = 'Nenhum título nesta categoria.';

    itens = [];
    var mostrouEsqueleto = false;
    // Se a lista não estiver guardada, mostra o esqueleto enquanto o painel responde.
    var espera = setTimeout(function () {
      if (id === idReq) { mostrarEsqueleto(); mostrouEsqueleto = true; }
    }, 120);

    VLTV.sync.obter(chaveItens(cat), buscarItens(cat))
      .then(function (r) {
        clearTimeout(espera);
        if (id !== idReq || abertura !== idAbertura) { return; }
        aplicarItens(r.dados, focar);
        if (VLTV.segurarFundo) { VLTV.segurarFundo(3000); }   // as capas ainda estão chegando e sendo desenhadas
        // O painel foi conferido por trás: se mudou algo, atualiza (só se o usuário não estiver na grade).
        r.atualizacao.then(function (novo) {
          if (!novo || id !== idReq || abertura !== idAbertura || foco !== 'cat' || catAplicada !== idx) { return; }
          aplicarItens(novo, false);
        });
      })
      .catch(function () {
        clearTimeout(espera);
        if (id !== idReq || abertura !== idAbertura) { return; }
        itens = [];
        mensagem(grade, 'Não foi possível carregar. Pressione OK para tentar de novo.');
      });
  }

  // Top 10: ranking da VPS procurado no painel do cliente. Fica guardado na TV (abre na hora da 2ª vez em diante).
  function carregarTop10(id, abertura, focar) {
    msgVazio = 'O Top 10 não está disponível agora. Tente de novo mais tarde.';
    itens = [];
    var espera = setTimeout(function () { if (id === idReq) { mostrarEsqueleto(); } }, 120);
    var meuTipo = tipo;
    VLTV.sync.obter(meuTipo + '|top10v3', function () { return VLTV.top10.lista(meuTipo); })
      .then(function (r) {
        clearTimeout(espera);
        if (id !== idReq || abertura !== idAbertura) { return; }
        aplicarItens(r.dados, focar);
        r.atualizacao.then(function (novo) {
          if (!novo || id !== idReq || abertura !== idAbertura || foco !== 'cat') { return; }
          aplicarItens(novo, false);
        });
      })
      .catch(function (err) {
        clearTimeout(espera);
        if (id !== idReq || abertura !== idAbertura) { return; }
        itens = [];
        mensagem(grade, (err && err.mensagemTela) || msgVazio);
      });
  }

  // ── Preparar o que vem a seguir ───────────────────────────────────
  // Parado numa categoria, a TV já baixa (e guarda) a dela e as vizinhas: o OK fica instantâneo.
  function agendarAquecer() {
    clearTimeout(timerAquecer);
    if (categorias.length === 0) { return; }
    var abertura = idAbertura;
    timerAquecer = setTimeout(function () {
      if (abertura !== idAbertura) { return; }
      var ordem = [catIdx, catIdx + 1, catIdx - 1, catIdx + 2];
      var pedidos = [];
      ordem.forEach(function (i) {
        var cat = categorias[i];
        if (cat && !cat.especial) { pedidos.push({ chave: chaveItens(cat), buscar: buscarItens(cat), quieto: true }); }
      });
      VLTV.sync.aquecer(pedidos);
    }, ESPERA_AQUECER_MS);
  }

  // Abre na grade a categoria destacada.
  function aplicarCategoria(idx, focar) {
    catAplicada = idx;
    marcarAplicada();
    if (categorias[idx] && categorias[idx].especial === 'busca') {
      abrirBusca(focar);
      return;
    }
    fecharBusca();
    carregarItens(idx, focar);
  }

  // ── Pesquisa (lupa) ───────────────────────────────────────────────
  function palavraTipo() { return tipo === 'filmes' ? 'filme' : 'série'; }

  function fecharBusca() {
    modoBusca = false;
    clearTimeout(timerBusca);
    VLTV.indice.ouvir(tipo, null);
    caixaBusca.classList.add('escondida');
    statusBusca.classList.add('escondida');
  }

  function atualizarStatusBusca(feitas, total) {
    // Carregar em segundo plano é silencioso: o usuário não vê "carregando catálogo" nem contagem.
    // Só avisa se a conexão falhou de vez (os resultados podem estar incompletos).
    if (feitas < 0) {
      statusBusca.textContent = 'Sem conexão com o catálogo. Alguns títulos podem não aparecer.';
      statusBusca.classList.remove('escondida');
    } else {
      statusBusca.classList.add('escondida');
    }
  }

  function executarBusca() {
    if (!modoBusca) { return; }
    var texto = elBusca.value.replace(/^\s+|\s+$/g, '');
    tituloGrade.textContent = 'Pesquisar ' + (tipo === 'filmes' ? 'filmes' : 'séries');
    var prog = VLTV.indice.progresso(tipo);
    if (texto === '') {
      msgVazio = 'Digite o nome de ' + (tipo === 'filmes' ? 'um filme' : 'uma série') + ' para pesquisar.';
      aplicarItens([], false);
      return;
    }
    var achados = VLTV.indice.pesquisar(tipo, texto);
    msgVazio = prog.completo ? ('Nenhum ' + palavraTipo() + ' encontrado para "' + texto + '".') : ('Nenhum ' + palavraTipo() + ' encontrado até agora para "' + texto + '".');
    aplicarItens(achados, false);
  }

  function agendarBusca() {
    clearTimeout(timerBusca);
    timerBusca = setTimeout(executarBusca, ESPERA_BUSCA_MS);
  }

  function abrirBusca(focar) {
    modoBusca = true;
    idReq++;                       // respostas atrasadas de categorias não podem sobrescrever a pesquisa
    caixaBusca.classList.remove('escondida');
    atualizarStatusBusca(VLTV.indice.progresso(tipo).feitas, VLTV.indice.progresso(tipo).total || 1);
    VLTV.indice.ouvir(tipo, function (feitas, total) {
      atualizarStatusBusca(feitas, total);
      if (foco === 'busca') { agendarBusca(); }     // chegou mais catálogo: atualiza os resultados enquanto digita
    });
    VLTV.indice.preparar(tipo);
    executarBusca();
    if (focar) { focarBusca(); }
  }

  function focarBusca() {
    trocarFoco('busca');
    try { elBusca.focus(); } catch (e) { /* ignora */ }
  }

  function irParaGrade() {
    var c = categorias[catIdx];
    if (c && c.especial === 'busca') {
      if (modoBusca && catIdx === catAplicada) { focarBusca(); } else { aplicarCategoria(catIdx, true); }
      return;
    }
    if (catIdx === catAplicada && itens.length > 0) {
      trocarFoco('grade');     // já é a categoria da grade: só entra nela
    } else {
      aplicarCategoria(catIdx, true);
    }
  }

  // OK na categoria: mostra os títulos na grade, mas o foco continua na lista de categorias.
  // Para navegar pelos títulos, o usuário aperta para a direita.
  function abrirSemFoco() {
    var c = categorias[catIdx];
    if (c && c.especial === 'busca') { irParaGrade(); return; }   // Pesquisar: OK leva para a caixa de busca
    if (catIdx === catAplicada && itens.length > 0) { return; }   // já está aberta
    aplicarCategoria(catIdx, false);
  }

  // Passa para a grade sem mexer nela; o destaque volta para a categoria que está aberta.
  function entrarNaGradeAberta() {
    catIdx = catAplicada;
    marcarCategoria();
    trocarFoco('grade');
  }

  // Volta para a lista de categorias, destacando a categoria que está na grade.
  function voltarParaCategorias() {
    if (catAplicada >= 0) { catIdx = catAplicada; }
    marcarCategoria();
    trocarFoco('cat');
  }

  // ── Escolher um título ────────────────────────────────────────────
  function escolher() {
    var item = itens[itemIdx];
    if (!item) { return; }
    acoes.abrirDetalhes(tipo, item, itens);
  }

  // ── Controle remoto ───────────────────────────────────────────────
  function moverItem(passo) {
    var novo = itemIdx + passo;
    if (novo < 0) { return; }
    if (novo >= itens.length) {
      // Descendo: se ainda há uma linha abaixo, vai para o último título.
      var linhaAtual = Math.floor(itemIdx / COLUNAS);
      var ultimaLinha = Math.floor((itens.length - 1) / COLUNAS);
      if (passo === COLUNAS && linhaAtual < ultimaLinha) { novo = itens.length - 1; } else { return; }
    }
    itemIdx = novo;
    marcarItem();
  }

  function teclaCategorias(k) {
    if (k === TECLA.CIMA || k === TECLA.BAIXO) {
      var novo = catIdx + (k === TECLA.CIMA ? -1 : 1);
      if (novo >= 0 && novo < categorias.length) {
        catIdx = novo;
        marcarCategoria();      // só move o destaque: a grade ao lado não muda
      }
      return true;
    }
    if (k === TECLA.ENTER) {
      // Só o OK abre a categoria destacada na grade.
      if (falhaCategorias) { abrir(tipo, acoes); }
      else if (categoriaTrancada(categorias[catIdx])) {
        VLTV.parental.pedirSenha(function () { atualizarCadeados(); abrirSemFoco(); },
          { titulo: 'Categoria +18', sub: 'Digite a senha para abrir.' });
      } else { abrirSemFoco(); }
      return true;
    }
    if (k === TECLA.DIR) {
      // Direita só entra na grade que já está aberta: não troca de categoria.
      if (modoBusca) {
        catIdx = catAplicada;
        marcarCategoria();
        if (itens.length > 0) { trocarFoco('grade'); } else { focarBusca(); }
      } else if (catAplicada >= 0 && itens.length > 0) { entrarNaGradeAberta(); }
      return true;
    }
    return false;
  }

  function teclaGrade(k) {
    if (k === TECLA.ESQ) {
      if (itemIdx % COLUNAS === 0 || itens.length === 0) { voltarParaCategorias(); } else { moverItem(-1); }
    }
    else if (k === TECLA.DIR) { moverItem(1); }
    else if (k === TECLA.CIMA) {
      if (modoBusca && itemIdx < COLUNAS) { focarBusca(); } else { moverItem(-COLUNAS); }
    }
    else if (k === TECLA.BAIXO) { moverItem(COLUNAS); }
    else if (k === TECLA.ENTER) {
      if (itens.length === 0) { if (!modoBusca) { carregarItens(catAplicada, true); } } else { escolher(); }
    }
    else { return false; }
    return true;
  }

  // Na caixa de pesquisa: OK abre o teclado da TV (deixa a TV cuidar), as letras pesquisam sozinhas.
  function teclaBusca(k) {
    if (k === TECLA.BAIXO) {
      if (itens.length > 0) { trocarFoco('grade'); }
      return true;
    }
    if (k === TECLA.ESQ) { voltarParaCategorias(); return true; }
    if (k === TECLA.CIMA) { return true; }
    return false;     // OK e as demais teclas seguem para o teclado da TV
  }

  // Devolve true se a tecla foi usada por esta tela.
  function tecla(k) {
    if (k === TECLA.VOLTAR || k === TECLA.ESC) {
      if (foco === 'grade' || foco === 'busca') { voltarParaCategorias(); } else { sair(); }
      return true;
    }
    if (foco === 'cat') { return teclaCategorias(k); }
    if (foco === 'busca') { return teclaBusca(k); }
    return teclaGrade(k);
  }

  // ── Cursor do controle (Magic Remote) ────────────────────────────
  // Passar o cursor destaca o item (igual às setas) e o clique faz o mesmo que o OK.
  // Só reage se o cursor andou de verdade: a lista rolando sozinha embaixo dele não muda a seleção.
  function cursorAndou(e) { return VLTV.cursor.andou(e); }
  // Acha o filho direto de "pai" que contém o elemento tocado.
  function filhoDe(pai, el) {
    while (el && el.parentNode !== pai) { el = el.parentNode; }
    return el || null;
  }
  function dentroDe(el, classe, limite) {
    while (el && el !== limite) {
      if (el.classList && el.classList.contains(classe)) { return true; }
      el = el.parentNode;
    }
    return false;
  }

  function indiceCategoria(e) {
    var li = filhoDe(listaCats, e.target);
    return li ? itensCats.indexOf(li) : -1;
  }
  function indiceCelula(e) {
    var li = filhoDe(grade, e.target);
    return li ? celulas.indexOf(li) : -1;
  }

  listaCats.addEventListener('mousemove', function (e) {
    if (!cursorAndou(e)) { return; }
    var i = indiceCategoria(e);
    if (i < 0 || (foco === 'cat' && i === catIdx)) { return; }
    if (foco !== 'cat') { trocarFoco('cat'); }
    catIdx = i;
    marcarCategoria();
  });
  listaCats.addEventListener('click', function (e) {
    var i = indiceCategoria(e);
    if (i < 0) { return; }
    if (foco !== 'cat') { trocarFoco('cat'); }
    catIdx = i;
    marcarCategoria();
    teclaCategorias(TECLA.ENTER);      // abre a categoria, igual ao OK
  });

  grade.addEventListener('mousemove', function (e) {
    if (!cursorAndou(e)) { return; }
    var i = indiceCelula(e);
    if (i < 0 || (foco === 'grade' && i === itemIdx)) { return; }
    if (foco !== 'grade') { trocarFoco('grade'); }
    itemIdx = i;
    marcarItem();
  });
  grade.addEventListener('click', function (e) {
    var i = indiceCelula(e);
    if (i < 0) { return; }
    if (foco !== 'grade') { trocarFoco('grade'); }
    itemIdx = i;
    marcarItem();
    escolher();                        // abre os detalhes, igual ao OK
  });

  // Roda do controle: arrasta a lista/grade para cima ou para baixo e o destaque acompanha o cursor.
  function completarGrade() {
    while (renderizados < itens.length && grade.scrollTop + grade.clientHeight > grade.scrollHeight - 900) { renderMais(); }
    logosVisiveis();
  }

  VLTV.aoRodar(listaCats, function (sentido, e, forca) {
    VLTV.rolarRoda(listaCats, sentido, forca);
    var li = VLTV.filhoNoPonto(listaCats, e.clientX, e.clientY);
    var i = li ? itensCats.indexOf(li) : -1;
    if (i < 0 || (foco === 'cat' && i === catIdx)) { return; }
    if (foco !== 'cat') { trocarFoco('cat'); }
    catIdx = i;
    if (liSelCat) { liSelCat.classList.remove('sel'); }
    liSelCat = itensCats[catIdx];
    if (liSelCat) { liSelCat.classList.add('sel'); }
    agendarAquecer();
  });

  VLTV.aoRodar(grade, function (sentido, e, forca) {
    if (celulas.length === 0) { return; }
    if (sentido > 0) { completarGrade(); }
    VLTV.rolarRoda(grade, sentido, forca);
    completarGrade();
    var li = VLTV.filhoNoPonto(grade, e.clientX, e.clientY);
    var i = li ? celulas.indexOf(li) : -1;
    if (i >= 0 && !(foco === 'grade' && i === itemIdx)) {
      if (foco !== 'grade') { trocarFoco('grade'); }
      itemIdx = i;
      if (celulaSel) { celulaSel.classList.remove('sel'); }
      celulaSel = celulas[itemIdx];
      if (celulaSel) { celulaSel.classList.add('sel'); }
    }
    bombearCapas();      // as capas da parte que apareceu passam na frente da fila
  });

  // Clicar na caixa de pesquisa abre o teclado da TV.
  caixaBusca.addEventListener('click', function () { focarBusca(); });

  elBusca.addEventListener('input', agendarBusca);

  // Ao voltar dos detalhes (ou do vídeo): "Continuar assistindo" aparece ou some conforme o progresso novo.
  function sincronizarContinuar() {
    if (categorias.length === 0 || falhaCategorias) { return; }
    var tem = VLTV.dados.continuarDe(tipo).length > 0;
    var pos = -1;
    categorias.forEach(function (c, i) { if (c.especial === 'cont') { pos = i; } });
    if (tem === (pos !== -1)) { return; }     // nada mudou

    var idDestaque = categorias[catIdx] ? categorias[catIdx].category_id : null;
    var idAberta = categorias[catAplicada] ? categorias[catAplicada].category_id : null;
    if (tem) { categorias.splice(2, 0, CAT_CONT); } else { categorias.splice(pos, 1); }
    renderCategorias();

    var novoDestaque = 1;      // se a categoria sumiu, o cursor cai em Favoritos
    var novaAberta = 1;
    categorias.forEach(function (c, i) {
      if (c.category_id === idDestaque) { novoDestaque = i; }
      if (c.category_id === idAberta) { novaAberta = i; }
    });
    catIdx = novoDestaque;
    catAplicada = novaAberta;
    marcarCategoria();
    marcarAplicada();
    if (idAberta === CAT_CONT.category_id && !tem) { aplicarCategoria(1, false); }   // a grade aberta era a que sumiu
  }

  // Ao voltar dos detalhes: se a grade é a de Favoritos ou de Continuar assistindo, atualiza (o título pode ter saído da lista).
  function atualizarFavoritos() {
    sincronizarContinuar();
    var c = categorias[catAplicada];
    if (!c || (c.especial !== 'fav' && c.especial !== 'cont')) { return; }
    var antigo = itemIdx;
    aplicarItens(c.especial === 'cont' ? VLTV.dados.continuarDe(tipo) : VLTV.dados.favoritosDe(tipo), false);
    if (itens.length > 0) {
      itemIdx = Math.min(antigo, itens.length - 1);
      marcarItem();
    }
  }

  // ── Entrada e saída da tela ───────────────────────────────────────
  // tipoNovo: 'filmes' ou 'series'.
  // acoesNovas: { sair, abrirDetalhes(tipo, item, listaDaCategoria) }
  // Troca a lista de categorias por uma versão nova sem tirar o usuário do lugar.
  function atualizarCategorias(nova) {
    var idDestaque = categorias[catIdx] ? categorias[catIdx].category_id : null;
    var idAberta = categorias[catAplicada] ? categorias[catAplicada].category_id : null;
    categorias = comEspeciais(VLTV.parental.filtrarCategorias(tipo, nova));
    renderCategorias();
    var novoDestaque = 0;
    var novaAberta = 0;
    categorias.forEach(function (c, i) {
      if (c.category_id === idDestaque) { novoDestaque = i; }
      if (c.category_id === idAberta) { novaAberta = i; }
    });
    catIdx = novoDestaque;
    catAplicada = novaAberta;
    marcarCategoria();
    marcarAplicada();
  }

  function abrir(tipoNovo, acoesNovas) {
    tipo = tipoNovo;
    cfg = CONFIG[tipo];
    acoes = acoesNovas;
    categorias = [];
    itens = [];
    catIdx = 0;
    catAplicada = -1;
    falhaCategorias = false;
    fecharBusca();
    elBusca.value = '';
    msgVazio = 'Nenhum título nesta categoria.';
    idReq++;
    var abertura = ++idAbertura;
    clearTimeout(timerAquecer);
    filaCapas = [];
    if (VLTV.selos) {
      var tipoSelos = tipo;
      VLTV.selos.carregar(tipoSelos).then(function () { if (abertura === idAbertura && tipo === tipoSelos) { aplicarSelos(); } });
    }
    if (VLTV.segurarFundo) { VLTV.segurarFundo(8000); }   // entrou em Filmes/Séries: o segundo plano sai da frente enquanto a tela abre

    tituloCats.textContent = cfg.titulo;
    tituloGrade.textContent = '';
    trocarFoco('cat');
    mensagem(listaCats, 'Carregando categorias...');
    mostrarEsqueleto();

    VLTV.sync.obter(tipo + '|cats', cfg.categorias)
      .then(function (r) {
        if (abertura !== idAbertura) { return; }
        categorias = comEspeciais(VLTV.parental.filtrarCategorias(tipo, r.dados));
        renderCategorias();
        // Abre em Favoritos se já tem algum; senão na primeira categoria de verdade (que não esteja bloqueada).
        var primeira = 1;
        while (primeira < categorias.length && categorias[primeira].especial) { primeira++; }   // pula Pesquisar, Favoritos e Continuar
        var inicio = VLTV.dados.favoritosDe(tipo).length > 0 ? 1 : (primeira < categorias.length ? primeira : 1);
        while (inicio < categorias.length - 1 && categoriaTrancada(categorias[inicio])) { inicio++; }
        if (categoriaTrancada(categorias[inicio])) { inicio = 1; }
        catIdx = inicio;
        marcarCategoria();
        aplicarCategoria(inicio, false);
        // Categorias novas no painel: só entram se o usuário ainda não saiu do lugar.
        r.atualizacao.then(function (nova) {
          if (!nova || abertura !== idAbertura || foco !== 'cat' || catIdx !== catAplicada) { return; }
          atualizarCategorias(nova);
        });
      })
      .catch(function () {
        if (abertura !== idAbertura) { return; }
        falhaCategorias = true;
        esvaziar(grade);
        mensagem(listaCats, 'Não foi possível carregar. Pressione OK para tentar de novo.');
      });
  }

  // Deixa Filmes e Séries prontos antes de o usuário entrar: depois que a Home abre, baixa (e guarda na TV) as categorias
  // e as primeiras listas de cada um. Ao abrir, a tela já nasce cheia, sem esqueleto. Anda só com o controle parado.
  var PRIMEIRAS_CATEGORIAS = 3;
  var preparadoPara = '';
  function preparar() {
    try {
      if (VLTV.config && VLTV.config.PREPARO_CATALOGO === false) { return; }
      var s = VLTV.sessao.ler();
      var dono = s ? (s.modo + '|' + s.dns + '|' + s.user + '|' + (s.m3u || '')) : '';
      if (!dono || dono === preparadoPara || VLTV.m3u.ativo()) { return; }   // lista M3U já está na memória
      preparadoPara = dono;
      var pedidos = [];
      var tipos = ['filmes', 'series'];
      var pendentes = tipos.length;
      function fim() { if (--pendentes === 0 && pedidos.length > 0) { VLTV.sync.aquecer(pedidos); } }
      tipos.forEach(function (t) {
        var c = CONFIG[t];
        VLTV.sync.obter(t + '|cats', c.categorias).then(function (r) {
          var lista = VLTV.parental.filtrarCategorias(t, r.dados || []);
          var n = 0;
          for (var i = 0; i < lista.length && n < PRIMEIRAS_CATEGORIAS; i++) {
            var cat = lista[i];
            if (categoriaTrancada(cat)) { continue; }
            (function (cat) {
              pedidos.push({ chave: t + '|itens|' + cat.category_id, buscar: function () { return c.itens(cat.category_id); }, quieto: true });
            })(cat);
            n++;
          }
          fim();
        }, function () { preparadoPara = ''; fim(); });
      });
    } catch (e) { preparadoPara = ''; /* o catálogo carrega sozinho quando for aberto */ }
  }

  function sair() {
    fecharBusca();
    if (acoes) { acoes.sair(); }
  }

  VLTV.catalogo = { abrir: abrir, tecla: tecla, atualizarFavoritos: atualizarFavoritos, preparar: preparar };
})();
