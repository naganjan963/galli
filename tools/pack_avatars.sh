#!/bin/bash
# Copies the chosen Microsoft Rocketbox avatars (MIT licence) from raw/rocketbox into public/humans,
# shrinking their 2K–4K TGA textures to web-sized JPG/PNG. macOS only (uses sips).
# usage: tools/pack_avatars.sh
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/raw/rocketbox/Assets"
OUT="$ROOT/public/humans"
mkdir -p "$OUT/anims"

# id:source-folder  (f = women, m = men; ids are what profiles store)
AVATARS="f1:Adults/Female_Adult_05 f2:Adults/Female_Adult_07 f3:Adults/Female_Adult_11 f4:Adults/Female_Adult_12 f5:Professions/Business_Female_01 m1:Adults/Male_Adult_17 m2:Adults/Male_Adult_06 m3:Adults/Male_Adult_09 m4:Adults/Male_Adult_10 m5:Professions/Business_Male_05 f6:Adults/Female_Adult_03 f7:Adults/Female_Adult_08 f8:Adults/Female_Party_02 f9:Professions/Business_Female_03 f10:Adults/Female_Adult_06 m6:Adults/Male_Adult_15 m7:Professions/Business_Male_06 m8:Adults/Male_Adult_01 m9:Adults/Male_Adult_07 m10:Adults/Male_Adult_20 m11:Adults/Male_Adult_04 m12:Professions/Delivery_Male_01"

for pair in $AVATARS; do
  id=${pair%%:*}; dir="$SRC/Avatars/${pair#*:}"; name=$(basename "$dir")
  mkdir -p "$OUT/$id"
  cp "$dir/Export/$name.fbx" "$OUT/$id/model.fbx"
  for t in "$dir"/Textures/*_body_color.tga; do sips -s format jpeg -s formatOptions 82 -Z 1024 "$t" --out "$OUT/$id/body.jpg" >/dev/null; done
  for t in "$dir"/Textures/*_head_color.tga; do sips -s format jpeg -s formatOptions 85 -Z 1024 "$t" --out "$OUT/$id/head.jpg" >/dev/null; done
  for t in "$dir"/Textures/*_opacity_color.tga; do sips -s format png -Z 512 "$t" --out "$OUT/$id/opacity.png" >/dev/null; done
  # detail maps (normal + specular), when they've been fetched: normals stay 1024 px, shininess 512 px
  for part in body head; do
    for t in "$dir"/Textures/*_${part}_normal.tga; do [ -f "$t" ] && sips -s format jpeg -s formatOptions 88 -Z 1024 "$t" --out "$OUT/$id/${part}_n.jpg" >/dev/null; done
    for t in "$dir"/Textures/*_${part}_specular.tga; do [ -f "$t" ] && sips -s format jpeg -s formatOptions 80 -Z 512 "$t" --out "$OUT/$id/${part}_s.jpg" >/dev/null; done
  done
  T="$ROOT/raw/rocketbox/thumbs/$name.png"; [ -f "$T" ] || T="$ROOT/raw/rocketbox/thumbs/all/$name.png"
  sips -Z 160 "$T" --out "$OUT/$id/thumb.png" >/dev/null 2>&1 || true
  echo "$id <- $name"
done

for g in f m; do
  cp "$SRC/Animations/all_animations_max_motextr_xy/${g}_walk_neutral_01.max.fbx" "$OUT/anims/${g}_walk.fbx"
  cp "$SRC/Animations/all_animations_max_motextr_xy/${g}_run_neutral.max.fbx" "$OUT/anims/${g}_run.fbx"
  cp "$SRC/Animations/all_animations_max_motextr_static/${g}_idle_neutral_01.max.fbx" "$OUT/anims/${g}_idle.fbx"
  cp "$SRC/Animations/all_animations_max_motextr_static/${g}_idle_look_around_01.max.fbx" "$OUT/anims/${g}_look.fbx"
  cp "$SRC/Animations/all_animations_max_motextr_static/${g}_wave_01.max.fbx" "$OUT/anims/${g}_wave.fbx"
  cp "$SRC/Animations/all_animations_max_motextr_static/${g}_gestic_talk_neutral_01.max.fbx" "$OUT/anims/${g}_talk.fbx"
done
du -sh "$OUT"
