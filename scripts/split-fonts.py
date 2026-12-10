"""Klee One（SIL OFL 1.1）を、文字の範囲ごとの小さな woff2 に分ける。

アプリを開くたびに 17MB の ttf を2つ読んでいたのを、ページで使う文字の分だけ読むようにするため。
ブラウザは unicode-range を見て、画面に出る文字を含むファイルだけを取りに行く。

使い方（fonttools と brotli が要る）:
  python3 -m pip install fonttools brotli
  python3 scripts/split-fonts.py
元の ttf は fonts-src/ に置いてあり、公開はしない。出力は public/fonts/klee/ と src/fonts.css。
"""
import os
from fontTools.ttLib import TTFont
from fontTools import subset

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'fonts', 'klee')
WEIGHTS = [('Regular', 400), ('SemiBold', 600)]


def is_kanji(c):
    return 0x3400 <= c <= 0x9FFF or 0xF900 <= c <= 0xFAFF or c >= 0x20000


def level1(c):
    """JIS 第1水準（よく使う漢字）か。"""
    try:
        b = chr(c).encode('shift_jis')
    except UnicodeEncodeError:
        return False
    return len(b) == 2 and 0x88 <= b[0] <= 0x98


def core(c):
    """英数字・記号・かな。どの画面でも使う分。"""
    return c <= 0xFF or 0x2000 <= c <= 0x206F or 0x3000 <= c <= 0x30FF or 0xFF00 <= c <= 0xFFEF


def groups_of(cps):
    kana = [c for c in cps if not is_kanji(c) and core(c)]
    misc = [c for c in cps if not is_kanji(c) and not core(c)]
    k1 = [c for c in cps if is_kanji(c) and level1(c)]
    k2 = [c for c in cps if is_kanji(c) and not level1(c)]
    out = [('base', kana), ('misc', misc)]
    out += [(f'k1-{i // 500}', k1[i:i + 500]) for i in range(0, len(k1), 500)]
    out += [(f'k2-{i // 1000}', k2[i:i + 1000]) for i in range(0, len(k2), 1000)]
    return out


def ranges(cs):
    out, s, p = [], cs[0], cs[0]
    for c in cs[1:]:
        if c == p + 1:
            p = c
            continue
        out.append((s, p))
        s = p = c
    out.append((s, p))
    return ','.join(f'U+{a:X}' if a == b else f'U+{a:X}-{b:X}' for a, b in out)


def main():
    os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT):
        if f.endswith('.woff2'):
            os.remove(os.path.join(OUT, f))
    css = ['/* scripts/split-fonts.py が作るファイル。手で直さない。Klee One: SIL Open Font License 1.1 */']
    for name, weight in WEIGHTS:
        src = os.path.join(ROOT, 'fonts-src', f'KleeOne-{name}.ttf')
        cps = sorted(TTFont(src).getBestCmap().keys())
        for part, cs in groups_of(cps):
            opts = subset.Options()
            opts.flavor = 'woff2'
            opts.name_IDs = ['*']
            opts.name_languages = ['*']
            opts.notdef_outline = True
            opts.drop_tables += ['DSIG']
            font = TTFont(src)
            sub = subset.Subsetter(opts)
            sub.populate(unicodes=cs)
            sub.subset(font)
            fn = f'KleeOne-{name}-{part}.woff2'
            font.flavor = 'woff2'
            font.save(os.path.join(OUT, fn))
            css.append(f'@font-face{{font-family:Klee;src:url(/fonts/klee/{fn}) format("woff2");font-weight:{weight};font-display:swap;unicode-range:{ranges(cs)}}}')
    with open(os.path.join(ROOT, 'src', 'fonts.css'), 'w') as fh:
        fh.write('\n'.join(css) + '\n')


if __name__ == '__main__':
    main()
