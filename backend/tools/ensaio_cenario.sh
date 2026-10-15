#!/usr/bin/env bash
#
# Troca o cenario do ensaio e reinicia do zero. Precisa de root.
#
#   ensaio_cenario.sh 22=63.27   -> 2o turno sintetico com o 22 em 63,27%
#   ensaio_cenario.sh primeiro-turno -> replica o 1o turno cru, 12 candidatos
#   ensaio_cenario.sh natural    -> 2o turno derivado do 1o (padrao)
#   ensaio_cenario.sh --ver      -> so mostra o que esta valendo agora
#
# Por que existe: na VM o ensaio roda por systemd, e trocar de cenario exigia
# tres blocos de comando em dois usuarios diferentes -- escrever o drop-in,
# zerar o schema como `pp`, subir os servicos. Errar a ordem deixa o painel
# emendando um cenario no outro.
#
# **Dado sintetico.** Nada aqui toca a coleta oficial: o ensaio roda em schema
# proprio, com RAW_DIR proprio, e todo payload sai com o flag de ensaio.
set -euo pipefail

UNIDADE=painel-ensaio-server
DROPIN_DIR="/etc/systemd/system/${UNIDADE}.service.d"
DROPIN="${DROPIN_DIR}/resultado.conf"
REPO=/home/pp/pe2026

mostrar() {
  echo
  echo "cenario configurado:"
  if [ -f "${DROPIN}" ]; then
    sed -n 's/^Environment=ENSAIO_RESULTADO=/  alvo: /p' "${DROPIN}"
  else
    echo "  natural: 2o turno derivado da disputa entre os dois primeiros"
  fi
  local pid
  pid="$(pgrep -f 'tools/ensaio_serve[r]' || true)"
  if [ -n "${pid}" ]; then
    echo "  no ar: $(tr '\0' '\n' < "/proc/${pid}/environ" | sed -n 's/^ENSAIO_RESULTADO=/alvo /p' || echo 'original')"
  else
    echo "  no ar: servidor parado"
  fi
  echo
}

ALVO="${1:-}"

if [ "${ALVO}" = "--ver" ]; then
  mostrar
  exit 0
fi

if [ -z "${ALVO}" ]; then
  sed -n '3,12p' "$0" | sed 's/^# \{0,1\}//'
  mostrar
  exit 2
fi

if [ "$(id -u)" -ne 0 ]; then
  echo "precisa de root: mexe em unidade do systemd." >&2
  exit 1
fi

# Valida antes de parar qualquer coisa: alvo malformado derrubaria o ensaio e
# so falharia no arranque seguinte.
if [ "${ALVO}" != "primeiro-turno" ] && [ "${ALVO}" != "natural" ]; then
  if ! printf '%s' "${ALVO}" | grep -qE '^[0-9]{2}=[0-9]{1,2}([.,][0-9]+)?$'; then
    echo "alvo invalido: '${ALVO}'." >&2
    echo "Esperado 'natural', 'primeiro-turno', ou algo como 22=63.27" >&2
    exit 1
  fi
  # Virgula vira ponto: o systemd aceita as duas, o parser do Python tambem,
  # mas padronizar evita duas grafias para a mesma coisa no arquivo.
  ALVO="${ALVO//,/.}"
fi

echo "parando o ensaio..."
systemctl stop painel-ensaio-collector "${UNIDADE}" || true

if [ "${ALVO}" = "natural" ]; then
  # Sem drop-in, o servidor cai no padrao: 2o turno derivado do 1o.
  echo "voltando ao padrao (2o turno derivado do 1o turno)..."
  rm -f "${DROPIN}"
  rmdir "${DROPIN_DIR}" 2>/dev/null || true
elif [ "${ALVO}" = "primeiro-turno" ]; then
  echo "replicando o 1o turno cru, com todos os candidatos..."
  mkdir -p "${DROPIN_DIR}"
  printf '[Service]\nEnvironment=ENSAIO_RESULTADO=primeiro-turno\n' > "${DROPIN}"
else
  echo "aplicando o cenario ${ALVO}..."
  mkdir -p "${DROPIN_DIR}"
  printf '[Service]\nEnvironment=ENSAIO_RESULTADO=%s\n' "${ALVO}" > "${DROPIN}"
fi
systemctl daemon-reload

echo "zerando o schema do ensaio..."
su - pp -c "${REPO}/backend/tools/ensaio_zerar.sh"

echo "subindo..."
systemctl start "${UNIDADE}" painel-ensaio-collector

# O servidor imprime no arranque o que aplicou. Esperar e mostrar essa linha e
# a unica prova de que o cenario no ar e o que se pediu.
sleep 3
echo
journalctl -u "${UNIDADE}" --no-pager -n 20 \
  | grep -iE 'RESULTADO ESCOLHIDO|UFs no cenario|carregados' || true

mostrar
