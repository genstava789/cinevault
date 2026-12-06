#!/bin/sh
set -eu

MEDIA_DIR="${MEDIA_DIR:-/data/media}"

if [ "$(id -u)" = "0" ]; then
  mkdir -p \
    "$MEDIA_DIR/library" \
    "$MEDIA_DIR/downloads" \
    "$MEDIA_DIR/encoded" \
    "$MEDIA_DIR/tmp/subs" \
    "$MEDIA_DIR/tmp/work"
  chown appuser:appuser \
    "$MEDIA_DIR" \
    "$MEDIA_DIR/library" \
    "$MEDIA_DIR/downloads" \
    "$MEDIA_DIR/encoded" \
    "$MEDIA_DIR/tmp" \
    "$MEDIA_DIR/tmp/subs" \
    "$MEDIA_DIR/tmp/work"
  exec gosu appuser "$@"
fi

exec "$@"
