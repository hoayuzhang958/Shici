"""Generate original offline samples. No local documents, publisher text or API key needed."""
from pathlib import Path
import sys
import zipfile
from datetime import datetime
from reportlab.pdfgen.canvas import Canvas

root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/"tests"))
from test_press import fake,w
folder=root/"build"/"fixtures"
folder.mkdir(parents=True,exist_ok=True)
with zipfile.ZipFile(folder/"English.docx","w") as out:
    xml='<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
    for line in ("Passage 1","Small changes matter in the long run.","Passage 2","Open a window and take a break.","参考答案汇总"):
        xml+='<w:p><w:r><w:t>'+line+'</w:t></w:r></w:p>'
    xml+='<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Example</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>'
    out.writestr("word/document.xml",xml)
doc=Canvas(str(folder/"Study.pdf"),invariant=1)
for text in ("Learning with examples","Exports account for one third of sales."):
    doc.drawString(70,735,text)
    doc.showPage()
doc.save()
today=str(datetime.now(w.CN).date())
samples=[dict(fake(i),source="NASA",url=f"https://www.nasa.gov/missions/test-{i}/",date=today) for i in range(3)]
w.save(root/"build"/"sandbox"/"press"/"candidates.json",dict(day=today,articles=samples))
