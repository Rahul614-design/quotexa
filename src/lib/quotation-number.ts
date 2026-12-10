import { financialYear } from "@/lib/dates";

type Fmt = { quotation_number_format: string; quotation_prefix: string; quotation_seq_padding: number; next_quotation_number: number };

/** Mirrors private.format_quotation_number() in SQL, for showing a preview. */
export function previewNumber(s: Fmt, today: string) {
  const seq = String(s.next_quotation_number);
  return s.quotation_number_format
    .replaceAll("{prefix}", s.quotation_prefix)
    .replaceAll("{fy}", financialYear(today))
    .replaceAll("{yyyy}", today.slice(0, 4))
    .replaceAll("{mm}", today.slice(5, 7))
    .replaceAll("{seq}", seq.length >= s.quotation_seq_padding ? seq : seq.padStart(s.quotation_seq_padding, "0"))
    .replace(/^[/\- ]+|[/\- ]+$/g, "");
}

