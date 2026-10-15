#!/usr/bin/env bash
#
# Zera o ensaio: schema `ensaio` recriado do zero e `var/ensaio` apagado.
#
# Roda como `pp`, porque usa o venv e o `.env` do projeto. Nao mexe em
# servico nenhum -- quem para e sobe e o `ensaio_cenario.sh`.
#
# **So toca no schema `ensaio`.** O schema oficial, com o dado do TSE, nao e
# alcancado por nada aqui. Trocar de cenario sem zerar deixa o grafico de
# evolucao emendando um cenario no outro e mostrando um degrau que nao existiu.
set -euo pipefail

cd /home/pp/pe2026/backend

URL="$(sed -n 's/^DATABASE_URL=//p' .env)"
if [ -z "${URL}" ]; then
  echo "DATABASE_URL ausente em backend/.env" >&2
  exit 1
fi

PSQL_URL="${URL/postgresql+psycopg:\/\//postgresql://}"

echo "  recriando o schema 'ensaio'..."
psql "${PSQL_URL}" -q -c "DROP SCHEMA IF EXISTS ensaio CASCADE; CREATE SCHEMA ensaio;"

echo "  aplicando as migracoes..."
ALEMBIC_URL="${URL}?options=-csearch_path%3Densaio" ./.venv/bin/alembic upgrade head >/dev/null

echo "  apagando var/ensaio..."
rm -rf /home/pp/pe2026/var/ensaio

echo "  pronto."
