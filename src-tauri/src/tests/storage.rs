use super::*;

fn temp_test_dir(tag: &str) -> PathBuf {
    let seq = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let dir = std::env::temp_dir().join(format!(
        "toowey_storage_test_{tag}_{}_{seq}",
        std::process::id()
    ));
    let _ = std::fs::create_dir_all(&dir);
    dir
}

#[test]
fn write_atomic_creates_overwrites_and_leaves_no_tmp() {
    let dir = temp_test_dir("atomic");
    let target = dir.join("presets.json");

    write_atomic(&target, r#"{"v":1}"#).unwrap();
    assert_eq!(std::fs::read_to_string(&target).unwrap(), r#"{"v":1}"#);

    write_atomic(&target, r#"{"v":2}"#).unwrap();
    assert_eq!(std::fs::read_to_string(&target).unwrap(), r#"{"v":2}"#);

    let entries: Vec<String> = std::fs::read_dir(&dir)
        .unwrap()
        .filter_map(|e| e.ok())
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .collect();
    assert_eq!(entries, vec!["presets.json".to_string()]);

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn read_with_legacy_fallback_prefers_primary_and_handles_missing() {
    let dir = temp_test_dir("fallback");
    let unique_name = format!("nonexistent_test_{}.json", std::process::id());
    assert_eq!(read_with_legacy_fallback(&dir, &unique_name).unwrap(), None);

    write_atomic(&dir.join(&unique_name), "primary-data").unwrap();
    assert_eq!(
        read_with_legacy_fallback(&dir, &unique_name).unwrap(),
        Some("primary-data".to_string())
    );

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn save_presets_rejects_invalid_json_and_keeps_the_existing_file() {
    let dir = temp_test_dir("presets");
    save_presets_json(&dir, "[null,1]").unwrap();
    assert!(save_presets_json(&dir, "[null,").is_err());
    assert!(save_presets_json(&dir, "").is_err());
    assert_eq!(
        std::fs::read_to_string(dir.join("presets.json")).unwrap(),
        "[null,1]"
    );

    let _ = std::fs::remove_dir_all(&dir);
}
