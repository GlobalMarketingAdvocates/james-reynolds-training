# Training — Your Friend James Reynolds

Part of the knowledge within the **Adyton Sacrarium** — the vault of James Reynolds' trainings.
Live at https://training.yourfriendjamesreynolds.com (GitHub Pages).

Every training presents the same way: **set up a cluster once, and it runs on its own** —
strategy, playbook, and the cluster prompt, with parallel agents grading each other.

## Look & feel (every page, no exceptions)
- Adyton Sacrarium pillar/arch frieze (`assets/adyton-sacrarium.webp` — James's original
  etched-frieze image) as the full-screen background behind everything on every page
  (cover, centered, fixed; scrolls on mobile), embedded as a data URI in
  `assets/vault.css` under a dark overlay so text stays readable. Never an inline banner.
- The gold line "Part of the knowledge within the Adyton Sacrarium" sits at the top.
- Shared treatment lives in `assets/vault.css` (Renaissance Dark: #050505 / #F5F2EA /
  #B11226 / #B99A5B, Cormorant Garamond + Inter, J monogram). Training pages link it,
  carry the vault line + back-to-vault link at top, and the vault footer at bottom.

## Trainings
- `viral-marketing-cluster/` — Starting Your Own Viral Marketing Cluster (set it up once, it runs on its own; Gary Vee playbook + cluster master prompt)
- `app-arbitrage/` — App Arbitrage: The Foreclosure Method (set up the cluster once, let it hunt; + cluster prompts)

## Adding a training
1. Create a folder `<slug>/` with a self-contained `index.html`.
2. Link `../assets/vault.css`, add the vault header (gold line +
   back-to-vault link + set-up-once framing; the frieze background comes from vault.css) and vault footer — copy from an existing training.
3. Present it as a cluster you set up once that runs on its own.
4. Add an entry to `trainings.json` and a card in root `index.html`.
5. Push to `main`; GitHub Pages publishes automatically.

## DNS (GoDaddy)
CNAME `training` -> `globalmarketingadvocates.github.io`
Do not touch the apex domain (live main site).

## Free model, courses, downloads (Dec 13, 2026)
- These trainings are **free and publicly available, always** — no pricing, no paid gate.
  Paid trainings later are a separate recorded product; this hub stays free.
- Each training: `index.html` = one-page summary, `course.html` = full course
  (viral 9 modules/35 lessons, app arbitrage 9 modules/25 lessons) with worksheets,
  send-to-your-AI packets, export, and progress checkpoints.
- Downloads are editable/fillable PDFs. The only gate is creating a free account
  (name + email) before downloading. PDFs ship as `downloads/<slug>.pdf.b64.txt`
  (base64 text; the site decodes to a real `.pdf` in the browser) because the
  GitHub push path is text-only. Regenerate after rebuilding a PDF:
  `base64 -w 76 downloads/<slug>.pdf > downloads/<slug>.pdf.b64.txt`
- Accounts/progress/worksheets: Supabase (see `supabase/migrations/`; fill
  `assets/config.js` after provisioning — empty config = local browser mode).
