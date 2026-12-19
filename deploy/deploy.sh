#!/bin/bash
set -euo pipefail
umask 022
cd /opt/meteo

# systemd serializes timer and manual starts of this oneshot service.
repo=git@github.com:TelcoSense/telcosense-meteo.git
export GIT_SSH_COMMAND="ssh -o BatchMode=yes -o ConnectTimeout=15 -o StrictHostKeyChecking=yes -o UserKnownHostsFile=/etc/meteo/github_known_hosts -o IdentitiesOnly=yes -i /var/lib/meteo-deploy/.ssh/id_ed25519"
export PIP_DISABLE_PIP_VERSION_CHECK=1
address=${METEO_PORT:-${METEO_BIND_IP:-127.0.0.1}:${METEO_HTTP_PORT:-8080}}

activate() {
    if [[ -n "$1" ]]; then
        ln -sfn "$1" current.new || return 1
        mv -Tf current.new current || return 1
    else
        rm -f current || return 1
    fi
    sudo -n /usr/bin/systemctl restart meteo.service
}

healthy() {
    for attempt in {1..15}; do
        if systemctl is-active --quiet meteo.service &&
            curl --noproxy '*' -fs --max-time 2 "http://$address/" >/dev/null; then
            return 0
        fi
        sleep 1
    done
    return 1
}

rollback() {
    local previous
    previous=$(cat pending)
    echo "Restoring previous release ${previous:-none}" >&2
    activate "$previous"
    if [[ -n "$previous" ]]; then
        healthy || { echo "Rollback health check failed" >&2; exit 1; }
    fi
    rm -f pending
}

# A reboot or killed updater may have interrupted the activation.
if [[ -f pending ]]; then rollback; fi
if [[ ! -d repository ]]; then git init --quiet --bare repository; fi
git -C repository fetch --quiet --no-tags "$repo" refs/heads/main
commit=$(git -C repository rev-parse --verify 'FETCH_HEAD^{commit}')
release=releases/$commit
previous=$(readlink current || true)
if [[ "$previous" == "$release" ]]; then exit 0; fi
if [[ -f failed && $(cat failed) == "$commit" ]]; then
    echo "Skipping failed release $commit until main changes or /opt/meteo/failed is removed"
    exit 0
fi

echo "Preparing $commit"
# Virtual environments embed absolute paths, so build at the final location.
if [[ -d "$release" ]]; then rm -rf -- "$release"; fi
mkdir "$release"
git -C repository archive "$commit" backend frontend tests | tar -x -C "$release"
(
    cd "$release"
    python3 -m venv .venv
    .venv/bin/python -m pip install --quiet -r backend/requirements.lock
    .venv/bin/python -m pip check
    .venv/bin/python -m unittest discover -s tests -v
)

echo "$previous" > pending.new
mv pending.new pending
if ! activate "$release" || ! healthy; then
    echo "$commit" > failed
    rollback
    exit 1
fi
rm -f pending failed
echo "Deployed $commit"

# Keep the active release and its immediate predecessor.
for old in releases/*; do
    if [[ "$old" =~ ^releases/[0-9a-f]{40}$ && "$old" != "$release" && "$old" != "$previous" ]]; then
        rm -rf -- "$old"
    fi
done
