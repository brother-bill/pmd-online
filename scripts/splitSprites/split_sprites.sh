#!/bin/bash

SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" &> /dev/null && pwd )"
INPUT_DIR="$SCRIPT_DIR"
OUTPUT_DIR="$SCRIPT_DIR/split_sprites"
FINAL_OUTPUT_DIR="$SCRIPT_DIR/final_output"

mkdir -p "$OUTPUT_DIR"
mkdir -p "$FINAL_OUTPUT_DIR"

# Run the Python script to split the sprites
python "$SCRIPT_DIR/split_sprites.py"

# Copy the -Data.json files to the final output directory
cp "$INPUT_DIR"/*-Data.json "$FINAL_OUTPUT_DIR"

# Function to process a set of images for an animation and type
process_anim_type() {
    local anim_name=$1
    local anim_type=$2

    echo "Processing ${anim_name}-${anim_type}"

    # Get the list of files for this animation and type
    files=($(find "$OUTPUT_DIR" -name "${anim_name}-${anim_type}_*.png"))

    # Use TexturePacker to pack this set of sprites
    TexturePacker \
        --sheet "$FINAL_OUTPUT_DIR/${anim_name}-${anim_type}.png" \
        --data "$FINAL_OUTPUT_DIR/${anim_name}-${anim_type}.json" \
        --format phaser-json-hash \
        --texture-format png \
        --algorithm MaxRects \
        --maxrects-heuristics best \
        --pack-mode Good \
        --trim-mode None \
        --size-constraints POT \
        --max-size 4096 \
        --extrude 1 \
        --shape-padding 1 \
        --border-padding 1 \
        --disable-rotation \
        --quiet \
        --allow-free-size \
        --disable-auto-alias \
        "${files[@]}"
}

# Get unique animation names
anim_names=($(find "$OUTPUT_DIR" -name "*_000_000.png" | sed 's/.*\/\([^-]*\)-.*$/\1/' | sort -u))

# Process each animation and type
for anim_name in "${anim_names[@]}"; do
    for anim_type in Anim Offsets Shadow; do
        if [[ -f "$OUTPUT_DIR/${anim_name}-${anim_type}_000_000.png" ]]; then
            process_anim_type "$anim_name" "$anim_type"
        fi
    done
done

echo "All animations processed. Final output is in $FINAL_OUTPUT_DIR"