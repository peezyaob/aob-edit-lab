#!/bin/sh
# Every part of room.mjs, three at a time. `LAB_PORT=5199 sh tests/browser/room.sh [folder for pictures]`
printf '%s\n' phone small-phone tablet computer yap talk-yap steps music cut auto ready pillars film saved after talk brain color calendar,signin | xargs -P 3 -I{} sh -c 'PART={} node tests/browser/room.mjs '"$1"' 2>&1 | sed "s/^/{}: /"' | grep -v ': ok ' && exit 1; echo "all parts passed"
