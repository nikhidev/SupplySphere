from pathlib import Path
from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.utils import ImageReader
from reportlab.platypus import Image, PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

root = Path(__file__).resolve().parents[1]
evidence = root / "output/evidence"
target = root / "output/pdf/SupplySphere-submission.pdf"
target.parent.mkdir(parents=True, exist_ok=True)
ink = colors.HexColor("#212637")
accent = colors.HexColor("#17634e")
soft = colors.HexColor("#eaf3ee")
styles = {}
for label, font, size, leading, color in [
    ("kicker","Helvetica-Bold",10,14,accent),
    ("title","Helvetica-Bold",34,38,ink),
    ("head","Helvetica-Bold",22,26,ink),
    ("body","Helvetica",10.5,15,ink),
    ("small","Helvetica",9,12,ink),
    ("white","Helvetica-Bold",9,12,colors.white),
]:
    styles[label] = ParagraphStyle(label,fontName=font,fontSize=size,leading=leading,textColor=color,spaceAfter=8)
story = []

def p(text, style="body"):
    story.append(Paragraph(text, styles[style]))

def page(kicker, title):
    story.append(PageBreak())
    p(kicker,"kicker")
    p(title,"head")

def table(headers, values, widths):
    rows = [[Paragraph(text, styles["white"]) for text in headers]]
    rows += [[Paragraph(text, styles["small"]) for text in row] for row in values]
    item = Table(rows,colWidths=widths,repeatRows=1)
    item.setStyle(TableStyle([
        ("BACKGROUND",(0,0),(-1,0),accent),("ROWBACKGROUNDS",(0,1),(-1,-1),[soft,colors.white]),
        ("VALIGN",(0,0),(-1,-1),"TOP"),("LEFTPADDING",(0,0),(-1,-1),8),("RIGHTPADDING",(0,0),(-1,-1),8),
        ("TOPPADDING",(0,0),(-1,-1),4),("BOTTOMPADDING",(0,0),(-1,-1),3),
    ]))
    story.extend([item,Spacer(1,11)])

def picture(name,title):
    file = evidence / name
    if file.exists():
        width,height = ImageReader(str(file)).getSize()
        factor = min(485/width,275/height)
        story.append(Image(str(file),width=width*factor,height=height*factor))
        p(title,"small")

p("LOCAL ASSESSMENT PACKAGE","kicker")
p("SupplySphere","title")
p("Procurement and production operations","head")
p("A synthetic manufacturing workspace for supplier orders, goods receipt, material allocation, production, quality checks, batch traceability and dispatch.")
table(["Deliverable","Location"],[
    ("Project",r"D:\SupplySphere"),
    ("Local application","http://127.0.0.1:4508/"),
    ("REST API","http://127.0.0.1:4508/api/v1"),
    ("Verification evidence","output/evidence"),
    ("Narrated walkthrough","output/video/SupplySphere-walkthrough.mp4"),
],[162,323])
p("Walkthrough","kicker")
p("The planner sees a 5,000 g steel shortage across two open jobs. Release the 30-unit job, then try the smaller job. Its attempted allocations roll back. The warehouse completes the released job, placing its output on quality hold. The quality inspector releases it and the warehouse records a five-unit sandbox dispatch.")
p("Playback of the walkthrough and public source links are supplied separately. Local usernames and generated passwords are stored in an ignored file. All records and dispatches are synthetic.","small")

page("APPLICATION","Planning and dispatch views")
picture("planning.png","The planning view shows available stock, open demand, capacity and shortages.")
picture("dispatch.png","The warehouse can dispatch finished stock after its inspection passes.")

page("ENGINEERING","Allocation, ledger and traceability")
p("Next.js provides role workspaces. Express validates requests and owns transactions in PostgreSQL. FastAPI computes planning indicators over bounded data.")
p("Releasing an order locks the needed lots in fixed item and FIFO order. Shortage rolls back all reservations. Completing an order posts consumption and output together. Quality hold prevents dispatch. The output lot retains links to the original raw lots and the ledger records stock deltas.")
table(["Verification","Evidence file"],[
    (label,name if (evidence/name).exists() else "Pending")
    for name,label in [
        ("build.txt","Production build and TypeScript"),("api-tests.txt","API suite on embedded PostgreSQL"),
        ("postgres-tests.txt","API suite on native PostgreSQL"),("python-tests.txt","FastAPI planning tests"),
        ("browser-test.txt","Browser production and dispatch walkthrough"),("restore.txt","PostgreSQL backup restore"),
        ("compose-config.txt","Docker Compose parse"),("npm-audit.txt","npm dependency audit"),
    ]
],[285,200])
p("See the README and docs for architecture, ER and sequence diagrams, request contracts, deployment and incident procedures.","small")

page("ASSESSMENT MATRIX","Local coverage and remaining evidence")
table(["#","Assessment","Status"],[
    ("01","Frontend","Six password-protected role workspaces."),
    ("02","Backend API","Suppliers, purchasing, receipts, inventory, work orders, quality and dispatch."),
    ("03","Database","Plant, bins, units, BOM versions, lots, reservations, ledger and audit."),
    ("04","Authorization","Role checks, supplier isolation, finance approval limit and auditable movements. Multi-plant access pending."),
    ("05","Planning","Shortages, reorder point, historical consumption baseline and capacity."),
    ("06","Analytics","Stock aging, receipt and dispatch counts, on-time receipts and quality indicators. Detailed downtime pending."),
    ("07","Production engine","Atomic release, consumption, output, hold, inspection and dispatch."),
    ("08","Integrations","Local supplier view and sandbox dispatch. External connectors, scan and EDI pending."),
    ("09","Docker","Compose configuration with app, PostgreSQL and planning. Redis worker and runtime verification pending."),
    ("10","Git governance","Local history and review procedure. Protected branch enforcement pending."),
    ("11","CI/CD","Build and verification workflow. Staging and approval-based release evidence pending."),
    ("12","Testing","Concurrency, rollback, unit conversion, receipts, traceability and quality checks."),
    ("13","API documentation","OpenAPI and Postman for implemented endpoints."),
    ("14","Deployment","Local restore and proxy guidance. Production HTTPS and monitoring pending."),
    ("15","Incident drills","Local regression cases and investigation runbook. Live incident evidence pending."),
],[32,145,308])

def footer(canvas,doc):
    width,height=doc.pagesize
    canvas.setFillColor(accent)
    canvas.rect(0,height-10,width,10,fill=1,stroke=0)
    canvas.setStrokeColor(soft)
    canvas.line(55,45,width-55,45)
    canvas.setFillColor(accent)
    canvas.setFont("Helvetica",9)
    canvas.drawString(55,30,"SupplySphere / Local review")
    canvas.drawRightString(width-55,30,str(doc.page))

doc = SimpleDocTemplate(str(target),pagesize=(595,842),leftMargin=55,rightMargin=55,topMargin=48,bottomMargin=58,title="SupplySphere Submission")
doc.build(story,onFirstPage=footer,onLaterPages=footer)
print(target)
