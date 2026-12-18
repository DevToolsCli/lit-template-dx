#!/usr/bin/env bash
set -euo pipefail

RELEASE_VSIX_URL="https://github.com/DevToolsCli/lit-template-dx/releases/latest/download/lit-template-dx.vsix"
PAGES_VSIX_URL="https://devtoolscli.github.io/lit-template-dx/lit-template-dx.vsix"
EDITOR_CMD="${LIT_TEMPLATE_DX_EDITOR:-}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --editor)
      EDITOR_CMD="${2:-}"
      shift 2
      ;;
    -h|--help)
      echo "Uso: curl -fsSL https://devtoolscli.github.io/lit-template-dx/install.sh | bash"
      echo "Opciones: --editor <code|code-insiders|cursor|windsurf>"
      exit 0
      ;;
    *)
      shift
      ;;
  esac
done

detect_editor() {
  if [[ -n "$EDITOR_CMD" ]]; then
    if command -v "$EDITOR_CMD" >/dev/null 2>&1; then
      echo "$EDITOR_CMD"
      return 0
    fi
    echo "Error: no se encontró el editor '$EDITOR_CMD' en tu PATH." >&2
    return 1
  fi

  for candidate in code code-insiders cursor windsurf; do
    if command -v "$candidate" >/dev/null 2>&1; then
      echo "$candidate"
      return 0
    fi
  done

  echo "Error: no se detectó VS Code (code, code-insiders, cursor o windsurf) en tu PATH." >&2
  echo "Puedes descargar la última versión manualmente desde: $RELEASE_VSIX_URL" >&2
  return 1
}

EDITOR_BIN="$(detect_editor)"
TMP_VSIX="$(mktemp -t lit-template-dx-XXXXXX.vsix)"
cleanup() { rm -f "$TMP_VSIX"; }
trap cleanup EXIT

echo "→ Descargando última versión de lit-template-dx.vsix (GitHub Releases latest)..."
if ! curl -fsSL -H "Cache-Control: no-cache" "$RELEASE_VSIX_URL" -o "$TMP_VSIX" 2>/dev/null; then
  echo "→ Reintentando desde GitHub Pages..."
  curl -fsSL -H "Cache-Control: no-cache" "${PAGES_VSIX_URL}?t=$(date +%s)" -o "$TMP_VSIX"
fi

# Validar firma ZIP/VSIX ("PK")
MAGIC="$(head -c 2 "$TMP_VSIX" || true)"
if [[ "$MAGIC" != "PK" ]]; then
  echo "Error: el archivo descargado no parece un .vsix válido." >&2
  exit 1
fi

echo "→ Instalando última versión de devtoolscli.lit-template-dx en '$EDITOR_BIN'..."
"$EDITOR_BIN" --install-extension "$TMP_VSIX" --force

echo "✓ Lit Template DX (última versión) instalada correctamente en '$EDITOR_BIN'."
echo "  Si tienes el editor abierto, ejecuta: Developer: Reload Window"
