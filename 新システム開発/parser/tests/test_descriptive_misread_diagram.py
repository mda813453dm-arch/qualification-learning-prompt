"""見取図を表と読み違えて、図も表も出さずに捨てない（2021年度 午前 問11）。

Run: cd parser && python -m unittest tests.test_descriptive_misread_diagram
"""
import unittest

import fitz

from qlp_parser.server import page_layout


def _page():
    doc = fitz.open()
    return doc, doc.new_page(width=595, height=842)


def _line(page, *points):
    for a, b in zip(points, points[1:]):
        page.draw_line(a, b, color=(0, 0, 0), width=0.5)


class MisreadDiagramTest(unittest.TestCase):
    def diagram(self):
        # 公式の見取図と同じ位置の線（道路の2本の縦線、10mの寸法線、土地の境界）
        doc, page = _page()
        _line(page, (122, 173), (122, 506))
        _line(page, (257, 173), (257, 506))
        _line(page, (123, 423), (256, 423))
        _line(page, (257, 225), (452, 276), (432, 411), (257, 462))
        _line(page, (296, 236), (280, 327), (257, 334))
        _line(page, (122, 438), (137, 438), (137, 423))
        _line(page, (242, 423), (242, 438), (257, 438))
        for x, y, text in ((245, 222, "B"), (301, 232, "F"), (455, 272, "C"), (190, 320, "ROAD")):
            page.insert_text((x, y), text, fontsize=10)
        return doc

    def test_diagram_read_as_table_becomes_a_figure(self):
        doc = self.diagram()
        self.assertTrue(doc[0].find_tables().tables, "前提：表検出が見取図を表と読む")
        tables, figures = page_layout(doc, [1], misread_diagrams_as_figures=True)
        self.assertEqual(tables, [])
        self.assertEqual(len(figures), 1)
        x0, y0, x1, y1 = figures[0]["bbox"]
        self.assertTrue(x0 <= 122 and y0 <= 173 and x1 >= 452 and y1 >= 506, figures)

    def test_default_layout_for_other_questions_is_unchanged(self):
        tables, figures = page_layout(self.diagram(), [1])
        self.assertEqual((len(tables), figures), (1, []))

    def test_real_table_with_struck_out_cells_stays_a_table(self):
        doc, page = _page()
        for y in (100, 130, 160):
            _line(page, (100, y), (400, y))
        for x in (100, 200, 300, 400):
            _line(page, (x, 100), (x, 160))
        for i, x in enumerate((110, 210, 310)):
            page.insert_text((x, 120), f"H{i}", fontsize=10)
            page.insert_text((x, 150), f"V{i}", fontsize=10)
        _line(page, (200, 130), (300, 160))
        _line(page, (300, 130), (400, 160))
        tables, _ = page_layout(doc, [1], misread_diagrams_as_figures=True)
        self.assertEqual([len(t["rows"]) for t in tables], [2])


if __name__ == "__main__":
    unittest.main()
