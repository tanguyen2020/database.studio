//! Users & Privileges on real MariaDB servers, read through the same function the
//! app calls (`users_view_for`). MariaDB's `mysql.user` is a view without
//! `account_locked`, names its columns `User`/`Host`, and gives roles no host.
//!
//!   cargo test --test mariadb_users_integration -- --nocapture

#![recursion_limit = "256"]

use std::time::{Duration, Instant};

use database_studio_lib::commands::users_admin::users_view_for;
use database_studio_lib::connections::profile::{ConnectionProfile, Environment, SqliteMode, SshConfig};
use database_studio_lib::connections::registry::Registry;
use database_studio_lib::drivers::types::{StatementOutcome, SystemType};
use database_studio_lib::state::AppState;
use database_studio_lib::storage::Storage;
use serde_json::Value;
use testcontainers::core::IntoContainerPort;
use testcontainers::runners::AsyncRunner;
use testcontainers::{ContainerAsync, GenericImage, ImageExt};

const PASS: &str = "testpass";

fn on_big_stack<F: std::future::Future<Output = ()> + Send + 'static>(f: F) {
    let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(2).thread_stack_size(32 * 1024 * 1024).enable_all().build().unwrap();
    rt.block_on(async move {
        if let Err(e) = tokio::spawn(f).await {
            std::panic::resume_unwind(e.into_panic());
        }
    });
}

async fn start(image: &str, tag: &str) -> (ContainerAsync<GenericImage>, u16) {
    let c = GenericImage::new(image, tag)
        .with_exposed_port(3306.tcp())
        .with_env_var("MYSQL_ROOT_PASSWORD", PASS)
        .with_env_var("MYSQL_DATABASE", "d1")
        .start()
        .await
        .expect("start container (Docker must be running)");
    let port = c.get_host_port_ipv4(3306).await.unwrap();
    (c, port)
}

fn app_state(name: &str) -> AppState {
    AppState {
        storage: Storage::open(std::env::temp_dir().join(format!("ds-maria-users-{}-{name}", std::process::id()))).unwrap(),
        registry: Registry::default(),
        pubsub: Default::default(),
        kafka_stops: Default::default(),
        test_cancels: Default::default(),
        export_cancels: Default::default(),
        mcp: Default::default(),
    }
}

fn profile(id: &str, system: SystemType, port: u16, user: &str) -> ConnectionProfile {
    ConnectionProfile {
        id: id.into(),
        name: id.into(),
        system,
        host: "localhost".into(),
        port,
        database: String::new(),
        user: user.into(),
        password_enc: String::new(),
        group: String::new(),
        env: Environment::Development,
        ssh: SshConfig::default(),
        ssl: false,
        ssl_ca: String::new(),
        ssl_cert: String::new(),
        ssl_key: String::new(),
        sqlite_path: String::new(),
        sqlite_mode: SqliteMode::ReadWrite,
        mssql_auth: String::new(),
        schema_registry_url: String::new(),
        cassandra_dc: String::new(),
        cassandra_consistency: String::new(),
        cassandra_flavor: String::new(),
        admin_url: String::new(),
    }
}

async fn connect(state: &AppState, p: ConnectionProfile, password: &str) {
    let deadline = Instant::now() + Duration::from_secs(120);
    while let Err(e) = state.registry.connect(p.clone(), password.into(), String::new()).await {
        assert!(Instant::now() < deadline, "connect: {e}");
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
}

async fn run(state: &AppState, id: &str, sql: &str) -> Vec<Value> {
    match state.registry.exec_statement(id, sql.into()).await.unwrap() {
        Ok(StatementOutcome::Rows { result }) => result.rows,
        Ok(_) => Vec::new(),
        Err(e) => panic!("{sql}: {}", e.message),
    }
}

async fn view(state: &AppState, id: &str, view: &str, arg: Option<&str>) -> Vec<Value> {
    users_view_for(state, id, view, arg).await.unwrap_or_else(|e| panic!("{id}/{view}: {e}")).rows
}

fn find<'a>(rows: &'a [Value], user: &str) -> &'a Value {
    rows.iter().find(|r| r["user"] == user).unwrap_or_else(|| panic!("no {user} in {rows:?}"))
}

/// The statements are the ones `src/lib/users/mysql.ts` builds.
async fn manage_users(tag: &'static str) {
    let (_c, port) = start("mariadb", tag).await;
    let st = app_state(tag);
    connect(&st, profile("ma", SystemType::Mariadb, port, "root"), PASS).await;

    run(&st, "ma", "CREATE USER 'exporter'@'%' IDENTIFIED BY 'pw' ACCOUNT LOCK").await;
    run(&st, "ma", "CREATE ROLE 'reader'").await;
    run(&st, "ma", "GRANT SELECT ON `d1`.* TO 'reader'").await;
    run(&st, "ma", "GRANT 'reader' TO 'exporter'@'%'").await;
    run(&st, "ma", "SET DEFAULT ROLE 'reader' FOR 'exporter'@'%'").await;

    let users = view(&st, "ma", "users", None).await;
    let u = find(&users, "exporter");
    assert_eq!(u["host"], "%");
    assert_eq!(u["account_locked"], "Y", "{u}");
    assert_eq!(u["is_role"], "N");
    assert_eq!(find(&users, "root")["account_locked"], "N");
    let r = find(&users, "reader");
    assert_eq!((&r["is_role"], &r["host"]), (&"Y".into(), &"".into()));

    // the lock state follows ALTER USER
    run(&st, "ma", "ALTER USER 'exporter'@'%' ACCOUNT UNLOCK").await;
    assert_eq!(find(&view(&st, "ma", "users", None).await, "exporter")["account_locked"], "N");

    // the role: grantee spelling, membership, default role, SHOW GRANTS, drop
    let sp = view(&st, "ma", "schema_privs", None).await;
    assert!(sp.iter().any(|g| g["grantee"] == "'reader'@''" && g["table_schema"] == "d1"), "{sp:?}");
    let rm = view(&st, "ma", "roles_mapping", None).await;
    assert!(rm.iter().any(|m| m["member_user"] == "exporter" && m["member_host"] == "%" && m["role"] == "reader"), "{rm:?}");
    let dr = view(&st, "ma", "default_roles", None).await;
    assert!(dr.iter().any(|m| m["member_user"] == "exporter" && m["DEFAULT_ROLE_USER"] == "reader"), "{dr:?}");
    assert!(!view(&st, "ma", "grants_for", Some("'reader'")).await.is_empty());
    assert!(!view(&st, "ma", "grants_for", Some("'exporter'@'%'")).await.is_empty());
    run(&st, "ma", "REVOKE SELECT ON `d1`.* FROM 'reader'").await;

    // ed25519 accounts: created and re-keyed without changing the plugin
    run(&st, "ma", "INSTALL SONAME 'auth_ed25519'").await;
    run(&st, "ma", "CREATE USER 'ed'@'%' IDENTIFIED VIA ed25519 USING PASSWORD('pw')").await;
    run(&st, "ma", "ALTER USER 'ed'@'%' IDENTIFIED VIA ed25519 USING PASSWORD('new')").await;
    assert_eq!(find(&view(&st, "ma", "users", None).await, "ed")["plugin"], "ed25519");

    // an account that may read mysql.user but not global_priv still gets the list
    run(&st, "ma", "CREATE USER 'viewer'@'%' IDENTIFIED BY 'pw'").await;
    run(&st, "ma", "GRANT SELECT ON `mysql`.`user` TO 'viewer'@'%'").await;
    connect(&st, profile("low", SystemType::Mariadb, port, "viewer"), "pw").await;
    let low = view(&st, "low", "users", None).await;
    assert!(find(&low, "exporter")["account_locked"].is_null(), "unknown, not \"unlocked\"");
    // one that may read neither is told so
    connect(&st, profile("none", SystemType::Mariadb, port, "exporter"), "pw").await;
    let err = users_view_for(&st, "none", "users", None).await.unwrap_err().to_string();
    assert!(err.contains("denied"), "{err}");

    // a MySQL profile pointed at this MariaDB server
    connect(&st, profile("my", SystemType::Mysql, port, "root"), PASS).await;
    let my = view(&st, "my", "users", None).await;
    assert_eq!(find(&my, "reader")["is_role"], "Y");
    assert!(!view(&st, "my", "roles_mapping", None).await.is_empty());

    run(&st, "ma", "DROP USER 'exporter'@'%'").await;
    run(&st, "ma", "DROP ROLE 'reader'").await;
    let left = view(&st, "ma", "users", None).await;
    assert!(!left.iter().any(|r| r["user"] == "exporter" || r["user"] == "reader"));
}

#[test]
fn mariadb_10_11_users() {
    on_big_stack(manage_users("10.11"));
}

#[test]
fn mariadb_11_4_users() {
    on_big_stack(manage_users("11.4"));
}

/// Before 10.4 there is no `mysql.global_priv` (and no account locking).
#[test]
fn mariadb_10_3_users_without_global_priv() {
    on_big_stack(async {
        let (_c, port) = start("mariadb", "10.3").await;
        let st = app_state("10.3");
        connect(&st, profile("ma", SystemType::Mariadb, port, "root"), PASS).await;
        run(&st, "ma", "CREATE ROLE 'reader'").await;
        let users = view(&st, "ma", "users", None).await;
        assert!(find(&users, "root")["account_locked"].is_null());
        assert_eq!(find(&users, "reader")["is_role"], "Y");
    });
}

/// MySQL keeps its own query: no `is_role`, a real `account_locked` column.
#[test]
fn mysql_users_are_unchanged() {
    on_big_stack(async {
        let (_c, port) = start("mysql", "8").await;
        let st = app_state("mysql");
        connect(&st, profile("my", SystemType::Mysql, port, "root"), PASS).await;
        run(&st, "my", "CREATE USER 'locked'@'%' IDENTIFIED BY 'pw' ACCOUNT LOCK").await;
        let users = view(&st, "my", "users", None).await;
        let u = find(&users, "locked");
        assert_eq!((&u["account_locked"], &u["host"]), (&"Y".into(), &"%".into()));
        assert!(u.get("is_role").is_none());
    });
}
