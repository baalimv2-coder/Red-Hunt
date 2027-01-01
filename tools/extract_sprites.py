#!/usr/bin/env python3
"""Extract game sprites from the Red Hunt animation boards (spritesheet ZIPs).

The boards are JPG sheets: sprites sit on a uniform gray background (~RGB 130)
with text labels around them. This tool detects each sprite, cuts it out of the
sheet, removes the gray background (border-connected flood fill, so gray parts
inside a sprite such as a tank hull are preserved) and saves transparent PNGs
into assets/sprites/. The title screen is copied to assets/title_screen.jpg.

Usage (from the repository root):
    python3 tools/extract_sprites.py

Dependencies: pillow, numpy, scipy (dev tool only, not needed to play the game).
The ZIP files are read from the repository root; nothing is extracted to disk.
"""
import io
import os
import zipfile

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, 'assets', 'sprites')

DIRS8 = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
COL_EDGES = [40 + k * 282 for k in range(9)]
ROW_BANDS = [(200, 540), (590, 930), (980, 1320), (1370, 1720)]

# Regular 4x8 grid boards: row name + optional per-column name overrides.
GRID_BOARDS = {
    'Red Hunt spritesheet P1.zip': {
        '01_infantry_8dir_spritesheet.jpg': [
            ('p1_walk', None),
            ('p1_swim', None),
            ('enemy_infantry', None),
            ('enemy_bazooka', None),
        ],
        '02_heavy_battle_tank_8dir_spritesheet.jpg': [
            ('p1_tank_hull', None),
            ('p1_tank_turret', None),
            ('enemy_tank_hull', None),
            ('enemy_tank_turret', None),
        ],
        '04_coop_special_troops_vip_spritesheet.jpg': [
            ('p2_walk', None),
            ('enemy_officer', None),
            ('frogman', ['telegraph_deep', 'telegraph_shallow', 'frogman_0', 'frogman_1',
                         'frogman_2', 'frogman_3', 'frogman_4', 'frogman_5']),
            ('misc_p2', ['legs_n', 'legs_s', 'legs_e', 'throw_p2', 'throw_enemy',
                         'hit_flash_red', 'hit_flash_orange', 'colonel_cook']),
        ],
        '05_aircraft_armored_vehicles_8dir_spritesheet.jpg': [
            ('heli', None),
            ('heli_misc', ['rotor_fast', 'rotor_med', 'rotor_slow', 'rotor_spin',
                           'shadow_n', 'shadow_s', 'wreck_damaged', 'wreck_destroyed']),
            ('apc', None),
            ('p2_tank', ['p2_tank_hull_N', 'p2_tank_hull_NE', 'p2_tank_hull_E', 'p2_tank_hull_SE',
                         'p2_tank_turret_N', 'p2_tank_turret_NE', 'p2_tank_turret_E', 'p2_tank_turret_SE']),
        ],
    },
}

# Non-uniform board 03: search regions (x0, y0, x1, y1); the sprite box is the
# union of the detected components inside the region (labels are shorter than
# 50 px and are ignored).
FORTIFIED_BOARD = '03_fortifications_bunkers_pickups_spritesheet.jpg'
REGIONS_03 = []
_pillbox_x = [(90, 276), (308, 495), (527, 718), (746, 933), (965, 1152),
              (1183, 1370), (1398, 1590), (1621, 1808), (1840, 2027), (2057, 2247)]
for (x0, x1), name in zip(_pillbox_x, DIRS8 + ['damaged', 'destroyed']):
    REGIONS_03.append((f'pillbox_{name}', (x0 - 15, 185, x1 + 15, 395)))
for name, (x0, x1) in zip(['intact', 'damaged', 'destroyed'],
                          [(97, 706), (862, 1479), (1633, 2235)]):
    REGIONS_03.append((f'bunker_{name}', (x0 - 15, 520, x1 + 15, 900)))
for name, (x0, x1) in zip(['dormant', 'active', 'destroyed'],
                          [(106, 697), (872, 1463), (1637, 2229)]):
    REGIONS_03.append((f'skull_{name}', (x0 - 15, 1020, x1 + 15, 1440)))
_obstacle_x = [(87, 265), (314, 484), (555, 651), (719, 914), (982, 1075), (1154, 1239),
               (1331, 1395), (1489, 1569), (1655, 1735), (1820, 1901), (1981, 2072), (2164, 2220)]
_obstacle_names = ['sandbags', 'wood_fence', 'hedgehog', 'steel_gate', 'crate', 'pow',
                   'gas', 'pwr_l', 'pwr_f', 'pwr_b', 'ammo_box', 'gold_medal']
for (x0, x1), name in zip(_obstacle_x, _obstacle_names):
    REGIONS_03.append((f'obstacle_{name}', (x0 - 12, 1520, x1 + 12, 1650)))


def save_arrays(img):
    return np.array(img.convert('RGB')).astype(int)


def foreground_components(arr, min_area=400):
    """Connected components of non-background pixels (gray bg and light lines out)."""
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
    sat = (abs(r - g) < 20) & (abs(g - b) < 20) & (abs(r - b) < 20)
    gray_bg = sat & (abs(r - 130) < 35)
    light = sat & (r >= 165)
    mask = ~gray_bg & ~light
    mask = ndimage.binary_closing(mask, structure=np.ones((3, 3)))
    lab, n = ndimage.label(mask)
    out = []
    for i in range(1, n + 1):
        ys, xs = np.where(lab == i)
        if len(ys) < min_area:
            continue
        out.append([int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())])
    return out


def union_box(parts):
    return (min(p[0] for p in parts), min(p[1] for p in parts),
            max(p[2] for p in parts), max(p[3] for p in parts))


def grid_boxes(arr, rows):
    """One tight box per grid cell (row band x 8 columns)."""
    comps = foreground_components(arr)
    boxes = []
    for r, (y0, y1) in enumerate(ROW_BANDS):
        for c in range(8):
            x0, x1 = COL_EDGES[c], COL_EDGES[c + 1]
            parts = [p for p in comps
                     if x0 <= (p[0] + p[2]) / 2 < x1 and y0 <= (p[1] + p[3]) / 2 < y1]
            boxes.append(union_box(parts) if parts else None)
    return boxes


def region_box(arr, region):
    """Union of the tall (>= 50 px) components inside a search region."""
    x0, y0, x1, y1 = region
    comps = foreground_components(arr)
    parts = [c for c in comps
             if x0 <= (c[0] + c[2]) / 2 <= x1 and y0 <= (c[1] + c[3]) / 2 <= y1
             and (c[3] - c[1]) >= 50]
    return union_box(parts) if parts else None


def gray_mask(arr):
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
    sat = (abs(r - g) < 20) & (abs(g - b) < 20) & (abs(r - b) < 20)
    return sat & (abs(r - 130) < 35)


def cut_sprite(img, box, margin=6):
    """Crop `box` out of `img`, remove the gray background, trim, return RGBA."""
    x0, y0, x1, y1 = box
    x0, y0 = max(x0 - margin, 0), max(y0 - margin, 0)
    x1, y1 = min(x1 + margin, img.width), min(y1 + margin, img.height)
    crop = img.crop((x0, y0, x1, y1))
    arr = np.array(crop).astype(int)
    alpha = np.ones(arr.shape[:2], dtype=np.uint8) * 255
    lab, n = ndimage.label(gray_mask(arr))
    border_labels = set(lab[0, :]) | set(lab[-1, :]) | set(lab[:, 0]) | set(lab[:, -1])
    border_labels.discard(0)
    for i in border_labels:
        alpha[lab == i] = 0
    sprite = Image.fromarray(np.dstack([arr.astype(np.uint8), alpha]), 'RGBA')
    bbox = sprite.getbbox()
    if bbox:
        sprite = sprite.crop(bbox)
    opaque = int((np.array(sprite)[:, :, 3] > 0).sum())
    fg_px = int((~gray_mask(arr)).sum())
    return sprite, opaque / max(fg_px, 1)


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    written, problems = [], []

    def emit(img, name, box):
        if box is None:
            problems.append(f'{name}: no sprite found')
            return
        sprite, ratio = cut_sprite(img, box)
        if sprite.width < 8 or sprite.height < 8:
            problems.append(f'{name}: suspiciously small {sprite.width}x{sprite.height}')
        if ratio < 0.25:
            problems.append(f'{name}: low opaque ratio {ratio:.2f}')
        sprite.save(os.path.join(OUT_DIR, name + '.png'))
        written.append(name)

    for zip_name, boards in GRID_BOARDS.items():
        with zipfile.ZipFile(os.path.join(ROOT, zip_name)) as zf:
            for sheet_name, rows in boards.items():
                img = Image.open(io.BytesIO(zf.read(sheet_name))).convert('RGB')
                boxes = grid_boxes(save_arrays(img), rows)
                for r, (row_name, col_names) in enumerate(rows):
                    for c in range(8):
                        name = col_names[c] if col_names else f'{row_name}_{DIRS8[c]}'
                        emit(img, name, boxes[r * 8 + c])
    with zipfile.ZipFile(os.path.join(ROOT, 'Red Hunt spritesheet P1.zip')) as zf:
        img = Image.open(io.BytesIO(zf.read(FORTIFIED_BOARD))).convert('RGB')
        arr = save_arrays(img)
        for name, region in REGIONS_03:
            emit(img, name, region_box(arr, region))
    with zipfile.ZipFile(os.path.join(ROOT, 'Red Hunt spritesheet P2.zip')) as zf:
        title = Image.open(io.BytesIO(zf.read('14_title_screen_red_hunt_arcade.jpg'))).convert('RGB')
        title.save(os.path.join(ROOT, 'assets', 'title_screen.jpg'), quality=90)
    print(f'{len(written)} sprites written to {OUT_DIR}')
    if problems:
        print('WARNINGS:')
        for p in problems:
            print(' -', p)
    else:
        print('All sprites passed the sanity checks.')


if __name__ == '__main__':
    main()
