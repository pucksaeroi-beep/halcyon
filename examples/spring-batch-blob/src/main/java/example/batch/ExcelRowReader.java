package example.batch;

import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Iterator;
import java.util.List;
import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.ss.usermodel.WorkbookFactory;
import org.springframework.batch.item.ItemReader;
import org.springframework.core.io.Resource;

/**
 * Reads the first sheet of each Excel file (.xlsx or .xls), one row at a time, skipping the header row.
 * Each item is the row's cells as text, formatted the way Excel shows them.
 * Not restartable: a failed run starts again from the first file.
 */
public class ExcelRowReader implements ItemReader<ExcelRow> {

    private final Iterator<Resource> files;
    private final DataFormatter format = new DataFormatter();
    private Resource current;
    private Iterator<Row> rows = Collections.emptyIterator();

    public ExcelRowReader(List<Resource> files) {
        this.files = files.iterator();
    }

    @Override
    public ExcelRow read() throws Exception {
        while (!rows.hasNext()) {
            if (!files.hasNext()) return null;
            current = files.next();
            // POI needs the whole workbook in memory; the stream is closed as soon as it is read
            try (InputStream in = current.getInputStream(); Workbook wb = WorkbookFactory.create(in)) {
                List<Row> all = new ArrayList<>();
                wb.getSheetAt(0).forEach(all::add);
                rows = all.iterator();
            }
            if (rows.hasNext()) rows.next(); // header
        }
        Row row = rows.next();
        List<String> cells = new ArrayList<>();
        for (int i = 0; i < Math.max(row.getLastCellNum(), 0); i++) cells.add(format.formatCellValue(row.getCell(i)));
        return new ExcelRow(current.getFilename(), row.getRowNum() + 1, cells);
    }
}
