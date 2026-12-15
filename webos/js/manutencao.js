// Aviso geral / manutenção ligado pelo painel (manut_ativo, manut_titulo, manut_texto em /lg/config).
(function () {
  var caixa = null, titulo, texto, fechado = '';

  function criar() {
    caixa = document.createElement('div');
    caixa.setAttribute('style', 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:2147483000;display:none;' +
      'background:#070a15;color:#fff;text-align:center;padding:30vh 10vw 0');
    titulo = document.createElement('h1');
    texto = document.createElement('p');
    var dica = document.createElement('p');
    titulo.setAttribute('style', 'font-size:56px;margin:0 0 24px');
    texto.setAttribute('style', 'font-size:32px;margin:0 0 48px;opacity:.85');
    dica.setAttribute('style', 'font-size:22px;opacity:.55');
    dica.textContent = 'Aperte OK para fechar';
    caixa.appendChild(titulo); caixa.appendChild(texto); caixa.appendChild(dica);
    caixa.onclick = fechar;
    document.body.appendChild(caixa);
  }
  function aberto() { return caixa && caixa.style.display !== 'none'; }
  function fechar() { fechado = titulo.textContent + '|' + texto.textContent; caixa.style.display = 'none'; }

  function aplicar(v) {
    if (v.manut_ativo !== '1') { fechado = ''; if (caixa) { caixa.style.display = 'none'; } return; }
    if (!caixa) { criar(); }
    titulo.textContent = v.manut_titulo || 'Estamos em manutenção';
    texto.textContent = v.manut_texto || 'Volte em instantes.';
    if (fechado !== titulo.textContent + '|' + texto.textContent) { caixa.style.display = 'block'; }
  }

  function consultar() {
    var x = new XMLHttpRequest();
    x.open('GET', VLTV.config.LICENCA_URL + '/lg/config?_=' + new Date().getTime());
    x.timeout = 10000;
    x.onload = function () {
      if (x.status !== 200) { return; }
      try { aplicar(JSON.parse(x.responseText)); } catch (e) { /* resposta inválida: mantém como está */ }
    };
    x.send();
  }

  // Com o aviso na tela, o controle não mexe no que está por trás.
  window.addEventListener('keydown', function (e) {
    if (!aberto()) { return; }
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.keyCode === 13 || e.keyCode === 461 || e.keyCode === 10009) { fechar(); }
  }, true);

  consultar();
  setInterval(consultar, 60000);
})();
