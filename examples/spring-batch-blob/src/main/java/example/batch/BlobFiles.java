package example.batch;

import java.util.List;
import org.springframework.core.io.Resource;

/**
 * Where the job's files come from. The job only sees this interface, so the same job runs
 * on a dev Mac through Halcyon (profile "local") and in Azure through the SDK (any other profile).
 */
public interface BlobFiles {

    /** Every file name under a folder prefix, all levels deep, e.g. "input/2026/12/". */
    List<String> list(String prefix);

    /** One file as a Spring Resource. Nothing is downloaded until a reader opens it. */
    Resource resource(String name);
}
