"""Check a running pinyin service without contacting the dictionary provider."""
import json
import sys
from urllib.request import Request, urlopen


def main():
    base = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:5000").rstrip("/")
    with urlopen(base + "/", timeout=15) as response:
        if response.status != 200 or response.headers.get_content_type() != "text/html":
            raise SystemExit("首页未返回 HTML")
    with urlopen(base + "/health", timeout=15) as response:
        if json.load(response) != {"status": "ok"}:
            raise SystemExit("健康检查响应异常")
    text = "银行行长"
    request = Request(
        base + "/pinyin",
        data=json.dumps({"text": text}, ensure_ascii=False).encode(),
        headers={"Content-Type": "application/json"},
    )
    with urlopen(request, timeout=15) as response:
        payload = json.load(response)
    expected = list(zip(range(1, 5), text, ("yín", "háng", "háng", "zhǎng")))
    actual = [(row["index"], row["char"], row["pinyin"]) for row in payload["result"]]
    if payload.get("text") != text or actual != expected:
        raise SystemExit(f"拼音转换结果不符：{payload!r}")
    print("首页、健康检查及拼音转换均通过")


if __name__ == "__main__":
    main()
