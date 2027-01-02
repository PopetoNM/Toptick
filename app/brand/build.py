"""Rebuild local Toptick assets with Python 3 and the stock macOS graphics tools.
Run python3 brand/build.py from the project root. The source mark is mark.svg.
"""

import xml.etree.ElementTree as ET
from pathlib import Path
from subprocess import DEVNULL, run
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parent
INK, WHITE = '#08131E', '#F1F8FC'
(top, tick) = ET.parse(ROOT / 'mark.svg').getroot()
MINT, ICE = top.attrib['fill'], tick.attrib['fill']


def svg(w, h, body):
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" '
        f'viewBox="0 0 {w} {h}" role="img" aria-label="Toptick">\n{body}\n</svg>\n'
    )


def path(d, color, extra=''):
    return f'<path d="{d}" fill="{color}"{extra}/>'


def group(x, y, scale, body, extra=''):
    return f'<g transform="translate({x} {y}) scale({scale})"{extra}>\n{body}\n</g>'


def symbol(x, y, scale, a=MINT, b=ICE):
    return group(x, y, scale, path(top.attrib['d'], a) + '\n' + path(tick.attrib['d'], b))


# Original lettering, drawn on a 100-unit cap height. The cuts echo the 45° mark.
GLYPHS = [
    (0, 'M0 22 22 0H100L78 22H60V100H36V22Z'),
    (
        65,
        (
            'M40 23C64 23 80 39 80 62.5S64 102 40 102 0 86 0 62.5 16 23 40 23Z'
            'M40 42C29 42 23 50 23 62.5S29 83 40 83 57 75 57 62.5 51 42 40 42Z'
        ),
    ),
    (
        154,
        (
            'M0 25H22V34C27 27 35 23 45 23C65 23 79 39 79 62.5S65 102 45 102'
            'C35 102 27 98 23 92V127H0ZM39 42C29 42 22 50 22 62.5S29 83 39 83'
            'C50 83 56 75 56 62.5S50 42 39 42Z'
        ),
    ),
    (235, 'M0 25H12V9L35 2V25H55V43H35V72Q35 82 45 82H55V100H38Q12 100 12 75V43H0Z'),
    (300, 'M0 25H23V100H0ZM0 16V-4H23V16Z'),
    (
        332,
        (
            'M76 54H53C52 47 47 42 39 42C29 42 23 50 23 62.5S29 83 39 83'
            'C47 83 52 78 53 71H76C74 90 60 102 39 102C16 102 0 86 0 62.5'
            'S16 23 39 23C60 23 74 35 76 54Z'
        ),
    ),
    (417, 'M0 0H23V54L48 25H75L46 57 77 100H49L30 72 23 80V100H0Z'),
]


def lockup():
    lettering = '\n'.join(f'  <path transform="translate({x} 0)" d="{d}"/>' for x, d in GLYPHS)
    return (
        symbol(1, 0, 6)
        + f'\n<g transform="translate(157 20)" fill="{WHITE}" fill-rule="evenodd">\n'
        f'{lettering}\n</g>'
    )


def render(doc, out, work):
    source = work / 'source.svg'
    source.write_text(doc)
    run(['sips', '-s', 'format', 'png', source, '--out', out], check=True, stdout=DEVNULL)


def gradient(name, colors, direction='x2="0%" y2="100%"', kind='linearGradient'):
    stops = ''.join(f'<stop offset="{p}%" stop-color="{color}"/>' for p, color in colors)
    return f'<{kind} id="{name}" {direction}>{stops}</{kind}>'


def surface(x, y, size, color, radius, opacity=1):
    # Squircle constructed from four smooth corners.
    s = size
    r = radius
    a = s - r
    b = r * 0.285
    d = (
        f'M{r} 0H{a}C{s - b} 0 {s} {b} {s} {r}V{a}C{s} {s - b} {s - b} {s} {a} {s}'
        f'H{r}C{b} {s} 0 {s - b} 0 {a}V{r}C0 {b} {b} 0 {r} 0Z'
    )
    return group(x, y, 1, path(d, color, f' opacity="{opacity}"'))


def tile(mac=False):
    defs = (
        gradient('mint', [(0, '#9CFFE0'), (24, MINT), (100, '#00C5A2')], 'x2="38%" y2="90%"')
        + gradient('ice', [(0, '#E2FBFF'), (52, ICE), (100, '#59B5FF')], 'x2="16%" y2="94%"')
        + gradient('rim', [(0, '#657888'), (16, '#243949'), (58, '#0B1C2A'), (100, '#375671')])
        + gradient(
            'ink',
            [(0, '#234752'), (44, '#0C1E2C'), (85, '#060F1B'), (100, '#0B1825')],
            'cx="30%" cy="2%" r="104%"',
            'radialGradient',
        )
    )
    body = [f'<defs>{defs}</defs>']
    if mac:
        for i in range(32):
            body.append(
                surface(100 - i, 116 - i, 824 + 2 * i, '#000810', 212 + i, 0.024 * (1 - i / 33))
            )
        body.append(surface(100, 100, 824, 'url(#rim)', 212))
        body.append(surface(104, 105, 816, 'url(#ink)', 208))
    else:
        body.append(path('M0 0H1024V1024H0Z', 'url(#ink)'))
    scale = 26 if mac else 30
    x = 512 - 12 * scale + 7
    y = 512 - 12 * scale + 8
    for i in range(20):
        body.append(
            group(0, 0, 1, symbol(x, y + 5 + i, scale, '#020913', '#020913'), ' opacity=".055"')
        )
    body += [
        symbol(x, y + 7, scale, '#008974', '#397BC3'),
        symbol(x, y, scale, '#D7FFF4', '#EAFDFF'),
        symbol(x, y + 2.5, scale, 'url(#mint)', 'url(#ice)'),
    ]
    return svg(1024, 1024, '\n'.join(body))


def build_icon(work):
    folder = work / 'Replay.iconset'
    folder.mkdir()
    master = folder / 'icon_512x512@2x.png'
    render(tile(True), master, work)
    for size in (16, 32, 128, 256, 512):
        for factor, suffix in [(1, ''), (2, '@2x')]:
            output = folder / f'icon_{size}x{size}{suffix}.png'
            if output != master:
                run(
                    ['sips', '-Z', str(factor * size), master, '--out', output],
                    stdout=DEVNULL,
                    check=True,
                )
    run(['iconutil', '-c', 'icns', folder, '-o', ROOT / 'Replay.icns'], check=True)


def stroke(d, color, width=1, opacity=1):
    return path(d, 'none', f' stroke="{color}" stroke-width="{width}" opacity="{opacity:.4f}"')


def ribbon(cold):
    # Offset a family of rising price curves. Use the same geometry for the two
    # sides of the poster, rotated 180 degrees with different light sources.
    light, mid, deep = ('#D8F9FF', '#56BAFF', '#216ADD') if cold else ('#C7FFEC', MINT, '#009F89')
    key = 'ice' if cold else 'mint'
    body = [
        '<defs>',
        gradient(key, [(0, light), (10, mid), (44, deep), (100, '#061423')]),
        gradient(key + 'low', [(0, deep), (50, '#0B1C32'), (100, '#061020')]),
        gradient(
            key + 'gleam', [(0, deep), (25, mid), (55, light), (100, mid)], 'x2="100%" y2="0%"'
        ),
        '</defs>',
    ]

    def line(z):
        f = z / 100
        return (
            f'M-40 {255 + z * 2.3:.1f} '
            f'C{85 - 88 * f:.1f} {322 + z * 2.8:.1f} {166 + 75 * f:.1f} {869 + z * 1.6:.1f} '
            f'{426 + z * 1.6:.1f} {887 + z * 1.9:.1f} '
            f'S{738 + z * 1.65:.1f} {822 + z * 1.5:.1f} {1168 + z * 1.6:.1f} {1330 + 2.65 * z:.1f}'
        )

    for z in range(-63, 0, 2):
        body.append(stroke(line(z), mid, 0.95, 0.09 + 0.24 * (1 + z / 95)))
    for z in range(194):
        if z in (0, 42, 99, 123, 179):
            fill = key if z in (42, 123) else key + 'low'
            body.append(path(line(z) + 'H-40Z', 'url(#' + fill + ')'))
            body.append(stroke(line(z), 'url(#' + key + 'gleam)', 3))
        else:
            body.append(stroke(line(z), mid if z % 3 else light, 0.7, 0.23))
    return '\n'.join(body)


def candles():
    # Entirely decorative. The two fragments disappear into the ribbons.
    def series(x, base, steps, color):
        result = []
        prev = base
        for i, nxt in enumerate(steps):
            cx = x + 24 * i
            low, high = min(prev, nxt), max(prev, nxt)
            weight = 0.62 * (1 - min(1, abs(cx - 960) / 960)) + 0.15
            weight *= min(1, (abs(cx - 960) - 495) / 160)
            hue = color if prev >= nxt else '#7397B1'
            result.append(
                stroke(
                    f'M{cx} {low - 9 - (i * 29 % 41)}V{high + 11 + (i * 19 % 26)}', hue, 2, weight
                )
            )
            result.append(stroke(f'M{cx} {low}V{high}', hue, 14, weight))
            prev = nxt
        return '\n'.join(result)

    return series(
        -6,
        772,
        [
            765,
            729,
            694,
            709,
            755,
            742,
            700,
            712,
            631,
            589,
            625,
            649,
            609,
            533,
            517,
            537,
            579,
            554,
            544,
            518,
        ],
        ICE,
    ) + series(
        1470,
        495,
        [
            517,
            532,
            493,
            507,
            547,
            554,
            483,
            428,
            447,
            463,
            431,
            345,
            379,
            391,
            362,
            293,
            240,
            178,
            205,
            194,
        ],
        MINT,
    )


def banner():
    w, h = 1920, 1080
    background = gradient(
        'ground',
        [(0, '#050C17'), (48, INK), (78, '#0C2734'), (100, '#14454C')],
        'cx="50%" cy="50%" r="67%"',
        'radialGradient',
    )
    body = [f'<defs>{background}</defs>', path('M0 0H1920V1080H0Z', 'url(#ground)')]
    for x in range(0, w + 1, 120):
        body.append(stroke(f'M{x} 0v1080', ICE, 1, 0.06))
        for y in range(60, h, 120):
            if y < 360 or y > 720 or x < 475 or x > 1450:
                body.append(stroke(f'M{x - 4} {y}h8m-4 -4v8', ICE, 1, 0.52))
    for y in range(60, h, 120):
        body.append(stroke(f'M0 {y}h1920', ICE, 1, 0.06))
    body += [
        candles(),
        ribbon(True),
        f'<g transform="translate({w} {h}) rotate(180)">{ribbon(False)}</g>',
        group(503, 440, 1.4, lockup()),
    ]
    return svg(w, h, '\n'.join(body))


if __name__ == '__main__':
    (ROOT / 'wordmark.svg').write_text(svg(652, 150, lockup()))
    with TemporaryDirectory(dir=ROOT) as folder:
        work = Path(folder)
        render(banner(), ROOT / 'banner.png', work)
        render(tile(), ROOT / 'avatar.png', work)
        build_icon(work)
