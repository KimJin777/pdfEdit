from pathlib import Path

import fitz
from PIL import Image, ImageDraw

ROOT = Path(__file__).parent

image = Image.new('RGB', (300, 120), 'white')
draw = ImageDraw.Draw(image)
draw.rectangle((0, 0, 149, 119), fill='#ef4444')
draw.rectangle((150, 0, 299, 119), fill='#2563eb')
image_path = ROOT / 'redaction-block.png'
image.save(image_path)

doc = fitz.open()
page = doc.new_page(width=595, height=842)
page.insert_text((90, 110), 'ERASE_CORE_7Q9', fontsize=20)
page.insert_text((90, 170), 'KEEP_OUTSIDE_4M2', fontsize=20)
page.insert_text((90, 230), 'COVER_ONLY_8W3', fontsize=20)
page.draw_line((60, 260), (500, 260), width=2)
page.insert_image(fitz.Rect(90, 320, 390, 440), filename=str(image_path))

page = doc.new_page(width=595, height=842)
page.insert_text((90, 130), 'ERASE_BOUNDARY_5R6', fontsize=20)
page.insert_text((90, 200), 'KEEP_BOUNDARY_PAGE', fontsize=20)
page.draw_line((90, 250), (190, 250), width=2)
page.draw_line((90, 290), (500, 290), width=2)

doc.save(ROOT / 'G-erase-test.pdf')
doc.close()

doc = fitz.open()
for angle in (90, 180, 270):
    page = doc.new_page(width=595, height=842)
    page.insert_text((100, 120), f'ROT_PAGE_{angle}_KEEP', fontsize=20)
    page.set_rotation(angle)
page = doc.new_page(width=595, height=842)
page.insert_text((250, 400), 'ROT_TEXT_90_ERASE', fontsize=20, rotate=90)
page.insert_text((100, 120), 'ROT_TEXT_KEEP', fontsize=20)
doc.save(ROOT / 'H-rotated-test.pdf')
doc.close()

from reportlab.pdfgen import canvas

c = canvas.Canvas(str(ROOT / 'I-skew-30.pdf'), pagesize=(595, 842))
c.setFont('Helvetica', 20)
c.saveState()
c.translate(200, 500)
c.rotate(30)
c.drawString(0, 0, 'SKEW_30_KEEP')
c.restoreState()
c.showPage()
c.save()

print('generated G-erase-test.pdf, H-rotated-test.pdf, I-skew-30.pdf')
