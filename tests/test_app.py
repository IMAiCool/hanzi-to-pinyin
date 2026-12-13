from main import app
from unittest.mock import patch


def test_home():
    client = app.test_client()
    assert client.get("/").status_code == 200


def test_pinyin_api():
    client = app.test_client()
    response = client.post("/pinyin", json={"text": "银行行长！"})
    assert response.status_code == 200
    data = response.get_json()
    assert data["text"] == "银行行长！"
    assert [item["char"] for item in data["result"]] == list("银行行长！")
    assert [item["pinyin"] for item in data["result"][:4]] == ["yín", "háng", "háng", "zhǎng"]


def test_definition_api():
    client = app.test_client()
    result = ({"háng": "行列；排行。"}, {"háng": '<div class="xxjs-reading">释义</div>'})
    with patch("main.get_definition_details", return_value=result):
        response = client.post("/definition", json={"text": "行"})

    assert response.status_code == 200
    assert response.get_json() == {
        "text": "行",
        "definitions": {"háng": "行列；排行。"},
        "layouts": {"háng": '<div class="xxjs-reading">释义</div>'},
    }


def test_preserves_formatting_without_annotating_it():
    original = "银行 行长，\r\n\n\t　重庆！"
    with patch("hanzi_to_pinyin.get_definition", side_effect=AssertionError("not a single-character query")):
        response = app.test_client().post("/pinyin", json={"text": original})
    assert response.status_code == 200
    result = response.get_json()["result"]
    assert "".join(row["char"] for row in result) == original
    assert [row["index"] for row in result] == list(range(1, len(original) + 1))
    assert [row["pinyin"] for row in result] == [
        "yín", "háng", "", "háng", "zhǎng", "", "", "", "", "", "", "chóng", "qìng", ""
    ]


def test_formatted_single_hanzi_does_not_replace_the_source():
    original = " 行。\n"
    with patch("hanzi_to_pinyin.get_definition", side_effect=AssertionError("not a single-character query")):
        response = app.test_client().post("/pinyin", json={"text": original})
    rows = response.get_json()["result"]
    assert [row["char"] for row in rows] == list(original)
    assert rows[1]["pinyin"] and all(not rows[i]["pinyin"] for i in (0, 2, 3))


def test_bare_single_hanzi_keeps_multiple_readings():
    with patch("hanzi_to_pinyin.get_definition", return_value={"háng": "", "xíng": ""}):
        response = app.test_client().post("/pinyin", json={"text": "行"})
    assert [row["pinyin"] for row in response.get_json()["result"]] == ["háng", "xíng"]
