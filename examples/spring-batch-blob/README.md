# Spring Batch + Azure Blob through Halcyon

A runnable Spring Batch 5 job that reads `.txt` / `.csv` line by line and `.xlsx` / `.xls` row by row from a Blob folder.

- **On a dev Mac:** `--spring.profiles.active=local` reads through Halcyon's read-only [File API](../../docs/file-api.md), using your `az login`. No account keys.
- **Deployed:** any other profile reads with the Azure SDK and Managed Identity (`DefaultAzureCredential`).

```bash
export HALCYON_TOKEN="<Halcyon → AI Access → Token>"
mvn package
java -jar target/spring-batch-blob-1.0.0.jar --spring.profiles.active=local \
  --blob.account=<storage account> --blob.container=<container> --blob.prefix=<folder/>
```

Full guide in Thai: [docs/file-api.md](../../docs/file-api.md).
