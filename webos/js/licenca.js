// VLTV Play - webOS | Licença: teste grátis de 7 dias por TV e ativação anual.
// A TV se apresenta à VPS (/lg/register) e recebe o estado: trial | active | expired | blocked.
(function () {
  'use strict';

  var CH_ID = 'vltv_dev_id';
  var CH_CACHE = 'vltv_licenca';
  var CH_PARC_OK = 'vltv_lic_parc_ok';    // '1' = a VPS já confirmou o código de parceiro atual
  var CH_PARC = 'vltv_lic_parc';          // código de parceiro da lista em uso ('' = lista que não é de parceiro)
  var CH_LOGIN = 'vltv_lic_login';        // login (só o usuário, nunca a senha) da lista em uso, para o painel
  var CH_MAC = 'vltv_lic_mac';            // MAC lido da TV (quando a identidade não é baseada nele)
  var CH_MODO = 'vltv_lic_modo';          // usuario | xtream | parceiro | m3u
  var TOLERANCIA_OFFLINE_S = 3 * 86400;   // sem internet: vale o último estado por até 3 dias

  var estadoAtual = null;
  // Lista de código de parceiro em uso: o app fica "Ativo" sem teste, sem vencimento e sem vitalício.
  var ehParceiro = false;
  function definirParceiro(v) { ehParceiro = !!v; }


  // Login em uso (só o usuário) e tipo de lista: vão junto com cada consulta à VPS, para o painel mostrar na TV.
  // M3U não informa usuário. A senha nunca sai da TV.
  function definirLogin(login, modo) {
    gravar(CH_LOGIN, String(login || ''));
    gravar(CH_MODO, String(modo || ''));
  }
  function consulta(parc) {
    var q = '?parceiro=' + encodeURIComponent(parc);
    var l = ler(CH_LOGIN), m = ler(CH_MODO);
    if (l) { q += '&login=' + encodeURIComponent(l); }
    if (m) { q += '&modo=' + encodeURIComponent(m); }
    return q;
  }

  // Avisa a VPS (painel) se a lista em uso é de parceiro: o painel mostra "Ativo parceiro" em vez de teste/vencido.
  // codigo = código do parceiro, ou '' quando a lista em uso não é de parceiro.
  // O aviso só conta como entregue quando a VPS responde 200. Se falhar (sem internet, token vencido, VPS reiniciando),
  // continua pendente e é reenviado: na próxima consulta de licença (que sempre leva o código) e em novas tentativas.
  function informarParceiro(codigo) {
    var c = String(codigo || '').toUpperCase();
    gravar(CH_PARC, c);
    gravar(CH_PARC_OK, '0');
    enviarParceiro(c, 0);
  }
  function enviarParceiro(c, tentativa) {
    if (ler(CH_PARC) !== c) { return; }          // a lista mudou nesse meio tempo: vale o aviso mais novo
    function depois() {
      if (tentativa < 5) { setTimeout(function () { enviarParceiro(c, tentativa + 1); }, 4000 * (tentativa + 1)); }
    }
    var cc = cache();
    if (!cc || !cc.token) {
      // Sem token ainda: a consulta de licença se apresenta à VPS já com o código.
      verificar().then(function (r) { if (!(r && r.estado !== 'erro')) { depois(); } }, depois);
      return;
    }
    chamar('GET', '/lg/status' + consulta(c), null, cc.token).then(function (r) {
      if (r.status === 200 && r.json && r.json.estado) {
        if (ler(CH_PARC) === c) { gravar(CH_PARC_OK, '1'); }
        // A VPS devolve o estado novo (já sabendo se a lista é de parceiro ou não): atualiza o que a TV mostra.
        if (!r.json.token) { r.json.token = cc.token; }
        guardar(r.json, cc.id);
        return;
      }
      if (r.status === 401 || r.status === 404) {          // token vencido: se apresenta de novo (leva o código junto)
        verificar().then(function (x) { if (!(x && x.estado !== 'erro')) { depois(); } }, depois);
        return;
      }
      depois();
    }, depois);
  }
  // Aviso pendente (não confirmado pela VPS): chamada na abertura e a cada consulta periódica.
  function reenviarParceiroPendente() {
    if (ler(CH_PARC) !== null && ler(CH_PARC_OK) === '0') { enviarParceiro(ler(CH_PARC) || '', 0); }
  }
  // Lista que não é de parceiro: precisa de licença da TV valendo (teste de 7 dias contado desde a 1ª abertura, ou ativa).
  function liberaListaComum(lic) {
    return !!lic && (lic.estado === 'active' || lic.estado === 'trial');
  }
  // Estado guardado que ainda vale (teste ou ativa, não vencido, visto há menos de 3 dias): deixa o app abrir na hora,
  // enquanto a VPS é conferida por trás. Sem isso (ou com outro estado), a abertura espera a VPS como sempre.
  function estadoRapido() {
    var c = cache(), id = ler(CH_ID);
    if (!c || !c.e || !id || c.id !== id) { return null; }
    var e = c.e;
    if (e.estado !== 'trial' && e.estado !== 'active') { return null; }
    if (e.expira_em && e.expira_em < agoraS()) { return null; }
    if (agoraS() - c.em > TOLERANCIA_OFFLINE_S) { return null; }
    estadoAtual = e;
    return e;
  }
  function ehAtivo() { return ehParceiro || !!(estadoAtual && estadoAtual.estado === 'active'); }

  function ler(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function gravar(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignora */ } }
  function agoraS() { return Math.floor(new Date().getTime() / 1000); }

  function lerMac(pronto) {
    var terminou = false;
    function fim(v) { if (terminou) { return; } terminou = true; pronto(v || ''); }
    setTimeout(function () { fim(''); }, 2500);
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

  function aleatorio(n) {
    var a = '0123456789ABCDEF', s = '';
    try {
      var b = new Uint8Array(n);
      (window.crypto || window.msCrypto).getRandomValues(b);
      for (var i = 0; i < n; i++) { s += a[b[i] % 16]; }
      return s;
    } catch (e) { /* segue */ }
    for (var j = 0; j < n; j++) { s += a[Math.floor(Math.random() * 16)]; }
    return s;
  }

  // Identidade da TV: fica guardada; se a TV informa o MAC, ele é a base (sobrevive a reinstalar o app).
  function identidade(pronto) {
    // TV já conhecida: não espera a TV informar o MAC de novo (isso podia levar até 2,5 s a cada abertura do app).
    var jaId = ler(CH_ID);
    if (jaId) { pronto({ id: jaId, mac: jaId.indexOf('mac-') === 0 ? jaId.slice(4) : (ler(CH_MAC) || '') }); return; }
    lerMac(function (mac) {
      var limpo = mac.replace(/[^0-9A-F]/g, '');
      var id = ler(CH_ID);
      if (!id) {
        id = limpo.length === 12 ? 'mac-' + limpo : 'uid-' + aleatorio(24);
        gravar(CH_ID, id);
      }
      if (limpo.length === 12) { gravar(CH_MAC, limpo); }
      pronto({ id: id, mac: limpo.length === 12 ? limpo : '' });
    });
  }

  function cache() {
    try { return JSON.parse(ler(CH_CACHE) || 'null'); } catch (e) { return null; }
  }

  function chamar(metodo, caminho, corpo, token) {
    var cfg = VLTV.config;
    var url = cfg.LICENCA_URL + caminho;
    var opcoes = { method: metodo, headers: {} };
    if (corpo) { opcoes.headers['Content-Type'] = 'application/json'; opcoes.body = JSON.stringify(corpo); }
    if (token) { opcoes.headers['Authorization'] = 'Bearer ' + token; }
    var temporizador;
    var limite = new Promise(function (_, rej) { temporizador = setTimeout(function () { rej(new Error('tempo')); }, 9000); });
    return Promise.race([fetch(url, opcoes), limite]).then(function (r) {
      clearTimeout(temporizador);
      return r.json().then(function (j) { return { status: r.status, json: j }; }, function () { return { status: r.status, json: {} }; });
    });
  }

  function guardar(j, id) {
    estadoAtual = { estado: j.estado, vitalicio: !!j.vitalicio || (j.expira_em - agoraS() > 10 * 365 * 86400), codigo: j.codigo, dias: j.dias, expira_em: j.expira_em, pagar_url: j.pagar_url, liberado: !!j.liberado };
    gravar(CH_CACHE, JSON.stringify({ e: estadoAtual, token: j.token, id: id, em: agoraS() }));
  }

  // Resolve { estado: 'trial'|'active'|'expired'|'blocked'|'erro', codigo, dias, pagar_url }
  // parceiroForcado (opcional): código a informar nesta consulta. '' = "a lista que vai entrar NÃO é de parceiro".
  // Sem ele, usa o código da lista que estava em uso (o que pode estar velho ao trocar de lista).
  function verificar(parceiroForcado) {
    return new Promise(function (resolve) {
      identidade(function (ident) {
        var c = cache();
        var parc = parceiroForcado !== undefined ? String(parceiroForcado || '').toUpperCase() : (ler(CH_PARC) || '');
        function confirmou() { if (parc === (ler(CH_PARC) || '')) { gravar(CH_PARC_OK, '1'); } }

        function offline() {
          // Sem resposta do servidor: confia no último estado por pouco tempo, para não travar quem está sem internet.
          if (c && c.e && c.id === ident.id) {
            var idade = agoraS() - c.em;
            var venceu = c.e.expira_em && c.e.expira_em < agoraS();
            if (idade < TOLERANCIA_OFFLINE_S && !venceu && (c.e.estado === 'trial' || c.e.estado === 'active')) {
              estadoAtual = c.e;
              resolve(c.e);
              return;
            }
          }
          resolve({ estado: 'erro' });
        }

        function registrar() {
          chamar('POST', '/lg/register', { device_id: ident.id, mac: ident.mac, model: (VLTV.platform && VLTV.platform.modelo) || '', brand: (VLTV.platform && VLTV.platform.marca) || '', version: VLTV.config.VERSAO, parceiro: parc, login: ler(CH_LOGIN) || '', modo: ler(CH_MODO) || '' })
            .then(function (r) {
              if (r.status === 200 && r.json && r.json.estado) { guardar(r.json, ident.id); confirmou(); resolve(estadoAtual); return; }
              if (r.status >= 500 || r.status === 0) { offline(); return; }
              resolve({ estado: 'erro', texto: r.json && r.json.error });
            })
            .catch(offline);
        }

        if (c && c.token && c.id === ident.id) {
          chamar('GET', '/lg/status' + consulta(parc), null, c.token).then(function (r) {
            if (r.status === 200 && r.json && r.json.estado) { guardar(r.json, ident.id); confirmou(); resolve(estadoAtual); }
            else if (r.status === 401 || r.status === 404) { registrar(); }   // token vencido: se apresenta de novo
            else { offline(); }
          }).catch(offline);
        } else {
          registrar();
        }
      });
    });
  }

  // ── Visual remoto (cores, logo, campanha) ──
  var ultimoVisual = 0;
  // soCores = true: consulta feita fora da Home (menus, filmes, canais...): só pega cores/logo, sem mexer em destaque e campanha.
  function aplicarVisual(soCores) {
    // No máximo uma consulta a cada 3 s (a Home chama sempre que você volta para ela); no intervalo, só reconfere o destaque.
    var agora = new Date().getTime();
    if (agora - ultimoVisual < 3000) { if (!soCores && VLTV.destaque) { VLTV.destaque.atualizar(); } return; }
    ultimoVisual = agora;
    // "?_=" evita pegar uma resposta velha guardada pela TV (o servidor deixa guardar por 5 minutos):
    // sem isso, um destaque desligado no painel continuava ligado.
    chamar('GET', '/lg/config?_=' + agora).then(function (r) {
      if (r.status !== 200) { return; }
      var v = r.json || {};
      var raiz = document.documentElement;
      function cor(x) { return /^#[0-9A-Fa-f]{3,8}$/.test(x || ''); }
      // cores, logo e datas (agendamento): tudo tratado em js/marca.js
      if (VLTV.marca) { VLTV.marca.receber(v); }
      VLTV.visual = v;
      if (soCores === true) { return; }
      if (VLTV.destaque) { VLTV.destaque.atualizar(); }   // destaque da semana ligado/desligado pelo painel
      var faixa = document.getElementById('faixa-campanha');
      if (faixa) {
        var vale = VLTV.marca ? VLTV.marca.campanhaVale(v) : !!v.aviso_texto;   // período: aviso_inicio até aviso_ate
        faixa.textContent = vale ? ((v.aviso_titulo ? v.aviso_titulo + ' — ' : '') + v.aviso_texto) : '';
        // a cor da campanha vira só o detalhe lateral da faixa (o fundo fica discreto, escuro)
        faixa.style.setProperty('--aviso-cor', cor(v.aviso_cor) ? v.aviso_cor : '');
        faixa.classList.toggle('escondida', !vale);
      }
    }).catch(function () { /* sem visual remoto: fica o padrão */ });
  }

  function dataBr(s) {
    var d = new Date(s * 1000);
    return ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2) + '/' + d.getFullYear();
  }

  // Ex.: "Teste grátis: 5 dias (até 12/10/2026)" ou "Ativa até 07/10/2027"
  function textoCurto() {
    var e = estadoAtual;
    if (ehParceiro) { return 'Ativo'; }
    if (!e) { return ''; }
    if (e.liberado) { return 'Ativo'; }   // login cadastrado no painel (aba Usuário): igual ao código de parceiro
    if (e.estado === 'active') { return e.vitalicio ? 'Vitalícia (sem vencimento)' : 'Ativa até ' + dataBr(e.expira_em); }
    return 'Teste grátis: ' + e.dias + (e.dias === 1 ? ' dia' : ' dias') + ' (até ' + dataBr(e.expira_em) + ')';
  }

  // Linha pequena na tela de login: o código da TV e a situação da licença.
  function mostrarNoLogin() {
    var el = document.getElementById('login-licenca');
    if (!el || !estadoAtual) { return; }
    while (el.firstChild) { el.removeChild(el.firstChild); }
    var rotulo = document.createElement('span');
    rotulo.className = 'll-rotulo';
    rotulo.textContent = 'Código da TV';
    var cod = document.createElement('span');
    cod.className = 'll-codigo';
    cod.textContent = estadoAtual.codigo;
    el.appendChild(rotulo);
    el.appendChild(cod);
  }

  // Avisos do app da TV: licença do aplicativo e plano de canais, filmes e séries (dias restantes <= limite).
  function diasAte(seg) {
    return Math.ceil((seg * 1000 - new Date().getTime()) / 86400000);
  }
  function avisos(expPlano) {
    var lista = [];
    var limite = VLTV.config.AVISO_VENCIMENTO_DIAS;
    var e = estadoAtual;
    if (e && !ehParceiro && !e.liberado && !e.vitalicio && e.expira_em) {
      var d = diasAte(e.expira_em);
      if (d <= limite && d >= 0) {
        var quando = d === 0 ? 'hoje' : d === 1 ? 'amanhã' : 'em ' + d + ' dias';
        lista.push(e.estado === 'trial' ? 'Seu teste grátis do aplicativo termina ' + quando : 'A licença do aplicativo vence ' + quando);
      }
    }
    var n = parseInt(expPlano, 10);
    if (!isNaN(n) && n > 0) {
      var p = diasAte(n);
      if (p < 0) { lista.push('O plano de canais, filmes e séries venceu. Fale com o seu provedor.'); }
      else if (p <= limite) {
        lista.push('O plano de canais, filmes e séries vence ' + (p === 0 ? 'hoje' : p === 1 ? 'amanhã' : 'em ' + p + ' dias'));
      }
    }
    return lista;
  }

  VLTV.licenca = {
    definirParceiro: definirParceiro,
    definirLogin: definirLogin,
    liberaListaComum: liberaListaComum,
    informarParceiro: informarParceiro,
    reenviarParceiroPendente: reenviarParceiroPendente,
    ehAtivo: ehAtivo,
    ehParceiro: function () { return ehParceiro; },
    // Token de licença desta TV (o mesmo que a VPS entregou no registro). Serve para provar à VPS que o aparelho é licenciado.
    token: function () { var c = cache(); return (c && typeof c.token === 'string') ? c.token : ''; },
    loginAtual: function () { return { login: ler(CH_LOGIN) || '', modo: ler(CH_MODO) || '' }; },
    parceiroAtual: function () { return ler(CH_PARC) || ''; },
    avisos: avisos,
    textoCurto: textoCurto,
    mostrarNoLogin: mostrarNoLogin,
    verificar: verificar,
    estado: function () { return estadoAtual; },
    aplicarVisual: aplicarVisual,
    estadoRapido: estadoRapido
  };
})();
