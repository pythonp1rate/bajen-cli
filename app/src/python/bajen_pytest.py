"""Loaded into pytest by BAJEN's test panel (tests.js). Writes what happens as one line of JSON at a time."""

import json
import os

_out = os.fdopen(int(os.environ["BAJEN_TEST_FD"]), "w", encoding="utf-8", errors="replace")


def _say(**message):
    try:
        _out.write(json.dumps(message) + "\n")
        _out.flush()
    except OSError:
        pass  # BAJEN has closed


def pytest_collection_finish(session):
    tests = []
    for item in session.items:
        path = str(getattr(item, "path", None) or item.fspath)
        names = item.nodeid.split("::")[1:]
        line = item.location[1]
        tests.append({"id": item.nodeid, "file": path, "names": names, "line": (line or 0) + 1})
    _say(kind="tests", tests=tests)


def pytest_collectreport(report):
    if report.failed:
        _say(kind="broken", file=report.nodeid, text=str(report.longrepr)[-4000:])


def pytest_runtest_logstart(nodeid, location):
    _say(kind="start", id=nodeid)


def pytest_runtest_logreport(report):
    # A test has three parts (setup, call, teardown). Any of them can fail or be skipped; only "call" can pass.
    if report.when != "call" and report.passed:
        return
    message = {"kind": "result", "id": report.nodeid, "result": report.outcome, "time": report.duration}
    if report.failed:
        crash = getattr(report.longrepr, "reprcrash", None)
        message["text"] = report.longreprtext[-6000:]
        if crash:
            message["why"] = str(crash.message)[:1000]
            message["at"] = {"file": str(crash.path), "line": crash.lineno}
    _say(**message)
