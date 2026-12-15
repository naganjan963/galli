#!/bin/sh
# usage: tools/fetch_area.sh <id> <lat> <lon> [half-size in degrees, default 0.0055]
ID=$1; LAT=$2; LON=$3; H=${4:-0.0055}
S=$(python3 -c "print($LAT-$H)"); N=$(python3 -c "print($LAT+$H)"); W=$(python3 -c "print($LON-$H)"); E=$(python3 -c "print($LON+$H)")
B="$S,$W,$N,$E"
Q="[out:json][timeout:90];(way[\"highway\"]($B);way[\"building\"]($B);way[\"leisure\"~\"park|garden|playground|pitch\"]($B);way[\"landuse\"~\"grass|recreation_ground\"]($B);way[\"natural\"=\"water\"]($B);node[\"amenity\"~\"cafe|restaurant|bar|pub|fast_food|coworking_space|ice_cream\"][\"name\"]($B);node[\"shop\"][\"name\"]($B);way[\"amenity\"~\"cafe|restaurant|bar|pub|fast_food\"][\"name\"]($B);way[\"shop\"~\"mall|supermarket\"][\"name\"]($B);node[\"highway\"~\"traffic_signals|crossing|street_lamp|stop\"]($B);node[\"amenity\"=\"bus_station\"]($B);node[\"highway\"=\"bus_stop\"]($B););out body;>;out skel qt;"
for i in 1 2 3 4; do
  mkdir -p raw/v2
  curl -s --max-time 120 -A "neighbourhood-prototype/0.1" --data-urlencode "data=$Q" https://overpass-api.de/api/interpreter -o raw/v2/$ID.json
  head -c 20 raw/v2/$ID.json | grep -q '{' && { echo "$ID ok $(wc -c < raw/v2/$ID.json)"; exit 0; }
  sleep 8
done
echo "$ID FAILED"; exit 1
