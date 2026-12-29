"""Runs the Python behind one notebook for BAJEN (notebook.js starts it). It gets one line of JSON at a time on stdin,
and answers the same way on BAJEN_FD. The code itself runs in an ordinary Jupyter kernel."""

import json
import os
import queue
import sys
import threading

from jupyter_client.kernelspec import KernelSpec
from jupyter_client.manager import KernelManager

out = os.fdopen(int(os.environ.pop("BAJEN_FD")), "w", encoding="utf-8", errors="replace")


def say(**message):
    try:
        out.write(json.dumps(message, default=str) + "\n")
        out.flush()
    except OSError:
        os._exit(0)


asked = queue.Queue()


def listen():
    for line in sys.stdin:
        asked.put(json.loads(line))
    asked.put(None)


manager = KernelManager()
manager._kernel_spec = KernelSpec(argv=[sys.executable, "-m", "ipykernel_launcher", "-f", "{connection_file}"], display_name="Python", language="python")
client = None
cells = {}  # message id -> the cell it belongs to
questions = {}  # message id -> number of a question about suggestions


def connect():
    global client
    if client:
        client.stop_channels()
    client = manager.blocking_client()
    client.start_channels()
    client.wait_for_ready(timeout=60)
    cells.clear()
    questions.clear()


def handle(m):
    kind = m["kind"]
    if kind == "run":
        cells[client.execute(m["code"], allow_stdin=False, stop_on_error=False)] = m["cell"]
    elif kind == "complete":
        questions[client.complete(m["code"], m["at"])] = m["number"]
    elif kind == "interrupt":
        manager.interrupt_kernel()
    elif kind == "restart":
        manager.restart_kernel(now=True)
        connect()
        say(kind="ready")


def pass_on(message):
    cell = cells.get(message["parent_header"].get("msg_id"))
    if cell is None:
        return
    kind, content = message["msg_type"], message["content"]
    if kind == "status" and content["execution_state"] == "idle":
        say(kind="done", cell=cell)
    elif kind in ("stream", "display_data", "execute_result", "error", "update_display_data", "clear_output", "execute_input"):
        say(kind="output", cell=cell, type=kind, content=content)


def main():
    manager.start_kernel(cwd=os.getcwd())
    connect()
    say(kind="ready")
    threading.Thread(target=listen, daemon=True).start()
    quiet = 0
    while True:
        try:
            while True:
                m = asked.get_nowait()
                if m is None:
                    return
                handle(m)
        except queue.Empty:
            pass
        try:
            pass_on(client.get_iopub_msg(timeout=0.03))
            quiet = 0
            continue
        except queue.Empty:
            quiet += 1
        try:
            while True:
                reply = client.get_shell_msg(timeout=0)
                number = questions.pop(reply["parent_header"].get("msg_id"), None)
                if number is not None and reply["msg_type"] == "complete_reply":
                    c = reply["content"]
                    say(kind="suggestions", number=number, matches=c.get("matches", [])[:300], start=c.get("cursor_start"), end=c.get("cursor_end"))
        except queue.Empty:
            pass
        if quiet % 30 == 29 and not manager.is_alive():
            say(kind="died")
            return


try:
    main()
except Exception as error:  # BAJEN shows it
    say(kind="failed", text=f"{type(error).__name__}: {error}")
finally:
    if client:
        client.stop_channels()
    if manager.has_kernel:
        manager.shutdown_kernel(now=True)
