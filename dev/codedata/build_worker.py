# Fills the Worker template with its character data and writes the deployable Worker file.
import json, sys
from pathlib import Path

HERE = Path(__file__).parent
OUT = Path(sys.argv[1])
t = (HERE / "worker.template.js").read_text(encoding="utf-8")
glyphs = json.loads((HERE / "out/glyphs.json").read_text(encoding="utf-8"))
emoji = json.loads((HERE.parent / "emojiwork/emoji.json").read_text(encoding="utf-8"))
toneable = json.loads((HERE.parent / "emojiwork/toneable.json").read_text(encoding="utf-8"))
# English words and phrases a playlist label can't use (LDNOOBW, CC BY 4.0); phrases are joined with hyphens like labels
bad = set()
for line in (HERE.parent / "dl_badwords/en.txt").read_text(encoding="utf-8").splitlines():
    w = line.strip().lower()
    if w and all(c.isascii() and (c.isalpha() or c == " ") for c in w):
        bad.add("-".join(w.split()))
en_block = sorted(bad)
assert set(toneable) <= {x["e"] for x in emoji}, "every toneable emoji must be in the set"
pool = (HERE / "out/zh-pool.txt").read_text(encoding="utf-8")

def array(rows):
    return "[\n" + ",\n".join("  " + json.dumps(r, ensure_ascii=False) for r in rows) + ",\n]"

fills = {
    "/*GLYPHS*/": array([{"c": g["c"], "name": g["name"], "meaning": g["meaning"]} for g in glyphs]),
    "/*ZH_POOL*/": "\n  " + "\n  + ".join(json.dumps(pool[i:i + 100], ensure_ascii=False) for i in range(0, len(pool), 100)),
    "/*ZH_SHAPES*/": json.dumps(json.loads((HERE / "out/zh-shapes.json").read_text(encoding="utf-8")), ensure_ascii=False),
    "/*ZH_BLOCK*/": json.dumps(json.loads((HERE / "out/zh-block.json").read_text(encoding="utf-8")), ensure_ascii=False),
    "/*EMOJI*/": array(emoji),
    "/*TONEABLE*/": json.dumps("".join(toneable), ensure_ascii=False),
    "/*EN_BLOCK*/": json.dumps(en_block),
    # Party Mode's link preview: the letters it sets, from build_card_font.py
    "/*CARD_FONT*/": (HERE / "out/card-font.json").read_text(encoding="utf-8"),
    # The charts Spotiky reads: Spotify's own, and the official ones
    "/*SPOTIFY_CHARTS*/": json.dumps({k: v for k, v in json.loads((HERE.parent.parent / "charts/spotify.json").read_text(encoding="utf-8")).items() if k in ("world", "countries")}, ensure_ascii=False, separators=(",", ":")),
    "/*GENRE_CHARTS*/": json.dumps({"genres": json.loads((HERE.parent.parent / "charts/genres.json").read_text(encoding="utf-8"))["genres"]}, ensure_ascii=False, separators=(",", ":")),
    "/*OFFICIAL_CHARTS*/": json.dumps({"charts": json.loads((HERE.parent.parent / "charts/official.json").read_text(encoding="utf-8"))["charts"]}, ensure_ascii=False, separators=(",", ":")),
}
for key, value in fills.items():
    assert t.count(key) == 1, key
    t = t.replace(key, value)

# preview-worker.js also has the /audio route (audio.js), which the template doesn't: a rebuild
# keeps those two lines where they were, so building never drops them
AUDIO_IMPORT = 'import { audio } from "./audio.js";'
AUDIO_ROUTE = '    if (url.pathname.startsWith("/audio/")) return audio(request, env, ctx, url);'
before = OUT.read_text(encoding="utf-8") if OUT.exists() else ""
kept = AUDIO_IMPORT in before and AUDIO_ROUTE in before
if kept:
    top, start = "// Workers AI models, in order.", "    const url = new URL(request.url);\n"
    assert t.count(top) == 1 and t.count(start) == 1, "the template moved; put the /audio lines back by hand"
    t = t.replace(top, AUDIO_IMPORT + "\n\n" + top).replace(start, start + AUDIO_ROUTE + "\n")
OUT.write_text(t, encoding="utf-8")
print(f"wrote {OUT} ({len(t.encode()):,} bytes): {len(glyphs)} glyphs, {len(pool)} Chinese characters, {len(emoji)} emoji ({len(toneable)} with skin tones), {len(en_block)} blocked English words"
      + (", and kept its /audio route" if kept else ""))
