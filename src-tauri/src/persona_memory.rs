//! Per-persona relationship memory Markdown. IDs become file names only after
//! strict validation; writes use the same atomic temp-file pattern as profile.rs.
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use tauri::Manager;

const DIR_NAME: &str = "persona-memories";

fn validate_id(id: &str) -> Result<(), String> {
    if id.is_empty()
        || id.len() > 80
        || !id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return Err("Invalid persona memory id".into());
    }
    Ok(())
}

fn memory_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|error| error.to_string())?
        .join(DIR_NAME);
    fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
    Ok(dir)
}

fn memory_path(app: &tauri::AppHandle, id: &str) -> Result<PathBuf, String> {
    validate_id(id)?;
    Ok(memory_dir(app)?.join(format!("{id}.md")))
}

#[tauri::command]
pub fn read_persona_memory(
    app: tauri::AppHandle,
    id: String,
) -> Result<Option<String>, String> {
    let path = memory_path(&app, &id)?;
    match fs::read_to_string(path) {
        Ok(content) => Ok(Some(content)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
pub fn write_persona_memory(
    app: tauri::AppHandle,
    id: String,
    content: String,
) -> Result<(), String> {
    let path = memory_path(&app, &id)?;
    let temp = path.with_extension("md.tmp");
    {
        let mut file = fs::File::create(&temp).map_err(|error| error.to_string())?;
        file.write_all(content.as_bytes())
            .map_err(|error| error.to_string())?;
        file.sync_all().map_err(|error| error.to_string())?;
    }
    fs::rename(temp, path).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn delete_persona_memory(app: tauri::AppHandle, id: String) -> Result<(), String> {
    let path = memory_path(&app, &id)?;
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
pub fn list_persona_memory_ids(app: tauri::AppHandle) -> Result<Vec<String>, String> {
    let mut ids = Vec::new();
    for entry in fs::read_dir(memory_dir(&app)?).map_err(|error| error.to_string())? {
        let entry = entry.map_err(|error| error.to_string())?;
        let path = entry.path();
        if path.extension().and_then(|value| value.to_str()) != Some("md") {
            continue;
        }
        if let Some(id) = path.file_stem().and_then(|value| value.to_str()) {
            if validate_id(id).is_ok() {
                ids.push(id.to_string());
            }
        }
    }
    ids.sort();
    Ok(ids)
}
