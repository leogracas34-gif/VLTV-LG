#!/usr/bin/env bash
# VLTV Play | Atualiza o gateway da VPS para o /credits não depender de chave dentro do app.
# - TV nova: manda o token de licença; o gateway confere (trial ou ativa), limita os envios por TV e por IP e coloca a chave verdadeira.
# - App antigo (manda a chave): continua passando direto, como sempre.
# Faz cópia de segurança do gateway, confere a sintaxe e VOLTA ATRÁS sozinho se algo der errado. Pode rodar de novo sem problema.
# Uso:  bash atualizar-gateway.sh
set -uo pipefail
[ "$(id -u)" = 0 ] || { echo "Rode como root."; exit 1; }
DOMINIO_URL="${DOMINIO_URL:-https://tv.vltvplay.tech}"
PM2_NOME="${PM2_NOME:-vltv-gateway}"

achar() {  # $1 = nome no pm2, $2 = campo (pm_exec_path ou pm_cwd)
  pm2 jlist 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const a=s.slice(s.indexOf("["));const p=JSON.parse(a).find(x=>x.name===process.argv[1]);console.log(p?p.pm2_env[process.argv[2]]:"")}catch(e){console.log("")}})' "$1" "$2"
}
ARQ="$(achar "$PM2_NOME" pm_exec_path)"
PASTA="$(achar "$PM2_NOME" pm_cwd)"
[ -n "$ARQ" ] && [ -f "$ARQ" ] || { echo "ERRO: não achei o gateway no pm2 (nome '$PM2_NOME'). Veja o nome certo com: pm2 list"; exit 1; }
[ -n "$PASTA" ] || PASTA="$(dirname "$ARQ")"
echo "Gateway encontrado: $ARQ"

# 1) Chave do app: fica só no .env do gateway.
ENV_GW="$PASTA/.env"
if ! grep -qE '^[[:space:]]*APP_KEY[[:space:]]*=[[:space:]]*[^[:space:]]' "$ENV_GW" 2>/dev/null; then
  CHAVE="${APP_KEY:-}"
  if [ -z "$CHAVE" ]; then
    PASTA_BK="$(achar vltv-backend pm_cwd)"
    if [ -n "$PASTA_BK" ] && [ -f "$PASTA_BK/.env" ]; then
      ACHADAS="$(grep -E '^[[:space:]]*(APP_KEY|VPS_APP_KEY|X_APP_KEY)[[:space:]]*=' "$PASTA_BK/.env" | head -n 2)"
      if [ "$(printf '%s\n' "$ACHADAS" | grep -c .)" = 1 ]; then
        CHAVE="$(printf '%s' "$ACHADAS" | sed -E 's/^[^=]*=[[:space:]]*//; s/^["'"'"']//; s/["'"'"']?[[:space:]]*$//')"
        case "$CHAVE" in *,*) CHAVE="" ;; esac
        [ -n "$CHAVE" ] && echo "A chave do app foi copiada do .env do vltv-backend."
      fi
    fi
  fi
  if [ -z "$CHAVE" ]; then read -rsp "Cole a chave do app (a mesma que o backend aceita no /credits) e aperte Enter: " CHAVE; echo; fi
  CHAVE=$(printf '%s' "$CHAVE" | tr -d '[:space:]"'"'"'')
  [ "${#CHAVE}" -ge 8 ] || { echo "ERRO: chave curta demais. Nada foi alterado."; exit 1; }
  touch "$ENV_GW"; chmod 600 "$ENV_GW"
  [ -s "$ENV_GW" ] && [ -n "$(tail -c1 "$ENV_GW")" ] && echo >> "$ENV_GW"
  printf 'APP_KEY=%s\n' "$CHAVE" >> "$ENV_GW"
  echo "Chave guardada em $ENV_GW."
fi

# 2) Cópia de segurança e alteração do gateway.
COPIA="$ARQ.antes-creditos.$(date +%s)"
cp -p "$ARQ" "$COPIA" && echo "Cópia de segurança: $COPIA"
PY="$(mktemp /tmp/aplicar-creditos.XXXXXX.py)"
cat > "$PY" <<'FIM_PY'
import sys
arq = sys.argv[1]
t = open(arq, encoding='utf-8').read()
if 'conferirCreditos' in t:
    print('JA_APLICADO'); sys.exit(0)

def trocar(velho, novo):
    global t
    if t.count(velho) != 1:
        sys.exit('ERRO: não achei o trecho esperado no gateway (%d vezes): %s' % (t.count(velho), velho[:70]))
    t = t.replace(velho, novo)

# 1) CORS: a TV nova manda o cabeçalho Authorization
trocar("'Access-Control-Allow-Headers': 'content-type, x-app-key, x-admin-key, x-sync-key, range',",
       "'Access-Control-Allow-Headers': 'content-type, x-app-key, x-admin-key, x-sync-key, authorization, range',")

# 2) Chave do app (só na VPS) e endereço da conferência de licença
trocar("const BACKEND_URL = (process.env.BACKEND_URL || '').replace(/\\/+$/, '');\n",
"""const BACKEND_URL = (process.env.BACKEND_URL || '').replace(/\\/+$/, '');
// Chave do app para o backend (/credits). Fica SÓ aqui (arquivo .env da VPS): as TVs novas não levam chave nenhuma.
const APP_KEY = process.env.APP_KEY || '';
// Conferência de licença das TVs (mesma VPS do painel "App LG · Licenças").
const LICENCA_STATUS_URL = process.env.LICENCA_STATUS_URL || 'https://api.vltvplay.tech/lg/status';
""")

# 3) Função que confere a TV e limita os envios
trocar("async function tratarBackend(req, res, url) {\n",
"""// ── Créditos aprendidos: TV nova prova que é aparelho licenciado (sem chave dentro do app) ──
// App antigo (manda x-app-key) continua passando direto, como sempre. TV nova manda "Authorization: Bearer <token de licença>":
// a VPS confere o token no painel de licenças (trial ou ativa), limita os envios por TV e por IP, e só então coloca a chave verdadeira.
const CRED_MAX_TV_HORA = 120;     // envios por TV (token) em 1 hora
const CRED_MAX_IP_HORA = 600;     // envios por IP em 1 hora
const credToken = new Map();      // token -> { ate, status }  (status: true = pode; número = código a devolver)
const credContagem = new Map();   // 'tv:..' ou 'ip:..' -> { inicio, total }
setInterval(() => {
  const agora = Date.now();
  credToken.forEach((v, k) => { if (v.ate < agora) { credToken.delete(k); } });
  credContagem.forEach((v, k) => { if (agora - v.inicio > 3600000) { credContagem.delete(k); } });
}, 60000).unref();

function dentroDoLimiteCred(chave, max) {
  const agora = Date.now();
  let c = credContagem.get(chave);
  if (!c || agora - c.inicio >= 3600000) { c = { inicio: agora, total: 0 }; credContagem.set(chave, c); }
  c.total++;
  return c.total <= max;
}

// Devolve true (pode gravar) ou o código HTTP a responder.
async function conferirCreditos(req) {
  const m = String(req.headers['authorization'] || '').match(/^Bearer\\s+([A-Za-z0-9._~+\\/=-]{10,2000})$/);
  if (!m) { return 401; }
  if (!APP_KEY) { console.log('[creditos] APP_KEY não está no .env do gateway'); return 503; }
  const token = m[1];
  const marca = crypto.createHash('sha256').update(token).digest('hex').slice(0, 24);
  if (!dentroDoLimiteCred('ip:' + ipDe(req), CRED_MAX_IP_HORA)) { return 429; }
  if (!dentroDoLimiteCred('tv:' + marca, CRED_MAX_TV_HORA)) { return 429; }
  const guardado = credToken.get(token);
  if (guardado && guardado.ate > Date.now()) { return guardado.status; }
  let status = 503;
  let vale = 20000;               // falha de rede: tenta de novo em 20 s
  try {
    const r = await fetch(LICENCA_STATUS_URL, { headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(6000) });
    if (r.status === 200) {
      const j = await r.json().catch(() => ({}));
      if (j && (j.estado === 'trial' || j.estado === 'active')) { status = true; vale = 10 * 60000; }
      else { status = 403; vale = 2 * 60000; }
    } else if (r.status === 401 || r.status === 403 || r.status === 404) { status = 401; vale = 2 * 60000; }
  } catch (e) { /* painel de licenças fora: recusa por enquanto (créditos não são essenciais) */ }
  credToken.set(token, { ate: Date.now() + vale, status });
  return status;
}

async function tratarBackend(req, res, url) {
""")

# 4) Dentro do tratarBackend: conferir antes de ler o corpo e usar a chave da VPS
trocar("  if (!BACKEND_URL) { return enviar(req, res, 404, { ok: false }); }\n  let corpo = null;\n",
"""  if (!BACKEND_URL) { return enviar(req, res, 404, { ok: false }); }
  let chaveApp = String(req.headers['x-app-key'] || '');
  if (req.method === 'POST' && url.pathname === '/credits' && !chaveApp) {
    const v = await conferirCreditos(req);
    if (v !== true) { return enviar(req, res, v, { ok: false, erro: v === 429 ? 'limite' : v === 503 ? 'indisponivel' : 'licenca' }); }
    chaveApp = APP_KEY;
  }
  let corpo = null;
""")
trocar("  if (req.headers['x-app-key']) { h['x-app-key'] = req.headers['x-app-key']; }\n",
       "  if (chaveApp) { h['x-app-key'] = chaveApp; }\n")

open(arq, 'w', encoding='utf-8').write(t)
print('APLICADO')
FIM_PY
RES="$(python3 "$PY" "$ARQ")" || { echo "$RES"; rm -f "$PY"; echo "Nada foi alterado."; exit 1; }
rm -f "$PY"
echo "$RES"
if ! node --check "$ARQ"; then cp -p "$COPIA" "$ARQ"; echo "ERRO: o gateway ficou com erro de sintaxe. Voltei ao que era antes."; exit 1; fi

# 3) Reinicia e confere.
pm2 restart "$PM2_NOME" --update-env >/dev/null
sleep 4
if ! curl -fsS -m 10 "$DOMINIO_URL/saude" >/dev/null; then
  echo "ERRO: o gateway não respondeu depois da mudança. Voltando ao que era antes..."
  cp -p "$COPIA" "$ARQ"; pm2 restart "$PM2_NOME" --update-env >/dev/null; sleep 3
  curl -fsS -m 10 "$DOMINIO_URL/saude" >/dev/null && echo "Voltou ao normal (nada mudou)." || echo "ATENÇÃO: confira com: pm2 logs $PM2_NOME"
  exit 1
fi
pm2 save >/dev/null
echo
echo "Testes (os dois devem dar 401 = recusado, e é isso que queremos):"
printf ' sem licença:        '; curl -s -o /dev/null -m 10 -w '%{http_code}\n' -X POST "$DOMINIO_URL/credits" -H 'Content-Type: application/json' -d '{"domain":"x","series":1,"remaining_sec":60}'
printf ' licença inventada:  '; curl -s -o /dev/null -m 15 -w '%{http_code}\n' -X POST "$DOMINIO_URL/credits" -H 'Content-Type: application/json' -H 'Authorization: Bearer tokeninventado1234567890' -d '{"domain":"x","series":1,"remaining_sec":60}'
echo "Pronto. Gateway atualizado. Pode gerar o app novo."
