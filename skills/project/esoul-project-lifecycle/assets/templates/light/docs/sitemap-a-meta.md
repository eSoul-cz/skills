# Sitemap, meta a SEO plán: {{PROJECT_NAME}}

<!-- Jeden odstavec: jaký web to je (onepager, vícestránkový, s administrací), proč má takovou
     strukturu stránek a jaká klíčová slova má pokrýt. Obsah stránek je v obsah-novy-web.md. -->

Produkční adresa: {{PRODUCTION_URL}}. Preview: {{STAGING_URL}} (`noindex`, basic auth).

## Strom stránek

```
/                                   Úvod
├── /kontakt/
├── /ochrana-osobnich-udaju/        noindex
└── /404                            noindex
```

<!-- Pod stromem důvody pro neobvyklé URL (zachovaná stará URL, přejmenování, nová stránka). -->

Šablony pro návrh (desktop 1440 a mobil 390); stav schválení vede [design-log.md](design-log.md):

1. Homepage
2. Textová stránka (zásady ochrany osobních údajů)
3. 404
4. OG obrázek

## Meta title a description

Title nejvýše 60 znaků, description 110–155 znaků. Délky ověřuje SEO spec (Playwright), spouštěný lokálně před review.

| URL | Primární klíčové slovo | Meta title | Meta description | H1 |
|---|---|---|---|---|
| `/` | TBD | TBD | TBD | TBD |
| `/kontakt/` | TBD | TBD | TBD | Kontakt |
| `/ochrana-osobnich-udaju/` | (noindex) | TBD | TBD | Ochrana osobních údajů |

## OG obrázky

- 1200×630 px, jeden na každou indexovanou stránku, ze sdílené šablony v Pencilu.
- Exporty v `assets/og_images/{slug}.png` (Git LFS); slug je cesta bez lomítek, podstránky
  spojené pomlčkou, homepage `uvod.png`.
- Twitter card `summary_large_image`.

## Strukturovaná data (JSON-LD)

- **Globálně v layoutu:** <!-- typ organizace (LocalBusiness a jeho podtyp, Organization,
  Person), name, url, logo, telephone, email, address, geo, areaServed, identifier (IČ),
  sameAs, případně hasCredential a makesOffer. -->
- **Podstránky:** <!-- Service, Product, Article, CreativeWork, BreadcrumbList; FAQPage u
  stránek s FAQ. -->
- **Bez `AggregateRating` z vlastních recenzí** na vlastním webu — Google je nezobrazí a
  porušuje to jeho pravidla.
- Každý typ projde validátorem Schema.org a Rich Results Test před spuštěním
  ([nasazeni.md](nasazeni.md#spouštěcí-checklist)).

## Technické SEO

- Sitemap bez stránek s `noindex` (generování viz [ai-readiness.md](ai-readiness.md)).
- Kanonické URL v jednotném tvaru podle guidelinu `public-website.md` (Crawling and indexing),
  `lang="cs"`, `og:locale=cs_CZ`.
- Obrázky v moderních formátech (AVIF/WebP) se zadaným `width` a `height`, lazy mimo první
  obrazovku, hero s `fetchpriority="high"`.
- Animace neblokují LCP a respektují `prefers-reduced-motion`.
- Obsah a odkazy jsou v HTML ze serveru (`public-website.md`, Content in the HTML).

## Dohledatelnost v AI (GEO)

Pravidla pro crawlery, `robots.txt`, sitemapu, `llms.txt`, Markdown verze, JSON-LD, fakta a
feedy jsou v [ai-readiness.md](ai-readiness.md); plní je slices AI-01 až AI-06 v plánu.
Obsahové zásady pro texty: fakta jako text, odpověď na začátku, autor a datum u článků, jména,
adresa a telefon shodné s Firmy.cz a Google Business Profile.

## 301 přesměrování ze starého webu

Redirecty ze starého webu řídí guideline `public-website.md` (Redirects from an old site; 301 na
nejbližší stránku, 410 pro obsah bez náhrady). Seznam starých URL vychází z
[obsahu starého webu](obsah-stary-web.md), ze sitemap starého webu a z exportu Search Console.

| Stará URL | Nová URL | Kód |
|---|---|---|

## Co dodá klient

Otevřené položky a jejich rozhodnutí. Odškrtnutá položka nese datum a to, jak byla vyřízena;
údaj rozhodnutý bez klienta říká, podle čeho se rozhodl.

- [ ] Logo ve vektoru a favicon
- [ ] Fotky (portrét, zakázky nebo produkty, provozovna)
- [ ] Kontaktní a fakturační údaje k ověření
- [ ] Texty, které píše klient
- [ ] Přístup k doméně a DNS
- [ ] Přístup do Google Search Console, Google Business Profile a Firmy.cz

## Otevřené body

<!-- Body, které nejsou úkolem pro klienta, ale ještě nejsou rozhodnuté. Otázku na klienta
     veďte jako issue (nebo task) se štítkem `question` a tady na ni jen odkažte (`#N`).
     Rozhodnutí s alternativami jde do rozhodnuti.md. -->
