#!/usr/bin/env bash
# Solo llamado por el workflow de release. Ambas publicaciones se preparan como borrador.
set -euo pipefail
: "${GITHUB_REF_NAME:?Falta el tag}"
tag="$GITHUB_REF_NAME"
[[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo 'Tag inválido'; exit 1; }
primary=dobleumediado-oss/velo-pos-releases
mirror=dobleumediado-oss/velo-pos
version="${tag#v}"
exes=("dist/terminal/Velo-POS-Terminal-Setup-$version.exe" "dist/tech/Velo-Tech-POS-Setup-$version.exe" "dist/server/Velo-POS-Server-Setup-$version.exe" "dist/tech-server/Velo-Tech-POS-Server-Setup-$version.exe")
maps=()
for file in "${exes[@]}"; do maps+=("$file.blockmap"); done
ymls=(dist/terminal/latest.yml dist/tech/latest-tech.yml dist/server/server.yml dist/tech-server/server-tech.yml)
for file in "${exes[@]}" "${maps[@]}" "${ymls[@]}"; do
  [ -s "$file" ] || { echo "Falta archivo o está vacío: $file"; exit 1; }
done
if [ "${1:-}" = '--check-only' ]; then
  echo 'Archivos de publicación completos'
  exit 0
fi
: "${GITHUB_SHA:?Falta el commit}" "${GH_TOKEN:?Falta acceso a GitHub}"
# No confundir un error de API con ausencia de release. Un tag existente en el
# espejo puede apuntar a otro commit; no dejar que --target lo ignore en silencio.
for repo in "$primary" "$mirror"; do
  existing=$(gh release list --repo "$repo" --limit 1000 --json tagName --jq "[.[] | select(.tagName == \"$tag\")] | length")
  [ "$existing" = 0 ] || { echo "Ya existe un release o borrador $tag en $repo"; exit 1; }
  refs=$(gh api "repos/$repo/git/matching-refs/tags/$tag" --jq "[.[] | select(.ref == \"refs/tags/$tag\")] | length")
  [ "$refs" = 0 ] || { echo "Ya existe el tag $tag en $repo"; exit 1; }
done
gh release create "$tag" --repo "$primary" --target main --draft --title "$tag" --notes "Velo POS $tag" "${exes[@]}" "${maps[@]}" "${ymls[@]}"
gh release create "$tag" --repo "$mirror" --target "$GITHUB_SHA" --draft --title "$tag" --notes "Velo POS $tag" "${exes[@]}" "${maps[@]}" "${ymls[@]}"
# Primero espejo histórico; solo tras tener ambos borradores completos se activan.
# GitHub no ofrece una transacción entre repositorios: si falla el segundo edit,
# se detiene y requiere intervención, sin borrar ni volver a subir archivos.
gh release edit "$tag" --repo "$mirror" --draft=false --latest
gh release edit "$tag" --repo "$primary" --draft=false --latest
