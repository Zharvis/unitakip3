# Copy

How the app's messages read, in `locales/<locale>/messages.json`. The domain terms themselves are
defined in `docs/CONTEXT.md`; this page is how they are worded on screen.

## Turkish

The users are boarding-school staff, students and guests, addressed formally.

- **Formal siz.** A sentence that addresses the user uses the siz form: "Planı yayımlayın",
  "Kontrol edin", "uygulayın", never "yayımla" or "sen" in running text. A button or menu label is
  the bare verb, as Turkish interfaces write it: "Kaydet", "Sil", "Yayımla".
- **Sentence case** for headings, buttons, labels and menu items: "Geçmiş izinler", not
  "Geçmiş İzinler". A proper noun (a Facility's name) and the start of a sentence keep their capital;
  "İzin" is capitalised only where a sentence or label starts with it.
- **Terms.** Each concept has one Turkish word. `pnpm i18n:check` fails on the replaced ones
  (`TERMS` in `scripts/i18n-check.mjs` is that list):

  | Concept | Say | Not |
  |---|---|---|
  | Exception | İzin | istisna, tek seferlik kayıt |
  | Club | Birim | kulüp |
  | Student | talebe | öğrenci |
  | Duty (chore) | temizlik | |
  | Rep (a Duty type that is a standing responsibility) | başkan ("Kat başkanı"; heading "Başkanlar") | özel görev |
  | Publish | yayımla | yayınla (that is "broadcast") |
  | Cycle | Döngü | dönem (that is a holiday period) |
  | Facility admin | Yurt yöneticisi | admin |
  | Guest | misafir | |
  | Start page (the page the app opens on, whatever the role) | başlangıç sayfası (awaiting the owner's confirmation) | ana sayfa (that is Home, which Guests don't have) |
  | Module, in text about Guests | bölüm (English "area", German "Bereich") | modül |
  | Duty plan menu | Taslak / Aktif plan / Arşiv | |
  | Seeded marks | Var / Yok / İzinli | |
  | Working on (a Roll call) | üzerinde çalışan ("Şu an üzerinde çalışan: Ayşe ve Fatma") | bakıyor, açık tutuyor |

When a new concept needs a Turkish word, ask the user for it and add a row here; add the word it
replaces to `TERMS` when there is one people would reach for.
