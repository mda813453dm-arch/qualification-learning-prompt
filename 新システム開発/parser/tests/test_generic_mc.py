"""資格非依存の択一PDF解析：検証できない入力は出題しない。"""
from types import SimpleNamespace
import pytest
from qlp_parser.adapters import generic_mc
from qlp_parser.core import ParseError

class Page:
    rect = SimpleNamespace(x0=0, y0=0, x1=600, y1=800)
    def __init__(self, blocks=None, text=""):
        self.blocks = blocks or []
        self.text = text
    def get_text(self, mode="text", sort=False):
        return self.blocks if mode == "blocks" else self.text

def block(text, y):
    return (30, y, 520, y + 19, text, 0, 0)

def test_simple_official_text_produces_actual_text_packet():
    doc = [Page([
        block("問1  正しいものを選べ", 60),
        block("1. A", 95), block("2. B", 130), block("3. C", 165),
        block("問2  正しいものを選べ", 220),
        block("1. A", 250), block("2. B", 280),
    ])]
    out = generic_mc.parse_questions(doc)
    assert [q.number for q in out] == [1, 2]
    assert [len(q.choices) for q in out] == [3, 2]
    assert all(q.stem_mode == "text" and q.choice_mode == "text" for q in out)
    assert all(not q.crops for q in out)
    assert out[0].stem == '正しいものを選べ'
    assert out[0].choices == ['A', 'B', 'C']

def test_incomplete_choices_not_guessed():
    doc = [Page([block("問1", 50), block("1. A", 80), block("3. C", 110)])]
    assert generic_mc.parse_questions(doc) == []

def test_explicit_answer_and_conflict():
    assert generic_mc.parse_answers([Page(text="問1 3\n問2 2")]) == {1:3,2:2}
    with pytest.raises(ParseError, match="GENERIC_ANSWER_CONFLICT"):
        generic_mc.parse_answers([Page(text="問1 3\n問1 2")])

def test_missing_answer_and_heading_rejected():
    with pytest.raises(ParseError, match="GENERIC_OFFICIAL_ANSWER_NOT_MACHINE_VERIFIABLE"):
        generic_mc.parse_answers([Page(text="正答欄なし")])
    with pytest.raises(ParseError, match="GENERIC_QUESTION_HEADINGS_NOT_FOUND"):
        generic_mc.parse_questions([Page([block("問題なし", 40)])])

def test_multi_question_pdf_bytes_through_cli(tmp_path):
    """実PDFの形で、2問以上・ページまたぎ・選択肢不備の問を通しで読む（1問だけの試験では落ちなかった）。"""
    import fitz
    from qlp_parser.cli import run
    from qlp_parser.core import PdfSource
    def pdf(name, pages):
        doc = fitz.open()
        for rows in pages:
            page = doc.new_page()
            for i, row in enumerate(rows):
                page.insert_text((50, 60 + i * 24), row, fontname="japan", fontsize=11)
        path = tmp_path / name
        doc.save(path)
        return str(path)
    question = pdf("q.pdf", [
        ["問1 正しいものを選べ", "1. あいう", "2. かきく", "3. さしす",
         "問2 選択肢が欠けた問", "1. たちつ", "3. なにぬ",
         "問3 ページをまたぐ問", "1. はひふ"],
        ["2. まみむ", "3. やゆよ", "問4 最後の問", "1. らりる", "2. わをん"]])
    answer = pdf("a.pdf", [["問1 2", "問2 1", "問3 3", "問4 1"]])
    raw = generic_mc.parse_questions(fitz.open(question))
    assert [(q.number, q.pages, len(q.choices)) for q in raw] == [(1, [1], 3), (3, [1, 2], 3), (4, [2], 2)]
    assert raw[1].choices == ["はひふ", "まみむ", "やゆよ"]
    source = lambda path: PdfSource(url="", data=open(path, "rb").read())
    out = run("generic_mc", 2025, source(question), source(answer), qualification_id="q001", section="main")
    assert [(p["questionNumber"], p["correctAnswer"]) for p in out["packets"]] == [(1, 2), (3, 3), (4, 1)]
