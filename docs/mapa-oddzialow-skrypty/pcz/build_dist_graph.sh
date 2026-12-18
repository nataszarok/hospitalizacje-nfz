#!/bin/sh
# Graf OSRM „najkrótsza droga” dla analizy PCZ (§ 3 ust. 1 pkt 2 rozporządzenia: odległość „mierzona ciągiem dróg publicznych”).
# Profil samochodowy OSRM z weight_name = distance (pcz/car-dist.lua): trasa minimalizuje kilometry, nie czas.
# Wynik w data/routing/osrm-dist/ (poza repo). Ok. 10 min, Docker z 8 GB pamięci.
set -e
cd "$(dirname "$0")/../../.."
D=data/routing/osrm-dist
IMG=ghcr.io/project-osrm/osrm-backend:v6.0.0
cp docs/mapa-oddzialow-skrypty/pcz/car-dist.lua $D/car-dist.lua
# Mapa: tylko drogi, z położeniem węzłów w drogach (kraj/add_locations.py) — pełna mapa nie mieści się w 8 GB Dockera.
[ -f $D/poland-loc.osm.pbf ] || ln -f data/routing/osrm-peak/poland-loc.osm.pbf $D/poland-loc.osm.pbf
docker run --rm -v "$PWD/$D:/data" -v "$PWD/$D/car-dist.lua:/opt/car-dist.lua" $IMG osrm-extract --threads 1 -p /opt/car-dist.lua --disable-location-cache /data/poland-loc.osm.pbf
for f in $D/poland-loc.osrm*; do mv -f "$f" "$(echo "$f" | sed 's/poland-loc\.osrm/poland.osrm/')"; done
docker run --rm -v "$PWD/$D:/data" $IMG osrm-partition /data/poland.osrm
docker run --rm -v "$PWD/$D:/data" $IMG osrm-customize /data/poland.osrm
