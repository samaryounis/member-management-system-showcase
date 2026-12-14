import "server-only";
import { CsvParseError, parseCsvRows, type CsvRow } from "@/lib/csv";
import { formatNumber } from "@/lib/format";
import { UserFacingError } from "./result";

const MB = 1024 * 1024;

/** An uploaded CSV file → rows with their real numbers. Only UTF-8; every problem is an Arabic message for the user. */
export async function readCsvUpload(file: unknown, maxBytes: number): Promise<CsvRow[]> {
  if (!(file instanceof File) || file.size === 0) throw new UserFacingError("اختر ملف CSV");
  if (!/\.csv$/i.test(file.name)) throw new UserFacingError("الملف يجب أن يكون بصيغة CSV");
  if (file.size > maxBytes) throw new UserFacingError(`حجم الملف أكبر من ${formatNumber(maxBytes / MB)} ميجابايت`);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    text = "\0";
  }
  // A NUL character means a binary or UTF-16 file (and PostgreSQL refuses it in text).
  if (text.includes("\0")) throw new UserFacingError("الملف ليس بترميز UTF-8. احفظه من Excel بصيغة «CSV UTF-8».");
  try {
    return parseCsvRows(text);
  } catch (e) {
    if (e instanceof CsvParseError) throw new UserFacingError(e.message);
    throw e;
  }
}
