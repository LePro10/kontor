"""List, per slide, whether it has a Morph transition and which !! shape names it shares with the
previous slide. LibreOffice cannot show Morph, so this is the structural check before an app test.
Usage: python3 -I tools/validate/morph-pairs.py out/deck.pptx"""
import re
import sys
import zipfile

z = zipfile.ZipFile(sys.argv[1])
pres = z.read("ppt/presentation.xml").decode()
rels = z.read("ppt/_rels/presentation.xml.rels").decode()
targets = dict(re.findall(r'Id="([^"]+)"[^>]*Target="([^"]+)"', rels)) | {k: v for v, k in re.findall(r'Target="([^"]+)"[^>]*Id="([^"]+)"', rels)}
order = [targets[r] for r in re.findall(r'<p:sldId [^>]*r:id="([^"]+)"', pres)]
prev = set()
for i, t in enumerate(order, 1):
    xml = z.read("ppt/" + t.lstrip("/").removeprefix("ppt/")).decode()
    names = set(re.findall(r'<p:cNvPr [^>]*name="(!![^"]+)"', xml))
    morph = "p159:morph" in xml
    shared = sorted(names & prev)
    print(f"{i:2} {'MORPH' if morph else '     '} shared {len(shared):2}/{len(names):2}: {', '.join(n.replace('!!kt:', '') for n in shared)}")
    prev = names
