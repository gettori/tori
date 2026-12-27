mod account_commands;
mod accounts;
mod agent_config;
mod agent_lines;
mod agent_plugins;
mod agents;
mod app_menu;
mod artifacts;
mod askpass;
mod attached_folder;
mod attachments;
mod attempts;
mod auth;
mod autopilot;
mod backstop;
mod base_layout;
mod blame;
mod blind_edit;
mod browser_host;
mod catalog_probe;
mod chat;
mod chat_requests;
mod chats;
mod checkpoint;
mod claude_memory;
mod claude_permissions;
mod claude_plugins;
mod cli;
mod config;
mod conflict;
mod convert;
mod crash;
mod credential;
mod dap;
mod desk;
mod digest;
mod dragboard;
mod editorconfig;
mod env;
mod exec;
pub mod forge;
mod format;
mod fs;
mod git;
mod git_health;
mod health;
mod hooks;
mod hot_exit;
mod icons;
mod install;
mod issues;
mod launch;
mod local_history;
mod lsp;
mod mcp;
mod model;
mod needs_you_log;
mod onboarding;
mod operation_watch;
mod owned_state;
pub mod packs;
pub mod palette;
mod patch;
#[cfg(test)]
mod perf_budgets;
mod ports;
mod presence;
mod project_config;
mod project_order;
mod provenance;
mod pty;
mod radar;
mod read_grants;
mod rescue;
mod review;
mod review_rule;
mod root_scan;
mod rpc;
mod run;
mod scratch;
mod search;
mod second_opinion;
mod secret_watch;
mod session_issues;
mod session_links;
mod session_spawners;
mod sessions;
mod settings;
mod setup;
mod shared;
mod shell_path;
mod side_chats;
mod sidebar_order;
mod sound;
mod space_move;
mod speech;
mod submodule;
mod themes;
mod topic_home;
mod topics;
mod trace;
mod trust;
mod ui;
mod unattended;
mod unit_home;
mod unit_origins;
mod update;
mod usage_probe;
mod usage_snapshot;
mod usage_token;
mod verification;
mod web_setup;
mod workspace_settings;
mod worktree;
mod worktree_cleanup;

use chat::host::ChatState;
use config::{ConfigWatch, ProjectIndex, RootWatch};
use dap::DapState;
use fs::FsWatch;
use lsp::LspState;
use presence::TrayState;
use pty::PtyState;
use sessions::{SessionIndex, SessionWatch, TouchedIndex};
use settings::SettingsWatch;
use std::sync::Mutex;
use tauri::menu::Menu;
use tauri::tray::{TrayIcon, TrayIconBuilder};
use tauri::{Emitter, Manager};

// Built here rather than from tauri.conf.json (`create: false`) only to take
// new-window requests: an artifact's sandboxed frame opens links through them,
// and a window.open nobody handles does nothing at all.
fn build_main_window(app: &tauri::App) -> tauri::Result<()> {
    let config = app
        .config()
        .app
        .windows
        .first()
        .cloned()
        .ok_or(tauri::Error::WindowNotFound)?;
    let opener = app.handle().clone();
    tauri::WebviewWindowBuilder::from_config(app.handle(), &config)?
        .on_new_window(move |url, _| {
            if matches!(url.scheme(), "http" | "https") {
                use tauri_plugin_opener::OpenerExt;
                if let Err(e) = opener.opener().open_url(url.as_str(), None::<&str>) {
                    eprintln!("tori: could not open {url}: {e}");
                }
            }
            tauri::webview::NewWindowResponse::Deny
        })
        .build()?;
    Ok(())
}

/// Builds the menu-bar tray icon. Split out of `.setup()` so its failure path
/// can be handled the same non-fatal way as the askpass bridge, without a
/// panic-on-missing-icon or a `?` that would abort the whole app.
fn build_tray(app: &tauri::App) -> Result<TrayIcon, Box<dyn std::error::Error>> {
    // A template image (black on transparent), not the app icon: macOS paints
    // it black or white to match the menu bar and dims it when the bar is
    // inactive, which the coloured mark would never do.
    let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png"))?;
    let empty_menu = Menu::new(app)?;
    let tray = TrayIconBuilder::new()
        .icon(icon)
        .icon_as_template(true)
        .menu(&empty_menu)
        .tooltip("Tori")
        .build(app)?;
    Ok(tray)
}

/// WebKit's text checking is a user default, not a menu item or an element
/// attribute: continuous spell check on, and the smart dash, quote and text
/// substitutions off, since `--` and straight quotes are what a prompt means.
/// Grammar off too: spelling is the only check a prompt wants.
#[cfg(target_os = "macos")]
fn set_webkit_text_defaults() {
    use objc2_foundation::{NSString, NSUserDefaults};
    let defaults = NSUserDefaults::standardUserDefaults();
    for (key, on) in [
        ("WebContinuousSpellCheckingEnabled", true),
        ("WebGrammarCheckingEnabled", false),
        ("WebAutomaticDashSubstitutionEnabled", false),
        ("WebAutomaticQuoteSubstitutionEnabled", false),
        ("WebAutomaticTextReplacementEnabled", false),
    ] {
        defaults.setBool_forKey(on, &NSString::from_str(key));
    }
}

/// macOS 26 draws a plain `.icns` shrunk onto a system tile, in the Dock and in
/// Finder alike. An icon set on the running app is drawn as-is (VLC's bare cone
/// is this call), and Tauri makes it only in dev, so the release build repeats it.
#[cfg(target_os = "macos")]
fn set_dock_icon() {
    use objc2::{AllocAnyThread, MainThreadMarker};
    use objc2_app_kit::{NSApplication, NSImage};
    use objc2_foundation::NSData;
    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    let data = NSData::with_bytes(include_bytes!("../icons/icon.icns"));
    if let Some(icon) = NSImage::initWithData(NSImage::alloc(), &data) {
        unsafe { NSApplication::sharedApplication(mtm).setApplicationIconImage(Some(&icon)) };
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Same-binary re-exec as the askpass helper: git/ssh invoke this exe with the
    // socket marker env set. Detect it and run the stdout-answer-only helper path
    // *before* any Tauri/AppKit init, then exit. The app's own process never has
    // the marker (it is set only on the git child command).
    if credential::is_helper() {
        // Before the askpass check, not after: git runs its credential helper
        // with the whole environment of the op, askpass markers included, so
        // the argv marker is the only thing telling the two modes apart.
        std::process::exit(credential::run_helper());
    }

    // Ahead of the env markers, which a `tori` run from a git hook inherits.
    if cli::is_cli() {
        std::process::exit(cli::run());
    }

    if askpass::is_helper() {
        std::process::exit(askpass::run_helper());
    }

    // Same re-exec trick for the chat approval hook: `claude` runs this binary
    // as its `PreToolUse` hook with the socket markers set inline on the command
    // string. Checked before any Tauri/AppKit init, because this path runs on
    // every single tool call and must stay cheap.
    if chat::approval::is_helper() {
        std::process::exit(chat::approval::run_helper());
    }
    if hooks::is_shell_helper() {
        std::process::exit(hooks::run_shell_helper());
    }

    // Before the builder, so a panic in setup is on disk too.
    crash::install();

    // Before the builder: the invoke wrapper and `trace_config` both read the
    // flag, and the frontend asks for it on its first frame.
    trace::init();

    // Before anything reads a pack or starts the themes watcher, which would
    // create the new folder under a move still in progress.
    packs::migrate::run();

    // The persistent domain, written before the webview exists: WebKit reads
    // these once, at its first text-checker use, and registers its own
    // defaults underneath, so a registration-domain write would lose.
    #[cfg(target_os = "macos")]
    set_webkit_text_defaults();

    tauri::Builder::default()
        .register_uri_scheme_protocol(artifacts::SCHEME, |_, request| {
            artifacts::respond(artifacts::Store::shared(), request.uri().path())
        })
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_deep_link::init())
        // The red button only hides the window, and speech plays from this
        // process, so a reply being read would carry on with nothing left on
        // screen to stop it.
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                speech::stop(window.app_handle());
            }
        })
        .setup(|app| {
            build_main_window(app)?;
            // The traffic lights are the system's own. They used to be hidden here
            // so the web layer could draw three smaller dots, which cost every
            // behaviour AppKit attaches to the real buttons: the Move & Resize /
            // Fill & Arrange tiling menu on hover, the option-click variants
            // (close all, minimize all, zoom), the hover glyphs, the dimming that
            // says which window is focused, and the accessibility affordances.
            // None of that is reachable from the web layer, so the buttons stay
            // native and `trafficLightPosition` in tauri.conf.json places them.
            // The topbar reserves their space (WindowControls) and is pinned to a
            // fixed height, since that inset is a constant the UI scale must not
            // move out from under.

            // Start the askpass credential bridge: a private Unix socket whose
            // prompts fan out to the frontend as `askpass://prompt`. If it fails
            // to bind, the app still runs (network git ops just can't prompt).
            let emit_handle = app.handle().clone();
            match askpass::start(Box::new(move |ev| {
                let _ = emit_handle.emit("askpass://prompt", ev);
            })) {
                Ok(inner) => {
                    credential::adopt(inner.sock_path(), inner.credential_token());
                    git::install_signing_bridge(inner.clone());
                    app.manage(askpass::AskpassState(inner));
                }
                Err(e) => eprintln!("tori: askpass bridge failed to start: {e}"),
            }

            // The scope's `$HOME/**` never matches a dot directory, so this build's
            // own attachments and chats (`~/.config/tori-dev` in a debug build) are
            // granted by path, or every pasted picture draws as a broken image.
            if let Err(e) = app.asset_protocol_scope().allow_directory(attachments::dir(), true) {
                eprintln!("tori: could not open the attachments to the webview: {e}");
            }
            if let Err(e) = app.asset_protocol_scope().allow_directory(chats::root(), true) {
                eprintln!("tori: could not open the chats to the webview: {e}");
            }

            app.manage(packs::link::Pending::default());
            packs::link::watch(app.handle());

            setup::set_publisher(app.handle().clone());
            submodule::set_cloner(app.handle().clone());
            run::at_launch();

            app.manage(rpc::start(app.handle().clone()));
            rpc::attached::watch(app.handle().clone());

            // Menu-bar tray (Finding F3/presence): starts empty (no sessions
            // yet at launch) - the frontend calls `update_tray` once presence
            // state exists.
            // Non-fatal like the askpass bridge above: a tray is a presence
            // nice-to-have, not something a startup failure should take the
            // whole app down over.
            #[cfg(target_os = "macos")]
            if let Err(e) = app_menu::install(app.handle()) {
                eprintln!("tori: Cmd+Q quits without asking: {e}");
            }

            app.on_menu_event(|app, event| app_menu::route(app, event.id().as_ref()));

            match build_tray(app) {
                Ok(tray) => {
                    app.manage(TrayState(Mutex::new(tray)));
                }
                Err(e) => eprintln!("tori: tray icon failed to start: {e}"),
            }

            // Sweep leftover claude hook-status files (Phase 3): a stale
            // marker from a crashed or hook-less-resumed session must not
            // pin a dot at a status that no longer reflects reality. Cheap
            // no-op when hooks-status is empty/missing.
            let session_index = app.state::<SessionIndex>();
            hooks::prune_stale(|| sessions::all_sessions(&session_index));

            // At launch, not at the first gated open: a repo cloned between the
            // two would otherwise be swept into the seed and start trusted.
            trust::seed();

            // A command tab takes its PATH from this without waiting, so the
            // probe has to have started before the first one opens.
            std::thread::spawn(|| {
                env::login_path();
            });

            std::thread::spawn(account_commands::sync_quietly);
            std::thread::spawn(worktree::sweep_trash);
            std::thread::spawn(rescue::sweep);

            // Install the keychain store and restore the forge credential.
            // Non-fatal like the askpass bridge and the tray above: a keychain
            // that will not open should leave Tori signed out, not stop it
            // starting.
            forge::commands::restore_at_startup(settings::get_settings().forge.enabled);

            // Tori's git config file names this binary, which may have moved
            // since it was written.
            std::thread::spawn(forge::commands::resync_global_config);

            forge::identity::install(app.state::<ProjectIndex>().inner().clone());
            forge::identity::reconcile_soon();

            Ok(())
        })
        .manage(forge::commands::DeviceFlowState::default())
        .manage(PtyState::default())
        .manage(ChatState::default())
        .manage(ConfigWatch::default())
        .manage(ProjectIndex::default())
        .manage(RootWatch::default())
        .manage(operation_watch::OperationWatch::default())
        .manage(FsWatch::default())
        .manage(DapState::default())
        .manage(LspState::default())
        .manage(SessionIndex::default())
        .manage(SessionWatch::default())
        .manage(TouchedIndex::default())
        .manage(SettingsWatch::default())
        .manage(speech::SpeechState::default())
        .manage(themes::ThemesWatch::default())
        .invoke_handler(trace::traced(tauri::generate_handler![
            pty::pty_spawn,
            pty::pty_write,
            pty::pty_resize,
            pty::pty_kill,
            pty::pty_live_ids,
            pty::pty_busy_ids,
            pty::pty_ack,
            chat::commands::chat_spawn,
            chat::commands::chat_live_sessions,
            attachments::store_attachment,
            attachments::attachments_dir,
            catalog_probe::model_catalogs,
            catalog_probe::refresh_model_catalog,
            catalog_probe::record_live_catalog,
            usage_snapshot::usage_snapshot_load,
            usage_snapshot::usage_snapshot_save,
            usage_probe::usage_probe_codex,
            usage_token::usage_token_claude,
            attempts::create_attempt,
            attempts::promote_attempt,
            attempts::list_project_attempts,
            topics::commands::list_topics,
            topics::commands::create_topic,
            topics::commands::retry_member,
            topics::commands::add_member,
            topics::commands::promote_member,
            topics::commands::demote_member,
            topics::commands::relocate_member,
            topics::commands::remove_member,
            topics::commands::reorder_members,
            topics::commands::rename_member,
            topics::commands::rename_topic,
            topics::commands::set_topic_space,
            topics::commands::set_topic_issue,
            topics::commands::delete_topic,
            topics::commands::probe_topic_branch,
            topics::commands::check_moved_worktree,
            chat::commands::chat_send,
            chat::commands::chat_steer,
            chat::commands::chat_queue_load,
            chat::commands::chat_queue_save,
            chat::commands::stash_list,
            chat::commands::stash_push,
            chat::commands::stash_take,
            chat::commands::stash_discard,
            chat::commands::chat_interrupt,
            chat::commands::chat_send_held,
            chat::commands::chat_set_visible,
            chat::commands::chat_respond_permission,
            chat::commands::chat_answer_question,
            chat::commands::chat_waiting,
            chat::commands::chat_set_mode,
            chat::commands::chat_mcp,
            chat::commands::chat_grant_dir,
            chat::commands::chat_reload_plugins,
            chat::commands::chat_export_markdown,
            chat::side::chat_side_agents,
            chat::commands::chat_set_model,
            chat::commands::chat_set_config_option,
            chat::commands::chat_close,
            chat::commands::chat_detach,
            chat::commands::chat_tool_diff,
            chat::commands::chat_tool_output,
            chat::commands::chat_session_diff,
            chat::commands::chat_revert_tool_hunk,
            chat::commands::chat_mcp_list,
            chat::commands::chat_mcp_add,
            chat::commands::chat_mcp_remove,
            chat::commands::chat_usage_totals,
            chat::commands::usage_spend,
            chat::commands::chat_prompt_count,
            chat::commands::chat_session_detail,
            chat::commands::chat_history,
            chat::commands::chat_history_page,
            chat::commands::session_secrets,
            chat::commands::session_verification,
            review::review_inbox,
            review::review_mark,
            rpc::permissions::permissions_pending,
            rpc::permissions::permissions_allow_group,
            rpc::permissions::permissions_deny,
            needs_you_log::needs_you_list,
            needs_you_log::needs_you_seen,
            digest::digest_list,
            digest::digest_looked,
            digest::digest_limit_resumed,
            second_opinion::second_opinion_reviewers,
            second_opinion::second_opinion_running,
            second_opinion::second_opinion_list,
            second_opinion::second_opinion_set_status,
            second_opinion::second_opinion_run,
            project_order::project_order_read,
            project_order::project_order_write,
            sidebar_order::sidebar_order_read,
            sidebar_order::sidebar_order_write,
            config::groups::set_project_groups,
            verification::verification_commands,
            verification::verification_defaults,
            chat::commands::chat_mark_turn,
            chat::commands::chat_take_interrupted_turn,
            chat::commands::chat_orphans,
            chat::commands::chat_terminate_orphan,
            config::get_config,
            config::project_of_folder,
            config::list_branches,
            config::list_remote_branches,
            config::repo_default_branch,
            config::config_watch_start,
            config::pick_folder,
            config::set_root,
            config::remove_root,
            config::hide_spaces,
            config::make_base_folder,
            config::add_space,
            config::set_project_icon,
            config::set_project_icon_file,
            icons::pick_icon_file,
            config::set_space_meta,
            config::set_global_meta,
            attached_folder::inspect_folder,
            root_scan::scan_root,
            space_move::move_into_space,
            space_move::move_check,
            space_move::move_journal,
            space_move::resume_moves,
            attached_folder::attach_folder,
            attached_folder::detach_folder,
            attached_folder::relocate_attached_folder,
            config::set_space_order,
            config::add_folder,
            config::delete_space,
            config::remove_folder,
            config::remove_project,
            config::space_delete_preview,
            config::project_delete_preview,
            config::rediscover,
            config::roots_watch_start,
            operation_watch::operation_watch_start,
            rescue::rescue_list,
            rescue::rescue_counts,
            rescue::rescue_restore,
            config::cleanup_incomplete,
            config::seed_attached,
            config::attach_branch,
            config::new_branch,
            config::detach_branch,
            config::delete_branch,
            config::attach_remote_branch,
            format::format_document,
            format::formatter_health,
            fs::fs_read_dir,
            fs::fs_read_dir_compact,
            fs::fs_read_file,
            fs::fs_write_file,
            fs::file_exists,
            fs::fs_is_text,
            fs::fs_is_dir,
            dragboard::drag_paths,
            fs::fs_mtime_ms,
            fs::fs_file_size,
            editorconfig::editorconfig_indent,
            fs::fs_write_files,
            fs::fs_mkdir,
            fs::fs_delete,
            fs::fs_rename,
            fs::fs_copy,
            fs::list_project_files,
            fs::fs_watch_start,
            fs::fs_watch_set,
            search::grep_project,
            search::preview_replace,
            search::replace_in_files,
            search::apply_line_edits,
            git::git_status,
            submodule::git_submodules,
            submodule::git_submodule_init,
            submodule::git_submodule_pointer,
            submodule::git_submodule_reset_pointer,
            submodule::git_submodule_branch_suggestion,
            submodule::git_submodule_attach_branch,
            submodule::git_submodule_push,
            git::git_diff_file,
            git::git_diff_text,
            git::git_apply_hunks,
            git::git_apply_lines,
            git::git_file_slice,
            git::git_blob_slice,
            git::git_blob_sizes,
            git::git_fetch_pr_head,
            git::git_stage,
            git::git_unstage,
            git::git_commit,
            git::git_head_message,
            git::git_log,
            git::git_branch_paths,
            git::git_worktree_stat,
            shared::shared_overview,
            shared::shared_drift,
            shared::shared_link,
            shared::shared_plan,
            shared::shared_add,
            shared::shared_keep_in,
            shared::shared_remove,
            shared::shared_unlink,
            git::git_head_sha,
            git::git_base_offset,
            blame::git_blame,
            agent_lines::agent_lines,
            provenance::diff_provenance,
            provenance::checkpoint_provenance,
            provenance::pr_provenance,
            provenance::ask_why_reply,
            conflict::git_conflict_stages,
            conflict::git_conflict_op,
            conflict::git_conflict_sides,
            conflict::git_conflict_resolve,
            git::git_commit_detail,
            git::git_commit_file_diff,
            git::git_checkout,
            git::git_init,
            git::bare_init,
            convert::commands::conversion_preview,
            convert::commands::convert_to_worktree_layout,
            convert::commands::undo_conversion,
            git::git_remote_add,
            git::git_origin,
            git::git_fetch,
            git::git_fetch_quiet,
            git::git_push,
            git::git_force_push,
            git::git_push_duplicates,
            git::git_ahead_behind,
            git::git_branch_sync,
            git::git_branch_sync_many,
            radar::radar_set_drawn,
            radar::radar_list,
            git::git_pr_relation,
            git::git_default_base_branch,
            git::delete_remote_branch,
            git::git_has_credential_helper,
            askpass::askpass_respond,
            lsp::lsp_start,
            lsp::lsp_send,
            lsp::lsp_stop,
            lsp::lsp_stop_all,
            lsp::lsp_log,
            lsp::lsp_registry,
            lsp::lsp_schema_associations,
            lsp::lsp_schema_dir,
            lsp::lsp_health,
            lsp::lsp_resolve,
            lsp::lsp_install,
            lsp::lsp_uninstall,
            trust::trusted_projects,
            trust::trust_project,
            trust::revoke_project,
            project_config::proposal_for,
            project_config::accept_proposal,
            project_config::decline_proposal,
            dap::dap_start,
            dap::dap_connect,
            dap::dap_send,
            dap::dap_stop,
            dap::dap_stop_all,
            dap::dap_registry,
            dap::dap_root_for,
            dap::dap_launch_env,
            dap::dap_python,
            dap::dap_health,
            dap::dap_install,
            dap::dap_uninstall,
            dap::dap_cargo_bins,
            dap::dap_cargo_build,
            dap::dap_cargo_cancel,
            dap::dap_pick_program,
            agents::list_agents,
            health::agent_health,
            health::refresh_agent_health,
            git_health::git_health,
            git_health::refresh_git_health,
            accounts::agent_accounts,
            accounts::agent_account_counts,
            accounts::profile_spawn_env,
            accounts::add_agent_account,
            accounts::pick_account_folder,
            accounts::remove_agent_account,
            accounts::rename_agent_account,
            install::agent_install_route,
            install::agent_update_route,
            install::agent_uninstall_route,
            accounts::sign_out_agent_account,
            accounts::complete_sign_in,
            auth::agent_login_route,
            onboarding::first_run_state,
            onboarding::first_run_mark_intro_seen,
            onboarding::first_run_forget_intro,
            hot_exit::hot_exit_load,
            hot_exit::hot_exit_save,
            scratch::scratch_dir,
            scratch::scratch_new,
            scratch::scratch_remove,
            app_menu::set_app_menu,
            app_menu::about_info,
            app_menu::quit_heard,
            update::check_for_update,
            update::check_for_update_now,
            update::open_releases_page,
            update::install_update,
            update::cancel_update,
            update::relaunch,
            crash::record_webview_error,
            crash::crash_logs,
            crash::open_crash_issue,
            rpc::list_sessions,
            rpc::sessions_overview,
            sessions::sessions_watch_start,
            sessions::set_session_name,
            sessions::delete_session,
            sessions::session_running,
            sessions::session_running_elsewhere,
            sessions::sessions_running,
            sessions::adopt_path,
            sessions::seed_adopted,
            sessions::folder_historical,
            sessions::session_touched_files,
            sessions::session_editing_now,
            sessions::session_tail_state,
            sessions::session_prompt_tail,
            sessions::session_prompts,
            checkpoint::checkpoint_snapshot,
            checkpoint::checkpoint_note_touched,
            checkpoint::checkpoint_list,
            checkpoint::checkpoint_sessions,
            checkpoint::checkpoint_turn_files,
            checkpoint::checkpoint_diff_file,
            checkpoint::checkpoint_revert_tree,
            checkpoint::checkpoint_prune,
            chats::chats_root,
            chats::chat_new,
            chats::chat_delete,
            chats::chat_artifacts,
            artifacts::artifact_get,
            artifacts::artifact_list,
            rpc::artifact_rename,
            rpc::layout_reply,
            rpc::artifact_delete,
            local_history::local_history_note,
            local_history::local_history_list,
            local_history::local_history_diff,
            local_history::local_history_restore,
            local_history::local_history_rename,
            local_history::local_history_forget,
            local_history::local_history_prune,
            git::git_discard_hunks,
            git::git_discard_files,
            git::git_stash_list,
            git::git_stash_push,
            git::git_stash_apply,
            git::git_stash_drop,
            git::git_pull,
            git::git_merge,
            git::git_rebase,
            git::git_abort,
            git::git_undo_last_commit,
            git::git_continue,
            git::git_skip,
            git::git_rebase_plan,
            git::git_rebase_interactive,
            git::git_rebase_autosquash,
            git::git_reset_to_upstream,
            git::git_branch_create,
            git::git_branch_rename,
            git::git_branch_delete,
            backstop::backstop_take,
            backstop::backstop_available,
            backstop::backstop_list,
            backstop::backstop_files,
            backstop::backstop_diff_file,
            backstop::backstop_restore_tree,
            hooks::agent_hook_launch_args,
            hooks::tab_launch_refusal,
            hooks::hooks_status_prune,
            rpc::rpc_session_facts,
            rpc::rpc_attention,
            rpc::session_dots,
            rpc::rpc_quota,
            rpc::sessions_adoptable,
            rpc::daemon_restart_now,
            shell_path::shell_path_status,
            shell_path::shell_path_set,
            rpc::session_adopted,
            rpc::pr_watch_list,
            rpc::pr_watch_start,
            rpc::pr_watch_stop,
            rpc::daemon_status,
            rpc::rpc_asks_pending,
            rpc::window_listening,
            rpc::daemon_stop,
            rpc::rpc_ask_answer,
            rpc::chat_requests_list,
            rpc::chat_request_accept,
            rpc::chat_request_discard,
            rpc::session_first_prompt,
            rpc::session_relations,
            rpc::session_unlink,
            rpc::autopilot_start,
            rpc::remote_set,
            rpc::remote_status,
            rpc::remote_interfaces,
            rpc::remote_tailscale,
            rpc::tailscale_open,
            rpc::pairing_start,
            rpc::pairing_cancel,
            rpc::pairing_allow,
            rpc::devices_list,
            rpc::device_revoke,
            rpc::browser_status,
            rpc::browser_install,
            rpc::browser_revoke,
            rpc::autopilot_stop,
            rpc::autopilot_status,
            rpc::autopilot_locked,
            rpc::autopilot_closed_by_hand,
            rpc::autopilot_state,
            rpc::autopilot_log,
            rpc::autopilot_schedules,
            rpc::autopilot_schedule_resume,
            rpc::autopilot_rules,
            rpc::autopilot_rule_resume,
            rpc::autopilot_pickup,
            rpc::autopilot_contracts,
            rpc::autopilot_project_set,
            model::model_context_caps,
            agent_config::agent_config_files,
            agent_config::agent_config_new,
            agent_config::agent_config_delete,
            agent_plugins::agent_plugins,
            claude_permissions::claude_permissions,
            claude_permissions::claude_permissions_edit,
            claude_permissions::claude_hooks,
            claude_memory::claude_memory_files,
            claude_plugins::claude_plugin_run,
            claude_plugins::claude_plugin_options,
            claude_plugins::claude_plugin_configure,
            launch::reveal_in_finder,
            launch::open_in_default_app,
            worktree::create_worktree,
            worktree::worktree_dirty,
            worktree::worktree_status,
            worktree::branch_status,
            worktree::remove_worktree,
            run::run_start,
            run::repo_run_at,
            setup::setup_rerun,
            run::run_stop,
            run::run_list,
            worktree::worktree_not_a_fork,
            worktree::worktree_fork_marked,
            worktree::prune_worktree_records,
            worktree::remove_worktree_and_branch,
            worktree_cleanup::worktree_cleanup_facts,
            ports::ports_scan,
            ports::browser_open,
            web_setup::web_setup,
            forge::commands::forge_accounts,
            forge::commands::forge_sign_in_start,
            forge::commands::forge_cli_installed,
            forge::commands::forge_set_app_id,
            forge::commands::forge_set_git_credentials,
            forge::commands::forge_set_git_everywhere,
            forge::commands::forge_set_default_account,
            forge::commands::forge_device_poll,
            forge::commands::forge_device_cancel,
            forge::commands::forge_add_token,
            forge::commands::forge_remove_account,
            forge::commands::forge_repo_account,
            forge::commands::forge_pick_account,
            forge::commands::forge_clone_accounts,
            forge::commands::forge_repo_access,
            forge::commands::forge_clone_prepare,
            forge::commands::forge_project_access,
            forge::commands::forge_account_avatar,
            forge::commands::forge_account_removal,
            forge::commands::forge_identity_hint,
            forge::commands::forge_set_identity,
            forge::commands::forge_commit_identity,
            forge::commands::forge_identity_use,
            forge::commands::forge_identity_stop,
            forge::commands::forge_identity_remove_own,
            forge::commands::forge_ssh_keys,
            forge::commands::forge_set_keys,
            forge::commands::forge_test_ssh_key,
            forge::commands::forge_pr_for_branch,
            forge::commands::forge_push_and_create_pr,
            forge::commands::forge_unit_statuses,
            forge::commands::pr_watch_polled,
            forge::commands::forge_list_prs,
            forge::commands::forge_pr_files,
            forge::commands::forge_review_threads,
            forge::commands::forge_reply_to_thread,
            forge::commands::forge_set_thread_resolved,
            forge::commands::forge_viewer,
            forge::commands::forge_submit_review,
            forge::commands::forge_add_review_comment,
            forge::commands::forge_pr_summary,
            forge::commands::forge_get_pr,
            forge::commands::forge_merge,
            forge::commands::forge_update_branch,
            forge::commands::forge_reopen,
            issues::commands::issues_source,
            issues::commands::issues_assigned,
            issues::commands::review_requests,
            worktree::create_review_worktree,
            review_rule::review_rule_state,
            review_rule::review_rule_resume,
            issues::commands::issues_get,
            issues::commands::issues_find,
            issues::commands::issues_link,
            issues::commands::issues_record,
            issues::commands::issues_forget,
            session_issues::session_issues_list,
            issues::commands::issue_repos_get,
            issues::commands::issue_repos_set,
            issues::commands::issue_repos_access,
            settings::get_settings,
            settings::set_settings,
            sound::sound_preview,
            speech::speech_speak,
            speech::speech_stop,
            speech::speech_warm,
            speech::speech_voices,
            speech::speech_status,
            speech::speech_download,
            speech::speech_download_cancel,
            speech::speech_delete,
            speech::dictation_start,
            speech::dictation_stop,
            speech::dictation_cancel,
            speech::dictation_status,
            speech::dictation_download,
            speech::dictation_download_cancel,
            speech::dictation_delete,
            workspace_settings::get_workspace_settings,
            workspace_settings::set_workspace_settings,
            settings::settings_watch_start,
            settings::unattended_defaults,
            themes::list_user_themes,
            packs::packs_load_errors,
            packs::packs_migration_report,
            packs::packs_catalog_note,
            packs::packs_remove,
            packs::catalog::packs_catalog,
            packs::catalog::packs_resolve,
            packs::link::packs_take_link,
            packs::manage::packs_install,
            packs::manage::packs_update,
            themes::themes_watch_start,
            trace::trace_config,
            trace::trace_write,
            trace::trace_quit,
        ]))
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        // `build` + a run callback rather than `run`, so app exit can be
        // observed. A `claude` child holds its own stdin and would otherwise
        // outlive the window that started it: still writing to the transcript,
        // still holding its session id unclaimable on the next launch.
        .run(|app, event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Ready = event {
                set_dock_icon();
            }
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = event {
                presence::raise_window(app);
            }
            if let tauri::RunEvent::Exit = event {
                credential::unpublish();
                run::stop_all();
                // And every debug adapter. A language server is a plain child
                // and goes with the process; an adapter is deliberately put in
                // its own process group so that killing it takes the debuggee
                // down, which also means quitting does not reach it.
                app.state::<DapState>().shutdown();
                speech::stop(app);
                if let Some(rpc) = app.try_state::<rpc::RpcState>() {
                    rpc.shutdown();
                }
            }
        });
}
