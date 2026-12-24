#!/usr/bin/env bash
# Probe the live site. Prints one line per check; exits 1 when any check still fails after its retries.
# Usage: scripts/live-check.sh [base-url]
set -u
BASE="${1:-https://neondrift-game.vercel.app}"
TRIES="${LIVE_CHECK_TRIES:-3}"
WAIT="${LIVE_CHECK_WAIT_SECONDS:-20}"
body="$(mktemp)"
trap 'rm -f "$body"' EXIT
failed=0

# WANT=<status> check <name> <path> <command that reads the response body on stdin and succeeds when it is right>
check() {
  local name="$1" path="$2" want="${WANT:-200}" code why i
  shift 2
  for ((i = 1; i <= TRIES; i++)); do
    if ! code="$(curl -sS -L --max-time 20 -o "$body" -w '%{http_code} %{content_type}' "$BASE$path" 2>/dev/null)"; then
      why="the transfer did not finish (HTTP ${code%% *})"
    elif [[ "${code%% *}" != "$want" ]]; then
      why="HTTP ${code%% *}"
    elif ! "$@" < "$body" > /dev/null 2>&1; then
      why="HTTP $want with the wrong content (${code#* }, $(wc -c < "$body") bytes)"
    else
      echo "ok: $name ($path)"
      return
    fi
    ((i < TRIES)) && sleep "$WAIT"
  done
  echo "FAILED: $name ($path): $why, $TRIES tries"
  failed=1
}

# is_image: a whole PNG or JPEG, from its first bytes to its end marker, so an empty or cut file fails
is_image() { local hex; hex="$(od -An -v -tx1 | tr -d ' \n')"; [[ "$hex" =~ ^89504e470d0a1a0a.*49454e44ae426082$ || "$hex" =~ ^ffd8ff.*ffd9$ ]]; }

# game_script: the page names its own script file; that file must be served as code, not as an error page
game_script() {
  local src
  src="$(grep -oE '/assets/index-[A-Za-z0-9_-]+\.js' | head -1)"
  [[ -n "$src" ]] && [[ "$(curl -sSL --max-time 20 -o /dev/null -w '%{http_code} %{content_type}' "$BASE$src")" =~ ^200\ (application|text)/javascript ]]
}

check "home page" "/" grep -q "<title>Neon Drift</title>"
check "game script" "/" game_script
check "share image" "/og-image.png" is_image
check "app manifest" "/manifest.webmanifest" jq -e '.name'
# 2P RACE: no player can hold this code, so a working server answers 404 "not ready". This read also keeps
# the race database active: Upstash hibernates a paid database after 60 idle days, which broke this mode on 2026-11-04.
WANT=404 check "2P RACE server" "/api/signal?code=LIVECHK0&role=offer" jq -e '.error == "not ready"'

exit "$failed"
