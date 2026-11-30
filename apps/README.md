# App manifests

One YAML file per app: `apps/<slug>.yaml`. The site is generated from these files by `scripts/build.py` — never hand-edit pages in `site/`; change the manifest, rebuild, commit both.

## Schema

```yaml
slug: my-app            # must match the filename; used for URLs and asset paths
name: My App
tagline: One-line value proposition
problem: What it solves and for whom
stack: [Python, FastAPI, LLM-X]
featured: true                         # optional; highlight one project on the home page
status: live | beta | technical preview | prototype
links:
  github: https://github.com/<user>/<repo>
  huggingface: https://huggingface.co/spaces/<user>/<space>   # or /models/...
  demo: https://<app>.vercel.app                               # if deployed
  docs: https://github.com/<user>/<repo>/tree/main/docs        # optional docs link
  contact: https://www.linkedin.com/in/<user>/                 # CTA link
stats:                                             # optional; stat chips under the hero
  - {value: "104", label: "tests in CI"}
assets:
  screenshots:                                     # stored in assets/<slug>/screenshots/
    - plain-name.png                               #   string, or:
    - {file: named.png, caption: "One-line caption shown under the thumbnail and in the lightbox"}
  video_full: demo.mp4           # raw recording; never overwritten by edits
  video_short: short.mp4         # post-ready clip (4:5 or 9:16, H.264 + AAC)
  cover: cover.jpg               # thumbnail for the site card and LinkedIn posts
  videos:                        # optional; replaces video_short for multi-clip demos
    - file: overview.mp4
      label: "Plain-language overview"
      note: "Optional audience-facing one-liner"
      cover: cover-overview.jpg
      captions: overview.vtt
sample:                                  # optional; real output from an actual run
  note: "One line: what the sample is"
  quote: "One real line from the output (e.g. a question asked)"
  diagram: diagram.png             # rendered output image, shown inline
  downloads: [a.pdf, b.html, c.md] # files in assets/<slug>/sample/, linked for download
tldr:                                    # optional; 4-6 labeled bullets, same order every app:
  - label: "What"                  #   What / You get / Why it's different / Runs on / Stack / Status
    text: "One sentence"
sections:                                # optional; "How it works" — question-form sub-headings
  - title: "How does it work?"
    summary: "One line for a quick scan."
    body: "One or two paragraphs"
decisions:                               # optional; engineering trade-offs from ADRs
  - title: "Why <choice>?"
    body: "One or two paragraphs"
    source: "ADR-001"
    source_url: "https://github.com/<user>/<repo>/blob/main/docs/adr-log.md#adr-001-slug"
roadmap:                                 # optional; short Now / Next / Later groups
  - label: "Now"
    items: ["Item one", "Item two"]
demo_cta: "Watch a full recorded session" # optional; link text for links.demo
limitations:                             # optional; honest limits, replaces any "takeaways"
  - "One sentence"
glossary:                                # optional; one-line explains of jargon for non-specialists
  - term: "AutoGen"
    def: "One sentence a non-specialist can follow"
next_steps: "One line showing the project is alive" # legacy/simple option when roadmap is unnecessary
intro: "Outcome-first lead paragraph (1-3 sentences), under the tagline"
context: "One line: thesis / personal project / client work, plus your role"
metrics: "A short, non-duplicative result/outcome sentence; never invent a number"
launched: YYYY-MM-DD
```

## Page structure (standard, all apps)

1. Title, one-line outcome (tagline), status badge
2. Intro (outcome first, not architecture) + context line
3. Links: code, demo, docs, contact CTA
4. Demo: labeled video(s) and captioned, clickable screenshots, high on the page
5. Optional stat strip under the hero; keep hero intro and TL;DR distinct
6. TL;DR: 4-6 labeled bullets, same order every app
7. Problem: one or two human sentences, not a copy of the intro
8. Key decisions (optional): engineering trade-offs, ideally linked to ADRs
9. Terms (optional), then How it works: technical detail with short summaries and all content visible
10. Stack and real sample output
11. Limitations, then Next steps: a short roadmap grouped Now / Next / Later, or one line

Homepage cards can set `featured: true` to highlight an intentional first project. The featured card uses the first screenshot and up to three stack tags; maintain one featured project until more real app manifests exist.
Required fields: `slug`, `name`, `tagline`, `problem`, `status`. Everything else is optional. If a field you want to show is missing or stale, ask the user (or read the app's repo README) — do not guess. Unknown numbers ship as `{{your number}}` in copy; they are never invented.

## Filled example

```yaml
slug: invoice-ocr
name: Invoice OCR
tagline: Turn scanned invoices into structured data in seconds
problem: Small businesses waste hours keying invoice fields by hand; this extracts line items, totals and vendor details from photos or PDFs.
stack: [Python, FastAPI, LLM]
status: beta
links:
  github: https://github.com/junmiron/invoice-ocr
  huggingface: https://huggingface.co/spaces/junmiron/invoice-ocr
  demo: https://invoice-ocr.vercel.app
assets:
  screenshots: [1.png, 2.png]
  video_full: demo.mp4
  video_short: short.mp4
  cover: cover.jpg
metrics: "98.2% field accuracy on a 500-invoice test set"
launched: 2026-11-03
```

## Adding an app (checklist)

1. Write `apps/<slug>.yaml`.
2. Put media in `assets/<slug>/` (`screenshots/`, `demo.mp4`, `short.mp4`, `cover.jpg`).
3. Run `python scripts/build.py` (needs pyyaml + jinja2).
4. Commit manifest + assets + regenerated `site/`, push to `main`. Vercel auto-deploys; verify the live page renders title, links and media before calling it done.
