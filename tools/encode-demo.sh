#!/usr/bin/env bash
# Encodes one demo recording into the published files:
#   assets/demo/<name>.mp4  (H.264: every browser plays it)
#   assets/demo/<name>.jpg  (poster: the last frame, the typed result;
#                            `make webp-all` derives the served .webp)
#
#   tools/encode-demo.sh <input> <name> [start-seconds] [width] [crop]
#
# start-seconds trims the loading screen; width (default 1280) scales the
# video, keeping its aspect ratio; crop (ffmpeg's w:h:x:y, in input pixels)
# keeps only the typing area so the text stays legible on a phone.
set -euo pipefail

usage="usage: tools/encode-demo.sh <input> <name> [start-seconds] [width] [crop]"
input=${1:?$usage}
name=${2:?$usage}
start=${3:-0}
width=${4:-1280}
crop=${5:+crop=$5,}
out="$(cd "$(dirname "$0")/.." && pwd)/assets/demo"
mkdir -p "$out"

scale="${crop}scale=${width}:-2:flags=lanczos"
ffmpeg -v error -y -ss "$start" -i "$input" -an -vf "$scale,fps=25" \
	-c:v libx264 -preset slow -crf 28 -pix_fmt yuv420p -movflags +faststart \
	"$out/$name.mp4"
ffmpeg -v error -y -sseof -0.3 -i "$out/$name.mp4" -frames:v 1 -update 1 -q:v 3 \
	"$out/$name.jpg"
ls -lh "$out/$name".*
