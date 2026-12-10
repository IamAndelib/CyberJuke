#!/usr/bin/env bash
# One-time setup of CyberJuke's own F-Droid repository, run on the maintainer's own computer.
# See https://github.com/IamAndelib/CyberJuke/blob/main/docs/PUBLISHING.md
#
# It creates the repository's signing key (only if it doesn't exist yet), puts it in the
# protected "fdroid-repo" GitHub environment, publishes its public certificate as the
# FDROID_REPO_PUBKEY variable, turns on GitHub Pages (built by GitHub Actions), and prints the
# address people add in their F-Droid app. Safe to run again: whatever is done is skipped.
#
# Needs: bash, openssl, the GitHub CLI (gh) logged in as the repo owner.
#
# Usage: bash setup-fdroid-repo.sh [--repo OWNER/NAME] [--keys-dir DIR]
set -euo pipefail

REPO="IamAndelib/CyberJuke"
KEYS_DIR="$HOME/cyberjuke-keys"
ENV=fdroid-repo
ALIAS=cyberjuke-fdroid-repo

while (( $# > 0 )); do
  case "$1" in
    --repo) REPO="${2:?--repo needs OWNER/NAME}"; shift 2 ;;
    --keys-dir) KEYS_DIR="${2:?--keys-dir needs a directory}"; shift 2 ;;
    -h|--help) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $1 (see --help)" >&2; exit 2 ;;
  esac
done

if [[ -t 1 ]]; then B=$'\e[1m'; G=$'\e[32m'; Y=$'\e[33m'; R=$'\e[31m'; N=$'\e[0m'; else B=; G=; Y=; R=; N=; fi
step() { printf '\n%s== %s%s\n' "$B" "$1" "$N"; }
ok()   { printf '%s  ok%s  %s\n' "$G" "$N" "$1"; }
skip() { printf '      %s (already done)\n' "$1"; }
warn() { printf '%s  !!%s  %s\n' "$Y" "$N" "$1"; }
die()  { printf '\n%sError:%s %s\n' "$R" "$N" "$1" >&2; exit 1; }

step "1/5  Tools and GitHub login"
command -v openssl >/dev/null || die "openssl not found."
command -v gh >/dev/null || die "The GitHub CLI (gh) is not installed: https://cli.github.com"
gh auth status >/dev/null 2>&1 || die "gh is not logged in. Run: gh auth login"
[[ "$(gh api "repos/$REPO" --jq .permissions.admin 2>/dev/null)" == true ]] \
  || die "Log in to gh as an admin of $REPO (gh auth login)."
ok "openssl, gh; admin of $REPO"

# env_exists NAME: true or false; stops on any answer but "not found", so a network error
# can never look like a missing environment (and lead to a new key).
env_exists() {
  local out
  if out=$(gh api "repos/$REPO/environments/$1" 2>&1 >/dev/null); then return 0; fi
  [[ "$out" == *"HTTP 404"* ]] && return 1
  die "Couldn't read the '$1' environment: $out"
}

# main_only NAME: the environment exists and deploys from main only.
main_only() {
  if [[ "$(gh api "repos/$REPO/environments/$1" --jq '.deployment_branch_policy.custom_branch_policies // false' 2>/dev/null)" != true ]]; then
    printf '{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}' \
      | gh api -X PUT "repos/$REPO/environments/$1" --input - >/dev/null || die "Couldn't set up the '$1' environment."
  fi
  if ! grep -qx main <<<"$(gh api "repos/$REPO/environments/$1/deployment-branch-policies" --jq '.branch_policies[].name')"; then
    printf '{"name":"main","type":"branch"}' \
      | gh api -X POST "repos/$REPO/environments/$1/deployment-branch-policies" --input - >/dev/null \
      || die "Couldn't allow main in the '$1' environment."
  fi
  ok "'$1' environment deploys from main only"
}

step "2/5  Repository signing key in $KEYS_DIR"
mkdir -p "$KEYS_DIR"; chmod 700 "$KEYS_DIR" 2>/dev/null || true
P12="$KEYS_DIR/fdroid-repo.p12"
HAVE=
if env_exists "$ENV"; then
  HAVE=$(gh secret list --env "$ENV" --repo "$REPO" --json name --jq '.[].name') || die "Couldn't read the '$ENV' secrets."
fi
NEW=false
if [[ -f "$P12" ]]; then
  while true; do
    read -r -s -p "  Password of $P12: " PW || true; echo
    PW="$PW" openssl pkcs12 -in "$P12" -noout -passin env:PW 2>/dev/null && break
    warn "That password doesn't open it. Try again (Ctrl+C to stop)."
  done
  skip "key: $P12"
else
  # A new key would change the repository's fingerprint: everyone would have to add it again.
  grep -qx FDROID_REPO_KEYSTORE <<<"$HAVE" && die "The '$ENV' environment already has a key, but $P12 is missing.
       Copy your backup of it to $P12 and run this again."
  while true; do
    read -r -s -p "  New password for the repository key (8+ characters): " PW || true; echo
    (( ${#PW} >= 8 )) || { warn "Too short."; continue; }
    read -r -s -p "  Repeat it: " P2 || true; echo
    [[ "$PW" == "$P2" ]] && break
    warn "They don't match."
  done
  TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
  # The private key is encrypted with the password from the start, never plain on disk.
  ( umask 077; export PW
    openssl req -x509 -newkey rsa:4096 -sha256 -days 10000 -subj "/CN=CyberJuke F-Droid repository" \
      -keyout "$TMP/key.pem" -passout env:PW -out "$TMP/cert.pem" 2>/dev/null
    openssl pkcs12 -export -inkey "$TMP/key.pem" -passin env:PW -in "$TMP/cert.pem" -name "$ALIAS" \
      -out "$P12" -passout env:PW ) || die "openssl couldn't create the key."
  NEW=true
  ok "key created: $P12"
fi
cert_der() { PW="$PW" openssl pkcs12 -in "$P12" -passin env:PW -nokeys -clcerts 2>/dev/null | openssl x509 -outform DER; }
PUBKEY=$(cert_der | od -An -v -tx1 | tr -d ' \n')
FP=$(cert_der | openssl dgst -sha256 -r | cut -d' ' -f1)
[[ ${#FP} == 64 ]] || die "Couldn't read the key's certificate."

step "3/5  The '$ENV' environment (deploy from main only) and its secrets"
main_only "$ENV"
put() { printf '%s' "$2" | gh secret set "$1" --env "$ENV" --repo "$REPO" >/dev/null || die "Couldn't set $1."; }
if $NEW || [[ $(grep -cxE 'FDROID_REPO_(KEYSTORE|PASSWORD|KEY_ALIAS)' <<<"$HAVE") != 3 ]]; then
  put FDROID_REPO_KEYSTORE "$(base64 < "$P12" | tr -d '\n\r')"
  put FDROID_REPO_PASSWORD "$PW"
  put FDROID_REPO_KEY_ALIAS "$ALIAS"
  ok "secrets: FDROID_REPO_KEYSTORE, FDROID_REPO_PASSWORD, FDROID_REPO_KEY_ALIAS"
else
  skip "secrets"
fi
# The public certificate: not a secret, the workflow's build and check jobs read it.
printf '%s' "$PUBKEY" | gh variable set FDROID_REPO_PUBKEY --repo "$REPO" >/dev/null || die "Couldn't set FDROID_REPO_PUBKEY."
ok "variable: FDROID_REPO_PUBKEY (the public certificate)"

step "4/5  GitHub Pages, built by GitHub Actions"
# Not on yet: gh prints the 404 body, whose .build_type is null.
BUILD=$(gh api "repos/$REPO/pages" --jq '.build_type // ""' 2>/dev/null) || BUILD=
if [[ "$BUILD" == workflow ]]; then
  skip "Pages"
elif [[ -z "$BUILD" ]]; then
  gh api -X POST "repos/$REPO/pages" -f build_type=workflow >/dev/null || die "Couldn't turn on Pages."
  ok "Pages on"
else
  gh api -X PUT "repos/$REPO/pages" -f build_type=workflow >/dev/null || die "Couldn't switch Pages to GitHub Actions."
  ok "Pages now built by GitHub Actions"
fi
main_only github-pages
URL="$(gh api "repos/$REPO/pages" --jq .html_url)repo"

step "5/5  The repository's address"
printf '%s?fingerprint=%s\n' "$URL" "$FP" > "$KEYS_DIR/fdroid-repo-address.txt"
ok "$URL?fingerprint=$FP"
echo "      Saved to $KEYS_DIR/fdroid-repo-address.txt (public, not a secret)."

printf '\n%sDone.%s Next: run Actions > F-Droid repo once (https://github.com/%s/actions/workflows/fdroid-repo.yml);\n' "$B" "$N" "$REPO"
echo "after that it runs by itself after every Release."
echo "Back up $P12 and its password NOW, with the other keys: losing it means everyone has to add"
echo "the repository again."
