#!/usr/bin/env bash
# Self-signed certificate for the test server, written to .data/tls/ (not in git).
# Usage: server/cert.sh [address-or-host-name ...]    localhost is always included.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
out="$root/.data/tls"

san="DNS:localhost,IP:127.0.0.1"
for name in "$@"; do
    if [[ "$name" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ || "$name" =~ ^[0-9A-Fa-f]*:[0-9A-Fa-f:]+$ ]]; then
        san="$san,IP:$name"
    elif [[ "$name" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]]; then
        san="$san,DNS:$name"
    else
        echo "not an address or host name: $name" >&2
        exit 2
    fi
done

umask 077
mkdir -p "$out"
# ECDSA P-256 with SHA-256, a leaf (not a CA) for serverAuth, under 398 days: what Android Chrome
# and iOS 15 Safari accept once the warning is clicked through.
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -sha256 -days 397 \
    -subj "/CN=ar-ena test server" \
    -addext "subjectAltName=$san" \
    -addext "basicConstraints=critical,CA:FALSE" \
    -addext "keyUsage=critical,digitalSignature" \
    -addext "extendedKeyUsage=serverAuth" \
    -keyout "$out/key.pem.new" -out "$out/cert.pem.new" 2>/dev/null
chmod 600 "$out/key.pem.new"
chmod 644 "$out/cert.pem.new"
mv "$out/key.pem.new" "$out/key.pem"
mv "$out/cert.pem.new" "$out/cert.pem"
echo "certificate for $san written to $out"
