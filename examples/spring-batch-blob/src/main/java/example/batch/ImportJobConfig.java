package example.batch;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.batch.core.Job;
import org.springframework.batch.core.Step;
import org.springframework.batch.core.configuration.annotation.StepScope;
import org.springframework.batch.core.job.builder.JobBuilder;
import org.springframework.batch.core.repository.JobRepository;
import org.springframework.batch.core.step.builder.StepBuilder;
import org.springframework.batch.item.file.FlatFileItemReader;
import org.springframework.batch.item.file.MultiResourceItemReader;
import org.springframework.batch.item.file.mapping.PassThroughLineMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.core.io.Resource;
import org.springframework.transaction.PlatformTransactionManager;

@Configuration
public class ImportJobConfig {

    private static final Logger log = LoggerFactory.getLogger(ImportJobConfig.class);

    // ---------- where the files come from ----------

    /** On a dev Mac: through Halcyon, with your az login. Run with --spring.profiles.active=local */
    @Bean
    @Profile("local")
    BlobFiles halcyonBlobFiles(@Value("${halcyon.url:http://127.0.0.1:7433}") String url,
                               @Value("${halcyon.token}") String token,
                               @Value("${halcyon.profile:}") String profile,
                               @Value("${blob.account}") String account,
                               @Value("${blob.container}") String container) {
        return new HalcyonBlobFiles(url, token, profile, account, container);
    }

    /** Deployed: Azure SDK with Managed Identity. */
    @Bean
    @Profile("!local")
    BlobFiles azureBlobFiles(@Value("${blob.account}") String account, @Value("${blob.container}") String container) {
        return new AzureBlobFiles(account, container);
    }

    // ---------- the job: text files first, then Excel ----------

    @Bean
    Job importJob(JobRepository jobs, Step textStep, Step excelStep) {
        return new JobBuilder("importJob", jobs).start(textStep).next(excelStep).build();
    }

    /** Every .txt and .csv under blob.prefix, read line by line as if they were one long file. */
    @Bean
    @StepScope
    MultiResourceItemReader<String> textReader(BlobFiles blobs, @Value("${blob.prefix}") String prefix) {
        Resource[] files = blobs.list(prefix).stream()
                .filter(n -> n.matches("(?i).*\\.(txt|csv)$"))
                .map(blobs::resource)
                .toArray(Resource[]::new);
        log.info("Text files under {}: {}", prefix, files.length);

        FlatFileItemReader<String> lines = new FlatFileItemReader<>();
        lines.setLineMapper(new PassThroughLineMapper());
        lines.setEncoding("UTF-8");

        MultiResourceItemReader<String> reader = new MultiResourceItemReader<>();
        reader.setName("textReader");
        reader.setResources(files);
        reader.setDelegate(lines);
        return reader;
    }

    @Bean
    Step textStep(JobRepository jobs, PlatformTransactionManager tx, MultiResourceItemReader<String> textReader) {
        return new StepBuilder("textStep", jobs)
                .<String, String>chunk(100, tx)
                .reader(textReader)
                .writer(chunk -> chunk.forEach(line -> log.info("text | {}", line))) // replace with your real writer
                .build();
    }

    /** Every .xlsx and .xls under blob.prefix, first sheet, header row skipped. */
    @Bean
    @StepScope
    ExcelRowReader excelReader(BlobFiles blobs, @Value("${blob.prefix}") String prefix) {
        var files = blobs.list(prefix).stream()
                .filter(n -> n.matches("(?i).*\\.xlsx?$"))
                .map(blobs::resource)
                .toList();
        log.info("Excel files under {}: {}", prefix, files.size());
        return new ExcelRowReader(files);
    }

    @Bean
    Step excelStep(JobRepository jobs, PlatformTransactionManager tx, ExcelRowReader excelReader) {
        return new StepBuilder("excelStep", jobs)
                .<ExcelRow, ExcelRow>chunk(100, tx)
                .reader(excelReader)
                .writer(chunk -> chunk.forEach(r -> log.info("excel | {} row {} | {}", r.file(), r.rowNumber(), r.cells())))
                .build();
    }
}
