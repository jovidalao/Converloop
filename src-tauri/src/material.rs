use base64::Engine;

const MAX_PDF_BYTES: usize = 20 * 1024 * 1024;
const MAX_TEXT_CHARS: usize = 120_000;

#[tauri::command]
pub fn extract_pdf_text(content_base64: String) -> Result<String, String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(content_base64)
        .map_err(|e| format!("Invalid PDF data: {e}"))?;
    if bytes.len() > MAX_PDF_BYTES {
        return Err("PDF is larger than the 20 MB local extraction limit".to_string());
    }
    let text = pdf_extract::extract_text_from_mem(&bytes)
        .map_err(|e| format!("Could not extract text from PDF: {e}"))?;
    Ok(text.chars().take(MAX_TEXT_CHARS).collect())
}
