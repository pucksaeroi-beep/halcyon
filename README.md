<div align="center">

<img src="docs/logo.png" width="128" height="128" alt="Halcyon icon" />

# Halcyon

**A calm, fast Azure explorer for macOS.**
Browse Blob Storage like Finder, reveal Key Vault secrets, copy AI Foundry keys, stop PostgreSQL to save money, run KQL, and see what you're spending: all without the Azure Portal. A permissioned MCP server lets Claude Code work with your Azure and Blob Storage too.

[![macOS](https://img.shields.io/badge/macOS-Apple%20Silicon-black?logo=apple)](#-download)
[![Electron](https://img.shields.io/badge/Electron-39-47848F?logo=electron&logoColor=white)](https://www.electronjs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![MCP](https://img.shields.io/badge/MCP-Streamable%20HTTP-a855f7)](#-ai-access-mcp)

<a href="https://github.com/pucksaeroi-beep/halcyon/releases/latest/download/Halcyon-mac-arm64.dmg"><img src="https://img.shields.io/badge/Download_for_macOS-1a7fe0?style=for-the-badge&logo=apple&logoColor=white" height="44" alt="Download for macOS" /></a>

[Download](#-download) · [Features](#-features) · [AI access (MCP)](#-ai-access-mcp) · [Proxy](#-proxy--no-proxy) · [Shortcuts](#%EF%B8%8F-shortcuts) · [Install from source](#-install-from-source) · [Where data lives](#-where-data-lives) · [ภาษาไทย](#-ภาษาไทย)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/overview-dark.png" />
  <img src="docs/screenshots/overview.png" alt="Halcyon overview: month-to-date cost, budget and services" width="900" />
</picture>

</div>

## ⬇️ Download

1. Download **[Halcyon-mac-arm64.dmg](https://github.com/pucksaeroi-beep/halcyon/releases/latest/download/Halcyon-mac-arm64.dmg)** (Apple Silicon).
2. Open it and drag **Halcyon** into **Applications**.
3. The app is not notarized, so on first launch macOS says it can't check it. Open **System Settings → Privacy & Security** and click **Open Anyway**, or run:
   ```bash
   xattr -dr com.apple.quarantine /Applications/Halcyon.app
   ```
4. Halcyon signs in through the **Azure CLI**. If you don't have it yet: `brew install azure-cli`.

## Why Halcyon?

The Azure Portal can do everything, but it's slow and every task takes many clicks. Most days you only need a few things: find a file in a container, copy a connection string, check a secret, see if something is costing money. Halcyon does those quickly in one native-feeling window:

- **One list of everything** in the subscription, grouped by service, with instant filtering and **⌘K** to jump anywhere.
- **Blob Storage that feels like Finder**: folders, drag-and-drop upload, preview, multi-select download and share links.
- **Work and personal accounts never mix.** Each profile is its own Azure CLI folder (`AZURE_CONFIG_DIR`), so switching is one click.
- **Your AI assistant can help, within limits you set.** The built-in MCP server shares only the profiles you pick, read-only or read-write, with or without secrets.
- **A guide inside the app** (<kbd>⌘?</kbd>) explains every feature in Thai and English, with buttons that jump to the real screen.
- **Your password never reaches the app.** Sign-in happens in your browser through `az login`; Halcyon only asks the CLI for short-lived tokens.

## ✨ Features

<table>
<tr><td width="58%"><img src="docs/screenshots/blobs.png" alt="Blob Storage browser" /></td>
<td><h3>Blob Storage browser</h3>
Containers on the left, folders and files in the middle, preview on the right (images, text, JSON, Markdown, CSV).
<ul>
<li>Drag files or whole folders in to upload, with progress; drop onto a folder row to upload straight into it</li>
<li><b>New Folder</b> (<kbd>⇧⌘N</kbd>), kept with a hidden <code>.keep</code> marker so empty folders don't vanish</li>
<li>Download several files or folders at once, or <b>Download Folder</b> with nothing selected to save the whole folder or container, sub-folders included</li>
<li><b>Share Link</b>: a read-only SAS URL that expires in 1 hour, 1 day or 7 days</li>
<li>Create and delete containers; delete asks first</li>
<li>Uses the account key when allowed, or your Entra ID token (user-delegation SAS) when shared keys are off</li>
</ul></td></tr>
<tr><td><img src="docs/screenshots/keyvault.png" alt="Key Vault secrets" /></td>
<td><h3>Key Vault</h3>
Secrets are listed with their dates. A value is fetched only when you click 👁 or copy it. Add a new secret or a new version, and see keys and certificates with their expiry dates.</td></tr>
<tr><td><img src="docs/screenshots/foundry.png" alt="AI Foundry deployments" /></td>
<td><h3>AI Foundry &amp; Cognitive Services</h3>
Model deployments (name, model, version, capacity), Foundry projects with their endpoints, and the keys and endpoint ready to copy.</td></tr>
<tr><td><img src="docs/screenshots/postgres.png" alt="PostgreSQL Flexible Server" /></td>
<td><h3>PostgreSQL, Redis, Service Bus, Communication Services</h3>
<b>Stop / Start</b> a PostgreSQL Flexible Server to pause compute billing, copy a ready <code>psql</code> command, list databases and firewall rules, and allow your current IP in one click. Redis hosts and keys, Service Bus queues with dead-letter counts, ACS connection strings.</td></tr>
<tr><td><img src="docs/screenshots/logs.png" alt="KQL logs" /></td>
<td><h3>Log Analytics &amp; Application Insights</h3>
Run KQL with <kbd>⌘↩</kbd> over the last hour, day, week or month, and sort the results. Alert rules and action groups show their criteria and receivers.</td></tr>
<tr><td><img src="docs/screenshots/network.png" alt="Network security group rules" /></td>
<td><h3>Networking &amp; identity</h3>
VNets with their subnets, NSG rules sorted by priority, route tables, private endpoints with their DNS, NICs, and the client and principal IDs of managed identities. Every resource also has a collapsible <b>JSON</b> view and an <b>Open in Portal</b> button for anything else.</td></tr>
<tr><td><img src="docs/screenshots/mcp.png" alt="AI access (MCP)" /></td>
<td><h3>AI access (MCP)</h3>
Share an Azure profile with Claude Code or any MCP client: <b>read only</b> or <b>read &amp; write</b>, secrets on or off, and a dialog before every change. The AI can list and read resources, call any Azure REST API, run KQL, and browse, read, download, upload and write blobs. See <a href="#-ai-access-mcp">below</a>.</td></tr>
<tr><td><img src="docs/screenshots/guide.png" alt="In-app guide" /></td>
<td><h3>Guide</h3>
Every feature on one page, in Thai or English, with its shortcut and a <b>Show me</b> button that opens the real screen. Open it from the sidebar or <kbd>⌘?</kbd>.</td></tr>
<tr><td><img src="docs/screenshots/proxy.png" alt="Proxy settings" /></td>
<td><h3>Proxy / no proxy, per profile</h3>
The work account through the company proxy, the personal one direct. Each profile follows the <b>macOS settings</b> (PAC files included), goes <b>direct</b>, or uses a <b>custom</b> HTTP, HTTPS or SOCKS5 proxy with a no-proxy list. <b>Test Connection</b> checks it before you save. See <a href="#-proxy--no-proxy">below</a>.</td></tr>
<tr><td><img src="docs/screenshots/profiles.png" alt="Profiles" /></td>
<td><h3>Profiles &amp; cost</h3>
Add as many sign-ins as you like (work, personal, a customer's tenant). The Overview shows month-to-date cost per day, cost by service and your budget, so a surprise bill doesn't stay a surprise.</td></tr>
</table>

Also supported with highlights and JSON: Container Registry (repositories, tags, <code>docker pull</code> commands), Email Communication, Cosmos DB, SQL, App Service, Container Apps, Static Web Apps, public IPs, private DNS zones, Portal dashboards and any other resource type.

## 🤖 AI access (MCP)

Halcyon runs an [MCP](https://modelcontextprotocol.io) server on `127.0.0.1:7433`, so Claude Code and other AI clients can work with Azure through your existing sign-ins. Open **AI Access** (<kbd>⇧⌘M</kbd>), turn the server on, and choose per profile:

| Per profile | |
|---|---|
| **Off** (default) | Hidden from AI clients. |
| **Read only** | Subscriptions, resources, any `GET` on the Azure REST API, KQL queries, and listing, reading and downloading blobs. Nothing in Azure can change. |
| **Read & write** | Adds `PUT` / `PATCH` / `DELETE`, start / stop, Key Vault secret updates, and uploading, writing and deleting blobs. With **Ask me before every change** on (the default), Halcyon shows the call in a dialog and waits for Allow / Deny. |
| **Share secrets** | Off by default. Allows account keys, connection strings, Key Vault secret values and SAS share links. |

Every call runs with that profile's own Azure CLI token, so Azure RBAC still applies on top. Requests need a bearer token, and only `localhost` is accepted (no browser pages). **Recent AI activity** in the same window lists every call, including denied ones.

Connect Claude Code with one command (the **Copy** button fills in your token):

```bash
claude mcp add --transport http halcyon http://127.0.0.1:7433/mcp --header "Authorization: Bearer <token>"
```

Tools:

- `list_profiles`, `list_subscriptions`, `list_resources`, `get_resource`
- `azure_api`: any Resource Manager call (plus Key Vault and Log Analytics / App Insights APIs). Halcyon adds the `api-version` when it's missing.
- `service_action`: ready-made actions such as Key Vault secrets, PostgreSQL databases and start / stop, Foundry deployments, Service Bus counts and ACR tags
- `run_kql`
- `blob_list_containers`, `blob_list`, `blob_read` (text and images), `blob_download` (a file, a folder or a whole container)
- With write access: `blob_write`, `blob_upload`, `blob_mkdir`, `blob_delete`, `blob_create_container`, `blob_delete_container`
- With secrets: `blob_share_link`
- Blob cache: `halcyon_refresh`, `halcyon_cache_status`

### Blob cache

Containers that rarely change shouldn't make every AI call wait on Azure. With **Blob cache** on (AI Access → Blob cache, on by default), blob lists and file bytes for AI clients and the File API come from a local copy: a container is listed once on first use, and each file is downloaded the first time it's read. New files from elsewhere show up after `halcyon_refresh` (or `POST /api/refresh/{account}/{container}`). Changes made through Halcyon update the copy automatically. Pass `fresh=true` (API: `?fresh=1`) for one live call, or switch the cache off to always read live. A call that runs over 25 s replies `still_running` and finishes in the background instead of timing out the client. The Halcyon window itself always shows live data.

Things to ask: *"What in rg-lab costs the most, and can anything be stopped?"* · *"Find 500 errors in App Insights in the last hour."* · *"Upload ~/reports to the docs container."* · *"Download the brand/ folder."*

### File API for programs (read-only)

The same server answers plain HTTP for programs on your Mac, such as a Java batch you are testing against a dev storage account. It signs in with the profile's `az login`, so no account keys or connection strings are needed. It only reads: `GET` and `HEAD`, any file type and size, streamed.

```bash
curl -H "Authorization: Bearer $HALCYON_TOKEN" "http://127.0.0.1:7433/api/list/<account>/<container>?prefix=input/&recursive=true"
curl -H "Authorization: Bearer $HALCYON_TOKEN" -o report.xlsx "http://127.0.0.1:7433/api/file/<account>/<container>/input/report.xlsx"
```

Routes, status codes and a runnable Spring Batch example (txt/csv + Excel, switching to the Azure SDK with Managed Identity when deployed): [docs/file-api.md](docs/file-api.md) and [examples/spring-batch-blob](examples/spring-batch-blob).

## 🌐 Proxy / no proxy

Open **Profiles & sign-in** (<kbd>⌘,</kbd>) and press the globe button of a profile:

| Mode | What happens |
|---|---|
| **macOS settings** (default) | Follows System Settings → Network → Proxies, including automatic proxy (PAC) files and their bypass list. With no proxy set, connections go direct. |
| **No proxy** | Always direct, even when the Mac has a proxy set (handy for a personal account on the company VPN). |
| **Custom proxy** | `http://host:port`, `https://host:port` or `socks5://host:port`, with an optional user name and password. |

**No proxy for** takes a comma-separated list: `localhost`, `*.corp.example` or `.corp.example` (with sub-domains), IPs, ranges like `10.0.0.0/8`, and `host:port`.

The Azure CLI, the REST API and Blob Storage of a profile all go through one local bridge on `127.0.0.1` that applies the rule, so they never disagree. Proxy variables from your shell (`HTTPS_PROXY`, `NO_PROXY`…) are ignored; the setting in the app wins. **Test Connection** opens a TLS connection to `management.azure.com` and `login.microsoftonline.com` with the values on screen and shows which proxy was used.

## ⌨️ Shortcuts

| Keys | Action |
|---|---|
| <kbd>⌘K</kbd> | Jump to a resource, service or resource group |
| <kbd>⌘F</kbd> | Filter the resource list |
| <kbd>↑</kbd> <kbd>↓</kbd> | Move through resources or files |
| <kbd>⌘1</kbd> / <kbd>⌘2</kbd> | Overview / All resources |
| <kbd>⌘U</kbd> | Upload to the open container |
| <kbd>⇧⌘N</kbd> | New folder in the open container |
| <kbd>⌘R</kbd> | Refresh |
| <kbd>⇧⌘O</kbd> | Open the selected resource in the Azure Portal |
| <kbd>⌘,</kbd> | Profiles & sign-in |
| <kbd>⇧⌘M</kbd> | AI access (MCP) |
| <kbd>⌘?</kbd> | Guide |
| <kbd>⌘B</kbd> | Toggle the sidebar |
| <kbd>⌘↩</kbd> | Run a KQL query |

## 📦 Install from source

```bash
git clone https://github.com/pucksaeroi-beep/halcyon.git
cd halcyon
npm install
npm run dev          # live-reload development
npm run demo         # try it with fake data, no Azure account needed
npm test             # unit tests (no network)
npm run install-app  # build and copy Halcyon.app to /Applications
```

## 💾 Where data lives

| What | Where |
|---|---|
| Sign-ins and tokens | Each profile's Azure CLI folder, e.g. `~/.azure` or `~/.azure-personal`. Halcyon doesn't copy them. |
| Settings (profiles and their proxy, theme, recent items, window size, MCP token and per-profile AI access) | `~/Library/Application Support/Halcyon/halcyon.json` |
| Blob cache (what AI clients and the File API read; delete any time with **Clear**) | `~/Library/Application Support/Halcyon/blob-cache/` |
| Your files and secrets | Stay in Azure. Downloads go where you choose. |

Halcyon talks only to Azure (`management.azure.com`, your storage, vault and log endpoints) and to `api.ipify.org` when you click **Allow My IP**, through the proxy you chose. Nothing else is sent anywhere.

## 🧱 Project structure

```
electron/
  main.cjs      window, menu, IPC (every handler returns {ok, value|error})
  preload.cjs   allowlisted bridge → window.halcyon.<ns>.<fn>()
  az.cjs        Azure CLI bridge: profiles (AZURE_CONFIG_DIR), az login, cached tokens
  arm.cjs       Resource Manager client + per-service actions (Key Vault, PostgreSQL, Foundry, Redis, Service Bus, ACR, KQL, cost)
  blob.cjs      Blob Storage explorer (@azure/storage-blob): list, upload, download, delete, SAS, preview
  cloud.cjs     the surface the window uses; mock.cjs offers the same one with fake data
  mcp.cjs       MCP server (Streamable HTTP), the read-only file API (/api/…) and their permission checks
  blobcache.cjs local copy of blob lists + files for AI clients and the file API (refresh on request)
  proxy.cjs     proxy URLs, no-proxy rules, HTTP CONNECT / SOCKS5 dialing, local bridge (no dependencies)
  network.cjs   per-profile route: one bridge feeds the Azure CLI, fetch and the Blob SDK
  store.cjs     settings file
src/
  main.js       state, actions, layout
  views/        sidebar, list, overview, detail, blobs, panels (service tabs), guide
  dialogs/      profiles, network (proxy), ⌘K palette, AI access (MCP)
  ui/           DOM helpers, overlays, tables, JSON tree, charts, icons
  lib/catalog.js  friendly names, categories, highlights and tabs per resource type
test/           node --test (ARM helpers, cost parsing, uploads, store, MCP permissions + HTTP round trips, file API, blob cache + background jobs + auth fallback, proxies through local HTTP/SOCKS5 test proxies, mock round-trip)
```

Screenshots are taken from the built-in demo data (`HALCYON_MOCK=1`); every name, key and number in them is made up.

## 📄 License

[MIT](LICENSE)

---

## 🇹🇭 ภาษาไทย

**Halcyon** คือแอป Mac สำหรับใช้งาน Azure แทน Azure Portal ที่ช้าและต้องกดหลายขั้นตอน เปิดแอปแล้วเห็นทุก resource ใน subscription แยกตามประเภทบริการ ค้นหาได้ทันที และกด **⌘K** เพื่อกระโดดไปที่ resource ไหนก็ได้

**ทำอะไรได้บ้าง**
- **Blob Storage ใช้เหมือน Finder:** สร้างโฟลเดอร์ได้ (⇧⌘N) ลากไฟล์หรือโฟลเดอร์มาวางเพื่ออัปโหลดได้ (วางบนโฟลเดอร์เพื่ออัปโหลดเข้าโฟลเดอร์นั้น) ดูตัวอย่างรูปหรือไฟล์ข้อความได้ ดาวน์โหลดทีละหลายไฟล์หรือ **ทั้งโฟลเดอร์** ได้ และสร้าง **ลิงก์แชร์แบบอ่านอย่างเดียว** ที่หมดอายุเองใน 1 ชม. / 1 วัน / 7 วัน
- **Key Vault:** ดูรายชื่อ secret แต่ค่าจริงจะดึงมาเฉพาะตอนกด 👁 หรือกดคัดลอก เพิ่ม secret ใหม่ได้ และดูวันหมดอายุของ key/cert ได้
- **AI Foundry:** ดู model deployment และ project คัดลอก endpoint และ key ได้ในคลิกเดียว
- **PostgreSQL:** กด **Stop/Start** ได้ (ช่วยประหยัดค่า compute) มีคำสั่ง `psql` พร้อมใช้ และกดอนุญาต IP ของเครื่องนี้ได้ในคลิกเดียว
- **Redis, Service Bus, Communication Services, Container Registry:** ดู host, key, คิว และ tag ได้ทันที
- **Log Analytics / App Insights:** รัน KQL ด้วย ⌘↩
- **Network:** ดู subnet, กฎ NSG, route table และ private endpoint เป็นตาราง
- **หน้า Overview:** ดูค่าใช้จ่ายเดือนนี้รายวัน แยกตามบริการ และเทียบกับ budget
- **Proxy / No proxy แยกตาม profile:** เปิด Profiles & sign-in (⌘,) แล้วกดปุ่มลูกโลก เลือกได้ว่าจะใช้ proxy ตาม macOS (ค่าเริ่มต้น รองรับไฟล์ PAC), ต่อตรงไม่ผ่าน proxy หรือกำหนด proxy เอง (http, https, socks5 พร้อม user/password) และใส่รายการ host ที่ไม่ต้องผ่าน proxy ได้ เช่น `localhost, *.corp.example, 10.0.0.0/8` กด **Test Connection** เพื่อลองก่อนบันทึก ทั้ง Azure CLI, REST API และ Blob ใช้เส้นทางเดียวกันเสมอ
- **คู่มือในแอป (⌘?):** อธิบายทุกฟีเจอร์เป็นภาษาไทยและอังกฤษ พร้อมปุ่ม "ดูเลย" ที่พาไปหน้าจอจริง

**AI access (MCP):** เปิดหน้าต่าง AI Access (⇧⌘M) แล้วเปิดสวิตช์ เลือกสิทธิ์ให้แต่ละ profile ได้ 3 แบบ คือ ปิด, อ่านอย่างเดียว หรืออ่านและแก้ไข ถ้าจะให้ AI เห็น key, connection string, ค่า secret หรือสร้างลิงก์แชร์ได้ ต้องติ๊ก **Share secrets** (ค่าเริ่มต้นปิดไว้) ถ้าเปิด **Ask me before every change** แอปจะถามก่อนทุกครั้งที่ AI จะแก้ไขอะไรใน Azure จากนั้นกด **Copy** แล้ววางคำสั่งใน Terminal เพื่อเชื่อมกับ Claude Code AI จะเรียก Azure REST API ได้ทุกตัว รัน KQL ได้ และใช้ Blob ได้ครบ ทั้งดูรายการ อ่าน ดาวน์โหลด อัปโหลด เขียนไฟล์ สร้างโฟลเดอร์ และลบ

**File API สำหรับโปรแกรม:** โปรแกรมบนเครื่องเดียวกัน เช่น Java batch ที่กำลังทดสอบ อ่านไฟล์ใน Blob ผ่าน Halcyon ด้วย HTTP ธรรมดาได้ (`/api/list`, `/api/file`) ใช้ `az login` ของ profile ไม่ต้องใช้ access key และอ่านได้อย่างเดียว คู่มือและตัวอย่าง Spring Batch อยู่ที่ [docs/file-api.md](docs/file-api.md)

**Blob cache:** AI และ File API อ่านรายชื่อไฟล์และตัวไฟล์จากสำเนาในเครื่อง จึงตอบเร็วและไม่ timeout เวลา Azure ช้า container จะถูก list ครั้งแรกที่ใช้ และไฟล์ถูกโหลดตอนอ่านครั้งแรก ไฟล์ใหม่ที่คนอื่นเพิ่มใน Azure จะเห็นหลังสั่ง `halcyon_refresh` (หรือ `POST /api/refresh/...`) ใส่ `fresh=true` (API ใส่ `?fresh=1`) เพื่อดึงสดครั้งเดียว หรือปิดสวิตช์ Blob cache ใน AI Access เพื่อดึงสดตลอด คำสั่งที่นานเกิน 25 วินาทีจะตอบ `still_running` แล้วทำต่อเบื้องหลัง ส่วนหน้าต่าง Halcyon แสดงข้อมูลสดเสมอ

**ปลอดภัยกับหลายบัญชี:** แต่ละโปรไฟล์ใช้โฟลเดอร์ Azure CLI ของตัวเอง (`AZURE_CONFIG_DIR`) บัญชีที่ทำงานกับบัญชีส่วนตัวจึงไม่ปนกัน การล็อกอินทำผ่านเบราว์เซอร์ด้วย `az login` แอปไม่เห็นรหัสผ่าน ขอแค่โทเค็นอายุสั้นจาก CLI

**ติดตั้ง:** ดาวน์โหลดไฟล์ DMG ด้านบน แล้วลาก Halcyon ไปไว้ใน Applications เปิดครั้งแรกถ้า macOS ไม่ยอมเปิด ให้ไปที่ System Settings → Privacy & Security แล้วกด **Open Anyway** แอปต้องใช้ Azure CLI ด้วย ถ้ายังไม่มีให้ติดตั้งด้วย `brew install azure-cli`

ภาพหน้าจอทั้งหมดในหน้านี้ใช้ข้อมูลตัวอย่าง (`npm run demo`) ไม่มีข้อมูลจริง
