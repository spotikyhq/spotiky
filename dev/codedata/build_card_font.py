# Draws the letters the Party Mode link preview needs (spotiky.com/party/…/card.png) into a small
# file the Worker carries, out/card-font.json, so the Worker can set the card's text without a font
# engine. Run it again only to change the card's sizes or letters:
#   python3 build_card_font.py path/to/archivo-latin-wdth-normal.woff2
# The font is Archivo (SIL Open Font License), from the npm package @fontsource-variable/archivo,
# the same one the room's screen uses, with its width axis (62 to 125) and weight axis.
# Needs Pillow and fontTools (and brotli, to read the .woff2).
import base64, json, sys, zlib
from pathlib import Path
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).parent
woff = TTFont(sys.argv[1])
woff.flavor = None
ttf = HERE / "out/card-font.tmp.ttf"
woff.save(ttf)
have = set(woff.getBestCmap())

LATIN = "".join(chr(c) for c in range(32, 127)) + "".join(chr(c) for c in range(0xA1, 0x180)) + "‘’“”–—…•€"
# The picture is 600×315: big enough for every app to show it large, small enough for the Worker to
# draw within its few milliseconds. name: (pixels, weight, width, letters); the headline's sizes only
# carry what the headline says.
SIZES = {
    "xl": (88, 900, 70, "0123456789,.? song"),
    "l": (42, 800, 78, "0123456789 ½Here'sminutesahourofthegdp.,’"),
    "m": (20, 600, 96, LATIN),
}
out = {"font": "Archivo (SIL Open Font License)", "sizes": {}}
for name, (px, weight, width, letters) in SIZES.items():
    font = ImageFont.truetype(str(ttf), px)
    font.set_variation_by_axes([weight, width])   # this font's axes: weight, then width
    nibbles, glyphs = [], {}
    for c in sorted(set(letters)):
        if ord(c) not in have:
            continue
        advance = round(font.getlength(c), 2)
        if c == " ":
            glyphs[c] = [advance, 0, 0, 0, 0, 0]
            continue
        left, top, right, bottom = font.getbbox(c, anchor="ls")   # around the point where the line starts
        w, h = right - left, bottom - top
        im = Image.new("L", (w, h), 0)
        ImageDraw.Draw(im).text((-left, -top), c, font=font, fill=255, anchor="ls")
        glyphs[c] = [advance, left, -top, w, h, len(nibbles)]
        nibbles += [(v * 15 + 127) // 255 for v in im.getdata()]   # 16 levels of ink
    if len(nibbles) % 2:
        nibbles.append(0)
    packed = bytes((nibbles[i] << 4) | nibbles[i + 1] for i in range(0, len(nibbles), 2))
    box = lambda c: font.getbbox(c, anchor="ls")
    out["sizes"][name] = {
        "px": px,
        "cap": -box("H" if "H" in letters else "0")[1],   # how far capitals (or digits) reach above the line
        "descent": box("g")[3],
        "alpha": base64.b64encode(zlib.compress(packed, 9)).decode(),
        "glyphs": glyphs,
    }
ttf.unlink()
target = HERE / "out/card-font.json"
target.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(f"wrote {target} ({target.stat().st_size:,} bytes):", ", ".join(f"{k} {len(v['glyphs'])} letters" for k, v in out["sizes"].items()))
