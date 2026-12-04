//! Writes splice the text on disk: this crate's `serde_json` drops key order,
//! so a re-serialise would rewrite the user's whole file. No restart is needed:
//! on 2.1.319 a live session obeyed a new deny rule on its next tool call.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::{Path, PathBuf};

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Scope {
    User,
    Project,
    Local,
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum List {
    Allow,
    Ask,
    Deny,
}

impl List {
    fn key(self) -> &'static str {
        match self {
            List::Allow => "allow",
            List::Ask => "ask",
            List::Deny => "deny",
        }
    }
}

#[derive(Deserialize, Debug, Clone, PartialEq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Edit {
    Add { list: List, rule: String },
    Remove { list: List, rule: String },
    Move { from: List, to: List, rule: String },
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum Rules {
    Parsed {
        allow: Vec<String>,
        ask: Vec<String>,
        deny: Vec<String>,
    },
    Unreadable {
        reason: String,
    },
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ScopeRules {
    pub scope: Scope,
    pub path: String,
    pub exists: bool,
    pub rules: Rules,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Outcome {
    Unchanged,
    Changed(String),
}

fn path_of(scope: Scope, home: &Path, project: Option<&Path>) -> Option<PathBuf> {
    match scope {
        Scope::User => Some(home.join("settings.json")),
        Scope::Project => project.map(|p| p.join(".claude").join("settings.json")),
        Scope::Local => project.map(|p| p.join(".claude").join("settings.local.json")),
    }
}

fn rules_in(doc: &Value, list: List) -> Vec<String> {
    doc["permissions"][list.key()]
        .as_array()
        .map(|a| a.iter().filter_map(|v| v.as_str().map(str::to_string)).collect())
        .unwrap_or_default()
}

fn parse(text: &str) -> Rules {
    if text.trim().is_empty() {
        return Rules::Parsed {
            allow: Vec::new(),
            ask: Vec::new(),
            deny: Vec::new(),
        };
    }
    match serde_json::from_str::<Value>(text) {
        Ok(doc) if doc.is_object() => Rules::Parsed {
            allow: rules_in(&doc, List::Allow),
            ask: rules_in(&doc, List::Ask),
            deny: rules_in(&doc, List::Deny),
        },
        Ok(_) => Rules::Unreadable {
            reason: "not a JSON object".into(),
        },
        Err(e) => Rules::Unreadable { reason: e.to_string() },
    }
}

pub fn read_scope(scope: Scope, path: &Path) -> ScopeRules {
    ScopeRules {
        scope,
        path: path.to_string_lossy().into_owned(),
        exists: path.exists(),
        rules: parse(&std::fs::read_to_string(path).unwrap_or_default()),
    }
}

pub fn apply(text: &str, edit: &Edit) -> Result<Outcome, String> {
    if let Rules::Unreadable { reason } = parse(text) {
        return Err(format!(
            "the file is not valid settings JSON, so Tori leaves it alone: {reason}"
        ));
    }
    let next = match edit {
        Edit::Add { list, rule } => add(text, *list, rule)?,
        Edit::Remove { list, rule } => remove(text, *list, rule)?,
        Edit::Move { from, to, rule } => {
            let removed = remove(text, *from, rule)?;
            add(removed.as_deref().unwrap_or(text), *to, rule)?.or(removed)
        }
    };
    match next {
        Some(next) => {
            serde_json::from_str::<Value>(&next).map_err(|e| format!("the edit would leave invalid JSON: {e}"))?;
            Ok(Outcome::Changed(next))
        }
        None => Ok(Outcome::Unchanged),
    }
}

fn add(text: &str, list: List, rule: &str) -> Result<Option<String>, String> {
    let quoted = serde_json::to_string(rule).map_err(|e| e.to_string())?;
    if text.trim().is_empty() {
        return Ok(Some(format!(
            "{{\n  \"permissions\": {{\n    \"{}\": [\n      {quoted}\n    ]\n  }}\n}}\n",
            list.key()
        )));
    }
    let unit = indent_unit(text);
    let root = Span::root(text)?;
    let Some(perms) = root.member(text, "permissions")? else {
        let value = format!(
            "{{\n{i2}\"{key}\": [\n{i3}{quoted}\n{i2}]\n{i1}}}",
            i1 = unit,
            i2 = unit.repeat(2),
            i3 = unit.repeat(3),
            key = list.key()
        );
        return Ok(Some(insert(
            text,
            &root,
            0,
            &unit,
            &format!("\"permissions\": {value}"),
        )));
    };
    let perms = perms.expect(text, b'{', "permissions")?;
    let Some(arr) = perms.member(text, list.key())? else {
        let value = format!("[\n{i3}{quoted}\n{i2}]", i2 = unit.repeat(2), i3 = unit.repeat(3));
        return Ok(Some(insert(
            text,
            &perms,
            1,
            &unit,
            &format!("\"{}\": {value}", list.key()),
        )));
    };
    let arr = arr.expect(text, b'[', list.key())?;
    if arr.strings(text)?.iter().any(|(s, _)| s == rule) {
        return Ok(None);
    }
    Ok(Some(insert(text, &arr, 2, &unit, &quoted)))
}

fn remove(text: &str, list: List, rule: &str) -> Result<Option<String>, String> {
    if text.trim().is_empty() {
        return Ok(None);
    }
    let root = Span::root(text)?;
    let Some(perms) = root.member(text, "permissions")? else {
        return Ok(None);
    };
    let perms = perms.expect(text, b'{', "permissions")?;
    let Some(arr) = perms.member(text, list.key())? else {
        return Ok(None);
    };
    let arr = arr.expect(text, b'[', list.key())?;
    let items = arr.children(text)?;
    let strings = arr.strings(text)?;
    let Some(at) = strings.iter().position(|(s, _)| s == rule) else {
        return Ok(None);
    };
    let (start, end) = strings[at].1;
    let index = items
        .iter()
        .position(|&(s, _)| s == start)
        .ok_or("lost track of the rule")?;
    let cut = if let Some(&(next, _)) = items.get(index + 1) {
        (start, next)
    } else if index > 0 {
        (items[index - 1].1, end)
    } else {
        (arr.start + 1, arr.end - 1)
    };
    Ok(Some(format!("{}{}", &text[..cut.0], &text[cut.1..])))
}

fn insert(text: &str, container: &Span, depth: usize, unit: &str, entry: &str) -> String {
    let children = container.children(text).unwrap_or_default();
    let close = container.end - 1;
    let inner = unit.repeat(depth + 1);
    match children.last() {
        Some(&(_, last_end)) if container.is_multiline(text) => {
            format!("{},\n{inner}{entry}{}", &text[..last_end], &text[last_end..])
        }
        Some(&(_, last_end)) => format!("{}, {entry}{}", &text[..last_end], &text[last_end..]),
        None => {
            let outer = unit.repeat(depth);
            format!(
                "{}\n{inner}{entry}\n{outer}{}",
                &text[..container.start + 1],
                &text[close..]
            )
        }
    }
}

fn indent_unit(text: &str) -> String {
    text.lines()
        .find_map(|l| {
            let ws: String = l.chars().take_while(|c| *c == ' ' || *c == '\t').collect();
            (!ws.is_empty() && ws.len() < l.len()).then_some(ws)
        })
        .unwrap_or_else(|| "  ".into())
}

type StringAt = (String, (usize, usize));

#[derive(Debug, Clone, Copy)]
struct Span {
    start: usize,
    end: usize,
}

impl Span {
    fn root(text: &str) -> Result<Span, String> {
        let start = skip_ws(text.as_bytes(), 0);
        let span = Span {
            start,
            end: value_end(text.as_bytes(), start)?,
        };
        span.expect(text, b'{', "the settings file")
    }

    fn is_multiline(&self, text: &str) -> bool {
        text[self.start..self.end].contains('\n')
    }

    fn expect(self, text: &str, open: u8, what: &str) -> Result<Span, String> {
        if text.as_bytes().get(self.start) == Some(&open) {
            Ok(self)
        } else {
            Err(format!(
                "`{what}` is not {}",
                if open == b'{' { "an object" } else { "a list" }
            ))
        }
    }

    fn children(&self, text: &str) -> Result<Vec<(usize, usize)>, String> {
        let b = text.as_bytes();
        let object = b[self.start] == b'{';
        let mut out = Vec::new();
        let mut i = skip_ws(b, self.start + 1);
        while i < self.end - 1 {
            let item_start = i;
            if object {
                i = value_end(b, i)?;
                i = skip_ws(b, i);
                if b.get(i) != Some(&b':') {
                    return Err("malformed object".into());
                }
                i = skip_ws(b, i + 1);
            }
            let value_start = i;
            i = value_end(b, i)?;
            out.push((if object { item_start } else { value_start }, i));
            i = skip_ws(b, i);
            if b.get(i) == Some(&b',') {
                i = skip_ws(b, i + 1);
            }
        }
        Ok(out)
    }

    fn member(&self, text: &str, key: &str) -> Result<Option<Span>, String> {
        let b = text.as_bytes();
        for (start, end) in self.children(text)? {
            let key_end = value_end(b, start)?;
            if serde_json::from_str::<String>(&text[start..key_end]).ok().as_deref() == Some(key) {
                let colon = skip_ws(b, key_end);
                return Ok(Some(Span {
                    start: skip_ws(b, colon + 1),
                    end,
                }));
            }
        }
        Ok(None)
    }

    fn strings(&self, text: &str) -> Result<Vec<StringAt>, String> {
        Ok(self
            .children(text)?
            .into_iter()
            .filter_map(|(s, e)| serde_json::from_str::<String>(&text[s..e]).ok().map(|v| (v, (s, e))))
            .collect())
    }
}

fn skip_ws(b: &[u8], mut i: usize) -> usize {
    while i < b.len() && b[i].is_ascii_whitespace() {
        i += 1;
    }
    i
}

fn value_end(b: &[u8], i: usize) -> Result<usize, String> {
    match b.get(i) {
        Some(b'"') => {
            let mut j = i + 1;
            while j < b.len() {
                match b[j] {
                    b'\\' => j += 2,
                    b'"' => return Ok(j + 1),
                    _ => j += 1,
                }
            }
            Err("unterminated string".into())
        }
        Some(b'{') | Some(b'[') => {
            let mut depth = 0usize;
            let mut j = i;
            while j < b.len() {
                match b[j] {
                    b'"' => {
                        j = value_end(b, j)?;
                        continue;
                    }
                    b'{' | b'[' => depth += 1,
                    b'}' | b']' => {
                        depth -= 1;
                        if depth == 0 {
                            return Ok(j + 1);
                        }
                    }
                    _ => {}
                }
                j += 1;
            }
            Err("unterminated container".into())
        }
        Some(_) => {
            let mut j = i;
            while j < b.len() && !matches!(b[j], b',' | b'}' | b']') && !b[j].is_ascii_whitespace() {
                j += 1;
            }
            Ok(j)
        }
        None => Err("unexpected end of file".into()),
    }
}

fn write_atomic(path: &Path, text: &str) -> Result<(), String> {
    // A dotfiles setup links settings.json elsewhere; renaming over the link
    // would cut it, so the write goes to what it points at.
    let target = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let path = target.as_path();
    let dir = path.parent().ok_or("no parent folder")?;
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let tmp = dir.join(format!(
        ".{}.tori-{}",
        path.file_name().and_then(|n| n.to_str()).unwrap_or("settings"),
        std::process::id()
    ));
    std::fs::write(&tmp, text).map_err(|e| e.to_string())?;
    if let Ok(meta) = std::fs::metadata(path) {
        let _ = std::fs::set_permissions(&tmp, meta.permissions());
    }
    std::fs::rename(&tmp, path).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        e.to_string()
    })
}

pub(crate) fn home_for(profile: Option<&str>) -> Result<PathBuf, String> {
    let adapter = crate::agents::find("claude").ok_or("no claude adapter")?;
    let homes = crate::agent_config::homes_for(&adapter);
    let wanted = profile.unwrap_or(crate::accounts::DEFAULT_PROFILE_ID);
    homes
        .into_iter()
        .find(|(id, _, _)| id == wanted)
        .map(|(_, _, home)| home)
        .ok_or_else(|| format!("no claude account `{wanted}`"))
}

#[tauri::command(async)]
pub fn claude_permissions(profile: Option<String>, project: Option<String>) -> Result<Vec<ScopeRules>, String> {
    let home = home_for(profile.as_deref())?;
    let project = project.as_deref().map(Path::new);
    Ok([Scope::User, Scope::Project, Scope::Local]
        .into_iter()
        .filter_map(|scope| path_of(scope, &home, project).map(|p| read_scope(scope, &p)))
        .collect())
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Hook {
    pub event: String,
    pub matcher: Option<String>,
    pub kind: String,
    pub detail: Option<String>,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ScopeHooks {
    pub scope: Scope,
    pub path: String,
    pub hooks: Vec<Hook>,
    pub unreadable: Option<String>,
}

fn hooks_in(doc: &Value) -> Vec<Hook> {
    let Some(events) = doc["hooks"].as_object() else {
        return Vec::new();
    };
    let text = |v: &Value, key: &str| v[key].as_str().map(str::to_string);
    events
        .iter()
        .flat_map(|(event, groups)| {
            groups.as_array().into_iter().flatten().flat_map(move |group| {
                let matcher = text(group, "matcher").filter(|m| !m.is_empty());
                group["hooks"].as_array().into_iter().flatten().map(move |h| Hook {
                    event: event.clone(),
                    matcher: matcher.clone(),
                    kind: text(h, "type").unwrap_or_else(|| "command".into()),
                    detail: ["command", "prompt", "url"].iter().find_map(|k| text(h, k)),
                })
            })
        })
        .collect()
}

#[tauri::command(async)]
pub fn claude_hooks(profile: Option<String>, project: Option<String>) -> Result<Vec<ScopeHooks>, String> {
    let home = home_for(profile.as_deref())?;
    let project = project.as_deref().map(Path::new);
    Ok([Scope::User, Scope::Project, Scope::Local]
        .into_iter()
        .filter_map(|scope| path_of(scope, &home, project).map(|p| (scope, p)))
        .map(|(scope, path)| {
            let (hooks, unreadable) = match std::fs::read_to_string(&path) {
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => (Vec::new(), None),
                Err(e) => (Vec::new(), Some(e.to_string())),
                Ok(text) if text.trim().is_empty() => (Vec::new(), None),
                Ok(text) => match serde_json::from_str::<Value>(&text) {
                    Ok(doc) => (hooks_in(&doc), None),
                    Err(e) => (Vec::new(), Some(e.to_string())),
                },
            };
            ScopeHooks {
                scope,
                path: path.to_string_lossy().into_owned(),
                hooks,
                unreadable,
            }
        })
        .collect())
}

#[tauri::command(async)]
pub fn claude_permissions_edit(
    profile: Option<String>,
    project: Option<String>,
    scope: Scope,
    edit: Edit,
) -> Result<ScopeRules, String> {
    let home = home_for(profile.as_deref())?;
    let path = path_of(scope, &home, project.as_deref().map(Path::new)).ok_or("no project is open")?;
    let text = match std::fs::read_to_string(&path) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(e.to_string()),
    };
    if let Outcome::Changed(next) = apply(&text, &edit)? {
        write_atomic(&path, &next)?;
    }
    Ok(read_scope(scope, &path))
}

#[cfg(test)]
mod tests {
    use super::*;

    const FILE: &str = r#"{
  "model": "sonnet",
  "permissions": {
    "allow": [
      "Bash(npm test)",
      "Read(~/notes/**)"
    ],
    "defaultMode": "default"
  },
  "zeta": {"keep": [1, 2]}
}
"#;

    fn changed(o: Outcome) -> String {
        match o {
            Outcome::Changed(t) => t,
            Outcome::Unchanged => panic!("expected a change"),
        }
    }

    fn add(list: List, rule: &str) -> Edit {
        Edit::Add {
            list,
            rule: rule.into(),
        }
    }

    #[test]
    fn an_add_changes_only_the_list_it_names() {
        let out = apply(FILE, &add(List::Allow, "Bash(ls)")).map(changed).unwrap();
        assert_eq!(
            out,
            FILE.replace("\"Read(~/notes/**)\"\n", "\"Read(~/notes/**)\",\n      \"Bash(ls)\"\n")
        );
    }

    #[test]
    fn a_missing_list_is_added_beside_the_others() {
        let out = apply(FILE, &add(List::Deny, "WebFetch")).map(changed).unwrap();
        assert_eq!(
            out,
            FILE.replace(
                "\"defaultMode\": \"default\"\n",
                "\"defaultMode\": \"default\",\n    \"deny\": [\n      \"WebFetch\"\n    ]\n"
            )
        );
    }

    #[test]
    fn removing_each_position_leaves_the_rest_intact() {
        let first = Edit::Remove {
            list: List::Allow,
            rule: "Bash(npm test)".into(),
        };
        let out = apply(FILE, &first).map(changed).unwrap();
        assert_eq!(out, FILE.replace("      \"Bash(npm test)\",\n", ""));
        let last = Edit::Remove {
            list: List::Allow,
            rule: "Read(~/notes/**)".into(),
        };
        let out = apply(FILE, &last).map(changed).unwrap();
        assert_eq!(out, FILE.replace(",\n      \"Read(~/notes/**)\"", ""));
    }

    #[test]
    fn a_move_takes_the_rule_out_of_one_list_and_into_another() {
        let edit = Edit::Move {
            from: List::Allow,
            to: List::Ask,
            rule: "Bash(npm test)".into(),
        };
        let out: Value = serde_json::from_str(&apply(FILE, &edit).map(changed).unwrap()).unwrap();
        assert_eq!(out["permissions"]["allow"], serde_json::json!(["Read(~/notes/**)"]));
        assert_eq!(out["permissions"]["ask"], serde_json::json!(["Bash(npm test)"]));
        assert_eq!(out["zeta"], serde_json::json!({"keep": [1, 2]}));
    }

    #[test]
    fn a_rule_already_there_or_already_gone_is_no_edit() {
        assert_eq!(
            apply(FILE, &add(List::Allow, "Bash(npm test)")).unwrap(),
            Outcome::Unchanged
        );
        let gone = Edit::Remove {
            list: List::Deny,
            rule: "x".into(),
        };
        assert_eq!(apply(FILE, &gone).unwrap(), Outcome::Unchanged);
    }

    #[test]
    fn an_empty_or_inline_file_gets_a_valid_edit() {
        let fresh: Value = serde_json::from_str(&apply("", &add(List::Ask, "Bash")).map(changed).unwrap()).unwrap();
        assert_eq!(fresh["permissions"]["ask"], serde_json::json!(["Bash"]));
        let inline = r#"{"permissions": {"allow": ["A"]}, "b": 1}"#;
        let out = apply(inline, &add(List::Allow, "B")).map(changed).unwrap();
        assert_eq!(out, r#"{"permissions": {"allow": ["A", "B"]}, "b": 1}"#);
        let only = apply(
            inline,
            &Edit::Remove {
                list: List::Allow,
                rule: "A".into(),
            },
        )
        .map(changed)
        .unwrap();
        assert_eq!(only, r#"{"permissions": {"allow": []}, "b": 1}"#);
    }

    #[test]
    fn a_rule_with_quotes_and_escapes_round_trips() {
        let rule = r#"Bash(echo "a\b")"#;
        let out = apply(FILE, &add(List::Deny, rule)).map(changed).unwrap();
        let doc: Value = serde_json::from_str(&out).unwrap();
        assert_eq!(doc["permissions"]["deny"], serde_json::json!([rule]));
        let back = apply(
            &out,
            &Edit::Remove {
                list: List::Deny,
                rule: rule.into(),
            },
        )
        .map(changed)
        .unwrap();
        assert!(!back.contains("echo"));
    }

    #[test]
    fn a_permissions_value_that_is_not_an_object_is_refused() {
        assert!(apply(r#"{"permissions": 3}"#, &add(List::Allow, "A")).is_err());
        assert!(apply(r#"{"permissions": {"#, &add(List::Allow, "A")).is_err());
    }
}
