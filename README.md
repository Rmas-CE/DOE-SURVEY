# DOE Energy Label Compliance Survey

Nationwide TS survey (Samsung AV, HA & AC). No deadline — open until RMAS closes it from the admin page.

| File | Para saan |
|---|---|
| `index.html` | Survey para sa TS / promoter (phone). |
| `admin.html` | RMAS Admin Dashboard (password, server-side ang check). |
| `Code.gs` | Apps Script backend na naka-bind sa Google Sheet (database). |
| `icon.svg`, `manifest.webmanifest` | Icon / "Add to Home Screen". |

## Saan galing ang listahan
- **Models (AV / HA / AC):** POSM Execution Dashboard (`?action=master`). Binabasa tuwing 5 minuto.
- **Region / TS / Store:** Inventory Tool (`?action=getOrg`). Kapag hindi sumagot, ang POSM Execution master ang gagamitin; kapag pareho walang sagot, ang huling magandang kopya (hidden tab `Source Copy`).
- Sa **Inventory Tool** ine-edit ang Region / TS / Store. Sa tool na ito naka-save lang ang Outbase / Promoter tag, ang dagdag / tinagong model para sa DOE survey (hindi ginagalaw ang POSM Execution), at ang **dagdag na store para sa DOE survey lang** (Admin → Store Status o Master Data → **+ Add store**; tab `Added Stores`). Kapag naidagdag na rin sa Inventory ang parehong pangalan ng store, ang nasa Inventory na ang gagamitin.
- **Filter** sa itaas ng Admin (Region → TS): lahat ng tab, KPI at export ay susunod sa napiling Region / TS.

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
- **Submissions** — isang row bawat submit (lahat ng hinihinging column + Soft Copy Eligible + **Business Units** at **Not Carried**). Ang lumang row na walang Business Units ay bilang na AV, HA at AC.
- **Submitted Models** — isang row bawat model (madaling i-filter ayon sa Region / TS / Store / BU).
- **Unlisted Models** — mga model na mano-manong inilagay, may Review Status.
- **Store Status** — PENDING / IN PROGRESS / PARTIAL / COMPLETED, sino ang sumasagot, at Submission ID.
- **Store Settings** — Outbase / With Promoter tag bawat store.
- **Model Overrides** — dagdag / binago / tinagong model para sa survey na ito.
- **Store Links** — lumang pangalan ng store (napalitan / tinanggal sa Inventory pagkatapos sumagot ang TS) → kasalukuyang store. Ginagawa sa Admin → Store Status → "Answers not matched to a store" → **Link**. Hindi binabago ang lumang submission; sa pagbasa lang itinutugma.
- **Added Stores** — store na idinagdag sa Admin para sa DOE survey lang (ACTIVE / REMOVED, sino at kailan).
- **Audit Log** — bawat admin change (release lock, reopen, model, classification, settings).
- `Drafts`, `Source Copy` — hidden; draft sa server at huling kopya ng listahan.

## Paano gumagana
- **Per-BU na pagsagot:** pagkatapos pumili ng store, pipili ang sumasagot ng BU (AV / HA / AC — puwedeng isa o lahat). Kapag magkakaiba ang promoter ng AV, HA at AC, kanya-kanyang submit sila. Ang BU na na-submit na ay naka-grey at hindi na masasagutan ulit. Sa bawat BU may "This store has no … on display" para sa store na walang tindang ganoong BU (naitatala bilang *Not Carried*).
- **COMPLETED** ang store kapag tapos na ang AV, HA at AC (sinagot o not carried). Habang may kulang: **PARTIAL** — makikita sa dropdown ang "✓ AV done · pending HA, AC".
- **Walang store lock** (`STORE_LOCKING = false` sa Code.gs): puwedeng sabay sumagot. Kapag dalawang tao ang nag-submit ng parehong BU, ang nauna lang ang tatanggapin.
- **Draft:** bawat tick ay naka-save sa phone agad at sa server makalipas ang ~1 segundo. Pagbukas ulit: "Continue Previous Survey".
- **Duplicate:** sa server tinitingnan (bawat BU). Kapag nawalan ng signal habang nagsa-submit, ligtas pindutin ulit — iisang record lang ang mabubuo.
- **Reopen:** sa Admin lang (Store Status → View AV/HA/AC → Reopen), may kailangang dahilan. Ang BU lang ng submission na iyon ang babalik sa pending; ang ibang BU ng store ay hindi gagalaw. Ang lumang submission ay minamarkahang REOPENED (hindi binubura) at nasa Audit Log.
- Ang confirmation ay lalabas lang pagkatapos ma-save sa Sheet.
