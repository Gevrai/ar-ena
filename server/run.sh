#!/usr/bin/env bash
# Builds the test server and keeps it running; its output goes to .data/server.log.
# Usage: server/run.sh [port [origin ...]]        stop it with Ctrl-C or `kill <pid of this script>`.
# Pages of the origins (https://...) may open game connections besides the server's own.
# Phones need their address in the certificate once: server/cert.sh <address> ...
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
port="${1:-20030}"
origins=("${@:2}")
data="$root/.data"
log="$data/server.log"

umask 077
mkdir -p "$data/bin"
[[ -f "$data/tls/cert.pem" && -f "$data/tls/key.pem" ]] || "$root/server/cert.sh"
(cd "$root/server" && nice blood build -o "$data/bin/arena")

child=""
stopping=0
stop() {
    stopping=1
    [[ -z "$child" ]] || kill "$child" 2>/dev/null || true
}
trap stop INT TERM HUP

echo "arena on https://0.0.0.0:$port, log in $log"
delay=1
while ((!stopping)); do
    started=$SECONDS
    "$data/bin/arena" "$root/web" "$data" "$port" "${origins[@]}" >>"$log" 2>&1 &
    child=$!
    status=0
    wait "$child" || status=$?
    if ((stopping)); then
        wait "$child" 2>/dev/null || true
        break
    fi
    echo "$(date -u +%FT%TZ) arena died with status $status, restarting" >>"$log"
    # Back off when it dies at once, for example because the port is taken.
    if ((SECONDS - started < 5)); then
        delay=$((delay < 30 ? delay * 2 : 30))
    else
        delay=1
    fi
    sleep "$delay"
done
