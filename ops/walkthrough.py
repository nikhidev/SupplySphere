from pathlib import Path
import subprocess
import wave
from PIL import Image, ImageOps, ImageDraw, ImageFont
import os

root = Path(__file__).resolve().parents[1]
evidence = root / "output/evidence"
work = root / ".data/walkthrough"
output = root / "output/video/SupplySphere-walkthrough.mp4"
work.mkdir(parents=True, exist_ok=True)
output.parent.mkdir(parents=True, exist_ok=True)
scenes = [
    ("planning", "See the steel shortage", "The two orders need 25,000 g. The bin has 20,000 g.",
     "SupplySphere starts in Planning. The two orders need twenty five kilograms of steel, but the bin has only twenty."),
    ("reservation", "Reserve stock once", "The 30-unit order succeeds. The competing order is blocked.",
     "Release the thirty unit order first. The smaller order cannot reserve the remaining steel, and its partial allocation rolls back."),
    ("trace", "Trace the finished batch", "The finished units retain links to both raw-material lots.",
     "The warehouse completes the released order. Batch traceability shows the original steel and bolt lots, and the output is placed on quality hold."),
    ("quality", "Release after inspection", "The quality inspector records a pass before dispatch.",
     "The quality inspector records a passing inspection. Only then does the batch become available for dispatch."),
    ("dispatch", "Record a sandbox dispatch", "Five units are dispatched. The inventory balance is updated.",
     "Finally, the warehouse records a five unit dispatch. SupplySphere updates inventory and writes the dispatch movement together."),
]
def font(size, bold=False):
    return ImageFont.truetype("C:/Windows/Fonts/" + ("segoeuib.ttf" if bold else "segoeui.ttf"), size)

def wrap(draw, text, face, width):
    lines, line = [], ""
    for word in text.split():
        candidate = (line+" "+word).strip()
        if line and draw.textlength(candidate, font=face)>width:
            lines.append(line)
            line = word
        else:
            line = candidate
    return lines+[line] if line else lines

def ffmpeg(parts):
    subprocess.run([os.environ.get("FFMPEG_BINARY","ffmpeg"), "-hide_banner","-loglevel","error","-y",*map(str,parts)],check=True)

chunks = []
for index, (key,title,detail,speech) in enumerate(scenes,1):
    canvas = Image.new("RGB", (1600,900), "#12282b")
    draw = ImageDraw.Draw(canvas)
    draw.rounded_rectangle((46,48,94,96),radius=10,fill="#bde6c4")
    for y in (60,71,82):
        for x in (58,70,82):
            draw.rectangle((x,y,x+5,y+5),fill="#163d35")
    draw.text((107,52),"SupplySphere",font=font(30,True),fill="#f4f8f4")
    draw.line((46,121,1553,121),fill="#41645d",width=2)
    draw.text((46,235),f"{index:02d}  /  PLANT WALKTHROUGH",font=font(22,True),fill="#bde6c4")
    y=280
    for line in wrap(draw,title,font(52,True),405):
        draw.text((45,y),line,font=font(52,True),fill="#f8fcf8")
        y+=62
    y+=25
    for line in wrap(draw,detail,font(26),385):
        draw.text((47,y),line,font=font(26),fill="#cbdfd6")
        y+=36
    draw.text((46,831),"Project assessment  •  Synthetic data",font=font(20),fill="#acc8bf")
    frame=Image.open(evidence/(key+".png")).convert("RGB")
    if key in ("trace","quality") and frame.width>=1300:
        frame=frame.crop((390,100,1050,810))
    frame=ImageOps.contain(frame,(1056,644),Image.Resampling.LANCZOS)
    x=474+(1056-frame.width)//2
    y=150+(644-frame.height)//2
    draw.rounded_rectangle((x-4,y-4,x+frame.width+4,y+frame.height+4),radius=11,outline="#638279",width=3)
    canvas.paste(frame,(x,y))
    image=work/(key+"-slide.png")
    canvas.save(image)
    notes=work/(key+".txt")
    wavefile=work/(key+".wav")
    notes.write_text(speech,encoding="utf-8")
    subprocess.run(["powershell.exe","-NoProfile","-File",str(Path(__file__).with_name("speak.ps1")),str(notes),str(wavefile)],check=True)
    with wave.open(str(wavefile),"rb") as voice:
        seconds=voice.getnframes()/voice.getframerate()+0.55
    chunk=work/(key+".mp4")
    ffmpeg(["-loop","1","-framerate","25","-i",image,"-i",wavefile,"-af","adelay=190,apad","-t",round(seconds,3),"-c:v","libx264","-threads","3","-preset","fast","-crf","19","-pix_fmt","yuv420p","-c:a","aac","-ar","48000","-ac","1",chunk])
    chunks.append(chunk)
    print(index,key,round(seconds,1),flush=True)
playlist=work/"concat.txt"
playlist.write_text("".join(f"file '{clip.as_posix()}'\n" for clip in chunks),encoding="utf-8")
ffmpeg(["-f","concat","-safe","0","-i",playlist,"-c","copy","-movflags","+faststart",output])
print(output)
