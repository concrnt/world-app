use std::{
    borrow::Cow,
    collections::BTreeMap,
    fs,
    io::{Cursor, Read},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex, OnceLock,
    },
    time::{SystemTime, UNIX_EPOCH},
};

use base64::prelude::*;
use secp256k1::{ecdsa::Signature, Message, PublicKey, Secp256k1};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{
    plugin::{Builder, TauriPlugin},
    utils::assets::{AssetKey, AssetsIter, CspHash},
    App, AppHandle, Assets, Context, Manager, Runtime,
};

const BASE_URL: &str = "https://app-releases.concrnt.world/ota";
const NATIVE: &str = env!("OTA_NATIVE");
// ota-publish.yaml が版一覧に署名する鍵(secret OTA_SIGNING_KEY)の公開鍵
const PUBLIC_KEY: &str = include_str!("../public_key.pem");

type Error = Box<dyn std::error::Error + Send + Sync>;

static STATE_LOCK: Mutex<()> = Mutex::new(());
// state.json に持つと、ダウンロード中にアプリが落ちたとき「準備中」のまま残る
static DOWNLOADING: Mutex<Option<String>> = Mutex::new(None);
static CHECK_ERROR: Mutex<Option<String>> = Mutex::new(None);
static ROLLED_BACK: AtomicBool = AtomicBool::new(false);

#[derive(Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Phase {
    #[default]
    Staged,
    Trying,
    Healthy,
}

/// release はリリースした版、beta は main に入るたびの版
#[derive(Default, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Channel {
    #[default]
    Release,
    Beta,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct State {
    enabled: bool,
    channel: Channel,
    /// None なら channel の最新版へ自動追従
    pinned: Option<String>,
    native: String,
    version: Option<String>,
    phase: Phase,
    bad: Option<String>,
    /// 版一覧を最後に取得できた時刻(unix ミリ秒)
    checked_at: Option<u64>,
}

impl Default for State {
    fn default() -> Self {
        Self {
            enabled: true,
            channel: Channel::default(),
            pinned: None,
            native: String::new(),
            version: None,
            phase: Phase::default(),
            bad: None,
            checked_at: None,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Status {
    #[serde(flatten)]
    state: State,
    downloading: Option<String>,
    check_error: Option<String>,
}

#[derive(Deserialize)]
struct Index {
    native: String,
    channel: String,
    /// 公開順(末尾が最新)
    versions: Vec<Release>,
}

#[derive(Serialize, Deserialize)]
struct Release {
    version: String,
    sha256: String,
    date: String,
}

fn root<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, tauri::Error> {
    Ok(app.path().app_data_dir()?.join("ota"))
}

fn read_state(root: &Path) -> State {
    fs::read(root.join("state.json"))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

fn write_state(root: &Path, state: &State) -> Result<(), Error> {
    fs::create_dir_all(root)?;
    fs::write(root.join("state.json"), serde_json::to_vec(state)?)?;
    Ok(())
}

async fn fetch(url: String) -> Result<Vec<u8>, Error> {
    Ok(reqwest::get(url).await?.error_for_status()?.bytes().await?.to_vec())
}

async fn fetch_index(channel: Channel) -> Result<Vec<Release>, Error> {
    let channel = match channel {
        Channel::Release => "release",
        Channel::Beta => "beta",
    };
    let manifest = fetch(format!("{BASE_URL}/{NATIVE}/{channel}.json")).await?;
    let mut signature = Signature::from_der(&fetch(format!("{BASE_URL}/{NATIVE}/{channel}.json.sig")).await?)?;
    let public_key = BASE64_STANDARD.decode(PUBLIC_KEY.lines().filter(|line| !line.starts_with("-----")).collect::<String>())?;
    // openssl は high-S の署名も出すが、libsecp256k1 は low-S しか通さない
    signature.normalize_s();
    // secp256k1 の SubjectPublicKeyInfo は先頭 23 バイトが固定のヘッダで、残りが鍵の点
    Secp256k1::verification_only().verify_ecdsa(
        &Message::from_digest(Sha256::digest(&manifest).into()),
        &signature,
        &PublicKey::from_slice(&public_key[23..])?,
    )?;
    let index: Index = serde_json::from_slice(&manifest)?;
    // 署名は正しくても、別のネイティブや別の channel 向けの一覧をこのパスに置かれると、
    // 互換性のないバンドルや main の版をリリースとして掴む
    if index.native != NATIVE || index.channel != channel {
        return Err("index is for another native build or channel".into());
    }
    Ok(index.versions)
}

/// 固定された版(無ければ最新版)が今の版と違えば落として次回起動に回す。
async fn stage<R: Runtime>(app: &AppHandle<R>) -> Result<(), Error> {
    let root = root(app)?;
    let state = read_state(&root);
    if !state.enabled {
        return Ok(());
    }
    let versions = fetch_index(state.channel).await?;
    {
        let _guard = STATE_LOCK.lock().unwrap();
        let mut state = read_state(&root);
        if state.enabled {
            state.checked_at = Some(SystemTime::now().duration_since(UNIX_EPOCH)?.as_millis() as u64);
            write_state(&root, &state)?;
        }
    }
    let target = match state.pinned {
        Some(pinned) => pinned,
        None => versions.last().ok_or("no versions published")?.version.clone(),
    };
    let current =
        state.version.filter(|_| state.native == NATIVE).unwrap_or_else(|| app.package_info().version.to_string());
    if target == current || state.bad.as_ref() == Some(&target) {
        return Ok(());
    }
    let release = versions.iter().find(|release| release.version == target).ok_or("version is not published")?;

    *DOWNLOADING.lock().unwrap() = Some(target.clone());
    let bundle = fetch(format!("{BASE_URL}/{NATIVE}/{target}.zip")).await;
    *DOWNLOADING.lock().unwrap() = None;
    let bundle = bundle?;
    if format!("{:x}", Sha256::digest(&bundle)) != release.sha256 {
        return Err("bundle hash mismatch".into());
    }
    let bundle_path = root.join(format!("{target}.zip"));
    fs::write(&bundle_path, &bundle)?;

    let _guard = STATE_LOCK.lock().unwrap();
    let mut state = read_state(&root);
    if !state.enabled {
        // ダウンロード中に OFF にされた
        let _ = fs::remove_file(bundle_path);
        return Ok(());
    }
    let previous = state.version.replace(target);
    state.native = NATIVE.to_owned();
    state.phase = Phase::Staged;
    write_state(&root, &state)?;
    if let Some(previous) = previous {
        let _ = fs::remove_file(root.join(format!("{previous}.zip")));
    }
    Ok(())
}

/// いつ確認するか(回線や間隔)は Web 側が決める。
#[tauri::command]
async fn check<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    let result = stage(&app).await.map_err(|e| e.to_string());
    *CHECK_ERROR.lock().unwrap() = result.clone().err();
    result
}

#[tauri::command]
fn get_status<R: Runtime>(app: AppHandle<R>) -> Result<Status, String> {
    Ok(Status {
        state: read_state(&root(&app).map_err(|e| e.to_string())?),
        downloading: DOWNLOADING.lock().unwrap().clone(),
        check_error: CHECK_ERROR.lock().unwrap().clone(),
    })
}

#[tauri::command]
async fn set_enabled<R: Runtime>(app: AppHandle<R>, enabled: bool) -> Result<(), String> {
    let root = root(&app).map_err(|e| e.to_string())?;
    if !enabled {
        let _guard = STATE_LOCK.lock().unwrap();
        let _ = fs::remove_dir_all(&root);
        return write_state(&root, &State { enabled: false, ..State::default() }).map_err(|e| e.to_string());
    }
    {
        let _guard = STATE_LOCK.lock().unwrap();
        let mut state = read_state(&root);
        state.enabled = true;
        state.bad = None;
        write_state(&root, &state).map_err(|e| e.to_string())?;
    }
    check(app).await
}

#[tauri::command]
async fn list_versions(channel: Channel) -> Result<Vec<Release>, String> {
    let mut versions = fetch_index(channel).await.map_err(|e| e.to_string())?;
    versions.reverse();
    Ok(versions)
}

#[tauri::command]
async fn set_pinned<R: Runtime>(app: AppHandle<R>, channel: Channel, version: Option<String>) -> Result<(), String> {
    let root = root(&app).map_err(|e| e.to_string())?;
    {
        let _guard = STATE_LOCK.lock().unwrap();
        let mut state = read_state(&root);
        state.channel = channel;
        state.pinned = version;
        state.bad = None;
        write_state(&root, &state).map_err(|e| e.to_string())?;
    }
    check(app).await
}

#[tauri::command]
fn mark_healthy<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    let root = root(&app).map_err(|e| e.to_string())?;
    let _guard = STATE_LOCK.lock().unwrap();
    let mut state = read_state(&root);
    if state.phase == Phase::Trying {
        state.phase = Phase::Healthy;
        write_state(&root, &state).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// 同梱版に戻す。呼んだ側がリロードすれば、再起動を待たずに同梱版が配られる。
#[tauri::command]
fn rollback<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    let root = root(&app).map_err(|e| e.to_string())?;
    let _guard = STATE_LOCK.lock().unwrap();
    let mut state = read_state(&root);
    if let Some(version) = state.version.take() {
        let _ = fs::remove_file(root.join(format!("{version}.zip")));
        // Staged は次回起動用にまだ動かしていない版なので、壊れていたのはそれではない
        if state.phase != Phase::Staged {
            state.bad = Some(version);
        }
        write_state(&root, &state).map_err(|e| e.to_string())?;
    }
    ROLLED_BACK.store(true, Ordering::Relaxed);
    Ok(())
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ota")
        .invoke_handler(tauri::generate_handler![
            get_status,
            list_versions,
            set_enabled,
            set_pinned,
            check,
            mark_healthy,
            rollback
        ])
        .build()
}

/// `tauri::generate_context!()` の直後、`Builder::run` の前に呼ぶ。
/// plugin の setup の時点では同梱アセットが既に AppManager へ渡っていて差し替えられない。
pub fn install<R: Runtime>(context: &mut Context<R>) {
    let embedded = context.set_assets(Box::new(EmptyAssets));
    context.set_assets(Box::new(OtaAssets { embedded, active: OnceLock::new() }));
}

fn load(path: &Path) -> Result<BTreeMap<String, Vec<u8>>, Error> {
    let mut archive = zip::ZipArchive::new(Cursor::new(fs::read(path)?))?;
    let mut assets = BTreeMap::new();
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index)?;
        if entry.is_dir() {
            continue;
        }
        let mut bytes = Vec::new();
        entry.read_to_end(&mut bytes)?;
        assets.insert(format!("/{}", entry.name()), bytes);
    }
    Ok(assets)
}

struct OtaAssets<R: Runtime> {
    embedded: Box<dyn Assets<R>>,
    active: OnceLock<BTreeMap<String, Vec<u8>>>,
}

impl<R: Runtime> OtaAssets<R> {
    fn active(&self) -> Option<&BTreeMap<String, Vec<u8>>> {
        self.active.get().filter(|_| !ROLLED_BACK.load(Ordering::Relaxed))
    }
}

// active があるときは同梱版へファイル単位でフォールバックしない。index.html だけ新しく chunk が古い、という混在を作らないため
impl<R: Runtime> Assets<R> for OtaAssets<R> {
    fn setup(&self, app: &App<R>) {
        self.embedded.setup(app);

        let Ok(root) = root(app.handle()) else { return };
        let _guard = STATE_LOCK.lock().unwrap();
        let mut state = read_state(&root);
        let Some(version) = state.version.clone().filter(|_| state.enabled) else { return };
        let bundle_path = root.join(format!("{version}.zip"));

        // Trying のまま起動してきた = 前回の起動で Web 側が mark_healthy まで辿り着けなかった
        if state.native == NATIVE && state.phase != Phase::Trying {
            if let Ok(assets) = load(&bundle_path) {
                if state.phase == Phase::Staged {
                    state.phase = Phase::Trying;
                    if write_state(&root, &state).is_err() {
                        return;
                    }
                }
                let _ = self.active.set(assets);
                return;
            }
        }

        // ストア更新でネイティブが変わっただけなら、そのバンドルが壊れていたわけではない
        if state.native == NATIVE {
            state.bad = Some(version);
        }
        state.version = None;
        let _ = fs::remove_file(bundle_path);
        let _ = write_state(&root, &state);
    }

    fn get(&self, key: &AssetKey) -> Option<Cow<'_, [u8]>> {
        match self.active() {
            Some(active) => active.get(key.as_ref()).map(|bytes| Cow::Borrowed(bytes.as_slice())),
            None => self.embedded.get(key),
        }
    }

    fn iter(&self) -> Box<AssetsIter<'_>> {
        match self.active() {
            Some(active) => Box::new(
                active.iter().map(|(key, bytes)| (Cow::Borrowed(key.as_str()), Cow::Borrowed(bytes.as_slice()))),
            ),
            None => self.embedded.iter(),
        }
    }

    fn csp_hashes(&self, html_path: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> {
        match self.active() {
            Some(_) => Box::new(std::iter::empty()),
            None => self.embedded.csp_hashes(html_path),
        }
    }
}

struct EmptyAssets;

impl<R: Runtime> Assets<R> for EmptyAssets {
    fn get(&self, _key: &AssetKey) -> Option<Cow<'_, [u8]>> {
        None
    }

    fn iter(&self) -> Box<AssetsIter<'_>> {
        Box::new(std::iter::empty())
    }

    fn csp_hashes(&self, _html_path: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> {
        Box::new(std::iter::empty())
    }
}
