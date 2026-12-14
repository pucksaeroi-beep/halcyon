package example.batch;

import java.util.List;

/** One Excel row: the file it came from, its row number as Excel shows it, and its cells as text. */
public record ExcelRow(String file, int rowNumber, List<String> cells) {}
