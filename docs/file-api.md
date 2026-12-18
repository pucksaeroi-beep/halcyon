# Halcyon File API — อ่านไฟล์ Blob จากโปรแกรม (อ่านอย่างเดียว)

Halcyon 1.3 ขึ้นไปเปิด HTTP API แบบอ่านอย่างเดียว ให้โปรแกรมบน Mac เครื่องเดียวกัน เช่น Java batch ที่กำลังทดสอบ
list, อ่าน และดาวน์โหลดไฟล์ใน Azure Blob Storage ได้ผ่าน Halcyon

- **ไม่ต้องใช้ access key หรือ connection string:** Halcyon ใช้ sign-in ของ profile (`az login`) แทน
- **อ่านได้อย่างเดียว:** API รับแค่ `GET` กับ `HEAD` (และ `POST /api/refresh` ซึ่งแค่อ่านจาก Azure มาใส่ cache) แก้ไข อัปโหลด หรือลบไม่ได้
- **ได้ทุกชนิดไฟล์ ทุกขนาด:** เช่น xlsx, xls, csv, txt, json, pdf, zip, parquet ส่งเป็น stream ไม่ต้องโหลดทั้งไฟล์ลง memory
- **ใช้ได้ทุก subscription ของ profile:** แค่ระบุชื่อ storage account แอปจะหาให้เอง

> ใช้สำหรับพัฒนาและทดสอบบนเครื่องตัวเองเท่านั้น API ฟังที่ `127.0.0.1` และทำงานตอนเปิด Halcyon อยู่
> ตอน deploy batch จริงให้ใช้ Azure SDK กับ Managed Identity (ดู[ข้อ 5](#5-ตอน-deploy-จริง))

## 1. เปิดใช้งาน

1. เปิด Halcyon → **AI Access** (`⇧⌘M`) แล้วเปิดสวิตช์ server
2. เลือก profile ที่ sign-in บัญชีที่เข้าถึง storage dev ได้ แล้วตั้งเป็น **Read only** (ไม่ต้องติ๊ก *Share secrets*)
3. กดรูปตาข้าง **Token** แล้ว copy ไปตั้งเป็น environment variable:

```bash
export HALCYON_TOKEN="<token จาก Halcyon>"
```

สิทธิ์ใน Azure ยังมีผลอยู่ (RBAC) ถ้า Halcyon เปิดดูไฟล์ใน Blob browser ได้ API ก็จะอ่านไฟล์เดียวกันได้

## 2. เส้นทาง (routes)

ทุกคำขอต้องมี header `Authorization: Bearer $HALCYON_TOKEN`

| Method | Path | ได้อะไร |
|---|---|---|
| GET | `/api/profiles` | profile ที่แชร์ไว้ |
| GET | `/api/containers/{account}` | container ใน storage account |
| GET | `/api/list/{account}/{container}?prefix=&recursive=true&max=` | รายการไฟล์ (JSON) |
| GET | `/api/file/{account}/{container}/{path}` | ตัวไฟล์ (bytes ตรง ๆ) |
| HEAD | `/api/file/{account}/{container}/{path}` | แค่ header: ขนาด, ชนิด, วันที่แก้ไข |
| POST | `/api/refresh/{account}/{container}?prefix=&download=1` | list container ใหม่เข้า blob cache (1.4) |
| POST | `/api/refresh/{account}` | refresh รายชื่อ container และทุก container ที่ cache ไว้ |
| GET | `/api/cache` | cache อะไรไว้บ้าง และงานที่ยังทำอยู่เบื้องหลัง |

- **หลาย profile:** ถ้าแชร์ไว้มากกว่า 1 profile ให้ระบุว่าใช้ตัวไหน ด้วย `?profile=ชื่อ` หรือ header `X-Halcyon-Profile: ชื่อ`
- **`recursive=true`:** ได้ไฟล์ทุกชั้นใต้ `prefix` ถ้าไม่ใส่จะได้ทีละโฟลเดอร์ และมี `folders` ให้ด้วย
- **`max`:** จำนวนไฟล์สูงสุดที่ list คืน ค่าเริ่มต้น 5,000 สูงสุด 100,000 ถ้ามีไฟล์เกิน `truncated` จะเป็น `true`
- **`?download`:** ใส่ท้าย `/api/file/...` เพื่อให้ตอบเป็นไฟล์แนบ (`Content-Disposition: attachment`)
- **ชื่อไฟล์ที่มีช่องว่างหรือภาษาไทย:** ให้ URL-encode แต่ละส่วนของ path แต่คง `/` ไว้

### ตัวอย่างด้วย curl

```bash
# รายการไฟล์ใต้โฟลเดอร์ input/2026/ ทุกชั้น
curl -H "Authorization: Bearer $HALCYON_TOKEN" \
  "http://127.0.0.1:7433/api/list/stdevexample/data?prefix=input/2026/&recursive=true"

# ดาวน์โหลดไฟล์ Excel
curl -H "Authorization: Bearer $HALCYON_TOKEN" -o report.xlsx \
  "http://127.0.0.1:7433/api/file/stdevexample/data/input/2026/report.xlsx"
```

ผลของ `/api/list`:

```json
{
  "account": "stdevexample", "container": "data", "prefix": "input/2026/", "recursive": true,
  "files": [
    { "name": "input/2026/customers.csv", "size": 47, "modified": "2026-12-14T04:41:40.000Z", "content_type": "text/csv" },
    { "name": "input/2026/report.xlsx", "size": 3452, "modified": "2026-12-14T04:41:40.000Z",
      "content_type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }
  ],
  "truncated": false
}
```

### สถานะ HTTP

| Code | ความหมาย |
|---|---|
| 200 | สำเร็จ |
| 202 | refresh ใช้เวลานาน แอปทำต่อเบื้องหลัง ดูผลที่ `GET /api/cache` |
| 400 | ข้อมูลใน URL ไม่ครบ, ไม่ได้ระบุ profile ทั้งที่แชร์ไว้หลายตัว หรือ profile นั้นไม่ได้แชร์ |
| 401 | token ผิดหรือไม่ได้ส่งมา |
| 403 | ไม่มีสิทธิ์ ทั้งจาก Halcyon และจาก RBAC ของ Azure (เช่น storage ปิด firewall) |
| 404 | ไม่พบ storage account, container หรือไฟล์ หรือไฟล์ยังไม่อยู่ใน blob cache (ไฟล์ใหม่: refresh ก่อน หรือใส่ `?fresh=1`) |
| 405 | ใช้ได้แค่ GET และ HEAD |
| 502 | Azure ตอบ error กลับมา |

ทุก error มี body เป็น JSON: `{"error": "..."}`

### Blob cache (ตั้งแต่ 1.4)

Halcyon เก็บรายชื่อไฟล์และตัวไฟล์ไว้ในเครื่อง (เปิดอยู่เป็นค่าเริ่มต้น) API จึงตอบเร็วและไม่ timeout เวลา Azure ช้า

- **ครั้งแรก:** แอป list ทั้ง container มาเก็บไว้ ไฟล์จะถูกดาวน์โหลดตอนอ่านครั้งแรก ครั้งต่อไปอ่านจากเครื่อง
- **ไฟล์ใหม่หรือไฟล์ที่ถูกแก้ใน Azure:** จะเห็นหลัง refresh เท่านั้น
  ```bash
  curl -X POST -H "Authorization: Bearer $HALCYON_TOKEN" "http://127.0.0.1:7433/api/refresh/stdev/input"
  ```
  ได้ JSON บอกจำนวนไฟล์ที่ `added`, `changed`, `removed` ถ้าใช้เวลาเกิน 25 วินาทีจะได้ `202` และแอปทำต่อเบื้องหลัง
- **ดึงสดครั้งเดียว:** ใส่ `?fresh=1` หรือ header `Cache-Control: no-cache` คำขอนั้นจะอ่านจาก Azure โดยตรง
- **ปิด cache ถาวร:** AI Access (`⇧⌘M`) → **Blob cache** → ปิดสวิตช์ ทุกคำขอจะไปที่ Azure เหมือน 1.3
- **header ที่ได้:** `X-Halcyon-Cache: hit | miss | off` และ `X-Halcyon-Cache-Refreshed: <เวลาที่ list ล่าสุด>`
  ส่วน JSON ของ list มี `source` และ `cache_refreshed`

ตัวอย่าง batch ที่ต้องเห็นไฟล์ล่าสุดก่อนเริ่มงาน: เรียก `POST /api/refresh/...` หนึ่งครั้งตอนเริ่ม job แล้วค่อย list และอ่านไฟล์

## 3. Java ธรรมดา (Java 11+ ไม่ต้องเพิ่ม library)

```java
HttpClient http = HttpClient.newHttpClient();
HttpRequest req = HttpRequest.newBuilder(
        URI.create("http://127.0.0.1:7433/api/file/stdevexample/data/input/2026/report.xlsx"))
    .header("Authorization", "Bearer " + System.getenv("HALCYON_TOKEN"))
    .build();

HttpResponse<InputStream> res = http.send(req, HttpResponse.BodyHandlers.ofInputStream());
if (res.statusCode() != 200) throw new IOException(new String(res.body().readAllBytes()));

try (InputStream in = res.body(); Workbook wb = WorkbookFactory.create(in)) {   // Apache POI
    for (Row row : wb.getSheetAt(0)) { /* ... */ }
}
```

ไฟล์ text อ่านได้ด้วย `new BufferedReader(new InputStreamReader(res.body(), StandardCharsets.UTF_8))`

## 4. Spring Batch (ตัวอย่างที่รันได้)

โปรเจกต์ตัวอย่างอยู่ที่ [`examples/spring-batch-blob`](../examples/spring-batch-blob) (Spring Boot 3.3, Spring Batch 5, Java 17)
job อ่าน `.txt`/`.csv` ทีละบรรทัด แล้วอ่าน `.xlsx`/`.xls` ทีละแถว จากโฟลเดอร์ที่กำหนด

หลักคือให้ job อ่านไฟล์ผ่าน interface `BlobFiles` ซึ่งคืนไฟล์เป็น Spring `Resource` มี 2 implementation ให้เลือก:

| Spring profile | Implementation | ต่อ Blob ผ่าน |
|---|---|---|
| `local` | `HalcyonBlobFiles` | Halcyon File API (`az login` บน Mac) |
| อื่น ๆ (deploy) | `AzureBlobFiles` | Azure SDK + `DefaultAzureCredential` (Managed Identity) |

**เปลี่ยน profile แค่บรรทัดเดียว โค้ด job ไม่ต้องแก้**

```java
public interface BlobFiles {
    List<String> list(String prefix);   // ชื่อไฟล์ทุกชั้นใต้ prefix
    Resource resource(String name);     // เปิด stream ตอน reader อ่านจริงเท่านั้น
}
```

ใช้กับ reader มาตรฐานของ Spring Batch ได้เลย:

```java
@Bean @StepScope
MultiResourceItemReader<String> textReader(BlobFiles blobs, @Value("${blob.prefix}") String prefix) {
    Resource[] files = blobs.list(prefix).stream()
            .filter(n -> n.matches("(?i).*\\.(txt|csv)$"))
            .map(blobs::resource)
            .toArray(Resource[]::new);

    FlatFileItemReader<String> lines = new FlatFileItemReader<>();
    lines.setLineMapper(new PassThroughLineMapper());   // หรือ DefaultLineMapper + DelimitedLineTokenizer สำหรับ CSV
    lines.setEncoding("UTF-8");

    MultiResourceItemReader<String> reader = new MultiResourceItemReader<>();
    reader.setName("textReader");
    reader.setResources(files);
    reader.setDelegate(lines);
    return reader;
}
```

Excel ใช้ `ExcelRowReader` ในโปรเจกต์ตัวอย่าง (Apache POI อ่าน sheet แรก ข้ามแถวหัวตาราง)

### รันบนเครื่อง

```bash
cd examples/spring-batch-blob
export HALCYON_TOKEN="<token จาก Halcyon>"
mvn package
java -jar target/spring-batch-blob-1.0.0.jar --spring.profiles.active=local \
  --blob.account=stdevexample --blob.container=data --blob.prefix=input/2026/
```

หรือแก้ค่าใน `src/main/resources/application.yml` แทนการส่งผ่าน command line

> `HalcyonBlobFiles` override `exists()` และ `isReadable()` ให้คืน `true` เสมอ
> เพราะค่าเริ่มต้นของ Spring จะลองเปิด stream เพื่อเช็ก ทำให้ดาวน์โหลดไฟล์ซ้ำสองรอบ

## 5. ตอน deploy จริง

ให้รัน **โดยไม่ใส่** profile `local` แอปจะเลือก `AzureBlobFiles` เอง:

1. เปิด Managed Identity ให้ที่ที่ batch รัน (Container Apps Job, AKS, VM, Azure Batch ฯลฯ)
2. ให้ role **Storage Blob Data Reader** กับ identity นั้นบน storage account หรือ container
3. รันด้วย `--blob.account=... --blob.container=... --blob.prefix=...`

ไม่มี key หรือ token อยู่ในโค้ดหรือ config เลยทั้งสองแบบ
