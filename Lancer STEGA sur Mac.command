#!/bin/bash
set -e
cd -- "$(dirname -- "$0")"

bundled_node="/Applications/ChatGPT.app/Contents/Resources/node"
if command -v node >/dev/null 2>&1 && node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)'; then
  stega_node="$(command -v node)"
elif [[ -x "$bundled_node" ]]; then
  stega_node="$bundled_node"
else
  printf '%s\n' 'Installez Node.js 24 depuis https://nodejs.org/fr/download puis relancez ce fichier.'
  read -r -p 'Appuyez sur Entrée pour fermer. '
  exit 1
fi

"$stega_node" scripts/build.mjs
printf '%s\n' 'Ouvrez http://127.0.0.1:4173/ dans votre navigateur. Pour arrêter STEGA, utilisez Contrôle + C.'
exec "$stega_node" scripts/serve.mjs
