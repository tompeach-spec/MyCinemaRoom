# Projection Room

A home cinema design & build website: free calculator tools first, monetised over time through ads and affiliate/referral links.

**Live tool:** Projector throw distance calculator (homepage)
**Stack:** Plain HTML / CSS / JS — no build step, no dependencies, deploys as-is.

---

## Why static HTML/CSS/JS (not React/Next.js)

- Zero build config on Vercel or Netlify — drag-and-drop or git push, done.
- Fastest possible load time, which matters for both SEO and ad viewability.
- Each calculator is genuinely independent — no shared app state needed yet — so a framework buys little right now.
- Easy upgrade path later: if you add user accounts, saved designs, or a CMS-driven blog, that's the point to move to Next.js. Nothing here locks you out of that.

## Project structure

```
cinema-site/
├── index.html              Homepage + throw distance calculator (hero tool)
├── css/
│   └── style.css           All design tokens & styles
├── js/
│   └── throw-calculator.js Throw distance logic + live SVG beam diagram
├── pages/
│   ├── cost-calculator.html   Placeholder for Tool 02
│   └── room-layout.html       Placeholder for Tool 03
└── assets/                 (empty — for future images/icons)
```

## Deploying

**Netlify:** drag the `cinema-site` folder into the Netlify dashboard, or `netlify deploy` from inside it. No build command needed — set publish directory to `.`

**Vercel:** `vercel` from inside `cinema-site/` and accept the defaults (framework preset: "Other", no build command, output directory: `.`).

Either way, buy a real domain (e.g. `.com` or `.co`) before you start pushing for search traffic or ad approval — most ad networks and some affiliate programs want a proper domain, not a `*.vercel.app` / `*.netlify.app` subdomain.

---

## Roadmap

| # | Tool | Status | Notes |
|---|------|--------|-------|
| 01 | Throw distance calculator | **Live** | Screen size + projector throw ratio → min/max/recommended mounting distance, with a live SVG diagram. |
| 02 | Build cost estimator | Next | Budget / mid / premium cost tiers by room size. This is where affiliate links start earning — link each cost line item (projector, screen, seating, acoustic panels) to real products. |
| 03 | Room & seating layout planner | Planned | Room dimensions → suggested screen size, row spacing, viewing angle. Natural home for a "recommended distance" cross-check against the throw calculator. |
| 04 | Acoustic treatment guide | Planned | Panel coverage estimate from room volume. |
| 05 | Gear database | Planned | Curated picks by budget tier — the affiliate backbone that all calculators can point into. |

Each new tool should follow the same pattern as the throw calculator: a `pages/xxx.html` file, its own `js/xxx.js`, sharing `css/style.css`. Add it to the `tool-grid` and `roadmap` sections in `index.html` and flip its status pill from "Planned" → "In progress" → "Live".

## Monetisation plan

**Ads**
- Start applying to an ad network (e.g. Google AdSense, Ezoic, Mediavine once traffic qualifies) once you have a handful of tools live and some organic traffic — most networks want original content and steady visits before approval.
- Placeholder ad slots (dashed boxes marked "Ad slot") are already in the homepage layout, positioned so they never interrupt someone mid-calculation. Swap the placeholder `div.slot` for your ad network's script tag when approved.

**Affiliate / referral links**
- Amazon Associates is the easiest to start with for projectors, screens, and cabling.
- Specialist AV retailers (e.g. Projector People, ProjectorScreen.com) often have their own affiliate programs with better commission rates on big-ticket items.
- The cost estimator (Tool 02) is the natural home for these — every line item in a cost breakdown can carry a "shop this" link.
- **Legal note:** wherever affiliate links appear, disclose it clearly (the footer already includes a disclosure line — expand this into a proper `/disclosure` page before publishing).

**SEO**
- Each calculator page should target its own search intent: "projector throw distance calculator", "home cinema room cost", "home theater seating layout calculator", etc.
- Once the tools are live, adding a handful of genuinely useful articles (e.g. "how to choose a projector throw ratio") around each tool will help organic search traffic more than the tools alone.

---

## Editing the throw distance calculator

The maths lives in `js/throw-calculator.js`:

```
screen width  = diagonal × aspect_w / √(aspect_w² + aspect_h²)
throw distance = throw ratio × screen width
```

- `ASPECTS` — add more aspect ratios here if needed.
- `THROW_PRESETS` — the "throw type" dropdown; add real projector models here later if you want a "search by projector model" dropdown instead of throw-ratio presets.
- `drawBeam()` — renders the live SVG diagram; purely schematic, not to exact scale, but proportioned to the numbers entered.
