#!/bin/bash
set -euo pipefail

if (( EUID != 0 )); then
    echo "Run with sudo bash deploy/install.sh" >&2
    exit 1
fi

cd "$(dirname "$0")"
python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 11) else "Python 3.11+ required")'
for tool in git curl ssh-keygen sudo visudo systemctl; do
    command -v "$tool" >/dev/null || { echo "Missing $tool" >&2; exit 1; }
done

if ! id meteo >/dev/null 2>&1; then
    useradd --system --user-group --home-dir /nonexistent --shell /usr/sbin/nologin meteo
fi
if ! id meteo-deploy >/dev/null 2>&1; then
    useradd --system --user-group --home-dir /var/lib/meteo-deploy --shell /usr/sbin/nologin meteo-deploy
fi

install -d -m 755 /etc/meteo /usr/local/libexec
if [[ ! -e /etc/meteo/meteo.env ]]; then
    install -m 600 ../.env.example /etc/meteo/meteo.env
fi
install -d -o meteo-deploy -g meteo-deploy -m 755 /opt/meteo /opt/meteo/releases
keys=/var/lib/meteo-deploy/.ssh
install -d -o meteo-deploy -g meteo-deploy -m 700 /var/lib/meteo-deploy "$keys"
if [[ ! -f "$keys/id_ed25519" ]]; then
    runuser -u meteo-deploy -- ssh-keygen -q -t ed25519 -N '' -C meteo-deploy -f "$keys/id_ed25519"
fi
# GitHub's published Ed25519 host key, pinned before the first fetch.
install -m 644 github_known_hosts /etc/meteo/github_known_hosts
install -m 755 deploy.sh /usr/local/libexec/meteo-deploy
install -m 644 meteo.service meteo-deploy.service meteo-deploy.timer /etc/systemd/system/
visudo -cf meteo-deploy.sudoers
install -m 440 meteo-deploy.sudoers /etc/sudoers.d/meteo-deploy
systemctl daemon-reload
systemctl enable meteo.service

echo "Add this public key to the GitHub repository as a read-only deploy key:"
cat "$keys/id_ed25519.pub"
echo "Configure /etc/meteo/meteo.env, then run:"
echo "  sudo systemctl start meteo-deploy.service && sudo systemctl enable --now meteo-deploy.timer"
