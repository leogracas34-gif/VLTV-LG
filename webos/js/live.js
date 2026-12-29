// VLTV Play - webOS | TV ao vivo: categorias, canais, prévia e tela cheia.
// A primeira categoria é "Favoritos". Cada canal tem uma estrela: seta para a direita chega nela, OK marca/desmarca
// (a tecla amarela do controle faz o mesmo direto).
(function () {
  'use strict';

  // Ordem de tentativa do formato do canal (se um falhar, tenta o próximo).
  var EXT_TS_PRIMEIRO = ['ts', 'm3u8', ''];
  var EXT_HLS_PRIMEIRO = ['m3u8', 'ts', ''];
  var CH_TS_FALHAS = 'vltv_live_ts_falhas_' + ((VLTV.config && VLTV.config.VERSAO) || '');   // vezes seguidas em que o .ts não abriu e o .m3u8 tocou (a cada versão nova do app tenta o .ts de novo)
  var ordemTsPrimeiro = false;                // a ordem usada no canal que está abrindo
  var formatoContado = false;                 // já contou o resultado deste canal (reconexões não contam de novo)

  function lerTsFalhas() {
    try { return parseInt(localStorage.getItem(CH_TS_FALHAS) || '0', 10) || 0; } catch (e) { return 0; }
  }
  function gravarTsFalhas(n) {
    try { localStorage.setItem(CH_TS_FALHAS, String(n)); } catch (e) { /* ignora */ }
  }
  function ordemExtensoes() {
    var pref = String((VLTV.config && VLTV.config.FORMATO_LIVE) || 'ts').toLowerCase();
    ordemTsPrimeiro = pref !== 'm3u8' && lerTsFalhas() < 2;
    return ordemTsPrimeiro ? EXT_TS_PRIMEIRO : EXT_HLS_PRIMEIRO;
  }
  var TAMANHO_LOTE = 150;
  var LISTA_GIGANTE = 1500;      // categoria maior que isto: não grava na TV, não sincroniza e não recarrega enquanto toca
  var JANELA_LOGOS = 40;         // só as logos perto do cursor ficam na memória
  function gigante(lista) { return !!lista && lista.length > LISTA_GIGANTE; }
  var TEMPO_INFO_MS = 4000;
  var ICONE_ESTRELA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z"/></svg>';
  var CAT_FAV = { category_id: '__fav__', category_name: 'Favoritos', especial: 'fav' };
  var MSG_SEM_FAV = 'Nenhum canal favorito ainda. Em qualquer canal, aperte → e depois OK na estrela (ou a tecla amarela).';

  var TECLA = {
    ENTER: 13, ESC: 27, VOLTAR: 461,
    ESQ: 37, CIMA: 38, DIR: 39, BAIXO: 40,
    PG_CIMA: 33, PG_BAIXO: 34, CH_MAIS: 427, CH_MENOS: 428, AMARELO: 405,
    VERDE: 404, AZUL: 406, GUIA: 458, VERMELHO: 403
  };
  var TEMPO_NUMERO_MS = 1800;    // depois do último dígito, espera isso e troca de canal
  var MAX_DIGITOS = 5;

  function $(id) { return document.getElementById(id); }

  var listaCats = $('live-cats');
  var listaCanais = $('live-canais');
  var tituloCanais = $('live-canais-titulo');
  var painelCats = $('painel-cats');
  var painelCanais = $('painel-canais');
  var caixaPlayer = $('live-player');
  var video = $('live-video');
  var overlay = $('live-overlay');
  var infoCheio = $('live-info-cheio');
  var infoNome = $('live-nome');
  var infoQualidade = $('live-qualidade');
  var infoAgora = $('live-agora');
  var infoDesc = $('live-descricao');
  var infoProximos = $('live-proximos');
  var elNumero = $('live-numero');
  var btnGuia = $('live-btn-guia');
  var btnOrdem = $('live-btn-ordem');

  // Estado
  var categorias = [];
  var catIdx = 0;            // categoria marcada pelo cursor
  var catCarregada = -1;     // categoria cujos canais estão na tela
  var itensCats = [];
  var liSelCat = null;

  var canais = [];
  var canalIdx = 0;
  var itensCanais = [];
  var renderizados = 0;
  var liSelCanal = null;
  var liTocando = null;
  var cacheCanais = {};
  var cacheQuando = {};          // quando cada categoria foi baixada (para atualizar em segundo plano)
  var buscasDoUsuario = 0;       // buscas de canais que o usuário está esperando agora

  var foco = 'cat';              // 'cat' ou 'canais'
  var focoEstrela = false;       // cursor na estrela do canal (e não no nome)
  var focoBotaoGuia = false;     // cursor no botão "Guia de programação" (depois da estrela, mais uma vez para a direita)
  var focoBotaoOrdem = false;    // cursor no botão "Ordem" (à direita do botão do guia)
  var cheio = false;
  var falhaCategorias = false;
  var focarAoCarregar = false;
  var aoSair = null;

  var tocando = null;            // canal em reprodução
  var listaTocando = null;       // lista de onde o canal saiu
  var idxTocando = 0;
  var textoAgora = '';
  var anterior = null;           // canal que estava tocando antes do atual (tecla 0 / verde volta para ele)
  var reproduzindo = false;      // a imagem do canal está rodando agora
  var pendenteCanal = null;      // canal pedido de fora (lembrete do guia) esperando a lista carregar
  var digitos = '';              // número do canal que o usuário está digitando
  var timerNumero = null;
  var timerNumeroMsg = null;
  var idNumero = 0;              // muda a cada busca de número (resultado antigo é ignorado)
  var semAutoplay = false;       // true enquanto o app troca de categoria para chegar a um canal (não abre o 1º da lista)

  var idReqCanais = 0;
  var idEpg = 0;
  var timerEpg = null;
  var timerInfo = null;

  // ── Utilidades de tela ────────────────────────────────────────────
  // Esvazia a lista e volta a rolagem para o topo (senão a lista nova nasce no meio e depois pula).
  function esvaziar(el) {
    while (el.firstChild) { el.removeChild(el.firstChild); }
    el.scrollTop = 0;
  }

  function mensagemLista(ul, texto) {
    esvaziar(ul);
    var li = document.createElement('li');
    li.className = 'msg';
    li.textContent = texto;
    ul.appendChild(li);
  }

  // Blocos cinza que pulsam no lugar do texto "Carregando..." enquanto os canais chegam.
  function esqueletoLista(ul, n) {
    esvaziar(ul);
    for (var i = 0; i < (n || 8); i++) {
      var li = document.createElement('li');
      li.className = 'esqueleto-linha';
      li.appendChild(document.createElement('div'));
      ul.appendChild(li);
    }
  }

  function atualizarFoco() {
    painelCats.classList.toggle('ativo', foco === 'cat');
    painelCanais.classList.toggle('ativo', foco === 'canais');
  }

  function trocarFoco(novo) {
    foco = novo;
    if (foco !== 'canais') { definirEstrela(false); }
    atualizarFoco();
  }

  // Qualquer mudança de foco na lista (estrela, canal, categoria, mouse) tira o foco do botão "Guia de programação".
  // Para ir ao botão: definirEstrela(false) e depois definirBotaoGuia(true).
  function definirEstrela(ligada) {
    focoEstrela = ligada;
    definirBotaoGuia(false);
    definirBotaoOrdem(false);
    if (liSelCanal) { liSelCanal.classList.toggle('foco-estrela', ligada); }
  }

  // Foco no botão "Guia de programação" (abaixo do EPG). Só OK abre o guia.
  function definirBotaoGuia(ligado) {
    focoBotaoGuia = ligado;
    if (btnGuia) { btnGuia.classList.toggle('foco', ligado); }
  }

  // Foco no botão "Ordem" (A–Z / Z–A / Padrão). OK troca a ordem.
  function definirBotaoOrdem(ligado) {
    focoBotaoOrdem = ligado;
    if (btnOrdem) { btnOrdem.classList.toggle('foco', ligado); }
  }

  // ── Ordem dos canais ──────────────────────────────────────────────
  // 'padrao' = do jeito que vem do servidor; 'az' = A a Z; 'za' = Z a A. A escolha fica guardada na TV.
  var CHAVE_ORDEM = 'vltv_ordem_canais';
  var ORDENS = ['padrao', 'az', 'za'];
  var ROTULO_ORDEM = { padrao: 'Ordem: Padrão', az: 'Ordem: A–Z', za: 'Ordem: Z–A' };

  function lerOrdem() {
    try {
      var o = localStorage.getItem(CHAVE_ORDEM);
      return ORDENS.indexOf(o) >= 0 ? o : 'padrao';
    } catch (e) { return 'padrao'; }
  }
  function gravarOrdem(o) {
    try { localStorage.setItem(CHAVE_ORDEM, o); } catch (e) { /* ignora */ }
  }
  var ordem = lerOrdem();

  function mostrarOrdem() {
    if (btnOrdem) { btnOrdem.textContent = ROTULO_ORDEM[ordem]; }
  }

  // Chave de comparação: sem acento, sem maiúscula e sem símbolos na frente (ex.: "[HD] Globo" fica em G).
  function chaveNome(nome) {
    var t = String(nome || '').toLowerCase();
    try { t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) { /* TV sem normalize: segue sem tirar acento */ }
    return t.replace(/^[^a-z0-9]+/, '');
  }

  // Compara "canal 2" antes de "canal 10" (números pelo valor, não letra por letra).
  function compararNatural(a, b) {
    var pa = a.match(/\d+|\D+/g) || [];
    var pb = b.match(/\d+|\D+/g) || [];
    var n = Math.min(pa.length, pb.length);
    for (var i = 0; i < n; i++) {
      var x = pa[i];
      var y = pb[i];
      if (x === y) { continue; }
      var dx = /^\d/.test(x);
      var dy = /^\d/.test(y);
      if (dx && dy) {
        var nx = parseInt(x, 10);
        var ny = parseInt(y, 10);
        if (nx !== ny) { return nx < ny ? -1 : 1; }
      } else {
        return x < y ? -1 : 1;
      }
    }
    return pa.length - pb.length;
  }

  // Devolve uma lista nova na ordem escolhida (a lista original do servidor não é mexida).
  function ordenarCanais(lista) {
    if (ordem === 'padrao' || !lista || lista.length < 2) { return lista; }
    var itens = lista.map(function (c, i) { return { c: c, i: i, k: chaveNome(c && c.name) }; });
    var sinal = ordem === 'za' ? -1 : 1;
    itens.sort(function (a, b) {
      var r = compararNatural(a.k, b.k);
      return r !== 0 ? r * sinal : a.i - b.i;
    });
    return itens.map(function (x) { return x.c; });
  }

  // Carregando mostra a logo do canal (se o canal tiver); reconectando e erro seguem o desenho padrão do motor.
  function mostrarOverlay(texto, tipo) {
    VLTV.motor.overlay(overlay, texto, tipo, tocando && tocando.stream_icon ? tocando.stream_icon : '');
  }

  function esconderOverlay() { overlay.className = 'overlay escondida'; }

  // ── Categorias ────────────────────────────────────────────────────
  function renderCategorias() {
    esvaziar(listaCats);
    itensCats = [];
    liSelCat = null;
    categorias.forEach(function (c) {
      var li = document.createElement('li');
      if (c.especial) {
        li.className = 'especial ' + c.especial;
        var icone = document.createElement('span');
        icone.className = 'icone';
        icone.innerHTML = ICONE_ESTRELA;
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

  // Uma barrinha clara mostra qual categoria está com os canais na tela.
  function marcarCarregada() {
    itensCats.forEach(function (li, i) { li.classList.toggle('carregada', i === catCarregada); });
  }

  function marcarCategoria() {
    if (liSelCat) { liSelCat.classList.remove('sel'); }
    liSelCat = itensCats[catIdx] || null;
    if (liSelCat) {
      liSelCat.classList.add('sel');
      VLTV.rolar(liSelCat);
    }
  }

  // ── Canais ────────────────────────────────────────────────────────
  // Número do canal: o "num" do painel, ou a posição na lista quando o painel não manda.
  function numeroDe(canal, i) {
    var n = parseInt(canal && canal.num, 10);
    return n > 0 ? n : (i || 0) + 1;
  }

  function criarItemCanal(canal, i) {
    var li = document.createElement('li');
    var numero = document.createElement('span');
    numero.className = 'num-canal';
    numero.textContent = String(numeroDe(canal, i));
    li.appendChild(numero);
    if (canal.stream_icon) {
      var img = document.createElement('img');
      img.alt = '';
      img.onerror = function () { if (img.parentNode) { img.parentNode.removeChild(img); } };
      img.setAttribute('data-logo', canal.stream_icon);   // quem carrega é o cuidarLogos()
      img.style.visibility = 'hidden';
      li.appendChild(img);
    }
    var nome = document.createElement('span');
    nome.className = 'nome';
    nome.textContent = canal.name || '';
    li.appendChild(nome);
    var estrela = document.createElement('span');
    estrela.className = 'estrela' + (VLTV.dados.ehFavorito('canais', canal.stream_id) ? ' ativa' : '');
    estrela.innerHTML = ICONE_ESTRELA;
    li.appendChild(estrela);
    if (tocando && tocando.stream_id === canal.stream_id) {
      li.classList.add('tocando');
      liTocando = li;
    }
    return li;
  }

  // Desenha os canais aos poucos (lotes) para listas grandes não travarem a TV.
  function renderMais() {
    var fim = Math.min(canais.length, renderizados + TAMANHO_LOTE);
    for (var i = renderizados; i < fim; i++) {
      var li = criarItemCanal(canais[i], i);
      itensCanais.push(li);
      listaCanais.appendChild(li);
    }
    renderizados = fim;
  }

  // MEMÓRIA: carrega as logos ao redor do cursor e solta as que ficaram longe.
  var comLogo = [];
  function cuidarLogos() {
    var ini = Math.max(0, canalIdx - JANELA_LOGOS);
    var fim = Math.min(itensCanais.length, canalIdx + JANELA_LOGOS);
    var novos = itensCanais.slice(ini, fim);
    comLogo.forEach(function (li) {
      if (novos.indexOf(li) !== -1) { return; }
      var img = li.querySelector('img[data-logo]');
      if (img) { img.removeAttribute('src'); img.style.visibility = 'hidden'; }
    });
    novos.forEach(function (li) {
      var img = li.querySelector('img[data-logo]');
      if (img && !img.getAttribute('src')) { img.src = img.getAttribute('data-logo'); img.style.visibility = ''; }
    });
    comLogo = novos;
  }

  function marcarCanal() {
    while (renderizados < canais.length && renderizados <= canalIdx + 15) { renderMais(); }
    if (liSelCanal) { liSelCanal.classList.remove('sel'); liSelCanal.classList.remove('foco-estrela'); }
    liSelCanal = itensCanais[canalIdx] || null;
    if (liSelCanal) {
      liSelCanal.classList.add('sel');
      if (focoEstrela && foco === 'canais') { liSelCanal.classList.add('foco-estrela'); }
      VLTV.rolar(liSelCanal);
    }
    cuidarLogos();
  }

  function marcarTocando() {
    if (liTocando) { liTocando.classList.remove('tocando'); liTocando = null; }
    if (tocando && listaTocando === canais && itensCanais[idxTocando]) {
      liTocando = itensCanais[idxTocando];
      liTocando.classList.add('tocando');
    }
  }

  function aplicarCanais(lista, focar) {
    lista = ordenarCanais(VLTV.parental.filtrarItens(lista, 'canais'));
    canais = lista;
    canalIdx = 0;
    renderizados = 0;
    itensCanais = [];
    liSelCanal = null;
    liTocando = null;
    esvaziar(listaCanais);
    if (lista.length === 0) {
      mensagemLista(listaCanais, 'Nenhum canal nesta categoria.');
      return;
    }
    renderMais();
    marcarCanal();
    marcarTocando();
    if (focar) { trocarFoco('canais'); }
    // Canal pedido de fora (lembrete do guia): vai direto para ele, em tela cheia.
    if (pendenteCanal) {
      var pedido = pendenteCanal;
      pendenteCanal = null;
      irParaCanal(pedido);
      entrarCheio();
      return;
    }
    // Primeira vez na tela: já começa a tocar o primeiro canal na mini tela.
    // Depois disso, o canal só muda quando o usuário aperta OK em outro.
    if (!tocando && !semAutoplay) { tocar(lista, 0); }
  }

  function carregarCanais(idx, focar) {
    var cat = categorias[idx];
    if (!cat) { return; }
    var id = ++idReqCanais;
    catCarregada = idx;
    marcarCarregada();
    tituloCanais.textContent = VLTV.idioma.categoria(cat.category_name || 'Canais');
    definirEstrela(false);

    if (cat.especial === 'fav') {
      var favs = VLTV.dados.favoritosDe('canais');
      if (favs.length === 0) {
        canais = [];
        itensCanais = [];
        liSelCanal = null;
        mensagemLista(listaCanais, MSG_SEM_FAV);
        return;
      }
      aplicarCanais(favs, focar);
      return;
    }

    var cid = cat.category_id;
    if (cacheCanais[cid]) {
      aplicarCanais(cacheCanais[cid], focar);
      if (!categoriaFresca(cid)) { atualizarNaTela(cid, id); }   // confere o painel e troca na tela se mudou
      return;
    }

    canais = [];
    // 1) Guardada na TV (de uma abertura anterior ou da sincronização): aparece na hora, sem piscar.
    // 2) Não tem guardada: mostra os blocos cinza e baixa (e guarda para as próximas vezes).
    lerCat(cid).then(function (reg) {
      if (id !== idReqCanais) { return; }                       // o usuário já foi para outra categoria
      if (cacheCanais[cid]) { aplicarCanais(cacheCanais[cid], focar); return; }   // a sincronização trouxe enquanto isso
      if (reg) {
        cacheCanais[cid] = reg.valor;
        cacheQuando[cid] = reg.t || 0;
        aplicarCanais(reg.valor, focar);
        if (!categoriaFresca(cid)) { atualizarNaTela(cid, id); }
        return;
      }
      esqueletoLista(listaCanais, 9);
      buscasDoUsuario++;   // enquanto o usuário espera, a sincronização em segundo plano dá passagem
      buscarCat(cid, false)
        .then(function (lista) {
          buscasDoUsuario = Math.max(0, buscasDoUsuario - 1);
          if (id !== idReqCanais) { return; }
          aplicarCanais(lista, focar);
        })
        .catch(function () {
          buscasDoUsuario = Math.max(0, buscasDoUsuario - 1);
          if (id !== idReqCanais) { return; }
          canais = [];
          mensagemLista(listaCanais, 'Não foi possível carregar os canais. Pressione OK para tentar de novo.');
        });
    });
  }

  // Seta para a direita: entra na lista de canais que já está na tela (não troca de categoria nem carrega nada).
  function irParaCanais() {
    if (canais.length === 0) { return; }
    if (catCarregada >= 0) { catIdx = catCarregada; marcarCategoria(); }
    trocarFoco('canais');
  }

  // OK: carrega os canais da categoria marcada, mas o foco continua nas categorias (igual Filmes e Séries).
  // Para navegar pelos canais, o usuário aperta para a direita.
  function escolherCategoria() {
    if (categoriaTrancada(categorias[catIdx])) {
      VLTV.parental.pedirSenha(function () {
        atualizarCadeados();
        carregarCanais(catIdx, false);
      }, { titulo: 'Categoria +18', sub: 'Digite a senha para abrir.' });
      return;
    }
    if (catIdx === catCarregada && canais.length > 0) { return; }   // já está aberta
    carregarCanais(catIdx, false);
  }

  // Voltando para as categorias, o cursor volta para a que está com os canais na tela.
  function voltarParaCategorias() {
    if (catCarregada >= 0) { catIdx = catCarregada; marcarCategoria(); }
    trocarFoco('cat');
  }

  // ── Favoritos (estrela) ───────────────────────────────────────────
  function indiceDoCanal(lista, id) {
    for (var i = 0; i < lista.length; i++) {
      if (String(lista[i].stream_id) === String(id)) { return i; }
    }
    return -1;
  }

  // Refaz a lista de Favoritos na tela (um canal saiu dela), mantendo o cursor por perto.
  function refazerFavoritos(idxManter) {
    var favs = ordenarCanais(VLTV.dados.favoritosDe('canais'));
    var eraLista = (listaTocando === canais);
    canais = favs;
    renderizados = 0;
    itensCanais = [];
    liSelCanal = null;
    liTocando = null;
    esvaziar(listaCanais);
    if (favs.length === 0) {
      mensagemLista(listaCanais, MSG_SEM_FAV);
      definirEstrela(false);
      if (foco === 'canais') { trocarFoco('cat'); }
      return;
    }
    if (eraLista && tocando) {
      var p = indiceDoCanal(favs, tocando.stream_id);
      if (p !== -1) { listaTocando = favs; idxTocando = p; }
    }
    canalIdx = Math.max(0, Math.min(idxManter, favs.length - 1));
    renderMais();
    marcarCanal();
    marcarTocando();
  }

  function alternarFavoritoCanal() {
    var canal = canais[canalIdx];
    if (!canal) { return; }
    var agora = VLTV.dados.alternarFavorito({
      tipo: 'canais', id: canal.stream_id, nome: canal.name, capa: canal.stream_icon, raw: canal
    });
    var cat = categorias[catCarregada];
    if (cat && cat.especial === 'fav') {
      if (!agora) { refazerFavoritos(canalIdx); }
      return;
    }
    if (liSelCanal) {
      var est = liSelCanal.querySelector('.estrela');
      if (est) { est.classList.toggle('ativa', agora); }
    }
  }

  // ── Guia de programação (EPG) ─────────────────────────────────────
  // Quando o programa não é de hoje, mostra o dia junto da hora ("Amanhã 02:00"), para não parecer horário errado.
  function rotuloDia(p) {
    if (!p || !p.iniTs) { return ''; }
    var ini = new Date(p.iniTs * 1000);
    var hoje = new Date();
    var dias = Math.round((new Date(ini.getFullYear(), ini.getMonth(), ini.getDate()).getTime() -
                           new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate()).getTime()) / 86400000);
    if (dias === 0) { return ''; }
    var en = VLTV.idioma.ehIngles();
    if (dias === 1) { return en ? 'Tomorrow ' : 'Amanhã '; }
    if (dias === -1) { return en ? 'Yesterday ' : 'Ontem '; }
    var nomes = en ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] : ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    return nomes[ini.getDay()] + ' ';
  }

  function linhaEpg(rotulo, p) {
    if (!p || !p.titulo) { return ''; }
    return rotulo + (p.inicio ? ' (' + rotuloDia(p) + p.inicio + ') ' : ' ') + p.titulo;
  }

  function mostrarInfoBasica() {
    infoNome.textContent = tocando ? (tocando.name || '') : '';
    infoAgora.textContent = '';
    infoDesc.textContent = '';
    esvaziar(infoProximos);
    textoAgora = '';
  }

  // Confere o guia de novo na hora em que o programa muda (e a cada minuto, se não souber a hora).
  function agendarEpg(canal, id, ms) {
    clearTimeout(timerEpg);
    timerEpg = setTimeout(function () {
      if (id !== idEpg || tocando !== canal) { return; }
      carregarEpg(canal);
    }, ms);
  }

  function carregarEpg(canal) {
    var id = ++idEpg;
    clearTimeout(timerEpg);
    if (canal.url) { return; }   // lista M3U: sem guia de programação
    VLTV.api.epgCurto(canal.stream_id, 10)
      .then(function (lista) {
        if (id !== idEpg) { return; }
        var sep = VLTV.api.separarEpg(lista, Math.floor(new Date().getTime() / 1000));
        var atual = sep.atual;
        lista = [atual].concat(sep.proximos);
        agendarEpg(canal, id, sep.espera);
        var agora = linhaEpg('Agora', atual);
        infoAgora.textContent = atual && atual.titulo
          ? 'Agora' + (atual.inicio ? ' (' + rotuloDia(atual) + atual.inicio + (atual.fim ? ' - ' + atual.fim : '') + ')' : '') + ' ' + atual.titulo
          : 'Sem informação de programação.';
        infoDesc.textContent = atual && atual.descricao ? atual.descricao : '';
        esvaziar(infoProximos);
        // Preenche a coluna: sem descrição sobra espaço, então cabem mais programas.
        var quantos = atual && atual.descricao ? 4 : 6;
        var traduzir = VLTV.idioma.ehIngles();
        var nomesProx = [];
        lista.slice(1, 1 + quantos).forEach(function (p) {
          if (!p.titulo) { return; }
          var linha = document.createElement('div');
          var h = document.createElement('span');
          h.className = 'hora-prog';
          h.textContent = rotuloDia(p) + p.inicio;
          linha.appendChild(h);
          var tx = document.createTextNode(p.titulo);
          linha.appendChild(tx);
          infoProximos.appendChild(linha);
          nomesProx.push({ p: p, tx: tx });
        });
        textoAgora = agora;
        if (cheio && !infoCheio.classList.contains('escondida')) { desenharInfoCheio(); }

        // Inglês: título e sinopse do programa no TMDB (filmes e séries); o resto fica como o guia mandou.
        if (traduzir) {
          nomesProx.forEach(function (x) {
            VLTV.tmdb.epg(x.p.titulo).then(function (r) {
              if (id !== idEpg || !r || !r.titulo) { return; }
              x.tx.nodeValue = r.titulo;
            });
          });
          if (atual && atual.titulo) {
            VLTV.tmdb.epg(atual.titulo).then(function (r) {
              if (id !== idEpg || !r || !r.titulo) { return; }
              infoAgora.textContent = 'Now' + (atual.inicio ? ' (' + rotuloDia(atual) + atual.inicio + (atual.fim ? ' - ' + atual.fim : '') + ')' : '') + ' ' + r.titulo;
              if (r.sinopse && atual.descricao) { infoDesc.textContent = r.sinopse; }
              textoAgora = linhaEpg('Now', { inicio: atual.inicio, iniTs: atual.iniTs, titulo: r.titulo });
              if (cheio && !infoCheio.classList.contains('escondida')) { desenharInfoCheio(); }
            });
          }
        }
      })
      .catch(function () {
        if (id !== idEpg) { return; }
        infoAgora.textContent = 'Sem informação de programação.';
        agendarEpg(canal, id, 60000);
      });
  }

  // ── Reprodução ────────────────────────────────────────────────────
  // O motor tenta os formatos (ts, m3u8, sem extensão; a ordem vem do config), depois as bibliotecas e o player da Samsung,
  // reconecta sozinho se o canal travar e explica o motivo quando não toca.
  // ── Formato e resolução reais do sinal (para conferir a qualidade na TV) ──
  var textoDaQualidade = '';
  function rotuloResolucao(h) {
    return h >= 2000 ? '4K' : h >= 1000 ? 'Full HD' : h >= 700 ? 'HD' : h > 0 ? 'SD' : '';
  }
  function textoQualidade(t) {
    textoDaQualidade = t;
    if (!infoQualidade) { return; }
    infoQualidade.textContent = t;
    infoQualidade.classList.toggle('escondida', !t);
  }
  function atualizarQualidade() {
    if (!VLTV.config || !VLTV.config.MOSTRAR_QUALIDADE) { return; }
    if (!tocando || !motor.atual) { textoQualidade(''); return; }
    var tipo = motor.atual.tipo;
    var fmt = tipo === 'hls' ? 'HLS' : (tipo === 'ts' || tipo === 'sem-ext') ? 'TS' : String(tipo || '').toUpperCase();
    var w = video.videoWidth, h = video.videoHeight;
    var res = w && h ? w + 'x' + h + (rotuloResolucao(h) ? ' ' + rotuloResolucao(h) : '') : '';
    textoQualidade(fmt + (res ? ' · ' + res : ''));
    if (!infoCheio.classList.contains('escondida')) { desenharInfoCheio(); }
  }
  video.addEventListener('loadedmetadata', atualizarQualidade);
  video.addEventListener('resize', atualizarQualidade);

  // Aprende com o resultado: se o .ts não abriu e o .m3u8 é que tocou 2 vezes seguidas, esta TV passa a começar pelo m3u8.
  function contarFormato() {
    if (formatoContado || !tocando || tocando.url || !ordemTsPrimeiro || !motor.atual) { return; }
    formatoContado = true;
    var tipo = motor.atual.tipo;
    if (tipo === 'ts') { if (lerTsFalhas() !== 0) { gravarTsFalhas(0); } }
    else if (tipo === 'hls') { gravarTsFalhas(lerTsFalhas() + 1); }
  }

  var timerEsperaOverlay = null;
  var motor = VLTV.motor.criar(video, {
    modo: 'live',
    aoPlaying: function () {
      reproduzindo = true;
      clearTimeout(timerEsperaOverlay);
      esconderOverlay();
      contarFormato();
      setTimeout(atualizarQualidade, 1200);   // a TV leva um instante para informar a resolução real
    },
    // Só mostra "Carregando..." se o engasgo durar mais de 2 s (a TV avisa 'waiting' a cada micro-falta de dados).
    aoEspera: function () {
      reproduzindo = false;
      clearTimeout(timerEsperaOverlay);
      timerEsperaOverlay = setTimeout(function () { if (tocando && !reproduzindo) { mostrarOverlay('Carregando...'); } }, 2000);
    },
    aoReconectando: function (msg) { reproduzindo = false; if (tocando) { mostrarOverlay(msg); } },
    aoFalha: function (msg) {
      reproduzindo = false;
      if (!tocando) { return; }
      if (VLTV.protecao && !VLTV.protecao.online()) {
        mostrarOverlay('Sem conexão com a internet. O canal volta sozinho quando a conexão voltar.', 'erro');
      } else {
        mostrarOverlay(msg, 'erro');
      }
    }
  });

  // Internet voltou, ou erros demais: se o canal não está rodando, abre de novo.
  function reabrirSeParado() {
    if (tocando && !reproduzindo) { iniciarCanal(); }
  }
  if (VLTV.protecao) {
    VLTV.protecao.aoVoltarRede(reabrirSeParado);
    VLTV.protecao.aoRecuperar(reabrirSeParado);
  }

  function iniciarCanal() {
    mostrarOverlay('Carregando...');
    var urls = [];
    if (tocando.url) {
      urls.push(tocando.url);   // canal de lista M3U tem endereço próprio
    } else {
      ordemExtensoes().forEach(function (e) { urls.push(VLTV.api.urlCanal(tocando.stream_id, e)); });
    }
    formatoContado = false;
    textoQualidade('');
    motor.abrir(urls);
  }

  function tocar(lista, idx) {
    if (tocando && lista[idx] && String(tocando.stream_id) !== String(lista[idx].stream_id)) { anterior = tocando; }
    reproduzindo = false;
    tocando = lista[idx];
    listaTocando = lista;
    idxTocando = idx;
    mostrarInfoBasica();
    marcarTocando();
    carregarEpg(tocando);
    iniciarCanal();
  }

  function parar() {
    idEpg++;
    clearTimeout(timerEpg);
    clearTimeout(timerInfo);
    tocando = null;
    listaTocando = null;
    textoQualidade('');
    clearTimeout(timerEsperaOverlay);
    motor.parar();
    esconderOverlay();
    marcarTocando();
    mostrarInfoBasica();
  }

  // ── Tela cheia ────────────────────────────────────────────────────
  function desenharInfoCheio() {
    esvaziar(infoCheio);
    var nome = document.createElement('div');
    nome.className = 'info-nome';
    nome.textContent = tocando ? (numeroDe(tocando, idxTocando) + '   ' + (tocando.name || '')) : '';
    var agora = document.createElement('div');
    agora.className = 'info-linha';
    agora.textContent = textoAgora;
    infoCheio.appendChild(nome);
    if (textoDaQualidade) {
      var qual = document.createElement('div');
      qual.className = 'info-linha info-qualidade';
      qual.textContent = textoDaQualidade;
      infoCheio.appendChild(qual);
    }
    infoCheio.appendChild(agora);
    var dica = document.createElement('div');
    dica.className = 'info-linha info-dica';
    dica.textContent = '◄ ►: guia de programação';
    infoCheio.appendChild(dica);
  }

  function mostrarInfoCheio() {
    desenharInfoCheio();
    infoCheio.classList.remove('escondida');
    clearTimeout(timerInfo);
    timerInfo = setTimeout(function () { infoCheio.classList.add('escondida'); }, TEMPO_INFO_MS);
  }

  function entrarCheio() {
    cheio = true;
    caixaPlayer.classList.add('cheio');
    motor.reposicionar();
    mostrarInfoCheio();
  }

  function sairCheio() {
    cheio = false;
    clearTimeout(timerInfo);
    infoCheio.classList.add('escondida');
    caixaPlayer.classList.remove('cheio');
    motor.reposicionar();
  }

  // Troca de canal em tela cheia (volta ao início/fim da lista de forma circular).
  function trocarCanal(passo) {
    if (!listaTocando || listaTocando.length === 0) { return; }
    var n = listaTocando.length;
    var novo = (idxTocando + passo + n) % n;
    if (listaTocando === canais) {
      canalIdx = novo;
      marcarCanal();
    }
    tocar(listaTocando, novo);
    mostrarInfoCheio();
  }

  // ── Ir para um canal (número digitado, último canal, guia, lembrete) ─
  // Procura o canal na lista que está na tela e, depois, nas categorias já baixadas (as bloqueadas por senha ficam de fora).
  function acharNasListas(testar) {
    var i, k;
    for (i = 0; i < canais.length; i++) {
      if (testar(canais[i], i, true)) { return { catI: catCarregada, lista: canais, idx: i }; }
    }
    for (k = 0; k < categorias.length; k++) {
      var c = categorias[k];
      if (c.especial || categoriaTrancada(c) || !cacheCanais[c.category_id]) { continue; }
      var l = VLTV.parental.filtrarItens(cacheCanais[c.category_id], 'canais');
      for (i = 0; i < l.length; i++) {
        if (testar(l[i], i, false)) { return { catI: k, lista: l, idx: i }; }
      }
    }
    return null;
  }

  // Toca o canal achado, levando a lista da tela para a categoria dele quando for outra.
  function tocarAchado(r, reserva) {
    if (!r) {
      if (reserva) { tocar([reserva], 0); }
      return;
    }
    var id = String(r.lista[r.idx].stream_id);
    if (r.lista !== canais && r.catI >= 0 && r.catI !== catCarregada) {
      semAutoplay = true;
      catIdx = r.catI;
      marcarCategoria();
      carregarCanais(r.catI, false);
      semAutoplay = false;
    }
    var j = indiceDoCanal(canais, id);
    if (j !== -1) {
      canalIdx = j;
      marcarCanal();
      tocar(canais, j);
    } else {
      tocar(r.lista, r.idx);
    }
  }

  function irParaCanal(canal) {
    var id = String(canal.stream_id);
    tocarAchado(acharNasListas(function (c) { return String(c.stream_id) === id; }), canal);
  }

  // Canal pedido de fora (lembrete): abre e já em tela cheia.
  function assistirCanal(canal) {
    irParaCanal(canal);
    if (!cheio) { entrarCheio(); } else { mostrarInfoCheio(); }
  }

  // ── Número do canal ───────────────────────────────────────────────
  function porNumero(n) {
    return acharNasListas(function (c, i, naTela) {
      return naTela ? numeroDe(c, i) === n : parseInt(c.num, 10) === n;
    });
  }

  function mostrarNumero(extra, erro) {
    if (!elNumero) { return; }
    while (elNumero.firstChild) { elNumero.removeChild(elNumero.firstChild); }
    var d = document.createElement('div');
    d.className = 'num-digitos';
    d.textContent = digitos;
    elNumero.appendChild(d);
    var t = document.createElement('div');
    t.className = 'num-nome' + (erro ? ' erro' : '');
    t.textContent = extra || '';
    elNumero.appendChild(t);
    elNumero.classList.remove('escondida');
  }

  function esconderNumero() {
    if (elNumero) { elNumero.classList.add('escondida'); }
  }

  function limparNumero() {
    clearTimeout(timerNumero);
    digitos = '';
    esconderNumero();
  }

  function digitar(d) {
    if (digitos.length >= MAX_DIGITOS) { return; }
    clearTimeout(timerNumeroMsg);
    digitos += d;
    var r = digitos === '0' ? null : porNumero(parseInt(digitos, 10));
    var nome = r ? (r.lista[r.idx].name || '') : (digitos === '0' ? (anterior ? (anterior.name || '') : '') : 'Canal não encontrado');
    mostrarNumero(nome, !r && digitos !== '0');
    clearTimeout(timerNumero);
    timerNumero = setTimeout(confirmarNumero, TEMPO_NUMERO_MS);
  }

  function confirmarNumero() {
    clearTimeout(timerNumero);
    var d = digitos;
    digitos = '';
    if (!d) { esconderNumero(); return; }
    if (d === '0') { esconderNumero(); ultimoCanal(); return; }
    var n = parseInt(d, 10);
    var r = porNumero(n);
    var meuId = ++idNumero;
    function achou(r2) {
      esconderNumero();
      tocarAchado(r2);
      if (cheio) { mostrarInfoCheio(); }
    }
    function naoAchou() {
      mostrarNumero('Canal não encontrado', true);
      timerNumeroMsg = setTimeout(esconderNumero, 1500);
    }
    if (r) { achou(r); return; }
    // Não está nas categorias já baixadas: baixa as que faltam (aos poucos) até achar.
    digitos = d;
    mostrarNumero('Procurando canal...');
    digitos = '';
    baixarFaltantes(function () { return !!porNumero(n); }, function () {
      if (meuId !== idNumero || digitos) { return; }   // o usuário já digitou outro número
      var r2 = porNumero(n);
      if (r2) { achou(r2); } else { naoAchou(); }
    });
  }

  // Baixa (3 por vez) as categorias que ainda não estão em memória, parando quando "achou()" der verdadeiro.
  function baixarFaltantes(achou, pronto) {
    var fila = [];
    categorias.forEach(function (c) {
      if (!c.especial && !categoriaTrancada(c) && !cacheCanais[c.category_id]) { fila.push(c); }
    });
    if (fila.length === 0) { pronto(); return; }
    var abertura = idAbertura;
    var i = 0;
    var ativas = 0;
    var terminou = false;
    buscasDoUsuario++;
    function fim() {
      if (terminou) { return; }
      terminou = true;
      buscasDoUsuario = Math.max(0, buscasDoUsuario - 1);
      pronto();
    }
    function proximo() {
      if (terminou) { return; }
      if (abertura !== idAbertura || achou() || (i >= fila.length && ativas === 0)) { fim(); return; }
      while (ativas < 3 && i < fila.length) {
        (function (c) {
          ativas++;
          VLTV.api.canaisAoVivo(c.category_id).then(function (l) {
            cacheCanais[c.category_id] = l;
            cacheQuando[c.category_id] = new Date().getTime();
            guardarCat(c.category_id, l);
          }, function () { /* essa categoria fica para depois */ }).then(function () { ativas--; proximo(); });
        })(fila[i++]);
      }
    }
    proximo();
  }

  // Volta para o canal que estava antes (de novo: volta para este).
  function ultimoCanal() {
    if (!anterior) { return; }
    var a = anterior;
    irParaCanal(a);
    if (cheio) { mostrarInfoCheio(); }
  }

  function digitoDe(k) {
    if (k >= 48 && k <= 57) { return String(k - 48); }
    if (k >= 96 && k <= 105) { return String(k - 96); }
    return null;
  }

  // ── Guia de programação em grade ──────────────────────────────────
  function abrirGuia() {
    if (!VLTV.guia) { return; }
    var lista = canais.length > 0 ? canais : (listaTocando || []);
    if (lista.length === 0) { return; }
    var idx = canalIdx;
    if (tocando) {
      var p = indiceDoCanal(lista, tocando.stream_id);
      if (p !== -1) { idx = p; }
    }
    limparNumero();
    clearTimeout(timerInfo);
    infoCheio.classList.add('escondida');
    VLTV.guia.abrir(lista, idx, {
      assistir: function (canal) { assistirCanal(canal); },
      fechou: function () { }
    }, tituloCanais.textContent);
  }

  if (btnGuia) { btnGuia.addEventListener('click', abrirGuia); }

  // Troca a ordem (Padrão → A–Z → Z–A → Padrão), refaz a lista na tela e mantém o cursor e o canal que está tocando.
  function alternarOrdem() {
    ordem = ORDENS[(ORDENS.indexOf(ordem) + 1) % ORDENS.length];
    gravarOrdem(ordem);
    mostrarOrdem();
    if (catCarregada < 0 || canais.length === 0) { return; }
    var idSel = canais[canalIdx] ? canais[canalIdx].stream_id : null;
    var eraLista = (listaTocando === canais);
    var tinhaEstrela = focoEstrela;
    var cat = categorias[catCarregada];
    if (!cat) { return; }
    var fonte = cat.especial === 'fav' ? VLTV.dados.favoritosDe('canais') : cacheCanais[cat.category_id];
    if (!fonte) { return; }
    aplicarCanais(fonte, false);
    if (idSel !== null) {
      var j = indiceDoCanal(canais, idSel);
      if (j !== -1) { canalIdx = j; marcarCanal(); }
    }
    if (eraLista && tocando) {
      var p = indiceDoCanal(canais, tocando.stream_id);
      if (p !== -1) { listaTocando = canais; idxTocando = p; marcarTocando(); }
    }
    if (foco === 'canais' && tinhaEstrela) { definirEstrela(true); }
  }
  mostrarOrdem();
  if (btnOrdem) { btnOrdem.addEventListener('click', alternarOrdem); }

  // ── Controle remoto ───────────────────────────────────────────────
  function mover(passo) {
    if (canais.length === 0) { return; }
    canalIdx = Math.max(0, Math.min(canais.length - 1, canalIdx + passo));
    marcarCanal();
  }

  function teclaCheio(k) {
    if (k === TECLA.VOLTAR || k === TECLA.ESC) { sairCheio(); }
    else if (k === TECLA.ENTER) { mostrarInfoCheio(); }
    else if (k === TECLA.CIMA || k === TECLA.CH_MENOS || k === TECLA.PG_BAIXO) { trocarCanal(-1); }
    else if (k === TECLA.BAIXO || k === TECLA.CH_MAIS || k === TECLA.PG_CIMA) { trocarCanal(1); }
    else if (k === TECLA.ESQ || k === TECLA.DIR) { abrirGuia(); }
    return true;
  }

  function teclaCategorias(k) {
    if (k === TECLA.CIMA || k === TECLA.BAIXO) {
      var novo = catIdx + (k === TECLA.CIMA ? -1 : 1);
      if (novo >= 0 && novo < categorias.length) {
        catIdx = novo;
        marcarCategoria();
      }
      return true;
    }
    if (k === TECLA.DIR) {
      if (falhaCategorias) { abrir(aoSair); } else { irParaCanais(); }
      return true;
    }
    if (k === TECLA.ENTER) {
      if (falhaCategorias) { abrir(aoSair); } else { escolherCategoria(); }
      return true;
    }
    return false;
  }

  function teclaCanais(k) {
    if (k === TECLA.AMARELO) { alternarFavoritoCanal(); return true; }
    if (focoBotaoGuia) {
      // No botão: OK abre o guia; esquerda/cima voltam para a estrela. Nada abre sozinho.
      if (k === TECLA.ENTER) { abrirGuia(); return true; }
      if (k === TECLA.DIR) { definirBotaoGuia(false); definirBotaoOrdem(true); return true; }
      if (k === TECLA.ESQ || k === TECLA.CIMA) { definirEstrela(true); return true; }
      return true;   // as outras teclas não fazem nada enquanto o botão está em foco
    }
    if (focoBotaoOrdem) {
      // No botão Ordem: OK troca a ordem; esquerda volta para o botão do guia; cima volta para a estrela.
      if (k === TECLA.ENTER) { alternarOrdem(); return true; }
      if (k === TECLA.ESQ) { definirBotaoOrdem(false); definirBotaoGuia(true); return true; }
      if (k === TECLA.CIMA) { definirEstrela(true); return true; }
      return true;
    }
    if (focoEstrela) {
      if (k === TECLA.ENTER) { alternarFavoritoCanal(); return true; }
      if (k === TECLA.ESQ) { definirEstrela(false); return true; }
      if (k === TECLA.DIR) { definirEstrela(false); definirBotaoGuia(true); return true; }
    } else if (k === TECLA.DIR) {
      if (canais.length > 0) { definirEstrela(true); }
      return true;
    }
    if (k === TECLA.ESQ) { voltarParaCategorias(); }
    else if (k === TECLA.CIMA) { mover(-1); }
    else if (k === TECLA.BAIXO) { mover(1); }
    else if (k === TECLA.PG_CIMA || k === TECLA.CH_MAIS) { mover(-8); }
    else if (k === TECLA.PG_BAIXO || k === TECLA.CH_MENOS) { mover(8); }
    else if (k === TECLA.ENTER) {
      var canal = canais[canalIdx];
      if (!canal) { return true; }
      if (tocando && tocando.stream_id === canal.stream_id) { entrarCheio(); }
      else { tocar(canais, canalIdx); }
    } else { return false; }
    return true;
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
  function indiceCanal(e) {
    var li = filhoDe(listaCanais, e.target);
    return li ? itensCanais.indexOf(li) : -1;
  }

  listaCats.addEventListener('mousemove', function (e) {
    if (cheio || !cursorAndou(e)) { return; }
    var i = indiceCategoria(e);
    if (i < 0 || (foco === 'cat' && i === catIdx)) { return; }
    if (foco !== 'cat') { voltarParaCategorias(); }
    catIdx = i;
    marcarCategoria();
  });
  listaCats.addEventListener('click', function (e) {
    if (cheio) { return; }
    var i = indiceCategoria(e);
    if (i < 0) { return; }
    if (foco !== 'cat') { voltarParaCategorias(); }
    catIdx = i;
    marcarCategoria();
    teclaCategorias(TECLA.ENTER);      // abre a categoria, igual ao OK
  });

  listaCanais.addEventListener('mousemove', function (e) {
    if (cheio || !cursorAndou(e)) { return; }
    var i = indiceCanal(e);
    if (i < 0) { return; }
    var naEstrela = dentroDe(e.target, 'estrela', itensCanais[i]);
    if (foco === 'canais' && i === canalIdx && naEstrela === focoEstrela) { return; }
    if (foco !== 'canais') { irParaCanais(); }
    canalIdx = i;
    marcarCanal();
    definirEstrela(naEstrela);
  });
  listaCanais.addEventListener('click', function (e) {
    if (cheio) { return; }
    var i = indiceCanal(e);
    if (i < 0) { return; }
    var naEstrela = dentroDe(e.target, 'estrela', itensCanais[i]);
    if (foco !== 'canais') { irParaCanais(); }
    canalIdx = i;
    marcarCanal();
    definirEstrela(naEstrela);
    teclaCanais(TECLA.ENTER);          // na estrela: favorita; no canal: toca (ou abre em tela cheia se já está tocando)
  });

  // Roda do controle: arrasta a lista para cima/baixo e o destaque acompanha o cursor.
  function completarCanais() {
    while (renderizados < canais.length && listaCanais.scrollTop + listaCanais.clientHeight > listaCanais.scrollHeight - 700) { renderMais(); }
  }

  VLTV.aoRodar(listaCats, function (sentido, e, forca) {
    if (cheio) { return; }
    VLTV.rolarRoda(listaCats, sentido, forca);
    var li = VLTV.filhoNoPonto(listaCats, e.clientX, e.clientY);
    var i = li ? itensCats.indexOf(li) : -1;
    if (i >= 0 && !(foco === 'cat' && i === catIdx)) {
      if (foco !== 'cat') { voltarParaCategorias(); }
      catIdx = i;
      if (liSelCat) { liSelCat.classList.remove('sel'); }
      liSelCat = itensCats[catIdx];
      if (liSelCat) { liSelCat.classList.add('sel'); }
    }
  });

  VLTV.aoRodar(listaCanais, function (sentido, e, forca) {
    if (cheio || canais.length === 0) { return; }
    if (sentido > 0) { completarCanais(); }
    VLTV.rolarRoda(listaCanais, sentido, forca);
    completarCanais();
    var li = VLTV.filhoNoPonto(listaCanais, e.clientX, e.clientY);
    var i = li ? itensCanais.indexOf(li) : -1;
    if (i >= 0 && !(foco === 'canais' && i === canalIdx && !focoEstrela)) {
      if (foco !== 'canais') { irParaCanais(); }
      canalIdx = i;
      if (liSelCanal) { liSelCanal.classList.remove('sel'); liSelCanal.classList.remove('foco-estrela'); }
      liSelCanal = itensCanais[canalIdx] || null;
      definirEstrela(false);
      if (liSelCanal) { liSelCanal.classList.add('sel'); }
    }
    cuidarLogos();   // rolagem pelo ponteiro também carrega as logos
  });

  // Tela cheia: clicar na imagem mostra/esconde as informações (igual ao OK).
  caixaPlayer.addEventListener('click', function () {
    if (cheio) { teclaCheio(TECLA.ENTER); }
    else if (tocando) { entrarCheio(); }
  });

  // Devolve true se a tecla foi usada por esta tela.
  function tecla(k) {
    // Guia de programação aberto: ele fica com todas as teclas.
    if (VLTV.guia && VLTV.guia.aberto()) { return VLTV.guia.tecla(k); }

    // Número do canal e atalhos (valem na lista e em tela cheia).
    var dig = digitoDe(k);
    if (dig !== null) { digitar(dig); return true; }
    if (digitos) {
      if (k === TECLA.ENTER) { confirmarNumero(); return true; }
      if (k === TECLA.VOLTAR || k === TECLA.ESC) { limparNumero(); return true; }
    }
    if (k === TECLA.VERDE) { ultimoCanal(); return true; }
    if (k === TECLA.AZUL || k === TECLA.GUIA) { abrirGuia(); return true; }

    if (cheio) { return teclaCheio(k); }

    if (k === TECLA.VERMELHO) { alternarOrdem(); return true; }

    if (k === TECLA.VOLTAR || k === TECLA.ESC) {
      if (focoBotaoGuia || focoBotaoOrdem) { definirEstrela(true); }
      else if (focoEstrela) { definirEstrela(false); }
      else if (foco === 'canais') { voltarParaCategorias(); }
      else { sair(); }
      return true;
    }
    return foco === 'cat' ? teclaCategorias(k) : teclaCanais(k);
  }

  // ── Preparo em segundo plano ──────────────────────────────────────
  // Assim que o app abre (e a Home aparece), já busca no servidor as categorias e os canais da primeira categoria.
  // Quando o usuário entra em TV ao vivo, tudo já está em memória e a tela abre completa, sem lado vazio.
  var TTL_PREPARO_MS = 10 * 60 * 1000;   // depois disso, mostra o que tem e atualiza em segundo plano
  var listaDoCache = '';
  var prep = { lista: '', brutas: null, quando: 0, promessa: null };

  // Se o cliente trocou de lista, joga fora tudo que veio da lista anterior.
  function validarCacheLista() {
    var listaAtual = VLTV.listas.idAtiva();
    if (listaAtual !== listaDoCache) {
      cacheCanais = {};
      cacheQuando = {};
      emVoo = {};
      listaDoCache = listaAtual;
    }
    if (prep.lista !== listaAtual) {
      prep = { lista: listaAtual, brutas: null, quando: 0, promessa: null };
    }
    return listaAtual;
  }

  // Categorias na ordem da tela (Favoritos primeiro) e qual delas abre primeiro.
  function montarCategorias(brutas) {
    return [CAT_FAV].concat(VLTV.parental.filtrarCategorias('canais', brutas));
  }
  function categoriaInicial(cats) {
    // Abre em Favoritos se já tem algum canal marcado; senão na primeira categoria de verdade (que não esteja bloqueada).
    var inicio = VLTV.dados.favoritosDe('canais').length > 0 ? 0 : 1;
    while (inicio < cats.length - 1 && categoriaTrancada(cats[inicio])) { inicio++; }
    if (categoriaTrancada(cats[inicio])) { inicio = 0; }
    return inicio;
  }

  // ── Guardado na TV (sobrevive ao fechar o app) ────────────────────
  // Guarda só o essencial: as categorias e os canais da primeira categoria. Na próxima abertura, a tela já nasce completa
  // e o app atualiza tudo escondido logo em seguida. Se não couber (armazenamento pequeno), simplesmente não guarda.
  var VALIDADE_DISCO_MS = 3 * 24 * 60 * 60 * 1000;   // mais velho que isso: ignora
  var LIMITE_DISCO_CHARS = 1200000;                  // ~1,2 MB de texto para os canais

  function donoDisco() {
    var s = null;
    try { s = VLTV.sessao.ler(); } catch (e) { s = null; }
    return s ? (s.modo === 'm3u' ? 'm3u' : (s.user || 'padrao')) : 'padrao';
  }
  function chaveDisco() {
    return 'vltv_live_prep_' + ((VLTV.config && VLTV.config.VERSAO) || '') + '_' + donoDisco() + '_' + (VLTV.listas.idAtiva() || 'x');
  }

  // ── Canais de cada categoria guardados na TV ──────────────────────
  // Toda categoria baixada (ao abrir, ou pela sincronização em segundo plano) é guardada no armazém da TV (IndexedDB).
  // Na próxima vez, ela aparece na hora, sem esperar o servidor e sem piscar; se estiver velha, é atualizada escondido.
  // Um pequeno índice (categoria -> quando foi guardada) deixa a sincronização pular o que já está guardado.
  // A chave do índice começa com "vltv_live_prep_": é apagada junto quando troca de painel ou em Limpar cache.
  var VALIDADE_SYNC_MS = 6 * 60 * 60 * 1000;   // guardada há menos que isso: a sincronização não baixa de novo
  var emVoo = {};                               // downloads em andamento (categoria -> promessa): clicar duas vezes não pede duas vezes

  function usaArmazem() { return !!VLTV.armazem && !(VLTV.m3u && VLTV.m3u.ativo && VLTV.m3u.ativo()); }
  function chaveCat(id) { return 'vltv_livecat_' + donoDisco() + '_' + (VLTV.listas.idAtiva() || 'x') + '_' + id; }
  function chaveIndice() { return 'vltv_live_prep_idx_' + donoDisco() + '_' + (VLTV.listas.idAtiva() || 'x'); }
  function lerIndice() {
    try { return JSON.parse(localStorage.getItem(chaveIndice()) || '{}') || {}; } catch (e) { return {}; }
  }

  function guardarCat(id, lista) {
    try {
      if (!usaArmazem() || id === '__kids24__' || !lista || lista.length === 0 || gigante(lista)) { return; }
      VLTV.armazem.gravar(chaveCat(id), lista, true);        // true: não ocupa a memória das listas de Filmes e Séries
      var idx = lerIndice();
      idx[id] = new Date().getTime();
      localStorage.setItem(chaveIndice(), JSON.stringify(idx));
    } catch (e) { /* sem espaço: segue sem guardar */ }
  }

  // Resolve com { valor, t } ou null (nunca falha).
  function lerCat(id) {
    if (!usaArmazem() || id === '__kids24__') { return Promise.resolve(null); }
    return VLTV.armazem.ler(chaveCat(id), true).then(function (reg) {
      return reg && Array.isArray(reg.valor) && reg.valor.length > 0 && !gigante(reg.valor) ? reg : null;
    }, function () { return null; });
  }

  // Baixa uma categoria (um pedido só por categoria), põe em memória e guarda na TV. quieto = segundo plano.
  function buscarCat(id, quieto) {
    if (emVoo[id]) { return emVoo[id]; }
    var minhaLista = listaDoCache;
    var chamada = quieto
      ? VLTV.api.quieto(function () { return VLTV.api.canaisAoVivo(id); })
      : VLTV.api.canaisAoVivo(id);
    var p = chamada.then(function (lista) {
      delete emVoo[id];
      if (minhaLista === listaDoCache) {                       // não trocou de lista no meio do caminho
        if (gigante(lista)) { cacheCanais = {}; cacheQuando = {}; }   // abre espaço: solta as outras categorias
        cacheCanais[id] = lista;
        cacheQuando[id] = new Date().getTime();
        guardarCat(id, lista);
      }
      return lista;
    }, function (erro) { delete emVoo[id]; throw erro; });
    emVoo[id] = p;
    return p;
  }

  // Atualização escondida de uma categoria que já está na tela ou na TV (a lista na tela não muda).
  function atualizarCat(id) {
    if (emVoo[id]) { return; }
    buscarCat(id, true).then(null, function () { /* fica com a que já tem */ });
  }

  // A sincronização pula o que já está em memória fresco ou guardado há pouco tempo.
  function categoriaProntaSync(id) {
    if (categoriaFresca(id)) { return true; }
    var t = lerIndice()[id];
    return !!t && (new Date().getTime() - t) < VALIDADE_SYNC_MS;
  }

  function primeiraCategoriaReal(brutas) {
    var cats = montarCategorias(brutas || []);
    for (var k = 0; k < cats.length; k++) {
      if (!cats[k].especial && !categoriaTrancada(cats[k])) { return cats[k]; }
    }
    return null;
  }

  function gravarNoDiscoAgora() {
    try {
      if (!prep.brutas) { return; }
      var cat = primeiraCategoriaReal(prep.brutas);
      var pacote = { t: new Date().getTime(), brutas: prep.brutas, catId: null, canais: null };
      if (cat && cacheCanais[cat.category_id] && !gigante(cacheCanais[cat.category_id])) {
        var texto = JSON.stringify(cacheCanais[cat.category_id]);
        if (texto.length <= LIMITE_DISCO_CHARS) { pacote.catId = cat.category_id; pacote.canais = cacheCanais[cat.category_id]; }
      }
      localStorage.setItem(chaveDisco(), JSON.stringify(pacote));
      if (VLTV.marcar) { VLTV.marcar('live-gravar-disco'); }
    } catch (e) { /* sem espaço ou sem armazenamento: segue sem guardar */ }
  }

  // Guardar na TV transforma as listas em texto (trava um instante): só acontece com o controle parado.
  var gravacaoPendente = false;
  function gravarNoDisco() {
    if (gravacaoPendente) { return; }
    gravacaoPendente = true;
    var executar = function () { gravacaoPendente = false; gravarNoDiscoAgora(); };
    if (VLTV.quandoLivre) { VLTV.quandoLivre(false, executar, 60000); } else { executar(); }
  }

  // Se o app acabou de abrir e ainda não tem nada em memória, usa o que ficou guardado (marcado como velho: atualiza escondido).
  function lerDoDisco() {
    try {
      if (prep.brutas || prep.promessa) { return; }
      var texto = localStorage.getItem(chaveDisco());
      if (!texto) { return; }
      var pacote = JSON.parse(texto);
      if (!pacote || !pacote.brutas || !pacote.brutas.length || (new Date().getTime() - (pacote.t || 0)) > VALIDADE_DISCO_MS) { return; }
      prep.brutas = pacote.brutas;
      prep.quando = 0;                                   // velho de propósito: a tela abre e o app atualiza escondido
      if (pacote.catId && pacote.canais && !cacheCanais[pacote.catId]) {
        cacheCanais[pacote.catId] = pacote.canais;
        cacheQuando[pacote.catId] = 0;
      }
    } catch (e) { /* guardado estragado: ignora */ }
  }

  // Sincronização silenciosa: depois da primeira categoria, baixa os canais das outras, uma por vez e com folga,
  // para trocar de categoria ser instantâneo. Dá passagem quando o usuário está esperando algo e quando o vídeo da Home/filme está tocando.
  var PAUSA_SYNC_MS = 700;                 // folga entre uma categoria e outra
  var VALIDADE_CANAIS_MS = 30 * 60 * 1000; // depois disso a categoria é baixada de novo, escondido
  var syncPausada = false;                 // vídeo (filme/série) em tela cheia: anda devagar (ou espera, se a chave mandar)
  var syncRodando = false;
  var RITMO_VIDEO_MS = 4000;               // um passo a cada 4 s enquanto toca vídeo ou canal em tela cheia
  function esperaTotalNoVideo() { return !!(VLTV.config && VLTV.config.SEGUNDO_PLANO_DURANTE_VIDEO === false); }
  function tocandoVideo() { return syncPausada || cheio; }

  // "Fresca" = baixada depois que o usuário entrou na TV ao vivo (e há menos de 30 min). Assim, cada vez que ele volta
  // em Canais o app confere o painel de novo: a lista guardada aparece na hora e a nova entra logo em seguida.
  var entradaEm = 0;
  function categoriaFresca(id) {
    var quando = cacheQuando[id] || 0;
    return !!cacheCanais[id] && quando >= entradaEm && (new Date().getTime() - quando) < VALIDADE_CANAIS_MS;
  }

  function assinaturaCanais(lista) {
    return lista.map(function (c) { return [c.stream_id, c.name, c.stream_icon, c.num].join('|'); }).join('\n');
  }
  function assinaturaCats(lista) {
    return lista.map(function (c) { return [c.category_id, c.category_name].join('|'); }).join('\n');
  }

  // Confere a categoria que está na tela e troca a lista na hora se algo mudou no painel.
  function atualizarNaTela(cid, req) {
    if (gigante(cacheCanais[cid])) { return; }   // baixar de novo dobraria a memória com o canal tocando
    buscarCat(cid, false).then(function (bruta) {
      if (req !== idReqCanais || !bruta || bruta.length === 0) { return; }
      var nova = ordenarCanais(VLTV.parental.filtrarItens(bruta, 'canais'));
      if (assinaturaCanais(nova) === assinaturaCanais(canais)) { return; }
      trocarListaNaTela(nova);
    }, function () { /* sem rede: fica com a que já está na tela */ });
  }

  // Troca os canais sem perder o canal marcado nem interromper o que está tocando.
  function trocarListaNaTela(nova) {
    var marcado = canais[canalIdx] ? String(canais[canalIdx].stream_id) : '';
    var eraDaTela = listaTocando === canais;
    canais = nova;
    canalIdx = 0;
    renderizados = 0;
    itensCanais = [];
    liSelCanal = null;
    liTocando = null;
    esvaziar(listaCanais);
    if (nova.length === 0) {
      mensagemLista(listaCanais, 'Nenhum canal nesta categoria.');
      if (foco === 'canais') { trocarFoco('cat'); }
      return;
    }
    var i;
    for (i = 0; i < nova.length; i++) {
      if (String(nova[i].stream_id) === marcado) { canalIdx = i; break; }
    }
    if (eraDaTela && tocando) {
      for (i = 0; i < nova.length; i++) {
        if (String(nova[i].stream_id) === String(tocando.stream_id)) {
          listaTocando = nova;
          idxTocando = i;
          tocando = nova[i];
          break;
        }
      }
    }
    renderMais();
    marcarCanal();
    marcarTocando();
    atualizarFoco();
  }

  // Ao entrar na TV ao vivo: confere se entrou, saiu ou mudou de nome alguma categoria.
  function revalidarCategorias(abertura) {
    var minha = prep;
    VLTV.api.categoriasAoVivo().then(function (brutas) {
      if (abertura !== idAbertura || prep !== minha || !brutas || brutas.length === 0) { return; }
      var mudou = assinaturaCats(brutas) !== assinaturaCats(prep.brutas || []);
      prep.brutas = brutas;
      prep.quando = new Date().getTime();
      if (!mudou) { return; }
      var marcada = categorias[catIdx] && categorias[catIdx].category_id;
      var naTela = categorias[catCarregada] && categorias[catCarregada].category_id;
      categorias = montarCategorias(brutas);
      renderCategorias();
      var novaMarcada = -1;
      var novaNaTela = -1;
      categorias.forEach(function (c, i) {
        if (c.category_id === marcada) { novaMarcada = i; }
        if (c.category_id === naTela) { novaNaTela = i; }
      });
      catIdx = novaMarcada >= 0 ? novaMarcada : categoriaInicial(categorias);
      catCarregada = novaNaTela;
      marcarCategoria();
      marcarCarregada();
      if (novaNaTela < 0) {
        if (foco === 'canais') { trocarFoco('cat'); }
        carregarCanais(catIdx, false);
      } else {
        atualizarFoco();
      }
      gravarNoDisco();
    }, function () { /* sem rede: fica com as categorias atuais */ });
  }

  function temGigante() {
    return Object.keys(cacheCanais).some(function (k) { return gigante(cacheCanais[k]); });
  }

  function sincronizar() {
    if (temGigante()) { return; }
    if (syncRodando || !prep.brutas) { return; }
    var minha = prep;
    var fila = montarCategorias(minha.brutas).filter(function (c) {
      return !c.especial && !categoriaTrancada(c);    // Favoritos já está na TV; categorias +18 bloqueadas não são baixadas
    });
    // Só as primeiras categorias são baixadas sozinhas (as outras carregam quando você abre). Baixar todas travava o controle.
    var maxCats = (VLTV.config && typeof VLTV.config.LIVE_SYNC_MAX_CATEGORIAS === 'number') ? VLTV.config.LIVE_SYNC_MAX_CATEGORIAS : 8;
    if (maxCats > 0 && fila.length > maxCats) { fila = fila.slice(0, maxCats); }
    var i = 0;
    var baixouAlgo = false;
    syncRodando = true;

    function proximo() {
      if (prep !== minha || (tocandoVideo() && esperaTotalNoVideo())) { syncRodando = false; return; }   // trocou de lista, ou vídeo tocando com a chave em false
      if (temGigante()) { syncRodando = false; return; }
      if (buscasDoUsuario > 0) { setTimeout(proximo, 1000); return; }          // o usuário está esperando: ele passa na frente
      if (VLTV.segundoPlanoLivre && !VLTV.segundoPlanoLivre(true)) { setTimeout(proximo, 400); return; }   // passo leve: anda com o controle em uso, recua se a TV travar   // mexendo no controle: espera parar (baixar e ler a lista trava um instante)
      while (i < fila.length && categoriaProntaSync(fila[i].category_id)) { i++; }
      if (i >= fila.length) { syncRodando = false; if (baixouAlgo) { gravarNoDisco(); } return; }    // tudo sincronizado
      var cat = fila[i++];
      baixouAlgo = true;
      buscarCat(cat.category_id, true)
        .then(function () { /* já ficou em memória e guardada na TV */ })
        .catch(function () { /* essa categoria carrega sozinha quando for aberta */ })
        .then(function () { setTimeout(proximo, tocandoVideo() ? RITMO_VIDEO_MS : PAUSA_SYNC_MS); });
    }
    setTimeout(proximo, PAUSA_SYNC_MS);
  }

  // Pausa durante o vídeo em tela cheia (filme/série) para não disputar internet com a imagem.
  function pausarSync(sim) {
    var estavaPausada = syncPausada;
    syncPausada = !!sim;
    if (!sim && estavaPausada) { preparar(); }   // voltou do vídeo: retoma de onde parou
  }

  function preparar() {
    try {
      if (VLTV.config && VLTV.config.PREPARO_CANAIS === false) { return; }
      if (!VLTV.listas || !VLTV.api || !VLTV.api.temConteudo('ao_vivo')) { return; }
      validarCacheLista();
      lerDoDisco();
      if (prep.promessa) { return; }                                         // já está buscando
      if (prep.brutas && (new Date().getTime() - prep.quando) < TTL_PREPARO_MS) { sincronizar(); return; }   // categorias frescas: só continua a sincronização
      var minha = prep;
      minha.promessa = VLTV.api.categoriasAoVivo()
        .then(function (brutas) {
          if (prep !== minha) { return; }                                    // trocou de lista no meio do caminho
          var cats = montarCategorias(brutas || []);
          var cat = cats[categoriaInicial(cats)];
          var guardar = function () { minha.brutas = brutas || []; minha.quando = new Date().getTime(); };
          if (!cat || cat.especial === 'fav' || categoriaTrancada(cat) || categoriaFresca(cat.category_id)) { guardar(); return; }   // já baixada há pouco: não baixa de novo
          // As categorias só ficam "prontas" depois que os canais da primeira também chegaram: a tela abre completa de uma vez.
          return VLTV.api.canaisAoVivo(cat.category_id)
            .then(function (lista) { if (prep === minha) { cacheCanais[cat.category_id] = lista; cacheQuando[cat.category_id] = new Date().getTime(); guardarCat(cat.category_id, lista); } })
            .catch(function () { /* sem canais prontos: a tela busca sozinha ao abrir */ })
            .then(guardar);
        })
        .catch(function () { /* sem rede agora: a tela busca sozinha ao abrir */ })
        .then(function () { minha.promessa = null; if (prep === minha) { gravarNoDisco(); } sincronizar(); });
    } catch (e) { /* o preparo nunca pode atrapalhar o app */ }
  }

  // ── Entrada e saída da tela ───────────────────────────────────────
  var idAbertura = 0;

  // inicial (opcional): canal que deve abrir já em tela cheia (lembrete do guia).
  function abrir(callbackSair, inicial) {
    aoSair = callbackSair;
    pendenteCanal = inicial || null;
    if (VLTV.segurarFundo) { VLTV.segurarFundo(8000); }   // entrou em TV ao vivo: o segundo plano sai da frente enquanto a tela abre
    limparNumero();
    anterior = null;
    var listaAtual = validarCacheLista();
    lerDoDisco();
    var minhaAbertura = ++idAbertura;
    entradaEm = new Date().getTime();
    cheio = false;
    caixaPlayer.classList.remove('cheio');
    infoCheio.classList.add('escondida');
    falhaCategorias = false;
    categorias = [];
    canais = [];
    catIdx = 0;
    catCarregada = -1;
    trocarFoco('cat');
    tituloCanais.textContent = 'Canais';
    definirEstrela(false);

    // Mostra as categorias e já abre a primeira. Se os canais dela estão em memória, aparecem junto, na mesma hora.
    function mostrarCategorias(brutas) {
      if (brutas.length === 0) {
        categorias = [];
        mensagemLista(listaCats, 'Nenhuma categoria encontrada.');
        mensagemLista(listaCanais, '');
        return;
      }
      categorias = montarCategorias(brutas);
      renderCategorias();
      catIdx = categoriaInicial(categorias);
      marcarCategoria();
      carregarCanais(catIdx, false);
    }

    function buscarAgora() {
      mensagemLista(listaCats, 'Carregando categorias...');
      mensagemLista(listaCanais, '');
      VLTV.api.categoriasAoVivo()
        .then(function (brutas) {
          if (minhaAbertura !== idAbertura) { return; }
          prep.brutas = brutas || [];
          prep.quando = new Date().getTime();
          mostrarCategorias(prep.brutas);
          setTimeout(gravarNoDisco, 2000);   // dá tempo de os canais da primeira categoria chegarem
        })
        .catch(function () {
          if (minhaAbertura !== idAbertura) { return; }
          falhaCategorias = true;
          mensagemLista(listaCats, 'Não foi possível carregar. Pressione OK para tentar de novo.');
        });
    }

    // Se a lista não carregar (ou o canal não estiver nela), abre o canal mesmo assim depois de um tempo.
    if (inicial) {
      setTimeout(function () {
        if (pendenteCanal === inicial && minhaAbertura === idAbertura) {
          pendenteCanal = null;
          tocar([inicial], 0);
          entrarCheio();
        }
      }, 7000);
    }

    if (prep.brutas) {
      // Já estava pronto (preparado ao abrir o app): abre completo, sem espera.
      mostrarCategorias(prep.brutas);
      revalidarCategorias(minhaAbertura);   // confere o painel agora e atualiza a tela se mudou
      return;
    }
    if (prep.promessa) {
      // Ainda está buscando: espera terminar (é a mesma busca, não pede de novo) e abre completo.
      mensagemLista(listaCats, 'Carregando categorias...');
      mensagemLista(listaCanais, '');
      prep.promessa.then(function () {
        if (minhaAbertura !== idAbertura) { return; }
        if (prep.brutas && prep.lista === listaAtual) { mostrarCategorias(prep.brutas); } else { buscarAgora(); }
      });
      return;
    }
    buscarAgora();
  }

  function sair() {
    limparNumero();
    sairCheio();
    parar();
    if (aoSair) { aoSair(); }
  }

  VLTV.live = { abrir: abrir, tecla: tecla, preparar: preparar, pausar: pausarSync, parar: parar, assistirCanal: assistirCanal };
})();
