use std::process::Command;

const COMMANDS: &[&str] = &["get_status", "list_versions", "set_enabled", "set_pinned", "check", "mark_healthy", "rollback"];

fn main() {
    // Web バンドルが前提にするネイティブ側(command・plugin・capability)の同一性を、src-tauri と plugins の tree で表す。
    // release.yaml の publish-ota が同じ値のディレクトリへバンドルを置く
    let trees = Command::new("git")
        .args(["rev-parse", "HEAD:src-tauri", "HEAD:plugins"])
        .output()
        .unwrap();
    assert!(trees.status.success());
    let native = String::from_utf8(trees.stdout).unwrap().split_whitespace().collect::<Vec<_>>().join("-");
    println!("cargo:rustc-env=OTA_NATIVE={native}");
    println!("cargo:rerun-if-changed=../../.git/logs/HEAD");

    tauri_plugin::Builder::new(COMMANDS).build();
}
