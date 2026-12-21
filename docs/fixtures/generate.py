"""Generate synthetic PDFs for the independent README-based UI tests."""

from pathlib import Path

from PIL import Image, ImageDraw
from pypdf import PdfReader, PdfWriter
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas


OUT = Path(__file__).resolve().parent
pdfmetrics.registerFont(TTFont("Malgun", r"C:\Windows\Fonts\malgun.ttf"))


def label(page, text, width, height):
    page.setFont("Malgun", 22)
    page.drawString(50, height - 80, text)
    page.setFont("Malgun", 12)
    page.drawString(50, height - 112, "가상 자료 · 실제 개인정보 없음")
    page.setStrokeColorRGB(0.5, 0.5, 0.5)
    page.rect(45, 65, width - 90, height - 185)


path = OUT / "A-한글-3쪽.pdf"
c = canvas.Canvas(str(path), pagesize=A4)
for i in range(1, 4):
    label(c, f"가상 A-{i} 한글 시험", *A4)
    c.drawString(60, A4[1] - 175, f"가상 이름 {i} / 값 {100 + i}")
    c.line(50, A4[1] - 200, 450, A4[1] - 200)
    c.drawString(60, A4[1] - 225, "표 선과 글자 덮기 시험")
    c.showPage()
c.save()

path = OUT / "B-가로-2쪽.pdf"
c = canvas.Canvas(str(path), pagesize=landscape(A4))
for i in range(1, 3):
    label(c, f"가상 B-{i} 가로 시험", *landscape(A4))
    c.showPage()
c.save()

base = OUT / "C-base.pdf"
c = canvas.Canvas(str(base), pagesize=A4)
for i in range(2):
    label(c, f"가상 C-{i + 1} 회전·CropBox", *A4)
    c.setFont("Malgun", 10)
    for x in range(70, 500, 100):
        for y in range(100, 750, 100):
            c.drawString(x, y, f"{x},{y}")
    c.showPage()
c.save()
reader = PdfReader(base)
writer = PdfWriter()
for i, source in enumerate(reader.pages):
    source.rotate(90 if i == 0 else 270)
    source.cropbox.lower_left = (25, 35)
    source.cropbox.upper_right = (A4[0] - 25, A4[1] - 35)
    writer.add_page(source)
with (OUT / "C-회전-CropBox.pdf").open("wb") as stream:
    writer.write(stream)
base.unlink()

img = Image.new("RGB", (1000, 1400), "white")
draw = ImageDraw.Draw(img)
draw.text((80, 100), "SCANNED IMAGE ONLY - VIRTUAL", fill="black")
draw.rectangle((75, 75, 925, 1325), outline="gray", width=3)
c = canvas.Canvas(str(OUT / "D-스캔형.pdf"), pagesize=A4)
c.drawImage(ImageReader(img), 30, 30, width=A4[0] - 60, height=A4[1] - 60)
c.save()

c = canvas.Canvas(str(OUT / "E-서식칸.pdf"), pagesize=A4)
c.setFont("Malgun", 18)
c.drawString(50, A4[1] - 70, "가상 E 서식 시험")
c.setFont("Helvetica", 12)
c.drawString(50, A4[1] - 120, "Name:")
c.acroForm.textfield(name="name", x=120, y=A4[1] - 132, width=220, height=25)
c.drawString(50, A4[1] - 180, "Agree:")
c.acroForm.checkbox(name="agree", x=120, y=A4[1] - 185)
c.save()

reader = PdfReader(OUT / "A-한글-3쪽.pdf")
writer = PdfWriter()
writer.add_page(reader.pages[0])
writer.encrypt("test-only")
with (OUT / "F-암호.pdf").open("wb") as stream:
    writer.write(stream)

c = canvas.Canvas(str(OUT / "F-60쪽.pdf"), pagesize=A4)
for i in range(1, 61):
    c.setFont("Helvetica", 22)
    c.drawString(50, A4[1] - 70, f"VIRTUAL PAGE {i}")
    c.showPage()
c.save()
