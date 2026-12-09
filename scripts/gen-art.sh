#!/usr/bin/env bash
# Builds every in-game image from Higgsfield output: character, enemy and item sprites are cut
# from the concept sheets in art/concept; tiles, blocks, props and parallax layers come from
# the generations in art/higgsfield. Nothing is hand-drawn. Re-run, then `npm run pack:atlases`.
#
# Needs ImageMagick (`convert`). Every cut is a flood-fill from the sheet's neutral grey
# corners so the painterly rim light survives; crops are generous and trimmed afterwards.
set -euo pipefail
cd "$(dirname "$0")/.."
C=art/concept
OUT=art/sprites
rm -rf "$OUT"
mkdir -p "$OUT"/{jimothy,enemies,items,blocks,ui,props,fremont,ferry,capitol}

# cut <sheet> <geometry WxH+X+Y> <target-height> <out.png>
cut() {
  local sheet="$1" geo="$2" h="$3" out="$4"
  local w hh
  w=${geo%%x*}; hh=${geo#*x}; hh=${hh%%+*}
  convert "$sheet" -crop "$geo" +repage -alpha set -fuzz 9% -fill none \
    -draw "matte 2,2 floodfill" -draw "matte $((w-3)),2 floodfill" \
    -draw "matte 2,$((hh-3)) floodfill" -draw "matte $((w-3)),$((hh-3)) floodfill" \
    -trim +repage -resize "x$h" "$out"
}

# cutk: like cut, but keeps only the largest opaque shape, so a neighbouring frame's tail or a
# thrown droplet that falls inside the crop box neither widens the frame nor shows up in it
# (everything outside that shape is made transparent). For animation frames.
cutk() {
  local sheet="$1" geo="$2" h="$3" out="$4" tmp bb drop id
  local w hh
  w=${geo%%x*}; hh=${geo#*x}; hh=${hh%%+*}
  tmp="$(mktemp --suffix=.png)"
  convert "$sheet" -crop "$geo" +repage -alpha set -fuzz 9% -fill none \
    -draw "matte 2,2 floodfill" -draw "matte $((w-3)),2 floodfill" \
    -draw "matte 2,$((hh-3)) floodfill" -draw "matte $((w-3)),$((hh-3)) floodfill" "$tmp"
  bb=$(convert "$tmp" -alpha extract -threshold 50% -define connected-components:verbose=true \
    -connected-components 8 null: | awk '/gray\(255\)/ { if ($4 > best) { best = $4; box = $2 } } END { print box }')
  # pieces of neighbouring frames are clipped by the crop box: every solid shape that touches its
  # border (other than the largest) is erased, with a few px of its soft rim
  drop=$(convert "$tmp" -alpha extract -threshold 50% -define connected-components:verbose=true \
    -connected-components 8 null: | awk -v W="$w" -v H="$hh" '/gray\(255\)/ {
      split($2, g, /[x+]/); id = $1; sub(":", "", id)
      if ($4 > best) { if (bid != "" && btouch) list = list "," bid; best = $4; bid = id; btouch = 0 }
      touch = (g[3] == 0 || g[4] == 0 || g[3] + g[1] >= W || g[4] + g[2] >= H)
      if (id == bid) btouch = touch; else if (touch) list = list "," id
    } END { print substr(list, 2) }')
  if [ -n "$drop" ]; then
    # a mask of those shapes from the label image (each pixel holds its shape's id), grown a few px
    local sel=""
    for id in ${drop//,/ }; do sel="$sel${sel:+ || }abs(u*QuantumRange-$id)<0.5"; done
    convert "$tmp" -alpha extract -threshold 50% -connected-components 8 -fx "$sel" \
      -morphology dilate disk:4 -negate "$tmp.keep.png"
    convert "$tmp" \( +clone -alpha extract "$tmp.keep.png" -compose multiply -composite \) \
      -alpha off -compose copy_opacity -composite "$tmp"
  fi
  convert "$tmp" -crop "$bb" +repage -trim +repage -resize "x$h" "$out"
  rm -f "$tmp" "$tmp.keep.png"
}

# ---- Jimothy (approved v3 sheet; sheet 27 for power-up looks) -----------------------
J=$C/21_jimothy_sheet_v3.jpg
P=$C/27_jimothy_powerups_v3.jpg
cut $J 290x360+60+100   72 $OUT/jimothy/small_idle.png
cut $J 380x340+379+115  72 $OUT/jimothy/small_lope.png
cut $J 310x310+778+105  72 $OUT/jimothy/small_hop.png
cut $J 345x195+1065+260 40 $OUT/jimothy/small_crouch.png
cut $J 300x340+1382+115 72 $OUT/jimothy/small_hurt.png
cut $J 310x340+1690+115 72 $OUT/jimothy/small_victory.png
cut $J 340x520+328+540  72 $OUT/jimothy/small_look.png
# Big = 1.3x per the GDD. Idle comes from the "fuller cheeks" big pose on sheet 27.
cut $P 540x490+1045+60  94 $OUT/jimothy/big_idle.png
cut $J 380x340+379+115  94 $OUT/jimothy/big_lope.png
cut $J 310x310+778+105  94 $OUT/jimothy/big_hop.png
cut $J 345x195+1065+260 52 $OUT/jimothy/big_crouch.png
cut $J 300x340+1382+115 94 $OUT/jimothy/big_hurt.png
cut $J 310x340+1690+115 94 $OUT/jimothy/big_victory.png
cut $J 340x520+328+540  94 $OUT/jimothy/big_look.png
cut $P 470x500+410+580  94 $OUT/jimothy/jacket_idle.png
cut $P 540x490+1105+590 94 $OUT/jimothy/flannel_idle.png

# ---- Jimothy animation frames (sheets 200-203, one scale per sheet so a cycle stays steady) ----
R=art/higgsfield/200_jimothy_run.jpg; A=art/higgsfield/201_jimothy_actions.jpg
JR=art/higgsfield/202_jacket_run.jpg; JA=art/higgsfield/203_jacket_actions.jpg
cutk $R 429x325+45+112 53 $OUT/jimothy/small_run1.png
cutk $R 429x325+45+112 78 $OUT/jimothy/big_run1.png
cutk $R 440x326+555+109 53 $OUT/jimothy/small_run2.png
cutk $R 440x326+555+109 79 $OUT/jimothy/big_run2.png
cutk $R 398x303+1047+78 49 $OUT/jimothy/small_run3.png
cutk $R 398x303+1047+78 73 $OUT/jimothy/big_run3.png
cutk $R 544x303+1475+105 49 $OUT/jimothy/small_run4.png
cutk $R 544x303+1475+105 73 $OUT/jimothy/big_run4.png
cutk $R 575x296+140+483 48 $OUT/jimothy/small_run5.png
cutk $R 575x296+140+483 70 $OUT/jimothy/big_run5.png
cutk $R 504x323+790+481 52 $OUT/jimothy/small_run6.png
cutk $R 504x323+790+481 78 $OUT/jimothy/big_run6.png
cutk $R 465x337+1389+465 56 $OUT/jimothy/small_run7.png
cutk $R 465x337+1389+465 82 $OUT/jimothy/big_run7.png
cutk $A 324x511+387+214 87 $OUT/jimothy/small_rise.png
cutk $A 324x511+387+214 128 $OUT/jimothy/big_rise.png
cutk $A 280x341+718+113 56 $OUT/jimothy/small_apex.png
cutk $A 280x341+718+113 83 $OUT/jimothy/big_apex.png
cutk $A 304x446+985+235 75 $OUT/jimothy/small_fall.png
cutk $A 304x446+985+235 111 $OUT/jimothy/big_fall.png
cutk $A 440x272+1200+528 44 $OUT/jimothy/small_land.png
cutk $A 440x272+1200+528 65 $OUT/jimothy/big_land.png
cutk $A 442x379+1567+424 63 $OUT/jimothy/small_skid.png
cutk $A 442x379+1567+424 93 $OUT/jimothy/big_skid.png
cutk $JR 431x336+63+105 76 $OUT/jimothy/jacket_run1.png
cutk $JR 464x325+551+108 74 $OUT/jimothy/jacket_run2.png
cutk $JR 431x336+1066+105 76 $OUT/jimothy/jacket_run3.png
cutk $JR 429x337+1561+105 76 $OUT/jimothy/jacket_run4.png
cutk $JR 430x338+63+478 76 $OUT/jimothy/jacket_run5.png
cutk $JR 429x339+562+475 78 $OUT/jimothy/jacket_run6.png
cutk $JR 457x326+1068+480 74 $OUT/jimothy/jacket_run7.png
cutk $JR 429x337+1561+478 76 $OUT/jimothy/jacket_run8.png
cutk $JA 405x513+48+59 121 $OUT/jimothy/jacket_rise.png
cutk $JA 361x412+365+304 96 $OUT/jimothy/jacket_fall.png
cutk $JA 385x209+651+597 45 $OUT/jimothy/jacket_crouch.png
cutk $JA 345x385+968+420 88 $OUT/jimothy/jacket_hurt.png
cutk $JA 317x495+1297+313 116 $OUT/jimothy/jacket_victory.png
cutk $JA 402x487+1557+320 114 $OUT/jimothy/jacket_throw.png

# ---- Enemies ----------------------------------------------------------------------
E=$C/07_enemy_sheet.jpg
cut $E 565x290+110+90   44 $OUT/enemies/seagull.png
cut $E 450x310+810+60   44 $OUT/enemies/crow.png
cut $E 470x490+1410+50  96 $OUT/enemies/freeze.png
cut $E 420x320+175+400  56 $OUT/enemies/scooter.png
cut $E 230x310+920+405  56 $OUT/enemies/cone.png
cut $E 505x220+1390+510 36 $OUT/enemies/slug.png
cut $E 380x335+175+765  64 $OUT/enemies/cart.png
cut $E 365x365+1505+725 80 $OUT/enemies/goose.png

# ---- Items ------------------------------------------------------------------------
I=$C/08_collectibles_sheet.jpg
cut $I 250x280+150+80   36 $OUT/items/latte.png
cut $I 290x280+490+70   40 $OUT/items/salmon.png
cut $I 270x270+880+80   40 $OUT/items/flower.png
cut $I 270x250+1270+90  44 $OUT/items/geoduck.png
cut $I 260x280+1660+70  40 $OUT/items/star.png
cut $I 270x270+880+440  40 $OUT/items/flannel.png
cut $I 270x280+1290+430 40 $OUT/items/jacket.png
cut $I 290x260+1660+450 40 $OUT/items/teriyaki.png
cut $I 290x250+880+805  40 $OUT/items/ticket.png
cut $I 250x265+1680+800 32 $OUT/ui/heart_full.png
# No Double Shot concept yet: two lattes side by side.
convert $OUT/items/latte.png \( $OUT/items/latte.png \) +append -resize x40 $OUT/items/doubleshot.png
convert $OUT/ui/heart_full.png -colorspace Gray -alpha on -channel A -evaluate multiply 0.45 +channel $OUT/ui/heart_empty.png
convert $OUT/items/geoduck.png -fill '#1C2426' -colorize 85% $OUT/ui/geoduck_silhouette.png

# ---- Higgsfield helpers ---------------------------------------------------------------
HF=art/higgsfield
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# cutfill <src> <geometry> <out> <resize-args...>: crop, flood-fill the grey ground from the
# corners (keeps glows and rim light), trim, resize.
cutfill() {
  local src="$1" geo="$2" out="$3"; shift 3
  local w=${geo%%x*} hh=${geo#*x}; hh=${hh%%+*}
  convert "$src" -crop "$geo" +repage -alpha set -fuzz 8% -fill none \
    -draw "matte 2,2 floodfill" -draw "matte $((w-3)),2 floodfill" \
    -draw "matte 2,$((hh-3)) floodfill" -draw "matte $((w-3)),$((hh-3)) floodfill" \
    -trim +repage "$@" "$out"
}
# keyout <src> <out> <fuzz>: remove every pixel near the sheet's background colour (for
# objects with enclosed gaps, like fence pickets).
keyout() {
  local bg; bg=$(convert "$1" -format '%[pixel:p{5,5}]' info:)
  convert "$1" -alpha set -fuzz "$3" -transparent "$bg" "$2"
}
# mirror <in> <out>: append a flopped copy so the strip wraps seamlessly left-right.
mirror() { convert "$1" \( +clone -flop \) +append +repage "$2"; }
# wrapblend <in> <out>: wrap a strip without mirroring it. The last 300 px are cross-faded into
# the first 300 px and then dropped, so the right edge runs straight on into the left edge. Only
# for open skies and water: hard shapes (towers, trees up close) would show as a faint ghost.
wrapblend() {
  local w; w=$(identify -format %w "$1")
  convert "$1" \( -clone 0 -crop 300x720+$((w - 300))+0 +repage \) \( -clone 0 -crop 300x720+0+0 +repage \) \
    \( -size 720x300 gradient:white-black -rotate 90 \) \( -clone 1,2,3 -composite \) -delete 1-3 \
    \( -clone 0 -crop $((w - 300))x720+0+0 +repage \) -delete 0 +swap -geometry +0+0 -composite "$2"
}

# ---- Blocks -------------------------------------------------------------------------
# Chalkboard "?" block: keep the golden glow around the frame. The 2048 px sheet is scaled so
# the wooden frame is ~48 px; the glow spills past it (the body is still 48x48).
convert $HF/05_qblock.jpg -resize 72x72 -alpha set -fuzz 6% -fill none \
  -draw "matte 1,1 floodfill" -draw "matte 70,1 floodfill" -draw "matte 1,70 floodfill" -draw "matte 70,70 floodfill" \
  $OUT/blocks/qblock.png
convert $HF/06_qblock_used.jpg -resize 72x72 -alpha set -fuzz 6% -fill none \
  -draw "matte 1,1 floodfill" -draw "matte 70,1 floodfill" -draw "matte 1,70 floodfill" -draw "matte 70,70 floodfill" \
  $OUT/blocks/qblock_used.png
cutfill $HF/07_brick.jpg 1300x1340+376+352 $OUT/blocks/brick.png -resize '48x48!'
cutfill $HF/17_fx.jpg 360x290+1040+430 $OUT/blocks/brick_bit.png -resize x20
cutfill $HF/17_fx.jpg 260x330+156+400 $OUT/blocks/raindrop.png -resize x18
cutfill $HF/17_fx.jpg 470x330+500+375 $OUT/blocks/puff.png -resize x28
cutfill $HF/17_fx.jpg 450x450+1493+345 $OUT/blocks/sparkle.png -resize 96x96
# Coffee stand checkpoint: full colour when lit, dim and desaturated before you touch it.
cutfill $HF/08_coffee_stand.jpg 1240x1560+414+120 $OUT/blocks/checkpoint_on.png -resize x96
convert $OUT/blocks/checkpoint_on.png -modulate 62,25 $OUT/blocks/checkpoint_off.png
cutfill $HF/09_bus.jpg 1640x660+186+130 $OUT/blocks/bus.png -resize x110

# ---- Props (decor sprites placed by `prop` objects in the map) ------------------------
cutfill $HF/00_cedar.jpg 1080x1960+140+60 $OUT/props/cedar.png -resize x430
P=$HF/10_props_a.jpg
cutfill $P 640x420+40+100   $OUT/props/stump.png    -resize x64
cutfill $P 660x500+710+60   $OUT/props/fern.png     -resize x60
cutfill $P 380x470+1530+55  $OUT/props/lantern.png  -resize x44
cutfill $P 330x560+180+555  $OUT/props/busstop.png  -resize x150
cutfill $P 780x320+590+700  $OUT/props/puddle.png   -resize 96x
B=$HF/11_props_b.jpg
cutfill $B 720x700+50+255   $OUT/props/freebox.png  -resize x96
cutfill $B 380x400+747+480  $OUT/props/compost.png  -resize x62
cutfill $B 275x380+1140+486 $OUT/props/bin_blue.png  -resize x72
cutfill $B 275x380+1425+486 $OUT/props/bin_green.png -resize x72
cutfill $B 270x380+1712+486 $OUT/props/bin_black.png -resize x72
convert $HF/12_porch.jpg -crop 96x380+699+328 +repage -resize '14x96!' $OUT/props/column.png
cutfill $HF/13_signboard.jpg 1280x1290+370+150 $OUT/props/signboard.png -resize 320x

# ---- World 1 tileset (48 px tiles, 1 px extrusion, margin 2 / spacing 4) ---------------
T=$TMP/tiles; mkdir -p $T
put() { cp "$1" $T/$(printf '%02d' "$2").png; }
crop48() { convert "$1" -crop "48x48+$2+$3" +repage "$4"; }
# Sidewalk ground (ids 1-4 top, 5-8 soil underneath): a 2-tile-tall strip, mirrored to wrap.
convert $HF/02_ground_sidewalk.jpg -resize x96 -crop 96x96+40+0 +repage $TMP/side96.png
mirror $TMP/side96.png $TMP/side.png
for i in 0 1 2 3; do crop48 $TMP/side.png $((i*48)) 0 $T/top.png; put $T/top.png $((1+i)); crop48 $TMP/side.png $((i*48)) 48 $T/soil.png; put $T/soil.png $((5+i)); done
# Grass ground (ids 9-12 top, 13-16 soil). The grey sky above the blades is keyed out.
keyout $HF/03_ground_grass.jpg $TMP/grass_k.png 7%
convert $TMP/grass_k.png -resize x96 -crop 96x96+40+0 +repage $TMP/grass96.png
mirror $TMP/grass96.png $TMP/grass.png
for i in 0 1 2 3; do crop48 $TMP/grass.png $((i*48)) 0 $T/top.png; put $T/top.png $((9+i)); crop48 $TMP/grass.png $((i*48)) 48 $T/soil.png; put $T/soil.png $((13+i)); done
# Mossy cobblestone (ids 17-20): the four quadrants of one 96 px patch, slightly darkened so
# walls sit back from the gameplay layer. Tiles repeat as a 2x2 block (no mirroring).
convert $HF/04_cobble_texture.jpg -resize 176x176 -crop 96x96+40+40 +repage -modulate 78,80 $TMP/cob.png
crop48 $TMP/cob.png 0 0 $T/a.png;   put $T/a.png 17
crop48 $TMP/cob.png 48 0 $T/b.png;  put $T/b.png 18
crop48 $TMP/cob.png 0 48 $T/c2.png; put $T/c2.png 19
crop48 $TMP/cob.png 48 48 $T/d.png; put $T/d.png 20
# Wooden picket fence: ids 21-22 the top half (one-way platforms), 23-24 the lower half
# (fence body under stepped platforms). Keyed out globally so the gaps between pickets clear.
convert $HF/01_fence.jpg -crop 2048x423+0+238 +repage $TMP/fence_c.png
keyout $TMP/fence_c.png $TMP/fence_k.png 9%
convert $TMP/fence_k.png -resize x96 -crop 48x96+60+0 +repage $TMP/fence48.png
mirror $TMP/fence48.png $TMP/fence.png
crop48 $TMP/fence.png 0 0 $T/f.png;   put $T/f.png 21
crop48 $TMP/fence.png 48 0 $T/f.png;  put $T/f.png 22
crop48 $TMP/fence.png 0 48 $T/f.png;  put $T/f.png 23
crop48 $TMP/fence.png 48 48 $T/f.png; put $T/f.png 24
# Craftsman porch roof shingles (ids 25-26 upper row, 27-28 eave row), solid.
convert $HF/12_porch.jpg -crop 1000x200+500+125 +repage -resize 'x96!' -crop 48x96+80+0 +repage $TMP/roof48.png
mirror $TMP/roof48.png $TMP/roof.png
crop48 $TMP/roof.png 0 0 $T/r.png;   put $T/r.png 25
crop48 $TMP/roof.png 48 0 $T/r.png;  put $T/r.png 26
crop48 $TMP/roof.png 0 48 $T/r.png;  put $T/r.png 27
crop48 $TMP/roof.png 48 48 $T/r.png; put $T/r.png 28
# Storm drain grate (ids 29-30), solid.
cutfill $HF/10_props_a.jpg 640x330+1362+690 $TMP/drain.png -resize '96x48!'
crop48 $TMP/drain.png 0 0 $T/d.png;  put $T/d.png 29
crop48 $TMP/drain.png 48 0 $T/d.png; put $T/d.png 30
# Pothole puddle (id 31, hazard): from the enemy sheet, sat on the bottom edge of its tile.
cutfill $C/07_enemy_sheet.jpg 680x220+690+850 $TMP/pot.png -resize 48x
convert -size 48x48 xc:none $TMP/pot.png -gravity south -composite $T/p.png; put $T/p.png 31
convert -size 48x48 xc:none $T/32.png
for f in $T/[0-9][0-9].png; do
  convert "$f" -set option:distort:viewport 50x50-1-1 -virtual-pixel edge -distort SRT 0 +repage "$f"
done
montage $T/[0-9][0-9].png -tile 8x -geometry 50x50+1+1 -background none -depth 8 public/assets/tilesets/ballard.png
identify public/assets/tilesets/ballard.png

# ---- Backgrounds -------------------------------------------------------------------
BG=public/assets/backgrounds
# far: sky, Olympics and distant cedars, cross-faded at the ends so it wraps (a mirrored copy
# made a butterfly-symmetric sky).
convert $HF/14_bg_far.jpg -resize x720 $TMP/far.png
wrapblend $TMP/far.png $TMP/far2.png
convert $TMP/far2.png -quality 84 $BG/bg_ballard_far.jpg
# mid: craftsman houses with their grey ground keyed out.
convert $HF/15_bg_mid.jpg -crop 2048x740+0+20 +repage -alpha set -fuzz 7% -fill none \
  -draw "matte 2,2 floodfill" -draw "matte 2045,2 floodfill" -resize x430 $TMP/mid.png
mirror $TMP/mid.png $BG/bg_ballard_mid.png
# near: ferns along the bottom edge.
convert $HF/16_bg_near.jpg -alpha set -fuzz 8% -fill none \
  -draw "matte 2,2 floodfill" -draw "matte 2045,2 floodfill" -resize x260 -modulate 62,70 $TMP/near.png
mirror $TMP/near.png $BG/bg_ballard_near.png
# title key art + world map backdrop (both from the concept set)
# the title is a short painted loop of that key art (rain, puddles, Jimothy looking around); the
# still shown while it streams in is the loop's own first frame, so the fade between them is seamless
cp $HF/210_title_loop.mp4 $BG/title_loop.mp4
ffmpeg -v error -y -i $HF/210_title_loop.mp4 -an -c:v libvpx-vp9 -b:v 0 -crf 30 -row-mt 1 -deadline good -cpu-used 2 $BG/title_loop.webm
ffmpeg -v error -y -i $HF/210_title_loop.mp4 -vframes 1 -q:v 2 $TMP/title_first.png
convert $TMP/title_first.png -resize 1280x720 -quality 85 $BG/title_keyart.jpg
convert $C/03_bg_world1_ballard.jpg -resize 1280x720^ -gravity center -extent 1280x720 -blur 0x6 -modulate 70,80 -quality 80 $BG/worldmap.jpg
# ---- Touch controller (DOM panels beside the game, not over it) -----------------------
UI=public/assets/ui; mkdir -p $UI
uicut() { # uicut <src> <out> <size>: flood-fill the grey ground away, trim, square-pad, resize
  local src="$1" out="$2" size="$3"
  convert "$src" -alpha set -fuzz 9% -fill none \
    -draw "matte 2,2 floodfill" -draw "matte 2045,2 floodfill" -draw "matte 2,2045 floodfill" -draw "matte 2045,2045 floodfill" \
    -trim +repage "$TMP/uicut.png"
  local side; side=$(convert "$TMP/uicut.png" -format '%[fx:max(w,h)]' info:)
  convert "$TMP/uicut.png" -gravity center -background none -extent "${side}x${side}" \
    -resize "${size}x${size}" -depth 8 "$out"
}
uicut $HF/20_btn_dpad.jpg  $UI/dpad.png  256
uicut $HF/21_btn_a.jpg     $UI/btn_a.png 176
uicut $HF/22_btn_b.jpg     $UI/btn_b.png 176
uicut $HF/23_btn_jump.jpg  $UI/btn_jump.png 196
uicut $HF/24_btn_pause.jpg $UI/btn_pause.png 112
convert $HF/25_panel_wood.jpg -resize 360x -quality 80 $UI/panel.jpg
# World 1 map (Ballard: the neighbourhood, the Locks, Golden Gardens)
convert $HF/26_map_ballard.jpg -resize '1280x720!' -quality 86 $BG/map_ballard.jpg
# Opening scene panels (story beats: the den, the porch, the truck, the stump)
ST=public/assets/story; mkdir -p $ST
for n in den porch truck stump; do
  f=$(ls $HF/3?_story_$n.jpg)
  convert "$f" -resize '1280x720^' -gravity center -extent 1280x720 -quality 84 $ST/$n.jpg
done

# ======================================================================================
# 1-2 "The Locks" and 1-3 "Golden Gardens at Dusk" (art/higgsfield 40-66)
# ======================================================================================
# ---- Enemies: crow (walk / shell / flying with a geoduck), Canada Goose boss poses --------
cutfill $HF/46_crow_sheet.jpg 649x467+1311+382 $OUT/enemies/crow_walk.png -resize x48
cutfill $HF/46_crow_sheet.jpg 465x460+117+358  $OUT/enemies/crow_shell.png -resize x40
cutfill $HF/46_crow_sheet.jpg 665x768+641+144  $OUT/enemies/crow_fly.png -resize x84

# ---- enemy animation frames (sheets 206-208) ----
SG=art/higgsfield/206_seagull_flap.jpg; SL=art/higgsfield/207_slug_crawl.jpg
cutk $SG 420x421+266+25 63 $OUT/enemies/seagull_flap1.png
cutk $SG 458x303+792+142 44 $OUT/enemies/seagull_flap2.png
cutk $SG 405x241+1389+209 34 $OUT/enemies/seagull_flap3.png
cutk $SL 610x164+81+172 23 $OUT/enemies/slug_crawl1.png
cutk $SL 502x228+782+103 33 $OUT/enemies/slug_crawl2.png
cutk $SL 612x270+1363+65 41 $OUT/enemies/slug_crawl3.png
CR=art/higgsfield/208_crow_flap.jpg
cutk $CR 466x488+122+148 84 $OUT/enemies/crow_flap1.png
cutk $CR 698x313+679+292 52 $OUT/enemies/crow_flap2.png
cutk $CR 500x328+1442+315 55 $OUT/enemies/crow_flap3.png
G=$HF/57_goose_sheet.jpg
cutfill $G 303x543+96+300   $OUT/enemies/goose_honk.png   -resize x124
cutfill $G 618x344+464+498  $OUT/enemies/goose_charge.png -resize x82
cutfill $G 466x536+1065+275 $OUT/enemies/goose_flap.png   -resize x118
cutfill $G 342x357+1608+491 $OUT/enemies/goose_stun.png   -resize x86
cutfill $HF/66_cart_logpile.jpg 721x742+158+209 $OUT/enemies/cart_run.png -resize x66
# ---- Mechanism sprites (blocks atlas) -----------------------------------------------------
cutfill $HF/44_lock_gate.jpg 523x1457+313+304 $OUT/blocks/lockgate.png -resize '96x264!'
cutfill $HF/45_salmon.jpg 1373x644+296+253 $OUT/blocks/salmon.png -resize 132x
cutfill $HF/53_seesaw.jpg 1498x232+285+170 $OUT/blocks/seesaw_log.png -resize 300x
cutfill $HF/53_seesaw.jpg 420x300+720+470 $OUT/blocks/seesaw_rock.png -resize x70
cutfill $HF/54_bonfire.jpg 1414x1229+317+505 $OUT/blocks/bonfire.png -resize x84
cutfill $HF/48_lock_boat.jpg 980x353+491+259 $OUT/blocks/boat.png -resize x120
cutfill $HF/56_kayak.jpg 1634x280+222+305 $OUT/blocks/kayak.png -resize 220x
cutfill $HF/49_locks_props.jpg 427x179+66+555 $OUT/blocks/slime.png -resize '96x26!'
cutfill $HF/66_cart_logpile.jpg 888x581+1038+331 $OUT/blocks/logpile.png -resize x96
# ---- Props ----------------------------------------------------------------------------------
cutfill $HF/47_sea_lion.jpg 1407x803+376+181 $OUT/props/sealion.png -resize x150
L=$HF/49_locks_props.jpg
cutfill $L 257x338+543+407  $OUT/props/bollard.png   -resize x56
cutfill $L 370x244+860+518  $OUT/props/rope.png      -resize x36
cutfill $L 295x401+1279+350 $OUT/props/lifering.png  -resize x80
cutfill $L 283x378+1662+365 $OUT/props/fishwindow.png -resize x96
cutfill $HF/55_bathhouse.jpg 1605x760+222+198 $OUT/props/bathhouse.png -resize x300
BP=$HF/58_beach_props.jpg
cutfill $BP 350x406+49+320   $OUT/props/dunegrass.png  -resize x70
cutfill $BP 569x364+434+393  $OUT/props/picnic.png     -resize x72
cutfill $BP 310x319+1004+432 $OUT/props/driftstump.png -resize x60
cutfill $BP 247x359+1333+366 $OUT/props/beachsign.png  -resize x84
cutfill $BP 401x310+1604+427 $OUT/props/stones.png     -resize x52
# ---- Tilesets: locks (concrete lock wall + dock) and beach (sand + driftwood) ---------------
# Same grid as ballard (8 columns, 48 px, 1 px extrusion). 16 tiles each:
#   1-4 surface top · 5-8 body · 9-10 one-way platform · 11-14 deep body · 15 hazard-free blank · 16 blank
tileset() { # tileset <name> <surface-src> <platform-src> <platform-geo> [rows of sky to drop] [wall-src]
  local name="$1" surf="$2" plat="$3" pgeo="$4" D=$TMP/ts_$1
  mkdir -p $D
  convert "$surf" -crop "2048x$((869-${5:-0}))+0+${5:-0}" +repage -resize x192 -crop 96x192+60+0 +repage $TMP/surf96.png
  mirror $TMP/surf96.png $TMP/surf.png
  for i in 0 1 2 3; do
    crop48 $TMP/surf.png $((i*48)) 0 $D/$(printf '%02d' $((1+i))).png
    crop48 $TMP/surf.png $((i*48)) 48 $D/$(printf '%02d' $((5+i))).png
    crop48 $TMP/surf.png $((i*48)) 96 $D/$(printf '%02d' $((11+i))).png
  done
  convert "$plat" -crop "$pgeo" +repage -resize 'x48!' $TMP/plat_c.png
  convert $TMP/plat_c.png -crop 48x48+90+0 +repage $TMP/plat48.png
  mirror $TMP/plat48.png $TMP/plat.png
  crop48 $TMP/plat.png 0 0 $D/09.png
  crop48 $TMP/plat.png 48 0 $D/10.png
  convert -size 48x48 xc:none $D/15.png
  convert -size 48x48 xc:none $D/16.png
  # optional third row: 17-20 a 2x2 wall patch (the sticky gum wall), 21 a gum splat hazard
  if [ -n "${6:-}" ]; then
    convert "$6" -resize 192x192 -crop 96x96+48+48 +repage $TMP/wall96.png
    crop48 $TMP/wall96.png 0 0 $D/17.png; crop48 $TMP/wall96.png 48 0 $D/18.png
    crop48 $TMP/wall96.png 0 48 $D/19.png; crop48 $TMP/wall96.png 48 48 $D/20.png
    convert $OUT/blocks/slime.png -modulate 105,150,50 -resize 46x16! $TMP/gumsplat.png
    convert -size 48x48 xc:none $TMP/gumsplat.png -gravity south -geometry +0+1 -composite $D/21.png
    for i in 22 23 24; do convert -size 48x48 xc:none $D/$i.png; done
  fi
  for f in $D/[0-9][0-9].png; do
    convert "$f" -set option:distort:viewport 50x50-1-1 -virtual-pixel edge -distort SRT 0 +repage "$f"
  done
  montage $D/[0-9][0-9].png -tile 8x -geometry 50x50+1+1 -background none -depth 8 public/assets/tilesets/$name.png
  identify public/assets/tilesets/$name.png
}
tileset locks $HF/42_concrete_tex.jpg $HF/64_dock_planks.jpg 1600x230+200+350
tileset beach $HF/52_sand_tex.jpg $HF/65_driftwood_platform.jpg 1300x210+640+275 118
# ---- Water (a tiling strip drawn in front of Jimothy over canals and the Sound) ------------
convert $HF/43_water_tex.jpg -resize x300 -crop 384x200+0+36 +repage $TMP/water.png
mirror $TMP/water.png $TMP/water2.png
convert $TMP/water2.png -depth 8 $BG/water.png
convert $TMP/water2.png -modulate 105,90,330 -fill '#ff9a5a' -colorize 18% -depth 8 $BG/water_dusk.png
# ---- Parallax --------------------------------------------------------------------------
convert $HF/40_locks_far.jpg -resize x720 $TMP/lf.png; wrapblend $TMP/lf.png $TMP/lf2.png
convert $TMP/lf2.png -quality 84 $BG/bg_locks_far.jpg
convert $HF/41_locks_mid.jpg -alpha set -fuzz 7% -fill none \
  -draw "matte 2,2 floodfill" -draw "matte 2045,2 floodfill" -draw "matte 2,866 floodfill" -draw "matte 2045,866 floodfill" \
  -trim +repage -resize x400 $TMP/lm.png
mirror $TMP/lm.png $BG/bg_locks_mid.png
convert $HF/50_dusk_far.jpg -resize x720 $TMP/df.png; wrapblend $TMP/df.png $TMP/df2.png
convert $TMP/df2.png -quality 84 $BG/bg_beach_far.jpg
# the grey shows through the branches too, so key it out everywhere (not just a flood fill)
# (220 is sheet 51 with the treetops it cut off painted in, so the canopy ends in its own silhouette;
# resized by width to keep sheet 51's scale)
convert $HF/220_dunes_mid_tops.jpg -crop 2720x1440+0+0 +repage $TMP/dm_c.png
dbg=$(convert $TMP/dm_c.png -format '%[pixel:p{2714,5}]' info:)
convert $TMP/dm_c.png -alpha set -fuzz 9% -transparent "$dbg" $TMP/dm_k.png
convert $TMP/dm_k.png -trim +repage -resize 1004x $TMP/dm.png
mirror $TMP/dm.png $BG/bg_beach_mid.png
# ---- Story panels: 1-2 and 1-3 cutscenes, World 1 postcard ---------------------------------
for pair in 60:locks_truck 61:herschel 62:goose_gang 63:postcard_w1; do
  n=${pair%%:*}; name=${pair#*:}
  f=$(ls $HF/${n}_*.jpg)
  convert "$f" -resize '1280x720^' -gravity center -extent 1280x720 -quality 84 $ST/$name.jpg
done

# ======================================================================================
# World 2 — Pike Place: 2-1 Market Arcade, 2-2 The Gum Wall, 2-3 Waterfront Run (70-94)
# ======================================================================================
# ---- Enemies -------------------------------------------------------------------------------
cutfill $HF/82_freeze_sheet.jpg 350x919+202+133 $OUT/enemies/freeze_idle.png -resize x96
cutfill $HF/82_freeze_sheet.jpg 349x949+707+122 $OUT/enemies/freeze_thaw.png -resize x98
cutfill $HF/83_scooter_sheet.jpg 849x649+88+261 $OUT/enemies/scooter_run.png -resize x58
cutfill $HF/88_seagull_flock.jpg 1622x1004+169+98 $OUT/enemies/flock.png -resize x300
# ---- Mechanisms and vehicles (blocks atlas) -------------------------------------------------
cutfill $HF/82_freeze_sheet.jpg 777x488+1174+416 $OUT/blocks/frost_ring.png -resize 220x
cutfill $HF/83_scooter_sheet.jpg 739x273+1108+642 $OUT/blocks/scooter_pad.png -resize 110x
cutfill $HF/80_market_stalls.jpg 481x606+861+257 $OUT/blocks/dahlia.png -resize x84
cutfill $HF/80_market_stalls.jpg 510x438+1437+435 $OUT/blocks/crate.png -resize '48x48!'
cutfill $HF/80_market_stalls.jpg 674x579+93+321 $OUT/blocks/icebox.png -resize 72x
cutfill $HF/86_waterfront_props.jpg 525x472+757+450 $OUT/blocks/aquarium.png -resize 64x
cutfill $HF/81_brass_pig.jpg 1082x916+485+152 $OUT/blocks/pig.png -resize x110
cutfill $HF/86_waterfront_props.jpg 510x569+1372+373 $OUT/blocks/handtruck.png -resize x110
cutfill $HF/87_water_taxi.jpg 1110x434+487+299 $OUT/blocks/watertaxi.png -resize x140
cutfill $HF/84_alley_props.jpg 523x721+581+209 $OUT/blocks/elevator.png -resize x150
cutfill $HF/85_great_wheel.jpg 560x540+1250+320 $OUT/blocks/gondola.png -resize 96x
cutfill $HF/79_fishmonger.jpg 542x1023+387+67 $OUT/blocks/fishmonger_throw.png -resize x150
cutfill $HF/79_fishmonger.jpg 620x1080+1200+60 $OUT/blocks/fishmonger_catch.png -resize x150
# ---- Props ----------------------------------------------------------------------------------
cutfill $HF/85_great_wheel.jpg 786x971+227+83 $OUT/props/wheel.png -resize x480
cutfill $HF/86_waterfront_props.jpg 403x806+196+138 $OUT/props/fry.png -resize x260
cutfill $HF/84_alley_props.jpg 520x777+39+157 $OUT/props/stagedoor.png -resize x150
cutfill $HF/84_alley_props.jpg 322x582+1105+346 $OUT/props/tourist.png -resize x110
cutfill $HF/84_alley_props.jpg 577x441+1431+484 $OUT/props/crownest.png -resize x60
cutfill $HF/80_market_stalls.jpg 674x579+93+321 $OUT/props/fishstall.png -resize x110
# ---- Tilesets: market (2-1), alley with the sticky gum wall (2-2), pier (2-3) ---------------
tileset market $HF/73_market_floor_tex.jpg $HF/64_dock_planks.jpg 1600x230+200+350 30
tileset alley $HF/75_cobble_alley_tex.jpg $HF/64_dock_planks.jpg 1600x230+200+350 110 $HF/74_gum_wall_tex.jpg
tileset pier $HF/78_boardwalk_tex.jpg $HF/78_boardwalk_tex.jpg 1600x120+200+135 130
# ---- Parallax --------------------------------------------------------------------------
convert $HF/70_pike_far.jpg -resize x720 $TMP/pf.png; mirror $TMP/pf.png $TMP/pf2.png
convert $TMP/pf2.png -quality 84 $BG/bg_pike_far.jpg
keygrey() { # keygrey <src> <out> <height> [sample-x sample-y]: global key of the flat grey
  local bg; bg=$(convert "$1" -format "%[pixel:p{${4:-2040},${5:-5}}]" info:)
  convert "$1" -alpha set -fuzz 8% -transparent "$bg" -trim +repage -resize "x$3" $TMP/kg.png
  mirror $TMP/kg.png "$2"
}
# the market facade has the neon sign on it, so no mirroring (it would read backwards) and only
# the outer grey is keyed (flood fill), not grey shades inside the buildings
# 222 is sheet 71 with the cut-off buildings finished (the tall brick corner gets its cornice and side
# wall, the far-left one its side wall), so both ends of the strip are a gap and it wraps cleanly
pbg=$(convert $HF/222_pike_mid_ends.jpg -format '%[pixel:p{5,5}]' info:)
convert $HF/222_pike_mid_ends.jpg -alpha set -fuzz 6% -fill none \
  -draw "matte 2,2 floodfill" -draw "matte 2717,2 floodfill" -draw "matte 1360,2 floodfill" \
  -draw "matte 2,1533 floodfill" -draw "matte 2717,1533 floodfill" \
  -fuzz 2.5% -transparent "$pbg" $TMP/pm.png
# the painted sky glows pale along the rooftops and the tall corner's wall: drop pale pixels within
# 5 px of the keyed sky, but not the string-light bulbs (white cores) and their glow
convert $TMP/pm.png \
  \( -clone 0 -alpha off -fuzz 10% -fill red -opaque "rgb(230,222,210)" -fill black +opaque red -fill white -opaque red \) \
  \( -clone 0 -alpha extract -negate -morphology Dilate Disk:5 \) \
  \( -clone 0 -alpha off -fuzz 3% -fill red -opaque white -fill black +opaque red -fill white -opaque red -morphology Dilate Disk:9 -negate \) \
  -delete 0 -compose multiply -flatten -negate $TMP/pmkeep.png
convert $TMP/pm.png -alpha extract $TMP/pmkeep.png -compose multiply -composite $TMP/pma.png
convert $TMP/pm.png $TMP/pma.png -alpha off -compose copyopacity -composite $TMP/pm2.png
convert $TMP/pm2.png -trim +repage -bordercolor none -border 24x0 -resize 48.5% $BG/bg_pike_mid.png
keygrey $HF/72_pike_near.jpg $BG/bg_pike_near.png 240
# 221 is sheet 76 with the top storeys and rooflines the sheet cut off painted in. Both ends are a
# wall that meets its mirror image, so the soft keyed rim is cut off (no sky sliver at the joins)
abg=$(convert $HF/221_alley_mid_roofs.jpg -format '%[pixel:p{1360,5}]' info:)
convert $HF/221_alley_mid_roofs.jpg -alpha set -fuzz 8% -transparent "$abg" -trim +repage \
  -gravity west -chop 23x0 -gravity east -chop 7x0 +gravity -resize x722 $TMP/am.png
mirror $TMP/am.png $BG/bg_alley_mid.png
keygrey $HF/77_waterfront_mid.jpg $BG/bg_waterfront_mid.png 400
# World 2 map (Pike Place and the waterfront only)
convert $HF/89_map_pike.jpg -resize '1280x720!' -quality 86 $BG/map_pike.jpg
# ---- Story panels -------------------------------------------------------------------------------
for pair in 90:market 91:fishmonger 92:gumwall 93:waterfront 94:postcard_w2; do
  n=${pair%%:*}; name=${pair#*:}
  f=$(ls $HF/${n}_*.jpg)
  convert "$f" -resize '1280x720^' -gravity center -extent 1280x720 -quality 84 $ST/$name.jpg
done
# ======================================================================================
# World 3 — Seattle Center at night: 3-1 Fountain Plaza, 3-2 Monorail, 3-3 The Line (100-120)
# ======================================================================================
# ---- Mechanisms and vehicles (blocks atlas) -------------------------------------------------
# the grey between the two cars' roof rails is enclosed, so seed a fill there too
convert $HF/104_monorail.jpg -crop 1758x375+162+265 +repage -alpha set -fuzz 8% -fill none \
  -draw "matte 2,2 floodfill" -draw "matte 1755,2 floodfill" -draw "matte 2,372 floodfill" -draw "matte 1755,372 floodfill" \
  -draw "matte 773,6 floodfill" -draw "matte 773,14 floodfill" -trim +repage -resize 1000x $OUT/blocks/monorail.png
cutfill $HF/105_gantry_beam_billboard.jpg 567x263+92+153 $OUT/blocks/gantry.png -resize 240x
cutfill $HF/108_geyser.jpg 684x248+61+792 $OUT/blocks/geyser_base.png -resize 110x
cutfill $HF/108_geyser.jpg 278x910+930+119 $OUT/blocks/geyser_jet.png -resize x300
cutfill $HF/108_geyser.jpg 297x256+1572+752 $OUT/blocks/splash.png -resize 80x
cutfill $HF/111_awning_umbrella_doors.jpg 578x440+611+358 $OUT/blocks/umbrella.png -resize 150x
cutfill $HF/111_awning_umbrella_doors.jpg 248x503+1662+321 $OUT/blocks/backdoor.png -resize x150
cutfill $HF/113_monorail_station.jpg 1473x785+254+84 $OUT/blocks/station.png -resize 420x
# ---- Props ----------------------------------------------------------------------------------
cutfill $HF/105_gantry_beam_billboard.jpg 597x291+732+137 $OUT/props/beam.png -resize 288x
# the lower of the two billboards; flood-fill from the corners and from the fog between its legs
convert $HF/105_gantry_beam_billboard.jpg -crop 545x534+1418+346 +repage -alpha set -fuzz 8% -fill none \
  -draw "matte 2,2 floodfill" -draw "matte 542,2 floodfill" -draw "matte 2,531 floodfill" -draw "matte 542,531 floodfill" \
  -draw "matte 250,470 floodfill" -draw "matte 250,525 floodfill" -draw "matte 150,500 floodfill" -draw "matte 350,500 floodfill" \
  -trim +repage -resize 300x $OUT/props/billboard.png
cutfill $HF/109_glass_lamp_roof.jpg 832x339+82+582 $OUT/props/glasstube.png -resize 300x
cutfill $HF/109_glass_lamp_roof.jpg 284x784+996+126 $OUT/props/lamp.png -resize x260
cutfill $HF/109_glass_lamp_roof.jpg 700x361+1280+538 $OUT/props/wavyroof.png -resize 300x
cutfill $HF/111_awning_umbrella_doors.jpg 555x296+51+432 $OUT/props/awning.png -resize 200x
cutfill $HF/111_awning_umbrella_doors.jpg 349x546+1183+309 $OUT/props/soldout.png -resize x170
cutfill $HF/112_fountain_kids.jpg 1683x726+173+218 $OUT/props/fountainkids.png -resize x200
# ---- Tileset: wet plaza paving (3-1, 3-2 stations); 3-3 reuses the Post Alley cobbles --------
tileset plaza $HF/103_plaza_tex.jpg $HF/105_gantry_beam_billboard.jpg 500x100+760+165 0
# ---- Parallax --------------------------------------------------------------------------
convert $HF/100_center_far.jpg -resize x720 $TMP/cf.png; wrapblend $TMP/cf.png $TMP/cf2.png
convert $TMP/cf2.png -quality 84 $BG/bg_center_far.jpg
convert $HF/106_downtown_far.jpg -resize x720 $TMP/mf.png; mirror $TMP/mf.png $TMP/mf2.png
convert $TMP/mf2.png -quality 84 $BG/bg_downtown_far.jpg
# the museum and the fountain: flood-fill the outer grey only (the domes hold grey glass)
convert $HF/101_center_mid.jpg -crop 2048x780+0+0 +repage -alpha set -fuzz 6% -fill none \
  -draw "matte 2,2 floodfill" -draw "matte 2045,2 floodfill" -draw "matte 1024,2 floodfill" \
  -trim +repage -resize x380 $TMP/cm.png
mirror $TMP/cm.png $BG/bg_center_mid.png
keygrey $HF/102_center_near.jpg $BG/bg_center_near.png 220
convert $HF/107_rooftops_mid.jpg -crop 2048x800+0+0 +repage $TMP/rt.png
keygrey $TMP/rt.png $BG/bg_rooftops_mid.png 420
keygrey $HF/110_restaurant_mid.jpg $BG/bg_restaurant_mid.png 440
# rain: white streaks on black, drawn with ADD blending so the black drops out
convert $HF/115_rain_streaks.jpg -resize '1280x720!' -quality 80 $BG/rain.jpg
# World 3 map (Seattle Center and the monorail downtown)
convert $HF/114_map_center.jpg -resize '1280x720!' -quality 86 $BG/map_center.jpg
# ---- Story panels -------------------------------------------------------------------------------
for pair in 116:center 117:poster 118:monorail 119:line 120:postcard_w3; do
  n=${pair%%:*}; name=${pair#*:}
  f=$(ls $HF/${n}_*.jpg)
  convert "$f" -resize '1280x720^' -gravity center -extent 1280x720 -quality 84 $ST/$name.jpg
done
# ======================================================================================
# World 4 — Fremont: 4-1 Sunday Market, 4-2 Under the Bridge, 4-BOSS The Bridge Troll (121-139)
# Everything here goes in the `fremont` atlas, which loads when you first reach World 4 (not at
# boot). Crop boxes come from a connected-components pass over each grey sheet.
# ======================================================================================
F4=$OUT/fremont
# ---- Market: canopy trampolines, furniture stairs, trestle table ---------------------------
# the canopy's inside is grey sheet too: seed a fill under the awning as well as at the corners
canopy() { convert $HF/125_canopy_furniture.jpg -crop "$1" +repage -alpha set -fuzz 8% -fill none \
  -draw "matte 2,2 floodfill" -draw "matte 490,2 floodfill" -draw "matte 2,496 floodfill" -draw "matte 490,496 floodfill" \
  -draw "matte 246,330 floodfill" -draw "matte 120,330 floodfill" -draw "matte 370,330 floodfill" \
  -trim +repage -resize 156x "$2"; }
canopy 496x500+49+311 $F4/canopy_teal.png
canopy 495x500+585+311 $F4/canopy_orange.png
cutfill $HF/125_canopy_furniture.jpg 337x513+1102+336 $F4/furniture.png -resize x170
cutfill $HF/125_canopy_furniture.jpg 559x205+1458+612 $F4/table.png -resize 190x
# ---- Solstice cyclists (moving platforms) ---------------------------------------------------
cutfill $HF/126_cyclists.jpg 769x658+180+244 $F4/cyclist_yellow.png -resize x118
cutfill $HF/126_cyclists.jpg 767x659+1128+243 $F4/cyclist_purple.png -resize x118
# ---- Props: signpost, dinosaur topiary, the big guy statue, rocket, dandelions ---------------
cutfill $HF/127_fremont_props.jpg 321x853+62+139 $F4/signpost.png -resize x280
# the hedge's fuzzy edge needs a looser key than the hard-edged props
convert $HF/127_fremont_props.jpg -crop 464x702+346+295 +repage -alpha set -fuzz 16% -fill none \
  -draw "matte 2,2 floodfill" -draw "matte 461,2 floodfill" -draw "matte 2,699 floodfill" -draw "matte 461,699 floodfill" \
  -trim +repage -resize x230 $F4/dino.png
cutfill $HF/127_fremont_props.jpg 442x865+849+154 $F4/statue.png -resize x290
cutfill $HF/127_fremont_props.jpg 314x732+1328+266 $F4/rocket.png -resize x300
cutfill $HF/127_fremont_props.jpg 325x536+1662+437 $F4/dandelions.png -resize x110
# ---- Under the bridge: hubcap boss door, car husk, rebar, waterfall pipe, crow nest ---------
cutfill $HF/133_hubcap_husk_rebar.jpg 792x681+58+29 $F4/hubcap.png -resize x190
cutfill $HF/133_hubcap_husk_rebar.jpg 1010x428+942+50 $F4/carhusk.png -resize 160x
cutfill $HF/133_hubcap_husk_rebar.jpg 943x335+64+758 $F4/rebar.png -resize 240x
cutfill $HF/133_hubcap_husk_rebar.jpg 410x616+952+500 $F4/waterfall.png -resize x260
cutfill $HF/133_hubcap_husk_rebar.jpg 608x449+1379+615 $F4/nest.png -resize 96x
# ---- The Bridge Troll: idle, wind-up, throw, dazed (art faces left) -------------------------
cutfill $HF/134_troll_poses.jpg 386x600+64+216 $F4/troll_idle.png -resize x300
cutfill $HF/134_troll_poses.jpg 482x769+518+47 $F4/troll_raise.png -resize x300
cutfill $HF/134_troll_poses.jpg 548x763+999+61 $F4/troll_throw.png -resize x300
cutfill $HF/134_troll_poses.jpg 499x538+1507+301 $F4/troll_dazed.png -resize x200
# despeck: a crop box can catch a sliver of the neighbouring object; keep only big pieces
for f in $F4/*.png; do
  convert "$f" -alpha extract -threshold 50% -define connected-components:area-threshold=400 \
    -define connected-components:mean-color=true -connected-components 8 $TMP/mask.png
  convert "$f" \( +clone -alpha extract $TMP/mask.png -compose multiply -composite \) \
    -alpha off -compose copy_opacity -composite -trim +repage "$f"
done
# ---- Tilesets: brick street (4-1), mossy concrete with rebar ledges (4-2, boss) -------------
tileset fremont $HF/124_brick_tex.jpg $HF/125_canopy_furniture.jpg 547x52+1464+622 62
# scaffold boards under the bridge: the weathered dock planks from the Locks
tileset bridge $HF/131_concrete_tex.jpg $HF/64_dock_planks.jpg 1600x230+200+350 48
# ---- Parallax --------------------------------------------------------------------------
convert $HF/121_fremont_far.jpg -resize x720 $TMP/ff.png; mirror $TMP/ff.png $TMP/ff2.png
convert $TMP/ff2.png -quality 84 $BG/bg_fremont_far.jpg
keygrey $HF/122_fremont_mid.jpg $BG/bg_fremont_mid.png 400
keygrey $HF/123_fremont_near.jpg $BG/bg_fremont_near.png 200
convert $HF/129_bridge_far.jpg -resize x720 $TMP/bf.png; mirror $TMP/bf.png $TMP/bf2.png
convert $TMP/bf2.png -quality 84 $BG/bg_bridge_far.jpg
keygrey $HF/130_pillars_mid.jpg $BG/bg_pillars_mid.png 720 840 400
# the far, washed-out pillars glow against the dark under-bridge sky: sink pale greys into teal shadow.
# The sink fades in with paleness and greyness (a hard cut-off left light/dark speckles on the grey
# pillars), and the keyed edge is cleaned: specks and pinholes dropped, then a soft 1 px edge.
convert $BG/bg_pillars_mid.png -channel RGB \
  -fx 'sat=max(r,max(g,b))-min(r,min(g,b)); kk=clamp((0.14-sat)/0.06)*clamp((lightness-0.33)/0.16); u*(1-0.58*kk)+0.02*kk' \
  +channel \( +clone -alpha extract -morphology open disk:1.5 -morphology close disk:1.5 -blur 0x0.7 \) \
  -alpha off -compose copy_opacity -composite $BG/bg_pillars_mid.png
# World 4 map (the market, the bridge, the troll's cave)
convert $HF/135_map_fremont.jpg -resize '1280x720!' -quality 86 $BG/map_fremont.jpg
# ---- Story panels -------------------------------------------------------------------------------
for pair in 136:sunday 137:bridge 138:troll 139:postcard_w4; do
  n=${pair%%:*}; name=${pair#*:}
  f=$(ls $HF/${n}_*.jpg)
  convert "$f" -resize '1280x720^' -gravity center -extent 1280x720 -quality 84 $ST/$name.jpg
done
# ======================================================================================
# World 5 — The Ferry: 5-1 Walk-On Passenger, 5-2 Home, the ending (141-161)
# Everything here goes in the `ferry` atlas, which loads when you first reach World 5.
# ======================================================================================
F5=$OUT/ferry
# ---- Ferry props: cargo crate (sliding one-way platform), life ring, bench, snack bar, ramp ---
cutfill $HF/145_ferry_props.jpg 368x308+64+426 $F5/crate.png -resize 96x
cutfill $HF/145_ferry_props.jpg 281x286+491+432 $F5/lifering.png -resize 56x
cutfill $HF/145_ferry_props.jpg 360x255+824+477 $F5/bench.png -resize 120x
cutfill $HF/145_ferry_props.jpg 398x361+1205+374 $F5/snackbar.png -resize x190
cutfill $HF/145_ferry_props.jpg 378x246+1622+493 $F5/ramp.png -resize 200x
# ---- Orcas: the breaching platform, a back-and-fin, a spray plume ---------------------------
cutfill $HF/146_orca.jpg 790x620+42+232 $F5/orca.png -resize 190x
cutfill $HF/146_orca.jpg 721x308+758+494 $F5/orca_back.png -resize 170x
cutfill $HF/146_orca.jpg 421x560+1544+239 $F5/splash.png -resize x150
# ---- Car deck: a hatchback, a pickup, the passengers who take photos -----------------------
# (the 147 sheet drew each car twice, overlapping: the cars come from the clean 161 sheet)
cutfill $HF/161_cars.jpg 575x278+196+350 $F5/car.png -resize 200x
cutfill $HF/161_cars.jpg 826x328+1072+300 $F5/pickup.png -resize 250x
# the passengers came with a pale sticker glow: eat into the edge to lose it
cutfill $HF/147_cars_passengers.jpg 513x372+1464+402 $F5/passengers.png -channel A -morphology Erode Disk:10 +channel -trim +repage -resize x150
# ---- The wheelhouse and its bridge wing (Geoduck #3 sits up there) ------------------------
cutfill $HF/148_wheelhouse.jpg 1673x1004+181+59 $F5/wheelhouse.png -resize 560x
# ---- Home: the cedar with its glowing hollow, Mom, ferns, a mossy log ---------------------
# the sky between the cedar's branches is enclosed, so key the sheet grey everywhere (nothing on it is grey)
convert $HF/153_forest_props.jpg -crop 812x1093+43+0 +repage -alpha set -fuzz 8% \
  -transparent "$(convert $HF/153_forest_props.jpg -format '%[pixel:p{5,5}]' info:)" -trim +repage -resize x640 $F5/cedar.png
cutfill $HF/153_forest_props.jpg 309x385+861+680 $F5/mom.png -resize x110
cutfill $HF/153_forest_props.jpg 426x449+1177+627 $F5/ferns.png -resize x120
cutfill $HF/153_forest_props.jpg 382x239+1607+816 $F5/log.png -resize 150x
for f in $F5/*.png; do
  convert "$f" -alpha extract -threshold 50% -define connected-components:area-threshold=400 \
    -define connected-components:mean-color=true -connected-components 8 $TMP/mask.png
  convert "$f" \( +clone -alpha extract $TMP/mask.png -compose multiply -composite \) \
    -alpha off -compose copy_opacity -composite -trim +repage "$f"
done
# ---- Tilesets: green steel deck over a white hull (5-1), moss and roots (5-2) --------------
tileset deck $HF/144_deck_tex.jpg $HF/64_dock_planks.jpg 1600x230+200+350
tileset forest $HF/152_moss_tex.jpg $HF/64_dock_planks.jpg 1600x230+200+350 58
# ---- Parallax --------------------------------------------------------------------------
convert $HF/141_ferry_far.jpg -resize x720 $TMP/sf.png; wrapblend $TMP/sf.png $TMP/sf2.png
convert $TMP/sf2.png -quality 84 $BG/bg_sound_far.jpg
# the cabin's shaded white walls are as grey as the sheet: flood the sky in from the top edge only
cbg=$(convert $HF/142_ferry_cabin_mid.jpg -format '%[pixel:p{5,5}]' info:)
convert $HF/142_ferry_cabin_mid.jpg -alpha set -fuzz 4% -fill none \
  -draw "matte 2,2 floodfill" -draw "matte 400,2 floodfill" -draw "matte 800,2 floodfill" -draw "matte 1200,2 floodfill" \
  -draw "matte 1600,2 floodfill" -draw "matte 2045,2 floodfill" -draw "matte 2,700 floodfill" -draw "matte 2045,700 floodfill" \
  -trim +repage -resize x420 $TMP/cab.png
mirror $TMP/cab.png $BG/bg_cabin_mid.png
# the railing sits behind the deck tiles: tall enough that its top shows over the deck
keygrey $HF/143_ferry_rail_near.jpg $BG/bg_rail_near.png 230 1024 5
convert $HF/150_forest_far.jpg -resize x720 $TMP/hf.png; mirror $TMP/hf.png $TMP/hf2.png
convert $TMP/hf2.png -quality 84 $BG/bg_island_far.jpg
keygrey $HF/151_forest_mid.jpg $BG/bg_cedars_mid.png 720 5 5
# full screen height, so the trunks run off the top of the screen (Rainier shows between them)
# World 5 map (the terminal, the crossing, the island and its cedar); the credits backdrop
convert $HF/149_map_ferry.jpg -resize '1280x720!' -quality 86 $BG/map_ferry.jpg
convert $HF/159_credits_bg.jpg -resize '1280x720^' -gravity center -extent 1280x720 -quality 84 $BG/credits.jpg
# ---- Story panels: boarding, the island, the crate, Mom, the new cedar ----------------------------
for pair in 154:ferry 155:island 156:crate 157:mom 160:cedar; do
  n=${pair%%:*}; name=${pair#*:}
  f=$(ls $HF/${n}_*.jpg)
  convert "$f" -resize '1280x720^' -gravity center -extent 1280x720 -quality 84 $ST/$name.jpg
done
# ======================================================================================
# Secret — Capitol Hill After Dark (162-172). Everything here goes in the `capitol` atlas.
# ======================================================================================
FS=$OUT/capitol
# ---- Bubble-tea bounce pads, the cone fountain, neon mic, disco ball, a sound wave --------
cutfill $HF/166_capitol_props.jpg 286x506+59+308 $FS/bubbletea_milk.png -resize 84x
cutfill $HF/166_capitol_props.jpg 288x506+379+308 $FS/bubbletea_taro.png -resize 84x
cutfill $HF/166_capitol_props.jpg 365x510+677+329 $FS/cone.png -resize x260
cutfill $HF/166_capitol_props.jpg 264x405+1054+375 $FS/neonmic.png -resize x130
cutfill $HF/166_capitol_props.jpg 317x287+1361+444 $FS/discoball.png -resize 96x
cutfill $HF/166_capitol_props.jpg 265x247+1720+445 $FS/soundwave.png -resize x76
# ---- The Crow DJ (art faces left): bobbing, scratching, dizzy; and the DJ booth ------------
cutfill $HF/168_crow_dj.jpg 406x429+66+202 $FS/crowdj_idle.png -resize x150
cutfill $HF/168_crow_dj.jpg 460x421+493+210 $FS/crowdj_scratch.png -resize x150
cutfill $HF/168_crow_dj.jpg 390x395+989+236 $FS/crowdj_dazed.png -resize x140
cutfill $HF/168_crow_dj.jpg 530x368+1442+346 $FS/djbooth.png -resize 230x
for f in $FS/*.png; do
  convert "$f" -alpha extract -threshold 50% -define connected-components:area-threshold=300 \
    -define connected-components:mean-color=true -connected-components 8 $TMP/mask.png
  convert "$f" \( +clone -alpha extract $TMP/mask.png -compose multiply -composite \) \
    -alpha off -compose copy_opacity -composite -trim +repage "$f"
done
# the karaoke bar's stage: a big backdrop prop behind the Crow DJ's arena. 223 is sheet 169 framed by
# the bar's own brick walls and cornice (a cutaway), so it doesn't end in hard edges against the sky.
convert $HF/223_karaoke_bar_frame.jpg -alpha set -fuzz 6% -fill none \
  -draw "matte 2,2 floodfill" -draw "matte 3165,2 floodfill" -draw "matte 2,1341 floodfill" -draw "matte 3165,1341 floodfill" \
  -trim +repage -gravity south -chop 0x18 +gravity -resize x441 $FS/karaoke.png
# the rainbow crosswalk, flattened into a strip of paint on the street
convert $HF/167_rainbow_crosswalk.jpg -crop 1400x300+0+390 +repage -resize '960x40!' $FS/crosswalk.png
# ---- Tileset: wet neon sidewalk over old brick ---------------------------------------------
tileset capitol $HF/165_sidewalk_tex.jpg $HF/64_dock_planks.jpg 1600x230+200+350
# ---- Parallax --------------------------------------------------------------------------
convert $HF/162_capitol_far.jpg -resize x720 $TMP/cf.png; mirror $TMP/cf.png $TMP/cf2.png
convert $TMP/cf2.png -quality 84 $BG/bg_capitol_far.jpg
keygrey $HF/163_capitol_mid.jpg $BG/bg_capitol_mid.png 420 5 5
# the sheet came with a few blurry pale 'ghost' buildings in the sky: drop pale, colourless pixels
convert $BG/bg_capitol_mid.png -channel A -fx 'sat=max(r,max(g,b))-min(r,min(g,b)); (sat<0.1 && lightness>0.5) ? 0 : a' +channel $BG/bg_capitol_mid.png
# ...which leaves the ghosts' darker bits (a grey slab that reads like a platform) floating above the
# skyline: erase every shape that ends in the top half of the strip
H=$(identify -format %h $BG/bg_capitol_mid.png)
sel=$(convert $BG/bg_capitol_mid.png -alpha extract -threshold 5% -define connected-components:verbose=true \
  -connected-components 8 null: | awk -v H="$H" '/gray\(255\)/ { split($2, g, /[x+]/)
    if (g[4] + g[2] < H / 2) { sub(":", "", $1); s = s (s ? " || " : "") "abs(u*QuantumRange-" $1 ")<0.5" } } END { print s }')
if [ -n "$sel" ]; then
  convert $BG/bg_capitol_mid.png -alpha extract -threshold 5% -connected-components 8 -fx "$sel" \
    -morphology dilate disk:2 -negate $TMP/cm_keep.png
  convert $BG/bg_capitol_mid.png \( +clone -alpha extract $TMP/cm_keep.png -compose multiply -composite \) \
    -alpha off -compose copy_opacity -composite $BG/bg_capitol_mid.png
fi
keygrey $HF/164_capitol_near.jpg $BG/bg_capitol_near.png 260 5 5
convert $HF/170_map_capitol.jpg -resize '1280x720!' -quality 86 $BG/map_capitol.jpg
for pair in 171:capitol 172:postcard_secret 209:postcard_all; do
  n=${pair%%:*}; name=${pair#*:}
  f=$(ls $HF/${n}_*.jpg)
  convert "$f" -resize '1280x720^' -gravity center -extent 1280x720 -quality 84 $ST/$name.jpg
done
echo "art generated"
