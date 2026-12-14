"""Turn the Classification Board's mono symbol EPS files (Illustrator 11, 2005) into SVG.

Browsers cannot show EPS. These files draw with only a handful of operators -- mo, li, cv,
cp and f, in a page already flipped to y-down -- so the paths are copied straight across.
The white artboard fill is dropped, leaving the black artwork on a transparent ground,
and each symbol is cropped to its artwork.

  python tools/eps_to_svg.py            reads Sym_5mm_mono_*.eps, writes classification/*.svg
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NUM = re.compile(r"^-?\d*\.?\d+$")


def convert(eps: str) -> str:
    start = eps.index("%%EndPageSetup")
    end = eps.index("%ADOBeginClientInjection: EndPageContent", start)
    tokens = eps[start:end].split("\n", 1)[1].split()
    if "1 -1 scale" not in eps[start:end]:
        raise ValueError("expected a y-down page")
    stack: list[float] = []
    path: list[str] = []
    points: list[tuple[float, float]] = []
    shapes: list[tuple[str, str, list]] = []
    colour = "#000"
    for t in tokens:
        if NUM.match(t):
            stack.append(float(t))
            continue
        n = lambda v: f"{v:g}"
        if t == "mo":
            x, y = stack[-2:]; path.append(f"M{n(x)} {n(y)}"); points.append((x, y))
        elif t == "li":
            x, y = stack[-2:]; path.append(f"L{n(x)} {n(y)}"); points.append((x, y))
        elif t == "cv":
            c = stack[-6:]; path.append("C" + " ".join(n(v) for v in c))
            points += [(c[0], c[1]), (c[2], c[3]), (c[4], c[5])]
        elif t == "cp":
            path.append("Z")
        elif t == "cmyk":
            c, m, y, k = stack[-4:]
            rgb = [round(255 * (1 - v) * (1 - k)) for v in (c, m, y)]
            colour = "#{:02x}{:02x}{:02x}".format(*rgb)
        elif t in ("f", "f*"):
            shapes.append((colour, "".join(path), points, "evenodd" if t == "f*" else "nonzero"))
            path, points = [], []
        elif t in ("clp", "newpath", "np"):
            path, points = [], []   # the page clip, not artwork
        stack.clear()
    art = [s for s in shapes if s[0] != "#ffffff"]   # the white artboard
    xs = [x for s in art for x, _ in s[2]]
    ys = [y for s in art for _, y in s[2]]
    x0, y0, x1, y1 = min(xs), min(ys), max(xs), max(ys)
    body = "".join(f'<path fill="{c}" fill-rule="{r}" d="{d}"/>' for c, d, _, r in art)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x0:g} {y0:g} {x1 - x0:g} {y1 - y0:g}" '
            f'width="{x1 - x0:g}" height="{y1 - y0:g}">{body}</svg>\n')


def main() -> int:
    out = ROOT / "classification"
    out.mkdir(exist_ok=True)
    for f in sorted(ROOT.glob("Sym_5mm_mono_*.eps")):
        name = f.stem.removeprefix("Sym_5mm_mono_")
        svg = convert(f.read_bytes().decode("latin-1"))
        (out / f"{name}.svg").write_text(svg, encoding="utf-8")
        print(f"{f.name} -> classification/{name}.svg")
    return 0


if __name__ == "__main__":
    sys.exit(main())
