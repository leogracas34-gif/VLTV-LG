// VLTV Play - webOS | Avatares próprios do VLTV (desenhos originais, em SVG).
// São carinhas simples de fundo colorido (estilo perfis de streaming), desenhos originais, sem nenhum personagem de filme, série ou desenho: não dá problema de direitos autorais
// na LG Content Store, na Samsung Seller Office nem na Google Play.
// O perfil guarda "vltv:<id>" no campo imagem (ex.: "vltv:raposa"). O mesmo desenho existe em PNG (pasta avatares-vltv)
// para o aplicativo do celular usar com o mesmo nome, e assim TV e celular mostram o mesmo avatar.
// Código em ES5 de propósito (TVs LG antigas não entendem seta, let/const nem template string).
(function () {
  'use strict';

  var PRETO = '#1d1b2e';

  function olho(cx, cy, r, pr, dx, dy) {
    dx = dx || 0;
    dy = dy || 0;
    return '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="#fff"/>' +
      '<circle cx="' + (cx + dx) + '" cy="' + (cy + dy) + '" r="' + pr + '" fill="' + PRETO + '"/>' +
      '<circle cx="' + (cx + dx + pr * 0.35) + '" cy="' + (cy + dy - pr * 0.35) + '" r="' + (pr * 0.32) + '" fill="#fff"/>';
  }

  function ponto(cx, cy, r, cor) {
    return '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="' + cor + '"/>';
  }

  function bochecha(cx, cy) {
    return '<ellipse cx="' + cx + '" cy="' + cy + '" rx="11" ry="7" fill="#ff7a8a" opacity="0.55"/>';
  }

  function sorriso(cx, cy, larg, cor) {
    return '<path d="M' + (cx - larg) + ',' + cy + ' Q' + cx + ',' + (cy + larg * 0.9) + ' ' + (cx + larg) + ',' + cy +
      '" fill="none" stroke="' + cor + '" stroke-width="5" stroke-linecap="round"/>';
  }

  // Cada avatar: id (vai no perfil), nome (aparece na escolha), cores do fundo e o desenho (200 x 200).
  var LISTA = [
    { id: 'cinza', nome: 'Cinza', c1: '#b9c0cc', c2: '#6b7280', d: function () {
      return '<g transform="scale(0.390625)"><path d="M158 222 A34 34 0 0 0 226 222 Z" fill="#1a1a2e" transform="translate(-0 0)"/><path d="M286 222 A34 34 0 0 0 354 222 Z" fill="#1a1a2e"/><path d="M194 312 Q256 366 318 312" fill="none" stroke="#1a1a2e" stroke-width="17" stroke-linecap="round"/><ellipse cx="138" cy="290" rx="26" ry="15" fill="#fff" opacity="0.24"/><ellipse cx="374" cy="290" rx="26" ry="15" fill="#fff" opacity="0.24"/></g>';
    } },
    { id: 'raposa', nome: 'Raposa', c1: '#ffa24d', c2: '#f97316', d: function () {
      return '<g transform="scale(0.390625)"><path d="M160 232 Q192 198 224 232" fill="none" stroke="#1a1a2e" stroke-width="17" stroke-linecap="round"/><path d="M288 232 Q320 198 352 232" fill="none" stroke="#1a1a2e" stroke-width="17" stroke-linecap="round"/><clipPath id="m"><path d="M144 292 Q256 462 368 292 Z"/></clipPath><path d="M144 292 Q256 462 368 292 Z" fill="#1a1a2e" stroke="#1a1a2e" stroke-width="10" stroke-linejoin="round"/><g clip-path="url(#m)"><ellipse cx="256" cy="388" rx="56" ry="34" fill="#f87171"/></g><ellipse cx="134" cy="282" rx="26" ry="15" fill="#fff" opacity="0.3"/><ellipse cx="378" cy="282" rx="26" ry="15" fill="#fff" opacity="0.3"/></g>';
    } },
    { id: 'gato', nome: 'Gato', c1: '#b07cff', c2: '#7c3aed', d: function () {
      return '<g transform="scale(0.390625)"><ellipse cx="192" cy="222" rx="21" ry="30" fill="#1a1a2e"/><path d="M290 236 Q322 204 354 236" fill="none" stroke="#1a1a2e" stroke-width="17" stroke-linecap="round"/><path d="M156 300 Q256 392 356 300" fill="none" stroke="#1a1a2e" stroke-width="18" stroke-linecap="round"/><ellipse cx="134" cy="290" rx="26" ry="15" fill="#fff" opacity="0.25"/><ellipse cx="378" cy="290" rx="26" ry="15" fill="#fff" opacity="0.25"/></g>';
    } },
    { id: 'coruja', nome: 'Coruja', c1: '#ffe14d', c2: '#facc15', d: function () {
      return '<g transform="scale(0.390625)"><ellipse cx="192" cy="222" rx="21" ry="30" fill="#1a1a2e"/><ellipse cx="320" cy="222" rx="21" ry="30" fill="#1a1a2e"/><path d="M262 160 Q320 140 372 172" fill="none" stroke="#1a1a2e" stroke-width="15" stroke-linecap="round"/><path d="M150 296 Q250 350 372 276" fill="none" stroke="#1a1a2e" stroke-width="18" stroke-linecap="round"/></g>';
    } },
    { id: 'urso', nome: 'Urso', c1: '#d08a4e', c2: '#b8672b', d: function () {
      return '<g transform="scale(0.390625)"><path d="M162 232 Q192 266 222 232" fill="none" stroke="#1a1a2e" stroke-width="17" stroke-linecap="round"/><path d="M290 232 Q320 266 350 232" fill="none" stroke="#1a1a2e" stroke-width="17" stroke-linecap="round"/><path d="M206 316 Q256 346 306 316" fill="none" stroke="#1a1a2e" stroke-width="17" stroke-linecap="round"/><ellipse cx="134" cy="286" rx="26" ry="15" fill="#fff" opacity="0.22"/><ellipse cx="378" cy="286" rx="26" ry="15" fill="#fff" opacity="0.22"/><path d="M352 118 H392 L352 168 H392" fill="none" stroke="#1a1a2e" stroke-width="11" stroke-linecap="round" stroke-linejoin="round" opacity="0.85"/><path d="M410 84 H436 L410 118 H436" fill="none" stroke="#1a1a2e" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" opacity="0.65"/></g>';
    } },
    { id: 'robo', nome: 'Robô', c1: '#4f9dff', c2: '#2563eb', d: function () {
      return '<g transform="scale(0.390625)"><ellipse cx="192" cy="222" rx="21" ry="30" fill="#1a1a2e"/><ellipse cx="320" cy="222" rx="21" ry="30" fill="#1a1a2e"/><path d="M152 300 Q256 396 360 300" fill="none" stroke="#1a1a2e" stroke-width="18" stroke-linecap="round"/><ellipse cx="134" cy="290" rx="26" ry="15" fill="#fff" opacity="0.22"/><ellipse cx="378" cy="290" rx="26" ry="15" fill="#fff" opacity="0.22"/></g>';
    } },
    { id: 'astronauta', nome: 'Astronauta', c1: '#4fd8e8', c2: '#0891b2', d: function () {
      return '<g transform="scale(0.390625)"><ellipse cx="190" cy="216" rx="28" ry="38" fill="#1a1a2e"/><ellipse cx="322" cy="216" rx="28" ry="38" fill="#1a1a2e"/><circle cx="200" cy="202" r="9" fill="#fff"/><circle cx="332" cy="202" r="9" fill="#fff"/><ellipse cx="256" cy="330" rx="40" ry="52" fill="#1a1a2e"/><ellipse cx="134" cy="300" rx="26" ry="15" fill="#fff" opacity="0.25"/><ellipse cx="378" cy="300" rx="26" ry="15" fill="#fff" opacity="0.25"/></g>';
    } },
    { id: 'dino', nome: 'Dino', c1: '#5ee08a', c2: '#16a34a', d: function () {
      return '<g transform="scale(0.390625)"><ellipse cx="192" cy="222" rx="21" ry="30" fill="#1a1a2e"/><ellipse cx="320" cy="222" rx="21" ry="30" fill="#1a1a2e"/><clipPath id="m"><path d="M144 292 Q256 442 368 292 Z"/></clipPath><path d="M144 292 Q256 442 368 292 Z" fill="#1a1a2e" stroke="#1a1a2e" stroke-width="10" stroke-linejoin="round"/><g clip-path="url(#m)"><rect x="144" y="286" width="224" height="46" fill="#fff"/></g><ellipse cx="134" cy="282" rx="26" ry="15" fill="#fff" opacity="0.25"/><ellipse cx="378" cy="282" rx="26" ry="15" fill="#fff" opacity="0.25"/></g>';
    } },
    { id: 'polvo', nome: 'Polvo', c1: '#ff7eb6', c2: '#ec4899', d: function () {
      return '<g transform="scale(0.390625)"><path transform="translate(190 226) scale(1.15)" d="M0 22 C-52 -6 -40 -44 -16 -40 C-6 -38 0 -30 0 -24 C0 -30 6 -38 16 -40 C40 -44 52 -6 0 22 Z" fill="#be123c"/><path transform="translate(322 226) scale(1.15)" d="M0 22 C-52 -6 -40 -44 -16 -40 C-6 -38 0 -30 0 -24 C0 -30 6 -38 16 -40 C40 -44 52 -6 0 22 Z" fill="#be123c"/><path d="M152 302 Q256 398 360 302" fill="none" stroke="#1a1a2e" stroke-width="18" stroke-linecap="round"/><ellipse cx="134" cy="292" rx="26" ry="15" fill="#fff" opacity="0.3"/><ellipse cx="378" cy="292" rx="26" ry="15" fill="#fff" opacity="0.3"/></g>';
    } },
    { id: 'coelho', nome: 'Coelho', c1: '#c4a1ff', c2: '#9b6bf2', d: function () {
      return '<g transform="scale(0.390625)"><ellipse cx="192" cy="222" rx="21" ry="30" fill="#1a1a2e"/><ellipse cx="320" cy="222" rx="21" ry="30" fill="#1a1a2e"/><path d="M158 296 Q256 376 354 296" fill="none" stroke="#1a1a2e" stroke-width="18" stroke-linecap="round"/><rect x="228" y="322" width="56" height="84" rx="28" fill="#f87171"/><path d="M256 330 V372" stroke="#dc4a4a" stroke-width="6" stroke-linecap="round"/><ellipse cx="134" cy="290" rx="26" ry="15" fill="#fff" opacity="0.25"/><ellipse cx="378" cy="290" rx="26" ry="15" fill="#fff" opacity="0.25"/></g>';
    } },
    { id: 'sapo', nome: 'Sapo', c1: '#b6ee5a', c2: '#84cc16', d: function () {
      return '<g transform="scale(0.390625)"><path d="M162 232 Q192 198 222 232" fill="none" stroke="#1a1a2e" stroke-width="17" stroke-linecap="round"/><path d="M290 232 Q320 198 350 232" fill="none" stroke="#1a1a2e" stroke-width="17" stroke-linecap="round"/><path d="M166 292 Q256 362 346 292" fill="none" stroke="#1a1a2e" stroke-width="18" stroke-linecap="round"/><ellipse cx="134" cy="282" rx="26" ry="15" fill="#f87171" opacity="0.35"/><ellipse cx="378" cy="282" rx="26" ry="15" fill="#f87171" opacity="0.35"/></g>';
    } },
    { id: 'pinguim', nome: 'Pinguim', c1: '#2dd4bf', c2: '#0d9488', d: function () {
      return '<g transform="scale(0.390625)"><g fill="#1a1a2e"><rect x="118" y="186" width="124" height="86" rx="34"/><rect x="270" y="186" width="124" height="86" rx="34"/><rect x="236" y="206" width="40" height="16" rx="8"/></g><ellipse cx="156" cy="212" rx="22" ry="8" fill="#fff" opacity="0.45" transform="rotate(-20 156 212)"/><ellipse cx="308" cy="212" rx="22" ry="8" fill="#fff" opacity="0.45" transform="rotate(-20 308 212)"/><path d="M170 312 Q262 380 350 296" fill="none" stroke="#1a1a2e" stroke-width="18" stroke-linecap="round"/></g>';
    } },
    { id: 'alien', nome: 'Alien', c1: '#ff6b6b', c2: '#e11d48', d: function () {
      return '<g transform="scale(0.390625)"><path d="M156 196 L214 226 L156 256" fill="none" stroke="#1a1a2e" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"/><path d="M356 196 L298 226 L356 256" fill="none" stroke="#1a1a2e" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"/><clipPath id="m"><path d="M144 290 Q256 480 368 290 Z"/></clipPath><path d="M144 290 Q256 480 368 290 Z" fill="#1a1a2e" stroke="#1a1a2e" stroke-width="10" stroke-linejoin="round"/><g clip-path="url(#m)"><ellipse cx="256" cy="386" rx="56" ry="34" fill="#f87171"/></g><ellipse cx="134" cy="282" rx="26" ry="15" fill="#fff" opacity="0.28"/><ellipse cx="378" cy="282" rx="26" ry="15" fill="#fff" opacity="0.28"/></g>';
    } }
  ];

  function indiceDe(id) {
    for (var i = 0; i < LISTA.length; i++) { if (LISTA[i].id === id) { return i; } }
    return -1;
  }

  // SVG completo (200 x 200) do avatar de posição i.
  function svg(i) {
    var a = LISTA[i];
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200">' +
      '<defs><linearGradient id="fundo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + a.c1 + '"/><stop offset="1" stop-color="' + a.c2 + '"/></linearGradient></defs>' +
      '<rect width="200" height="200" fill="url(#fundo)"/>' + a.d() + '</svg>';
  }

  // Endereço de imagem (data URI) do avatar: serve direto em <img src>.
  function uri(i) {
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg(i));
  }

  // Avatar que um perfil mostra: o escolhido ("vltv:<id>") ou, sem escolha (ou com nome de avatar de outro app), um que sai do id do perfil.
  // Assim todo perfil sempre tem um desenho próprio, e nunca um personagem de fora.
  function indiceDoPerfil(p) {
    var m = /^vltv:(.+)$/.exec(String((p && p.imagem) || ''));
    var i = m ? indiceDe(m[1]) : -1;
    if (i >= 0) { return i; }
    var h = 0;
    var t = String((p && (p.id || p.nome)) || '');
    for (var j = 0; j < t.length; j++) { h = (h * 31 + t.charCodeAt(j)) % 9973; }
    return h % LISTA.length;
  }

  VLTV.avatares = {
    lista: LISTA,
    total: LISTA.length,
    indiceDe: indiceDe,
    indiceDoPerfil: indiceDoPerfil,
    svg: svg,
    uri: uri,
    idPadrao: LISTA[0].id
  };
})();
