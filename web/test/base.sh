#!/bin/bash
# The base before a release, in a few minutes: the server and its rooms, phone to phone, the page with every minigame in its
# theme, old and new messages. How the minigames play is the user's to judge; their rules are tested in Blood, in seconds.
# The other suites here are for work on what they cover, one part at a time. Ports: PORTS="server page udp".
cd "$(dirname "$0")/../.." || exit 1
. "$HOME/.local/ar-ena-env.sh"
read -r SERVER PAGE UDP <<< "${PORTS:-20032 20037 20038}"
LOG=$(mktemp -d); failed=0
nice server/run.sh "$SERVER" > "$LOG/server" 2>&1 & R=$!
trap 'kill $R; wait $R 2>/dev/null; rm -rf "$LOG"' EXIT
for _ in $(seq 60); do curl -sk -m 2 -o /dev/null "https://localhost:$SERVER/" && break; sleep 1; done
run() { nice timeout 200 "${@:2}" > "$LOG/$1" 2>&1; local r=$?; echo "$1: $([ $r = 0 ] && echo passed || echo "FAILED ($r)")"; [ $r = 0 ] || { grep -A3 '^FAIL' "$LOG/$1" || tail -5 "$LOG/$1"; }; return $r; }
run frames node web/test/frames.mjs || failed=1
export PORT=$PAGE SERVER_PORT=$SERVER UDP_PORT=$UDP
exec 9>>"$HOME/.local/ar-ena.lock"; flock 9
run page node web/test/modes.mjs solo theme version missing & a=$!
run server node server/play-smoke.mjs "$SERVER" full trouble & b=$!
wait $a || failed=1; wait $b || failed=1
run phones node web/test/p2p.mjs || failed=1
exit $failed
