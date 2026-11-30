#!/usr/bin/env bash
# VLTV Play | Instala o serviço de miniaturas de capas na VPS. Pode rodar de novo sem problema.
# Uso:  bash instalar-capas.sh
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Rode como root."; exit 1; }
if ss -ltnp | grep ':3977 ' | grep -qv node; then echo "ERRO: a porta 3977 já está em uso."; exit 1; fi
mkdir -p /var/www/vltv-capas /var/cache/vltv-capas
cd /var/www/vltv-capas

cat > servidor.js <<'FIM_SERVIDOR'
// VLTV Play | Miniaturas de capas: baixa uma vez, reduz, guarda no disco e entrega para todas as TVs.
// GET /capa/?u=<endereço da imagem original>
'use strict';
const http = require('http');
const https = require('https');
const dns = require('dns');
const net = require('net');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');

const PORTA = Number(process.env.PORTA || 3977);
const PASTA = process.env.PASTA || '/var/cache/vltv-capas';
const LARGURA = 280;                              // um pouco acima dos 220 px da grade
const LIMITE_DISCO = 4 * 1024 * 1024 * 1024;      // 4 GB; passando disso, saem as menos usadas
const LIMITE_ORIGEM = 6 * 1024 * 1024;            // imagem original maior que isso é recusada
const PRAZO_MS = 8000;
const MAX_SIMULTANEOS = 6;
const MAX_FILA = 200;
const MAX_NOVAS_POR_IP = 600;                     // capas NOVAS por minuto por endereço
const SOMENTE_TESTE = process.env.PERMITIR_LOCAL === '1';

sharp.concurrency(1);
sharp.cache(false);
fs.mkdirSync(PASTA, { recursive: true });

// Nunca busca endereços internos (a própria VPS, rede local, metadados da hospedagem).
const bloqueados = new net.BlockList();
[['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
 ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]].forEach(([a, p]) => bloqueados.addSubnet(a, p));
const permitido = (ip) => SOMENTE_TESTE || (net.isIPv4(ip) && !bloqueados.check(ip));

function procurar(host, opcoes, cb) {
  dns.lookup(host, { family: 4, all: true }, (erro, lista) => {
    if (erro) { return cb(erro); }
    const boas = lista.filter((x) => permitido(x.address));
    if (!boas.length) { return cb(new Error('endereco bloqueado')); }
    if (opcoes && opcoes.all) { return cb(null, boas); }
    cb(null, boas[0].address, 4);
  });
}

function baixar(endereco, saltos, prazo) {
  return new Promise((ok, falha) => {
    let u;
    try { u = new URL(endereco); } catch (e) { return falha(new Error('endereco invalido')); }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') { return falha(new Error('protocolo')); }
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host) && !permitido(host)) { return falha(new Error('endereco bloqueado')); }
    const resta = prazo - Date.now();
    if (resta <= 0) { return falha(new Error('tempo')); }
    const req = (u.protocol === 'https:' ? https : http).get(u, {
      lookup: procurar, headers: { 'User-Agent': 'Mozilla/5.0 (VLTV Play)', Accept: 'image/*' }
    }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.destroy();
        if (saltos >= 3) { return falha(new Error('muitos redirecionamentos')); }
        let destino;
        try { destino = new URL(res.headers.location, u).href; } catch (e) { return falha(new Error('redirecionamento')); }
        return baixar(destino, saltos + 1, prazo).then(ok, falha);
      }
      if (res.statusCode !== 200) { res.destroy(); return falha(new Error('http ' + res.statusCode)); }
      const partes = [];
      let total = 0;
      res.on('data', (d) => {
        total += d.length;
        if (total > LIMITE_ORIGEM) { req.destroy(new Error('grande demais')); return; }
        partes.push(d);
      });
      res.on('end', () => (res.complete ? ok(Buffer.concat(partes)) : falha(new Error('incompleta'))));
      res.on('error', falha);
    });
    const relogio = setTimeout(() => req.destroy(new Error('tempo')), resta);
    req.on('close', () => clearTimeout(relogio));
    req.on('error', falha);
  });
}

async function reduzir(bruto) {
  const img = sharp(bruto, { limitInputPixels: 30e6 });
  const meta = await img.metadata();
  if (!['jpeg', 'png', 'webp', 'gif'].includes(meta.format) || meta.width < 20 || meta.height < 20) { throw new Error('nao e capa'); }
  return img.rotate().resize({ width: LARGURA, withoutEnlargement: true })
    .flatten({ background: '#101014' }).jpeg({ quality: 80, mozjpeg: true }).toBuffer();
}

let ativos = 0;
const fila = [];
const emVoo = new Map();
const falhas = new Map();                         // capa que falhou há pouco: não tenta de novo por 10 min
function comVaga(tarefa) {
  return new Promise((ok, falha) => {
    const rodar = () => {
      ativos++;
      tarefa().then(ok, falha).finally(() => { ativos--; if (fila.length) { fila.shift()(); } });
    };
    if (ativos < MAX_SIMULTANEOS) { rodar(); } else if (fila.length < MAX_FILA) { fila.push(rodar); }
    else { falha(Object.assign(new Error('ocupado'), { ocupado: true })); }
  });
}

function criar(url, arquivo) {
  if (emVoo.has(arquivo)) { return emVoo.get(arquivo); }
  const p = comVaga(async () => {
    const pronta = await reduzir(await baixar(url, 0, Date.now() + PRAZO_MS));
    await fs.promises.mkdir(path.dirname(arquivo), { recursive: true });
    await fs.promises.writeFile(arquivo + '.tmp', pronta);
    await fs.promises.rename(arquivo + '.tmp', arquivo);
    return pronta;
  }).finally(() => emVoo.delete(arquivo));
  emVoo.set(arquivo, p);
  return p;
}

let porIp = new Map();
setInterval(() => { porIp = new Map(); }, 60000).unref();
setInterval(() => { falhas.clear(); }, 10 * 60000).unref();

async function podar() {
  try {
    const todos = [];
    for (const sub of await fs.promises.readdir(PASTA)) {
      const dir = path.join(PASTA, sub);
      for (const nome of await fs.promises.readdir(dir)) {
        const f = path.join(dir, nome);
        const s = await fs.promises.stat(f);
        todos.push({ f, t: s.mtimeMs, n: s.size });
      }
    }
    let total = todos.reduce((a, x) => a + x.n, 0);
    if (total <= LIMITE_DISCO) { return; }
    todos.sort((a, b) => a.t - b.t);
    for (const x of todos) {
      if (total <= LIMITE_DISCO * 0.9) { break; }
      await fs.promises.unlink(x.f);
      total -= x.n;
    }
  } catch (e) { console.error('limpeza:', e.message); }
}
setInterval(podar, 6 * 3600000).unref();
podar();

function responder(res, imagem) {
  res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': imagem.length,
    'Cache-Control': 'public, max-age=2592000, immutable' });
  res.end(imagem);
}
function recusar(res, codigo) {
  res.writeHead(codigo, { 'Cache-Control': 'no-store' });
  res.end();
}

http.createServer(async (req, res) => {
  try {
    const pedido = new URL(req.url, 'http://local');
    if (pedido.pathname === '/capa/saude') { res.end('ok'); return; }
    const url = pedido.searchParams.get('u');
    if (req.method !== 'GET' || pedido.pathname !== '/capa/' || !url || url.length > 1500) { return recusar(res, 400); }
    const nome = crypto.createHash('sha256').update(LARGURA + '|' + url).digest('hex');
    const arquivo = path.join(PASTA, nome.slice(0, 2), nome + '.jpg');
    try {
      const guardada = await fs.promises.readFile(arquivo);
      const agora = new Date();
      fs.utimes(arquivo, agora, agora, () => {});   // marca como usada
      return responder(res, guardada);
    } catch (e) { /* ainda não existe */ }
    if (falhas.has(nome)) { return recusar(res, 404); }
    const ip = req.headers['x-real-ip'] || req.socket.remoteAddress;
    const usadas = (porIp.get(ip) || 0) + 1;
    porIp.set(ip, usadas);
    if (usadas > MAX_NOVAS_POR_IP) { return recusar(res, 429); }
    try { responder(res, await criar(url, arquivo)); }
    catch (e) {
      if (!e.ocupado) { falhas.set(nome, 1); }
      recusar(res, e.ocupado ? 503 : 404);
    }
  } catch (e) { recusar(res, 500); }
}).listen(PORTA, '127.0.0.1', () => console.log('vltv-capas na porta ' + PORTA));
FIM_SERVIDOR

cat > nginx_capas.py <<'FIM_NGINX'
import glob, os, re, shutil, subprocess, sys, time
DOMINIO = 'tv.vltvplay.tech'
BLOCO = '''
    # VLTV capas (miniaturas)
    location ^~ /capa/ {
        proxy_pass http://127.0.0.1:3977;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 15s;
        access_log off;
    }
'''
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
    if 'location ^~ /capa/' in texto:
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
    copia = '/root/' + os.path.basename(caminho) + '.antes-das-capas.' + str(int(time.time()))
    open(copia, 'w', encoding='utf-8').write(velho)
    open(caminho, 'w', encoding='utf-8').write(novo)
    print('Alterado:', caminho, '| cópia de segurança:', copia)
if subprocess.call(['nginx', '-t']) != 0:
    for caminho, (velho, _) in feitos.items():
        open(caminho, 'w', encoding='utf-8').write(velho)
    sys.exit('ERRO: o Nginx recusou a alteração. Voltei ao que era antes.')
subprocess.check_call(['systemctl', 'reload', 'nginx'])
FIM_NGINX

[ -f package.json ] || npm init -y >/dev/null
npm install sharp@0.33.5 --no-audit --no-fund
node -e "require('sharp')"
pm2 delete vltv-capas >/dev/null 2>&1 || true
pm2 start servidor.js --name vltv-capas
sleep 2
curl -fsS http://127.0.0.1:3977/capa/saude >/dev/null || { echo "ERRO: o serviço não respondeu. Veja: pm2 logs vltv-capas"; exit 1; }
pm2 save
python3 nginx_capas.py
echo
echo "Teste pelo domínio:"
curl -sS -m 10 https://tv.vltvplay.tech/capa/saude; echo
echo "Se apareceu 'ok' acima, está pronto."
