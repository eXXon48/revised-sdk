# {{name}}

A skin for the Mazda CMU, built with `revised-sdk`. It changes two stock files:

| Stock file | Project file | How |
|---|---|---|
| `/jci/gui/common/images/background.png` | `skin/common/images/background.png` | whole file, same pixel size as stock (800x480) |
| `/jci/gui/common/controls/List2/css/List2Ctrl.css` | `skin/common/controls/List2/css/List2Ctrl.css.diff` | three-way diff: colour of the first text line of `style01` list items |

- `skin/` mirrors the stock tree under `/jci/gui/`, so files with the same name in different controls do not clash.
- `assets.tsv` lists every stock PNG the skin replaces: its live path, its stock pixel size (from `revised-sdk baseline png-size`), the screens it shows on and its role.
- `src/<name>.svg` is the source of each PNG. When two controls share a file name, name the source `src/<control>_<name>.svg`. Edit the SVG, then run `sh tools/render.sh` in the SDK image: it renders every row of `assets.tsv` into `skin/`.
- The diff holds only the changed line and one line of stock context on each side. Never put a whole stock file, or a modified copy of one, into the project.
- Other list styles keep their colour (FM station rows use `style06` and stay white). Each list style needs its own hunk in the diff.
- `mod.yaml` lists the changes, each with a `reason`.
- `.gitattributes` keeps every file byte for byte: some stock CSS files have CRLF line endings, and a diff against them must keep those.
- `.github/workflows/build.yml` lints and builds the package on every push. A tag `v<version>` on `main` (or `dev/v<version>` on `develop`) attaches the package and its sha256 to a GitHub release. The tag must match `version` in `mod.yaml`.

```
sh tools/render.sh     # in the SDK image (it has rsvg-convert)
revised-sdk lint       # png-size, diff-apply and CSS checks
revised-sdk build      # writes dist/{{name}}-<version>.rvp
```

Choose a license for your skin before you publish it. This template is under MIT No Attribution: you may use it with no notice.

See "Skins" in the SDK guide for the full workflow.
