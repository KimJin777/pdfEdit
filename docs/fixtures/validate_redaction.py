from pathlib import Path

import fitz
from PIL import Image, ImageChops
from pypdf import PdfReader

ROOT = Path(__file__).parent / 'results'


def text(path):
    doc = fitz.open(path)
    pdf = PdfReader(path)
    fitz_text = '\n'.join(page.get_text() for page in doc)
    pypdf_text = '\n'.join(page.extract_text() or '' for page in pdf.pages)
    return fitz_text, pypdf_text


def pixel(page, x, y):
    pix = page.get_pixmap(alpha=False)
    i = (y * pix.width + x) * pix.n
    return tuple(pix.samples[i:i + 3])


for channel in ('msedge', 'chrome'):
    pdf = lambda case: ROOT / f'{channel}-{case}.pdf'
    for case in ('E01', 'E08-resaved'):
        for extracted in text(pdf(case)):
            assert 'ERASE_CORE_7Q9' not in extracted, (channel, case, 'erased text recovered')
            assert 'KEEP_OUTSIDE_4M2' in extracted, (channel, case, 'outside text lost')
    for extracted in text(pdf('E02')):
        assert 'COVER_ONLY_8W3' in extracted, (channel, 'cover unexpectedly removed original')
    for extracted in text(pdf('E03')):
        assert 'ERASE_CORE_7Q9' not in extracted, (channel, 'replace erase retained original')
        assert 'REPLACED_SAFE_3K8' in extracted, (channel, 'replacement missing')
    for extracted in text(pdf('E04')):
        assert 'ERASE_BOUNDARY_5R6' not in extracted, (channel, 'intersected characters retained')
        assert 'OUNDARY_5R6' in extracted, (channel, 'outside boundary text lost')
    before = fitz.open(Path(__file__).parent / 'G-erase-test.pdf')
    after = fitz.open(pdf('E05'))
    assert pixel(after[0], 120, 380) == pixel(before[0], 120, 380)
    assert pixel(after[0], 200, 380) == (255, 255, 255)
    assert pixel(after[0], 350, 380) == pixel(before[0], 350, 380)
    after = fitz.open(pdf('E07'))
    assert pixel(after[1], 140, 250) == (255, 255, 255)
    assert pixel(after[1], 140, 290) == (0, 0, 0)
    assert pixel(after[1], 350, 290) == (0, 0, 0)
    for extracted in text(pdf('E06')):
        assert 'ERASE_CORE_7Q9' in extracted, (channel, 'undo did not restore original')
    rotated = fitz.open(pdf('E09'))
    assert [page.rotation for page in rotated] == [90, 180, 270, 0]
    for i, page in enumerate(rotated):
        t = page.get_text()
        assert f'NEW_ROT_{i}' in t, (channel, i, 'rotated replacement missing')
        assert ('ROT_TEXT_90_ERASE' if i == 3 else f'ROT_PAGE_{[90, 180, 270][i]}_KEEP') not in t
    lines = [line for block in rotated[3].get_text('dict')['blocks'] if 'lines' in block for line in block['lines']]
    direction = next(line['dir'] for line in lines if line['spans'][0]['text'] == 'NEW_ROT_3')
    assert abs(direction[0]) < 1e-5 and abs(direction[1] + 1) < 1e-5
    print(channel, 'E01-E09 validation PASS')

for case in ('E01', 'E02', 'E03', 'E04', 'E05', 'E06', 'E07', 'E08-resaved', 'E09'):
    edge = fitz.open(ROOT / f'msedge-{case}.pdf')
    chrome = fitz.open(ROOT / f'chrome-{case}.pdf')
    assert len(edge) == len(chrome)
    for a, b in zip(edge, chrome):
        pa, pb = a.get_pixmap(alpha=False), b.get_pixmap(alpha=False)
        assert (pa.width, pa.height, pa.samples) == (pb.width, pb.height, pb.samples), case
print('Chrome/Edge render comparison PASS: 9 PDFs')
