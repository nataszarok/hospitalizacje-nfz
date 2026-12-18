#!/bin/sh
# Graf OSRM „szczyt”: profil kraj/car-peak.lua i strefy kraj/peak_zones.py (miasta TomTom, odcinki GPR GDDKiA).
# Strefy (--location-dependent-data) wymagają mapy bez dróg z brakującymi węzłami: kraj/add_locations.py → poland-loc.osm.pbf.
# Wynik w data/routing/osrm-peak/poland.osrm* (poza repo). Ok. 10 min, Docker z 8 GB pamięci.
set -e
cd "$(dirname "$0")/../../.."
D=data/routing/osrm-peak
IMG=ghcr.io/project-osrm/osrm-backend:v6.0.0
cp docs/mapa-oddzialow-skrypty/kraj/car-peak.lua $D/car-peak.lua
[ -f $D/peak-zones.geojson ] || { echo "brak $D/peak-zones.geojson: uruchom kraj/peak_zones.py"; exit 1; }
[ -f $D/poland-loc.osm.pbf ] || { echo "brak $D/poland-loc.osm.pbf: uruchom kraj/add_locations.py data/routing/osrm/poland.osm.pbf $D/poland-loc.osm.pbf"; exit 1; }
docker run --rm -v "$PWD/$D:/data" -v "$PWD/$D/car-peak.lua:/opt/car-peak.lua" $IMG osrm-extract --threads 2 -p /opt/car-peak.lua --location-dependent-data /data/peak-zones.geojson --disable-location-cache /data/poland-loc.osm.pbf
for f in $D/poland-loc.osrm*; do mv -f "$f" "$(echo "$f" | sed 's/poland-loc\.osrm/poland.osrm/')"; done
docker run --rm -v "$PWD/$D:/data" $IMG osrm-partition /data/poland.osrm
docker run --rm -v "$PWD/$D:/data" $IMG osrm-customize /data/poland.osrm
