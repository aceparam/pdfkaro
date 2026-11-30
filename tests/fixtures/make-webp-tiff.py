# Makes the WebP, TIFF and HEIC pictures in tests/fixtures/webp-tiff/ for WebP and TIFF to PDF. Run once with
# Pillow 12.3 (libwebp 1.6, libtiff 4.7), pillow-heif 1.9 (libheif 1.23, x265) and ImageMagick 6.9 (`convert`), from
# the repo root:
#
#   python3 tests/fixtures/make-webp-tiff.py tests/fixtures/webp-tiff
#
# The outputs are committed, so no test needs Python, Pillow or ImageMagick. Pictures whose structure is crafted on
# purpose (loops, overlaps, bombs, size claims, detail tags) are built in the unit tests instead
# (tests/unit/tiff-helpers.ts), except the three size claims below, which need a real encoder.
import os
import subprocess
import sys

from PIL import Image, ImageDraw
import pillow_heif

pillow_heif.register_heif_opener()
Image.MAX_IMAGE_PIXELS = None
out = sys.argv[1]
os.makedirs(out, exist_ok=True)


def path(name):
    return os.path.join(out, name)


def corners(size=(64, 48)):
    """White, with red, green, blue and black corners: top left, top right, bottom left, bottom right."""
    w, h = size
    im = Image.new('RGB', size, (255, 255, 255))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, w // 4 - 1, h // 4 - 1], fill=(255, 0, 0))
    d.rectangle([w - w // 4, 0, w - 1, h // 4 - 1], fill=(0, 160, 0))
    d.rectangle([0, h - h // 4, w // 4 - 1, h - 1], fill=(0, 0, 255))
    d.rectangle([w - w // 4, h - h // 4, w - 1, h - 1], fill=(0, 0, 0))
    return im


def scan(size=(400, 300)):
    """A 1-bit page with lines of black blocks, like text."""
    im = Image.new('1', size, 1)
    d = ImageDraw.Draw(im)
    for row in range(10, size[1] - 10, 14):
        for col in range(10, size[0] - 20, 23):
            d.rectangle([col, row, col + (row * 7 + col) % 17 + 3, row + 8], fill=0)
    return im


p = corners()
icc = open(os.path.join(os.path.dirname(out.rstrip('/')), 'pictures', 'p3.icc'), 'rb').read()

# WebP
p.save(path('lossy.webp'), quality=80)
p.save(path('lossless.webp'), lossless=True)
soft = p.convert('RGBA')
soft.putalpha(Image.radial_gradient('L').resize(p.size).point(lambda v: 255 - v))
soft.save(path('alpha-lossy.webp'), quality=80)
grad = Image.new('RGBA', (256, 4))
for x in range(256):
    for y in range(4):
        grad.putpixel((x, y), (200, 100, 37, x))
grad.save(path('alpha-lossless.webp'), lossless=True, exact=True)
second = corners()
ImageDraw.Draw(second).rectangle([20, 10, 40, 30], fill=(255, 255, 0))
p.save(path('animated.webp'), save_all=True, append_images=[second], duration=200, loop=0)
p.save(path('p3.webp'), quality=80, icc_profile=icc)
exif = Image.Exif()
exif[0x0112] = 6
p.save(path('turn-6.webp'), lossless=True, exif=exif.tobytes())
Image.new('RGB', (16383, 16383), (200, 200, 200)).save(path('claim-268mp.webp'), lossless=True)
Image.new('RGB', (8192, 6144), (120, 130, 140)).save(path('big-50mp.webp'), quality=50)
Image.new('RGB', (300, 200), (90, 160, 220)).save(path('small-300x200.webp'), quality=80)
# Lossless and over the 16,777,216-pixel canvas cap: stored losslessly at the scaled size. Two halves, so a wrong scale shows.
big = Image.new('RGB', (8192, 6144), (255, 255, 255))
ImageDraw.Draw(big).rectangle((0, 0, 4095, 6143), fill=(0, 0, 0))
big.save(path('big-lossless.webp'), lossless=True)

# TIFF, one picture in each coding, so each must decode to the same pixels as none.tif
for name, compression in [('none', 'raw'), ('packbits', 'packbits'), ('lzw', 'tiff_lzw'), ('deflate', 'tiff_adobe_deflate')]:
    p.save(path(f'{name}.tif'), compression=compression)
p.save(path('lzw-predictor.tif'), compression='tiff_lzw', tiffinfo={317: 2})
p.save(path('deflate-predictor.tif'), compression='tiff_adobe_deflate', tiffinfo={317: 2})
p.save(path('jpeg-one-strip.tif'), compression='jpeg', quality=90)
corners((64, 256)).save(path('jpeg-strips.tif'), compression='jpeg', quality=90, tiffinfo={278: 16})
s = scan()
s.save(path('g4.tif'), compression='group4')
s.save(path('g4-strips.tif'), compression='group4', tiffinfo={278: 32})
s.save(path('g3-1d.tif'), compression='group3')
s.save(path('g3-2d.tif'), compression='group3', tiffinfo={292: 1})
s.save(path('mh.tif'), compression='tiff_ccitt')
s.save(path('bilevel-none.tif'), compression='raw')
subprocess.run(['convert', path('g4.tif'), '-define', 'tiff:fill-order=lsb', '-compress', 'group4', path('g4-fill-lsb.tif')], check=True)
subprocess.run(['convert', path('g4.tif'), '-define', 'tiff:photometric=min-is-white', '-compress', 'group4', path('g4-white-is-zero.tif')], check=True)
subprocess.run(['convert', path('bilevel-none.tif'), '-define', 'tiff:photometric=min-is-white', '-compress', 'none', path('bilevel-white-is-zero.tif')], check=True)
page = scan((4960, 7016))
page.save(path('g4-a4-600dpi.tif'), compression='group4', dpi=(600, 600))
p.convert('L').save(path('grey8.tif'), compression='tiff_lzw')
p.convert('I;16').save(path('grey16.tif'), compression='raw')
subprocess.run(['convert', path('grey8.tif'), '-depth', '4', '-type', 'grayscale', '-compress', 'none', path('grey4.tif')], check=True)
subprocess.run(['convert', path('grey8.tif'), '-depth', '2', '-type', 'grayscale', '-compress', 'none', path('grey2.tif')], check=True)
subprocess.run(['convert', path('none.tif'), '-depth', '16', '-compress', 'none', path('rgb16.tif')], check=True)
p.convert('P').save(path('palette.tif'), compression='tiff_lzw')
p.convert('CMYK').save(path('cmyk.tif'), compression='tiff_lzw')
soft.save(path('rgba-unassociated.tif'), compression='tiff_lzw')
subprocess.run(['convert', path('rgba-unassociated.tif'), '-define', 'tiff:alpha=associated', '-compress', 'lzw', path('rgba-associated.tif')], check=True)
subprocess.run(['convert', path('none.tif'), '-interlace', 'plane', '-compress', 'lzw', path('planar.tif')], check=True)
subprocess.run(['convert', path('none.tif'), '-define', 'tiff:tile-geometry=16x16', '-compress', 'lzw', path('tiled.tif')], check=True)
for turn in range(1, 9):
    p.save(path(f'turn-{turn}.tif'), compression='tiff_lzw', tiffinfo={274: turn})
p.save(path('p3.tif'), compression='tiff_lzw', icc_profile=icc)
p.save(path('three-pages.tif'), compression='tiff_lzw', save_all=True, append_images=[second, p.convert('L')])
p.convert('F').save(path('float.tif'))
p.convert('LAB').save(path('cielab.tif'))
Image.new('1', (60000, 60000), 1).save(path('claim-60000-g4.tif'), compression='group4')

# Damaged: the header and the end of none.tif, so its first directory lies past the end of the file
data = open(path('none.tif'), 'rb').read()
open(path('damaged.tif'), 'wb').write(data[:200] + data[9300:])

# HEIC: only refused, never decoded
p.save(path('photo.heic'), quality=80)
