// VLTV Play - webOS | Perfis: tela "Quem está assistindo?" (tela cheia), menu suspenso da Home (estilo Netflix),
// criar, editar e apagar perfis.
// Os perfis são os mesmos do celular (a nuvem do VLTV guarda a lista). Perfil infantil tem avatar colorido fixo.
// Avatares dos outros perfis: os bichinhos originais do VLTV (js/avatares.js), sem nenhum personagem de filme ou desenho:
// não dá problema de direitos autorais na LG, na Samsung nem na Google Play.
// Sair do perfil infantil pede a senha dos pais (controle parental).
(function () {
  'use strict';

  var TECLA = { ENTER: 13, ESC: 27, VOLTAR: 461, ESQ: 37, CIMA: 38, DIR: 39, BAIXO: 40 };
  var MAX_PERFIS = 8;

  var caixa = null;
  var elTitulo = null;
  var elLista = null;
  var elSub = null;
  var elGerenciar = null;
  var elGrande = null;       // painel da esquerda (perfil em foco, grande)
  var elGrandeBox = null;
  var elGrandeNome = null;
  var elGrandeSub = null;
  var entrando = false;      // true só na abertura: os perfis entram um depois do outro
  var perfis = [];
  var cartoes = [];        // botões da grade: um por perfil + o "+" no fim
  var idx = 0;             // item da grade em foco
  var foco = 'grade';      // 'grade' | 'gerenciar'
  var gerenciando = false;
  var trocandoFlag = false;
  var aoFechar = null;
  var listaPendente = null;   // lista nova da nuvem que chegou com o formulário aberto
  var form = null;            // formulário aberto (criar/editar)
  var menu = null;            // menu suspenso da Home aberto: { fundo, caixa, itens, idx, perfis, depois }

  // ── Visual (injetado aqui para não mexer em outros arquivos) ──────
  var CSS = '' +
    '#aviso-perfil{position:fixed;top:0;left:0;right:0;bottom:0;z-index:60;overflow:hidden;background:radial-gradient(ellipse at 50% 18%,#2a1d48 0%,#0d0d14 68%);font-family:var(--fonte);font-variant-ligatures:none;font-feature-settings:"liga" 0,"clig" 0,"calt" 0;text-rendering:optimizeSpeed;}' +
    '#aviso-perfil *{font-variant-ligatures:none;font-feature-settings:"liga" 0,"clig" 0,"calt" 0;}' +
    '#aviso-perfil.escondida{display:none;}' +
    '/* fundo: capas de filmes e séries trocando devagar (as mesmas da proteção de tela) */' +
    '#aviso-perfil .perfil-fundo{position:absolute;top:0;left:0;right:0;bottom:0;background-size:cover;background-position:center;opacity:0;-webkit-transform:scale(1.04);transform:scale(1.04);-webkit-transition:opacity 1.6s ease;transition:opacity 1.6s ease;}' +
    '#aviso-perfil .perfil-fundo.on{opacity:1;}' +
    '#aviso-perfil .perfil-veu{position:absolute;top:0;left:0;right:0;bottom:0;background:radial-gradient(ellipse at 50% 46%,rgba(8,8,12,.45) 0%,rgba(8,8,12,.80) 66%,rgba(5,5,8,.95) 100%),linear-gradient(180deg,rgba(8,8,12,.55) 0%,rgba(8,8,12,0) 30%,rgba(8,8,12,.7) 100%);}' +
    '/* marca no canto: logo VL com o nome embaixo (igual às outras telas) */' +
    '#aviso-perfil .pf-marca{position:absolute;z-index:2;top:46px;left:64px;display:flex;flex-direction:column;align-items:center;}' +
    '#aviso-perfil .pf-marca svg{display:block;width:64px;height:64px;}' +
    '#aviso-perfil .pf-marca-nome{margin-top:6px;padding-left:5px;font-size:19px;font-weight:800;letter-spacing:5px;color:#fff;}' +
    '#aviso-perfil .pf-marca-nome span{color:var(--destaque-claro,#60a5fa);}' +
    '/* esquerda: perfil em foco, grande */' +
    '#aviso-perfil .pf-esq{position:absolute;z-index:2;left:150px;top:210px;width:640px;text-align:center;}' +
    '#aviso-perfil .pf-grande{width:330px;height:330px;margin:0 auto;padding:10px;border-radius:18%;box-sizing:border-box;background:linear-gradient(135deg,#60a5fa,#1d3fbf);box-shadow:0 0 90px rgba(var(--destaque-rgb),.5);-webkit-animation:pfTroca .3s ease both;animation:pfTroca .3s ease both;}' +
    '#aviso-perfil .pf-grande .perfil-avatar{width:310px;height:310px;border:0;box-shadow:none;border-radius:18%;font-size:130px;}' +
    '#aviso-perfil .pf-grande-mais{width:310px;height:310px;border-radius:18%;display:flex;align-items:center;justify-content:center;font-size:170px;font-weight:300;color:#fff;background:#1a1a24;}' +
    '#aviso-perfil .pf-gnome{margin-top:36px;font-size:70px;font-weight:800;letter-spacing:-1px;color:#fff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-shadow:0 4px 24px rgba(0,0,0,.6);}' +
    '#aviso-perfil .pf-gsub{margin-top:8px;font-size:28px;color:#c0c0cc;}' +
    '@-webkit-keyframes pfTroca{from{opacity:0;-webkit-transform:scale(.94);}to{opacity:1;-webkit-transform:scale(1);}}' +
    '@keyframes pfTroca{from{opacity:0;transform:scale(.94);}to{opacity:1;transform:scale(1);}}' +
    '@-webkit-keyframes pfEntra{from{opacity:0;-webkit-transform:translateX(40px);}to{opacity:1;-webkit-transform:translateX(0);}}' +
    '@keyframes pfEntra{from{opacity:0;transform:translateX(40px);}to{opacity:1;transform:translateX(0);}}' +
    '/* direita: título + lista de perfis */' +
    '#aviso-perfil .pf-dir{position:absolute;z-index:2;left:900px;top:150px;width:880px;}' +
    '#aviso-perfil .pf-eyebrow{font-size:24px;font-weight:800;letter-spacing:9px;color:var(--destaque-claro,#60a5fa);}' +
    '#aviso-perfil h2{margin:10px 0 18px;font-size:54px;font-weight:800;color:#f5f5f7;letter-spacing:0;text-shadow:0 4px 26px rgba(0,0,0,.65);}' +
    '#aviso-perfil .perfil-lista{position:relative;display:block;margin:0 -24px;padding:14px 24px;max-height:616px;overflow:hidden;}' +
    '#aviso-perfil .perfil-card{position:relative;display:flex;flex-direction:row;align-items:center;width:100%;height:112px;margin:0 0 14px;padding:0 34px;box-sizing:border-box;text-align:left;background:rgba(255,255,255,.06);border:2px solid rgba(255,255,255,.08);border-radius:26px;color:#d2d2dc;font-family:var(--fonte);outline:none;-webkit-transition:background .18s ease,box-shadow .18s ease;transition:background .18s ease,box-shadow .18s ease;}' +
    '#aviso-perfil .perfil-lista.entra .perfil-card{-webkit-animation:pfEntra .38s ease both;animation:pfEntra .38s ease both;}' +
    '#aviso-perfil .perfil-card.foco{color:#fff;border-color:transparent;background:linear-gradient(90deg,rgba(37,99,235,.92),rgba(29,63,191,.78));box-shadow:0 18px 50px rgba(var(--destaque-rgb),.35);}' +
    '/* avatares: quadrados com cantos suaves (o mesmo desenho, em qualquer tamanho) */' +
    '.perfil-avatar,.perfil-mini{position:relative;border-radius:18%;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;font-weight:700;color:#fff;box-sizing:border-box;flex:none;background-origin:border-box;text-shadow:0 3px 10px rgba(0,0,0,.28);}' +
    '.perfil-avatar img,.perfil-mini img{position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover;}' +
    '#aviso-perfil .perfil-card .perfil-mini{width:84px;height:84px;font-size:40px;}' +
    '#aviso-perfil .pf-txt{flex:1;margin-left:30px;min-width:0;}' +
    '#aviso-perfil .perfil-nome{font-size:38px;font-weight:800;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}' +
    '#aviso-perfil .perfil-tag{margin-top:3px;font-size:22px;font-weight:600;color:#9c9ca8;}' +
    '#aviso-perfil .perfil-card.foco .perfil-tag{color:#ffd5d8;}' +
    '#aviso-perfil .pf-dir-seta{font-size:36px;font-weight:700;opacity:0;}' +
    '#aviso-perfil .perfil-card.foco .pf-dir-seta{opacity:1;}' +
    '#aviso-perfil .perfil-card.mais{background:transparent;border:2px dashed rgba(255,255,255,.22);}' +
    '#aviso-perfil .perfil-card.mais.foco{border:2px solid transparent;background:linear-gradient(90deg,rgba(37,99,235,.92),rgba(29,63,191,.78));}' +
    '#aviso-perfil .pf-mais-ic{width:84px;height:84px;border-radius:18%;flex:none;display:flex;align-items:center;justify-content:center;font-size:52px;font-weight:300;color:#fff;background:rgba(255,255,255,.1);}' +
    '#aviso-perfil .perfil-card.mais.foco .pf-mais-ic{background:rgba(255,255,255,.22);}' +
    '#aviso-perfil .perfil-gerenciar{margin-top:14px;padding:12px 34px;font-size:24px;font-weight:700;font-family:var(--fonte);color:#d8d8e0;background:rgba(255,255,255,.07);border:2px solid rgba(255,255,255,.28);border-radius:999px;outline:none;}' +
    '#aviso-perfil .perfil-gerenciar.foco{color:#0b0b10;border-color:#fff;background:#fff;}' +
    '#aviso-perfil .aviso-sub{position:absolute;z-index:2;bottom:44px;left:150px;right:auto;text-align:left;font-size:25px;color:#a8a8b6;margin:0;text-shadow:0 2px 10px rgba(0,0,0,.8);}' +
    '/* formulário (criar/editar): painel único por cima das capas */' +
    '#aviso-perfil .perfil-form{position:absolute;z-index:3;top:0;left:0;right:0;bottom:0;background:radial-gradient(ellipse at 50% 38%,rgba(10,10,15,.98) 0%,rgba(4,4,7,.99) 75%);}' +
    '#aviso-perfil .perfil-form h3{position:absolute;top:104px;left:0;right:0;text-align:center;margin:0;font-size:24px;font-weight:800;letter-spacing:9px;color:var(--destaque-claro,#60a5fa);text-transform:uppercase;}' +
    '#aviso-perfil .pf-painel{position:absolute;top:176px;left:210px;width:1500px;height:690px;display:flex;flex-direction:row;border-radius:40px;background:linear-gradient(180deg,rgba(24,24,32,.95),rgba(12,12,18,.97));border:2px solid rgba(255,255,255,.12);box-shadow:0 40px 100px rgba(0,0,0,.7);}' +
    '#aviso-perfil .pf-prev{width:520px;display:flex;flex-direction:column;align-items:center;justify-content:center;border-right:2px solid rgba(255,255,255,.08);}' +
    '#aviso-perfil .pf-anel{width:276px;height:276px;padding:8px;box-sizing:border-box;border-radius:18%;background:linear-gradient(135deg,#60a5fa,#1d3fbf);box-shadow:0 0 70px rgba(var(--destaque-rgb),.45);}' +
    '#aviso-perfil .pf-anel .perfil-avatar{width:260px;height:260px;border:0;box-shadow:none;font-size:120px;}' +
    '#aviso-perfil .pf-prev-nome{margin-top:28px;max-width:440px;font-size:44px;font-weight:800;color:#fff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}' +
    '#aviso-perfil .pf-prev-sub{margin-top:6px;font-size:24px;color:#a8a8b6;}' +
    '#aviso-perfil .pf-campos{flex:1;padding:40px 56px 0;}' +
    '#aviso-perfil .pf-rotulo{font-size:24px;font-weight:700;letter-spacing:2px;color:#a8a8b6;text-transform:uppercase;margin:0 0 10px;}' +
    '#aviso-perfil .pf-campo{display:block;width:100%;height:80px;margin:0;padding:0 28px;box-sizing:border-box;font-size:36px;font-family:var(--fonte);font-weight:700;color:#fff;text-align:left;background:rgba(255,255,255,.07);border:3px solid rgba(255,255,255,.14);border-radius:18px;outline:none;-webkit-transition:background .15s ease,border-color .15s ease,box-shadow .15s ease;transition:background .15s ease,border-color .15s ease,box-shadow .15s ease;}' +
    '#aviso-perfil .pf-campo.foco{border-color:#fff;background:rgba(255,255,255,.14);box-shadow:0 0 0 6px rgba(var(--destaque-rgb),.5);}' +
    '#aviso-perfil .pf-troca{display:flex;flex-direction:row;align-items:center;justify-content:space-between;height:84px;margin-top:22px;font-size:30px;}' +
    '#aviso-perfil .pf-troca small{display:block;margin-top:2px;font-size:21px;font-weight:500;color:#9c9ca8;}' +
    '#aviso-perfil .pf-chave{position:relative;width:84px;height:44px;flex:none;border-radius:22px;background:rgba(255,255,255,.18);}' +
    '#aviso-perfil .pf-chave i{position:absolute;top:4px;left:4px;width:36px;height:36px;border-radius:50%;background:#fff;-webkit-transition:left .15s ease;transition:left .15s ease;}' +
    '#aviso-perfil .pf-chave.on{background:#2563eb;}' +
    '#aviso-perfil .pf-chave.on i{left:44px;}' +
    '/* grade de avatares (6 por linha): setas andam, OK confirma o avatar em destaque */' +
    '#aviso-perfil .pf-campo.pf-faixa{display:flex;flex-direction:row;flex-wrap:wrap;width:700px;height:auto;margin-top:6px;padding:6px 8px;border-color:transparent;background:transparent;-webkit-transition:none;transition:none;}' +
    '#aviso-perfil .pf-campo.pf-faixa.foco{border-color:transparent;background:transparent;box-shadow:none;}' +
    '#aviso-perfil .pf-av{position:relative;width:92px;height:92px;margin:7px 10px;border-radius:18%;overflow:hidden;border:5px solid transparent;box-sizing:border-box;opacity:.65;flex:none;}' +
    '#aviso-perfil .pf-av img{position:absolute;top:0;left:0;width:100%;height:100%;}' +
    '#aviso-perfil .pf-av.sel{opacity:1;border-color:#60a5fa;}' +
    '#aviso-perfil .pf-faixa.foco .pf-av.sel{border-color:#fff;box-shadow:0 0 0 4px rgba(var(--destaque-rgb),.8);}' +
    '#aviso-perfil .pf-msg{height:34px;margin-top:8px;font-size:25px;color:#ff8a92;}' +
    '/* barra de botões embaixo */' +
    '#aviso-perfil .pf-barra{position:absolute;top:904px;left:0;right:0;display:flex;flex-direction:row;justify-content:center;align-items:center;}' +
    '#aviso-perfil .pf-barra .pf-campo{display:block;width:auto;height:76px;margin:0 13px;padding:0 58px;border-radius:999px;font-size:30px;text-align:center;}' +
    '#aviso-perfil .pf-campo.salvar{background:#2563eb;background:-webkit-linear-gradient(left,#2563eb,#1d4ed8);background:linear-gradient(90deg,#2563eb,#1d4ed8);border-color:transparent;}' +
    '#aviso-perfil .pf-campo.salvar.foco{border-color:#fff;background:#60a5fa;}' +
    '#aviso-perfil .pf-campo.apagar{margin-left:56px;color:#ff8a92;border-color:rgba(255,138,146,.35);}' +
    /* botão de perfil no canto de cima da Home (ao lado da engrenagem): só o avatar. A seta aparece com o foco, como na Netflix. */
    '.topo-direita .btn-perfil{position:relative;display:inline-flex;align-items:center;justify-content:center;height:66px;margin-right:14px;padding:0 4px 0 6px;box-sizing:border-box;' +
    'background:transparent;border:0;color:#fff;outline:none;}' +
    '.btn-perfil .perfil-mini{width:46px;height:46px;margin:0;border:3px solid transparent;border-radius:18%;font-size:24px;}' +
    '.btn-perfil .perfil-seta{width:28px;height:28px;margin-left:6px;opacity:0;fill:currentColor;-webkit-transition:opacity .15s ease,-webkit-transform .15s ease;transition:opacity .15s ease,transform .15s ease;}' +
    '.topo-direita .btn-perfil:focus .perfil-mini,.topo-direita .btn-perfil:hover .perfil-mini{border-color:#fff;box-shadow:0 0 0 6px rgba(var(--destaque-rgb),.5);}' +
    '.topo-direita .btn-perfil:focus .perfil-seta,.topo-direita .btn-perfil:hover .perfil-seta,.topo-direita .btn-perfil.aberto .perfil-seta{opacity:1;}' +
    '.topo-direita .btn-perfil.aberto .perfil-seta{-webkit-transform:rotate(180deg);transform:rotate(180deg);}' +
    /* menu suspenso com os perfis */
    '#menu-perfil-fundo{position:fixed;top:0;left:0;right:0;bottom:0;z-index:60;}' +
    '#menu-perfil{position:fixed;top:128px;right:60px;width:480px;padding:14px 0;border-radius:20px;background:#101016;border:2px solid #34343e;' +
    'box-shadow:0 24px 64px rgba(0,0,0,.7);font-family:var(--fonte);font-variant-ligatures:none;}' +
    '#menu-perfil .mp-item{display:flex;align-items:center;width:456px;height:84px;margin:0 12px;padding:0 20px;border-radius:14px;border:0;background:transparent;' +
    'color:#d2d2dc;font-size:32px;font-weight:700;text-align:left;outline:none;font-family:inherit;}' +
    '#menu-perfil .mp-item.foco{background:#fff;color:#0a0a0c;}' +
    '#menu-perfil .mp-item .perfil-mini{width:58px;height:58px;margin-right:22px;}' +
    '#menu-perfil .mp-nome{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}' +
    '#menu-perfil .mp-tag{margin-left:12px;font-size:22px;font-weight:500;color:#9c9ca8;}' +
    '#menu-perfil .mp-item.foco .mp-tag{color:#555560;}' +
    '#menu-perfil .mp-sep{height:2px;margin:8px 24px;background:#2e2e34;}' +
    '#menu-perfil .mp-ic{display:flex;align-items:center;justify-content:center;width:58px;height:58px;margin-right:22px;font-size:34px;}' +
    /* mini avatar */
    '.perfil-mini{width:58px;height:58px;font-size:30px;vertical-align:middle;display:inline-flex;}';

  // ── Avatares ──────────────────────────────────────────────────────
  // Avatares próprios do VLTV (bichinhos originais, em js/avatares.js). O perfil guarda "vltv:<id>" no campo imagem.
  // Perfil sem escolha (ou que veio do celular com o nome de um avatar antigo) mostra um bichinho que sai do id do perfil.
  // Se o js/avatares.js não carregar, cai nas cores abaixo (só para o app nunca ficar sem avatar).
  var ESTILOS = [
    { id: 'aurora',   fundo: 'radial-gradient(circle at 22% 18%,rgba(255,255,255,.38),rgba(255,255,255,0) 46%),linear-gradient(135deg,#7f5af0,#2cb1ff)' },
    { id: 'por-do-sol', fundo: 'radial-gradient(circle at 50% 112%,#ffd166 0,#ffd166 36%,rgba(255,209,102,0) 37%),linear-gradient(170deg,#ff7e5f,#c94b9c)' },
    { id: 'oceano',   fundo: 'linear-gradient(160deg,#00c6ff,#0072ff)' },
    { id: 'floresta', fundo: 'linear-gradient(150deg,#56ab2f,#0b6e4f)' },
    { id: 'fogo',     fundo: 'linear-gradient(160deg,#ff512f,#dd2476)' },
    { id: 'ouro',     fundo: 'linear-gradient(145deg,#f6d365,#e08a1e)' }
  ];

  function temAvatares() { return !!(VLTV.avatares && VLTV.avatares.lista && VLTV.avatares.lista.length > 0); }

  function estiloFallback(p) {
    var h = 0, t = String(p.id || p.nome || '');
    for (var j = 0; j < t.length; j++) { h = (h * 31 + t.charCodeAt(j)) % 9973; }
    return h % ESTILOS.length;
  }

  var cacheUri = {};
  function uriAvatar(i) {
    if (!cacheUri[i]) { cacheUri[i] = VLTV.avatares.uri(i); }
    return cacheUri[i];
  }

  function idDoAvatar(i) { return 'vltv:' + VLTV.avatares.lista[i].id; }

  function el(tag, classe, texto) {
    var e = document.createElement(tag);
    if (classe) { e.className = classe; }
    if (texto !== undefined) { e.textContent = texto; }
    return e;
  }

  // Avatar. mini = true: versão pequena (botão e menu da Home).
  function avatar(p, mini) {
    var av = el('div', mini ? 'perfil-mini' : 'perfil-avatar');
    if (p.kids) {   // perfil infantil: sempre a mesma arte do app do celular (av_infantil)
      av.className += ' kids';
      var k = document.createElement('img');
      k.alt = '';
      k.src = 'img/av_infantil.jpg';
      av.appendChild(k);
      return av;
    }
    if (temAvatares()) {
      var a = document.createElement('img');
      a.alt = '';
      a.src = uriAvatar(VLTV.avatares.indiceDoPerfil(p));
      av.appendChild(a);
    } else {
      av.style.backgroundImage = ESTILOS[estiloFallback(p)].fundo;
      av.appendChild(document.createTextNode(String(p.nome || '?').replace(/^\s+/, '').charAt(0).toUpperCase() || '?'));
    }
    if (/^(https?:|data:image)/i.test(String(p.imagem || ''))) {
      var im = document.createElement('img');
      im.alt = '';
      im.onerror = function () { if (im.parentNode) { im.parentNode.removeChild(im); } };
      im.src = p.imagem;
      av.appendChild(im);
    }
    return av;
  }

  // ── Trava dos pais ────────────────────────────────────────────────
  // Se a opção "Senha para sair do perfil infantil" estiver ligada, quem está no infantil só sai com a senha do controle parental. Se a senha ainda é a de fábrica (0000),
  // pede para criar uma nova antes (senão qualquer criança que viu "0000" uma vez sairia do perfil).
  function emPerfilInfantil() {
    var p = VLTV.dados && VLTV.dados.perfilAtual ? VLTV.dados.perfilAtual() : null;
    return !!(p && p.kids === true);
  }

  function comTrava(pronto, cancelar) {
    var P = VLTV.parental;
    // A senha para sair do perfil infantil só vale se o cliente ligou em Configurações > Controle parental (padrão: desligada).
    if (!emPerfilInfantil() || !P || !P.travaKids()) { pronto(); return; }
    var seguir = function () { try { P.travar(); } catch (e) { /* ignora */ } pronto(); };
    if (P.senhaPadrao()) { P.criarSenha(seguir, cancelar); return; }
    P.pedirSenha(seguir, { titulo: 'Sair do perfil infantil', sub: 'Digite a senha dos pais.', sempre: true, cancelar: cancelar });
  }

  // ── Fundo com capas de filmes e séries (as mesmas da proteção de tela, js/protetor.js) ──
  var fundoA = null;
  var fundoB = null;
  var fundoVez = 0;
  var fundoUrls = [];
  var fundoPos = 0;
  var fundoTimer = null;
  var fundoSessao = 0;
  var fundoAtivo = false;
  var FUNDO_TROCA_MS = 9000;
  var FUNDO_TROCA_LEVE_MS = 14000;   // TV fraca: troca de capa mais espaçada
  var FUNDO_AQUECER_MS = 900;        // TV fraca: tempo para a TV desenhar a capa por trás antes do fade

  function tvLeve() { return !!(VLTV.protetor && VLTV.protetor.leve && VLTV.protetor.leve()); }

  // TV fraca: pede a capa em tamanho menor (w780); se o servidor não tiver esse tamanho, volta para a original.
  function capaLeve(url) { return String(url).replace(/\/t\/p\/w\d+\//, '/t/p/w780/'); }

  function embaralharUrls(a) {
    var r = a.slice(0);
    for (var i = r.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = r[i]; r[i] = r[j]; r[j] = t;
    }
    return r;
  }

  function proximoFundo(tentativa) {
    if (!fundoUrls.length || (tentativa || 0) > 4) { return; }
    var base = fundoUrls[fundoPos % fundoUrls.length];
    fundoPos++;
    var leve = tvLeve();
    var minha = fundoSessao;

    function mostrar(url) {
      if (minha !== fundoSessao || !fundoA || !fundoB) { return; }
      var novo = fundoVez ? fundoB : fundoA;
      var velho = fundoVez ? fundoA : fundoB;
      fundoVez = fundoVez ? 0 : 1;
      novo.style.backgroundImage = 'url("' + url + '")';
      if (!leve) {
        novo.classList.add('on');
        velho.classList.remove('on');
        return;
      }
      // TV fraca: sem zoom, e a capa fica quase invisível (1%) por um instante para a TV desenhar a imagem inteira por trás.
      // Só depois começa o fade, com a capa já pronta (sem aparecer em pedaços).
      novo.style.webkitTransform = 'none';
      novo.style.transform = 'none';
      novo.style.webkitTransition = 'none';
      novo.style.transition = 'none';
      novo.style.opacity = '0.01';
      setTimeout(function () {
        novo.style.webkitTransition = '';
        novo.style.transition = '';
        novo.style.opacity = '';
        if (minha !== fundoSessao) { return; }
        novo.classList.add('on');
        velho.classList.remove('on');
        // Libera a capa que saiu (depois do fade) para não pesar na memória da TV.
        setTimeout(function () {
          if (minha === fundoSessao && !velho.classList.contains('on')) { velho.style.backgroundImage = 'none'; }
        }, 2400);
      }, FUNDO_AQUECER_MS);
    }

    function tentar(url) {
      var img = new Image();
      img.onload = function () { mostrar(url); };
      img.onerror = function () {
        if (minha !== fundoSessao) { return; }
        if (url !== base) { tentar(base); } else { proximoFundo((tentativa || 0) + 1); }
      };
      img.src = url;
    }

    tentar(leve ? capaLeve(base) : base);
  }

  function iniciarFundo() {
    if (fundoAtivo) { return; }
    fundoAtivo = true;
    fundoSessao++;
    var minha = fundoSessao;
    if (!VLTV.protetor || !VLTV.protetor.capasRapidas) { return; }
    VLTV.protetor.capasRapidas(function (urls) {
      if (minha !== fundoSessao || !urls || urls.length === 0) { return; }
      fundoUrls = embaralharUrls(urls);
      fundoPos = 0;
      proximoFundo(0);
      clearInterval(fundoTimer);
      fundoTimer = setInterval(function () { proximoFundo(0); }, tvLeve() ? FUNDO_TROCA_LEVE_MS : FUNDO_TROCA_MS);
    });
  }

  function pararFundo() {
    fundoAtivo = false;
    fundoSessao++;
    clearInterval(fundoTimer);
    fundoTimer = null;
  }

  // Logo VL com "VLTV PLAY" embaixo (o desenho vem do index.html: <use href="#vlx-marca">).
  function marcaVltv() {
    var NS = 'http://www.w3.org/2000/svg';
    var d = el('div', 'pf-marca');
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('aria-hidden', 'true');
    var uso = document.createElementNS(NS, 'use');
    uso.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', '#vlx-marca');
    uso.setAttribute('href', '#vlx-marca');
    svg.appendChild(uso);
    var nome = el('div', 'pf-marca-nome', 'VLTV ');
    nome.appendChild(el('span', '', 'PLAY'));
    d.appendChild(svg);
    d.appendChild(nome);
    return d;
  }

  function montar() {
    if (caixa) { return; }
    caixa = el('div');
    caixa.id = 'aviso-perfil';
    caixa.className = 'escondida';
    caixa.setAttribute('role', 'dialog');
    caixa.setAttribute('aria-modal', 'true');
    fundoA = el('div', 'perfil-fundo');
    fundoB = el('div', 'perfil-fundo');
    caixa.appendChild(fundoA);
    caixa.appendChild(fundoB);
    caixa.appendChild(el('div', 'perfil-veu'));
    caixa.appendChild(marcaVltv());
    // Esquerda: o perfil em foco, grande. Direita: título e lista de perfis.
    elGrande = el('div', 'pf-esq');
    elGrandeBox = el('div', 'pf-grande');
    elGrandeNome = el('div', 'pf-gnome');
    elGrandeSub = el('div', 'pf-gsub');
    elGrande.appendChild(elGrandeBox);
    elGrande.appendChild(elGrandeNome);
    elGrande.appendChild(elGrandeSub);
    var dir = el('div', 'pf-dir');
    dir.appendChild(el('div', 'pf-eyebrow', 'PERFIS'));
    elTitulo = el('h2', '', 'Escolha seu perfil');
    elLista = el('div', 'perfil-lista');
    elGerenciar = el('button', 'perfil-gerenciar', '✎  Editar perfis');
    elGerenciar.type = 'button';
    elGerenciar.addEventListener('click', alternarGerenciar);
    elSub = el('p', 'aviso-sub');
    dir.appendChild(elTitulo);
    dir.appendChild(elLista);
    dir.appendChild(elGerenciar);
    caixa.appendChild(elGrande);
    caixa.appendChild(dir);
    caixa.appendChild(elSub);
    document.body.appendChild(caixa);
  }

  function telaAberta() { return !!caixa && !caixa.classList.contains('escondida'); }
  function menuAberto() { return !!menu; }
  function aberto() { return telaAberta() || menuAberto(); }

  var aoFecharTelaCb = null;

  function fecharTela() {
    if (!telaAberta()) { return; }
    fecharForm(true);
    pararFundo();
    caixa.classList.add('escondida');
    var f = aoFechar;
    aoFechar = null;
    if (f) { try { f(); } catch (e) { /* ignora */ } }
    // A janela sumiu com o foco dentro dela: devolve o foco à tela de baixo (senão o controle fica sem foco nenhum).
    if (aoFecharTelaCb) { try { aoFecharTelaCb(); } catch (e) { /* ignora */ } }
  }

  function fechar() {
    if (menuAberto()) { fecharMenu(); }
    fecharTela();
  }

  function podeFechar() { return trocandoFlag || !!VLTV.dados.perfilAtual(); }

  // ── Grade de perfis ───────────────────────────────────────────────
  function marcar() {
    cartoes.forEach(function (b, i) { b.classList.toggle('foco', foco === 'grade' && i === idx); });
    elGerenciar.classList.toggle('foco', foco === 'gerenciar');
    var alvo = foco === 'gerenciar' ? elGerenciar : cartoes[idx];
    if (alvo) { try { alvo.focus({ preventScroll: true }); } catch (e) { alvo.focus(); } }
    if (foco === 'grade' && cartoes[idx]) { rolarLista(cartoes[idx]); }
    desenharGrande();
  }

  // Lista longa (até 8 perfis + "Adicionar"): mantém a linha em foco à vista.
  function rolarLista(linha) {
    var t = linha.offsetTop;
    var h = linha.offsetHeight;
    if (t - 14 < elLista.scrollTop) { elLista.scrollTop = Math.max(0, t - 14); }
    else if (t + h + 14 > elLista.scrollTop + elLista.clientHeight) { elLista.scrollTop = t + h + 14 - elLista.clientHeight; }
  }

  // Painel da esquerda: o perfil em foco, grande (só redesenha quando o perfil em foco muda).
  var grandeAtual = null;
  function desenharGrande() {
    if (!elGrandeBox) { return; }
    var p = perfis[idx];
    var chave = (p ? p.id + '|' + p.nome + '|' + (p.kids ? 1 : 0) + '|' + (p.imagem || '') : '+') + '|' + (gerenciando ? 1 : 0);
    if (chave === grandeAtual) { return; }
    grandeAtual = chave;
    while (elGrandeBox.firstChild) { elGrandeBox.removeChild(elGrandeBox.firstChild); }
    if (p) {
      elGrandeBox.appendChild(avatar(p, false));
      elGrandeNome.textContent = p.nome;
      elGrandeSub.textContent = gerenciando ? 'Aperte OK para editar' : (p.kids ? 'Só conteúdo infantil' : 'Continue de onde parou');
    } else {
      elGrandeBox.appendChild(el('div', 'pf-grande-mais', '+'));
      elGrandeNome.textContent = 'Novo perfil';
      elGrandeSub.textContent = 'Crie um perfil para outra pessoa';
    }
    // reinicia a animação suave de troca
    elGrandeBox.style.webkitAnimation = 'none';
    elGrandeBox.style.animation = 'none';
    void elGrandeBox.offsetWidth;
    elGrandeBox.style.webkitAnimation = '';
    elGrandeBox.style.animation = '';
  }

  function textoDica() {
    if (gerenciando) { return 'Escolha um perfil para editar. Voltar sai do modo editar.'; }
    return podeFechar()
      ? 'Use as setas e aperte OK. Voltar fecha sem trocar.'
      : 'Use as setas e aperte OK. Para criar ou editar perfis, use "Editar perfis".';
  }

  function desenhar(selecionado) {
    while (elLista.firstChild) { elLista.removeChild(elLista.firstChild); }
    var atual = VLTV.dados.perfilAtual();
    var sel = 0;
    elLista.className = 'perfil-lista' + (entrando ? ' entra' : '');
    cartoes = perfis.map(function (p, i) {
      var b = el('button', 'perfil-card');
      b.type = 'button';
      b.appendChild(avatar(p, true));
      var txt = el('div', 'pf-txt');
      txt.appendChild(el('div', 'perfil-nome', p.nome));
      txt.appendChild(el('div', 'perfil-tag', atual && atual.id === p.id ? 'Perfil atual' : (p.kids ? 'Infantil' : 'Perfil')));
      b.appendChild(txt);
      b.appendChild(el('span', 'pf-dir-seta', gerenciando ? '✎' : '›'));
      b.addEventListener('click', function () { idx = i; foco = 'grade'; ativar(i); });
      if (entrando) { b.style.webkitAnimationDelay = (i * 60) + 'ms'; b.style.animationDelay = (i * 60) + 'ms'; }
      elLista.appendChild(b);
      if (selecionado ? selecionado === p.id : (atual && atual.id === p.id)) { sel = i; }
      return b;
    });
    if (perfis.length < MAX_PERFIS) {
      var mais = el('button', 'perfil-card mais');
      mais.type = 'button';
      mais.appendChild(el('div', 'pf-mais-ic', '+'));
      var tm = el('div', 'pf-txt');
      tm.appendChild(el('div', 'perfil-nome', 'Novo perfil'));
      mais.appendChild(tm);
      mais.addEventListener('click', function () { idx = perfis.length; foco = 'grade'; ativar(perfis.length); });
      if (entrando) { mais.style.webkitAnimationDelay = (perfis.length * 60) + 'ms'; mais.style.animationDelay = (perfis.length * 60) + 'ms'; }
      elLista.appendChild(mais);
      cartoes.push(mais);
    }
    entrando = false;
    idx = Math.min(sel, cartoes.length - 1);
    elGerenciar.textContent = gerenciando ? '✔  Concluído' : '✎  Editar perfis';
    elTitulo.textContent = gerenciando ? 'Editar perfis' : 'Escolha seu perfil';
    elSub.textContent = textoDica();
    grandeAtual = null;
    elLista.scrollTop = 0;
    marcar();
  }

  function alternarGerenciar() {
    gerenciando = !gerenciando;
    var sel = perfis[idx] ? perfis[idx].id : null;
    desenhar(sel);
    foco = 'gerenciar';
    marcar();
  }

  // Entrada no perfil infantil: tela colorida com o avatar e "INFANTIL" (igual à animação do app do celular).
  // A tela colorida aparece NA HORA (já 100% opaca) e só depois de pintada na TV é que o perfil troca (callback "trocar"),
  // então a Home infantil nunca aparece antes da apresentação. A Home termina de carregar por trás e a capa some no fim.
  // Enquanto a capa está na tela, o controle remoto fica preso.
  function animarInfantil(trocar) {
    var capa = document.createElement('div');
    capa.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:9000;display:flex;flex-direction:column;align-items:center;justify-content:center;' +
      'background:linear-gradient(90deg,#2E7D32,#F57C00,#E91E8C,#3F51B5);opacity:1;-webkit-transition:opacity .4s ease;transition:opacity .4s ease;font-family:var(--fonte);';
    var img = document.createElement('img');
    img.alt = '';
    img.src = 'img/av_infantil.jpg';
    img.style.cssText = 'width:300px;height:300px;border-radius:18%;object-fit:cover;box-shadow:0 18px 60px rgba(0,0,0,.35);-webkit-transform:scale(.55);transform:scale(.55);-webkit-transition:-webkit-transform .48s cubic-bezier(.34,1.56,.64,1);transition:transform .48s cubic-bezier(.34,1.56,.64,1);';
    var txt = document.createElement('div');
    txt.textContent = 'INFANTIL';
    txt.style.cssText = 'margin-top:44px;font-size:60px;font-weight:800;letter-spacing:6px;color:#fff;opacity:0;-webkit-transition:opacity .25s ease;transition:opacity .25s ease;text-shadow:0 4px 16px rgba(0,0,0,.3);';
    capa.appendChild(img);
    capa.appendChild(txt);
    document.body.appendChild(capa);
    var travar = function (ev) { ev.stopPropagation(); ev.preventDefault(); };
    document.addEventListener('keydown', travar, true);
    setTimeout(function () { img.style.transform = 'scale(1)'; img.style.webkitTransform = 'scale(1)'; }, 30);
    setTimeout(function () { txt.style.opacity = '1'; }, 560);
    // Só troca de perfil depois que a capa foi pintada (a TV é lenta: sem isso a Home infantil aparecia antes).
    var trocou = false;
    var fazerTroca = function () {
      if (trocou) { return; }
      trocou = true;
      try { if (trocar) { trocar(); } } catch (e) { /* ignora */ }
    };
    setTimeout(fazerTroca, 220);
    setTimeout(function () { capa.style.opacity = '0'; }, 2200);
    setTimeout(function () {
      fazerTroca();
      document.removeEventListener('keydown', travar, true);
      if (capa.parentNode) { capa.parentNode.removeChild(capa); }
    }, 2650);
  }

  function escolher(i) {
    var p = perfis[i];
    if (!p) { return; }
    if (p.kids === true) {
      animarInfantil(function () { VLTV.nuvem.escolherPerfil(p); fecharTela(); });
      return;
    }
    VLTV.nuvem.escolherPerfil(p);
    fecharTela();
  }

  function ativar(i) {
    if (i >= perfis.length) { abrirForm(null); return; }
    if (gerenciando) { abrirForm(perfis[i]); return; }
    escolher(i);
  }

  // lista: [{ id, nome, imagem, kids }]. trocando = true quando veio da Home ou de Configurações (Voltar fecha sem trocar).
  // depois (opcional): roda quando a janela fecha.
  function abrir(lista, trocando, depois) {
    if (!lista || lista.length === 0) { return; }
    if (menuAberto()) { fecharMenu(true); }
    montar();
    perfis = lista.slice(0);
    trocandoFlag = !!trocando;
    aoFechar = depois || null;
    gerenciando = false;
    foco = 'grade';
    listaPendente = null;
    fecharForm(true);
    caixa.classList.remove('escondida');
    iniciarFundo();
    entrando = true;
    desenhar(null);
  }

  function assinatura(l) { return l.map(function (p) { return p.id + '|' + p.nome + '|' + (p.kids ? 1 : 0) + '|' + (p.imagem || ''); }).join(';'); }

  // A lista chegou da nuvem com a tela já aberta (mostrada com a lista guardada na TV): redesenha sem perder o item marcado.
  function atualizar(lista) {
    if (!lista || lista.length === 0) { return; }
    if (menuAberto()) { atualizarMenu(lista); }
    if (!telaAberta()) { return; }
    if (form) { listaPendente = lista; return; }   // não mexe na tela enquanto o formulário está aberto
    if (assinatura(lista) === assinatura(perfis)) { return; }
    var sel = perfis[idx] ? perfis[idx].id : null;
    perfis = lista.slice(0);
    desenhar(sel);
  }

  // Abre pela Configurações: mostra já a lista guardada na TV e corrige com a da nuvem por trás.
  // Quem está no perfil infantil precisa da senha dos pais.
  function abrirTroca(depois) {
    comTrava(function () {
      var guardada = VLTV.nuvem.listaGuardada();
      if (guardada.length > 0) {
        abrir(guardada, true, depois);
        VLTV.nuvem.listarPerfis().then(atualizar).catch(function () { /* sem internet: fica a lista guardada */ });
        return;
      }
      VLTV.nuvem.listarPerfis().then(function (lista) {
        abrir(lista.length > 0 ? lista : VLTV.nuvem.padroes(), true, depois);
      }).catch(function () { /* sem internet e sem lista guardada: não abre */ });
    }, depois);
  }

  // ── Menu suspenso da Home (avatar + seta, como na Netflix) ───────────
  function btnPerfilHome() { return document.getElementById('btn-perfil'); }

  function marcarMenu() {
    if (!menu) { return; }
    menu.itens.forEach(function (it, i) { it.el.classList.toggle('foco', i === menu.idx); });
    var alvo = menu.itens[menu.idx];
    if (alvo) { try { alvo.el.focus({ preventScroll: true }); } catch (e) { alvo.el.focus(); } }
  }

  function desenharMenu(selecionado) {
    while (menu.caixa.firstChild) { menu.caixa.removeChild(menu.caixa.firstChild); }
    menu.itens = [];
    var atual = VLTV.dados.perfilAtual();
    var sel = 0;
    menu.perfis.forEach(function (p, i) {
      var b = el('button', 'mp-item');
      b.type = 'button';
      b.appendChild(avatar(p, true));
      b.appendChild(el('span', 'mp-nome', p.nome));
      if (atual && atual.id === p.id) { b.appendChild(el('span', 'mp-tag', 'Atual')); }
      menu.caixa.appendChild(b);
      menu.itens.push({ el: b, perfil: p });
      if (selecionado ? selecionado === p.id : (atual && atual.id === p.id)) { sel = i; }
    });
    menu.caixa.appendChild(el('div', 'mp-sep'));
    var g = el('button', 'mp-item');
    g.type = 'button';
    g.appendChild(el('span', 'mp-ic', '✎'));
    g.appendChild(el('span', 'mp-nome', 'Gerenciar perfis'));
    menu.caixa.appendChild(g);
    menu.itens.push({ el: g, gerenciar: true });
    menu.itens.forEach(function (it, i) {
      it.el.addEventListener('click', function () { menu.idx = i; marcarMenu(); ativarMenu(i); });
      it.el.addEventListener('mousemove', function (e) {
        if (VLTV.cursor && VLTV.cursor.andou && !VLTV.cursor.andou(e)) { return; }
        if (menu && menu.idx !== i) { menu.idx = i; marcarMenu(); }
      });
    });
    menu.idx = Math.min(sel, menu.itens.length - 1);
    marcarMenu();
  }

  function atualizarMenu(lista) {
    if (!menu || assinatura(lista) === assinatura(menu.perfis)) { return; }
    var it = menu.itens[menu.idx];
    var sel = it && it.perfil ? it.perfil.id : null;
    menu.perfis = lista.slice(0);
    desenharMenu(sel);
  }

  function abrirMenu(depois) {
    if (aberto()) { return; }
    comTrava(function () {
      var lista = VLTV.nuvem.listaGuardada();
      if (lista.length === 0) { lista = VLTV.nuvem.padroes(); }
      montarMenu(lista, depois);
      VLTV.nuvem.listarPerfis().then(atualizar).catch(function () { /* sem internet: fica a lista guardada */ });
    }, depois);
  }

  function montarMenu(lista, depois) {
    var fundo = el('div');
    fundo.id = 'menu-perfil-fundo';
    var cx = el('div');
    cx.id = 'menu-perfil';
    cx.setAttribute('role', 'menu');
    fundo.appendChild(cx);
    fundo.addEventListener('click', function (e) { if (e.target === fundo) { fecharMenu(); } });
    document.body.appendChild(fundo);
    menu = { fundo: fundo, caixa: cx, itens: [], idx: 0, perfis: lista.slice(0), depois: depois || null };
    var b = btnPerfilHome();
    if (b) { b.classList.add('aberto'); }
    desenharMenu(null);
  }

  // semCallback = true: abriu outra coisa por cima (não devolve o foco ao botão).
  function fecharMenu(semCallback) {
    if (!menu) { return; }
    var m = menu;
    menu = null;
    if (m.fundo.parentNode) { m.fundo.parentNode.removeChild(m.fundo); }
    var b = btnPerfilHome();
    if (b) { b.classList.remove('aberto'); }
    if (!semCallback && m.depois) { try { m.depois(); } catch (e) { /* ignora */ } }
  }

  function ativarMenu(i) {
    var it = menu && menu.itens[i];
    if (!it) { return; }
    if (it.gerenciar) {
      var lista = menu.perfis.slice(0);
      var depois = menu.depois;
      fecharMenu(true);
      abrir(lista, true, depois);
      gerenciando = true;
      desenhar(null);
      foco = 'grade';
      marcar();
      return;
    }
    var atual = VLTV.dados.perfilAtual();
    if (atual && atual.id === it.perfil.id) { fecharMenu(); return; }
    if (it.perfil.kids === true) {
      var pInfantil = it.perfil;
      animarInfantil(function () { VLTV.nuvem.escolherPerfil(pInfantil); fecharMenu(); });
      return;
    }
    VLTV.nuvem.escolherPerfil(it.perfil);
    fecharMenu();
  }

  function teclaMenu(k) {
    if (k === TECLA.CIMA) { if (menu.idx > 0) { menu.idx--; marcarMenu(); } return true; }
    if (k === TECLA.BAIXO) { if (menu.idx < menu.itens.length - 1) { menu.idx++; marcarMenu(); } return true; }
    if (k === TECLA.ENTER) { ativarMenu(menu.idx); return true; }
    if (k === TECLA.VOLTAR || k === TECLA.ESC) { fecharMenu(); return true; }
    return true;
  }

  // ── Formulário (criar / editar) ───────────────────────────────────
  function liberar(e) { e.removeAttribute('readonly'); e.blur(); e.focus(); }
  function travar(e) { e.setAttribute('readonly', 'readonly'); }

  // Primeiro bichinho que ainda não é de nenhum perfil (assim cada perfil novo nasce com um avatar diferente).
  function avatarLivre() {
    var total = VLTV.avatares.lista.length;
    var usados = {};
    perfis.forEach(function (p) { if (!p.kids) { usados[VLTV.avatares.indiceDoPerfil(p)] = true; } });
    for (var i = 0; i < total; i++) { if (!usados[i]) { return i; } }
    return 0;
  }

  function abrirForm(p) {
    var novo = !p;
    var comAv = temAvatares();
    var estado = { p: p, novo: novo, kids: novo ? false : p.kids === true, ocupado: false, confirmaApagar: false, av: 0 };
    if (comAv) { estado.av = novo ? avatarLivre() : VLTV.avatares.indiceDoPerfil(p); }
    var imagemOriginal = novo ? '' : String(p.imagem || '');
    var raiz = el('div', 'perfil-form');
    var tit = el('h3', '', novo ? 'Novo perfil' : 'Editar perfil');
    var avBox = el('div', 'pf-anel');
    var prevNome = el('div', 'pf-prev-nome');
    var prevSub = el('div', 'pf-prev-sub', 'Pré-visualização');
    var campo = document.createElement('input');
    campo.type = 'text';
    campo.className = 'pf-campo';
    campo.maxLength = 40;
    campo.placeholder = 'Nome do perfil';
    campo.value = novo ? '' : p.nome;
    campo.setAttribute('readonly', 'readonly');
    campo.setAttribute('autocomplete', 'off');
    var campos = [campo];
    var btnTipo = null;
    if (novo) {
      btnTipo = el('button', 'pf-campo pf-troca');
      btnTipo.type = 'button';
      campos.push(btnTipo);
    }
    var faixa = null;
    var thumbs = [];
    if (comAv) {
      faixa = el('div', 'pf-campo pf-faixa');
      VLTV.avatares.lista.forEach(function (a, i) {
        var t = el('div', 'pf-av');
        var im = document.createElement('img');
        im.alt = '';
        im.src = uriAvatar(i);
        t.appendChild(im);
        t.addEventListener('click', function () { if (form) { estado.av = i; form.i = form.campos.indexOf(faixa); marcarForm(); atualizarAvatar(); } });
        faixa.appendChild(t);
        thumbs.push(t);
      });
      campos.push(faixa);
    }
    var btnSalvar = el('button', 'pf-campo salvar', 'Salvar');
    btnSalvar.type = 'button';
    campos.push(btnSalvar);
    var btnCancelar = el('button', 'pf-campo', 'Cancelar');
    btnCancelar.type = 'button';
    campos.push(btnCancelar);
    var btnApagar = null;
    if (!novo && perfis.length > 1) {
      btnApagar = el('button', 'pf-campo apagar', 'Apagar perfil');
      btnApagar.type = 'button';
      campos.push(btnApagar);
    }
    var barra = [btnSalvar, btnCancelar];   // botões de baixo (setas esquerda/direita andam entre eles)
    if (btnApagar) { barra.push(btnApagar); }
    var msg = el('div', 'pf-msg');
    var lblAv = el('div', 'pf-rotulo', 'Avatar');

    function imagemEscolhida() {
      return (comAv && !estado.kids) ? idDoAvatar(estado.av) : (novo ? '' : imagemOriginal);
    }
    function previa() {
      while (avBox.firstChild) { avBox.removeChild(avBox.firstChild); }
      var nome = campo.value.trim() || (novo ? '?' : p.nome);
      avBox.appendChild(avatar({ id: novo ? nome : p.id, nome: nome, kids: estado.kids, imagem: imagemEscolhida() }, false));
      prevNome.textContent = campo.value.trim() || (novo ? 'Novo perfil' : p.nome);
    }
    function atualizarAvatar() {
      thumbs.forEach(function (t, i) { t.classList.toggle('sel', i === estado.av); });
      previa();
    }
    function textoTipo() {
      if (btnTipo) {
        while (btnTipo.firstChild) { btnTipo.removeChild(btnTipo.firstChild); }
        var tx = el('span');
        tx.appendChild(document.createTextNode('Perfil infantil'));
        tx.appendChild(el('small', '', 'Mostra só conteúdo para crianças'));
        var ch = el('span', 'pf-chave' + (estado.kids ? ' on' : ''));
        ch.appendChild(el('i'));
        btnTipo.appendChild(tx);
        btnTipo.appendChild(ch);
      }
      if (faixa) { faixa.style.display = estado.kids ? 'none' : 'flex'; }   // infantil tem avatar fixo
      lblAv.style.display = estado.kids ? 'none' : 'block';
      prevSub.textContent = estado.kids ? 'Perfil infantil' : 'Pré-visualização';
    }

    // Painel: pré-visualização à esquerda; nome, tipo e avatares à direita; botões embaixo.
    var rotNome = el('div', 'pf-rotulo', 'Nome');
    var painel = el('div', 'pf-painel');
    var prev = el('div', 'pf-prev');
    prev.appendChild(avBox);
    prev.appendChild(prevNome);
    prev.appendChild(prevSub);
    var colCampos = el('div', 'pf-campos');
    colCampos.appendChild(rotNome);
    colCampos.appendChild(campo);
    if (btnTipo) { colCampos.appendChild(btnTipo); }
    if (faixa) { lblAv.style.marginTop = '26px'; colCampos.appendChild(lblAv); colCampos.appendChild(faixa); }
    colCampos.appendChild(msg);
    painel.appendChild(prev);
    painel.appendChild(colCampos);
    var barraEl = el('div', 'pf-barra');
    barra.forEach(function (b) { barraEl.appendChild(b); });
    raiz.appendChild(tit);
    raiz.appendChild(painel);
    raiz.appendChild(barraEl);
    caixa.appendChild(raiz);

    form = { raiz: raiz, campos: campos, barra: barra, i: 0, estado: estado, campo: campo, btnTipo: btnTipo, faixa: faixa, btnSalvar: btnSalvar, btnApagar: btnApagar, btnCancelar: btnCancelar,
      msg: msg, previa: previa, textoTipo: textoTipo, atualizarAvatar: atualizarAvatar, imagemEscolhida: imagemEscolhida, imagemOriginal: imagemOriginal };
    if (faixa && estado.kids) { faixa.style.display = 'none'; }
    atualizarAvatar();
    textoTipo();
    campo.addEventListener('input', previa);
    campo.addEventListener('focus', function () { clearTimeout(form && form.timerTrava); });
    campo.addEventListener('blur', function () {
      if (!form || campo.hasAttribute('readonly')) { return; }
      var f = form;
      clearTimeout(f.timerTrava);
      f.timerTrava = setTimeout(function () {
        if (document.activeElement === campo) { return; }
        travar(campo);
        if (form === f && (!document.activeElement || document.activeElement === document.body)) { campo.focus(); }
      }, 50);
    });
    btnSalvar.addEventListener('click', salvarForm);
    btnCancelar.addEventListener('click', function () { fecharForm(false); });
    if (btnTipo) { btnTipo.addEventListener('click', alternarTipo); }
    if (btnApagar) { btnApagar.addEventListener('click', apagarForm); }
    campo.addEventListener('click', function () { form.i = 0; marcarForm(); liberar(campo); });
    marcarForm();
  }

  function marcarForm() {
    if (!form) { return; }
    form.campos.forEach(function (c, i) { c.classList.toggle('foco', i === form.i); });
    var c = form.campos[form.i];
    if (c) { c.focus(); }
  }

  function fecharForm(semRedesenhar) {
    if (!form) { return; }
    clearTimeout(form.timerTrava);
    if (form.raiz.parentNode) { form.raiz.parentNode.removeChild(form.raiz); }
    form = null;
    if (semRedesenhar) { return; }
    if (listaPendente) { var l = listaPendente; listaPendente = null; atualizar(l); }
    foco = 'grade';
    marcar();
  }

  function alternarTipo() {
    if (!form || !form.btnTipo) { return; }
    form.estado.kids = !form.estado.kids;
    form.textoTipo();
    form.atualizarAvatar();
  }

  function mudarAvatar(passo) {
    if (!form || !form.faixa) { return; }
    var total = VLTV.avatares.lista.length;
    form.estado.av = (form.estado.av + passo + total) % total;
    form.atualizarAvatar();
  }

  function mensagemForm(t) { if (form) { form.msg.textContent = t || ''; } }

  function textoErro(e) {
    var m = String((e && e.message) || '');
    if (m === 'existe') { return 'Já existe um perfil com esse nome.'; }
    if (m === 'nome') { return 'Digite um nome para o perfil.'; }
    return 'Sem conexão com o servidor. Tente de novo.';
  }

  function aposSalvar(lista) {
    perfis = lista.slice(0);
    fecharForm(true);
    listaPendente = null;
    foco = 'grade';
    desenhar(null);
  }

  function salvarForm() {
    if (!form || form.estado.ocupado) { return; }
    var f = form;
    var nome = f.campo.value.trim();
    if (!nome) { mensagemForm('Digite um nome para o perfil.'); return; }
    f.estado.ocupado = true;
    mensagemForm('Salvando...');
    var comAv = !!f.faixa && !f.estado.kids;
    var imagem = comAv ? f.imagemEscolhida() : undefined;   // undefined = mantém a imagem que o perfil já tem
    var op;
    if (f.estado.novo) {
      op = VLTV.nuvem.criarPerfil(nome, f.estado.kids, imagem);
    } else if (nome === f.estado.p.nome && (!comAv || imagem === f.imagemOriginal)) {
      op = Promise.resolve(perfis);
    } else {
      op = VLTV.nuvem.renomearPerfil(f.estado.p, nome, imagem);
    }
    op.then(function (lista) {
      if (form !== f) { return; }
      aposSalvar(lista);
    }).catch(function (e) {
      if (form !== f) { return; }
      f.estado.ocupado = false;
      mensagemForm(textoErro(e));
    });
  }

  function apagarForm() {
    if (!form || form.estado.ocupado || !form.btnApagar) { return; }
    var f = form;
    if (!f.estado.confirmaApagar) {
      f.estado.confirmaApagar = true;
      f.btnApagar.textContent = 'Confirmar: apagar "' + f.estado.p.nome + '"';
      return;
    }
    f.estado.ocupado = true;
    mensagemForm('Apagando...');
    VLTV.nuvem.apagarPerfil(f.estado.p).then(function (lista) {
      if (form !== f) { return; }
      aposSalvar(lista);
    }).catch(function (e) {
      if (form !== f) { return; }
      f.estado.ocupado = false;
      f.estado.confirmaApagar = false;
      f.btnApagar.textContent = 'Apagar perfil';
      mensagemForm(textoErro(e));
    });
  }

  function ativarCampoForm() {
    var f = form;
    var c = f.campos[f.i];
    if (c === f.campo) {
      if (c.hasAttribute('readonly')) { liberar(c); } else { terminarCampo(); }
    } else if (c === f.btnTipo) { alternarTipo(); }
    else if (c === f.faixa) { andarForm(1); }   // OK confirma o avatar em destaque (as setas é que trocam)
    else if (c === f.btnSalvar) { salvarForm(); }
    else if (c === f.btnApagar) { apagarForm(); }
    else if (c === f.btnCancelar) { fecharForm(false); }
  }

  // Anda para o campo de cima (-1) ou de baixo (+1), pulando o que está escondido (avatares do perfil infantil).
  function andarForm(passo) {
    var f = form;
    var j = f.i + passo;
    while (j >= 0 && j < f.campos.length && f.campos[j].style.display === 'none') { j += passo; }
    if (j >= 0 && j < f.campos.length) { f.i = j; }
    marcarForm();
  }

  // Terminou de digitar: volta a ser só-leitura e vai para o próximo item.
  function terminarCampo() {
    travar(form.campo);
    andarForm(1);
  }

  // Retorna true se a tecla foi tratada aqui; false deixa a tecla passar (digitação no campo de nome).
  function teclaForm(k) {
    var f = form;
    var digitando = document.activeElement === f.campo && !f.campo.hasAttribute('readonly');
    if (digitando) {
      if (k === TECLA.ENTER) { terminarCampo(); return true; }
      if (k === TECLA.VOLTAR || k === TECLA.ESC) { travar(f.campo); return true; }
      // CIMA/BAIXO chegando aqui significa que o teclado da TV já fechou (Voltar fecha sem avisar a página): sai do campo e anda.
      if (k === TECLA.CIMA || k === TECLA.BAIXO) {
        travar(f.campo);
        andarForm(k === TECLA.CIMA ? -1 : 1);
        return true;
      }
      return false;
    }
    // Grade de avatares (6 por linha): cima/baixo andam de linha; na primeira/última linha saem da grade.
    if ((k === TECLA.CIMA || k === TECLA.BAIXO) && f.campos[f.i] === f.faixa) {
      var total = VLTV.avatares.lista.length;
      var novo = f.estado.av + (k === TECLA.CIMA ? -6 : 6);
      if (novo >= 0 && novo < total) { f.estado.av = novo; f.atualizarAvatar(); return true; }
      andarForm(k === TECLA.CIMA ? -1 : 1);
      return true;
    }
    // Nos botões de baixo: cima volta para o campo acima da barra; baixo não faz nada (já é a última linha).
    if (f.barra.indexOf(f.campos[f.i]) >= 0 && (k === TECLA.CIMA || k === TECLA.BAIXO)) {
      if (k === TECLA.CIMA) {
        var j = f.campos.indexOf(f.barra[0]) - 1;
        while (j > 0 && f.campos[j].style.display === 'none') { j--; }
        if (j >= 0) { f.i = j; marcarForm(); }
      }
      return true;
    }
    if (k === TECLA.CIMA) { andarForm(-1); return true; }
    if (k === TECLA.BAIXO) { andarForm(1); return true; }
    if ((k === TECLA.ESQ || k === TECLA.DIR) && f.campos[f.i] === f.btnTipo) { alternarTipo(); return true; }
    if ((k === TECLA.ESQ || k === TECLA.DIR) && f.campos[f.i] === f.faixa) { mudarAvatar(k === TECLA.ESQ ? -1 : 1); return true; }
    // Botões de baixo ficam lado a lado: esquerda/direita andam entre eles.
    if ((k === TECLA.ESQ || k === TECLA.DIR) && f.barra.indexOf(f.campos[f.i]) >= 0) {
      var pos = f.barra.indexOf(f.campos[f.i]) + (k === TECLA.ESQ ? -1 : 1);
      if (pos >= 0 && pos < f.barra.length) { f.i = f.campos.indexOf(f.barra[pos]); marcarForm(); }
      return true;
    }
    if (k === TECLA.ENTER) { ativarCampoForm(); return true; }
    if (k === TECLA.VOLTAR || k === TECLA.ESC) { fecharForm(false); return true; }
    return true;
  }

  // ── Teclas ────────────────────────────────────────────────────────
  // true = a tecla foi tratada aqui (o app cancela o padrão); false = deixa passar (digitar o nome do perfil).
  function tecla(k) {
    if (menu) { return teclaMenu(k); }
    if (form) { return teclaForm(k); }
    if (foco === 'gerenciar') {
      if (k === TECLA.CIMA) { foco = 'grade'; marcar(); return true; }
      if (k === TECLA.ENTER) { alternarGerenciar(); return true; }
    } else {
      if (k === TECLA.CIMA || k === TECLA.ESQ) { if (idx > 0) { idx--; marcar(); } return true; }
      if (k === TECLA.BAIXO || k === TECLA.DIR) {
        if (idx < cartoes.length - 1) { idx++; marcar(); }
        else if (k === TECLA.BAIXO) { foco = 'gerenciar'; marcar(); }
        return true;
      }
      if (k === TECLA.ENTER) { ativar(idx); return true; }
    }
    if (k === TECLA.VOLTAR || k === TECLA.ESC) {
      if (gerenciando) { alternarGerenciar(); foco = 'grade'; marcar(); }
      else if (podeFechar()) { fecharTela(); }
      return true;
    }
    return true;
  }

  // O CSS do botão da Home também precisa estar na página antes da tela abrir.
  (function injetarCss() {
    var st = document.createElement('style');
    st.textContent = CSS;
    (document.head || document.documentElement).appendChild(st);
  })();

  VLTV.perfil = {
    abrir: abrir, abrirTroca: abrirTroca, abrirMenu: abrirMenu, atualizar: atualizar, fechar: fechar,
    aberto: aberto, telaAberta: telaAberta, tecla: tecla, avatar: avatar,
    aoFecharTela: function (f) { aoFecharTelaCb = f; }
  };
})();
