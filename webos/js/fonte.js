// VLTV Play | Fonte: letra do aplicativo inteiro.
// Escolha em Configurações > Fonte. A escolha fica guardada na TV (não some ao limpar o cache).
// As fontes ficam embutidas no app (fonts/, licença OFL) e valem pela variável --fonte (css/fontes.css).
// Este arquivo é carregado no <head>, antes da primeira tela aparecer, para a letra já nascer certa.
window.VLTV = window.VLTV || {};

(function () {
  'use strict';

  var CHAVE = 'vltv_fonte';

  // Fonte que vale para quem nunca escolheu (instalação nova). Se a escrita aqui não existir na LISTA, cai na primeira.
  var FONTE_INICIAL = 'manrope';

  // familia: o mesmo nome do @font-face em css/fontes.css
  var LISTA = [
    { codigo: 'manrope',     nome: 'Manrope',     familia: 'Manrope' },
    { codigo: 'dm-sans',     nome: 'DM Sans',     familia: 'DM Sans' },
    { codigo: 'figtree',     nome: 'Figtree',     familia: 'Figtree' },
    { codigo: 'albert-sans', nome: 'Albert Sans', familia: 'Albert Sans' },
    { codigo: 'inter',       nome: 'Inter',       familia: 'Inter' },
    { codigo: 'montserrat',    nome: 'Montserrat',    familia: 'Montserrat' },
    { codigo: 'outfit',        nome: 'Outfit',        familia: 'Outfit' },
    { codigo: 'space-grotesk', nome: 'Space Grotesk', familia: 'Space Grotesk' },
    { codigo: 'lexend',        nome: 'Lexend',        familia: 'Lexend' },
    { codigo: 'oswald',        nome: 'Oswald',        familia: 'Oswald' }
  ];

  function achar(codigo) {
    for (var i = 0; i < LISTA.length; i++) {
      if (LISTA[i].codigo === codigo) { return LISTA[i]; }
    }
    return null;
  }

  function ler() {
    try {
      var v = window.localStorage.getItem(CHAVE);
      if (achar(v)) { return v; }
    } catch (e) { /* TV sem armazenamento: fica na fonte inicial */ }
    return achar(FONTE_INICIAL) ? FONTE_INICIAL : LISTA[0].codigo;
  }

  var atual = ler();

  function aplicar(codigo) {
    try { document.documentElement.setAttribute('data-fonte', codigo); } catch (e) { /* ignora */ }
  }

  function definir(codigo) {
    if (!achar(codigo)) { return; }
    atual = codigo;
    try { window.localStorage.setItem(CHAVE, codigo); } catch (e) { /* ignora */ }
    aplicar(codigo);
  }

  // Pilha completa de uma fonte (para mostrar o exemplo de cada uma em Configurações).
  function pilha(codigo) {
    var f = achar(codigo) || LISTA[0];
    return '"' + f.familia + '", "LG Smart UI", "Helvetica Neue", Arial, sans-serif';
  }

  // Quadradinho "Aa" escrito na própria fonte, para a lista de Configurações.
  function amostra(codigo) {
    var el = document.createElement('span');
    el.setAttribute('aria-hidden', 'true');
    el.setAttribute('data-i18n-nao', '1');
    el.textContent = 'Aa';
    el.style.cssText = 'display:inline-block;flex:none;width:64px;height:44px;line-height:44px;margin-right:22px;text-align:center;' +
      'font-size:28px;font-weight:800;color:#fff;border-radius:8px;background:rgba(255,255,255,0.10);' +
      'box-shadow:0 0 0 2px rgba(255,255,255,0.25);font-family:' + pilha(codigo) + ';';
    return el;
  }

  aplicar(atual);

  VLTV.fonte = {
    codigo: function () { return atual; },
    lista: function () { return LISTA.slice(); },
    definir: definir,
    amostra: amostra,
    pilha: pilha
  };
})();
