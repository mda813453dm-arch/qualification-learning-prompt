"""記号書体の ′ ″ ∠ △ を、英字の l・m や + として読まない（2017〜2021年度の記述式）。

Run: cd parser && python -m unittest tests.test_descriptive_symbols
"""
import unittest

import fitz

from qlp_parser.descriptive import _open_with_readable_symbols


def _pdf(font, differences, data):
    """1ページ：本文書体で「l m + i」、記号書体で data。"""
    doc = fitz.open()
    page = doc.new_page(width=300, height=200)
    page.insert_text((20, 40), "l m + i", fontname="helv", fontsize=12)
    page.insert_text((20, 80), "X", fontname="cour", fontsize=12)
    xref = next(f[0] for f in page.get_fonts() if f[4] == "cour")
    doc.xref_set_key(xref, "BaseFont", f"/ABCDEF+{font}")
    doc.xref_set_key(xref, "Encoding", f"<</Type/Encoding/Differences[{differences}]>>")
    for content in page.get_contents():
        stream = doc.xref_stream(content)
        if b"<58>" in stream:
            doc.update_stream(content, stream.replace(b"<58>", f"<{data}>".encode()))
    return doc.tobytes()


def _lines(doc):
    return doc[0].get_text().split("\n")[:2]


class SymbolFontTest(unittest.TestCase):
    def check(self, font, differences, data, before, after):
        pdf = _pdf(font, differences, data)
        source = fitz.open(stream=pdf, filetype="pdf")
        self.assertEqual(_lines(source), ["l m + i", before], "前提：直す前は英字・記号として読む")
        fixed = _open_with_readable_symbols(pdf)
        self.assertEqual(_lines(fixed), ["l m + i", after], "本文書体の文字は変えない")
        self.assertEqual(source[0].get_pixmap().samples, fixed[0].get_pixmap().samples, "見た目は変えない")

    def test_minute_and_second_marks(self):
        self.check("MMaEtc-Regular", "58/colon 108/l/m", "6C6D3A", "lm:", "\u2032\u2033:")

    def test_codes_follow_each_booklet_encoding(self):
        self.check("MMaEtc-Regular", "40/colon/l/m", "292A28", "lm:", "\u2032\u2033:")

    def test_angle_and_triangle(self):
        self.check("MMaExtra-Regular", "43/plus 105/i", "2B69", "+i", "\u2220\u25b3")

    def test_other_symbol_fonts_are_untouched(self):
        self.check("MMaCentury-Regular", "43/plus", "2B", "+", "+")


if __name__ == "__main__":
    unittest.main()
