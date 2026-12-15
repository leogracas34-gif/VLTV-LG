// VLTV Play - webOS | Telas e navegação por controle remoto (login, catálogo, detalhes e player).
(function () {
  'use strict';

  var TECLA_VOLTAR_WEBOS = 461;
  var TECLA_ESC = 27;
  var TECLA_ESQ = 37;
  var TECLA_CIMA = 38;
  var TECLA_DIR = 39;
  var TECLA_BAIXO = 40;

  function $(id) { return document.getElementById(id); }

  var telas = {
    carregando: $('tela-carregando'),
    incompativel: $('tela-incompativel'),
    licenca: $('tela-licenca'),
    login: $('tela-login'),
    home: $('tela-home'),
    listas: $('tela-listas'),
    config: $('tela-config'),
    live: $('tela-live'),
    catalogo: $('tela-catalogo'),
    detalhes: $('tela-detalhes'),
    player: $('tela-player')
  };
  var telaAtual = 'carregando';

  // Tela de carregamento: só a logo e a bolinha girando. O texto só aparece quando dá erro ou demora muito.
  var DEMORA_CARREGANDO_MS = 15000;
  var timerDemora = null;
  function avisoCarregando(ligado) {
    telas.carregando.classList.toggle('com-aviso', !!ligado);
  }
  function vigiarDemoraCarregando(ativo) {
    if (timerDemora) { clearTimeout(timerDemora); timerDemora = null; }
    avisoCarregando(false);
    if (!ativo) { return; }
    timerDemora = setTimeout(function () {
      timerDemora = null;
      if (telaAtual === 'carregando') { avisoCarregando(true); }
    }, DEMORA_CARREGANDO_MS);
  }
  vigiarDemoraCarregando(true);

  var abas = [].slice.call(document.querySelectorAll('.aba'));
  var grupos = [].slice.call(document.querySelectorAll('#tela-login .campo'));
  var campoServidor = $('campo-servidor');
  var campoUsuario = $('campo-usuario');
  var campoSenha = $('campo-senha');
  var campoM3u = $('campo-m3u');
  var btnEntrar = $('btn-entrar');
  var btnOlho = $('btn-olho');
  var telaConfirma = $('confirma-sair');
  var btnSairNao = $('sair-nao');
  var btnSairSim = $('sair-sim');
  var telaFechar = $('confirma-fechar');   // pop-up "Sair do aplicativo?" (Voltar na Home)
  var btnFecharNao = $('fechar-nao');
  var btnFecharSim = $('fechar-sim');
  var focoAntesFechar = null;
  var statusLogin = $('login-status');
  var tileLive = $('tile-live');
  var tileFilmes = $('tile-filmes');
  var tileSeries = $('tile-series');
  var tileSair = $('btn-sair');
  var btnListas = $('btn-listas');
  var btnPerfil = $('btn-perfil');
  var btnConfig = $('btn-config');
  var elBanner = $('banner');
  var elDestaque = $('destaque');
  var elPlacar = $('placar');
  var elHora = $('home-hora');
  var ultimoTile = tileLive;

  var modoAtual = 'usuario';
  var nomeParceiro = '';
  var bloqueioAtual = null;  // { lic, msg }: a lista que tentou entrar não tem licença (não é de parceiro)
  var entrando = false;
  var adicionando = false;   // o login foi aberto por "Adicionar nova lista" (a lista em uso continua valendo)
  var trocando = false;      // trocando de lista

  // Perfil infantil: liga o fundo colorido (css/infantil.css). Desliga em qualquer outro perfil.
  function aplicarVisualInfantil() {
    var kids = false;
    try { kids = !!(VLTV.parental && VLTV.parental.ehInfantil()); } catch (e) { kids = false; }
    if (kids) { document.documentElement.setAttribute('data-infantil', '1'); }
    else { document.documentElement.removeAttribute('data-infantil'); }
  }

  // Botão de perfil da Home: só o avatar (o nome aparece na tela de perfis). A seta aparece quando o controle está em cima.
  // Só aparece em conta do VLTV Play com perfil escolhido.
  function atualizarBotaoPerfil() {
    // Acesso com código de parceiro: sem perfis. O botão nunca aparece e o visual infantil não fica ligado.
    var sessaoAtual = VLTV.sessao.ler();
    if (sessaoAtual && sessaoAtual.modo === 'parceiro') {
      document.documentElement.removeAttribute('data-infantil');
      btnPerfil.classList.add('escondida');
      return;
    }
    aplicarVisualInfantil();
    var p = VLTV.dados.perfilAtual();
    btnPerfil.classList.toggle('escondida', !p);
    if (!p) { return; }
    var caixa = $('perfil-mini-caixa');
    while (caixa.firstChild) { caixa.removeChild(caixa.firstChild); }
    if (VLTV.perfil && VLTV.perfil.avatar) { caixa.appendChild(VLTV.perfil.avatar(p, true)); }
    btnPerfil.setAttribute('aria-label', 'Perfil ' + p.nome + '. Trocar de perfil');
  }

  // ── Telas ─────────────────────────────────────────────────────────
  function mostrarTela(nome) {
    // Cor do painel: durante canal/filme tocando a TV não mexe na tela (o vídeo não pode engasgar).
    // Ao sair da reprodução, a cor nova (se chegou) é aplicada AGORA, antes da próxima tela aparecer.
    if (VLTV.marca && VLTV.marca.segurar) { VLTV.marca.segurar(nome === 'player' || nome === 'live'); }
    Object.keys(telas).forEach(function (n) {
      telas[n].classList.toggle('escondida', n !== nome);
    });
    telaAtual = nome;
    // Ao navegar, confere se o cliente foi migrado de painel.
    if (TELAS_SEM_VIGIA && TELAS_SEM_VIGIA.indexOf(nome) === -1) { VLTV.painel.conferir(false); }
    aplicarVisualInfantil();
    vigiarDemoraCarregando(nome === 'carregando');
    var faixa = $('faixa-campanha');
    if (faixa) { faixa.style.visibility = nome === 'home' ? 'visible' : 'hidden'; }
    if (nome === 'licenca') { $('lic-btn').focus(); }

    if (nome === 'login') {
      mostrarSenha(false);
      // Login recém-aberto: o foco já começa na aba escolhida (Usuário / Xtream / M3U): ← → trocam, ↓ vai para os campos.
      focaveis()[0].focus();
    }
    VLTV.indice.pausar(nome === 'player');           // vídeo tocando: o preparo da pesquisa espera
    if (VLTV.sync && VLTV.sync.pausar) { VLTV.sync.pausar(nome === 'player'); }   // vídeo tocando: o preparo de Filmes e Séries anda mais devagar
    if (VLTV.live && VLTV.live.pausar) { VLTV.live.pausar(nome === 'player'); }   // durante filme/série em tela cheia a sincronização dos canais anda mais devagar
    if (nome === 'home') {
      // Preparo em segundo plano (canais, filmes/séries e pesquisa): entra numa fila que roda uma tarefa por vez,
      // só com o controle parado e depois da folga inicial. O que já está guardado na TV continua abrindo na hora.
      VLTV.emSegundoPlano(function () { if (VLTV.live && VLTV.live.preparar) { VLTV.live.preparar(); } });
      VLTV.emSegundoPlano(function () { if (VLTV.catalogo && VLTV.catalogo.preparar) { VLTV.catalogo.preparar(); } });
      VLTV.emSegundoPlano(function () { VLTV.indice.aquecer(); });   // pesquisa de Filmes e Séries
    }
    if (nome === 'home') { VLTV.parental.travar(); }
    if (nome === 'home') { atualizarBotaoPerfil(); }
    if (nome === 'home' && VLTV.nuvem) { VLTV.nuvem.aoEntrarNaHome(); }   // sincroniza progresso e favoritos com o celular
    if (nome === 'home') { VLTV.banner.iniciar(); } else { VLTV.banner.parar(); }
    if (nome === 'home') { VLTV.licenca.aplicarVisual(); }   // voltou para a Home: pega na hora o que mudou no painel (destaque, cores, campanha)
    if (nome === 'home') {
      atualizarHora();
      if (ultimoTile.disabled) {
        ultimoTile = [tileLive, tileFilmes, tileSeries].filter(function (t) { return !t.disabled; })[0] || btnListas;
      }
      ultimoTile.focus();
    }
  }

  function mensagemLogin(texto, tipo) {
    statusLogin.textContent = texto || '';
    statusLogin.className = 'status' + (tipo ? ' ' + tipo : '');
  }

  // Mostra só os campos do modo escolhido (Usuário, Xtream ou M3U).
  function definirModo(modo) {
    if (modo === 'parceiro') { modo = 'xtream'; }   // código de parceiro é digitado na aba Xtream
    modoAtual = modo;
    abas.forEach(function (a) {
      a.classList.toggle('ativa', a.getAttribute('data-modo') === modo);
    });
    grupos.forEach(function (g) {
      var modos = g.getAttribute('data-modos').split(' ');
      g.classList.toggle('escondida', modos.indexOf(modo) === -1);
    });
    mensagemLogin('', '');
  }

  function dataVencimento(expDate) {
    if (!expDate || isNaN(parseInt(expDate, 10))) { return 'Sem vencimento'; }
    var d = new Date(parseInt(expDate, 10) * 1000);
    var dia = ('0' + d.getDate()).slice(-2);
    var mes = ('0' + (d.getMonth() + 1)).slice(-2);
    return dia + '/' + mes + '/' + d.getFullYear();
  }

  var DIAS_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  function atualizarHora() {
    var d = new Date();
    elHora.textContent = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
    // Embaixo da hora: só a data de hoje (os vencimentos aparecem como aviso, quando estiverem perto).
    $('home-vencimento').textContent = DIAS_SEMANA[d.getDay()] + ', ' + ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2) + '/' + d.getFullYear();
  }
  setInterval(atualizarHora, 15000);

  function mostrarHome(ctx, info) {
    VLTV.conta = info || null;
    var ehLista = ctx.modo === 'm3u';
    atualizarHora();
    var avisos = VLTV.licenca.avisos(ehLista ? 0 : (info && info.exp_date));
    var elAviso = $('home-aviso');
    elAviso.textContent = avisos.join('  •  ');
    elAviso.classList.toggle('escondida', avisos.length === 0);

    VLTV.parceiroNome = nomeParceiro;

    // Lista M3U pode não ter todos os tipos de conteúdo.
    [[tileLive, 'ao_vivo'], [tileFilmes, 'filmes'], [tileSeries, 'series']].forEach(function (par) {
      var tem = VLTV.api.temConteudo(par[1]);
      var sub = par[0].querySelector('.tile-sub');
      par[0].disabled = !tem;
      sub.textContent = tem ? sub.getAttribute('data-sub') : 'Não há na lista';
    });

    if (VLTV.segurarFundo) { VLTV.segurarFundo(8000); }   // acabou de entrar na Home: o segundo plano espera, e o banner e o destaque carregam sem disputar a TV
    VLTV.banner.carregar(false);
    VLTV.destaque.atualizar();
    mostrarTela('home');
  }

  function abrirConfig() {
    mostrarTela('config');
    VLTV.ajustes.abrir({ sair: function () { mostrarTela('home'); } });
  }

  function abrirTvAoVivo() {
    mostrarTela('live');
    VLTV.live.abrir(function () { mostrarTela('home'); });
  }

  // Filmes e Séries usam a mesma tela de catálogo.
  function abrirCatalogo(tipo) {
    mostrarTela('catalogo');
    VLTV.catalogo.abrir(tipo, {
      sair: function () { mostrarTela('home'); },
      abrirDetalhes: function (tipoItem, item, listaDaCategoria) {
        abrirDetalhes(tipoItem, item, listaDaCategoria);
      }
    });
  }

  // Detalhes de um filme ou série (mesma tela para os dois).
  function abrirDetalhes(tipo, item, lista) {
    mostrarTela('detalhes');
    VLTV.detalhes.abrir(tipo, item, lista, {
      sair: function () { mostrarTela('catalogo'); VLTV.catalogo.atualizarFavoritos(); },
      reproduzir: function (itens, indice, inicioSeg) { tocar(itens, indice, 'detalhes', inicioSeg); }
    });
  }

  // voltarPara: tela que reaparece quando o vídeo termina ou o usuário aperta Voltar.
  // inicioSeg: segundo onde o vídeo começa (para continuar de onde parou).
  function tocar(itens, indice, voltarPara, inicioSeg) {
    mostrarTela('player');
    VLTV.player.abrir(itens, indice, function (ultimo) {
      if (VLTV.nuvem) { VLTV.nuvem.descarregar(); }   // manda já para a nuvem onde parou
      mostrarTela(voltarPara);
      if (voltarPara === 'detalhes') { VLTV.detalhes.voltou(ultimo); }
    }, inicioSeg || 0);
  }

  // ── Mensagens ─────────────────────────────────────────────────────
  function textoExpirado(teste, modo) {
    if (modo && modo !== 'usuario') {
      return teste
        ? 'O teste desta lista terminou. Entre em contato com o fornecedor do serviço.'
        : 'Esta lista venceu. Entre em contato com o fornecedor do serviço para renovar.';
    }
    return teste
      ? 'Seu teste expirou. Entre em contato com o suporte para assinar o VLTV Play.'
      : 'Sua assinatura expirou. Entre em contato com o suporte para renovar.';
  }

  function textoErro(res, modo) {
    switch (res.estado) {
      case 'expirado': return textoExpirado(res.teste, modo);
      case 'invalido': return 'Usuário ou senha incorretos. Se a lista venceu, fale com o fornecedor do serviço.';
      case 'codigo_invalido': return 'Código de parceiro inválido. Confira com o seu provedor.';
      case 'suspenso': return 'Este código de parceiro está suspenso. Fale com o seu provedor.';
      case 'limite': return 'Muitas tentativas. Aguarde um minuto e tente de novo.';
      case 'm3u_grande': return 'A lista é grande demais para esta TV. Use uma lista menor.';
      case 'm3u_vazia': return 'Nenhum canal, filme ou série encontrado nessa lista.';
      default:
        return modo === 'm3u'
          ? 'Não foi possível baixar a lista. Confira o endereço e a internet da TV.'
          : 'Não foi possível entrar. Verifique a internet da TV. Se continuar assim, a lista pode ter vencido: fale com o fornecedor do serviço.';
    }
  }

  // ── Login ─────────────────────────────────────────────────────────
  // ctx: { modo, user, pass, codigo, servidor, m3u, dnsPreferido }
  // Resolve com { estado, base, info, teste, nome }.
  // Regra da licença: lista de código de parceiro entra sempre (app "Ativo parceiro"). Qualquer outra lista
  // (Usuário, Xtream com servidor ou M3U) só entra se a licença da TV estiver valendo (teste de 7 dias ou ativa);
  // senão vem { estado: 'sem_licenca' } e o app mostra a tela de ativação, antes mesmo de abrir a lista.
  function autenticar(ctx) {
    if (ctx.modo === 'parceiro') { return autenticarLista(ctx); }
    // Informa à VPS que ESTA lista não é de parceiro (''), senão ela ainda responde pelo código de parceiro antigo
    // (da lista anterior) e libera a lista comum sem licença.
    var codigoAntigo = VLTV.licenca.parceiroAtual();
    var eraParceiro = VLTV.licenca.ehParceiro();
    // Login cadastrado no painel (aba Usuário) libera o app, como o código de parceiro: a VPS precisa saber QUAL login
    // está tentando entrar já nesta consulta. Se a entrada falhar, volta o login/modo que estavam em uso antes.
    var antes = VLTV.licenca.loginAtual();
    VLTV.licenca.definirLogin(ctx.modo === 'm3u' ? '' : ctx.user, ctx.modo);
    function voltarLoginAntigo() { VLTV.licenca.definirLogin(antes.login, antes.modo); }
    return VLTV.licenca.verificar('').then(function (lic) {
      if (VLTV.licenca.liberaListaComum(lic)) {
        return autenticarLista(ctx).then(function (res) {
          if (!res || res.estado !== 'ok') { voltarLoginAntigo(); }
          return res;
        }, function (erro) { voltarLoginAntigo(); throw erro; });
      }
      // Não entrou: se a lista de parceiro em uso continua valendo, devolve o aviso dela para a VPS.
      voltarLoginAntigo();
      if (eraParceiro && codigoAntigo) { VLTV.licenca.informarParceiro(codigoAntigo); }
      return { estado: 'sem_licenca', lic: lic };
    });
  }

  function autenticarLista(ctx) {
    if (ctx.modo === 'm3u') {
      return VLTV.m3u.carregar(ctx.m3u).then(
        function () { return { estado: 'ok' }; },
        function (erro) {
          var motivo = erro && erro.message;
          return { estado: motivo === 'tamanho' ? 'm3u_grande' : motivo === 'vazia' ? 'm3u_vazia' : 'erro' };
        }
      );
    }

    if (ctx.modo === 'parceiro') {
      return VLTV.parceiro.resolver(ctx.codigo).then(function (p) {
        if (p.estado === 'ok') {
          return VLTV.xtream.login(ctx.user, ctx.pass, ctx.dnsPreferido, p.dns).then(function (r) {
            r.nome = p.nome;
            return r;
          });
        }
        // Sem resposta da VPS: tenta o servidor que funcionou da última vez.
        if (p.estado === 'rede' && ctx.dnsPreferido) {
          return VLTV.xtream.login(ctx.user, ctx.pass, ctx.dnsPreferido, [ctx.dnsPreferido]);
        }
        return { estado: p.estado === 'rede' ? 'erro' : p.estado };
      });
    }

    if (ctx.modo === 'xtream') {
      return VLTV.xtream.login(ctx.user, ctx.pass, ctx.dnsPreferido, [VLTV.dns.normalizar(ctx.servidor)]);
    }

    // Usuário e senha do VLTV Play: DNS vem da VPS.
    return VLTV.dns.atualizar().then(function () {
      return VLTV.xtream.login(ctx.user, ctx.pass, ctx.dnsPreferido || null);
    });
  }

  function preencherCampos(ctx) {
    campoServidor.value = ctx.codigo || ctx.servidor || '';
    campoUsuario.value = ctx.user || '';
    campoSenha.value = '';
    campoM3u.value = ctx.m3u || '';
  }

  // Leva para a tela certa depois do login.
  function concluir(res, ctx) {
    // Lista que não é de parceiro e a TV sem licença valendo: ativação, sem mostrar teste nem erro da lista.
    if (res.estado === 'sem_licenca') {
      VLTV.licenca.definirParceiro(false);
      bloquearSemLicenca(res.lic, '', ctx);   // guarda a lista que tentou entrar: o "verificar" tenta ESSA de novo
      return;
    }

    if (res.estado === 'ok') {
      // Código de parceiro válido = aplicativo ativo (sem teste, sem vencimento).
      var ehParceiro = ctx.modo === 'parceiro';
      VLTV.licenca.definirParceiro(ehParceiro);
      VLTV.licenca.definirLogin(ctx.modo === 'm3u' ? '' : ctx.user, ctx.modo);   // o painel mostra o login desta TV
      VLTV.licenca.informarParceiro(ehParceiro ? ctx.codigo : '');
      bloqueioAtual = null;
      nomeParceiro = res.nome || '';
      var dados = {
        modo: ctx.modo,
        dns: res.base || '',
        user: ctx.user || '',
        pass: ctx.pass || '',
        codigo: ctx.codigo || '',
        m3u: ctx.m3u || ''
      };
      VLTV.sessao.salvar(dados);
      if (ctx.modo !== 'm3u') { VLTV.m3u.limpar(); }
      dados.parceiro = nomeParceiro;
      VLTV.listas.registrar(dados);
      adicionando = false;
      mostrarHome(ctx, res.info);
      return;
    }

    // Código de parceiro apagado ou suspenso no painel: a lista deixa de ser ativa.
    // Se a TV não tem licença própria, o aplicativo bloqueia e pede a ativação.
    if (ctx.modo === 'parceiro' && (res.estado === 'codigo_invalido' || res.estado === 'suspenso')) {
      VLTV.licenca.definirParceiro(false);
      VLTV.licenca.informarParceiro('');
      // Confere na VPS a licença REAL da TV, já sem o código de parceiro (o estado guardado pode ser o de parceiro).
      VLTV.licenca.verificar('').then(function (licSemParceiro) {
        if (licSemParceiro && licSemParceiro.estado !== 'erro' && !VLTV.licenca.liberaListaComum(licSemParceiro)) {
          if (!adicionando) {
            VLTV.sessao.limpar();
            VLTV.m3u.limpar();
          }
          bloquearSemLicenca(licSemParceiro, 'O código de parceiro desta lista não está mais ativo. Para continuar, ative a licença desta TV.');
          return;
        }
        voltarAoLoginComErro(res, ctx);
      });
      return;
    }
    voltarAoLoginComErro(res, ctx);
  }

  function voltarAoLoginComErro(res, ctx) {
    // Se o login foi aberto por "Adicionar nova lista", a lista que já estava em uso continua valendo.
    if (!adicionando) {
      VLTV.sessao.limpar();
      VLTV.m3u.limpar();
    }
    preencherCampos(ctx);
    definirModo(ctx.modo);
    mostrarTela('login');
    mensagemLogin(textoErro(res, ctx.modo), 'erro');
  }

  // Na aba Xtream o campo aceita o endereço do servidor (DNS) ou o código de parceiro.
  // Endereço tem ponto, dois pontos ou barra; o que não tem é código de parceiro.
  function ehCodigoParceiro(texto) {
    return !!texto && !/[.:\/]/.test(texto);
  }

  function lerCampos() {
    var ctx = {
      modo: modoAtual,
      codigo: '',
      servidor: campoServidor.value.trim(),
      user: campoUsuario.value.trim(),
      pass: campoSenha.value,
      m3u: campoM3u.value.trim(),
      dnsPreferido: null
    };
    if (ctx.modo === 'xtream' && ehCodigoParceiro(ctx.servidor)) {
      ctx.modo = 'parceiro';
      ctx.codigo = VLTV.parceiro.limpar(ctx.servidor);   // maiúsculo e sem traço/espaço: é assim que a VPS e a nuvem de perfis reconhecem
      ctx.servidor = '';
    }
    return ctx;
  }

  function faltaPreencher(c) {
    if (c.modo === 'm3u') { return c.m3u ? '' : 'Digite o endereço da lista.'; }
    if (c.modo === 'xtream' && !c.servidor) { return 'Digite o endereço do servidor ou o código de parceiro.'; }
    return c.user && c.pass ? '' : 'Digite o usuário e a senha.';
  }

  function entrar() {
    if (entrando) { return; }

    var ctx = lerCampos();
    var aviso = faltaPreencher(ctx);
    if (aviso) { mensagemLogin(aviso, 'erro'); return; }

    entrando = true;
    btnEntrar.disabled = true;
    mensagemLogin(ctx.modo === 'm3u' ? 'Baixando a lista... isso pode demorar.' : 'Conectando...', '');

    autenticar(ctx)
      .then(function (res) { concluir(res, ctx); })
      .then(function () { entrando = false; btnEntrar.disabled = false; });
  }

  // ── Minhas listas ─────────────────────────────────────────────────
  function abrirListas(aviso) {
    mostrarTela('listas');
    VLTV.listasTela.abrir({
      usar: usarLista,
      adicionar: adicionarLista,
      // Removeu a lista que estava em uso: encerra a sessão e vai para as outras listas (ou para o login).
      removeuAtiva: function () {
        VLTV.sessao.limpar();
        VLTV.m3u.limpar();
        nomeParceiro = '';
        adicionando = false;
        if (VLTV.listas.todas().length > 0) { abrirListas('Escolha uma lista para entrar.'); } else { mostrarLogin(); }
      },
      sair: function () {
        if (bloqueioAtual) { mostrarLicenca(bloqueioAtual.lic, bloqueioAtual.msg); return; }
        if (VLTV.sessao.ler()) { mostrarTela('home'); } else { mostrarLogin(); }
      }
    }, aviso);
  }

  function mostrarLogin() {
    preencherCampos({});
    definirModo(VLTV.sessao.ultimaAba());
    mostrarTela('login');
  }

  // "Adicionar nova lista": abre o login na aba escolhida (Usuário, Xtream ou M3U).
  function adicionarLista(grupo) {
    adicionando = !!VLTV.sessao.ler();
    preencherCampos({});
    definirModo(grupo || VLTV.sessao.ultimaAba());
    mostrarTela('login');
    mensagemLogin('', '');
  }

  // Troca para outra lista já salva, sem sair da conta.
  function usarLista(e) {
    if (trocando) { return; }
    var ctx = {
      modo: e.modo,
      user: e.user,
      pass: e.pass,
      codigo: e.codigo,
      servidor: e.dns,
      m3u: e.m3u,
      dnsPreferido: e.dns
    };
    trocando = true;
    VLTV.listasTela.ocupar(true, ctx.modo === 'm3u' ? 'Baixando a lista... isso pode demorar.' : 'Conectando...');
    autenticar(ctx).then(function (res) {
      trocando = false;
      if (res.estado === 'ok' || res.estado === 'sem_licenca') {
        VLTV.listasTela.ocupar(false);
        concluir(res, ctx);
      } else {
        VLTV.listasTela.ocupar(false);
        VLTV.listasTela.mensagem(textoErro(res, ctx.modo), 'erro');
      }
    });
  }

  // Pergunta antes de sair: o botão Sair só abre a janela; quem sai de verdade é sair().
  function confirmando() { return !telaConfirma.classList.contains('escondida'); }
  function pedirConfirmacaoSair() {
    telaConfirma.classList.remove('escondida');
    btnSairNao.focus();
  }
  function fecharConfirmacaoSair() {
    telaConfirma.classList.add('escondida');
    tileSair.focus();
  }
  function teclaConfirma(k) {
    if (k === TECLA_ESQ) { btnSairNao.focus(); return true; }
    if (k === TECLA_DIR) { btnSairSim.focus(); return true; }
    if (k === TECLA_CIMA || k === TECLA_BAIXO) { return true; }
    if (k === TECLA_VOLTAR_WEBOS || k === TECLA_ESC) { fecharConfirmacaoSair(); return true; }
    return false;   // OK: o clique do botão em foco resolve
  }

  // ── Sair do aplicativo (tecla Voltar nas telas de entrada) ─────────
  // Samsung (Return Key Policy): na tela inicial o Voltar abre um pop-up de confirmação feito em HTML;
  // o app só fecha se o usuário escolher "Sim". Nas telas internas o Voltar já volta uma tela
  // (cada tela trata a própria tecla).
  // LG: webOS 6.0 ou mais novo (TVs 2021+) pede um pop-up de saída; webOS 5.0 ou mais antigo
  // (TVs até 2020) manda direto para a tela inicial da TV (window.close), como a LG define no guia do botão Voltar.
  function lgSemPopup() {
    var p = VLTV.platform || {};
    if (p.marca !== 'LG') { return false; }
    if (p.ano !== null && p.ano !== undefined) { return p.ano < 2021; }
    if (p.sdk !== null && p.sdk !== undefined) { return p.sdk < 6; }
    return false;   // não sabe a versão: usa o pop-up (fechar com window.close continua valendo)
  }
  function fechandoApp() { return !telaFechar.classList.contains('escondida'); }
  function pedirFecharApp() {
    if (lgSemPopup()) { fecharApp(); return; }
    if (fechandoApp()) { return; }
    focoAntesFechar = document.activeElement;
    telaFechar.classList.remove('escondida');
    btnFecharNao.focus();   // foco no "Não": o usuário não sai sem querer
  }
  function cancelarFecharApp() {
    telaFechar.classList.add('escondida');
    // Devolve o foco para onde estava (se ainda existir na tela).
    if (focoAntesFechar && focoAntesFechar.focus && document.body.contains(focoAntesFechar)) {
      focoAntesFechar.focus();
    }
    focoAntesFechar = null;
  }
  function teclaFechar(k) {
    if (k === TECLA_ESQ) { btnFecharNao.focus(); return true; }
    if (k === TECLA_DIR) { btnFecharSim.focus(); return true; }
    if (k === TECLA_CIMA || k === TECLA_BAIXO) { return true; }
    if (k === TECLA_VOLTAR_WEBOS || k === TECLA_ESC) { cancelarFecharApp(); return true; }
    return false;   // OK: o clique do botão em foco resolve (Não cancela, Sim fecha)
  }
  // Voltar nas telas sem tratamento próprio (carregando, incompatível, licença, home, login): pede para sair.

  function sair() {
    telaConfirma.classList.add('escondida');
    // Sair tira da TV a lista que estava em uso. Se sobrar outra, o app mostra a tela de listas.
    var ativa = VLTV.listas.idAtiva();
    if (ativa) { VLTV.listas.remover(ativa); }
    VLTV.licenca.definirLogin('', '');
    VLTV.licenca.informarParceiro('');
    VLTV.sessao.limpar();
    VLTV.m3u.limpar();
    nomeParceiro = '';
    adicionando = false;
    if (VLTV.listas.todas().length > 0) {
      abrirListas('Escolha uma lista para entrar.');
    } else {
      mostrarLogin();
    }
  }

  // ── Controle remoto ───────────────────────────────────────────────
  function visivel(el) { return !el.closest('.escondida'); }

  // Na tela de login: aba escolhida, campos visíveis e botão Entrar.
  function focaveis() {
    if (telaAtual === 'login') {
      var ativa = abas.filter(function (a) { return a.classList.contains('ativa'); })[0] || abas[0];
      var campos = [].slice.call(telas.login.querySelectorAll('input')).filter(visivel);
      return [ativa].concat(campos, [btnEntrar]);
    }
    return [].slice.call(telas[telaAtual].querySelectorAll('input, button:not([disabled])'));
  }

  // Os campos ficam só-leitura: ao chegar neles com as setas o teclado NÃO abre.
  // O OK libera a digitação (e aí a TV abre o teclado). Ao terminar, volta a ser só-leitura.
  function campoDeTexto(el) { return !!el && el.tagName === 'INPUT' && telas.login.contains(el); }

  function liberarDigitacao(el) {
    el.removeAttribute('readonly');
    el.blur();
    el.focus();       // foco de novo, já editável: é isso que faz a TV abrir o teclado
  }

  function travarDigitacao(el) {
    el.setAttribute('readonly', 'readonly');
  }

  // Terminou de digitar (Enter do teclado): vai para o próximo campo, ou entra se for o último.
  function terminarCampo(el) {
    var lista = focaveis().filter(campoDeTexto);
    travarDigitacao(el);
    var i = lista.indexOf(el);
    if (i === -1 || i === lista.length - 1) {
      el.focus();
      entrar();
    } else {
      lista[i + 1].focus();   // só-leitura: o teclado não abre sozinho
    }
  }

  function mostrarSenha(ver) {
    campoSenha.type = ver ? 'text' : 'password';
    $('olho-aberto').classList.toggle('escondida', ver);
    $('olho-fechado').classList.toggle('escondida', !ver);
    btnOlho.setAttribute('aria-label', ver ? 'Ocultar senha' : 'Mostrar senha');
  }

  [campoServidor, campoUsuario, campoSenha, campoM3u].forEach(function (el) {
    var timerTrava = null;
    // Voltou o foco (é o que acontece ao abrir o teclado): cancela o travamento pendente.
    el.addEventListener('focus', function () { clearTimeout(timerTrava); });
    // Se o teclado fechou sem Enter (voltar), o campo volta a ser só-leitura e mantém o foco.
    el.addEventListener('blur', function () {
      if (el.hasAttribute('readonly')) { return; }
      clearTimeout(timerTrava);
      timerTrava = setTimeout(function () {
        if (document.activeElement === el) { return; }   // o campo já está com o foco de novo: não trava
        travarDigitacao(el);
        if (telaAtual === 'login' && (!document.activeElement || document.activeElement === document.body)) { el.focus(); }
      }, 50);
    });
    // Cursor do controle (Magic Remote): o clique no campo libera a digitação e abre o teclado.
    el.addEventListener('click', function () {
      if (telaAtual === 'login' && el.hasAttribute('readonly')) { liberarDigitacao(el); }
    });
  });
  btnOlho.addEventListener('click', function () { mostrarSenha(campoSenha.type === 'password'); });

  function moverFoco(passo) {
    var lista = focaveis();
    if (lista.length === 0) { return; }
    var i = lista.indexOf(document.activeElement);
    var novo = i === -1 ? 0 : Math.max(0, Math.min(lista.length - 1, i + passo));
    lista[novo].focus();
  }

  function moverAba(passo) {
    var i = abas.indexOf(document.activeElement);
    var novo = Math.max(0, Math.min(abas.length - 1, i + passo));
    abas[novo].focus();   // ao receber o foco, a aba vira a escolhida
  }

  function fecharApp() {
    // Fecha o app (na TV). No navegador de teste não faz nada.
    try { window.close(); } catch (e) { /* ignora */ }
  }

  // Home: três cartões grandes no meio, engrenagem em cima e "Sair" embaixo.
  function navegarHome(k) {
    var tiles = [tileLive, tileFilmes, tileSeries].filter(function (t) { return !t.disabled; });
    var ativo = document.activeElement;
    var i = tiles.indexOf(ativo);

    // Rede de segurança: se nada da Home está com o foco (ex.: acabou de fechar "Quem está assistindo?"),
    // a primeira tecla devolve o foco ao último cartão em vez de ser perdida.
    if (!ativo || ativo === document.body || ativo === document.documentElement || !$('tela-home').contains(ativo)) {
      if (ultimoTile.disabled) {
        ultimoTile = [tileLive, tileFilmes, tileSeries].filter(function (t) { return !t.disabled; })[0] || btnListas;
      }
      ultimoTile.focus();
      return;
    }

    var temBanner = VLTV.banner.visivel();
    // Espaço da direita: destaque da semana OU placar de jogos (os dois se revezam no mesmo lugar).
    var cardDireita = VLTV.destaque.visivel() ? elDestaque : (VLTV.placar && VLTV.placar.visivel()) ? elPlacar : null;
    var temDestaque = !!cardDireita;
    if (i !== -1) {
      if (k === TECLA_ESQ || k === TECLA_DIR) {
        var novo = Math.max(0, Math.min(tiles.length - 1, i + (k === TECLA_ESQ ? -1 : 1)));
        ultimoTile = tiles[novo];
        ultimoTile.focus();
      } else if (k === TECLA_CIMA) {
        // O destaque da semana fica em cima do cartão da direita (Séries).
        if (temDestaque && ativo === tileSeries) { cardDireita.focus(); }
        else if (temBanner) { elBanner.focus(); }
        else if (temDestaque) { cardDireita.focus(); }
        else { btnConfig.focus(); }
      } else {
        btnListas.focus();
      }
    } else if (ativo === elBanner) {
      if (k === TECLA_ESQ) { VLTV.banner.mover(-1); }
      else if (k === TECLA_DIR) { if (temDestaque) { cardDireita.focus(); } else { VLTV.banner.mover(1); } }
      else if (k === TECLA_CIMA) { btnConfig.focus(); }
      else { ultimoTile.focus(); }
    } else if (ativo === elDestaque || ativo === elPlacar) {
      if (k === TECLA_ESQ) { if (temBanner) { elBanner.focus(); } }
      else if (k === TECLA_CIMA) { btnConfig.focus(); }
      else if (k === TECLA_BAIXO) { (tileSeries.disabled ? ultimoTile : tileSeries).focus(); }
    } else if ((ativo === btnConfig || ativo === btnPerfil) && k === TECLA_BAIXO) {
      if (temBanner) { elBanner.focus(); } else if (temDestaque) { cardDireita.focus(); } else { ultimoTile.focus(); }
    } else if ((ativo === tileSair || ativo === btnListas) && k === TECLA_CIMA) {
      ultimoTile.focus();
    } else if (ativo === btnListas && k === TECLA_DIR) {
      tileSair.focus();
    } else if (ativo === tileSair && k === TECLA_ESQ) {
      btnListas.focus();
    } else if (ativo === btnConfig && k === TECLA_ESQ && !btnPerfil.classList.contains('escondida')) {
      btnPerfil.focus();
    } else if (ativo === btnPerfil && k === TECLA_DIR) {
      btnConfig.focus();
    }
  }

  var TRATADORES = {
    carregando: function (k) {
      if (k === 13 && $('carregando-dica').textContent) { cancelarEntrada(); return true; }
      if (k === TECLA_VOLTAR_WEBOS || k === TECLA_ESC) { pedirFecharApp(); return true; }
      return false;
    },
    licenca: function (k) {
      if (k === TECLA_VOLTAR_WEBOS || k === TECLA_ESC) { pedirFecharApp(); return true; }
      var btnOutra = $('lic-listas');
      var temOutra = !btnOutra.classList.contains('escondida');
      if (temOutra && (k === TECLA_CIMA || k === TECLA_BAIXO)) {
        (document.activeElement === btnOutra ? $('lic-btn') : btnOutra).focus();
        return true;
      }
      if (k === 13) {
        if (temOutra && document.activeElement === btnOutra) { usarOutraLista(); } else { verificarLicenca(); }
        return true;
      }
      return false;
    },
    listas: function (k) { return VLTV.listasTela.tecla(k); },
    config: function (k) { return VLTV.ajustes.tecla(k); },
    live: function (k) { return VLTV.live.tecla(k); },
    catalogo: function (k) { return VLTV.catalogo.tecla(k); },
    detalhes: function (k) { return VLTV.detalhes.tecla(k); },
    player: function (k) { return VLTV.player.tecla(k); }
  };

  // "Quem está assistindo?" fechou: devolve o foco ao controle na Home (sem isso ele ficava sem foco nenhum).
  if (VLTV.perfil && VLTV.perfil.aoFecharTela) {
    VLTV.perfil.aoFecharTela(function () {
      if (telaAtual !== 'home') { return; }
      if (ultimoTile.disabled) {
        ultimoTile = [tileLive, tileFilmes, tileSeries].filter(function (t) { return !t.disabled; })[0] || btnListas;
      }
      setTimeout(function () { if (telaAtual === 'home' && !(VLTV.perfil && VLTV.perfil.aberto())) { ultimoTile.focus(); } }, 0);
    });
  }

  // Veio coisa nova do celular: se o catálogo está aberto, atualiza Favoritos e "Continuar assistindo".
  if (VLTV.nuvem) {
    VLTV.nuvem.aoMudar(function () {
      aplicarVisualInfantil();
      if (telaAtual === 'home') {
        atualizarBotaoPerfil();
        // Trocou entre perfil comum e infantil: banner e destaque refletem o perfil novo.
        VLTV.banner.carregar(false);
        VLTV.destaque.atualizar();
      }
      if (telaAtual === 'catalogo' && VLTV.catalogo && VLTV.catalogo.atualizarFavoritos) { VLTV.catalogo.atualizarFavoritos(); }
    });
  }

  document.addEventListener('keydown', function (e) {
    var k = e.keyCode;

    // "Quem está assistindo?" fica por cima de tudo e com as teclas enquanto está aberta.
    if (VLTV.perfil && VLTV.perfil.aberto()) { if (VLTV.perfil.tecla(k)) { e.preventDefault(); } return; }

    // Avisos que ficam por cima de tudo: temporizador para dormir e lembrete de programa.
    if (VLTV.sono.avisoAberto()) { VLTV.sono.tecla(k); e.preventDefault(); return; }
    if (VLTV.guia.lembreteAberto()) { VLTV.guia.teclaLembrete(k); e.preventDefault(); return; }

    // A janela da senha fica por cima de tudo e fica com as teclas enquanto está aberta.
    if (VLTV.parental.aberto()) {
      if (VLTV.parental.tecla(k)) { e.preventDefault(); }
      return;
    }

    // Pop-up "Sair do aplicativo?" fica por cima de qualquer tela de entrada.
    if (fechandoApp()) {
      if (teclaFechar(k)) { e.preventDefault(); }
      return;
    }

    // Janela "Deseja sair?" fica por cima da Home.
    if (confirmando()) {
      if (teclaConfirma(k)) { e.preventDefault(); }
      return;
    }

    // Estas telas cuidam das próprias teclas.
    var tratador = TRATADORES[telaAtual];
    if (tratador) {
      // Um erro numa tela nunca deixa a TV parada: o erro é registrado e a tecla é consumida.
      var usou = VLTV.protecao ? VLTV.protecao.seguro(function () { return tratador(k); }, true) : tratador(k);
      if (usou) { e.preventDefault(); }
      return;
    }

    if ((k === TECLA_VOLTAR_WEBOS || k === TECLA_ESC) && telaAtual === 'login' && adicionando) {
      // Estava adicionando uma lista: volta para a tela de listas.
      e.preventDefault();
      adicionando = false;
      abrirListas();
    } else if (k === TECLA_VOLTAR_WEBOS || k === TECLA_ESC) {
      e.preventDefault();
      pedirFecharApp();   // Home, login ou aparelho incompatível: pergunta antes de fechar
    } else if (telaAtual === 'home' && (k === TECLA_ESQ || k === TECLA_DIR || k === TECLA_CIMA || k === TECLA_BAIXO)) {
      e.preventDefault();
      navegarHome(k);
    } else if (telaAtual === 'login') {
      var ativoLogin = document.activeElement;
      // OK num campo: libera a digitação e abre o teclado. Enter do teclado: avança ou entra.
      if (k === 13 && campoDeTexto(ativoLogin)) {
        e.preventDefault();
        if (ativoLogin.hasAttribute('readonly')) { liberarDigitacao(ativoLogin); } else { terminarCampo(ativoLogin); }
        return;
      }
      // Olhinho: fica à direita da senha.
      if (ativoLogin === campoSenha && k === TECLA_DIR && ativoLogin.hasAttribute('readonly') && visivel(btnOlho)) {
        e.preventDefault();
        btnOlho.focus();
        return;
      }
      if (ativoLogin === btnOlho) {
        e.preventDefault();   // (isso também cancela o clique do OK, por isso o OK é tratado aqui)
        if (k === 13) { mostrarSenha(campoSenha.type === 'password'); }
        else if (k === TECLA_ESQ || k === TECLA_CIMA) { campoSenha.focus(); }
        else if (k === TECLA_BAIXO) { btnEntrar.focus(); }
        return;
      }
      var naAba = abas.indexOf(document.activeElement) !== -1;
      if (naAba && (k === TECLA_ESQ || k === TECLA_DIR)) {
        e.preventDefault();
        moverAba(k === TECLA_ESQ ? -1 : 1);
      } else if (k === TECLA_CIMA || k === TECLA_BAIXO) {
        e.preventDefault();
        moverFoco(k === TECLA_CIMA ? -1 : 1);
      }
    }
    // Enter nos campos fica no padrão da TV: abre o teclado na tela.
  });

  abas.forEach(function (aba) {
    aba.addEventListener('focus', function () { definirModo(aba.getAttribute('data-modo')); });
    aba.addEventListener('click', function () { definirModo(aba.getAttribute('data-modo')); moverFoco(1); });
  });
  btnEntrar.addEventListener('click', entrar);
  tileLive.addEventListener('click', abrirTvAoVivo);
  tileFilmes.addEventListener('click', function () { abrirCatalogo('filmes'); });
  tileSeries.addEventListener('click', function () { abrirCatalogo('series'); });
  // Layout da Home decidido uma vez só, antes de aparecer: nada pula de lugar quando o banner chega.
  var bannerAtivo = VLTV.config.BANNER_ATIVO !== false;
  telas.home.classList.toggle('com-banner', bannerAtivo);
  elBanner.classList.toggle('escondida', !bannerAtivo);

  VLTV.banner.configurar(function (tipo, raw, lista) {
    mostrarTela('detalhes');
    VLTV.detalhes.abrir(tipo, raw, lista, {
      sair: function () { mostrarTela('home'); },
      reproduzir: function (itens, indice, inicioSeg) { tocar(itens, indice, 'detalhes', inicioSeg); }
    });
  }, function () { /* o layout é fixo */ });
  elBanner.addEventListener('click', function () { VLTV.banner.abrirAtual(); });
  VLTV.destaque.configurar(function (tipo, raw, lista) {
    mostrarTela('detalhes');
    VLTV.detalhes.abrir(tipo, raw, lista, {
      sair: function () { mostrarTela('home'); },
      reproduzir: function (itens, indice, inicioSeg) { tocar(itens, indice, 'detalhes', inicioSeg); }
    });
  });
  elDestaque.addEventListener('click', function () { VLTV.destaque.abrir(); });
  // Placar de jogos: OK no card abre a TV ao vivo.
  if (VLTV.placar) { VLTV.placar.configurar(abrirTvAoVivo); }
  tileSair.addEventListener('click', pedirConfirmacaoSair);
  btnSairNao.addEventListener('click', fecharConfirmacaoSair);
  btnSairSim.addEventListener('click', sair);
  btnFecharNao.addEventListener('click', cancelarFecharApp);
  btnFecharSim.addEventListener('click', function () {
    telaFechar.classList.add('escondida');
    fecharApp();   // só aqui o app fecha (Samsung: tizen exit() via tizen-shim; LG: window.close)
  });
  btnListas.addEventListener('click', function () { abrirListas(); });
  // Avatar da Home: abre o menu suspenso com os perfis (no perfil infantil pede a senha dos pais antes).
  btnPerfil.addEventListener('click', function () {
    VLTV.perfil.abrirMenu(function () { atualizarBotaoPerfil(); if (telaAtual === 'home') { btnPerfil.focus(); } });
  });
  btnConfig.addEventListener('click', abrirConfig);
  [tileLive, tileFilmes, tileSeries].forEach(function (t) {
    t.addEventListener('focus', function () { ultimoTile = t; });
  });

  // ── Temporizador para dormir e lembretes de programa ──────────────
  // No fim do tempo, a imagem para e o aplicativo fecha (no navegador de teste fica na Home).
  VLTV.sono.aoDesligar(function () {
    if (telaAtual === 'player') { VLTV.player.tecla(TECLA_VOLTAR_WEBOS); }
    VLTV.live.parar();
    mostrarTela('home');
    fecharApp();
  });

  // Lembrete: a TV muda sozinha para o canal marcado no guia (se estiver num filme, só com OK).
  VLTV.guia.configurar({
    podeMostrar: function () {
      return ['carregando', 'incompativel', 'licenca', 'login'].indexOf(telaAtual) === -1 && !!VLTV.sessao.ler();
    },
    podeAuto: function () { return telaAtual !== 'player' && !VLTV.parental.aberto(); },
    ir: function (canal) {
      if (telaAtual === 'player') { VLTV.player.tecla(TECLA_VOLTAR_WEBOS); }
      if (telaAtual === 'live') { VLTV.live.assistirCanal(canal); return; }
      mostrarTela('live');
      VLTV.live.abrir(function () { mostrarTela('home'); }, canal);
    }
  });

  // ── Início ────────────────────────────────────────────────────────
  function iniciarApp() {
    if (!VLTV.platform.compativel) {
      $('incompativel-msg').textContent = VLTV.platform.motivo;
      mostrarTela('incompativel');
      return;
    }

    var salva = VLTV.sessao.ler();
    definirModo(salva ? salva.modo : VLTV.sessao.ultimaAba());

    if (!salva) {
      VLTV.dns.atualizar();
      if (VLTV.listas.todas().length > 0) { abrirListas('Escolha uma lista para entrar.'); } else { mostrarTela('login'); }
      return;
    }

    // Já tem login salvo: entra direto. O servidor que funcionou da última vez é testado primeiro.
    var ctx = {
      modo: salva.modo,
      user: salva.user,
      pass: salva.pass,
      codigo: salva.codigo,
      servidor: salva.dns,
      m3u: salva.m3u,
      dnsPreferido: salva.dns
    };

    $('carregando-msg').textContent = ctx.modo === 'm3u' ? 'Carregando a lista...' : 'Entrando...';
    entrarComSalva(ctx, 0);
  }

  // Ao ligar a TV a internet costuma demorar alguns segundos para voltar. Em vez de cair na tela de
  // login (com a senha vazia), o app espera e tenta de novo sozinho, até ~1 minuto, e só então desiste.
  var MAX_TENTATIVAS_INICIO = 5;
  var entradaId = 0;   // muda quando o usuário cancela a entrada automática
  function dicaCarregando(texto) {
    var d = $('carregando-dica');
    if (d) { d.textContent = texto || ''; }
  }
  function entrarComSalva(ctx, tentativa, id) {
    if (id === undefined) { entradaId++; id = entradaId; dicaCarregando(''); }
    autenticar(ctx).then(function (res) {
      if (id !== entradaId) { return; }   // cancelado pelo usuário
      if (res.estado === 'erro' && tentativa < MAX_TENTATIVAS_INICIO) {
        $('carregando-msg').textContent = ctx.modo === 'm3u'
          ? 'Não foi possível carregar a lista. Tentando de novo...'
          : 'Não foi possível conectar à lista. Tentando de novo...';
        avisoCarregando(true);   // erro: aqui o cliente precisa ler o que está acontecendo
        dicaCarregando('Aperte OK para ver as suas listas.');
        setTimeout(function () { entrarComSalva(ctx, tentativa + 1, id); }, 3000 + tentativa * 2000);
        return;
      }
      dicaCarregando('');
      if (res.estado === 'erro') {
        // Sem resposta mesmo depois das tentativas: mantém o login salvo, com a senha já preenchida
        // (é só apertar Entrar quando a internet voltar).
        preencherCampos(ctx);
        campoSenha.value = ctx.pass || '';
        definirModo(ctx.modo);
        mostrarTela('login');
        mensagemLogin(textoErro(res, ctx.modo), 'erro');
        return;
      }
      concluir(res, ctx);
    });
  }

  // OK na tela de entrada: desiste de esperar e abre as listas (ou o login).
  function cancelarEntrada() {
    entradaId++;
    dicaCarregando('');
    if (VLTV.listas.todas().length > 0) { abrirListas('Escolha uma lista para entrar.'); } else { mostrarLogin(); }
  }

  // ── Licença: antes de tudo, a TV confere com a VPS se o teste/ativação está valendo ──
  // Enquanto a tela de ativação está aberta, a TV confere sozinha (a cada 20 s) se o pagamento já foi liberado.
  var pollLicenca = null;
  function pararPollLicenca() {
    if (pollLicenca) { clearInterval(pollLicenca); pollLicenca = null; }
  }
  function liberarApp() {
    pararPollLicenca();
    bloqueioAtual = null;
    VLTV.licenca.aplicarVisual();
    iniciarApp();
    VLTV.licenca.mostrarNoLogin();
  }
  function iniciarPollLicenca() {
    pararPollLicenca();
    pollLicenca = setInterval(function () {
      if (telaAtual !== 'licenca') { pararPollLicenca(); return; }
      var pendente = bloqueioAtual && bloqueioAtual.ctx;
      VLTV.licenca.verificar(pendente ? '' : undefined).then(function (lic) {
        if (telaAtual !== 'licenca') { return; }
        if (VLTV.licenca.liberaListaComum(lic)) {
          if (pendente) { retomarListaBloqueada(); } else { liberarApp(); }
        }
      });
    }, 20000);
  }

  // Lista sem direito de uso (não é de parceiro e a TV não tem licença): mostra a tela de ativação.
  // ctx (opcional): a lista que o cliente tentou abrir. Depois de ativar, é ELA que abre, não a lista salva antes.
  function bloquearSemLicenca(lic, msg, ctx) {
    bloqueioAtual = { lic: lic, msg: msg || '', ctx: ctx || null };
    mostrarLicenca(lic, msg);
  }

  // Tenta de novo a lista que ficou bloqueada. Se a licença ainda não vale, volta para a tela de ativação.
  function retomarListaBloqueada() {
    var ctx = bloqueioAtual && bloqueioAtual.ctx;
    if (!ctx) { liberarApp(); return; }
    pararPollLicenca();
    $('carregando-msg').textContent = 'Verificando licença...';
    mostrarTela('carregando');
    autenticar(ctx).then(function (res) { concluir(res, ctx); });
  }

  function usarOutraLista() {
    if (VLTV.listas.todas().length > 0) { abrirListas('Escolha uma lista para entrar.'); } else { mostrarLogin(); }
  }

  // Sem valores na tela (regra das lojas): só o código da TV e o endereço do site, onde o cliente vê os planos e paga.
  function mostrarLicenca(lic, msgExtra) {
    var sem = lic.estado === 'erro';
    var bloqueado = lic.estado === 'blocked';
    $('lic-titulo').textContent = bloqueado ? 'Aparelho bloqueado'
      : sem ? 'Sem conexão com o servidor'
      : 'Ative o seu VLTV Play';
    $('lic-msg').textContent = bloqueado
      ? 'Este aparelho foi bloqueado. Fale com o suporte informando o código abaixo.'
      : sem ? (lic.texto || 'Conecte a TV à internet e aperte OK para tentar de novo.')
      : (msgExtra || 'Para continuar assistindo, ative a licença desta TV.');
    $('lic-codigo-box').classList.toggle('escondida', sem);
    $('lic-codigo').textContent = lic.codigo || '';

    var site = $('lic-site');
    while (site.firstChild) { site.removeChild(site.firstChild); }
    if (!sem && !bloqueado) {
      site.appendChild(document.createTextNode('No celular ou computador, acesse '));
      var link = document.createElement('span');
      link.className = 'lic-site-url';
      link.textContent = lic.pagar_url || 'vltvplay.tech/ativar';
      site.appendChild(link);
      site.appendChild(document.createTextNode(' e informe o código.'));
    }
    $('lic-preco').textContent = '';
    $('lic-btn').textContent = sem ? 'Tentar novamente' : 'Já ativei — verificar';
    $('lic-listas').classList.toggle('escondida', !bloqueioAtual || sem || bloqueado);
    mostrarTela('licenca');
    iniciarPollLicenca();
  }

  var verificando = false;
  function verificarLicenca() {
    if (verificando) { return; }
    // Veio da tela de ativação de uma lista que não é de parceiro: só abre ESSA lista, e só se a licença valer.
    if (bloqueioAtual && bloqueioAtual.ctx) { retomarListaBloqueada(); return; }
    // Abertura rápida: a TV já tem uma licença válida guardada. Abre na hora e confere com a VPS por trás;
    // se a VPS disser que bloqueou ou venceu, o app recarrega e mostra a tela certa.
    if (VLTV.licenca.estadoRapido()) {
      pararPollLicenca();
      liberarApp();
      VLTV.licenca.verificar().then(function (lic) {
        if (!lic || lic.estado === 'erro') { return; }
        var salvaRapida = VLTV.sessao.ler();
        var comParceiro = !!(salvaRapida && salvaRapida.modo === 'parceiro');
        // Bloqueada, ou vencida numa lista que não é de parceiro: recarrega para mostrar a tela certa.
        if (lic.estado === 'blocked' || (lic.estado === 'expired' && !comParceiro)) { recarregarPorLicenca(); }
      }, function () { /* sem internet: segue com o que está guardado */ });
      return;
    }
    verificando = true;
    pararPollLicenca();
    $('carregando-msg').textContent = 'Verificando licença...';
    mostrarTela('carregando');
    VLTV.licenca.verificar().then(function (lic) {
      verificando = false;
      if (lic.estado === 'trial' || lic.estado === 'active' || lic.estado === 'expired') {
        liberarApp();   // expirada: o app abre, mas só listas de parceiro entram (o portão fica em concluir)
      } else {
        mostrarLicenca(lic);
      }
    });
  }
  $('lic-btn').addEventListener('click', verificarLicenca);
  $('lic-listas').addEventListener('click', usarOutraLista);


  // ── Vigia da licença: confere com a VPS ENQUANTO o app está aberto ──
  // Bloqueio, vencimento, renovação de teste ou troca de plano (anual -> vitalício) valem na hora,
  // sem precisar reiniciar o app. Intervalo em config.js (LICENCA_VIGIA_S).
  var VIGIA_MS = (VLTV.config.LICENCA_VIGIA_S || 30) * 1000;
  var TELAS_SEM_VIGIA = ['licenca', 'login', 'carregando', 'listas', 'incompativel'];
  var vigiando = false;

  // Recarrega o app: o vídeo para de vez e a entrada normal mostra a tela certa
  // (ativação, aparelho bloqueado ou login com aviso de código de parceiro inválido).
  function recarregarPorLicenca() {
    try { window.location.reload(); } catch (e) { /* ignora */ }
  }

  function atualizarAvisoHome() {
    if (telaAtual !== 'home') { return; }
    var salva = VLTV.sessao.ler();
    var ehLista = salva && salva.modo === 'm3u';
    var avisos = VLTV.licenca.avisos(ehLista ? 0 : (VLTV.conta && VLTV.conta.exp_date));
    var elAviso = $('home-aviso');
    elAviso.textContent = avisos.join('  •  ');
    elAviso.classList.toggle('escondida', avisos.length === 0);
  }

  function vigiarLicenca() {
    if (vigiando) { return; }
    if (TELAS_SEM_VIGIA.indexOf(telaAtual) !== -1) { return; }
    var salva = VLTV.sessao.ler();
    if (!salva) { return; }
    vigiando = true;
    function fim() { vigiando = false; }

    // Lista de código de parceiro: o código precisa continuar ativo no painel.
    if (salva.modo === 'parceiro' && salva.codigo) {
      VLTV.parceiro.resolver(salva.codigo).then(function (p) {
        fim();
        if (p && (p.estado === 'codigo_invalido' || p.estado === 'suspenso')) { recarregarPorLicenca(); }
      }, fim);
      return;
    }

    // Lista comum: a licença da TV precisa continuar valendo (teste ou ativa).
    var antes = JSON.stringify(VLTV.licenca.estado());
    VLTV.licenca.verificar('').then(function (lic) {
      fim();
      if (!lic || lic.estado === 'erro') { return; }          // sem internet/VPS fora: não derruba o cliente
      if (!VLTV.licenca.liberaListaComum(lic)) { recarregarPorLicenca(); return; }
      if (JSON.stringify(VLTV.licenca.estado()) !== antes) { atualizarAvisoHome(); }   // renovou/mudou de plano
    }, fim);
  }
  setInterval(vigiarLicenca, VIGIA_MS);
  // Parado na Home: a cada 5 segundos confere o painel (destaque da semana ligado/desligado, campanha, cores).
  // Fora da Home também confere as cores (a cada 15 s; tocando canal/filme a cada 30 s, só guarda e não mexe na tela).
  // Assim, quando você volta para a Home a cor nova já está aplicada e a tela aparece de imediato.
  var ultimaCor = 0;
  setInterval(function () {
    if (telaAtual === 'home') { VLTV.licenca.aplicarVisual(); return; }
    if (TELAS_SEM_VIGIA.indexOf(telaAtual) !== -1) { return; }
    var n = new Date().getTime();
    var espera = (telaAtual === 'player' || telaAtual === 'live') ? 30000 : 15000;
    if (n - ultimaCor < espera) { return; }
    ultimaCor = n;
    VLTV.licenca.aplicarVisual(true);
  }, 5000);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) { vigiarLicenca(); }
  });

  function iniciar() {
    if (!VLTV.platform.compativel) { iniciarApp(); return; }
    verificarLicenca();
  }

  iniciar();
})();
