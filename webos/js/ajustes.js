// VLTV Play - webOS | Configurações: informação geral, controle parental, limpar cache, atualizar e sobre o app.
(function () {
  'use strict';

  var TECLA = { ENTER: 13, ESC: 27, VOLTAR: 461, ESQ: 37, CIMA: 38, DIR: 39, BAIXO: 40 };
  var CH_CHAVE = 'vltv_chave_dispositivo';

  function $(id) { return document.getElementById(id); }

  var menu = $('cfg-menu');
  var titulo = $('cfg-titulo');
  var conteudo = $('cfg-conteudo');

  var ITENS_BASE = [
    { id: 'info', nome: 'Informação geral' },
    { id: 'perfil', nome: 'Perfil' },
    { id: 'idioma', nome: 'Idioma' },
    { id: 'tema', nome: 'Tema do aplicativo' },
    { id: 'fonte', nome: 'Fonte' },
    { id: 'sono', nome: 'Temporizador para dormir' },
    { id: 'leve', nome: 'Modo leve' },
    { id: 'parental', nome: 'Controle parental' },
    { id: 'cache', nome: 'Limpar cache' },
    { id: 'recarregar', nome: 'Atualizar o aplicativo' },
    { id: 'sobre', nome: 'Sobre o aplicativo' }
  ];
  var ITENS = ITENS_BASE.slice();

  var idx = 0;
  var lis = [];
  var foco = 'menu';       // 'menu' (lista da esquerda) | 'dir' (opções do Controle parental)
  var dirIdx = 0;
  var dirItens = [];
  var acoes = null;
  var mac = '';
  var macCarregado = false;
  var alvo = conteudo;     // onde linha()/texto() escrevem (em "Sobre" é a camada que desliza)
  var desl = 0;            // quanto a camada de "Sobre" já subiu, em px
  var camada = null;       // camada que desliza em "Sobre" (rolagem por transform: fluida na TV)
  var PAD_SOBRE = 20 + 96; // padding de cima + de baixo da área rolável (ver .cfg-conteudo.cfg-rolavel)

  function esvaziar(el) { while (el.firstChild) { el.removeChild(el.firstChild); } }

  // ── Endereço MAC (serviço interno da LG; pode não estar liberado em todas as TVs) ──
  function lerMac(pronto) {
    if (macCarregado) { pronto(); return; }
    var terminou = false;
    function fim(valor) {
      if (terminou) { return; }
      terminou = true;
      mac = valor || '';
      macCarregado = true;
      pronto();
    }
    setTimeout(function () { fim(''); }, 3000);
    try {
      var ponte = new window.PalmServiceBridge();
      ponte.onservicecallback = function (msg) {
        try {
          var r = JSON.parse(msg);
          var m = (r.wiredInfo && r.wiredInfo.macAddress) || (r.wifiInfo && r.wifiInfo.macAddress) || '';
          fim(String(m).toUpperCase());
        } catch (e) { fim(''); }
      };
      ponte.call('luna://com.webos.service.connectionmanager/getinfo', '{}');
    } catch (e) { fim(''); }
  }

  // ── Chave do dispositivo: 6 dígitos estáveis (do MAC, ou sorteada e guardada) ──
  function chaveDispositivo() {
    var base = mac.replace(/[^0-9A-F]/g, '');
    var n;
    if (base) {
      n = 7;
      for (var i = 0; i < base.length; i++) { n = (n * 31 + base.charCodeAt(i)) % 1000000; }
    } else {
      try { n = parseInt(localStorage.getItem(CH_CHAVE), 10); } catch (e) { n = NaN; }
      if (isNaN(n)) {
        n = Math.floor(Math.random() * 900000) + 100000;
        try { localStorage.setItem(CH_CHAVE, String(n)); } catch (e2) { /* ignora */ }
      }
    }
    var t = ('00000' + n).slice(-6);
    return t.slice(0, 3) + ' ' + t.slice(3);
  }

  function dataBr(exp) {
    var n = parseInt(exp, 10);
    if (isNaN(n)) { return ''; }
    var d = new Date(n * 1000);
    return ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2) + '/' + d.getFullYear();
  }

  function diasRestantes(exp) {
    var n = parseInt(exp, 10);
    if (isNaN(n)) { return null; }
    return Math.ceil((n * 1000 - new Date().getTime()) / 86400000);
  }

  // ── Telas da direita ──────────────────────────────────────────────
  function linha(rotulo, valor, classe) {
    var l = document.createElement('div');
    l.className = 'cfg-linha';
    var a = document.createElement('span');
    a.className = 'cfg-rotulo';
    a.textContent = rotulo;
    var b = document.createElement('span');
    b.className = 'cfg-valor' + (classe ? ' ' + classe : '');
    b.textContent = valor;
    l.appendChild(a);
    l.appendChild(b);
    alvo.appendChild(l);
  }

  function texto(t) {
    var p = document.createElement('div');
    p.className = 'cfg-texto';
    p.textContent = t;
    alvo.appendChild(p);
  }

  function desenharInfo() {
    esvaziar(conteudo);
    var info = VLTV.conta || null;
    var sessao = VLTV.sessao.ler();

    if (info && info.exp_date !== undefined) {
      var dias = diasRestantes(info.exp_date);
      var ativo = String(info.status || 'Active').toLowerCase() === 'active' && (dias === null || dias >= 0);
      linha('Canais, filmes e séries', ativo ? 'Ativo' : 'Expirado', ativo ? 'ok' : 'erro');
      if (info.exp_date) {
        var quando = dataBr(info.exp_date);
        linha('Plano de canais, filmes e séries vence em', quando + (dias !== null && dias >= 0 ? ' (' + dias + (dias === 1 ? ' dia' : ' dias') + ')' : ''));
      } else {
        linha('Plano de canais, filmes e séries vence em', 'Sem vencimento');
      }
    } else if (sessao && sessao.modo === 'm3u') {
      linha('Canais, filmes e séries', 'Lista M3U', 'ok');
    } else {
      linha('Canais, filmes e séries', 'Ativo', 'ok');
    }

    if (VLTV.parceiroNome) { linha('Parceiro', VLTV.parceiroNome); }
    if (sessao && sessao.user) { linha('Usuário', sessao.user); }
    linha('Endereço MAC', mac || 'Indisponível nesta TV');
    linha('Versão do produto', VLTV.config.VERSAO);
    linha('Idioma', VLTV.idioma.nomeAtual());
    linha('Títulos e sinopses (TMDB)', VLTV.tmdb.ativo() ? 'Conectado' : 'Sem chave', VLTV.tmdb.ativo() ? 'ok' : 'erro');
    linha('Chave do dispositivo', chaveDispositivo());
    if (VLTV.platform && VLTV.platform.descricao) { linha('Aparelho', VLTV.platform.descricao); }

    // Licença da TV (teste grátis ou ativa), logo abaixo do aparelho
    var lic = VLTV.licenca && VLTV.licenca.estado();
    if (lic) {
      linha('Código da TV (ativação)', lic.codigo);
      linha('Licença do aplicativo', VLTV.licenca.textoCurto(), VLTV.licenca.ehAtivo() ? 'ok' : '');
    } else {
      linha('Licença do aplicativo', 'Não verificada (sem resposta do servidor)', 'erro');
    }
  }

  function desenharDireita() {
    tirarDica();
    conteudo.classList.remove('cfg-rolavel', 'cfg-foco');
    alvo = conteudo;
    camada = null;
    desl = 0;
    var item = ITENS[idx];
    titulo.textContent = item.nome;
    if (item.id === 'info') {
      esvaziar(conteudo);
      texto('Carregando...');
      lerMac(function () { if (ITENS[idx].id === 'info') { desenharInfo(); } });
    } else if (item.id === 'idioma') {
      desenharIdioma();
    } else if (item.id === 'tema') {
      desenharTema();
    } else if (item.id === 'fonte') {
      desenharFonte();
    } else if (item.id === 'sono') {
      desenharSono();
    } else if (item.id === 'leve') {
      desenharLeve();
    } else if (item.id === 'parental') {
      if (foco === 'dir') { desenharParental(); }
      else {
        esvaziar(conteudo);
        texto('Bloqueia canais, filmes e séries adultos (+18) com uma senha de 4 dígitos. A senha padrão é 0000: crie a sua e escolha uma pergunta secreta para recuperar. Pressione OK para abrir (pede a senha).');
      }
    } else if (item.id === 'perfil') {
      desenharPerfil();
    } else if (item.id === 'cache') {
      desenharCache();
    } else if (item.id === 'recarregar') {
      desenharAtualizar();
    } else {
      desenharSobre();
    }
  }

  // ── Idioma ──
  // Duas opções, cada uma com a bandeira. OK troca o idioma na hora (o aplicativo reinicia sozinho).
  function desenharIdioma() {
    var I = VLTV.idioma;
    var atual = I.codigo();
    var lista = I.lista();
    dirItens = lista.map(function (l) {
      return { codigo: l.codigo, nome: l.nome, acao: function () { I.definir(l.codigo); } };
    });
    if (foco !== 'dir') {
      dirIdx = 0;
      dirItens.forEach(function (it, i) { if (it.codigo === atual) { dirIdx = i; } });
    }
    esvaziar(conteudo);
    dirItens.forEach(function (it, i) {
      var l = document.createElement('div');
      l.className = 'cfg-linha' + (foco === 'dir' && i === dirIdx ? ' sel' : '');
      l.style.alignItems = 'center';
      var a = document.createElement('span');
      a.className = 'cfg-rotulo';
      a.style.display = 'flex';
      a.style.alignItems = 'center';
      a.setAttribute('data-i18n-nao', '1');       // o nome do idioma fica sempre no próprio idioma
      a.appendChild(I.bandeira(it.codigo));
      a.appendChild(document.createTextNode(it.nome));
      var b = document.createElement('span');
      b.className = 'cfg-valor ok';
      b.setAttribute('data-i18n-nao', '1');
      b.textContent = it.codigo === atual ? '\u2713' : '';
      l.appendChild(a);
      l.appendChild(b);
      conteudo.appendChild(l);
    });
    texto('Escolha o idioma do aplicativo. A mudança vale na hora: o aplicativo reinicia sozinho.');
  }

  // ── Tema do aplicativo ──
  // Cada opção mostra uma miniatura do tema. OK aplica na hora (o fundo e os painéis mudam sem reiniciar) e fica guardado na TV.
  function desenharTema() {
    var T = VLTV.tema;
    var atual = T.codigo();
    dirItens = T.lista().map(function (t) {
      return { codigo: t.codigo, nome: t.nome, acao: function () { T.definir(t.codigo); } };
    });
    if (foco !== 'dir') {
      dirIdx = 0;
      dirItens.forEach(function (it, i) { if (it.codigo === atual) { dirIdx = i; } });
    }
    esvaziar(conteudo);
    dirItens.forEach(function (it, i) {
      var l = document.createElement('div');
      l.className = 'cfg-linha' + (foco === 'dir' && i === dirIdx ? ' sel' : '');
      l.style.alignItems = 'center';
      var a = document.createElement('span');
      a.className = 'cfg-rotulo';
      a.style.display = 'flex';
      a.style.alignItems = 'center';
      a.appendChild(T.amostra(it.codigo));
      a.appendChild(document.createTextNode(it.nome));
      var b = document.createElement('span');
      b.className = 'cfg-valor ok';
      b.textContent = it.codigo === atual ? '✓' : '';
      l.appendChild(a);
      l.appendChild(b);
      conteudo.appendChild(l);
    });
    texto('Escolha o fundo e as cores do aplicativo. A mudança vale na hora.');
  }

  // ── Fonte do aplicativo ──
  // Cada opção mostra um "Aa" na própria fonte. OK aplica na hora (o aplicativo inteiro muda sem reiniciar) e fica guardado na TV.
  // Embaixo aparece um exemplo de texto na fonte da linha selecionada.
  function desenharFonte() {
    var F = VLTV.fonte;
    var atual = F.codigo();
    dirItens = F.lista().map(function (f) {
      return { codigo: f.codigo, nome: f.nome, acao: function () { F.definir(f.codigo); } };
    });
    if (foco !== 'dir') {
      dirIdx = 0;
      dirItens.forEach(function (it, i) { if (it.codigo === atual) { dirIdx = i; } });
    }
    esvaziar(conteudo);
    dirItens.forEach(function (it, i) {
      var l = document.createElement('div');
      l.className = 'cfg-linha' + (foco === 'dir' && i === dirIdx ? ' sel' : '');
      l.style.alignItems = 'center';
      l.style.padding = '8px 12px';       // linhas mais baixas: são 10 fontes e precisam caber sem rolar
      var a = document.createElement('span');
      a.className = 'cfg-rotulo';
      a.style.display = 'flex';
      a.style.alignItems = 'center';
      a.setAttribute('data-i18n-nao', '1');       // o nome da fonte não se traduz
      a.appendChild(F.amostra(it.codigo));
      a.appendChild(document.createTextNode(it.nome));
      var b = document.createElement('span');
      b.className = 'cfg-valor ok';
      b.setAttribute('data-i18n-nao', '1');
      b.textContent = it.codigo === atual ? '\u2713' : '';
      l.appendChild(a);
      l.appendChild(b);
      conteudo.appendChild(l);
    });
    var ex = document.createElement('div');
    ex.setAttribute('data-i18n-nao', '1');
    ex.textContent = 'VLTV Play \u2022 Filmes, S\u00e9ries e TV ao vivo 0123456789';
    ex.style.cssText = 'margin-top:14px;padding:12px 24px;font-size:32px;font-weight:700;line-height:1.3;color:#fff;white-space:nowrap;overflow:hidden;' +
      'border-radius:12px;background:rgba(255,255,255,0.07);font-family:' + F.pilha(dirItens[dirIdx] ? dirItens[dirIdx].codigo : atual) + ';';
    conteudo.appendChild(ex);
  }

  // ── Temporizador para dormir ──
  // Escolher o tempo liga o temporizador: no fim o aplicativo fecha (um minuto antes aparece um aviso;
  // se o cliente escolher "Continuar assistindo", o temporizador desliga).
  function rotuloTempo(min) {
    if (min === 0) { return 'Desligado'; }
    if (min < 60) { return min + ' minutos'; }
    if (min === 60) { return '1 hora'; }
    if (min % 60 === 0) { return (min / 60) + ' horas'; }
    return Math.floor(min / 60) + ' hora e ' + (min % 60) + ' minutos';
  }

  function desenharSono() {
    var S = VLTV.sono;
    var atual = S.minutos();
    dirItens = S.opcoes().map(function (m) {
      return { rotulo: rotuloTempo(m), valor: m === atual ? '\u2713' : '', classe: 'ok', acao: function () { S.definir(m); } };
    });
    if (foco !== 'dir') {
      dirIdx = 0;
      dirItens.forEach(function (it, i) { if (S.opcoes()[i] === atual) { dirIdx = i; } });
    }
    esvaziar(conteudo);
    dirItens.forEach(function (it, i) { linhaOpcao(it.rotulo, it.valor, it.classe, foco === 'dir' && i === dirIdx); });
    if (atual > 0) {
      texto('O aplicativo fecha às ' + S.horaFim() + '. Um minuto antes aparece um aviso. Se você escolher continuar assistindo, o temporizador desliga.');
    } else {
      texto('Escolha em quanto tempo o aplicativo deve fechar sozinho. A imagem para e o aplicativo fecha no fim do tempo.');
    }
  }

  // ── Modo leve ──
  // Deixa o aplicativo mais leve em TVs mais fracas (as capas de fundo entram sem piscar em partes).
  // Automático: o aplicativo reconhece a TV sozinho. Ligado ou Desligado: a pessoa escolhe e fica guardado na TV.
  function desenharLeve() {
    var L = VLTV.leve;
    var atual = L ? L.modo() : 'auto';
    var opcoes = [
      { codigo: 'auto', rotulo: 'Automático (recomendado)' },
      { codigo: 'on', rotulo: 'Ligado' },
      { codigo: 'off', rotulo: 'Desligado' }
    ];
    dirItens = opcoes.map(function (o) {
      return { codigo: o.codigo, rotulo: o.rotulo, valor: o.codigo === atual ? '\u2713' : '', classe: 'ok', acao: function () { if (L) { L.definir(o.codigo); } } };
    });
    if (foco !== 'dir') {
      dirIdx = 0;
      dirItens.forEach(function (it, i) { if (it.codigo === atual) { dirIdx = i; } });
    }
    esvaziar(conteudo);
    dirItens.forEach(function (it, i) { linhaOpcao(it.rotulo, it.valor, it.classe, foco === 'dir' && i === dirIdx); });
    texto('Deixa o aplicativo mais leve em TVs mais fracas: as capas de fundo entram sem piscar. No Automático o aplicativo reconhece a TV sozinho. Agora o modo leve está ' + (L && L.ativo() ? 'ligado.' : 'desligado.'));
  }

  // Redesenha a coluna da direita do item que está com as opções abertas.
  function redesenharDir() {
    var id = ITENS[idx].id;
    if (id === 'idioma') { desenharIdioma(); }
    else if (id === 'tema') { desenharTema(); }
    else if (id === 'fonte') { desenharFonte(); }
    else if (id === 'sono') { desenharSono(); }
    else if (id === 'leve') { desenharLeve(); }
    else if (id === 'sobre') { desenharSobre(); }
    else { desenharParental(); }
  }

  // ── Perfil (o mesmo do celular) ──
  function desenharPerfil() {
    esvaziar(conteudo);
    var p = VLTV.dados.perfilAtual();
    linha('Perfil nesta TV', p ? p.nome : 'Nenhum escolhido', p ? 'ok' : '');
    texto('Os perfis são os do aplicativo do celular. Com o mesmo login e o mesmo perfil, o "Continuar assistindo" e os favoritos ficam iguais no celular e na TV. Pressione OK para escolher o perfil.');
  }

  // ── Limpar cache ──
  function desenharCache() {
    esvaziar(conteudo);
    linha('O que será apagado', 'Listas, banner e logos guardados');
    linha('O que continua salvo', 'Login, favoritos e "continuar assistindo"');
    linha('Depois de limpar', 'O aplicativo reinicia sozinho');
    texto('Use quando algo estiver desatualizado ou lento. Pressione OK para limpar.');
  }

  // ── Atualizar o aplicativo ──
  function desenharAtualizar() {
    esvaziar(conteudo);
    linha('Versão instalada', VLTV.config.VERSAO);
    var lic = VLTV.licenca && VLTV.licenca.estado();
    if (lic) { linha('Licença do aplicativo', VLTV.licenca.textoCurto(), VLTV.licenca.ehAtivo() ? 'ok' : ''); }
    linha('Seu login e seus favoritos', 'Continuam salvos', 'ok');
    texto('Reinicia o aplicativo e carrega tudo de novo (lista, categorias e licença). Novas versões do aplicativo chegam pela loja de aplicativos da TV. Pressione OK para atualizar.');
  }

  // QR Code do WhatsApp de suporte: o cliente aponta a câmera do celular e a conversa já abre com o código da TV.
  // Gerado aqui mesmo (biblioteca js/lib/qrcode.js), sempre a partir do número do config.js. Sem a biblioteca, simplesmente não aparece.
  function qrWhatsapp(lic) {
    try {
      var numero = String(VLTV.config.SUPORTE_WHATSAPP || '').replace(/\D+/g, '');
      if (!numero || typeof qrcode !== 'function') { return; }
      var msg = 'Olá! Preciso de ajuda com o VLTV Play.' + (lic && lic.codigo ? ' Código da TV: ' + lic.codigo : '');
      var qr = qrcode(0, 'M');
      qr.addData('https://wa.me/' + numero + '?text=' + encodeURIComponent(msg));
      qr.make();
      var n = qr.getModuleCount();
      var q = 2;                                   // borda branca (zona de silêncio) em módulos
      var ns = 'http://www.w3.org/2000/svg';
      var svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 ' + (n + q * 2) + ' ' + (n + q * 2));
      svg.setAttribute('shape-rendering', 'crispEdges');
      svg.setAttribute('aria-hidden', 'true');
      var fundo = document.createElementNS(ns, 'rect');
      fundo.setAttribute('width', n + q * 2);
      fundo.setAttribute('height', n + q * 2);
      fundo.setAttribute('fill', '#fff');
      svg.appendChild(fundo);
      var d = '';
      for (var r = 0; r < n; r++) {
        for (var c = 0; c < n; c++) {
          if (qr.isDark(r, c)) { d += 'M' + (c + q) + ' ' + (r + q) + 'h1v1h-1z'; }
        }
      }
      var caminho = document.createElementNS(ns, 'path');
      caminho.setAttribute('d', d);
      caminho.setAttribute('fill', '#000');
      svg.appendChild(caminho);

      var bloco = document.createElement('div');
      bloco.className = 'cfg-qr';
      var img = document.createElement('div');
      img.className = 'cfg-qr-img';
      img.appendChild(svg);
      var txt = document.createElement('div');
      txt.className = 'cfg-qr-txt';
      txt.textContent = 'Aponte a câmera do celular para falar com o suporte pelo WhatsApp.';
      bloco.appendChild(img);
      bloco.appendChild(txt);
      alvo.appendChild(bloco);
    } catch (e) { /* QR é só um extra: se falhar, o resto da tela continua igual */ }
  }

  // ── Sobre o aplicativo ──
  function desenharSobre() {
    var rolagem = desl;
    tirarDica();
    esvaziar(conteudo);
    conteudo.classList.add('cfg-rolavel');
    conteudo.classList.toggle('cfg-foco', foco === 'dir');
    camada = document.createElement('div');
    camada.className = 'cfg-camada';
    conteudo.appendChild(camada);
    alvo = camada;
    var cfg = VLTV.config;
    linha('Aplicativo', 'VLTV Play');
    linha('Tipo', 'Reprodutor de mídia');
    linha('Versão', cfg.VERSAO);
    var lic = VLTV.licenca && VLTV.licenca.estado();
    if (lic) {
      linha('Código da TV', lic.codigo);
      linha('Licença', VLTV.licenca.textoCurto(), VLTV.licenca.ehAtivo() ? 'ok' : '');
    }
    if (VLTV.platform && VLTV.platform.descricao) { linha('Aparelho', VLTV.platform.descricao); }
    if (cfg.SUPORTE) { linha('Suporte', cfg.SUPORTE); }
    if (cfg.SUPORTE_WHATSAPP) { linha('WhatsApp', cfg.SUPORTE_WHATSAPP); qrWhatsapp(lic); }
    if (cfg.POLITICA_PRIVACIDADE_URL) {
      // Inglês (padrão do app): página em inglês. Português: página em português.
      var base = String(cfg.POLITICA_PRIVACIDADE_URL).replace(/\/+$/, '');
      var ingles = !VLTV.idioma || VLTV.idioma.ehIngles();
      linha('Política de privacidade', base + (ingles ? '/en/' : '/'));
    }
    texto('O VLTV Play é apenas um reprodutor de mídia. Ele não vende, não comercializa e não oferece canais, filmes, séries ou listas, e em hipótese alguma pratica ou incentiva pirataria. Para usar o aplicativo, você precisa ter um serviço contratado por conta própria com um provedor da sua preferência. O aplicativo apenas reproduz esse conteúdo.');
    alvo = conteudo;
    desl = Math.max(0, Math.min(rolagem, maxSobre()));
    aplicarDesl(false);
    var dica = document.createElement('div');
    dica.className = 'cfg-dica';
    dica.id = 'cfg-dica';
    conteudo.parentNode.appendChild(dica);     // fora da área que rola, para ficar fixo embaixo do painel
    atualizarDica();
  }

  // Rola o texto de "Sobre o aplicativo" (setas ↑ ↓ ou roda do Magic Remote).
  // A rolagem é feita movendo uma camada com transform (a TV desenha isso na placa de vídeo, sem repintar o texto
  // e o QR Code a cada passo). Rolar o próprio elemento (scrollTop + scroll-behavior) é que dava a sensação de travar.
  function maxSobre() {
    if (!camada) { return 0; }
    return Math.max(0, camada.offsetHeight + PAD_SOBRE - conteudo.clientHeight);
  }

  function aplicarDesl(animar) {
    if (!camada) { return; }
    var t = 'translate3d(0,' + (-desl) + 'px,0)';
    camada.style.webkitTransition = animar ? '-webkit-transform 0.2s ease-out' : 'none';
    camada.style.transition = animar ? 'transform 0.2s ease-out' : 'none';
    camada.style.webkitTransform = t;
    camada.style.transform = t;
  }

  function rolarSobre(delta) {
    desl = Math.max(0, Math.min(maxSobre(), desl + delta));
    aplicarDesl(true);
    atualizarDica();
  }

  // Tira o aviso de rolagem (ele fica no painel, fora do conteúdo, então precisa ser removido ao trocar de item).
  function tirarDica() {
    var d = $('cfg-dica');
    if (d && d.parentNode) { d.parentNode.removeChild(d); }
  }

  function atualizarDica() {
    var d = $('cfg-dica');
    if (!d) { return; }
    var maximo = maxSobre();
    var temMais = desl < maximo - 4;
    var temAcima = desl > 4;
    if (maximo <= 4) { d.textContent = ''; d.style.display = 'none'; return; }
    d.style.display = 'block';
    d.textContent = foco === 'dir'
      ? (temMais ? '▼  Use ↑ ↓ para continuar lendo' : '▲  Fim do texto. Use ↑ para voltar')
      : '▼  Pressione OK ou → para ler tudo';
    if (!temMais && !temAcima) { d.textContent = ''; }
  }

  // ── Controle parental ─────────────────────────────────────────────
  function linhaOpcao(rotulo, valor, classe, selecionada) {
    var l = document.createElement('div');
    l.className = 'cfg-linha' + (selecionada ? ' sel' : '');
    var a = document.createElement('span');
    a.className = 'cfg-rotulo';
    a.textContent = rotulo;
    var b = document.createElement('span');
    b.className = 'cfg-valor' + (classe ? ' ' + classe : '');
    b.textContent = valor;
    l.appendChild(a);
    l.appendChild(b);
    conteudo.appendChild(l);
  }

  function desenharParental() {
    var P = VLTV.parental;
    dirItens = [
      {
        rotulo: 'Bloqueio de conteúdo adulto',
        valor: P.ativo() ? 'Ativado' : 'Desativado',
        classe: P.ativo() ? 'ok' : 'erro',
        acao: function () { P.definirAtivo(!P.ativo()); }
      },
      {
        rotulo: 'Conteúdo bloqueado',
        valor: P.modo() === 'ocultar' ? 'Ocultar' : 'Pedir senha',
        classe: '',
        acao: function () { P.definirModo(P.modo() === 'ocultar' ? 'senha' : 'ocultar'); }
      },
      {
        rotulo: 'Senha para sair do perfil infantil',
        valor: P.travaKids() ? 'Ativado' : 'Desativado',
        classe: P.travaKids() ? 'ok' : '',
        acao: alternarTravaKids
      },
      {
        rotulo: 'Senha',
        valor: P.senhaPadrao() ? 'Padrão (0000) - alterar' : 'Personalizada - alterar',
        classe: P.senhaPadrao() ? 'erro' : 'ok',
        acao: criarNovaSenha
      },
      {
        rotulo: 'Pergunta secreta',
        valor: P.temPergunta() ? 'Definida - alterar' : 'Não definida - criar',
        classe: P.temPergunta() ? 'ok' : 'erro',
        acao: criarNovaSenha
      }
    ];
    if (dirIdx > dirItens.length - 1) { dirIdx = dirItens.length - 1; }
    esvaziar(conteudo);
    dirItens.forEach(function (it, i) { linhaOpcao(it.rotulo, it.valor, it.classe, i === dirIdx); });
    texto(P.travaKids()
      ? 'Para sair do perfil infantil será pedida a senha dos pais.'
      : 'Perfil infantil sem senha para sair (padrão). Ative para que só os pais saiam dele, digitando a senha.');
    texto(P.senhaPadrao()
      ? 'Você ainda usa a senha padrão (0000). Crie a sua para proteger de verdade.'
      : 'Com o bloqueio ativado, categorias, canais e filmes adultos pedem a senha (ou ficam ocultos). Depois de digitada, a senha libera o conteúdo até voltar para a tela inicial.');
  }

  // Liga/desliga a senha para sair do perfil infantil. Ao ligar, se a senha ainda é a de fábrica (0000), cria a nova antes.
  function alternarTravaKids() {
    var P = VLTV.parental;
    if (P.travaKids()) { P.definirTravaKids(false); return; }
    if (P.senhaPadrao()) {
      P.criarSenha(function () { P.definirTravaKids(true); desenharParental(); }, function () { desenharParental(); });
      return;
    }
    P.definirTravaKids(true);
  }

  function criarNovaSenha() {
    VLTV.parental.criarSenha(function () { desenharParental(); }, function () { desenharParental(); });
  }

  function abrirParental() {
    VLTV.parental.pedirSenha(function () {
      foco = 'dir';
      dirIdx = 0;
      desenharParental();
    }, { titulo: 'Controle parental', sub: 'Digite a senha para abrir.', sempre: true });
  }

  function marcar() {
    lis.forEach(function (li, i) { li.classList.toggle('sel', i === idx); });
    // O menu tem mais itens do que cabem na altura da TV: a lista precisa rolar junto com o foco
    // (antes só rolava a coluna de fora, e "Atualizar o aplicativo" e "Sobre" ficavam escondidos).
    if (lis[idx]) { VLTV.rolar(lis[idx]); }
    desenharDireita();
  }

  // ── Ações ─────────────────────────────────────────────────────────
  // Apaga o que é só cópia (lista de DNS, banner, logos e o catálogo guardado na TV).
  // Favoritos, progresso e "continuar assistindo" NÃO são apagados.
  function limparCache() {
    try {
      var apagar = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && (k === 'vltv_dns_lista' || k === 'vltv_banner_cache' || k.indexOf('vltv_logo_') === 0 || k.indexOf('vltv_ficha1_') === 0 || k.indexOf('vltv_live_prep_') === 0)) { apagar.push(k); }
      }
      apagar.forEach(function (k) { localStorage.removeItem(k); });
    } catch (e) { /* ignora */ }
    esvaziar(conteudo);
    texto('Limpando...');
    VLTV.armazem.limpar().then(function () {
      esvaziar(conteudo);
      texto('Cache limpo. Reiniciando o aplicativo...');
      setTimeout(function () { window.location.reload(); }, 900);
    });
  }

  function recarregar() {
    esvaziar(conteudo);
    texto('Atualizando...');
    setTimeout(function () { window.location.reload(); }, 400);
  }

  function teclaDireita(k) {
    if (ITENS[idx].id === 'sobre') {
      if (k === TECLA.VOLTAR || k === TECLA.ESC || k === TECLA.ESQ) { foco = 'menu'; desenharDireita(); }
      else if (k === TECLA.CIMA) { rolarSobre(-140); }
      else if (k === TECLA.BAIXO) { rolarSobre(140); }
      else if (k === TECLA.ENTER) { rolarSobre(140); }
      else { return false; }
      return true;
    }
    if (k === TECLA.VOLTAR || k === TECLA.ESC || k === TECLA.ESQ) {
      foco = 'menu';
      desenharDireita();
    } else if (k === TECLA.CIMA) {
      if (dirIdx > 0) { dirIdx--; redesenharDir(); }
    } else if (k === TECLA.BAIXO) {
      if (dirIdx < dirItens.length - 1) { dirIdx++; redesenharDir(); }
    } else if (k === TECLA.ENTER) {
      var it = dirItens[dirIdx];
      if (it) { it.acao(); redesenharDir(); }
    } else { return false; }
    return true;
  }

  function tecla(k) {
    if (foco === 'dir') { return teclaDireita(k); }
    if (k === TECLA.VOLTAR || k === TECLA.ESC) {
      if (acoes) { acoes.sair(); }
    } else if (k === TECLA.CIMA) {
      if (idx > 0) { idx--; marcar(); }
    } else if (k === TECLA.BAIXO) {
      if (idx < ITENS.length - 1) { idx++; marcar(); }
    } else if (k === TECLA.ENTER || k === TECLA.DIR) {
      var id = ITENS[idx].id;
      if (id === 'parental') { abrirParental(); }
      else if (id === 'idioma') { foco = 'dir'; desenharIdioma(); }
      else if (id === 'tema') { foco = 'dir'; desenharTema(); }
      else if (id === 'fonte') { foco = 'dir'; desenharFonte(); }
      else if (id === 'sono') { foco = 'dir'; desenharSono(); }
      else if (id === 'leve') { foco = 'dir'; desenharLeve(); }
      else if (id === 'sobre') { foco = 'dir'; desenharSobre(); }
      else if (id === 'perfil') {
        if (k === TECLA.ENTER) { VLTV.perfil.abrirTroca(function () { if (ITENS[idx].id === 'perfil') { desenharPerfil(); } }); }
      }
      else if (k === TECLA.DIR) { return true; }
      else if (id === 'cache') { limparCache(); }
      else if (id === 'recarregar') { recarregar(); }
    } else { return false; }
    return true;
  }

  function abrir(callbacks) {
    // "Perfil" só aparece em conta do VLTV Play (é onde existe sincronização com o celular).
    ITENS = ITENS_BASE.filter(function (it) {
      if (it.id === 'tema' && VLTV.parental.ehInfantil()) { return false; }   // perfil infantil tem visual próprio: sem escolha de tema
      if (it.id === 'perfil') {   // parceiro não tem perfil
        var sp = VLTV.sessao.ler();
        return !!(VLTV.nuvem && VLTV.nuvem.ativo()) && !(sp && sp.modo === 'parceiro');
      }
      return true;
    });
    acoes = callbacks;
    idx = 0;
    foco = 'menu';
    esvaziar(menu);
    menu.scrollTop = 0;
    lis = ITENS.map(function (item) {
      var li = document.createElement('li');
      var nome = document.createElement('span');
      nome.className = 'nome';
      nome.textContent = item.nome;
      li.appendChild(nome);
      menu.appendChild(li);
      return li;
    });
    marcar();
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

  function indiceMenu(e) {
    var li = filhoDe(menu, e.target);
    return li ? lis.indexOf(li) : -1;
  }

  // Linha de opção (Controle parental ou Idioma) sob o cursor. O Idioma responde ao cursor mesmo antes de abrir.
  function indiceOpcao(e) {
    if (ITENS[idx].id === 'sobre') { return -1; }
    if (foco !== 'dir' && ITENS[idx].id !== 'idioma' && ITENS[idx].id !== 'tema' && ITENS[idx].id !== 'fonte' && ITENS[idx].id !== 'sono' && ITENS[idx].id !== 'leve') { return -1; }
    var l = filhoDe(conteudo, e.target);
    if (!l || !l.classList.contains('cfg-linha')) { return -1; }
    var i = Array.prototype.indexOf.call(conteudo.children, l);
    return i < dirItens.length ? i : -1;
  }

  menu.addEventListener('mousemove', function (e) {
    if (!cursorAndou(e)) { return; }
    var i = indiceMenu(e);
    if (i < 0 || (i === idx && foco === 'menu')) { return; }
    idx = i;
    foco = 'menu';
    marcar();
  });
  menu.addEventListener('click', function (e) {
    var i = indiceMenu(e);
    if (i < 0) { return; }
    idx = i;
    foco = 'menu';
    marcar();
    tecla(TECLA.ENTER);       // mesmo efeito do OK no item
  });

  conteudo.addEventListener('mousemove', function (e) {
    if (!cursorAndou(e)) { return; }
    var i = indiceOpcao(e);
    if (i < 0 || (i === dirIdx && foco === 'dir')) { return; }
    dirIdx = i;
    foco = 'dir';
    redesenharDir();
  });
  conteudo.addEventListener('click', function (e) {
    var i = indiceOpcao(e);
    if (i >= 0) {
      dirIdx = i;
      foco = 'dir';
      teclaDireita(TECLA.ENTER);
    } else if (ITENS[idx].id === 'sobre') {
      if (foco !== 'dir') { foco = 'dir'; desenharSobre(); }   // clicar no texto também dá o foco para rolar
    } else if (foco === 'menu' && ITENS[idx].id === 'parental') {
      abrirParental();        // clicar no texto do Controle parental também pede a senha
    }
  });

  conteudo.addEventListener('wheel', function (e) {
    if (ITENS[idx].id !== 'sobre') { return; }
    rolarSobre(e.deltaY > 0 ? 140 : -140);
    e.preventDefault();
  });

  VLTV.ajustes = { abrir: abrir, tecla: tecla };
})();
