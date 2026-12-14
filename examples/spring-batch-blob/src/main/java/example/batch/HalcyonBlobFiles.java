package example.batch;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.stream.Collectors;
import org.springframework.core.io.AbstractResource;
import org.springframework.core.io.Resource;

/**
 * Reads Blob files through Halcyon's read-only file API (http://127.0.0.1:7433/api/...).
 * Halcyon signs in with the profile's az login, so no account key or connection string is needed.
 */
public class HalcyonBlobFiles implements BlobFiles {

    private final HttpClient http = HttpClient.newHttpClient();
    private final ObjectMapper json = new ObjectMapper();
    private final String baseUrl;
    private final String token;
    private final String profile;
    private final String account;
    private final String container;

    public HalcyonBlobFiles(String baseUrl, String token, String profile, String account, String container) {
        this.baseUrl = baseUrl.replaceAll("/+$", "");
        this.token = token;
        this.profile = profile;
        this.account = account;
        this.container = container;
    }

    @Override
    public List<String> list(String prefix) {
        URI uri = URI.create(baseUrl + "/api/list/" + path(account) + "/" + path(container)
                + "?recursive=true&prefix=" + URLEncoder.encode(prefix, StandardCharsets.UTF_8));
        try {
            JsonNode body = json.readTree(send(uri, HttpResponse.BodyHandlers.ofString()).body());
            if (body.path("truncated").asBoolean()) {
                throw new IllegalStateException("More files under " + prefix + " than one list returns; use a narrower prefix");
            }
            List<String> names = new ArrayList<>();
            body.path("files").forEach(f -> names.add(f.path("name").asText()));
            return names;
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    @Override
    public Resource resource(String name) {
        URI uri = URI.create(baseUrl + "/api/file/" + path(account) + "/" + path(container) + "/" + path(name));
        return new AbstractResource() {
            @Override
            public InputStream getInputStream() throws IOException {
                return send(uri, HttpResponse.BodyHandlers.ofInputStream()).body();
            }

            // Readers ask these before opening; answering from the default would download the file twice.
            @Override
            public boolean exists() { return true; }

            @Override
            public boolean isReadable() { return true; }

            @Override
            public String getFilename() { return name.substring(name.lastIndexOf('/') + 1); }

            @Override
            public String getDescription() { return "halcyon:" + account + "/" + container + "/" + name; }
        };
    }

    private <T> HttpResponse<T> send(URI uri, HttpResponse.BodyHandler<T> handler) throws IOException {
        HttpRequest.Builder req = HttpRequest.newBuilder(uri).header("Authorization", "Bearer " + token);
        if (profile != null && !profile.isBlank()) req.header("X-Halcyon-Profile", profile);
        try {
            HttpResponse<T> res = http.send(req.build(), handler);
            if (res.statusCode() != 200) {
                Object body = res.body();
                String text = body instanceof InputStream in
                        ? new String(in.readAllBytes(), StandardCharsets.UTF_8)
                        : String.valueOf(body);
                throw new IOException("Halcyon answered " + res.statusCode() + " for " + uri.getPath() + ": " + text);
            }
            return res;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IOException("Interrupted", e);
        }
    }

    /** Encodes each part of a blob path but keeps the slashes. Spaces and Thai names work. */
    private static String path(String p) {
        return Arrays.stream(p.split("/", -1))
                .map(s -> URLEncoder.encode(s, StandardCharsets.UTF_8).replace("+", "%20"))
                .collect(Collectors.joining("/"));
    }
}
