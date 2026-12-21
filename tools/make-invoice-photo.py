# A stand-in for the photo a shop takes of a supplier invoice.
from PIL import Image, ImageDraw, ImageFont
W, H = 900, 1200
img = Image.new('RGB', (W, H), (250, 248, 243))
d = ImageDraw.Draw(img)
def font(sz, bold=False):
    p = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf' if bold else '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
    try: return ImageFont.truetype(p, sz)
    except Exception: return ImageFont.load_default()
d.rectangle([40, 40, W-40, H-40], outline=(200, 196, 188), width=2)
d.text((80, 80), 'Al-Alban United Co.', font=font(38, True), fill=(30, 32, 40))
d.text((80, 132), 'Dairy & Dry Goods - wholesale', font=font(20), fill=(90, 94, 104))
d.text((80, 190), 'INVOICE   No. 4417', font=font(26, True), fill=(30, 32, 40))
d.text((80, 226), 'Date: 21/12/2026     To: Smart ResCafe', font=font(20), fill=(60, 64, 74))
d.line([80, 270, W-80, 270], fill=(180, 176, 168), width=2)
for x, t in [(80, 'Item'), (420, 'Qty'), (560, 'Unit'), (700, 'Price')]:
    d.text((x, 288), t, font=font(20, True), fill=(40, 44, 52))
d.line([80, 320, W-80, 320], fill=(180, 176, 168), width=1)
rows = [('Milk', '12', 'carton', '25.00'), ('Sugar', '6', 'bag', '40.00'), ('Coffee', '4', 'kg', '180.00')]
y = 340
for name, qty, unit, price in rows:
    d.text((80, y), name, font=font(22), fill=(30, 32, 40))
    d.text((420, y), qty, font=font(22), fill=(30, 32, 40))
    d.text((560, y), unit, font=font(22), fill=(30, 32, 40))
    d.text((700, y), price, font=font(22), fill=(30, 32, 40))
    y += 46
d.line([80, y+10, W-80, y+10], fill=(180, 176, 168), width=1)
d.text((80, y+30), 'Total', font=font(26, True), fill=(30, 32, 40))
d.text((700, y+30), '1,260.00', font=font(26, True), fill=(30, 32, 40))
d.text((80, y+110), 'Paid by cash - thank you', font=font(18), fill=(110, 114, 124))
img.save('/downloads/smartrescafe/data/invoice-photo.jpg', quality=88)
print('wrote', img.size)
