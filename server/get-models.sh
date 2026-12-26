#!/bin/sh
# Baixa os modelos de voz do bot (~840 MB) pra pasta indicada.
#
#   sh get-models.sh ./models
#
# Ouvir: Parakeet TDT 0.6b v3, da NVIDIA (CC BY 4.0). Falar: Kokoro 82M, voz "Dora" (Apache 2.0).
# O arquivo só é aceito se o sha256 bater com o que foi testado.
set -eu
DEST=${1:-models}
BASE=https://github.com/k2-fsa/sherpa-onnx/releases/download
mkdir -p "$DEST"

get() { # caminho sha256
  file=$(mktemp)
  curl -fsSL --retry 3 -o "$file" "$BASE/$1"
  if ! echo "$2  $file" | sha256sum -c - >/dev/null 2>&1; then
    echo "sha256 diferente do esperado: $1" >&2
    exit 1
  fi
  tar xjf "$file" -C "$DEST" --no-same-owner --exclude='*/test_wavs'
  rm "$file"
}

get tts-models/kokoro-multi-lang-v1_0.tar.bz2 554078e536e7f426be00f3bda601307dbc26b3baa3607af962abe61fe167c25c
get asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8.tar.bz2 45894326b0394a80b928be7f80dad937e94275acd0ebbd8de356c95f4d539f9d
# Os arquivos vêm com permissões variadas; o servidor não roda como root.
chmod -R a+rX "$DEST"
