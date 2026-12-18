// The in-app guide: every feature, in Thai and English, with buttons that jump to the real screen.
import { h, icon, clear } from '../ui/h.js';

const api = window.halcyon;
let lang = 'th';
try { lang = localStorage.getItem('halcyon.guideLang') || 'th'; } catch { /* storage off */ }
let pendingSection = null;

const t = (x) => (typeof x === 'string' ? x : x?.[lang] ?? x?.en ?? '');
const K = (...keys) => keys.map((k) => h('kbd', {}, k));

/** Sections. `go` is a sidebar nav key (or a menu command) shown as a "Show me" button. */
const SECTIONS = [
  {
    id: 'start', icon: 'sparkles', tint: '#2f7cf6',
    title: { th: 'เริ่มต้นใช้งาน', en: 'Getting started' },
    intro: { th: 'Halcyon ใช้การ sign-in ของ Azure CLI จึงไม่เห็นรหัสผ่านของคุณ และไม่ส่งข้อมูลไปที่ไหนนอกจาก Azure', en: 'Halcyon signs in through the Azure CLI, so it never sees your password and talks to nothing but Azure.' },
    items: [
      { h: { th: 'ติดตั้ง Azure CLI', en: 'Install the Azure CLI' }, p: { th: 'ถ้ายังไม่มี ให้รัน brew install azure-cli แล้วเปิด Halcyon ใหม่', en: 'If it is missing, run brew install azure-cli and reopen Halcyon.' }, code: 'brew install azure-cli' },
      { h: { th: 'Profile = บัญชี Azure หนึ่งบัญชี', en: 'A profile is one Azure sign-in' }, p: { th: 'แต่ละ profile มีโฟลเดอร์ Azure CLI ของตัวเอง (AZURE_CONFIG_DIR) บัญชีงานกับบัญชีส่วนตัวจึงไม่ปนกัน เพิ่มหรือลบ profile ได้ที่ Profiles & Sign-in', en: 'Each profile has its own Azure CLI folder (AZURE_CONFIG_DIR), so work and personal accounts never mix. Add or remove profiles in Profiles & Sign-in.' }, keys: ['⌘', ','], cmd: 'profiles' },
      { h: { th: 'Sign in', en: 'Sign in' }, p: { th: 'กด Sign in with Browser เบราว์เซอร์จะเปิดหน้า login ของ Microsoft เสร็จแล้วกลับมาที่แอปได้เลย', en: 'Press Sign in with Browser. Your browser opens the Microsoft sign-in page; come back to the app when it is done.' } },
      { h: { th: 'สลับ profile และ subscription', en: 'Switch profile and subscription' }, p: { th: 'คลิกชื่อ profile ที่มุมซ้ายบนเพื่อสลับบัญชี และคลิกแถบ subscription ใต้ชื่อเพื่อเลือก subscription แอปจำค่าที่เลือกไว้ให้', en: 'Click the profile name at the top left to switch accounts, and the subscription bar under it to pick a subscription. Halcyon remembers your choice.' } },
    ],
  },
  {
    id: 'overview', icon: 'home', tint: '#2f7cf6', go: 'overview',
    title: { th: 'หน้า Overview', en: 'Overview' },
    items: [
      { h: { th: 'ค่าใช้จ่ายเดือนนี้', en: 'Cost this month' }, p: { th: 'ยอดรวมและกราฟรายวัน ข้อมูลจาก Azure อาจช้าได้ถึง 24 ชม. บัญชี Free Trial ใช้ Cost API ไม่ได้ แอปจึงแสดงยอดจาก budget แทน', en: 'Total and a daily chart; Azure data can lag up to 24 hours. Free Trial accounts cannot use the Cost API, so Halcyon shows the budget’s spend instead.' } },
      { h: { th: 'Budget', en: 'Budget' }, p: { th: 'แถบแสดงว่าใช้ไปกี่ % ของ budget ถ้ายังไม่มี ให้สร้างใน Azure Portal → Cost Management → Budgets เพื่อรับอีเมลเตือน', en: 'A meter of how much of your budget is used. Create one in Azure Portal → Cost Management → Budgets to get warning emails.' } },
      { h: { th: 'Services, Recently opened, Resource groups', en: 'Services, recently opened, resource groups' }, p: { th: 'คลิกการ์ดเพื่อไปที่กลุ่มบริการนั้น หรือเปิด resource ที่เพิ่งดูล่าสุด', en: 'Click a tile to jump to that service, or reopen something you looked at recently.' } },
    ],
  },
  {
    id: 'find', icon: 'search', tint: '#64748b',
    title: { th: 'ค้นหาและดู resource', en: 'Finding and opening resources' },
    items: [
      { h: { th: 'Sidebar', en: 'Sidebar' }, p: { th: 'All resources, กลุ่มบริการ (AI, Storage, Databases…) และ resource group ตัวเลขด้านขวาคือจำนวน resource', en: 'All resources, service groups (AI, Storage, Databases…) and resource groups, with counts.' }, keys: ['⌘', 'B'] },
      { h: { th: 'ค้นหาทุกอย่าง', en: 'Find anything' }, p: { th: 'พิมพ์ชื่อ resource, type หรือ resource group แล้วกด Enter', en: 'Type part of a name, type or resource group and press Enter.' }, keys: ['⌘', 'K'], cmd: 'find' },
      { h: { th: 'กรองรายการ', en: 'Filter the list' }, p: { th: 'กรองตามชื่อ, type, region, SKU หรือ tag', en: 'Filter by name, type, region, SKU or tag.' }, keys: ['⌘', 'F'] },
      { h: { th: 'หน้ารายละเอียด', en: 'Detail panel' }, p: { th: 'แท็บ Overview แสดงข้อมูลสำคัญ, properties, tags และ resource ID ส่วนแท็บ JSON แสดงข้อมูลเต็มจาก Azure และมีแท็บเฉพาะของแต่ละบริการ (ดูหัวข้อถัดไป) ปุ่ม Portal เปิดหน้าเดียวกันใน Azure Portal', en: 'The Overview tab shows essentials, properties, tags and the resource ID; JSON shows the full resource; each service adds its own tabs (below). Portal opens the same page in the Azure Portal.' }, keys: ['⇧', '⌘', 'O'] },
    ],
  },
  {
    id: 'blob', icon: 'bucket', tint: '#0ea5e9', go: 'cat:storage',
    title: { th: 'Blob Storage', en: 'Blob Storage' },
    intro: { th: 'เปิด storage account แล้วไปที่แท็บ Containers', en: 'Open a storage account and go to the Containers tab.' },
    items: [
      { h: { th: 'Container', en: 'Containers' }, p: { th: 'รายการ container ทางซ้าย กด + เพื่อสร้าง (ตัวพิมพ์เล็ก ตัวเลข และ - เท่านั้น) คลิกขวาเพื่อลบ', en: 'Containers are listed on the left. Press + to create one (lowercase letters, digits and dashes). Right-click to delete.' } },
      { h: { th: 'เปิดโฟลเดอร์', en: 'Browse folders' }, p: { th: 'ดับเบิลคลิกโฟลเดอร์เพื่อเข้าไป กด ⌫ หรือใช้ breadcrumb ด้านบนเพื่อย้อนกลับ Blob ไม่มีโฟลเดอร์จริง ชื่อที่มี / จะแสดงเป็นโฟลเดอร์', en: 'Double-click a folder to open it; press ⌫ or use the breadcrumb to go back. Blob Storage has no real folders: names with / show as folders.' } },
      { h: { th: 'อัปโหลด', en: 'Upload' }, p: { th: 'กด Upload หรือ ⌘U แล้วเลือกไฟล์หรือโฟลเดอร์ หรือลากไฟล์จาก Finder มาวางในรายการ ถ้าวางบนแถวโฟลเดอร์ ไฟล์จะเข้าโฟลเดอร์นั้น', en: 'Press Upload (⌘U) and pick files or folders, or drag them from Finder into the list. Drop onto a folder row to upload into that folder.' }, keys: ['⌘', 'U'] },
      { h: { th: 'สร้างโฟลเดอร์', en: 'New folder' }, p: { th: 'กด New Folder แอปจะเขียนไฟล์ .keep ที่ซ่อนไว้ในโฟลเดอร์ เพื่อไม่ให้โฟลเดอร์ว่างหายไป', en: 'Press New Folder. Halcyon writes a hidden .keep file so the empty folder stays.' }, keys: ['⇧', '⌘', 'N'] },
      { h: { th: 'ดาวน์โหลด', en: 'Download' }, p: { th: 'เลือกไฟล์แล้วกด Download ถ้าไม่ได้เลือกอะไร ปุ่มจะเป็น Download Folder ซึ่งดาวน์โหลดทั้งโฟลเดอร์ที่เปิดอยู่ (หรือทั้ง container) พร้อมโฟลเดอร์ย่อย คลิกขวาที่โฟลเดอร์ → Download Folder ก็ได้', en: 'Select files and press Download. With nothing selected the button becomes Download Folder: the open folder (or whole container) with its subfolders. Or right-click a folder → Download Folder.' } },
      { h: { th: 'Preview', en: 'Preview' }, p: { th: 'คลิกไฟล์เพื่อดูรูปหรือข้อความ (สูงสุด 512 KB) พร้อมขนาด ประเภท tier และ MD5', en: 'Click a file to preview images and text (up to 512 KB), with size, type, tier and MD5.' } },
      { h: { th: 'Share Link', en: 'Share link' }, p: { th: 'สร้างลิงก์แบบอ่านอย่างเดียว (SAS) เลือกอายุได้ 1 ชม., 1 วัน หรือ 7 วัน ใครมีลิงก์ก็เปิดได้ จึงควรตั้งอายุให้สั้น', en: 'A read-only SAS link that expires after 1 hour, 1 day or 7 days. Anyone with it can open the file, so keep it short.' } },
      { h: { th: 'ลบ', en: 'Delete' }, p: { th: 'เลือกแล้วกด Delete (หรือ ⌘⌫) ถ้าเลือกโฟลเดอร์ ทุกอย่างในโฟลเดอร์จะถูกลบ', en: 'Select and press Delete (⌘⌫). Deleting a folder deletes everything in it.' } },
      { h: { th: 'Access keys', en: 'Access keys' }, p: { th: 'แท็บ Access keys แสดง key ของ account ซึ่งมีสิทธิ์เต็ม ค่าจะถูกซ่อนไว้จนกว่าจะกดดู', en: 'The Access keys tab shows the account keys (full access), hidden until you reveal them.' } },
    ],
  },
  {
    id: 'keyvault', icon: 'key', tint: '#d97706', go: 'cat:security',
    title: { th: 'Key Vault', en: 'Key Vault' },
    items: [
      { h: { th: 'Secrets', en: 'Secrets' }, p: { th: 'รายชื่อ secret พร้อมวันที่และวันหมดอายุ ค่าจริงจะดึงมาเมื่อกดดูหรือกด copy เท่านั้น กด New Secret เพื่อเพิ่มหรือสร้างเวอร์ชันใหม่ (เวอร์ชันเก่ายังอยู่)', en: 'Secret names with dates and expiry. Values are fetched only when you reveal or copy them. New Secret adds one or a new version (old versions stay).' } },
      { h: { th: 'Keys & certificates', en: 'Keys & certificates' }, p: { th: 'รายการ key และ certificate พร้อมวันหมดอายุ', en: 'Keys and certificates with their expiry.' } },
      { h: { th: 'ถ้าขึ้นว่าไม่มีสิทธิ์', en: 'If access is denied' }, p: { th: 'บัญชีต้องมี role Key Vault Secrets User (RBAC) หรือ access policy ใน vault นั้น', en: 'Your account needs the Key Vault Secrets User role (RBAC) or an access policy on that vault.' } },
    ],
  },
  {
    id: 'postgres', icon: 'database', tint: '#2563eb', go: 'cat:data',
    title: { th: 'PostgreSQL Flexible Server', en: 'PostgreSQL flexible server' },
    items: [
      { h: { th: 'Connect', en: 'Connect' }, p: { th: 'host, ผู้ใช้ admin และคำสั่ง psql พร้อมปุ่ม copy', en: 'Host, admin user and a ready psql command to copy.' } },
      { h: { th: 'Databases และ Firewall', en: 'Databases and firewall' }, p: { th: 'ดูรายการ database และ firewall rule กด Add My IP เพื่อให้ Mac เครื่องนี้ต่อเข้า server ได้', en: 'See databases and firewall rules. Add My IP lets this Mac reach the server.' } },
      { h: { th: 'Start / Stop เพื่อประหยัด', en: 'Start / stop to save money' }, p: { th: 'ปุ่ม Stop ที่หัวหน้าหยุดค่า compute (ค่า storage ยังคิดอยู่) Azure จะเปิด server ให้เองหลัง 7 วัน', en: 'The Stop button in the header pauses compute billing (storage is still billed). Azure starts it again after 7 days.' } },
    ],
  },
  {
    id: 'ai', icon: 'sparkles', tint: '#8b5cf6', go: 'cat:ai',
    title: { th: 'AI Foundry / Azure OpenAI', en: 'AI Foundry / Azure OpenAI' },
    items: [
      { h: { th: 'Model deployments', en: 'Model deployments' }, p: { th: 'ชื่อ deployment, โมเดล, เวอร์ชัน, SKU และ capacity คลิกชื่อเพื่อ copy ใช้ชื่อ deployment เป็น "model" ตอนเรียก API', en: 'Deployment, model, version, SKU and capacity. Click a name to copy it; use it as the "model" in API calls.' } },
      { h: { th: 'Projects', en: 'Projects' }, p: { th: 'Foundry project และ endpoint ของแต่ละ project', en: 'Foundry projects and their endpoints.' } },
      { h: { th: 'Keys & endpoint', en: 'Keys & endpoint' }, p: { th: 'endpoint และ key 1/2 ส่ง key ใน header "api-key"', en: 'Endpoint and keys 1/2. Send the key in the "api-key" header.' } },
    ],
  },
  {
    id: 'redis', icon: 'zap', tint: '#e5484d', go: 'cat:data',
    title: { th: 'Redis', en: 'Redis' },
    items: [{ h: { th: 'Databases & keys', en: 'Databases & keys' }, p: { th: 'host, port, clustering, eviction policy และ access key พร้อม connection string แบบ rediss://', en: 'Host, port, clustering, eviction policy and access keys, with a rediss:// connection string.' } }],
  },
  {
    id: 'messaging', icon: 'message', tint: '#10b981', go: 'cat:integration',
    title: { th: 'Service Bus และ Communication Services', en: 'Service Bus and Communication Services' },
    items: [
      { h: { th: 'Queues & topics', en: 'Queues & topics' }, p: { th: 'จำนวนข้อความ active และ dead-letter, ขนาด และสถานะของแต่ละ queue / topic', en: 'Active and dead-letter counts, size and status for each queue and topic.' } },
      { h: { th: 'Connection string', en: 'Connection string' }, p: { th: 'RootManageSharedAccessKey ซึ่งมีสิทธิ์เต็ม สำหรับแอปจริงควรสร้าง policy ที่สิทธิ์แคบกว่า', en: 'RootManageSharedAccessKey (full control). Create narrower policies for apps.' } },
      { h: { th: 'Communication Services / Email', en: 'Communication Services / Email' }, p: { th: 'key และ connection string สำหรับส่งอีเมลหรือ SMS', en: 'Keys and connection strings for sending email or SMS.' } },
    ],
  },
  {
    id: 'acr', icon: 'container', tint: '#6366f1', go: 'cat:compute',
    title: { th: 'Container Registry', en: 'Container Registry' },
    items: [{ h: { th: 'Repositories และ tags', en: 'Repositories and tags' }, p: { th: 'คลิก repository เพื่อดู tag เรียงจากใหม่ไปเก่า พร้อม digest', en: 'Click a repository to see its tags, newest first, with digests.' } }],
  },
  {
    id: 'monitor', icon: 'activity', tint: '#ec4899', go: 'cat:monitor',
    title: { th: 'Monitoring', en: 'Monitoring' },
    items: [
      { h: { th: 'Logs (KQL)', en: 'Logs (KQL)' }, p: { th: 'Log Analytics workspace และ Application Insights มีแท็บ Logs สำหรับรัน KQL เลือกช่วงเวลาได้ ผลแสดงเป็นตาราง', en: 'Log Analytics workspaces and Application Insights have a Logs tab: run KQL over a time range and see a table.' }, code: 'AzureActivity | take 20' },
      { h: { th: 'Alerts, action groups, dashboards', en: 'Alerts, action groups, dashboards' }, p: { th: 'ดู rule, เงื่อนไข และผู้รับแจ้งเตือนได้จากแท็บ Overview และ JSON', en: 'See rules, conditions and receivers in the Overview and JSON tabs.' } },
    ],
  },
  {
    id: 'network', icon: 'network', tint: '#14b8a6', go: 'cat:network',
    title: { th: 'Networking และ Identity', en: 'Networking and identity' },
    items: [
      { h: { th: 'ตาราง', en: 'Tables' }, p: { th: 'VNet แสดง subnet, NSG แสดง security rule เรียงตาม priority, Route table แสดง route, Private endpoint แสดง resource ปลายทางและ IP', en: 'VNets list subnets, NSGs list security rules by priority, route tables list routes, private endpoints show their target and IPs.' } },
      { h: { th: 'Managed identity', en: 'Managed identity' }, p: { th: 'client ID, principal ID และ tenant ID พร้อมปุ่ม copy สำหรับใช้ตั้งค่า RBAC', en: 'Client, principal and tenant IDs with copy buttons, for RBAC assignments.' } },
    ],
  },
  {
    id: 'proxy', icon: 'globe', tint: '#0ea5e9', cmd: 'profiles',
    title: { th: 'Proxy / No proxy', en: 'Proxy / no proxy' },
    intro: { th: 'แต่ละ profile เลือกได้ว่าจะต่อ Azure แบบไหน เช่น บัญชีงานผ่าน proxy ของบริษัท บัญชีส่วนตัวต่อตรง ทั้ง Azure CLI, REST API และ Blob ใช้เส้นทางเดียวกันเสมอ', en: 'Each profile chooses how it reaches Azure, e.g. the work account through the company proxy and the personal one direct. The Azure CLI, the REST API and Blob Storage always share the same route.' },
    items: [
      { h: { th: 'ตั้งค่า', en: 'Set it' }, p: { th: 'เปิด Profiles & Sign-in (⌘,) แล้วกดปุ่มรูปลูกโลกของ profile นั้น', en: 'Open Profiles & Sign-in (⌘,) and press the globe button of the profile.' }, keys: ['⌘', ','], cmd: 'profiles' },
      { h: { th: 'macOS settings (ค่าเริ่มต้น)', en: 'macOS settings (default)' }, p: { th: 'ใช้ proxy ตาม System Settings → Network → Proxies รวมถึงไฟล์ PAC และรายการยกเว้นในนั้น ถ้าเครื่องไม่ได้ตั้ง proxy ก็ต่อตรง', en: 'Uses System Settings → Network → Proxies, including PAC files and the bypass list there. With no proxy set on the Mac it connects directly.' } },
      { h: { th: 'No proxy', en: 'No proxy' }, p: { th: 'ต่อ Azure ตรงเสมอ แม้เครื่องจะตั้ง proxy ไว้ เหมาะกับบัญชีส่วนตัวตอนต่อ VPN บริษัท', en: 'Always connects directly, even when the Mac has a proxy set — handy for a personal account while on the company VPN.' } },
      { h: { th: 'Custom proxy', en: 'Custom proxy' }, p: { th: 'ใส่ที่อยู่ proxy รองรับ http://, https:// และ socks5:// ถ้า proxy ต้อง login ให้ใส่ user และ password (เก็บในไฟล์ตั้งค่าในเครื่อง)', en: 'Type the proxy address: http://, https:// and socks5:// work. If the proxy asks for a sign-in, fill in the user name and password (kept in the local settings file).' }, code: 'http://proxy.example.com:8080' },
      { h: { th: 'No proxy for', en: 'No proxy for' }, p: { th: 'host ที่ไม่ต้องผ่าน proxy คั่นด้วย comma ใส่ได้ทั้งชื่อเต็ม, *.domain หรือ .domain (รวม subdomain), IP, ช่วง IP แบบ 10.0.0.0/8 และ host:port', en: 'Hosts that skip the proxy, comma separated: exact names, *.domain or .domain (with subdomains), IPs, ranges like 10.0.0.0/8, and host:port.' }, code: 'localhost, 127.0.0.1, *.local, .corp.example, 10.0.0.0/8' },
      { h: { th: 'Test Connection', en: 'Test Connection' }, p: { th: 'ลองต่อ management.azure.com และ login.microsoftonline.com ด้วยค่าที่กรอก (ยังไม่ต้องกด Save) แล้วบอกว่าผ่าน proxy ตัวไหนและใช้เวลากี่ ms', en: 'Tries management.azure.com and login.microsoftonline.com with the values on screen (before saving) and shows which proxy was used and how long it took.' } },
    ],
  },
  {
    id: 'mcp', icon: 'brain', tint: '#a855f7', cmd: 'mcp',
    title: { th: 'AI access (MCP)', en: 'AI access (MCP)' },
    intro: { th: 'ให้ Claude Code หรือ AI ตัวอื่นใช้ Azure และ Blob ผ่าน Halcyon ได้ โดยเห็นเฉพาะ profile ที่คุณแชร์ และทำได้เฉพาะสิ่งที่คุณอนุญาต', en: 'Let Claude Code and other AI clients use Azure and Blob Storage through Halcyon — only the profiles you share, only what you allow.' },
    items: [
      { h: { th: '1. เปิด server', en: '1. Turn it on' }, p: { th: 'เปิด AI Access (⇧⌘M) แล้วเปิดสวิตช์ server จะรันที่ 127.0.0.1 เท่านั้น และต้องใช้ token', en: 'Open AI Access (⇧⌘M) and flip the switch. The server listens on 127.0.0.1 only and needs a token.' }, keys: ['⇧', '⌘', 'M'] },
      { h: { th: '2. เลือกสิทธิ์ของแต่ละ profile', en: '2. Choose what each profile allows' }, p: { th: 'Off = ซ่อน, Read only = อ่านอย่างเดียว (GET, KQL, list และดาวน์โหลด blob), Read & write = แก้ไขได้ (PUT/PATCH/DELETE, start/stop, อัปโหลดและลบ blob) ติ๊ก Share secrets ถ้าจะให้ AI เห็น key, connection string, ค่า secret หรือสร้าง SAS link ได้ ค่าเริ่มต้นคือปิด', en: 'Off = hidden; Read only = GET calls, KQL, listing and downloading blobs; Read & write = also PUT/PATCH/DELETE, start/stop, upload and delete blobs. Tick Share secrets to allow keys, connection strings, secret values and SAS links (off by default).' } },
      { h: { th: '3. ถามก่อนแก้ไข', en: '3. Ask before changes' }, p: { th: 'ถ้าเปิด Ask me before every change ทุกครั้งที่ AI จะเปลี่ยนอะไรใน Azure แอปจะแสดงหน้าต่างให้กด Allow หรือ Deny', en: 'With Ask me before every change on, Halcyon shows a dialog with the call and waits for Allow or Deny.' } },
      { h: { th: '4. เชื่อม Claude Code', en: '4. Connect Claude Code' }, p: { th: 'กด Copy ในหน้าต่าง AI Access แล้ววางคำสั่งใน Terminal', en: 'Press Copy in the AI Access window and paste the command in a terminal.' }, code: 'claude mcp add --transport http halcyon http://127.0.0.1:7433/mcp --header "Authorization: Bearer <token>"' },
      { h: { th: 'เครื่องมือที่ AI ใช้ได้', en: 'Tools the AI gets' }, p: { th: 'list_profiles, list_subscriptions, list_resources, get_resource, azure_api (เรียก Azure REST API ได้ทุกตัว แอปเติม api-version ให้), service_action (คำสั่งสำเร็จรูปของแต่ละบริการ), run_kql, blob_list_containers, blob_list, blob_read, blob_download, halcyon_refresh, halcyon_cache_status และถ้าให้เขียนได้: blob_write, blob_upload, blob_mkdir, blob_delete, blob_create_container, blob_delete_container ส่วน blob_share_link ต้องเปิด secrets', en: 'list_profiles, list_subscriptions, list_resources, get_resource, azure_api (any Azure REST call; Halcyon fills in api-version), service_action (ready-made service actions), run_kql, blob_list_containers, blob_list, blob_read, blob_download, halcyon_refresh, halcyon_cache_status, and with write access blob_write, blob_upload, blob_mkdir, blob_delete, blob_create_container, blob_delete_container. blob_share_link needs secrets.' } },
      { h: { th: 'ตัวอย่างคำสั่งให้ AI', en: 'Things to ask' }, p: { th: '"สรุป resource ทั้งหมดใน rg-halcyon-lab และบอกว่าตัวไหนเสียเงินมากสุด" · "หา error 500 ใน App Insights ชั่วโมงที่แล้ว" · "อัปโหลดโฟลเดอร์ ~/reports ขึ้น container docs" · "ดาวน์โหลดโฟลเดอร์ brand/ มาไว้ที่ Downloads" · "stop Postgres ตัวทดสอบให้หน่อย"', en: '"Summarise everything in rg-halcyon-lab and what costs most" · "Find 500 errors in App Insights in the last hour" · "Upload ~/reports to the docs container" · "Download the brand/ folder to Downloads" · "Stop the test Postgres server"' } },
      { h: { th: 'ดูว่า AI ทำอะไรไปบ้าง', en: 'See what the AI did' }, p: { th: 'Recent AI activity ในหน้าต่าง AI Access แสดงทุกคำสั่ง รวมถึงคำสั่งที่ถูกปฏิเสธ', en: 'Recent AI activity in the AI Access window lists every call, including denied ones.' } },
    ],
  },
  {
    id: 'api', icon: 'code', tint: '#f59e0b', cmd: 'mcp',
    title: { th: 'File API สำหรับโปรแกรม (อ่านอย่างเดียว)', en: 'File API for programs (read-only)' },
    intro: { th: 'ให้โปรแกรมบนเครื่องนี้ เช่น Java batch ที่กำลังทดสอบ อ่านไฟล์ใน Blob ผ่าน Halcyon ได้ด้วย HTTP ธรรมดา ใช้ sign-in ของ profile (az login) ไม่ต้องใช้ access key หรือ connection string และแก้ไขหรือลบอะไรไม่ได้', en: 'Let programs on this Mac — e.g. a Java batch you are testing — read Blob files through Halcyon over plain HTTP. It uses the profile’s sign-in (az login): no access keys or connection strings, and nothing can be changed or deleted.' },
    items: [
      { h: { th: '1. เปิดใช้', en: '1. Turn it on' }, p: { th: 'ใช้ server ตัวเดียวกับ AI access เปิด AI Access (⇧⌘M) เปิดสวิตช์ แล้วตั้ง profile ที่ต้องการเป็น Read only (ไม่ต้องติ๊ก Share secrets) จากนั้นกดรูปตาเพื่อดู token', en: 'It shares the AI access server. Open AI Access (⇧⌘M), flip the switch, set the profile to Read only (Share secrets not needed) and press the eye to see the token.' }, keys: ['⇧', '⌘', 'M'] },
      { h: { th: 'รายการไฟล์', en: 'List files' }, p: { th: 'ได้ JSON ที่มี name, size, modified, content_type ใส่ recursive=true เพื่อดูทุกชั้นใต้ prefix ถ้าไม่ใส่จะเห็นทีละโฟลเดอร์ (มี folders ให้ด้วย)', en: 'JSON with name, size, modified, content_type. recursive=true lists every level under the prefix; without it you get one folder level plus folders.' }, code: 'curl -H "Authorization: Bearer $HALCYON_TOKEN" "http://127.0.0.1:7433/api/list/<account>/<container>?prefix=input/2026/&recursive=true"' },
      { h: { th: 'อ่านหรือดาวน์โหลดไฟล์', en: 'Read or download a file' }, p: { th: 'ได้ไฟล์จริงแบบ stream ทุกชนิดทุกขนาด เช่น xlsx, xls, csv, txt, json, pdf, zip พร้อม Content-Type และ Content-Length ใส่ ?download เพื่อให้เป็นไฟล์แนบ ส่วน HEAD ใช้ดูขนาดและวันที่โดยไม่โหลดไฟล์ ชื่อไฟล์ที่มีช่องว่างหรือภาษาไทยให้ encode แต่ละส่วนของ path', en: 'The file itself, streamed: any type and size (xlsx, xls, csv, txt, json, pdf, zip…), with Content-Type and Content-Length. Add ?download for an attachment; HEAD gives size and date without the body. URL-encode each path part with spaces or non-ASCII names.' }, code: 'curl -H "Authorization: Bearer $HALCYON_TOKEN" -o report.xlsx "http://127.0.0.1:7433/api/file/<account>/<container>/input/2026/report.xlsx"' },
      { h: { th: 'เส้นทางทั้งหมด', en: 'All routes' }, p: { th: 'GET /api/profiles · GET /api/containers/{account} · GET /api/list/{account}/{container}?prefix=&recursive=&max= · GET|HEAD /api/file/{account}/{container}/{path} — ถ้าแชร์หลาย profile ให้ระบุ ?profile=ชื่อ หรือ header X-Halcyon-Profile แอปหา storage account จากชื่อได้ทุก subscription ของ profile', en: 'GET /api/profiles · GET /api/containers/{account} · GET /api/list/{account}/{container}?prefix=&recursive=&max= · GET|HEAD /api/file/{account}/{container}/{path}. With more than one shared profile, add ?profile=name or the X-Halcyon-Profile header. Storage accounts are found by name across all of the profile’s subscriptions.' } },
      { h: { th: 'ตัวอย่าง Java', en: 'Java example' }, p: { th: 'ใช้ HttpClient ของ Java 11+ ได้เลย ไม่ต้องเพิ่ม library คู่มือเต็มอยู่ที่ docs/file-api.md และโปรเจกต์ Spring Batch ที่รันได้ (อ่าน txt/csv และ Excel) อยู่ที่ examples/spring-batch-blob ใน repo', en: 'Java 11+ HttpClient is enough. The full guide is docs/file-api.md, and a runnable Spring Batch project (txt/csv and Excel) is in examples/spring-batch-blob in the repo.' },
        code: 'HttpRequest req = HttpRequest.newBuilder(URI.create("http://127.0.0.1:7433/api/file/stdev/input/report.xlsx"))\n    .header("Authorization", "Bearer " + System.getenv("HALCYON_TOKEN")).build();\ntry (InputStream in = HttpClient.newHttpClient().send(req, HttpResponse.BodyHandlers.ofInputStream()).body();\n     Workbook wb = WorkbookFactory.create(in)) {\n  // read sheets with Apache POI\n}' },
      { h: { th: 'สถานะ HTTP', en: 'HTTP status' }, p: { th: '200 สำเร็จ · 400 ระบุไม่ครบหรือ profile ไม่ได้แชร์ · 401 token ผิด · 403 ไม่มีสิทธิ์ (ทั้งใน Halcyon และ RBAC ของ Azure) · 404 ไม่พบ account, container หรือไฟล์ · 405 ใช้ได้แค่ GET/HEAD · 502 Azure ตอบ error · ทุก error มี body เป็น JSON {"error": "..."}', en: '200 ok · 400 missing parts or profile not shared · 401 wrong token · 403 not allowed (Halcyon or Azure RBAC) · 404 no such account, container or file · 405 only GET/HEAD · 502 Azure error · error bodies are JSON {"error": "..."}' } },
      { h: { th: 'ใช้เฉพาะตอนพัฒนาบนเครื่องตัวเอง', en: 'For local development only' }, p: { th: 'API ฟังที่ 127.0.0.1 เท่านั้น และทำงานเฉพาะตอนเปิด Halcyon ไว้ ตอนขึ้น dev หรือ prod จริง ให้ batch ใช้ Azure SDK กับ Managed Identity แทน (docs/file-api.md มีวิธีเขียนโค้ดให้สลับได้โดยไม่ต้องแก้ logic) ทุกคำขอแสดงใน Recent AI activity', en: 'It listens on 127.0.0.1 only and works while Halcyon is open. Deployed batches should use the Azure SDK with Managed Identity (docs/file-api.md shows how to switch without touching the job logic). Every request appears in Recent AI activity.' } },
    ],
  },
  {
    id: 'cache', icon: 'database', tint: '#0d9488', cmd: 'mcp',
    title: { th: 'Blob cache สำหรับ AI และ File API', en: 'Blob cache for AI and the File API' },
    intro: { th: 'container ที่ไม่ค่อยมีไฟล์ใหม่ไม่ต้องถาม Azure ทุกครั้ง Halcyon เก็บรายชื่อไฟล์และตัวไฟล์ไว้ในเครื่อง AI (MCP) และ File API จึงตอบได้ทันทีโดยไม่ต้องรอ Azure จนหมดเวลา ถ้าอยากได้ข้อมูลใหม่ให้สั่ง refresh และปิด cache ได้เมื่ออยากดึงสดตลอด หน้าต่าง Halcyon ไม่ใช้ cache ตัวนี้ เห็นข้อมูลสดเสมอ', en: 'Containers that rarely change don’t need Azure on every call. Halcyon keeps the file list and the files on this Mac, so AI clients (MCP) and the File API answer at once instead of waiting on Azure until they time out. Refresh when you want new data, or switch the cache off to always read live. The Halcyon window itself does not use this cache and always shows live data.' },
    items: [
      { h: { th: 'ทำงานอย่างไร', en: 'How it works' }, p: { th: 'ครั้งแรกที่ AI หรือโปรแกรมเปิด container แอปจะ list ทั้ง container มาเก็บไว้ครั้งเดียว ไฟล์จะถูกดาวน์โหลดตอนถูกอ่านครั้งแรก หลังจากนั้นอ่านจากเครื่องทั้งหมด ไฟล์ที่เขียนหรือลบผ่าน Halcyon (ทั้งในหน้าต่างและผ่าน AI) จะอัปเดตให้เอง ส่วนไฟล์ที่คนอื่นหรือระบบอื่นเพิ่มเข้า Azure จะเห็นหลัง refresh', en: 'The first time an AI client or program opens a container, Halcyon lists the whole container once. Files are downloaded the first time they are read; after that everything comes from this Mac. Changes made through Halcyon (window or AI) update the cache by themselves; files that someone else adds in Azure show up after a refresh.' } },
      { h: { th: 'ดึงข้อมูลใหม่ (refresh)', en: 'Get new data (refresh)' }, p: { th: 'บอก AI ว่า "refresh container input ใน stdev" มันจะเรียก halcyon_refresh ไฟล์ใหม่จะโผล่ ไฟล์ที่แก้จะโหลดใหม่ตอนอ่านครั้งถัดไป ใส่ prefix เพื่อ refresh แค่โฟลเดอร์เดียว ใส่ download=true เพื่อโหลดทุกไฟล์มาไว้ก่อน ถ้าไม่ใส่ container จะ refresh ทุก container ที่เคย cache ไว้ของ account นั้น โปรแกรมใช้ POST /api/refresh ได้เหมือนกัน', en: 'Tell the AI “refresh container input in stdev” and it calls halcyon_refresh: new files appear, changed files are fetched again on the next read. prefix refreshes one folder; download=true fetches every file now. Without a container, every cached container of the account is refreshed. Programs can POST /api/refresh the same way.' }, code: 'curl -X POST -H "Authorization: Bearer $HALCYON_TOKEN" "http://127.0.0.1:7433/api/refresh/<account>/<container>?prefix=input/&download=1"' },
      { h: { th: 'ดึงสดครั้งเดียว', en: 'Live for one call' }, p: { th: 'เครื่องมือ blob_* ทุกตัวรับ fresh=true ส่วน File API ใส่ ?fresh=1 หรือ header Cache-Control: no-cache จะอ่านจาก Azure โดยตรงและไม่แตะ cache ทุกคำตอบบอกที่มา (source) และเวลาที่ list ล่าสุด File API มี header X-Halcyon-Cache: hit, miss หรือ off', en: 'Every blob_* tool takes fresh=true; on the File API add ?fresh=1 or Cache-Control: no-cache. That call goes straight to Azure and leaves the cache alone. Replies say where the data came from (source) and when it was last listed; the File API adds X-Halcyon-Cache: hit, miss or off.' } },
      { h: { th: 'เปิด ปิด และล้าง', en: 'Switch it on, off, or clear it' }, p: { th: 'ใน AI Access (⇧⌘M) ส่วน Blob cache: สวิตช์เปิดปิด (ปิด = ดึงสดทุกครั้ง), Refresh เลือกให้ list ใหม่เองเมื่อเก่ากว่า 1 ชั่วโมง ถึง 1 สัปดาห์ หรือเฉพาะตอนสั่ง, ปุ่มโฟลเดอร์เปิดที่เก็บใน Finder และ Clear ลบสำเนาในเครื่องทิ้ง (ไม่มีอะไรใน Azure เปลี่ยน)', en: 'In AI Access (⇧⌘M) → Blob cache: the switch (off = always live), Refresh to list again by itself after 1 hour to 1 week or only on request, the folder button to show the files in Finder, and Clear to delete the local copy (nothing in Azure changes).' } },
      { h: { th: 'ถ้าคำสั่งใช้เวลานาน', en: 'When a call takes long' }, p: { th: 'ถ้า refresh, list ครั้งแรก หรือ download ใช้เวลาเกิน 25 วินาที แอปจะตอบ still_running กลับไปก่อน แล้วทำต่อเบื้องหลัง AI จะไม่ค้างจน timeout และไม่ต้องกด reconnect ให้ AI เรียก halcyon_cache_status เพื่อดูว่าเสร็จหรือยัง (โปรแกรมจะได้ 202)', en: 'If a refresh, a first listing or a download takes over 25 seconds, Halcyon replies still_running and goes on in the background, so the AI client does not hang until it times out (and needs a reconnect). The AI calls halcyon_cache_status to see when it is done; programs get 202.' } },
      { h: { th: 'ขึ้น "This request is not authorized"', en: '“This request is not authorized”' }, p: { th: 'ตอนนี้แอปลองอีกวิธีให้เอง (account key ↔ Entra ID) ถ้ายังไม่ได้ ข้อความจะบอกสาเหตุ: AuthorizationFailure = firewall หรือ private endpoint ของ storage ไม่ให้เครื่องนี้เข้า (ดู VPN และ proxy ของ profile) หรือ AI ใช้คนละ profile กับที่เปิดในหน้าต่าง · AuthorizationPermissionMismatch = ไม่มี role Storage Blob Data Reader', en: 'Halcyon now tries the other sign-in mode by itself (account key ↔ Entra ID). If that fails too, the message says why: AuthorizationFailure = the storage firewall or private endpoint does not let this Mac in (check VPN and the profile’s proxy), or the AI uses a different profile from the window · AuthorizationPermissionMismatch = no Storage Blob Data Reader role.' } },
    ],
  },
  {
    id: 'keys', icon: 'terminal', tint: '#64748b',
    title: { th: 'คีย์ลัด', en: 'Keyboard shortcuts' },
    table: [
      [['⌘', 'K'], { th: 'ค้นหา resource', en: 'Find a resource' }], [['⌘', 'F'], { th: 'กรองรายการ', en: 'Filter the list' }],
      [['⌘', '1'], { th: 'Overview', en: 'Overview' }], [['⌘', '2'], { th: 'All resources', en: 'All resources' }],
      [['⌘', 'B'], { th: 'ซ่อน/แสดง sidebar', en: 'Toggle sidebar' }], [['⌘', 'R'], { th: 'Refresh', en: 'Refresh' }],
      [['⌘', 'U'], { th: 'อัปโหลด', en: 'Upload' }], [['⇧', '⌘', 'N'], { th: 'สร้างโฟลเดอร์', en: 'New folder' }],
      [['⇧', '⌘', 'O'], { th: 'เปิดใน Azure Portal', en: 'Open in Azure Portal' }], [['⇧', '⌘', 'M'], { th: 'AI access (MCP)', en: 'AI access (MCP)' }],
      [['⌘', ','], { th: 'Profiles & sign-in', en: 'Profiles & sign-in' }], [['⌘', '?'], { th: 'คู่มือนี้', en: 'This guide' }], [['⌘', 'W'], { th: 'ปิด panel', en: 'Close panel' }],
    ],
  },
  {
    id: 'privacy', icon: 'lock', tint: '#64748b',
    title: { th: 'ข้อมูลเก็บที่ไหน', en: 'Where data lives' },
    items: [
      { h: { th: 'ในเครื่องเท่านั้น', en: 'Only on this Mac' }, p: { th: 'การตั้งค่าอยู่ใน ~/Library/Application Support/Halcyon/halcyon.json (ไม่มี key หรือ token มีแค่รหัสผ่าน proxy ถ้าคุณกรอกไว้) ส่วน sign-in อยู่ในโฟลเดอร์ Azure CLI ของแต่ละ profile แอปขอ token อายุสั้นจาก CLI ทุกครั้ง', en: 'Settings live in ~/Library/Application Support/Halcyon/halcyon.json (no keys or tokens; only a proxy password if you typed one). Sign-ins stay in each profile’s Azure CLI folder; Halcyon asks the CLI for short-lived tokens.' } },
    ],
  },
];

const REPO = 'https://github.com/pucksaeroi-beep/halcyon';

/** The whole guide in one language as Markdown, for the Download .md button. */
export function guideMarkdown(l = lang, version = '') {
  const tt = (x) => (typeof x === 'string' ? x : x?.[l] ?? x?.en ?? '');
  const fence = (code) => {
    const kind = /^(curl|brew|claude|export|java -jar|mvn)\b/.test(code) ? 'bash' : /HttpRequest|new \w+\(|;\s*$/m.test(code) ? 'java' : '';
    return '```' + kind + '\n' + code + '\n```';
  };
  const linkDocs = (text) => text
    .replace(/docs\/file-api\.md/g, `[docs/file-api.md](${REPO}/blob/main/docs/file-api.md)`)
    .replace(/examples\/spring-batch-blob/g, `[examples/spring-batch-blob](${REPO}/tree/main/examples/spring-batch-blob)`);
  const out = [
    `# ${l === 'th' ? 'คู่มือ Halcyon' : 'Halcyon guide'}${version ? ` (v${version})` : ''}`,
    '',
    l === 'th' ? `ทุกฟีเจอร์ของ Halcyon ในไฟล์เดียว · ${REPO}` : `Every Halcyon feature in one file · ${REPO}`,
    '',
    ...SECTIONS.map((s, i) => `${i + 1}. [${tt(s.title)}](#${tt(s.title).toLowerCase().replace(/[^\p{L}\p{M}\p{N} _-]/gu, '').replace(/ /g, '-')})`),
  ];
  for (const s of SECTIONS) {
    out.push('', `## ${tt(s.title)}`, '');
    if (s.intro) out.push(linkDocs(tt(s.intro)), '');
    for (const it of s.items || []) {
      out.push(`### ${tt(it.h)}${it.keys ? '  ' + it.keys.map((k) => '`' + k + '`').join(' ') : ''}`, '', linkDocs(tt(it.p)), '');
      if (it.code) out.push(fence(it.code), '');
    }
    if (s.table) {
      out.push(l === 'th' ? '| คีย์ | ทำอะไร |' : '| Keys | Action |', '|---|---|');
      for (const [keys, label] of s.table) out.push(`| ${keys.map((k) => '`' + k + '`').join(' ')} | ${tt(label)} |`);
      out.push('');
    }
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

export function openGuide(section) {
  pendingSection = section || null;
  document.querySelector('.modal-back')?.querySelector('.modal-x')?.click();
  window.__halcyon.actions.nav('guide');
}

async function downloadMd() {
  const { toast } = await import('../ui/overlay.js');
  const version = window.__halcyon?.S?.app?.version || '';
  try {
    const saved = await api.file.saveText(`halcyon-guide-${lang}.md`, guideMarkdown(lang, version));
    if (saved) toast(lang === 'th' ? 'บันทึกคู่มือแล้ว' : 'Guide saved', 'ok');
  } catch (e) { toast(e.message, 'error'); }
}

export function renderGuide(A) {
  const body = h('div', { class: 'guide-body' });
  const toc = h('nav', { class: 'guide-toc' });
  const page = h('div', { class: 'guide' },
    h('div', { class: 'guide-head drag' },
      h('div', {}, h('h1', {}, lang === 'th' ? 'คู่มือ Halcyon' : 'Halcyon guide'),
        h('div', { class: 'muted' }, lang === 'th' ? 'ทุกฟีเจอร์ในหน้าเดียว กด “ดูเลย” เพื่อไปที่หน้าจอจริง' : 'Every feature on one page. Press “Show me” to jump to the real screen.')),
      h('span', { class: 'grow' }),
      h('button', { class: 'btn sm', title: lang === 'th' ? 'บันทึกคู่มือนี้เป็นไฟล์ Markdown' : 'Save this guide as a Markdown file', onclick: downloadMd }, icon('download'), lang === 'th' ? 'ดาวน์โหลด .md' : 'Download .md'),
      h('div', { class: 'seg' }, [['th', 'ไทย'], ['en', 'English']].map(([k, l]) => h('button', { class: lang === k ? 'on' : '', onclick: () => { lang = k; try { localStorage.setItem('halcyon.guideLang', k); } catch { /* ignore */ } A.nav('guide'); window.__halcyon.render(true); } }, l)))),
    h('div', { class: 'guide-main' }, toc, body));

  for (const s of SECTIONS) {
    toc.append(h('button', { class: 'toc-item', onclick: () => body.querySelector('#g-' + s.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) },
      h('span', { class: 'nav-ic', style: { '--tint': s.tint } }, icon(s.icon)), h('span', { class: 'ell' }, t(s.title))));
    const show = s.go || s.cmd
      ? h('button', { class: 'btn sm', onclick: () => (s.cmd ? window.__halcyon.command(s.cmd) : A.nav(s.go)) }, icon('chevronRight'), lang === 'th' ? 'ดูเลย' : 'Show me')
      : null;
    const sec = h('section', { class: 'card guide-sec', id: 'g-' + s.id },
      h('div', { class: 'gs-head' }, h('span', { class: 'rtile', style: { '--tint': s.tint } }, icon(s.icon)), h('h2', {}, t(s.title)), h('span', { class: 'grow' }), show),
      s.intro ? h('p', { class: 'gs-intro' }, t(s.intro)) : null);
    if (s.items) {
      sec.append(h('div', { class: 'gs-items' }, s.items.map((it) => h('div', { class: 'gs-item' },
        h('div', { class: 'gs-h' }, h('b', {}, t(it.h)), it.keys ? h('span', { class: 'gs-keys' }, K(...it.keys)) : null,
          it.cmd ? h('button', { class: 'link sm', onclick: () => window.__halcyon.command(it.cmd) }, lang === 'th' ? 'เปิด' : 'Open') : null),
        h('p', {}, t(it.p)),
        it.code ? h('div', { class: 'gs-code' + (it.code.includes('\n') ? ' multi' : '') }, it.code.includes('\n') ? h('pre', { class: 'grow mono' }, it.code) : h('code', { class: 'ell grow' }, it.code), h('button', { class: 'icon-btn sm', title: 'Copy', onclick: () => api.clipboard.write(it.code) }, icon('copy'))) : null))));
    }
    if (s.table) sec.append(h('div', { class: 'gs-keytable' }, s.table.map(([keys, label]) => h('div', { class: 'gs-krow' }, h('span', { class: 'gs-keys' }, K(...keys)), h('span', {}, t(label))))));
    body.append(sec);
  }
  if (pendingSection) {
    const id = pendingSection; pendingSection = null;
    requestAnimationFrame(() => body.querySelector('#g-' + id)?.scrollIntoView({ block: 'start' }));
  }
  return page;
}
