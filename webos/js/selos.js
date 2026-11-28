// VLTV Play - webOS | Selos nas capas de Filmes e Séries.
//  Séries:  "Nova temporada" / "Novo episódio" (já no seu servidor) e "Nova temporada em breve" / "Novo episódio em breve"
//           (ainda vai lançar, sem contar os dias). Vem do backend da VPS (/home -> badges_series), a mesma fonte do app Android.
//  Filmes:  "Recomendado para você", a partir dos filmes que o perfil já assistiu (POST /recommend do backend: as
//           categorias mais assistidas, melhor nota primeiro). Só aparece depois de 3 filmes assistidos.
// O selo nunca bloqueia a tela: os dados chegam por trás e o selo entra na capa quando chegar.
(function () {
  'use strict';

  var VALE_REC_MS = 10 * 60 * 1000;
  var MAX_REC = 15;               // só os primeiros da lista recebem o selo (senão o selo perde o valor)
  var MIN_ASSISTIDOS = 3;         // com menos filmes assistidos não há o que comparar
  var DIAS_TEMPORADA = 45;        // "nova temporada em N dias": só aparece quando falta pouco
  var DIAS_EPISODIO = 14;

  var seriesMapa = null;          // nome limpo -> { texto, tipo }
  var seriesChave = '';
  var rec = { assinatura: '', quando: 0, mapa: null, falhou: false };

  function ingles() { return !!(VLTV.idioma && VLTV.idioma.ehIngles && VLTV.idioma.ehIngles()); }
  function arr(v) { return Array.isArray(v) ? v : []; }

  function chaveNome(nome) {
    return String(VLTV.titulo.paraBusca(nome || '').query || '').toLowerCase().replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
  }

  // Dias entre hoje e a data (AAAA-MM-DD). null se a data não existe ou não dá para ler.
  function diasAte(data) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(data || ''));
    if (!m) { return null; }
    var hoje = new Date();
    var a = Date.UTC(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
    var b = Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
    return Math.round((a - b) / 86400000);
  }

  // O que o selo de uma série diz (ou null se não há o que dizer).
  function seloDaSerie(b) {
    var en = ingles();
    if (Number(b.is_nova_temporada) === 1) { return { texto: en ? 'New season' : 'Nova temporada', tipo: 'novo' }; }
    if (Number(b.is_novo_episodio) === 1) { return { texto: en ? 'New episode' : 'Novo episódio', tipo: 'novo' }; }
    // Ainda vai lançar (e falta pouco): o selo só diz "em breve", sem contar os dias.
    var dt = diasAte(b.proxima_temporada_data);
    if (dt !== null && dt >= 0 && dt <= DIAS_TEMPORADA) { return { texto: en ? 'New season coming soon' : 'Nova temporada em breve', tipo: 'breve' }; }
    var de = diasAte(b.proximo_episodio_data);
    if (de !== null && de >= 0 && de <= DIAS_EPISODIO) { return { texto: en ? 'New episode coming soon' : 'Novo episódio em breve', tipo: 'breve' }; }
    return null;
  }

  function permitido() {
    return !VLTV.m3u.ativo() && !!VLTV.config.VPS_URL && VLTV.config.SELOS_ATIVOS !== false;
  }

  // ── Séries ────────────────────────────────────────────────────────
  function carregarSeries() {
    if (!permitido()) { seriesMapa = null; return Promise.resolve(); }
    return VLTV.vpsDados.obter(false).then(function (r) {
      var home = r && r.home;
      if (!home) { return; }
      var mapa = {};
      arr(home.badges_series).forEach(function (b) {
        var selo = seloDaSerie(b);
        var k = chaveNome(b.name);
        if (selo && k) { mapa[k] = selo; }
      });
      seriesMapa = mapa;
      seriesChave = String(VLTV.sessao.dominio() || '');
    }).catch(function () { /* sem selo: a tela segue normal */ });
  }

  // ── Filmes ────────────────────────────────────────────────────────
  function carregarRecomendados() {
    if (!permitido() || !VLTV.dados.filmesAssistidos) { rec.mapa = null; return Promise.resolve(); }
    var ids = VLTV.dados.filmesAssistidos(50);
    if (ids.length < MIN_ASSISTIDOS) { rec.mapa = null; rec.assinatura = ''; return Promise.resolve(); }
    var dominio = VLTV.sessao.dominio();
    if (!dominio) { return Promise.resolve(); }
    var assinatura = dominio + '|' + (VLTV.dados.perfilAtual ? VLTV.dados.perfilAtual() : '') + '|' + ids.join(',');
    var agora = new Date().getTime();
    if (rec.assinatura === assinatura && (agora - rec.quando) < VALE_REC_MS) { return Promise.resolve(); }
    var corpo = JSON.stringify({ domain: dominio, watched: ids });
    return VLTV.http.fetchComTimeout(VLTV.config.VPS_URL + '/recommend', 5000, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: corpo
    }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (!d) { return; }
      var mapa = {};
      arr(d.recomendados).slice(0, MAX_REC).forEach(function (f) { mapa[String(f.stream_id)] = chaveNome(f.name); });
      rec = { assinatura: assinatura, quando: agora, mapa: mapa, falhou: false };
    }).catch(function () { /* sem selo de recomendado desta vez */ });
  }

  // Prepara o que o tipo precisa. Resolve quando os dados chegaram (ou falharam: não há erro para quem chamou).
  function carregar(tipo) {
    return tipo === 'series' ? carregarSeries() : carregarRecomendados();
  }

  // O selo de um item do painel: { texto, tipo: 'novo' | 'breve' | 'rec' } ou null.
  function de(tipo, item) {
    if (!item) { return null; }
    if (tipo === 'series') {
      if (!seriesMapa) { return null; }
      return seriesMapa[chaveNome(item.name)] || null;
    }
    if (!rec.mapa) { return null; }
    var k = rec.mapa[String(item.stream_id)];
    // o nome precisa bater: o id da VPS pode ser de outro painel
    if (k === undefined || k !== chaveNome(item.name)) { return null; }
    return { texto: ingles() ? 'Recommended for you' : 'Recomendado para você', tipo: 'rec' };
  }

  VLTV.selos = { carregar: carregar, de: de };
})();
