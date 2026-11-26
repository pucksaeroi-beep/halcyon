<div align="center">

<img src="docs/logo.png" width="128" height="128" alt="Halcyon icon" />

# Halcyon

**A calm, fast Azure explorer for macOS.**
Browse Blob Storage like Finder, reveal Key Vault secrets, copy AI Foundry keys, stop PostgreSQL to save money, run KQL, and see what you're spending: all without the Azure Portal.

[![macOS](https://img.shields.io/badge/macOS-Apple%20Silicon-black?logo=apple)](#-download)
[![Electron](https://img.shields.io/badge/Electron-39-47848F?logo=electron&logoColor=white)](https://www.electronjs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

<a href="https://github.com/pucksaeroi-beep/halcyon/releases/latest/download/Halcyon-mac-arm64.dmg"><img src="https://img.shields.io/badge/Download_for_macOS-1a7fe0?style=for-the-badge&logo=apple&logoColor=white" height="44" alt="Download for macOS" /></a>

[Download](#-download) · [Features](#-features) · [Shortcuts](#%EF%B8%8F-shortcuts) · [Install from source](#-install-from-source) · [Where data lives](#-where-data-lives) · [ภาษาไทย](#-ภาษาไทย)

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
<tr><td><img src="docs/screenshots/profiles.png" alt="Profiles" /></td>
<td><h3>Profiles &amp; cost</h3>
Add as many sign-ins as you like (work, personal, a customer's tenant). The Overview shows month-to-date cost per day, cost by service and your budget, so a surprise bill doesn't stay a surprise.</td></tr>
</table>

Also supported with highlights and JSON: Container Registry (repositories, tags, <code>docker pull</code> commands), Email Communication, Cosmos DB, SQL, App Service, Container Apps, Static Web Apps, public IPs, private DNS zones, Portal dashboards and any other resource type.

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
| Settings (profiles, theme, recent items, window size) | `~/Library/Application Support/Halcyon/halcyon.json` |
| Your files and secrets | Stay in Azure. Downloads go where you choose. |

Halcyon talks only to Azure (`management.azure.com`, your storage, vault and log endpoints) and to `api.ipify.org` when you click **Allow My IP**. Nothing else is sent anywhere.

## 🧱 Project structure

```
electron/
  main.cjs      window, menu, IPC (every handler returns {ok, value|error})
  preload.cjs   allowlisted bridge → window.halcyon.<ns>.<fn>()
  az.cjs        Azure CLI bridge: profiles (AZURE_CONFIG_DIR), az login, cached tokens
  arm.cjs       Resource Manager client + per-service actions (Key Vault, PostgreSQL, Foundry, Redis, Service Bus, ACR, KQL, cost)
  blob.cjs      Blob Storage explorer (@azure/storage-blob): list, upload, download, delete, SAS, preview
  cloud.cjs     the surface the window uses; mock.cjs offers the same one with fake data
  store.cjs     settings file
src/
  main.js       state, actions, layout
  views/        sidebar, list, overview, detail, blobs, panels (service tabs)
  dialogs/      profiles, ⌘K palette
  ui/           DOM helpers, overlays, tables, JSON tree, charts, icons
  lib/catalog.js  friendly names, categories, highlights and tabs per resource type
test/           node --test (ARM helpers, cost parsing, uploads, store, mock round-trip)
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

**ปลอดภัยกับหลายบัญชี:** แต่ละโปรไฟล์ใช้โฟลเดอร์ Azure CLI ของตัวเอง (`AZURE_CONFIG_DIR`) บัญชีที่ทำงานกับบัญชีส่วนตัวจึงไม่ปนกัน การล็อกอินทำผ่านเบราว์เซอร์ด้วย `az login` แอปไม่เห็นรหัสผ่าน ขอแค่โทเค็นอายุสั้นจาก CLI

**ติดตั้ง:** ดาวน์โหลดไฟล์ DMG ด้านบน แล้วลาก Halcyon ไปไว้ใน Applications เปิดครั้งแรกถ้า macOS ไม่ยอมเปิด ให้ไปที่ System Settings → Privacy & Security แล้วกด **Open Anyway** แอปต้องใช้ Azure CLI ด้วย ถ้ายังไม่มีให้ติดตั้งด้วย `brew install azure-cli`

ภาพหน้าจอทั้งหมดในหน้านี้ใช้ข้อมูลตัวอย่าง (`npm run demo`) ไม่มีข้อมูลจริง
