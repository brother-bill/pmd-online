import os
import xml.etree.ElementTree as ET
from PIL import Image
import json

def parse_anim_data(xml_file):
    tree = ET.parse(xml_file)
    root = tree.getroot()
    anim_data = {}
    
    # First pass: gather all original animations
    for anim in root.findall('.//Anim'):
        name = anim.find('Name').text
        copy_of = anim.find('CopyOf')

        if copy_of is None:
            frame_width = int(anim.find('FrameWidth').text)
            frame_height = int(anim.find('FrameHeight').text)
            durations = [int(d.text) for d in anim.findall('Durations/Duration')]
            anim_data[name] = {
                'frame_width': frame_width,
                'frame_height': frame_height,
                'frame_count': len(durations)
            }
        else:
            anim_data[name] = {'copy_of': copy_of.text}

    # Second pass: resolve copied animations
    for name, data in anim_data.items():
        if 'copy_of' in data:
            original = data['copy_of']
            if original in anim_data:
                anim_data[name] = anim_data[original].copy()
            else:
                print(f"Warning: Animation '{name}' copies from non-existent animation '{original}'")

    return anim_data

def extract_offsets(img, frame_width, frame_height):
    offsets = {
        'green': [],  # body center
        'red': [],    # left hand
        'blue': [],   # right hand
        'black': []   # head
    }

    for y in range(frame_height):
        for x in range(frame_width):
            pixel = img.getpixel((x, y))
            if len(pixel) == 4 and pixel[3] > 0:  # Check alpha channel
                if pixel[1] > 200 and pixel[0] < 100 and pixel[2] < 100:
                    offsets['green'].append({'x': x, 'y': y})
                elif pixel[0] > 200 and pixel[1] < 100 and pixel[2] < 100:
                    offsets['red'].append({'x': x, 'y': y})
                elif pixel[2] > 200 and pixel[0] < 100 and pixel[1] < 100:
                    offsets['blue'].append({'x': x, 'y': y})
                elif pixel[0] < 100 and pixel[1] < 100 and pixel[2] < 100:
                    offsets['black'].append({'x': x, 'y': y})

    return offsets

def split_sprite_sheet(input_file, output_dir, anim_name, anim_type, anim_data):
    img = Image.open(input_file)
    frame_width = anim_data['frame_width']
    frame_height = anim_data['frame_height']
    frame_count = anim_data['frame_count']

    all_offsets = []

    for direction in range(8):  # 8 directions
        direction_offsets = []
        for frame in range(frame_count):
            left = frame * frame_width
            top = direction * frame_height
            right = left + frame_width
            bottom = top + frame_height

            frame_img = img.crop((left, top, right, bottom))
            output_filename = f"{anim_name}-{anim_type}_{direction:03d}_{frame:03d}.png"
            frame_img.save(os.path.join(output_dir, output_filename))

            if anim_type == 'Offsets':
                offsets = extract_offsets(frame_img, frame_width, frame_height)
                direction_offsets.append(offsets)

        if anim_type == 'Offsets':
            all_offsets.append({
                'direction': direction,
                'frames': direction_offsets
            })

    if anim_type == 'Offsets':
        data_json_path = os.path.join(os.path.dirname(input_file), f"{anim_name}-Offsets-Data.json")
        with open(data_json_path, 'w') as f:
            json.dump(all_offsets, f, indent=2)

def main():
    script_dir = os.path.dirname(os.path.abspath(__file__))
    input_dir = script_dir
    output_dir = os.path.join(script_dir, "split_sprites")
    os.makedirs(output_dir, exist_ok=True)

    anim_data = parse_anim_data(os.path.join(input_dir, "AnimData.xml"))

    for anim_name, data in anim_data.items():
        for anim_type in ['Anim', 'Offsets', 'Shadow']:
            input_file = os.path.join(input_dir, f"{anim_name}-{anim_type}.png")
            if os.path.exists(input_file):
                print(f"Processing {anim_name}-{anim_type}.png")
                split_sprite_sheet(input_file, output_dir, anim_name, anim_type, data)
            else:
                print(f"Skipping {anim_name}-{anim_type}.png (file not found)")

if __name__ == "__main__":
    main()