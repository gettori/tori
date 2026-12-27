//! Approvals a person gave on an approval ask, each good for one outward call
//! by the session that asked. See [[adr_a_background_session_needs_a_tori_gate]].

use std::collections::HashMap;
use std::sync::{Mutex, MutexGuard};

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

use crate::forge::model::{DraftComment, ReviewEvent};
use crate::forge::MergeMethod;

/// The one answer that grants an approval; anything else, typed or picked, does not.
pub const APPROVE: &str = "Approve";
pub const REJECT: &str = "Reject";

/// What an outward call will post, exactly as the user is shown it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "action", deny_unknown_fields)]
pub enum Draft {
    #[serde(rename = "pr.create")]
    PrCreate {
        /// The branch the pull request is from, already pushed.
        head: String,
        /// The branch it merges into.
        base: String,
        /// The pull request's title.
        title: String,
        /// The pull request's body.
        body: String,
        /// Open it as a draft.
        #[serde(default)]
        draft: bool,
        /// The commit pushed as the head; the push is refused once the branch has moved on.
        #[serde(default)]
        head_sha: String,
    },
    #[serde(rename = "review.submit")]
    ReviewSubmit {
        /// The pull request's number.
        number: u64,
        /// The verdict.
        event: ReviewEvent,
        /// The review's body.
        body: String,
        /// Line comments held with the review.
        #[serde(default)]
        comments: Vec<DraftComment>,
        /// The head commit the comments were drawn against; the review is refused once the pull request has moved on.
        head_sha: String,
    },
    #[serde(rename = "pr.push")]
    PrPush {
        /// The pull request's number.
        number: u64,
        /// Its head branch on origin.
        head: String,
        /// The commit to push, never forced, so it lands only on top of the branch as it is.
        head_sha: String,
    },
    #[serde(rename = "pr.merge")]
    PrMerge {
        /// The pull request's number.
        number: u64,
        /// How to land it.
        method: MergeMethod,
        /// The head commit to land; the host refuses once the branch has moved on.
        head_sha: String,
    },
    #[serde(rename = "pr.thread.reply")]
    PrThreadReply {
        /// The pull request's number.
        number: u64,
        /// The review thread's id, as pr.threads answers it.
        thread_id: String,
        /// The file the thread is on; the reply is refused when the thread is elsewhere.
        path: String,
        /// The line the thread is on, none once it went outdated.
        line: Option<u32>,
        /// The reply.
        body: String,
    },
    #[serde(rename = "pr.thread.resolve")]
    PrThreadResolve {
        /// The pull request's number.
        number: u64,
        /// The review thread's id, as pr.threads answers it.
        thread_id: String,
        /// The file the thread is on; the call is refused when the thread is elsewhere.
        path: String,
        /// The line the thread is on, none once it went outdated.
        line: Option<u32>,
        /// Resolve it, or open it again.
        resolved: bool,
    },
    #[serde(rename = "pr.comment")]
    PrComment {
        /// The pull request's number.
        number: u64,
        /// The commit the comment's line is read in; the host refuses once the pull request has moved on.
        commit_id: String,
        /// The line comment.
        comment: DraftComment,
    },
    #[serde(rename = "pr.update_branch")]
    PrUpdateBranch {
        /// The pull request's number.
        number: u64,
    },
    #[serde(rename = "pr.reopen")]
    PrReopen {
        /// The pull request's number.
        number: u64,
    },
    #[serde(rename = "session.spawn")]
    SessionSpawn {
        /// The agent the session runs.
        agent: String,
        /// The permission mode it opens on, one that runs tools without asking.
        mode: String,
        /// The folder it starts in.
        folder: String,
    },
    #[serde(rename = "pty.attach")]
    PtyAttach {
        /// The terminal tab, or the terminal session, as `tori attach` named it.
        tab: String,
    },
    #[serde(rename = "worktree.remove")]
    WorktreeRemove {
        /// The worktree's folder, as passed to worktree.remove.
        folder: String,
    },
    #[serde(rename = "topic.delete")]
    TopicDelete {
        /// The Topic's id, as passed to topic.delete.
        topic_id: String,
    },
    #[serde(rename = "topic.member.demote")]
    TopicDemote {
        /// The Topic's id, as passed to topic.member.demote.
        topic_id: String,
        /// The member's repository, as passed to topic.member.demote.
        repo_path: String,
    },
    #[serde(rename = "project.remove")]
    ProjectRemove {
        /// The project's folder, as passed to project.remove.
        path: String,
    },
    #[serde(rename = "chat.delete")]
    ChatDelete {
        /// The chat's folder, as passed to chat.delete.
        folder: String,
    },
    #[serde(rename = "artifact.delete")]
    ArtifactDelete {
        /// The artifact's id, as passed to artifact.delete.
        id: String,
    },
    #[serde(rename = "history.restore")]
    HistoryRestore {
        /// The file, as passed to history.restore.
        path: String,
        /// The saved version, as passed to history.restore.
        ts: u64,
    },
    #[serde(rename = "backstop.restore")]
    BackstopRestore {
        /// The worktree, as passed to backstop.restore.
        worktree: String,
        /// The backstop, as passed to backstop.restore.
        ts: u64,
    },
    #[serde(rename = "rescue.restore")]
    RescueRestore {
        /// The repository the copy was kept in.
        repo: String,
        /// The kept copy, as passed to rescue.restore.
        id: String,
    },
    #[serde(rename = "chat.request.accept")]
    ChatRequestAccept {
        /// The chat session the message waits for.
        session: String,
        /// The waiting message.
        id: String,
        /// Also link the two chats.
        link: bool,
    },
    #[serde(rename = "chat.request.discard")]
    ChatRequestDiscard {
        /// The chat session the message waits for.
        session: String,
        /// The waiting message.
        id: String,
    },
    #[serde(rename = "session.unlink")]
    SessionUnlink {
        /// One linked chat session.
        a: String,
        /// The other.
        b: String,
    },
    #[serde(rename = "layout.convert")]
    LayoutConvert {
        /// The project folder, as passed to layout.convert.
        project: String,
    },
    #[serde(rename = "session.close")]
    SessionClose {
        /// The live chat session's id, as passed to session.close.
        id: String,
    },
}

impl Draft {
    pub fn action(&self) -> &'static str {
        match self {
            Draft::PrCreate { .. } => "pr.create",
            Draft::ReviewSubmit { .. } => "review.submit",
            Draft::PrPush { .. } => "pr.push",
            Draft::PrMerge { .. } => "pr.merge",
            Draft::PrThreadReply { .. } => "pr.thread.reply",
            Draft::PrThreadResolve { .. } => "pr.thread.resolve",
            Draft::PrComment { .. } => "pr.comment",
            Draft::PrUpdateBranch { .. } => "pr.update_branch",
            Draft::PrReopen { .. } => "pr.reopen",
            Draft::SessionSpawn { .. } => "session.spawn",
            Draft::PtyAttach { .. } => "pty.attach",
            Draft::WorktreeRemove { .. } => "worktree.remove",
            Draft::TopicDelete { .. } => "topic.delete",
            Draft::TopicDemote { .. } => "topic.member.demote",
            Draft::ProjectRemove { .. } => "project.remove",
            Draft::ChatDelete { .. } => "chat.delete",
            Draft::ArtifactDelete { .. } => "artifact.delete",
            Draft::HistoryRestore { .. } => "history.restore",
            Draft::BackstopRestore { .. } => "backstop.restore",
            Draft::RescueRestore { .. } => "rescue.restore",
            Draft::ChatRequestAccept { .. } => "chat.request.accept",
            Draft::ChatRequestDiscard { .. } => "chat.request.discard",
            Draft::SessionUnlink { .. } => "session.unlink",
            Draft::LayoutConvert { .. } => "layout.convert",
            Draft::SessionClose { .. } => "session.close",
        }
    }

    pub fn in_project(&self) -> bool {
        !matches!(
            self,
            Draft::WorktreeRemove { .. }
                | Draft::TopicDelete { .. }
                | Draft::TopicDemote { .. }
                | Draft::ProjectRemove { .. }
                | Draft::ChatDelete { .. }
                | Draft::ArtifactDelete { .. }
                | Draft::HistoryRestore { .. }
                | Draft::BackstopRestore { .. }
                | Draft::RescueRestore { .. }
                | Draft::ChatRequestAccept { .. }
                | Draft::ChatRequestDiscard { .. }
                | Draft::SessionUnlink { .. }
                | Draft::LayoutConvert { .. }
                | Draft::SessionClose { .. }
        )
    }

    // One folder spelled two ways, a trailing slash or a symlink on the way,
    // is still the folder the person approved removing.
    fn settled(self) -> Draft {
        match self {
            Draft::WorktreeRemove { folder } => Draft::WorktreeRemove {
                folder: settled_path(&folder),
            },
            Draft::TopicDemote { topic_id, repo_path } => Draft::TopicDemote {
                topic_id,
                repo_path: settled_path(&repo_path),
            },
            Draft::ProjectRemove { path } => Draft::ProjectRemove {
                path: settled_path(&path),
            },
            Draft::ChatDelete { folder } => Draft::ChatDelete {
                folder: settled_path(&folder),
            },
            Draft::HistoryRestore { path, ts } => Draft::HistoryRestore {
                path: settled_path(&path),
                ts,
            },
            Draft::BackstopRestore { worktree, ts } => Draft::BackstopRestore {
                worktree: settled_path(&worktree),
                ts,
            },
            Draft::RescueRestore { repo, id } => Draft::RescueRestore {
                repo: settled_path(&repo),
                id,
            },
            Draft::LayoutConvert { project } => Draft::LayoutConvert {
                project: settled_path(&project),
            },
            Draft::SessionUnlink { a, b } if b < a => Draft::SessionUnlink { a: b, b: a },
            other => other,
        }
    }

    pub fn target(&self) -> String {
        match self {
            Draft::PrCreate {
                head, base, head_sha, ..
            } => format!("a pull request from {head} at {head_sha} into {base}"),
            Draft::ReviewSubmit {
                number,
                event,
                head_sha,
                ..
            } => format!("a {event:?} review on #{number} at {head_sha}"),
            Draft::PrPush {
                number, head, head_sha, ..
            } => format!("pushing {head_sha} to {head} for #{number}"),
            Draft::PrMerge { number, head_sha, .. } => format!("merging #{number} at {head_sha}"),
            Draft::PrThreadReply { number, path, .. } => format!("replying to a thread on {path} in #{number}"),
            Draft::PrThreadResolve {
                number, path, resolved, ..
            } => {
                let verb = if *resolved { "resolving" } else { "reopening" };
                format!("{verb} a thread on {path} in #{number}")
            }
            Draft::PrComment {
                number,
                commit_id,
                comment,
            } => format!(
                "a comment on {}:{} in #{number} at {commit_id}",
                comment.path, comment.line
            ),
            Draft::PrUpdateBranch { number } => format!("merging the base into #{number}'s head on the host"),
            Draft::PrReopen { number } => format!("reopening #{number}"),
            Draft::SessionSpawn { agent, mode, folder } => format!("starting {agent} in {mode} in {folder}"),
            Draft::PtyAttach { tab } => format!("typing into terminal {tab}"),
            Draft::WorktreeRemove { folder } => format!("removing the worktree {folder}, keeping its branch"),
            Draft::TopicDelete { topic_id } => format!("deleting the Topic {topic_id}, keeping its worktrees"),
            Draft::TopicDemote { topic_id, repo_path } => {
                format!("removing {repo_path}'s worktree in the Topic {topic_id}, keeping its branch")
            }
            Draft::ProjectRemove { path } => format!("deleting the project folder {path} from disk"),
            Draft::ChatDelete { folder } => format!("deleting the chat at {folder} and the files it made"),
            Draft::ArtifactDelete { id } => format!("deleting the artifact {id} and every version of it"),
            Draft::HistoryRestore { path, ts } => format!("writing the version saved at {ts} over {path}"),
            Draft::BackstopRestore { worktree, ts } => {
                format!("putting {worktree} back to the backstop taken at {ts}")
            }
            Draft::RescueRestore { repo, id } => format!("restoring the kept copy {id} in {repo} as a worktree"),
            Draft::ChatRequestAccept { session, id, link } => {
                let and_link = if *link { " and linking the two chats" } else { "" };
                format!("delivering the waiting message {id} to {session}{and_link}")
            }
            Draft::ChatRequestDiscard { session, id } => format!("discarding the waiting message {id} for {session}"),
            Draft::SessionUnlink { a, b } => format!("unlinking the chats {a} and {b}"),
            Draft::LayoutConvert { project } => format!("converting {project} to the worktree layout"),
            Draft::SessionClose { id } => format!("closing the chat {id}"),
        }
    }
}

fn settled_path(path: &str) -> String {
    std::fs::canonicalize(path)
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|_| path.trim_end_matches('/').to_string())
}

/// An approval ask's subject, carried on the ask so its card can show the draft.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Approval {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project: Option<String>,
    #[serde(flatten)]
    pub draft: Draft,
    /// Set when `project` is a submodule, so the card says which repo the
    /// pull request is in.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub submodule_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub display_name: Option<String>,
}

impl Approval {
    pub fn new(project: Option<String>, draft: Draft) -> Self {
        // A confirm call's draft names its own target, which is the whole match,
        // so a project passed with it would only make the same removal miss.
        let draft = draft.settled();
        let project = project.filter(|_| draft.in_project());
        let submodule_path = project
            .as_deref()
            .and_then(|p| crate::submodule::path_in_superproject(std::path::Path::new(p)));
        Self {
            project,
            draft,
            submodule_path,
            display_name: None,
        }
    }

    pub fn in_project_suffix(&self) -> String {
        self.project.as_deref().map(|p| format!(" in {p}")).unwrap_or_default()
    }
}

struct Granted {
    session: String,
    approval: Approval,
    in_use: bool,
}

#[derive(Default)]
pub struct Approvals {
    granted: Mutex<HashMap<String, Granted>>,
}

impl Approvals {
    pub fn grant(&self, session: &str, approval: Approval) -> String {
        let id = format!("appr-{}", crate::chat::approval::random_token());
        self.granted().insert(
            id.clone(),
            Granted {
                session: session.to_string(),
                approval,
                in_use: false,
            },
        );
        id
    }

    pub fn reserve(&self, id: Option<&str>, session: &str, wanted: &Approval) -> Result<String, String> {
        let id = id.ok_or("no approval_id was passed")?;
        let mut granted = self.granted();
        let held = granted
            .get_mut(id)
            .ok_or_else(|| format!("approval {id} is unknown or already spent"))?;
        if held.session != session {
            return Err(format!("approval {id} was given to another session"));
        }
        if held.in_use {
            return Err(format!("approval {id} is held by a call still running"));
        }
        let given = &held.approval;
        if given.draft.action() != wanted.draft.action()
            || given.draft.target() != wanted.draft.target()
            || given.project != wanted.project
        {
            return Err(format!(
                "approval {id} was given for {} {}{}",
                given.draft.action(),
                given.draft.target(),
                given.in_project_suffix()
            ));
        }
        if given.draft != wanted.draft {
            return Err(format!(
                "approval {id} was given for a different draft; ask again with the one you mean to post"
            ));
        }
        held.in_use = true;
        Ok(id.to_string())
    }

    // For whoever asked: a call on a connection of its own has no principal to
    // hold the grant to, and the id went only to the asker.
    pub fn take(&self, id: &str, draft: &Draft) -> Result<(), String> {
        let (session, project) = {
            let granted = self.granted();
            let held = granted
                .get(id)
                .ok_or_else(|| format!("approval {id} is unknown or already spent"))?;
            (held.session.clone(), held.approval.project.clone())
        };
        let wanted = Approval::new(project, draft.clone());
        let id = self.reserve(Some(id), &session, &wanted)?;
        self.spend(&id);
        Ok(())
    }

    pub fn spend(&self, id: &str) {
        self.granted().remove(id);
    }

    pub fn release(&self, id: &str) {
        if let Some(held) = self.granted().get_mut(id) {
            held.in_use = false;
        }
    }

    pub fn forget_session(&self, session: &str) {
        self.granted().retain(|_, g| g.session != session);
    }

    fn granted(&self) -> MutexGuard<'_, HashMap<String, Granted>> {
        self.granted.lock().unwrap_or_else(|e| e.into_inner())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pr(body: &str) -> Approval {
        Approval {
            project: Some("/p".into()),
            submodule_path: None,
            display_name: None,
            draft: Draft::PrCreate {
                head: "1-x".into(),
                base: "main".into(),
                title: "T".into(),
                body: body.into(),
                draft: false,
                head_sha: "abc".into(),
            },
        }
    }

    #[test]
    fn an_approval_is_spent_once() {
        let approvals = Approvals::default();
        let id = approvals.grant("s1", pr("b"));
        assert_eq!(approvals.reserve(Some(&id), "s1", &pr("b")), Ok(id.clone()));
        assert!(approvals
            .reserve(Some(&id), "s1", &pr("b"))
            .unwrap_err()
            .contains("still running"));
        approvals.spend(&id);
        assert!(approvals
            .reserve(Some(&id), "s1", &pr("b"))
            .unwrap_err()
            .contains("unknown or already spent"));
    }

    #[test]
    fn a_failed_call_releases_the_approval_for_a_retry() {
        let approvals = Approvals::default();
        let id = approvals.grant("s1", pr("b"));
        approvals.reserve(Some(&id), "s1", &pr("b")).unwrap();
        approvals.release(&id);
        assert!(approvals.reserve(Some(&id), "s1", &pr("b")).is_ok());
    }

    #[test]
    fn an_approval_binds_the_session_the_action_the_target_and_the_draft() {
        let approvals = Approvals::default();
        let id = approvals.grant("s1", pr("b"));
        assert!(approvals
            .reserve(None, "s1", &pr("b"))
            .unwrap_err()
            .contains("no approval_id"));
        assert!(approvals
            .reserve(Some(&id), "s2", &pr("b"))
            .unwrap_err()
            .contains("another session"));
        let merge = Approval {
            project: Some("/p".into()),
            submodule_path: None,
            display_name: None,
            draft: Draft::PrMerge {
                number: 7,
                method: MergeMethod::Squash,
                head_sha: "abc".into(),
            },
        };
        assert!(approvals
            .reserve(Some(&id), "s1", &merge)
            .unwrap_err()
            .contains("given for pr.create"));
        let elsewhere = Approval {
            project: Some("/q".into()),
            ..pr("b")
        };
        assert!(approvals
            .reserve(Some(&id), "s1", &elsewhere)
            .unwrap_err()
            .contains("in /p"));
        assert!(approvals
            .reserve(Some(&id), "s1", &pr("changed"))
            .unwrap_err()
            .contains("different draft"));
        assert!(
            approvals.reserve(Some(&id), "s1", &pr("b")).is_ok(),
            "none of the misses spent it"
        );
    }

    #[test]
    fn a_sessions_end_drops_its_approvals() {
        let approvals = Approvals::default();
        let id = approvals.grant("s1", pr("b"));
        approvals.forget_session("s1");
        assert!(approvals.reserve(Some(&id), "s1", &pr("b")).is_err());
    }
}
