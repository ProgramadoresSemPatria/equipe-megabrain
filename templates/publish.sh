#!/usr/bin/env bash
# Publica templates/<trilha> como repositório-template público no GitHub (AD-009).
#
# Uso: templates/publish.sh <trilha> [dono]
#   trilha: ai-engineer, full-stack ou data-engineer
#   dono:   conta ou organização do GitHub; padrão, a conta logada no gh
#
# Publica só os arquivos versionados da pasta no HEAD (git archive): as soluções e os
# test_blackbox.py locais, que estão no .gitignore, nunca saem daqui. Cada publicação
# substitui o histórico do repositório-template por um commit só; os repositórios já
# criados a partir dele não mudam. Precisa do gh logado com os escopos repo e workflow.
set -euo pipefail

trilha="${1:?uso: templates/publish.sh <trilha> [dono]}"
case "$trilha" in
  ai-engineer | full-stack | data-engineer) ;;
  *) echo "trilha desconhecida: $trilha" >&2; exit 1 ;;
esac

dono="${2:-$(gh api user --jq .login)}"
repo="$dono/skillproof-template-$trilha"
raiz="$(git rev-parse --show-toplevel)"
sha="$(git -C "$raiz" rev-parse --short HEAD)"

if [ -n "$(git -C "$raiz" status --porcelain -- "templates/$trilha")" ]; then
  echo "templates/$trilha tem mudanças sem commit; o script publica o HEAD" >&2
  exit 1
fi

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# autocrlf desligado: no Windows, o archive converteria os arquivos para CRLF.
git -C "$raiz" -c core.autocrlf=false -c core.eol=lf archive HEAD "templates/$trilha" | tar -x -C "$tmp" --strip-components=2

if ! gh repo view "$repo" >/dev/null 2>&1; then
  gh repo create "$repo" --public \
    --description "Skillproof: template do code challenge da trilha $trilha"
fi

git -C "$tmp" init -q -b main
git -C "$tmp" add -A
git -C "$tmp" commit -q -m "chore: publicar template $trilha de SkillProof@$sha"
git -C "$tmp" push -q --force "https://github.com/$repo.git" main

gh repo edit "$repo" --template --default-branch main
echo "publicado: https://github.com/$repo (SkillProof@$sha)"
