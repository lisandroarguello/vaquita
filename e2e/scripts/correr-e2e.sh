#!/usr/bin/env bash
#
# Lo que se mide en un navegador de verdad, con los tres veredictos del
# proyecto: pasa, falla y **no pude mirar**.
#
# Son tres specs y no uno: el recorrido completo (QA-4), los anchos de 320 a
# 1920 (FE-7) y las reglas AA mas el teclado (FE-8). Van juntos aca porque los
# tres necesitan lo mismo —el bundle construido adentro de `backend/public` y el
# servicio unico levantado— y levantar eso tres veces cuesta mas que correrlos.
#
# El tercero es el que justifica este archivo. Un E2E tiene cuatro formas de no
# correr y salir en verde: que no encuentre el spec, que el bundle no este
# construido, que el servidor no levante, o que Playwright no tenga el navegador
# descargado. Las cuatro se informarian como exito si el veredicto saliera del
# exit code, y un paso de CI que no corre nada es peor que no tener el paso:
# dice que el recorrido funciona.
#
# Uso:  bash scripts/correr-e2e.sh            (construye, levanta, corre, baja)
#       VAQUITA_URL=https://... bash scripts/correr-e2e.sh --contra-url
#
# Lo segundo es para correrlo contra el despliegue, donde no hay que construir
# ni levantar nada.

set -uo pipefail

aqui="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
raiz="$(cd "$aqui/.." && pwd)"
puerto="${PORT:-3333}"
no_pude_mirar() {
  echo "---"
  echo "VEREDICTO: NO-PUDE-MIRAR — $1"
  exit 2
}

if [[ "${1:-}" != "--contra-url" ]]; then
  echo "==> Construyendo el frontend dentro de backend/public"
  if ! (cd "$raiz/frontend" && npm run build >/dev/null 2>&1); then
    no_pude_mirar "el build del frontend fallo: el recorrido correria contra un bundle viejo o inexistente"
  fi
  [[ -f "$raiz/backend/public/index.html" ]] ||
    no_pude_mirar "no hay backend/public/index.html despues del build"
  # El servidor lo levanta Playwright (`webServer` en playwright.config.ts).
  # Desde aca no: `node ace serve` deja un proceso hijo escuchando que sobrevive
  # a que se mate al padre, y el script terminaba el trabajo sin terminar nunca.
  unset VAQUITA_URL
else
  [[ -n "${VAQUITA_URL:-}" ]] ||
    no_pude_mirar "--contra-url necesita VAQUITA_URL con la direccion del despliegue"
fi

destino="${VAQUITA_URL:-http://localhost:$puerto}"
echo "==> Recorriendo y midiendo $destino"

salida="$(cd "$aqui" && npx playwright test "${@:2}" 2>&1)"
echo "$salida"

# Sin colores: en CI la linea del resumen viene con secuencias de escape en el
# medio, y un grep ingenuo no la encuentra. Ya paso una vez, en el job del
# frontend, y dio un verde que no era.
sin_color="$(sed -E $'s/\x1b\\[[0-9;]*[A-Za-z]//g' <<<"$salida")"

echo "---"

if grep -qE "No tests found|Error: No tests found" <<<"$sin_color"; then
  no_pude_mirar "Playwright no encontro ningun test"
fi
if grep -qiE "Executable doesn't exist|playwright install" <<<"$sin_color"; then
  no_pude_mirar "falta el navegador: corre 'npx playwright install chromium'"
fi

resumen="$(grep -E "^ *[0-9]+ (passed|failed|flaky)" <<<"$sin_color" | tail -1)"

if [[ -z "$resumen" ]]; then
  no_pude_mirar "no hay linea de resumen en la salida de Playwright"
fi
if grep -qE "[0-9]+ (failed|flaky)" <<<"$resumen"; then
  echo "VEREDICTO: FALLA algo en el navegador ($resumen)"
  exit 1
fi
if grep -qE "^ *0 passed" <<<"$resumen"; then
  no_pude_mirar "cero tests ejecutados ($resumen)"
fi

echo "VEREDICTO: PASAN el recorrido y los chequeos de pantalla ($resumen)"
echo "Video y capturas: e2e/resultados/ y e2e/capturas/"
exit 0
