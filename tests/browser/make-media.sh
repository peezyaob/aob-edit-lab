#!/bin/sh
# Synthetic footage for the browser tests: red, green and blue sections with their own tones, and a beat.
cd "$(dirname "$0")/../../app/dev" || exit 1
ffmpeg -v error -y -f lavfi -i "color=c=0xC03030:s=540x960:r=30:d=4" -f lavfi -i "color=c=0x30A040:s=540x960:r=30:d=4" -f lavfi -i "color=c=0x3040C0:s=540x960:r=30:d=4" \
  -f lavfi -i "sine=300:d=4" -f lavfi -i "sine=600:d=4" -f lavfi -i "sine=900:d=4" \
  -filter_complex "[0][3][1][4][2][5]concat=n=3:v=1:a=1[v][a];[v]drawbox=x='mod(t*60,500)':y=430:w=60:h=60:color=white:t=fill[o]" -map "[o]" -map "[a]" -c:v libvpx -b:v 2M -g 15 -c:a libopus clip.webm
ffmpeg -v error -y -f lavfi -i "aevalsrc='0.8*sin(2*PI*110*t)*exp(-18*mod(t,0.5))':d=12" beat.wav
