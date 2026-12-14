package example.batch;

import com.azure.identity.DefaultAzureCredentialBuilder;
import com.azure.storage.blob.BlobContainerClient;
import com.azure.storage.blob.BlobServiceClientBuilder;
import com.azure.storage.blob.models.BlobItem;
import com.azure.storage.blob.models.ListBlobsOptions;
import java.io.InputStream;
import java.util.List;
import org.springframework.core.io.AbstractResource;
import org.springframework.core.io.Resource;

/**
 * Reads Blob files with the Azure SDK, for the deployed batch. DefaultAzureCredential uses the
 * Managed Identity in Azure (give it "Storage Blob Data Reader"), or az login on a developer machine.
 */
public class AzureBlobFiles implements BlobFiles {

    private final BlobContainerClient container;

    public AzureBlobFiles(String account, String containerName) {
        this.container = new BlobServiceClientBuilder()
                .endpoint("https://" + account + ".blob.core.windows.net")
                .credential(new DefaultAzureCredentialBuilder().build())
                .buildClient()
                .getBlobContainerClient(containerName);
    }

    @Override
    public List<String> list(String prefix) {
        return container.listBlobs(new ListBlobsOptions().setPrefix(prefix), null).stream()
                .map(BlobItem::getName)
                .filter(n -> !n.endsWith("/.keep"))
                .toList();
    }

    @Override
    public Resource resource(String name) {
        return new AbstractResource() {
            @Override
            public InputStream getInputStream() { return container.getBlobClient(name).openInputStream(); }

            @Override
            public boolean exists() { return true; }

            @Override
            public boolean isReadable() { return true; }

            @Override
            public String getFilename() { return name.substring(name.lastIndexOf('/') + 1); }

            @Override
            public String getDescription() { return "azure-blob:" + container.getBlobContainerName() + "/" + name; }
        };
    }
}
