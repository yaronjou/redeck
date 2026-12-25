#!/usr/bin/python3 -I
"""Claude Code PermissionRequest hook: shows the request on the Redeck deck and passes on Allow or Deny.

It never decides by itself. If Redeck isn't running, no deck is open, the Mac is locked, nobody answers in time or
anything goes wrong, it prints nothing, and Claude Code asks on the Mac as usual. Allow means this one call only.
"""
import json, os, sys, time, urllib.request

BASE = "http://127.0.0.1:8045"
# In the desktop app the question is on the Mac at the same time. In a terminal it may have to wait for this script.
WAIT = 110 if os.environ.get("CLAUDE_CODE_ENTRYPOINT") == "claude-desktop" else 20


def call(path, token, body=None, **query):
    q = "&".join(f"{k}={v}" for k, v in {"k": token, **query}.items())
    req = urllib.request.Request(f"{BASE}{path}?{q}", data=body, headers={"Content-Type": "application/json"} if body else {})
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))  # this Mac only, never through a proxy
    with opener.open(req, timeout=3) as r:
        return json.load(r)


def describe(tool, data):
    """Everything the call would do, in full. Redeck refuses what is too long to show."""
    if tool == "Bash":
        return data.get("command", "")
    if tool == "Write":
        return f"{data.get('file_path', '')}\n\n{data.get('content', '')}"
    if tool == "Edit":
        every = " (every match)" if data.get("replace_all") else ""
        return f"{data.get('file_path', '')}{every}\n\n- {data.get('old_string', '')}\n\n+ {data.get('new_string', '')}"
    return json.dumps(data, ensure_ascii=False, indent=1)


def main():
    event = json.load(sys.stdin)
    tool, data = event.get("tool_name", ""), event.get("tool_input") or {}
    if tool in ("AskUserQuestion", "ExitPlanMode"):  # these need more than yes or no
        return
    with open(os.path.expanduser("~/.redeck/token")) as f:
        token = f.read().strip()
    cwd = event.get("cwd", "").split("/.claude/worktrees/")[0].replace(os.path.expanduser("~"), "", 1)
    ask = {"tool": tool, "project": " / ".join([p for p in cwd.split("/") if p][-2:]) or "Home",
           "note": str(data.get("description", "")) if tool == "Bash" else "", "detail": describe(tool, data)}
    ident = call("/approval", token, json.dumps(ask).encode()).get("id")
    end = time.monotonic() + WAIT
    while ident and time.monotonic() < end:
        answer = call("/approval", token, id=ident).get("answer")
        if answer in ("allow", "deny"):
            decision = {"behavior": answer}
            if answer == "deny":
                decision["message"] = "The user denied this from their phone deck."
            print(json.dumps({"hookSpecificOutput": {"hookEventName": "PermissionRequest", "decision": decision}}))
            return
        if answer != "wait":
            return
        time.sleep(0.7)


try:
    main()
except Exception:
    pass  # no answer: Claude Code asks on the Mac
