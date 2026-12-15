#!/usr/bin/env bash
# VLTV Play | Instala na VPS o serviço que repassa os pedidos do app ao TMDB, colocando a chave lá.
# O app (LG e Samsung) passa a chamar https://tv.vltvplay.tech/tmdb/3/... e não leva mais chave nenhuma.
# Pode rodar de novo sem problema (para trocar a chave: apague /etc/vltv-tmdb.key e rode de novo).
# Uso:  bash instalar-tmdb.sh
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Rode como root."; exit 1; }
PORTA="${PORTA:-3978}"
if ss -ltnp | grep ":${PORTA} " | grep -qv node; then echo "ERRO: a porta ${PORTA} já está em uso. Rode assim: PORTA=3979 bash instalar-tmdb.sh"; exit 1; fi

# 1) Chave do TMDB: fica só neste arquivo da VPS (só o root lê).
if [ ! -s /etc/vltv-tmdb.key ]; then
  CHAVE="${TMDB_API_KEY:-}"
  if [ -z "$CHAVE" ]; then read -rsp "Cole a chave (API Key v3) do TMDB e aperte Enter: " CHAVE; echo; fi
  CHAVE=$(printf '%s' "$CHAVE" | tr -d '[:space:]"'"'"'')
  [ "${#CHAVE}" -ge 20 ] || { echo "ERRO: chave curta demais. Nada foi instalado."; exit 1; }
  CODIGO=$(curl -s -o /dev/null -m 15 -w '%{http_code}' "https://api.themoviedb.org/3/configuration?api_key=${CHAVE}" || true)
  [ "$CODIGO" = 200 ] || { echo "ERRO: o TMDB recusou essa chave (resposta $CODIGO). Confira se é a 'API Key' (a curta), não o 'Read Access Token'."; exit 1; }
  umask 077
  printf '%s' "$CHAVE" > /etc/vltv-tmdb.key
  chmod 600 /etc/vltv-tmdb.key
  echo "Chave do TMDB conferida e guardada em /etc/vltv-tmdb.key."
fi

mkdir -p /var/www/vltv-tmdb /var/cache/vltv-tmdb
cd /var/www/vltv-tmdb

cat > servidor.js <<'FIM_SERVIDOR'
// VLTV Play | Repassa pedidos do app ao TMDB colocando a chave aqui (a chave nunca vai para a TV).
// GET /tmdb/3/<caminho do TMDB>?<parametros>   ->   https://api.themoviedb.org/3/<caminho>?<parametros>&api_key=<chave>
// Guarda as respostas no disco: o mesmo pedido de outra TV sai do disco, sem ir ao TMDB.
'use strict';
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORTA = Number(process.env.PORTA || 3978);
const PASTA = process.env.PASTA || '/var/cache/vltv-tmdb';
const ARQ_CHAVE = process.env.ARQ_CHAVE || '/etc/vltv-tmdb.key';
const BASE = process.env.TMDB_BASE || 'https://api.themoviedb.org';
const CHAVE = (process.env.TMDB_API_KEY || (fs.existsSync(ARQ_CHAVE) ? fs.readFileSync(ARQ_CHAVE, 'utf8') : '')).replace(/[\s"']/g, '');
if (!CHAVE) { console.error('Sem chave do TMDB (' + ARQ_CHAVE + ').'); process.exit(1); }

const VALIDADE_MS = 24 * 3600 * 1000;          // textos, logos, idades: 24 h
const VALIDADE_CURTA_MS = 6 * 3600 * 1000;     // em alta / estreias / descobrir: 6 h
const VALIDADE_404_MS = 3600 * 1000;           // "não achei": tenta de novo em 1 h
const MAX_SIMULTANEOS = 12;                    // pedidos ao TMDB ao mesmo tempo
const MAX_FILA = 300;
const MAX_NOVOS_POR_IP = 240;                  // pedidos que precisam ir ao TMDB, por minuto, por endereço
const MAX_TOTAL_POR_IP = 1500;                 // todos os pedidos (inclusive do disco), por minuto, por endereço
const PRAZO_MS = 8000;
const LIMITE_DISCO = 1024 * 1024 * 1024;       // 1 GB; passando disso saem os mais antigos
const PERMITIDO = /^\/3\/(search\/(movie|tv|multi)|(movie|tv)\/\d{1,9}(\/(images|content_ratings|release_dates|credits|videos|external_ids|season\/\d{1,3}(\/episode\/\d{1,4})?))?|discover\/(movie|tv)|trending\/(movie|tv|all)\/(day|week)|(movie|tv)\/(popular|top_rated|upcoming|now_playing|on_the_air|airing_today)|genre\/(movie|tv)\/list|configuration)$/;

fs.mkdirSync(PASTA, { recursive: true });

let ativos = 0;
const fila = [];
const emVoo = new Map();
function comVaga(tarefa) {
  return new Promise((ok, falha) => {
    const rodar = () => { ativos++; tarefa().then(ok, falha).finally(() => { ativos--; if (fila.length) { fila.shift()(); } }); };
    if (ativos < MAX_SIMULTANEOS) { rodar(); } else if (fila.length < MAX_FILA) { fila.push(rodar); }
    else { falha(Object.assign(new Error('ocupado'), { ocupado: true })); }
  });
}

function pedirAoTmdb(caminho, consulta) {
  return new Promise((ok, falha) => {
    const u = new URL(BASE + caminho);
    u.search = consulta ? consulta + '&api_key=' + CHAVE : 'api_key=' + CHAVE;
    const cliente = u.protocol === 'http:' ? http : https;
    const req = cliente.get(u, { headers: { Accept: 'application/json', 'Accept-Encoding': 'identity', 'User-Agent': 'VLTV-Play' } }, (res) => {
      const partes = [];
      let total = 0;
      res.on('data', (d) => { total += d.length; if (total > 2 * 1024 * 1024) { req.destroy(new Error('grande demais')); } else { partes.push(d); } });
      res.on('end', () => (res.complete ? ok({ status: res.statusCode, corpo: Buffer.concat(partes) }) : falha(new Error('incompleta'))));
      res.on('error', falha);
    });
    req.setTimeout(PRAZO_MS, () => req.destroy(new Error('tempo')));
    req.on('error', falha);
  });
}

function validade(caminho) {
  return /\/(popular|top_rated|upcoming|now_playing|on_the_air|airing_today)$|^\/3\/(discover|trending)\//.test(caminho) ? VALIDADE_CURTA_MS : VALIDADE_MS;
}

function buscar(nome, arquivo, caminho, consulta) {
  if (emVoo.has(nome)) { return emVoo.get(nome); }
  const p = comVaga(async () => {
    const r = await pedirAoTmdb(caminho, consulta);
    if (r.status === 200 || r.status === 404) {
      await fs.promises.mkdir(path.dirname(arquivo), { recursive: true });
      await fs.promises.writeFile(arquivo + '.tmp', JSON.stringify({ s: r.status, c: r.corpo.toString('base64') }));
      await fs.promises.rename(arquivo + '.tmp', arquivo);
    }
    return r;
  }).finally(() => emVoo.delete(nome));
  emVoo.set(nome, p);
  return p;
}

let totalIp = new Map();
let novosIp = new Map();
setInterval(() => { totalIp = new Map(); novosIp = new Map(); }, 60000).unref();

async function podar() {
  try {
    const todos = [];
    for (const sub of await fs.promises.readdir(PASTA)) {
      const dir = path.join(PASTA, sub);
      for (const n of await fs.promises.readdir(dir)) {
        const f = path.join(dir, n);
        const s = await fs.promises.stat(f);
        todos.push({ f, t: s.mtimeMs, n: s.size });
      }
    }
    let total = todos.reduce((a, x) => a + x.n, 0);
    if (total <= LIMITE_DISCO) { return; }
    todos.sort((a, b) => a.t - b.t);
    for (const x of todos) { if (total <= LIMITE_DISCO * 0.9) { break; } await fs.promises.unlink(x.f); total -= x.n; }
  } catch (e) { console.error('limpeza:', e.message); }
}
setInterval(podar, 6 * 3600000).unref();
podar();

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
function enviar(res, status, corpo, cache) {
  res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': corpo.length,
    'Cache-Control': cache ? 'public, max-age=3600' : 'no-store' }, CORS));
  res.end(corpo);
}
function recusar(res, status) { enviar(res, status, Buffer.from('{"erro":' + status + '}'), false); }

http.createServer(async (req, res) => {
  try {
    if (req.method === 'OPTIONS') { res.writeHead(204, CORS); res.end(); return; }
    const pedido = new URL(req.url, 'http://local');
    if (pedido.pathname === '/tmdb/saude') { res.writeHead(200, CORS); res.end('ok'); return; }
    if (req.method !== 'GET' || !pedido.pathname.startsWith('/tmdb/')) { return recusar(res, 400); }
    const caminho = pedido.pathname.slice(5);                       // "/3/search/movie"
    if (!PERMITIDO.test(caminho) || req.url.length > 1500) { return recusar(res, 400); }

    // A chave que a TV mandar (qualquer uma) é ignorada. Parâmetros em ordem fixa, para o mesmo pedido cair no mesmo arquivo.
    const params = Array.from(pedido.searchParams.entries()).filter(([k]) => k !== 'api_key')
      .sort((a, b) => (a[0] + '=' + a[1]).localeCompare(b[0] + '=' + b[1]));
    const consulta = params.map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
    const nome = crypto.createHash('sha256').update(caminho + '?' + consulta).digest('hex');
    const arquivo = path.join(PASTA, nome.slice(0, 2), nome + '.json');

    const ip = req.headers['x-real-ip'] || req.socket.remoteAddress;
    const t = (totalIp.get(ip) || 0) + 1;
    totalIp.set(ip, t);
    if (t > MAX_TOTAL_POR_IP) { return recusar(res, 429); }

    try {
      const st = await fs.promises.stat(arquivo);
      const g = JSON.parse(await fs.promises.readFile(arquivo, 'utf8'));
      const limite = g.s === 404 ? VALIDADE_404_MS : validade(caminho);
      if (Date.now() - st.mtimeMs < limite) { return enviar(res, g.s, Buffer.from(g.c, 'base64'), true); }
    } catch (e) { /* ainda não existe ou venceu */ }

    const n = (novosIp.get(ip) || 0) + 1;
    novosIp.set(ip, n);
    if (n > MAX_NOVOS_POR_IP) { return recusar(res, 429); }
    try {
      const r = await buscar(nome, arquivo, caminho, consulta);
      if (r.status === 200 || r.status === 404) { return enviar(res, r.status, r.corpo, true); }
      return recusar(res, r.status === 429 ? 503 : 502);
    } catch (e) { return recusar(res, e.ocupado ? 503 : 502); }
  } catch (e) { recusar(res, 500); }
}).listen(PORTA, '127.0.0.1', () => console.log('vltv-tmdb na porta ' + PORTA));
FIM_SERVIDOR

cat > nginx_tmdb.py <<'FIM_NGINX'
import glob, os, re, subprocess, sys, time
DOMINIO = 'tv.vltvplay.tech'
PORTA = os.environ.get('PORTA', '3978')
BLOCO = '''
    # VLTV tmdb (repassa ao TMDB com a chave da VPS)
    location ^~ /tmdb/ {
        proxy_pass http://127.0.0.1:%s;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 15s;
        access_log off;
    }
''' % PORTA
def blocos(texto):
    for m in re.finditer(r'(?m)^[ \t]*server\s*\{', texto):
        nivel, i = 1, m.end()
        while i < len(texto) and nivel:
            c = texto[i]
            if c == '#':
                j = texto.find('\n', i); i = len(texto) if j < 0 else j; continue
            nivel += 1 if c == '{' else -1 if c == '}' else 0
            i += 1
        yield m.end(), i
arquivos = sys.argv[1:] or glob.glob('/etc/nginx/sites-enabled/*') + glob.glob('/etc/nginx/conf.d/*.conf')
feitos = {}
for caminho in sorted(set(os.path.realpath(a) for a in arquivos)):
    texto = open(caminho, encoding='utf-8').read()
    if 'location ^~ /tmdb/' in texto:
        print('Nginx já estava configurado em', caminho); sys.exit(0)
    pontos = []
    for ini, fim in blocos(texto):
        corpo = re.sub(r'#.*', '', texto[ini:fim])
        nomes = ' '.join(re.findall(r'\bserver_name\s+([^;]+);', corpo)).split()
        if DOMINIO in nomes and re.search(r'\blisten\s+[^;]*(443|ssl)', corpo):
            m = re.search(r'(?m)^[ \t]*server_name\s+[^;]+;', texto[ini:fim])
            pontos.append(ini + (m.end() if m else 0))
    if pontos:
        novo = texto
        for p in reversed(pontos):
            novo = novo[:p] + '\n' + BLOCO + novo[p:]
        feitos[caminho] = (texto, novo)
if not feitos:
    sys.exit('ERRO: não achei o bloco HTTPS de %s no Nginx. Nada foi alterado.' % DOMINIO)
for caminho, (velho, novo) in feitos.items():
    copia = '/root/' + os.path.basename(caminho) + '.antes-do-tmdb.' + str(int(time.time()))
    open(copia, 'w', encoding='utf-8').write(velho)
    open(caminho, 'w', encoding='utf-8').write(novo)
    print('Alterado:', caminho, '| cópia de segurança:', copia)
if subprocess.call(['nginx', '-t']) != 0:
    for caminho, (velho, _) in feitos.items():
        open(caminho, 'w', encoding='utf-8').write(velho)
    sys.exit('ERRO: o Nginx recusou a alteração. Voltei ao que era antes.')
subprocess.check_call(['systemctl', 'reload', 'nginx'])
FIM_NGINX

pm2 delete vltv-tmdb >/dev/null 2>&1 || true
PORTA="$PORTA" pm2 start servidor.js --name vltv-tmdb
sleep 2
curl -fsS "http://127.0.0.1:${PORTA}/tmdb/saude" >/dev/null || { echo "ERRO: o serviço não respondeu. Veja: pm2 logs vltv-tmdb"; exit 1; }
pm2 save
PORTA="$PORTA" python3 nginx_tmdb.py
echo
echo "Teste pelo domínio (deve aparecer 'ok' e depois um título de filme):"
curl -sS -m 10 https://tv.vltvplay.tech/tmdb/saude; echo
curl -sS -m 15 "https://tv.vltvplay.tech/tmdb/3/search/movie?query=matrix&language=pt-BR" | head -c 300; echo
echo "Se apareceu 'ok' e os dados do filme, está pronto. Pode gerar o app novo."
