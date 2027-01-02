"""「―（　）―」の枠と数字が別の行に分かれたページ番号を、記述式の本文に混ぜない。"""
import fitz

from qlp_parser import descriptive as D


def _doc():
    doc = fitz.open()
    for number, body in (("22", "第21問 次の土地について、回答"), ("23", "すべき結論を記載しなさい。")):
        page = doc.new_page(width=595, height=842)
        page.insert_text((60, 100), body, fontname="japan", fontsize=11)
        page.insert_text((60, 300), "空欄―（　）―に入る数字は22である。", fontname="japan", fontsize=11)
        page.insert_text((272, 786), "―（　）―", fontname="japan", fontsize=11)
        page.insert_text((292, 786), number, fontname="japan", fontsize=9)
    return fitz.open(stream=doc.tobytes(), filetype="pdf")


def test_split_folio_is_removed_and_body_is_kept():
    blocks, _ = D.structured_descriptive(_doc(), [1, 2])
    text = "".join(b["text"] for b in blocks if b["kind"] == "text")
    assert text.count("―（　）―") == 2          # 本文の空欄は残る
    assert text.count("に入る数字は22である。") == 2
    assert "―（　）―22" not in text and "―（　）―23" not in text
    assert not text.endswith("23")


def test_centered_footer_only():
    boxes = D._empty_folio_boxes(_doc()[0])
    assert len(boxes) == 1 and boxes[0].y0 > 842 * .9
