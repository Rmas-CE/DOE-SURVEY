# DOE Energy Label Compliance Survey

Nationwide TS survey (Samsung AV, HA & AC). Deadline: **Monday, December 7, 2026 – end of day**.

| File | Para saan |
|---|---|
| `index.html` | Survey para sa TS / promoter (phone). |
| `admin.html` | RMAS Admin Dashboard (password, server-side ang check). |
| `Code.gs` | Apps Script backend na naka-bind sa Google Sheet (database). |
| `icon.svg`, `manifest.webmanifest` | Icon / "Add to Home Screen". |

## Saan galing ang listahan
- **Models (AV / HA / AC):** POSM Execution Dashboard (`?action=master`). Binabasa tuwing 5 minuto.
- **Region / TS / Store:** Inventory Tool (`?action=getOrg`). Kapag hindi sumagot, ang POSM Execution master ang gagamitin; kapag pareho walang sagot, ang huling magandang kopya (hidden tab `Source Copy`).
- Sa **Inventory Tool** lang ine-edit ang Region / TS / Store. Sa tool na ito naka-save lang ang Outbase / Promoter tag at ang dagdag / tinagong model para sa DOE survey (hindi ginagalaw ang POSM Execution).

## Setup (isang beses)
1. Gumawa ng bagong Google Sheet: **DOE Energy Label Survey**.
2. Extensions → Apps Script → i-paste ang `Code.gs` → Save.
3. Piliin ang `setup` → Run → Allow. Sa Execution log makikita kung ilang store at model ang nabasa.
4. Project Settings → Script properties → Add `ADMIN_KEY` = password ng RMAS. (Kung wala, `RMAS-DOE-2026` ang gagamitin; puwede ring palitan sa Admin → Settings.)
5. Deploy → New deployment → **Web app** → Execute as: **Me** → Who has access: **Anyone** → Deploy. Kopyahin ang URL.
6. Ilagay ang URL sa `API_URL` ng `index.html` at `admin.html`, saka i-upload sa GitHub Pages (hal. `rmas-ce.github.io/DOE-LABEL-SURVEY/`).
7. (Opsyonal) Run `installTriggers` → araw-araw na backup ng Sheet sa Drive folder "DOE Survey Backups" at oras-oras na paglinis ng naiwang lock.

Pag-update ng `Code.gs`: Deploy → Manage deployments → ✏️ → Version: New version → Deploy (pareho ang URL).

## Mga tab sa Google Sheet
- **Submissions** — isang row bawat store (lahat ng hinihinging column + Soft Copy Eligible).
- **Submitted Models** — isang row bawat model (madaling i-filter ayon sa Region / TS / Store / BU).
- **Unlisted Models** — mga model na mano-manong inilagay, may Review Status.
- **Store Status** — PENDING / IN PROGRESS / COMPLETED, sino ang sumasagot, at Submission ID.
- **Store Settings** — Outbase / With Promoter tag bawat store.
- **Model Overrides** — dagdag / binago / tinagong model para sa survey na ito.
- **Audit Log** — bawat admin change (release lock, reopen, model, classification, settings).
- `Drafts`, `Source Copy` — hidden; draft sa server at huling kopya ng listahan.

## Paano gumagana
- **Store lock:** pagpili ng store, ni-reserve ito sa server para sa phone na iyon. Ang ibang phone ay makakakita ng "IN PROGRESS (pangalan)" at hindi makaka-submit. Kusang nare-release pagkalipas ng 30 minutong walang galaw (palitan sa Admin → Settings). Puwede ring i-release ng admin.
- **Draft:** bawat tick ay naka-save sa phone agad at sa server makalipas ang ~1 segundo. Pagbukas ulit: "Continue Previous Survey".
- **Duplicate:** sa server tinitingnan; ang COMPLETED na store ay naka-grey at hindi na matatanggap. Kapag nawalan ng signal habang nagsa-submit, ligtas pindutin ulit — iisang record lang ang mabubuo.
- **Reopen:** sa Admin lang, may kailangang dahilan; ang lumang submission ay minamarkahang REOPENED (hindi binubura) at nasa Audit Log.
- Ang confirmation ay lalabas lang pagkatapos ma-save sa Sheet.
