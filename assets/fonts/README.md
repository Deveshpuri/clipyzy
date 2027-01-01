# Bundled typefaces

Every file here is licensed under the SIL Open Font License 1.1 (`OFL.txt`), which
permits bundling and redistribution inside an application. The licence must travel with
them — that is what this directory is for.

Taken from the official Google Fonts repository (`github.com/google/fonts`, `ofl/`).

| File | Family | Weight | Source |
|---|---|---|---|
| BebasNeue-Regular.ttf | Bebas Neue | 400 | static |
| Anton-Regular.ttf | Anton | 400 | static |
| Bangers-Regular.ttf | Bangers | 400 | static |
| BlackOpsOne-Regular.ttf | Black Ops One | 400 | static |
| Rajdhani-Bold.ttf | Rajdhani | 700 | static |
| Teko-Bold.ttf | Teko | 700 | instanced from `Teko[wght].ttf` |
| Cinzel-Bold.ttf | Cinzel | 700 | instanced from `Cinzel[wght].ttf` |
| Oswald-Bold.ttf | Oswald | 700 | instanced from `Oswald[wght].ttf` |
| Montserrat-ExtraBold.ttf | Montserrat | 800 | instanced from `Montserrat[wght].ttf` |
| Montserrat-Medium.ttf | Montserrat | 500 | instanced from `Montserrat[wght].ttf` |
| CormorantGaramond-Bold.ttf | Cormorant Garamond | 700 | instanced from `CormorantGaramond[wght].ttf` |

## Why some are "instanced"

Six of these families ship only as variable fonts. ffmpeg's `drawtext` cannot choose an
instance from a variable font — it renders the default, which is Regular — so asking for
Oswald Bold would have quietly produced Oswald Regular. Each was pinned to its weight
with `fontTools.varLib.instancer` and saved as a static face:

```
python -c "from fontTools.varLib import instancer; from fontTools.ttLib import TTFont; \
  instancer.instantiateVariableFont(TTFont('Oswald[wght].ttf'), {'wght': 700}, inplace=False).save('Oswald-Bold.ttf')"
```

Do not replace these with the variable originals.
