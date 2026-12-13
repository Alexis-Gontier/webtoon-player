"""Génère les données du site de lecture (dossier site/) :
site/src/data/chapters.json, les vignettes site/public/thumbs/N.webp et les images de partage
site/public/og/N.jpg (1200 × 630, plus cover.jpg pour l'accueil).

Usage : python scripts/make_viewer.py, puis `pnpm run build` dans site/.
À relancer après chaque rendu pour mettre à jour la liste des chapitres.
"""

import json
import subprocess
from datetime import date
from pathlib import Path

from PIL import Image, ImageEnhance, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
THUMB_SIZE = (400, 560)
OG_SIZE = (1200, 630)


def added_date(root, n):
    """Date de mise en ligne : premier commit des copies web du chapitre, sinon aujourd'hui (pas encore commité)."""
    try:
        out = subprocess.run(
            ["git", "log", "--diff-filter=A", "--format=%as", "--", f"chapters_web/fr/chapter-{n}"],
            cwd=root, capture_output=True, text=True, check=True,
        ).stdout.split()
    except (OSError, subprocess.CalledProcessError):
        out = []
    return out[-1] if out else date.today().isoformat()


def chapter_data(root=ROOT):
    chapters = []
    for fr_dir in sorted((root / "chapters_fr").glob("chapter-*"), key=lambda p: int(p.name.split("-")[1])):
        en_dir = root / "chapters_en" / fr_dir.name
        pages = []
        for fr in sorted(fr_dir.iterdir()):
            en = next(en_dir.glob(fr.stem + ".*"), None)
            if not en:
                continue
            width, height = Image.open(fr).size
            pages.append({
                "name": fr.stem,
                "en": en.relative_to(root).as_posix(),
                "fr": fr.relative_to(root).as_posix(),
                "w": width,
                "h": height,
            })
        n = fr_dir.name.split("-")[1]
        chapters.append({"name": n, "pages": pages, "date": added_date(root, n)})
    return chapters


def site_data(chapters):
    # Format de la collection Astro : un id texte par entrée (file() loader).
    return [{"id": c["name"], "n": int(c["name"]), "date": c["date"], "pages": c["pages"]} for c in chapters if c["pages"]]


def best_window(sources):
    """(page, y) de la zone au ratio de la vignette la plus détaillée : évite les hauts de page vides.

    Entropie de l'histogramme plutôt qu'écart-type : un aplat moitié blanc moitié noir a un fort
    écart-type mais une entropie faible, un dessin a beaucoup de tons différents.
    """
    best = None
    for src in sources:
        with Image.open(src) as im:
            win = round(im.width * THUMB_SIZE[1] / THUMB_SIZE[0])
            scale = 100 / im.width
            small = im.convert("L").resize((100, max(1, round(im.height * scale))))
        win_small = max(1, round(win * scale))
        for y in range(0, max(1, small.height - win_small + 1), max(1, win_small // 4)):
            score = small.crop((0, y, small.width, y + win_small)).entropy()
            if best is None or score > best[0]:
                best = (score, src, round(y / scale))
    return best[1], best[2]


def make_thumb(sources, dest):
    # Refaite seulement si une des pages candidates a changé.
    if dest.exists() and dest.stat().st_mtime >= max(s.stat().st_mtime for s in sources):
        return
    src, top = best_window(sources)
    with Image.open(src) as im:
        bottom = min(im.height, top + round(im.width * THUMB_SIZE[1] / THUMB_SIZE[0]))
        crop = im.convert("RGB").crop((0, top, im.width, bottom))
        crop.resize(THUMB_SIZE, Image.LANCZOS).save(dest, "WEBP", quality=80)


def make_og(src, dest):
    """Image de partage 1200 × 630 : l'image entière au centre, sur un fond flou et assombri d'elle-même."""
    if dest.exists() and dest.stat().st_mtime >= src.stat().st_mtime:
        return
    with Image.open(src) as im:
        im = im.convert("RGB")
        scale = max(OG_SIZE[0] / im.width, OG_SIZE[1] / im.height)
        bg = im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)
        left, top = (bg.width - OG_SIZE[0]) // 2, (bg.height - OG_SIZE[1]) // 2
        bg = bg.crop((left, top, left + OG_SIZE[0], top + OG_SIZE[1])).filter(ImageFilter.GaussianBlur(24))
        bg = ImageEnhance.Brightness(bg).enhance(0.45)
        fg = im.resize((round(im.width * OG_SIZE[1] / im.height), OG_SIZE[1]), Image.LANCZOS)
        bg.paste(fg, ((OG_SIZE[0] - fg.width) // 2, 0))
        bg.save(dest, "JPEG", quality=85, optimize=True)


def write_site(root, chapters):
    data = site_data(chapters)
    out = root / "site" / "src" / "data" / "chapters.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    # LF forcé : sous Windows, write_text écrirait du CRLF et git verrait le fichier modifié à chaque rendu.
    out.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8", newline="\n")
    thumbs = root / "site" / "public" / "thumbs"
    thumbs.mkdir(parents=True, exist_ok=True)
    for c in data:
        # Pages 2 à 4 : la première est souvent un crédit ou une bannière.
        candidates = c["pages"][1:4] or c["pages"][:1]
        make_thumb([root / p["fr"] for p in candidates], thumbs / f"{c['n']}.webp")
    og = root / "site" / "public" / "og"
    og.mkdir(parents=True, exist_ok=True)
    for c in data:
        make_og(thumbs / f"{c['n']}.webp", og / f"{c['n']}.jpg")
    cover = root / "site" / "public" / "cover.webp"
    if cover.exists():
        make_og(cover, og / "cover.jpg")


def main():
    write_site(ROOT, chapter_data())
    print("site/src/data/chapters.json et vignettes générés ; lancer `pnpm run build` dans site/")


if __name__ == "__main__":
    main()
