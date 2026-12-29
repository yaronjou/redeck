#!/usr/bin/python3 -I
"""Claude Code PermissionRequest hook: shows the request on the Redeck deck and passes on Allow or Deny.

It never decides by itself. If Redeck isn't running, no deck is open, the Mac is locked, nobody answers in time or
anything goes wrong, it prints nothing, and Claude Code asks on the Mac as usual. Allow means this one call only.
"""
import json, os, re, sys, time, urllib.request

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


class Elsewhere:
    """Notices that the request was answered on the Mac or in a browser. Claude Code doesn't tell a hook that is still waiting.

    Two signs: the Claude app's log says so at once, and the session's transcript gets the call's result (for a long command only
    when it ends). Both are only read, and if neither can be, the request stays on the deck until the time is up, as before."""

    def __init__(self, event):
        self.log, self.at, self.open, self.seen = os.path.expanduser("~/Library/Logs/Claude/main.log"), 0, set(), False
        self.path, self.call = event.get("transcript_path") or "", event.get("tool_use_id") or ""
        try:
            with open(os.path.expanduser(f"~/.claude/sessions/{os.getppid()}.json")) as f:
                self.session = json.load(f).get("hostSessionId") or ""
        except (OSError, ValueError):
            self.session = ""
        self.since = time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(time.time() - 1))  # not an earlier request that was just answered
        try:
            self.at = max(0, os.path.getsize(self.log) - 60000)  # the app may have written its line just before this script started
        except OSError:
            self.log = ""
        if not self.call:
            self.call = self.last_call(event)

    def last_call(self, event):
        """The newest call in the transcript with this tool and input: older versions send no id."""
        done = set()
        for line in reversed(self.tail()):
            for b in self.blocks(line):
                if b.get("type") == "tool_result":
                    done.add(b.get("tool_use_id"))
                if b.get("id") in done:  # the same command, from before
                    continue
                if b.get("type") == "tool_use" and b.get("name") == event.get("tool_name") and b.get("input") == event.get("tool_input"):
                    return b.get("id") or ""
        return ""

    def tail(self):
        try:
            with open(self.path, "rb") as f:
                f.seek(max(0, os.path.getsize(self.path) - 300000))
                return f.read().split(b"\n")
        except OSError:
            return []

    @staticmethod
    def blocks(line):
        try:
            c = (json.loads(line).get("message") or {}).get("content")
        except (ValueError, AttributeError):
            return []
        return [b for b in c if isinstance(b, dict)] if isinstance(c, list) else []

    def answered(self):
        if self.log and self.session:
            try:
                with open(self.log, "rb") as f:
                    f.seek(self.at)
                    new = f.read()
                cut = new.rfind(b"\n") + 1
                self.at += cut
                for line in new[:cut].decode("utf8", "ignore").split("\n"):
                    if line[:19] < self.since:
                        continue
                    m = re.search(r"Emitted tool permission request (\S+) for .* in session (\S+)", line)
                    if m and m.group(2) == self.session:
                        self.open.add(m.group(1))
                        self.seen = True
                    m = re.search(r"Received permission response for (\S+?):|Permission request (\S+) for .* aborted", line)
                    if m:
                        self.open.discard(m.group(1) or m.group(2))
                # With several requests at once it isn't known which is this one: wait until all are answered.
                if self.seen and not self.open:
                    return True
            except OSError:
                self.log = ""
        mark = self.call.encode()
        return bool(mark) and any(mark in line and any(b.get("type") == "tool_result" and b.get("tool_use_id") == self.call for b in self.blocks(line)) for line in self.tail())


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
    elsewhere = Elsewhere(event)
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
        if elsewhere.answered():
            call("/approval", token, id=ident, gone=1)  # take it off the deck now
            return
        time.sleep(0.7)


try:
    main()
except Exception:
    pass  # no answer: Claude Code asks on the Mac
