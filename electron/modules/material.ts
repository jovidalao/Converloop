import type { CommandArgs } from "../ipc";

// PDF text extraction for imported learning material, replacing the pdf-extract
// Rust crate with pdfjs-dist. Only the text layer is read: no rendering, no fonts
// and no canvas, so the parse stays cheap and has no native dependency.

const MAX_PDF_BYTES = 20 * 1024 * 1024;
const MAX_TEXT_CHARS = 120_000;

type PdfjsModule = typeof import("pdfjs-dist/legacy/build/pdf.mjs");

// Loaded on first use: importing pdf.js costs more than most sessions ever need.
let pdfjs: Promise<PdfjsModule> | null = null;

function loadPdfjs(): Promise<PdfjsModule> {
  pdfjs ??= import("pdfjs-dist/legacy/build/pdf.mjs");
  return pdfjs;
}

async function extractText(data: Uint8Array): Promise<string> {
  const { getDocument } = await loadPdfjs();
  const task = getDocument({
    data,
    // A PDF is untrusted input, and only its text layer is wanted: keep pdf.js
    // from loading fonts or reaching for any external resource.
    useSystemFonts: false,
    disableFontFace: true,
  });
  const document = await task.promise;
  try {
    const pages: string[] = [];
    let length = 0;
    for (let index = 1; index <= document.numPages; index += 1) {
      const page = await document.getPage(index);
      const content = await page.getTextContent();
      const text = content.items
        .map((item) => ("str" in item ? item.str : ""))
        .join(" ");
      page.cleanup();
      pages.push(text);
      length += text.length;
      // Stop early once past the cap rather than parsing a whole book to
      // throw most of it away.
      if (length >= MAX_TEXT_CHARS) break;
    }
    return pages.join("\n");
  } finally {
    // Destroying the loading task tears down the worker and its buffers; a
    // long session must not accumulate one per imported document.
    await task.destroy();
  }
}

export const materialCommands = {
  extract_pdf_text: async (args: CommandArgs) => {
    let bytes: Buffer;
    try {
      bytes = Buffer.from(String(args.contentBase64 ?? ""), "base64");
    } catch (error) {
      throw new Error(`Invalid PDF data: ${String(error)}`);
    }
    if (bytes.length > MAX_PDF_BYTES) {
      throw new Error("PDF is larger than the 20 MB local extraction limit");
    }
    try {
      const text = await extractText(new Uint8Array(bytes));
      return text.slice(0, MAX_TEXT_CHARS);
    } catch (error) {
      throw new Error(
        `Could not extract text from PDF: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  },
};
