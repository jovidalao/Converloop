use serde::Deserialize;
use serde_json::{Map, Value};
use sqlx::{Row, Sqlite, SqlitePool, Transaction};
use std::collections::HashSet;
use tauri::State;
use tauri_plugin_sql::{DbInstances, DbPool};

const DATABASE_URL: &str = "sqlite:lang-agent.db";

const RESTORABLE_TABLES: &[&str] = &[
    "mastery_item",
    "mastery_event",
    "conversation",
    "turn",
    "learning_agent",
    "turn_annotation",
    "memory_proposal",
    "agent_job",
    "learning_project",
    "app_state",
    "can_do_goal",
];

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreTable {
    name: String,
    rows: Vec<Map<String, Value>>,
}

fn quote_identifier(identifier: &str) -> String {
    format!("\"{}\"", identifier.replace('"', "\"\""))
}

fn snake_case(name: &str) -> String {
    let mut output = String::with_capacity(name.len() + 4);
    for character in name.chars() {
        if character.is_ascii_uppercase() {
            output.push('_');
            output.push(character.to_ascii_lowercase());
        } else {
            output.push(character);
        }
    }
    output
}

async fn table_columns(
    transaction: &mut Transaction<'_, Sqlite>,
    table: &str,
) -> Result<HashSet<String>, String> {
    let sql = format!("PRAGMA table_info({})", quote_identifier(table));
    let rows = sqlx::query(&sql)
        .fetch_all(&mut **transaction)
        .await
        .map_err(|error| format!("could not inspect {table}: {error}"))?;
    let mut columns = HashSet::new();
    for row in rows {
        let name: String = row
            .try_get("name")
            .map_err(|error| format!("could not read {table} columns: {error}"))?;
        columns.insert(name);
    }
    if columns.is_empty() {
        return Err(format!("restore table does not exist: {table}"));
    }
    Ok(columns)
}

async fn insert_row(
    transaction: &mut Transaction<'_, Sqlite>,
    table: &str,
    allowed_columns: &HashSet<String>,
    row: &Map<String, Value>,
) -> Result<(), String> {
    // Native backup rows use Drizzle's camelCase property names. Intersect
    // them with the live schema so optional future extension fields remain
    // safely ignorable, just as they are for the portable envelope.
    let values: Vec<(String, &Value)> = row
        .iter()
        .filter_map(|(name, value)| {
            let column = snake_case(name);
            allowed_columns.contains(&column).then_some((column, value))
        })
        .collect();
    if values.is_empty() {
        return Err(format!("restore row for {table} has no recognized columns"));
    }

    let columns = values
        .iter()
        .map(|(name, _)| quote_identifier(name))
        .collect::<Vec<_>>()
        .join(", ");
    let placeholders = std::iter::repeat_n("?", values.len())
        .collect::<Vec<_>>()
        .join(", ");
    let sql = format!(
        "INSERT INTO {} ({columns}) VALUES ({placeholders})",
        quote_identifier(table)
    );
    let mut query = sqlx::query(&sql);
    for (_, value) in values {
        query = match value {
            Value::Null => query.bind(Option::<String>::None),
            Value::Bool(value) => query.bind(i64::from(*value)),
            Value::Number(value) => {
                if let Some(integer) = value.as_i64() {
                    query.bind(integer)
                } else if let Some(unsigned) = value.as_u64() {
                    let integer = i64::try_from(unsigned)
                        .map_err(|_| format!("integer is too large in {table}"))?;
                    query.bind(integer)
                } else if let Some(float) = value.as_f64() {
                    query.bind(float)
                } else {
                    return Err(format!("invalid number in {table}"));
                }
            }
            Value::String(value) => query.bind(value),
            Value::Array(_) | Value::Object(_) => {
                return Err(format!("nested JSON is not a database value in {table}"));
            }
        };
    }
    query
        .execute(&mut **transaction)
        .await
        .map_err(|error| format!("could not restore {table}: {error}"))?;
    Ok(())
}

async fn restore_in_pool_with_tables(
    pool: &SqlitePool,
    plan: &[RestoreTable],
    restorable_tables: &[&str],
) -> Result<(), String> {
    let allowed_tables: HashSet<&str> = restorable_tables.iter().copied().collect();
    let mut seen = HashSet::new();
    for entry in plan {
        if !allowed_tables.contains(entry.name.as_str()) || !seen.insert(entry.name.as_str()) {
            return Err(format!("invalid restore table: {}", entry.name));
        }
    }

    let mut transaction = pool
        .begin()
        .await
        .map_err(|error| format!("could not begin backup restore: {error}"))?;
    for entry in plan {
        let columns = table_columns(&mut transaction, &entry.name).await?;
        let delete_sql = format!("DELETE FROM {}", quote_identifier(&entry.name));
        sqlx::query(&delete_sql)
            .execute(&mut *transaction)
            .await
            .map_err(|error| format!("could not clear {}: {error}", entry.name))?;
        for row in &entry.rows {
            insert_row(&mut transaction, &entry.name, &columns, row).await?;
        }
    }
    transaction
        .commit()
        .await
        .map_err(|error| format!("could not commit backup restore: {error}"))
}

async fn restore_in_pool(pool: &SqlitePool, plan: &[RestoreTable]) -> Result<(), String> {
    restore_in_pool_with_tables(pool, plan, RESTORABLE_TABLES).await
}

#[tauri::command]
pub async fn restore_backup_tables(
    db_instances: State<'_, DbInstances>,
    plan: Vec<RestoreTable>,
) -> Result<(), String> {
    let instances = db_instances.0.read().await;
    let pool = match instances.get(DATABASE_URL) {
        Some(DbPool::Sqlite(pool)) => pool.clone(),
        _ => return Err("learning database is not loaded".to_string()),
    };
    drop(instances);
    restore_in_pool(&pool, &plan).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn failed_restore_rolls_back_every_table() {
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap()
            .block_on(async {
                let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
                sqlx::query("CREATE TABLE first (id TEXT PRIMARY KEY, value TEXT NOT NULL)")
                    .execute(&pool)
                    .await
                    .unwrap();
                sqlx::query("CREATE TABLE second (id TEXT PRIMARY KEY, value TEXT NOT NULL)")
                    .execute(&pool)
                    .await
                    .unwrap();
                sqlx::query("INSERT INTO first VALUES ('old-first', 'kept')")
                    .execute(&pool)
                    .await
                    .unwrap();
                sqlx::query("INSERT INTO second VALUES ('old-second', 'kept')")
                    .execute(&pool)
                    .await
                    .unwrap();

                let row = |value: Value| value.as_object().unwrap().clone();
                let plan = vec![
                    RestoreTable {
                        name: "first".to_string(),
                        rows: vec![row(json!({ "id": "new-first", "value": "new" }))],
                    },
                    RestoreTable {
                        name: "second".to_string(),
                        rows: vec![
                            row(json!({ "id": "duplicate", "value": "one" })),
                            row(json!({ "id": "duplicate", "value": "two" })),
                        ],
                    },
                ];
                assert!(
                    restore_in_pool_with_tables(&pool, &plan, &["first", "second"])
                        .await
                        .is_err()
                );

                let first: String = sqlx::query_scalar("SELECT id FROM first")
                    .fetch_one(&pool)
                    .await
                    .unwrap();
                let second: String = sqlx::query_scalar("SELECT id FROM second")
                    .fetch_one(&pool)
                    .await
                    .unwrap();
                assert_eq!(first, "old-first");
                assert_eq!(second, "old-second");
            });
    }
}
