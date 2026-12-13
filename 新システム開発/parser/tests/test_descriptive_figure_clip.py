"""Figure clips must not cut through a text line (descriptive figures).

Run: cd parser && python -m unittest tests.test_descriptive_figure_clip
"""
import unittest

import fitz

from qlp_parser.descriptive import _expand_figure_clip_to_whole_lines

FONT = "japan"


def _line_boxes(page):
    boxes = []
    for block in page.get_text("dict").get("blocks", []):
        if block.get("type") != 0:
            continue
        for line in block.get("lines", []):
            boxes.append(fitz.Rect(line["bbox"]))
    return boxes


def _page_with_lines(specs):
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    for x, baseline, text in specs:
        page.insert_text((x, baseline), text, fontname=FONT, fontsize=10.5)
    page.draw_rect(fitz.Rect(100, 110, 400, 290), color=(0, 0, 0), width=0.8)
    return doc, page


class FigureClipTest(unittest.TestCase):
    def test_edges_cutting_text_lines_expand_to_whole_lines(self):
        doc, page = _page_with_lines([
            (100, 100, "Caption line above the figure"),
            (100, 300, "Body line below the figure"),
        ])
        top, bottom = _line_boxes(page)
        clip = fitz.Rect(80, (top.y0 + top.y1) / 2, 450, (bottom.y0 + bottom.y1) / 2)
        out = _expand_figure_clip_to_whole_lines(page, clip)
        self.assertAlmostEqual(out.x0, clip.x0, places=2)
        self.assertAlmostEqual(out.x1, clip.x1, places=2)
        self.assertAlmostEqual(out.y0, top.y0 - 2.0, places=2)
        self.assertAlmostEqual(out.y1, bottom.y1 + 2.0, places=2)
        doc.close()

    def test_clip_between_lines_is_unchanged(self):
        doc, page = _page_with_lines([
            (100, 100, "Caption line above the figure"),
            (100, 300, "Body line below the figure"),
        ])
        clip = fitz.Rect(80, 110, 450, 280)
        out = _expand_figure_clip_to_whole_lines(page, clip)
        self.assertAlmostEqual(out.x0, clip.x0, places=2)
        self.assertAlmostEqual(out.x1, clip.x1, places=2)
        self.assertAlmostEqual(out.y0, clip.y0, places=2)
        self.assertAlmostEqual(out.y1, clip.y1, places=2)
        doc.close()

    def test_line_without_horizontal_overlap_is_ignored(self):
        doc, page = _page_with_lines([(480, 100, "Far right note")])
        clip = fitz.Rect(80, 98, 450, 200)
        out = _expand_figure_clip_to_whole_lines(page, clip)
        self.assertAlmostEqual(out.y0, clip.y0, places=2)
        self.assertAlmostEqual(out.y1, clip.y1, places=2)
        doc.close()


    def test_edges_cutting_text_lines_expand_horizontally_to_whole_lines(self):
        doc, page = _page_with_lines([
            (60, 200, "Left label crossing the edge"),
            (350, 220, "Right edge label"),
        ])
        clip = fitz.Rect(150, 110, 400, 290)
        out = _expand_figure_clip_to_whole_lines(page, clip)
        left, right = _line_boxes(page)
        self.assertAlmostEqual(out.x0, left.x0 - 2.0, places=2)
        self.assertAlmostEqual(out.x1, right.x1 + 2.0, places=2)
        self.assertAlmostEqual(out.y0, clip.y0, places=2)
        self.assertAlmostEqual(out.y1, clip.y1, places=2)
        doc.close()

if __name__ == "__main__":
    unittest.main()
