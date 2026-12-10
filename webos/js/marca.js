// VLTV Play - webOS | Marca remota: cores, logo e agendamento por data, tudo pelo painel ADM (sem recompilar).
// Campos lidos de /lg/config (todos opcionais; vazio = fica o padrão azul do app):
//   cor_destaque, cor_fundo ............ cores do app            | cor_inicio, cor_fim ... período das cores (AAAA-MM-DD)
//   cor_logo ........................... cor da logo VL e do "PLAY" (ex.: #2563eb)
//   logo_url ........................... endereço https de uma imagem PNG (troca a logo em TODAS as telas)
//   logo_inicio, logo_fim .............. período da logo (AAAA-MM-DD). Fora do período, volta a logo padrão
//   aviso_inicio (+ aviso_ate já existente) .. período da faixa de campanha na Home
// A última configuração fica guardada na TV: ao abrir o app já aparece certo, mesmo sem internet.
// Qualquer erro (imagem que não carrega, data errada, cor inválida) volta ao padrão do app.
(function () {
  'use strict';
  var VLTV = window.VLTV = window.VLTV || {};
  var CHAVE = 'vltv_marca_cfg1';
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var XLINK_NS = 'http://www.w3.org/1999/xlink';
  var raiz = document.documentElement;
  var grupo = null;            // <g id="vlx-marca">: todo lugar que desenha a logo usa este desenho
  var originais = null;        // filhos originais do desenho (para voltar ao padrão)
  var urlAplicada = '';
  var cfg = {};
  // Controle para NÃO mexer na tela durante a reprodução e para só mexer no que realmente mudou:
  var aplicadas = {};          // cores que já estão no <html> agora (nome -> valor)
  var ultimaAssinatura = null; // última configuração recebida do painel (texto), para ignorar repetidas
  var segurando = false;       // true = canal/filme tocando: guarda a mudança e aplica só depois que sair
  var precisa = false;         // true = chegou mudança enquanto segurava

  function ler() { try { return JSON.parse(localStorage.getItem(CHAVE) || '{}') || {}; } catch (e) { return {}; } }
  function gravar(o) { try { localStorage.setItem(CHAVE, JSON.stringify(o)); } catch (e) { /* ignora */ } }

  // ── datas: compara só o dia (AAAA-MM-DD) pelo relógio da TV ──
  function hoje() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function dataOk(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s || ''); }
  function noPeriodo(inicio, fim) {
    var h = hoje();
    if (dataOk(inicio) && h < inicio) { return false; }
    if (dataOk(fim) && h > fim) { return false; }
    return true;
  }

  // ── cores ──
  function hexOk(x) { return /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/.test(x || ''); }
  function rgbDe(hex) {
    var h = hex.replace('#', '');
    if (h.length === 3) { h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2); }
    return [parseInt(h.substr(0, 2), 16), parseInt(h.substr(2, 2), 16), parseInt(h.substr(4, 2), 16)];
  }
  function misturar(c, alvo, t) {   // t = 0..1 (quanto vai em direção ao alvo: 255 = clarear, 0 = escurecer)
    return [Math.round(c[0] + (alvo - c[0]) * t), Math.round(c[1] + (alvo - c[1]) * t), Math.round(c[2] + (alvo - c[2]) * t)];
  }
  function paraHex(c) {
    function p(n) { return ('0' + Math.max(0, Math.min(255, n)).toString(16)).slice(-2); }
    return '#' + p(c[0]) + p(c[1]) + p(c[2]);
  }
  // Só escreve no <html> se o valor for diferente do que já está lá (mexer à toa refaz o desenho da tela inteira).
  var NOMES_CORES = ['--destaque', '--destaque-claro', '--destaque-escuro', '--destaque-rgb', '--destaque-claro-rgb',
    '--fundo', '--fundo-base', '--fundo-topo', '--logo-claro', '--logo-escuro', '--logo-nome'];
  function def(nome, valor) {
    if (aplicadas[nome] === valor) { return; }
    aplicadas[nome] = valor;
    raiz.style.setProperty(nome, valor);
  }
  function tirar(nomes) {
    for (var i = 0; i < nomes.length; i++) {
      if (aplicadas[nomes[i]] === undefined) { continue; }
      delete aplicadas[nomes[i]];
      raiz.style.removeProperty(nomes[i]);
    }
  }

  function aplicarCores(c) {
    var usar = noPeriodo(c.cor_inicio, c.cor_fim);
    if (usar && hexOk(c.cor_destaque)) {
      var b = rgbDe(c.cor_destaque), cl = misturar(b, 255, 0.35), es = misturar(b, 0, 0.30);
      def('--destaque', paraHex(b)); def('--destaque-claro', paraHex(cl)); def('--destaque-escuro', paraHex(es));
      def('--destaque-rgb', b.join(', ')); def('--destaque-claro-rgb', cl.join(', '));
    } else {
      tirar(['--destaque', '--destaque-claro', '--destaque-escuro', '--destaque-rgb', '--destaque-claro-rgb']);
    }
    if (usar && hexOk(c.cor_fundo)) {
      var f = rgbDe(c.cor_fundo);
      def('--fundo', paraHex(f)); def('--fundo-base', paraHex(f)); def('--fundo-topo', paraHex(misturar(f, 255, 0.07)));
    } else {
      tirar(['--fundo', '--fundo-base', '--fundo-topo']);
    }
    // cor da logo VL e do "PLAY": só muda se o painel mandar (cor_logo); fora do período volta ao azul padrão
    if (usar && hexOk(c.cor_logo)) {
      var l = rgbDe(c.cor_logo);
      def('--logo-claro', paraHex(misturar(l, 255, 0.30))); def('--logo-escuro', paraHex(misturar(l, 0, 0.30)));
      def('--logo-nome', paraHex(misturar(l, 255, 0.30)));
    } else {
      tirar(['--logo-claro', '--logo-escuro', '--logo-nome']);
    }
  }

  // ── logo: troca o desenho único (g#vlx-marca); todas as telas usam ele (home, login, perfil, protetor de tela...) ──
  function guardarOriginal() {
    if (originais || !grupo) { return; }
    originais = [];
    for (var i = 0; i < grupo.childNodes.length; i++) { originais.push(grupo.childNodes[i].cloneNode(true)); }
  }
  function limpar() { while (grupo.firstChild) { grupo.removeChild(grupo.firstChild); } }
  function logoPadrao() {
    if (!grupo || !originais || !urlAplicada) { urlAplicada = ''; return; }
    limpar();
    for (var i = 0; i < originais.length; i++) { grupo.appendChild(originais[i].cloneNode(true)); }
    urlAplicada = '';
  }
  function logoCustom(url) {
    if (!grupo || url === urlAplicada) { return; }
    var img = new Image();
    img.onload = function () {                      // só troca depois de baixar de verdade
      guardarOriginal();
      limpar();
      var el = document.createElementNS(SVG_NS, 'image');
      el.setAttribute('x', '0'); el.setAttribute('y', '0'); el.setAttribute('width', '100'); el.setAttribute('height', '100');
      el.setAttribute('preserveAspectRatio', 'xMidYMid meet');
      el.setAttributeNS(XLINK_NS, 'xlink:href', url);
      el.setAttribute('href', url);
      grupo.appendChild(el);
      urlAplicada = url;
    };
    img.onerror = function () { logoPadrao(); };    // não carregou: fica a logo padrão
    img.src = url;
  }
  function aplicarLogo(c) {
    var url = c.logo_url || c.logo || '';
    var vale = /^https:\/\/\S+$/i.test(url) && noPeriodo(c.logo_inicio, c.logo_fim);
    if (vale) { logoCustom(url); } else { logoPadrao(); }
  }

  // ── entrada principal: recebe o que o painel mandou (ou o que ficou guardado) ──
  function aplicar(c) {
    cfg = c || {};
    if (segurando) { precisa = true; return; }   // tocando canal/filme: a tela não é mexida agora
    precisa = false;
    grupo = grupo || document.getElementById('vlx-marca');
    guardarOriginal();
    aplicarCores(cfg);
    aplicarLogo(cfg);
  }

  // Campanha da Home: o período (aviso_inicio até aviso_ate) é decidido aqui.
  function campanhaVale(c) {
    return !!(c && c.aviso_texto) && noPeriodo(c.aviso_inicio, c.aviso_ate);
  }

  VLTV.marca = {
    receber: function (v) {                         // chamado pelo licenca.js a cada consulta ao painel
      var c = {}, k = ['cor_destaque', 'cor_fundo', 'cor_inicio', 'cor_fim', 'cor_logo', 'logo_url', 'logo', 'logo_inicio', 'logo_fim', 'aviso_inicio', 'aviso_ate'];
      for (var i = 0; i < k.length; i++) { if (v && v[k[i]]) { c[k[i]] = v[k[i]]; } }
      var assinatura = JSON.stringify(c);
      if (assinatura === ultimaAssinatura) { return; }   // nada mudou no painel: não mexe em nada
      ultimaAssinatura = assinatura;
      gravar(c);
      aplicar(c);
    },
    // true = canal ou filme tocando: mudanças do painel ficam guardadas e NÃO mexem na tela (o vídeo não engasga).
    // false = saiu da reprodução: se chegou mudança, ela é aplicada agora (antes de a próxima tela aparecer).
    segurar: function (ligado) {
      var antes = segurando;
      segurando = !!ligado;
      if (antes && !segurando) { aplicar(cfg); }
    },
    campanhaVale: campanhaVale,
    reaplicar: function () { aplicar(cfg); }
  };

  // Ao abrir: usa o último que ficou guardado (sem piscar a cor/logo antigas) e confere as datas de hora em hora.
  cfg = ler();
  ultimaAssinatura = JSON.stringify(cfg);
  aplicar(cfg);
  setInterval(function () { aplicar(cfg); }, 3600 * 1000);   // só confere as datas: se nada mudou, não escreve nada
}());
