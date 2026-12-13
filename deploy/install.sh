#!/usr/bin/env bash
#
# Instalador do portal HOTNET Web (cliente) num servidor Debian limpo (ou já
# com outros sites rodando): clona o projeto, builda, instala/configura
# Apache OU Nginx com reverse proxy para o backend Controllr/BRbyte e emite um
# certificado Let's Encrypt com renovação automática.
#
# Uso:
#   sudo bash install.sh
#
# Usa os vhosts de exemplo desta pasta como template; só o domínio do portal é perguntado.
# Rodar de novo atualiza o portal (git pull, build, republica) sem derrubar o site.

set -euo pipefail

# --------------------------------------------------------------------------
# Configuração fixa
# --------------------------------------------------------------------------
REPO_URL="https://github.com/jmanoelslva/HOTNET_CLIENTE_PWA_APP.git"
BACKEND_DOMAIN="controllr.hotnet.net.br"
INSTALL_DIR="/opt/hotnet-web"
ACME_WEBROOT="/var/www/certbot-acme"
# Node 24 LTS: o jsdom (devDependency) exige 22.22.2+ e o npm ci avisaria EBADENGINE.
NODE_MAJOR="24"

# --------------------------------------------------------------------------
# Saída formatada
# --------------------------------------------------------------------------
if [ -t 1 ]; then
  C_INFO='\033[36m'; C_OK='\033[32m'; C_WARN='\033[33m'; C_ERR='\033[31m'; C_RESET='\033[0m'
else
  C_INFO=''; C_OK=''; C_WARN=''; C_ERR=''; C_RESET=''
fi
info()  { printf '%b[info]%b %s\n'  "$C_INFO" "$C_RESET" "$1"; }
ok()    { printf '%b[ok]%b %s\n'    "$C_OK"   "$C_RESET" "$1"; }
warn()  { printf '%b[atencao]%b %s\n' "$C_WARN" "$C_RESET" "$1"; }
err()   { printf '%b[erro]%b %s\n'  "$C_ERR"  "$C_RESET" "$1" >&2; exit 1; }
trap 'err "Instalação interrompida (linha $LINENO). Nada foi desfeito — corrija o problema acima e rode o script de novo, ele retoma de onde parou."' ERR

# --------------------------------------------------------------------------
# 1. Intro
# --------------------------------------------------------------------------
cat <<'BANNER'
==========================================================================
 Instalador do HOTNET Web (portal do cliente)
==========================================================================
 Este script vai, nesta ordem:
   1. Instalar dependências (Node.js, git, rsync, Apache ou Nginx, certbot)
   2. Clonar/atualizar o projeto e gerar o build de produção
   3. Publicar o build e configurar o servidor web com reverse proxy para o
      backend Controllr/BRbyte (controllr.hotnet.net.br)
   4. Emitir um certificado Let's Encrypt para o domínio informado e ativar
      a renovação automática

 Não mexe em sites/vhosts já existentes no servidor — só adiciona os
 arquivos referentes ao domínio que você vai informar agora.
==========================================================================
BANNER

# --------------------------------------------------------------------------
# 2. Pré-requisitos básicos
# --------------------------------------------------------------------------
if [ "$(id -u)" -ne 0 ]; then
  err "Rode este script como root (ex: sudo bash install.sh)."
fi

if ! command -v apt-get >/dev/null 2>&1; then
  err "Este instalador é só para Debian/Ubuntu (precisa de apt-get)."
fi

# --------------------------------------------------------------------------
# 3. Perguntas
# --------------------------------------------------------------------------
DOMAIN_REGEX='^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$'

# Padrão: cliente.<domínio da empresa>, tirado do backend (controllr.X → cliente.X).
DOMINIO_PADRAO="cliente.${BACKEND_DOMAIN#controllr.}"

DOMINIO=""
while [ -z "$DOMINIO" ]; do
  read -rp "Domínio do portal [$DOMINIO_PADRAO]: " resposta
  resposta="${resposta:-$DOMINIO_PADRAO}"
  if [[ "$resposta" =~ $DOMAIN_REGEX ]]; then
    DOMINIO="${resposta,,}"
  else
    warn "Domínio inválido, tente de novo (sem http://, sem barra no fim)."
  fi
done

# Servidor web: detecta o que está rodando agora e sugere esse. Apache e Nginx
# não podem escutar a porta 80 ao mesmo tempo, então escolher o outro só é
# aceito se nenhum dos dois estiver ativo.
apache_rodando()   { command -v apache2ctl >/dev/null 2>&1 && systemctl is-active --quiet apache2; }
nginx_rodando()    { command -v nginx      >/dev/null 2>&1 && systemctl is-active --quiet nginx; }
apache_instalado() { dpkg -s apache2 >/dev/null 2>&1; }
nginx_instalado()  { dpkg -s nginx   >/dev/null 2>&1; }

WEB_ATIVO=""
if apache_rodando && nginx_rodando; then
  warn "Apache e Nginx estão os dois ativos neste servidor (um deles não deve estar na porta 80)."
elif apache_rodando; then
  WEB_ATIVO="apache"
  ok "Detectado: Apache em execução."
elif nginx_rodando; then
  WEB_ATIVO="nginx"
  ok "Detectado: Nginx em execução."
fi

WEB_PADRAO="$WEB_ATIVO"
if [ -z "$WEB_PADRAO" ]; then
  if apache_instalado && ! nginx_instalado; then
    WEB_PADRAO="apache"
  elif nginx_instalado && ! apache_instalado; then
    WEB_PADRAO="nginx"
  fi
  info "Nenhum servidor web em execução agora${WEB_PADRAO:+ (instalado: $WEB_PADRAO)}."
fi

WEBSERVER=""
while [ -z "$WEBSERVER" ]; do
  if [ -n "$WEB_PADRAO" ]; then
    read -rp "Usar Apache ou Nginx? [apache/nginx] (Enter = $WEB_PADRAO) " resposta
    resposta="${resposta:-$WEB_PADRAO}"
  else
    read -rp "Usar Apache ou Nginx? [apache/nginx] " resposta
  fi
  case "${resposta,,}" in
    apache|a) escolha="apache" ;;
    nginx|n)  escolha="nginx" ;;
    *) warn "Digite 'apache' ou 'nginx'."; continue ;;
  esac
  if [ "$escolha" = "nginx" ] && apache_rodando; then
    warn "O Apache está em execução e ocupa a porta 80. Escolha Apache, ou pare o Apache antes de usar o Nginx."
  elif [ "$escolha" = "apache" ] && nginx_rodando; then
    warn "O Nginx está em execução e ocupa a porta 80. Escolha Nginx, ou pare o Nginx antes de usar o Apache."
  else
    WEBSERVER="$escolha"
  fi
done

read -rp "E-mail para avisos do Let's Encrypt (opcional, Enter para pular): " EMAIL

if getent hosts "$DOMINIO" >/dev/null 2>&1; then
  ok "$DOMINIO resolve no DNS."
else
  warn "$DOMINIO não resolveu no DNS deste servidor agora. Se o registro"
  warn "ainda não propagou, a emissão do certificado abaixo vai falhar."
  read -rp "Continuar mesmo assim? [s/N] " resposta
  [[ "${resposta,,}" == "s" ]] || err "Cancelado — ajuste o DNS e rode de novo."
fi

WWW_ROOT="/var/www/$DOMINIO"
PUBLISH_DIR="$WWW_ROOT/dist"
TEMPLATE_DIR="$INSTALL_DIR/deploy"

echo
info "Domínio:        $DOMINIO"
info "Backend:        $BACKEND_DOMAIN (fixo)"
info "Servidor web:   $WEBSERVER${WEB_ATIVO:+ (em execução: $WEB_ATIVO)}"
info "Build publicado em: $PUBLISH_DIR"
echo

# --------------------------------------------------------------------------
# 4. Dependências base
# --------------------------------------------------------------------------
info "Atualizando lista de pacotes..."
# Falha transitória de um repositório não deve impedir a atualização do portal.
apt-get update -y || warn "apt-get update falhou; seguindo com a lista de pacotes atual."

info "Instalando dependências base (curl, git, rsync, certbot)..."
apt-get install -y curl git rsync ca-certificates gnupg certbot

# --------------------------------------------------------------------------
# 5. Clonar/atualizar o projeto
# --------------------------------------------------------------------------
if [ -d "$INSTALL_DIR/.git" ]; then
  info "Projeto já clonado em $INSTALL_DIR, atualizando..."
  # Pasta só de deploy: descarta alterações locais (ex.: package-lock.json reescrito) para o pull não falhar.
  if [ -n "$(git -C "$INSTALL_DIR" status --porcelain)" ]; then
    warn "Descartando alterações locais em $INSTALL_DIR (artefato de deploy, não deveria ter edição manual)..."
    git -C "$INSTALL_DIR" checkout -- .
  fi
  git -C "$INSTALL_DIR" pull --ff-only
else
  info "Clonando $REPO_URL em $INSTALL_DIR..."
  git clone "$REPO_URL" "$INSTALL_DIR"
fi

# --------------------------------------------------------------------------
# 6. Node.js (só para o build; nada de Node roda em produção)
# --------------------------------------------------------------------------
instalar_node() {
  if command -v node >/dev/null 2>&1; then
    local major
    major="$(node -v | sed -E 's/^v([0-9]+).*/\1/')"
    # Mínimo do jsdom; versão mais antiga é trocada pela NODE_MAJOR.
    if [ "$major" -ge 22 ] 2>/dev/null; then
      ok "Node.js $(node -v) já instalado."
      return
    fi
  fi
  info "Instalando Node.js ${NODE_MAJOR}.x (NodeSource)..."
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
  apt-get install -y nodejs
}
instalar_node

# --------------------------------------------------------------------------
# 7. Build
# --------------------------------------------------------------------------
info "Instalando dependências do projeto e gerando build de produção..."
# npm ci: instala o lockfile como está, sem reescrevê-lo.
( cd "$INSTALL_DIR" && npm ci && npm run build )
ok "Build gerado em $INSTALL_DIR/dist"

# --------------------------------------------------------------------------
# 8. Servidor web
# --------------------------------------------------------------------------
if [ "$WEBSERVER" = "nginx" ]; then
  SERVICE="nginx"
  if ! dpkg -s nginx >/dev/null 2>&1; then
    info "Instalando Nginx..."
    apt-get install -y nginx
  else
    ok "Nginx já instalado."
  fi
else
  SERVICE="apache2"
  if ! dpkg -s apache2 >/dev/null 2>&1; then
    info "Instalando Apache..."
    apt-get install -y apache2
  else
    ok "Apache já instalado."
  fi
  a2enmod proxy proxy_http headers rewrite ssl >/dev/null
fi
systemctl enable --now "$SERVICE" >/dev/null

# --------------------------------------------------------------------------
# 9. Publica o build (site estático)
# --------------------------------------------------------------------------
info "Publicando o build em $PUBLISH_DIR..."
mkdir -p "$PUBLISH_DIR"
rsync -a --delete "$INSTALL_DIR/dist/" "$PUBLISH_DIR/"
chown -R www-data:www-data "$WWW_ROOT"

# --------------------------------------------------------------------------
# 10. Vhost provisório (porta 80, só para o desafio ACME na primeira instalação)
# --------------------------------------------------------------------------
mkdir -p "$ACME_WEBROOT"

publicar_bootstrap_nginx() {
  cat > "/etc/nginx/sites-available/$DOMINIO.conf" <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name $DOMINIO;

    location /.well-known/acme-challenge/ {
        root $ACME_WEBROOT;
    }

    location / {
        return 404;
    }
}
EOF
  ln -sf "/etc/nginx/sites-available/$DOMINIO.conf" "/etc/nginx/sites-enabled/$DOMINIO.conf"
  nginx -t
  systemctl reload nginx
}

publicar_bootstrap_apache() {
  cat > "/etc/apache2/sites-available/$DOMINIO.conf" <<EOF
<VirtualHost *:80>
    ServerName $DOMINIO
    DocumentRoot $ACME_WEBROOT
    <Directory $ACME_WEBROOT>
        Require all granted
    </Directory>
</VirtualHost>
EOF
  a2ensite "$DOMINIO" >/dev/null
  apache2ctl configtest
  systemctl reload apache2
}

# Com certificado já emitido (atualização), o vhost do portal fica no ar: sem provisório.
if [ -f "/etc/letsencrypt/live/$DOMINIO/fullchain.pem" ]; then
  ok "Certificado já existe: vhost provisório desnecessário."
else
  info "Preparando vhost provisório na porta 80 (necessário para validar o domínio com o Let's Encrypt)..."
  if [ "$WEBSERVER" = "nginx" ]; then publicar_bootstrap_nginx; else publicar_bootstrap_apache; fi
fi

# --------------------------------------------------------------------------
# 11. Certificado Let's Encrypt (certbot só emite; o vhost é o do exemplo em deploy/)
# --------------------------------------------------------------------------
if [ -f "/etc/letsencrypt/live/$DOMINIO/fullchain.pem" ]; then
  ok "Já existe certificado Let's Encrypt para $DOMINIO, pulando emissão."
else
  info "Emitindo certificado Let's Encrypt para $DOMINIO..."
  certbot_args=(certonly --webroot -w "$ACME_WEBROOT" -d "$DOMINIO"
    --non-interactive --agree-tos --deploy-hook "systemctl reload $SERVICE")
  if [ -n "$EMAIL" ]; then
    certbot_args+=(-m "$EMAIL" --no-eff-email)
  else
    certbot_args+=(--register-unsafely-without-email)
  fi
  certbot "${certbot_args[@]}"
  ok "Certificado emitido."
fi

systemctl enable --now certbot.timer >/dev/null 2>&1 || true

# --------------------------------------------------------------------------
# 12. Vhost final: exemplo de deploy/ com domínio e caminho do build substituídos
# --------------------------------------------------------------------------
publicar_final_nginx() {
  sed \
    -e "s/cliente\.hotnet\.net\.br/$DOMINIO/g" \
    -e "s#/var/www/hotnet-web/dist#$PUBLISH_DIR#g" \
    "$TEMPLATE_DIR/nginx.conf.example" > "/etc/nginx/sites-available/$DOMINIO.conf"
  # Nginx < 1.25.1 não conhece "http2 on;": volta para "listen ... http2".
  printf '%s\n' 1.25.1 "$(nginx -v 2>&1 | grep -oE '[0-9]+(\.[0-9]+)+')" | sort -V -C ||
    sed -i -e '/^ *http2 on;$/d' -e 's/\(listen .*443 ssl\);/\1 http2;/' "/etc/nginx/sites-available/$DOMINIO.conf"
  nginx -t
  systemctl reload nginx
}

publicar_final_apache() {
  sed \
    -e "s/cliente\.hotnet\.net\.br/$DOMINIO/g" \
    -e "s#/var/www/hotnet-web/dist#$PUBLISH_DIR#g" \
    "$TEMPLATE_DIR/apache-vhost.conf.example" > "/etc/apache2/sites-available/$DOMINIO.conf"
  apache2ctl configtest
  systemctl reload apache2
}

info "Publicando o vhost definitivo (HTTPS + reverse proxy para o backend)..."
if [ "$WEBSERVER" = "nginx" ]; then publicar_final_nginx; else publicar_final_apache; fi

# --------------------------------------------------------------------------
# 13. Resumo
# --------------------------------------------------------------------------
echo
ok "Instalação concluída."
cat <<RESUMO

  Portal:        https://$DOMINIO
  Backend:       https://$BACKEND_DOMAIN (via reverse proxy /api/*)
  Build em:      $PUBLISH_DIR
  Servidor web:  $WEBSERVER
  Certificado:   renovação automática via certbot.timer

  Para atualizar o portal depois (novo build + republicar), rode este
  mesmo script de novo — ele detecta o que já está feito e só refaz o
  que mudou (git pull, npm ci, npm run build, republica o dist/).

RESUMO
