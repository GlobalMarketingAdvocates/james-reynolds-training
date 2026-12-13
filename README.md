# Training — Your Friend James Reynolds

Part of the knowledge within the **Adyton Sacrarium** — the vault of James Reynolds' trainings.
Live at https://training.yourfriendjamesreynolds.com (GitHub Pages).

Every training presents the same way: **set up a cluster once, and it runs on its own** —
strategy, playbook, and the cluster prompt, with parallel agents grading each other.

## Look & feel (every page, no exceptions)
- Adyton Sacrarium pillar/arch hero (`assets/adyton-sacrarium.webp` — James's original
  etched-frieze image from the viral marketing cluster training) as banner, with the gold
  line "Part of the knowledge within the Adyton Sacrarium" above it.
- Same image, darkened, as the whole-site background (`assets/adyton-sacrarium-bg.webp`)
  under a dark red/black overlay so text stays readable.
- Shared treatment lives in `assets/vault.css` (Renaissance Dark: #050505 / #F5F2EA /
  #B11226 / #B99A5B, Cormorant Garamond + Inter, J monogram). Training pages link it,
  carry the vault banner + back-to-vault link at top, and the vault footer at bottom.

## Trainings
- `viral-marketing-cluster/` — Starting Your Own Viral Marketing Cluster (set it up once, it runs on its own; Gary Vee playbook + cluster master prompt)
- `app-arbitrage/` — App Arbitrage: The Foreclosure Method (set up the cluster once, let it hunt; + cluster prompts)

## Adding a training
1. Create a folder `<slug>/` with a self-contained `index.html`.
2. Link `../assets/vault.css`, add the vault banner (gold line + etched-pillars image +
   back-to-vault link + set-up-once framing) and vault footer — copy from an existing training.
3. Present it as a cluster you set up once that runs on its own.
4. Add an entry to `trainings.json` and a card in root `index.html`.
5. Push to `main`; GitHub Pages publishes automatically.

## DNS (GoDaddy)
CNAME `training` -> `globalmarketingadvocates.github.io`
Do not touch the apex domain (live main site).
