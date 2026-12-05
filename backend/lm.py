"""One cancellable desktop request. stdin, stdout: UTF-8 JSON lines."""
import json
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen


def emit(kind, value):
    print(json.dumps({"kind": kind, "value": value}), flush=True)


def run(job):
    base = job["endpoint"].rstrip("/")
    url = urlsplit(base)
    if url.scheme not in {"http", "https"} or not url.hostname or url.query or url.fragment:
        raise ValueError("Enter an HTTP(S) API base URL, for example http://127.0.0.1:1234/v1.")
    headers = {"Content-Type": "application/json"}
    if job.get("key"):
        headers["Authorization"] = "Bearer " + job["key"]
    if job["op"] == "models":
        with urlopen(Request(base + "/models", headers=headers), timeout=10) as response:
            emit("result", [model["id"] for model in json.load(response)["data"]])
        return

    body = {"model": job["model"], "messages": job["messages"], "stream": True}
    request = Request(base + "/chat/completions", json.dumps(body).encode(), headers)
    with urlopen(request) as response:
        answer = ""
        finished = False
        for line in response:
            text = line.decode("utf-8").strip()
            if not text.startswith("data:"):
                continue
            data = text[5:].strip()
            if data == "[DONE]":
                finished = True
                break
            event = json.loads(data)
            if "error" in event:
                raise ValueError(str(event["error"]))
            for choice in event.get("choices", []):
                delta = choice.get("delta", {}).get("content")
                if isinstance(delta, str) and delta:
                    answer += delta
                    emit("delta", delta)
                if choice.get("finish_reason") is not None:
                    finished = True
        if not finished:
            raise ValueError("The model connection ended before the reply finished.")
        if not answer.strip():
            raise ValueError("No reply text received. Select a chat model in Connections.")
        emit("result", answer)


if __name__ == "__main__":
    try:
        run(json.loads(sys.stdin.buffer.read()))
    except HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")
        emit("error", f"LM Studio / endpoint returned HTTP {exc.code}: {detail or exc.reason}")
    except URLError as exc:
        emit("error", f"Could not reach the model server. Start Local Server in LM Studio and check the API base URL. ({exc.reason})")
    except Exception as exc:
        emit("error", str(exc))
